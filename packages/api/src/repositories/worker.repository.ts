import { db } from '@/db.js';
import { BaseRepository } from './base.repository.js';
import { QueryBuilder } from './query-builder.js';
import type { IRepository } from './base.repository.js';
import type { Worker, Prisma } from '@prisma/client';

// ── Interface ─────────────────────────────────────────────────────────────────

export interface IWorkerRepository extends IRepository<
  Worker,
  Prisma.WorkerCreateInput,
  Prisma.WorkerUpdateInput
> {
  findWithRelations(id: string): Promise<(Worker & { category: unknown; curator: unknown }) | null>;
  findByCurator(curatorId: string): Promise<Worker[]>;
  findByCategory(categoryId: string, opts?: { skip?: number; take?: number }): Promise<Worker[]>;
  findActive(opts?: { skip?: number; take?: number }): Promise<Worker[]>;
  toggleActive(id: string, tx?: Prisma.TransactionClient): Promise<Worker>;
  advancedSearch(filters: AdvancedSearchFilters): Promise<AdvancedSearchResult>;
}

/**
 * Minimal subset of the Prisma client used by this repository. Both the
 * root client (`db`) and a transaction client (`Prisma.TransactionClient`)
 * satisfy this shape, so write methods can run inside or outside a
 * transaction without changing their call sites.
 */
type WorkerDbClient = Pick<typeof db, 'worker' | 'review'>;

export interface AdvancedSearchFilters {
  query?: string;
  lat?: number;
  lng?: number;
  radius?: number;
  categories?: string[];
  minRating?: number;
  maxRating?: number;
  dayOfWeek?: number;
  startTime?: string;
  endTime?: string;
  isVerified?: boolean;
  sortBy?: 'relevance' | 'rating' | 'distance' | 'newest' | 'reviews';
  skip?: number;
  take?: number;
}

export interface AdvancedSearchResult {
  data: (Worker & {
    relevanceScore?: number;
    distanceKm?: number;
    avgRating?: number;
    reviewCount?: number;
  })[];
  total: number;
  hasMore: boolean;
}

// ── Review aggregation result type ───────────────────────────────────────────
interface ReviewAgg {
  workerId: string;
  avgRating: number;
  reviewCount: number;
}

// ── Prisma implementation ─────────────────────────────────────────────────────

const workerInclude = { category: true, curator: true } as const;

