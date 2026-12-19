/**
 * indexer.test.ts — restart / replay / duplicate-delivery tests for the
 * indexer REST routes (issue #2068).
 *
 * Scope: src/routes/indexer.ts (with its controller and indexer service).
 *
 * Strategy:
 *  - The Prisma delegates used by the indexer (contractEvent,
 *    eventIndexerCursor) are replaced by a small in-memory fake that honours
 *    the unique key (contractId, ledger, txIndex, eventIndex) and the
 *    upsert / createMany({ skipDuplicates }) semantics. The fake store lives
 *    in a hoisted holder so it survives "restarts" — rebuilding the Express
 *    app and re-running the poller — the same way a PostgreSQL database
 *    survives a process restart.
 *  - Horizon / RPC and webhooks are mocked; no sleeps, no live network.
 *  - Every assertion is made through HTTP (supertest) or the public service
 *    API, so the test pins observable behaviour that must survive refactors.
 */
import express, { type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ─── In-memory database ───────────────────────────────────────────────────────

interface EventRow {
  id: string;
  contractId: string;
  eventName: string;
  ledger: bigint;
  txIndex: number;
  eventIndex: number;
  indexed: Record<string, unknown>;
  data: unknown;
  processedAt: Date;
  createdAt: Date;
}

interface CursorRow {
  id: string;
  contractId: string;
  ledger: bigint;
  txIndex: number;
  updatedAt: Date;
}

const store = vi.hoisted(() => ({
  events: [] as EventRow[],
  cursors: [] as CursorRow[],
  seq: 0,
}));

const eventKey = (e: { contractId: string; ledger: bigint; txIndex: number; eventIndex: number }) =>
  `${e.contractId}|${e.ledger.toString()}|${e.txIndex}|${e.eventIndex}`;

function nextId(prefix: string) {
  store.seq += 1;
  return `${prefix}-${store.seq}`;
}

function insertEvent(
  input: Omit<EventRow, 'id' | 'processedAt' | 'createdAt' | 'data'> & { data?: unknown },
) {
  const now = new Date();
  const row: EventRow = {
    id: nextId('evt'),
    processedAt: now,
    createdAt: now,
    data: input.data ?? null,
    ...input,
  };
  store.events.push(row);
  return row;
}

function findEvent(where: {
  contractId: string;
  ledger: bigint;
  txIndex: number;
  eventIndex: number;
}) {
  return store.events.find((e) => eventKey(e) === eventKey(where));
}

/** Minimal evaluator for the `indexed: { path, equals }` JSON filter. */
function matchesIndexedFilter(row: EventRow, filter: unknown): boolean {
  if (!filter || typeof filter !== 'object' || !('path' in filter)) return true;
  const { path, equals } = filter as { path: string[]; equals: unknown };
  let value: unknown = row.indexed;
  for (const key of path) {
    value = (value as Record<string, unknown> | undefined)?.[key];
  }
  return value === equals;
}

function matchesWhere(row: EventRow, where: Record<string, unknown>): boolean {
  if (where.contractId !== undefined && row.contractId !== where.contractId) return false;
  if (where.eventName !== undefined && row.eventName !== where.eventName) return false;
  return matchesIndexedFilter(row, where.indexed);
}

const sortByLedgerDesc = (a: EventRow, b: EventRow) =>
  a.ledger > b.ledger ? -1 : a.ledger < b.ledger ? 1 : 0;

const fakeContractEvent = {
  upsert: vi.fn(
    async (args: {
      where: {
        contractId_ledger_txIndex_eventIndex: {
          contractId: string;
          ledger: bigint;
          txIndex: number;
          eventIndex: number;
        };
      };
      update: Record<string, unknown>;
      create: Omit<EventRow, 'id' | 'processedAt' | 'createdAt' | 'data'> & { data?: unknown };
    }) => {
      const existing = findEvent(args.where.contractId_ledger_txIndex_eventIndex);
      if (existing) {
        existing.processedAt = new Date();
        return existing;
      }
      return insertEvent(args.create);
    },
  ),
  createMany: vi.fn(
    async (args: {
      data: Array<Omit<EventRow, 'id' | 'processedAt' | 'createdAt' | 'data'> & { data?: unknown }>;
      skipDuplicates?: boolean;
    }) => {
      let count = 0;
      for (const row of args.data) {
        if (findEvent(row)) {
          if (args.skipDuplicates) continue;
          throw new Error('Unique constraint failed');
        }
        insertEvent(row);
        count += 1;
      }
      return { count };
    },
  ),
  findMany: vi.fn(
    async (args: {
      where: Record<string, unknown>;
      orderBy?: unknown;
      take?: number;
      skip?: number;
    }) => {
      const rows = store.events.filter((e) => matchesWhere(e, args.where)).sort(sortByLedgerDesc);
      const start = args.skip ?? 0;
      return rows.slice(start, args.take !== undefined ? start + args.take : undefined);
    },
  ),
  count: vi.fn(
    async (args: { where: Record<string, unknown> }) =>
      store.events.filter((e) => matchesWhere(e, args.where)).length,
  ),
  findFirst: vi.fn(
    async (args: { where: Record<string, unknown> }) =>
      store.events.filter((e) => matchesWhere(e, args.where)).sort(sortByLedgerDesc)[0] ?? null,
  ),
  deleteMany: vi.fn(async () => ({ count: 0 })),
};

const fakeCursor = {
  upsert: vi.fn(
    async (args: {
      where: { contractId: string };
      update: Record<string, unknown>;
      create: { contractId: string; ledger: bigint; txIndex: number };
    }) => {
      const existing = store.cursors.find((c) => c.contractId === args.where.contractId);
      if (existing) return existing;
      const row: CursorRow = { id: nextId('cur'), updatedAt: new Date(), ...args.create };
      store.cursors.push(row);
      return row;
    },
  ),
  findUnique: vi.fn(
    async (args: { where: { contractId: string } }) =>
      store.cursors.find((c) => c.contractId === args.where.contractId) ?? null,
  ),
  update: vi.fn(async (args: { where: { contractId: string }; data: Partial<CursorRow> }) => {
    const row = store.cursors.find((c) => c.contractId === args.where.contractId);
    if (!row) throw new Error('Record to update not found');
    Object.assign(row, args.data);
    return row;
  }),
  deleteMany: vi.fn(async () => ({ count: 0 })),
};

vi.mock('@/db.js', () => ({
  db: {
    contractEvent: fakeContractEvent,
    eventIndexerCursor: fakeCursor,
  },
}));

// ─── External boundaries (no live network) ───────────────────────────────────

const rpc = vi.hoisted(() => ({ getContractEvents: vi.fn() }));
vi.mock('@/services/stellar-rpc.client.js', () => ({ stellarRpcClient: rpc }));
vi.mock('@/services/webhook.service.js', () => ({
  publishEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/config/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
// Rate limiting is covered elsewhere; keep these tests free of shared counters.
vi.mock('@/config/rateLimiter.js', () => ({
  publicReadRateLimiter: (_req: Request, _res: Response, next: NextFunction) => next(),
}));

// Imports must follow the mocks above.
const { default: indexerRouter } = await import('./indexer.js');
const indexerService = await import('@/services/indexer.service.js');
const { fetchContractEvents } = await import('@/services/horizon-poller.service.js');

// ─── Helpers ──────────────────────────────────────────────────────────────────

const CONTRACT = 'CONTRACT_A';
const OWNER = 'GOWNER_1';

/** A fresh Express app over the shared database — simulates a process restart. */
function bootApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/events', indexerRouter);
  app.use(
    (
      err: { statusCode?: number; message: string },
      _req: Request,
      res: Response,
      _next: NextFunction,
    ) => {
      res.status(err.statusCode ?? 500).json({ status: 'error', message: err.message });
    },
  );
  return app;
}

function event(
  overrides: Partial<{
    ledger: bigint;
    txIndex: number;
    eventIndex: number;
    eventName: string;
    owner: string;
    contractId: string;
  }> = {},
) {
  const { owner = OWNER, ...rest } = overrides;
  return {
    contractId: rest.contractId ?? CONTRACT,
    eventName: rest.eventName ?? 'WrkReg',
    ledger: rest.ledger ?? 100n,
    txIndex: rest.txIndex ?? 0,
    eventIndex: rest.eventIndex ?? 0,
    indexed: { owner },
    data: { ok: true },
  };
}

/** Horizon-style record as returned by the RPC client. */
function horizonRecord(index: number, ledger = 42, txIndex = 3) {
  return {
    id: String(index),
    contract_id: CONTRACT,
    paging_token: `${ledger}-${txIndex}-${index}`,
    topic: ['register'],
    value: { worker: index },
  };
}

beforeEach(() => {
  store.events.length = 0;
  store.cursors.length = 0;
  store.seq = 0;
  rpc.getContractEvents.mockReset();
  vi.clearAllMocks();
});

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('indexer routes — restart and replay recovery (#2068)', () => {
  it('serves the same events after a restart (state lives in the database, not the process)', async () => {
    await indexerService.ingestBatch([
      event({ ledger: 10n }),
      event({ ledger: 11n, eventIndex: 1 }),
    ]);

    const before = await request(bootApp()).get('/api/events').query({ contractId: CONTRACT });
    const afterRestart = await request(bootApp())
      .get('/api/events')
      .query({ contractId: CONTRACT });

    expect(before.status).toBe(200);
    expect(afterRestart.body).toEqual(before.body);
    expect(afterRestart.body.data.total).toBe(2);
  });

  it('replaying an already-indexed batch after restart is a no-op (idempotent state)', async () => {
    const batch = [
      event({ ledger: 10n }),
      event({ ledger: 11n, eventIndex: 1 }),
      event({ ledger: 12n }),
    ];
    expect(await indexerService.ingestBatch(batch)).toBe(3);

    // Restart, then the poller redelivers the same batch.
    const replayed = await indexerService.ingestBatch(batch);
    const res = await request(bootApp()).get('/api/events').query({ contractId: CONTRACT });

    expect(replayed).toBe(0);
    expect(res.body.data.total).toBe(3);
    expect(res.body.data.events).toHaveLength(3);
  });

  it('duplicate single-event upserts keep exactly one row per unique key', async () => {
    const e = event({ ledger: 55n, txIndex: 2, eventIndex: 1 });
    await indexerService.ingestContractEvent(e);
    await indexerService.ingestContractEvent(e);
    await indexerService.ingestContractEvent(e);

    const res = await request(bootApp()).get('/api/events').query({ contractId: CONTRACT });
    expect(res.body.data.total).toBe(1);
  });

  it('treats sibling events in the same ledger/tx as distinct rows', async () => {
    await indexerService.ingestBatch([
      event({ ledger: 42n, txIndex: 3, eventIndex: 0 }),
      event({ ledger: 42n, txIndex: 3, eventIndex: 1 }),
    ]);
    await indexerService.ingestBatch([
      event({ ledger: 42n, txIndex: 3, eventIndex: 0 }),
      event({ ledger: 42n, txIndex: 3, eventIndex: 1 }),
    ]);

    const res = await request(bootApp()).get('/api/events').query({ contractId: CONTRACT });
    expect(res.body.data.events.map((e: { eventIndex: number }) => e.eventIndex).sort()).toEqual([
      0, 1,
    ]);
  });

  it('cursor never regresses when an older checkpoint is replayed', async () => {
    await indexerService.getOrCreateCursor(CONTRACT);
    await indexerService.updateCursor(CONTRACT, 50n, 2);
    await indexerService.updateCursor(CONTRACT, 40n, 9); // stale replay after restart

    const res = await request(bootApp()).get(`/api/events/cursor/${CONTRACT}`);
    expect(res.body.data).toMatchObject({ ledger: '50', txIndex: 2 });
  });

  it('advances the cursor within the same ledger only when the tx index moves forward', async () => {
    await indexerService.getOrCreateCursor(CONTRACT);
    await indexerService.updateCursor(CONTRACT, 50n, 5);
    await indexerService.updateCursor(CONTRACT, 50n, 4);

    expect(await indexerService.getOrCreateCursor(CONTRACT)).toMatchObject({
      ledger: 50n,
      txIndex: 5,
    });
  });

  it('restarted poller resumes from the persisted cursor and does not duplicate events', async () => {
    rpc.getContractEvents.mockResolvedValue([horizonRecord(0), horizonRecord(1)]);

    // First run ingests two events and advances the cursor to 42-3.
    await fetchContractEvents(CONTRACT);
    expect(rpc.getContractEvents).toHaveBeenLastCalledWith(CONTRACT, undefined);

    // Simulated restart: the RPC re-serves the same page (overlap at the cursor boundary).
    await fetchContractEvents(CONTRACT);
    expect(rpc.getContractEvents).toHaveBeenLastCalledWith(CONTRACT, 42);

    const res = await request(bootApp()).get('/api/events').query({ contractId: CONTRACT });
    expect(res.body.data.total).toBe(2);
    expect(res.body.data.events.map((e: { eventIndex: number }) => e.eventIndex).sort()).toEqual([
      0, 1,
    ]);
    expect(await request(bootApp()).get(`/api/events/cursor/${CONTRACT}`)).toMatchObject({
      body: { data: { ledger: '42', txIndex: 3 } },
    });
  });

  it('does not move the cursor when the RPC returns no new records', async () => {
    rpc.getContractEvents.mockResolvedValue([]);
    await fetchContractEvents(CONTRACT);

    const cursor = await indexerService.getOrCreateCursor(CONTRACT);
    expect(cursor).toMatchObject({ ledger: 0n, txIndex: 0 });
    expect(fakeCursor.update).not.toHaveBeenCalled();
  });
});

describe('indexer routes — query contract (#2068)', () => {
  beforeEach(async () => {
    await indexerService.ingestBatch([
      event({ ledger: 10n, owner: OWNER }),
      event({ ledger: 20n, owner: 'GOTHER', eventIndex: 1 }),
      event({ ledger: 30n, owner: OWNER, eventIndex: 2 }),
      event({ ledger: 40n, eventName: 'Tip', owner: OWNER, eventIndex: 3 }),
    ]);
  });

  it('rejects requests without contractId with a 400 validation error', async () => {
    const res = await request(bootApp()).get('/api/events');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ status: 'error', message: 'contractId is required' });
  });

  it('paginates with limit and offset, newest ledger first', async () => {
    const page = await request(bootApp())
      .get('/api/events')
      .query({ contractId: CONTRACT, limit: '2', offset: '1' });

    expect(page.body.data.total).toBe(4);
    expect(page.body.data.limit).toBe(2);
    expect(page.body.data.offset).toBe(1);
    expect(page.body.data.events.map((e: { ledger: string }) => e.ledger)).toEqual(['30', '20']);
  });

  it('filters by eventName', async () => {
    const res = await request(bootApp())
      .get('/api/events')
      .query({ contractId: CONTRACT, eventName: 'Tip' });

    expect(res.body.data.total).toBe(1);
    expect(res.body.data.events[0].eventName).toBe('Tip');
  });

  it('returns worker registrations for an owner only, and is stable across a replay', async () => {
    const first = await request(bootApp()).get(
      `/api/events/worker-registrations/${CONTRACT}/${OWNER}`,
    );
    await indexerService.ingestBatch([event({ ledger: 10n, owner: OWNER })]); // duplicate delivery
    const second = await request(bootApp()).get(
      `/api/events/worker-registrations/${CONTRACT}/${OWNER}`,
    );

    expect(first.body.data.map((e: { ledger: string }) => e.ledger)).toEqual(['30', '10']);
    expect(second.body).toEqual(first.body);
  });
});
