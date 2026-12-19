import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listWorkers } from './worker-query.service.js';

const repository = vi.hoisted(() => ({
  findMany: vi.fn(),
  count: vi.fn(),
  findWorkerIdsByAvgRating: vi.fn(),
}));

vi.mock('../repositories/worker.repository.js', () => ({ workerRepository: repository }));
vi.mock('../resources/index.js', () => ({ WorkerCollection: vi.fn() }));

describe('worker listing queries', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    repository.findMany.mockResolvedValue([]);
    repository.count.mockResolvedValue(0);
    repository.findWorkerIdsByAvgRating.mockResolvedValue([]);
  });

  it('uses the same combined filters for rows and total, preserving false and Sunday', async () => {
    repository.findWorkerIdsByAvgRating.mockResolvedValue(['w1', 'w2']);
    repository.count.mockResolvedValue(2);
    const result = await listWorkers({
      category: 'ignored',
      categories: ['paint', 'repair'],
      city: 'Lagos',
      available: 0,
      isVerified: false,
      minRating: 3,
      maxRating: 4,
      page: 2,
      limit: 1,
      sortBy: 'name',
      sortOrder: 'asc',
    });

    expect(repository.findWorkerIdsByAvgRating).toHaveBeenCalledWith({ gte: 3, lte: 4 });
    const where = {
      isActive: true,
      deletedAt: null,
      isVerified: false,
      categoryId: { in: ['paint', 'repair'] },
      location: { city: { contains: 'Lagos', mode: 'insensitive' } },
      availability: { some: { dayOfWeek: 0 } },
      id: { in: ['w1', 'w2'] },
    };
    expect(repository.count).toHaveBeenCalledWith(where);
    expect(repository.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where,
        skip: 1,
        take: 1,
        orderBy: { name: 'asc' },
      }),
    );
    expect(result.meta).toEqual({ total: 2, page: 2, limit: 1, pages: 2 });
  });

  it('keeps an empty rating match restrictive and falls back to the single category', async () => {
    const result = await listWorkers({ categories: [], category: 'repair', minRating: 5 });
    expect(repository.count).toHaveBeenCalledWith(
      expect.objectContaining({
        categoryId: 'repair',
        id: { in: [] },
      }),
    );
    expect(result).toEqual({ data: [], meta: { total: 0, page: 1, limit: 20, pages: 0 } });
  });

  it('selects only public relation fields and preserves the formatted response', async () => {
    const category = { id: 'paint', name: 'Painting' };
    const curator = { id: 'c1', firstName: 'Jo', lastName: 'Lee', avatar: null };
    repository.findMany.mockResolvedValue([
      {
        id: 'w1',
        name: 'Kim',
        categoryId: category.id,
        curatorId: curator.id,
        category,
        curator,
      },
    ]);
    repository.count.mockResolvedValue(1);
    const { data } = await listWorkers({});
    expect(data).toEqual([{ id: 'w1', name: 'Kim', category, curator }]);
    const [query] = repository.findMany.mock.calls[0]!;
    expect(query.select).toMatchObject({
      id: true,
      name: true,
    });
    expect(query.select.category).toEqual({ select: { id: true, name: true } });
    expect(query.select.curator).toEqual({
      select: { id: true, firstName: true, lastName: true, avatar: true },
    });
  });
});