export class WorkerRepository
  extends BaseRepository<
    Worker,
    Prisma.WorkerCreateInput,
    Prisma.WorkerUpdateInput,
    Prisma.WorkerWhereInput
  >
  implements IWorkerRepository
{
  constructor() {
    super(db.worker, { softDelete: true });
  }

  /** Resolve the client to use: an explicit transaction client, or the root client. */
  private client(tx?: Prisma.TransactionClient): WorkerDbClient {
    return (tx ?? db) as WorkerDbClient;
  }

  async findWithRelations(id: string) {
    return db.worker.findUnique({ where: { id }, include: workerInclude });
  }

  async findActive(opts: { skip?: number; take?: number } = {}): Promise<Worker[]> {
    const query = QueryBuilder.buildQuery({
      pagination: opts,
      filter: { isActive: true, deletedAt: null },
    }) as {
      skip: number;
      take: number;
      where: Prisma.WorkerWhereInput;
      orderBy: Prisma.WorkerOrderByWithRelationInput;
    };
    return db.worker.findMany({
      ...query,
      include: workerInclude,
    });
  }

  async findByCurator(curatorId: string): Promise<Worker[]> {
    const query = QueryBuilder.buildQuery({
      filter: { curatorId, deletedAt: null },
    }) as {
      skip: number;
      take: number;
      where: Prisma.WorkerWhereInput;
      orderBy: Prisma.WorkerOrderByWithRelationInput;
    };
    return db.worker.findMany({
      ...query,
      include: workerInclude,
    });
  }

  async findByCategory(
    categoryId: string,
    opts: { skip?: number; take?: number } = {},
  ): Promise<Worker[]> {
    const query = QueryBuilder.buildQuery({
      pagination: opts,
      filter: { categoryId, isActive: true },
    }) as {
      skip: number;
      take: number;
      where: Prisma.WorkerWhereInput;
      orderBy: Prisma.WorkerOrderByWithRelationInput;
    };
    return db.worker.findMany({
      ...query,
      include: workerInclude,
    });
  }

  /**
   * Overrides BaseRepository.create to eagerly load category/curator relations.
   * Accepts an optional transaction client so multi-step writes stay atomic.
   */
  override async create(
    data: Prisma.WorkerCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<Worker> {
    return this.client(tx).worker.create({ data, include: workerInclude });
  }

  /**
   * Overrides BaseRepository.update to eagerly load category/curator relations.
   * Accepts an optional transaction client so multi-step writes stay atomic.
   */
  override async update(
    id: string,
    data: Prisma.WorkerUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<Worker> {
    return this.client(tx).worker.update({
      where: { id },
      data: { ...data, updatedAt: new Date() },
      include: workerInclude,
    });
  }

  // delete() and count() are inherited from BaseRepository (soft-delete applies).

  async toggleActive(id: string, tx?: Prisma.TransactionClient): Promise<Worker> {
    const client = this.client(tx);
    const worker = await client.worker.findUniqueOrThrow({ where: { id } });
    return client.worker.update({ where: { id }, data: { isActive: !worker.isActive } });
  }

  /**
   * Fetch aggregated review data (avg rating + count) for a set of worker IDs.
   * Uses a single GROUP BY query instead of N+1 includes.
   */
  private async fetchReviewAggs(
    workerIds: string[],
    tx?: Prisma.TransactionClient,
  ): Promise<Map<string, ReviewAgg>> {
    if (workerIds.length === 0) return new Map();
    const aggs = await this.client(tx).review.groupBy({
      by: ['workerId'],
      where: { workerId: { in: workerIds } },
      _avg: { rating: true },
      _count: { rating: true },
    });
    const map = new Map<string, ReviewAgg>();
    for (const agg of aggs) {
      map.set(agg.workerId, {
        workerId: agg.workerId,
        avgRating: agg._avg.rating ?? 0,
        reviewCount: agg._count.rating,
      });
    }
    return map;
  }

  // eslint-disable-next-line complexity -- pre-existing offender; split tracked in docs/complexity-offenders.md
  async advancedSearch(filters: AdvancedSearchFilters): Promise<AdvancedSearchResult> {
    const {
      query,
      lat,
      lng,
      radius = 10,
      categories,
      minRating,
      maxRating,
      dayOfWeek,
      startTime,
      endTime,
      isVerified,
      sortBy = 'relevance',
      skip = 0,
      take = 20,
    } = filters;

    // Build base where clause
    const where: Prisma.WorkerWhereInput = {
      isActive: true,
    };

    if (categories && categories.length > 0) {
      where.categoryId = { in: categories };
    }

    if (isVerified !== undefined) {
      where.isVerified = isVerified;
    }

    // Availability filtering
    if (dayOfWeek !== undefined || startTime || endTime) {
      const availWhere: Prisma.AvailabilityWhereInput = {};
      if (dayOfWeek !== undefined) {
        availWhere.dayOfWeek = dayOfWeek;
      }
      if (startTime) {
        availWhere.startTime = { gte: startTime };
      }
      if (endTime) {
        availWhere.endTime = { lte: endTime };
      }
      where.availability = { some: availWhere };
    }

    // Fetch workers with essential relations only (no reviews — avoids N+1).
    // Relations are loaded via a single include so no per-row queries are issued.
    let workers = await db.worker.findMany({
      where,
      include: {
        category: true,
        curator: true,
        location: true,
      },
      ...(sortBy === 'newest' ? { orderBy: { createdAt: 'desc' as const } } : {}),
      skip,
      take: take + 1, // +1 for hasMore detection (used when no in-memory filtering)
    });

    // Apply geo filtering in memory if provided (PostGIS would be ideal but not configured)
    if (lat !== undefined && lng !== undefined) {
      workers = workers.filter((w) => {
        if (!w.location?.lat || !w.location?.lng) return false;
        const dist = this.haversine(lat, lng, w.location.lat, w.location.lng);
        return dist <= radius;
      });
    }

    // Fetch aggregated review data in a single GROUP BY query (eliminates N+1)
    const workerIds = workers.map((w) => w.id);
    const reviewAggs = await this.fetchReviewAggs(workerIds);

    // Apply rating filtering using pre-computed aggregates
    if (minRating !== undefined || maxRating !== undefined) {
      workers = workers.filter((w) => {
        const agg = reviewAggs.get(w.id);
        if (!agg || agg.reviewCount === 0) return false;
        return (
          (!minRating || agg.avgRating >= minRating) && (!maxRating || agg.avgRating <= maxRating)
        );
      });
    }

    // Enrich with computed fields
    const enriched = workers.map((w) => {
      const agg = reviewAggs.get(w.id);
      const avgRating = agg?.avgRating ?? 0;
      const reviewCount = agg?.reviewCount ?? 0;
      const distanceKm =
        lat && lng && w.location?.lat && w.location?.lng
          ? this.haversine(lat, lng, w.location.lat, w.location.lng)
          : undefined;
      return {
        ...w,
        reviews: undefined,
        _count: undefined,
        avgRating,
        distanceKm,
        reviewCount,
        relevanceScore: this.calculateRelevance(w, query, avgRating, distanceKm),
      };
    });

    // Apply sorting that requires computed fields
    const requiresPostProcessing = sortBy !== 'newest';
    const sortedEnriched = enriched;
    if (requiresPostProcessing) {
      sortedEnriched.sort((a, b) => {
        switch (sortBy) {
          case 'rating':
            return b.avgRating - a.avgRating;
          case 'distance':
            if (a.distanceKm === undefined) return 1;
            if (b.distanceKm === undefined) return -1;
            return a.distanceKm - b.distanceKm;
          case 'reviews':
            return b.reviewCount - a.reviewCount;
          case 'relevance':
          default:
            return (b.relevanceScore || 0) - (a.relevanceScore || 0);
        }
      });
    }

    const hasMore = sortedEnriched.length > take;
    const data = sortedEnriched.slice(0, take);

    // Use count estimate for total to avoid full table scan on large datasets
    const total = await db.worker.count({ where });

    return { data, total, hasMore };
  }

  private haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  private calculateRelevance(
    worker: Pick<Worker, 'name' | 'bio' | 'isVerified'>,
    query?: string,
    avgRating?: number,
    distanceKm?: number,
  ): number {
    let score = 0;

    // Name/bio relevance
    if (query) {
      const q = query.toLowerCase();
      const nameMatch = (worker.name?.toLowerCase() ?? '').includes(q);
      const bioMatch = (worker.bio?.toLowerCase() ?? '').includes(q);
      if (nameMatch) score += 50;
      if (bioMatch) score += 25;
    }

    // Rating relevance (up to 50 points)
    if (avgRating !== undefined) {
      score += (avgRating / 5) * 50;
    }

    // Proximity relevance (up to 30 points, closer is better)
    if (distanceKm !== undefined) {
      score += Math.max(0, 30 - distanceKm);
    }

    // Verification bonus
    if (worker.isVerified) {
      score += 20;
    }

    return score;
  }
}

export const workerRepository = new WorkerRepository();
