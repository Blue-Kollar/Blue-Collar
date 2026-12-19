import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterEach, beforeEach, expect, it, describe, vi } from 'vitest';
import { fetchContractEvents } from '@/services/horizon-poller.service.js';
import { getOrCreateCursor, queryEvents } from '@/services/indexer.service.js';

const state = vi.hoisted(() => ({
  client: undefined as unknown,
  fetch: vi.fn(),
  failCheckpoint: false,
  failures: 0,
}));

vi.mock('@/db.js', () => ({
  get db() {
    return state.client;
  },
}));
vi.mock('@/services/stellar-rpc.client.js', () => ({
  stellarRpcClient: { getContractEvents: state.fetch },
}));
vi.mock('@/services/webhook.service.js', () => ({ publishEvent: vi.fn() }));
vi.mock('@/config/logger.js', () => ({ logger: { error: vi.fn() } }));

describe.runIf(process.env.TEST_DATABASE_URL)('indexer recovery with PostgreSQL', () => {
  const contractId = randomUUID();
  let prisma: PrismaClient;

  beforeEach(async () => {
    state.failCheckpoint = false;
    state.failures = 0;
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.TEST_DATABASE_URL }),
    });
    state.client = prisma.$extends({
      query: {
        eventIndexerCursor: {
          async $allOperations({ operation, args, query }) {
            if (state.failCheckpoint && (operation === 'update' || operation === 'updateMany')) {
              state.failures++;
              throw new Error('Checkpoint unavailable');
            }
            return query(args);
          },
        },
      },
    });
    await getOrCreateCursor(contractId);
  });

  afterEach(async () => {
    try {
      await prisma.contractEvent.deleteMany({ where: { contractId } });
      await prisma.eventIndexerCursor.deleteMany({ where: { contractId } });
    } finally {
      await prisma.$disconnect();
    }
  });

  beforeEach(() => {
    const records = [0, 1].map((index) => ({
      id: String(index),
      contract_id: contractId,
      paging_token: `42-3-${index}`,
      topic: ['register'],
      value: { worker: index },
    }));
    state.fetch.mockResolvedValue(records);
  });

  it('rolls back event writes on checkpoint failure', async () => {
    state.failCheckpoint = true;
    await fetchContractEvents(contractId);
    expect(state.failures).toBeGreaterThan(0);
    expect(await getOrCreateCursor(contractId)).toMatchObject({ ledger: 0n, txIndex: 0 });
    expect((await queryEvents(contractId)).total).toBe(0);
  });

  it('retains distinct sibling events across replays', async () => {
    await fetchContractEvents(contractId);
    expect(state.fetch).toHaveBeenLastCalledWith(contractId, undefined);
    expect(await getOrCreateCursor(contractId)).toMatchObject({ ledger: 42n, txIndex: 3 });

    await fetchContractEvents(contractId);
    expect(state.fetch).toHaveBeenLastCalledWith(contractId, 42);
    const { events, total } = await queryEvents(contractId);
    expect(total).toBe(2);
    expect(events.map((event) => event.eventIndex).sort()).toEqual([0, 1]);
  });
});
