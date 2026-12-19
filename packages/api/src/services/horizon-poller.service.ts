/**
 * Horizon Poller — background job that polls Stellar Horizon for contract events
 * and dispatches them to registered webhook subscribers and the event indexer.
 *
 * Polls every POLL_INTERVAL_MS (default 30s). Uses database cursor to track
 * last processed ledger/transaction so restarts are safe and no events are missed.
 */
import { config } from '@/config/config.js';
import { logger } from '@/config/logger.js';
import { nowUtc, parseUtcDate, addUtcMs, formatUtcIso } from '@/utils/date.js';
import * as indexerService from './indexer.service.js';
import { stellarRpcClient } from './stellar-rpc.client.js';
import { publishEvent } from './webhook.service.js';

const REGISTRY_CONTRACT_ID = config.stellar.registryContractId;
const MARKET_CONTRACT_ID = config.stellar.marketContractId;
const POLL_INTERVAL_MS = 30_000;

let pollTimer: ReturnType<typeof setTimeout> | null = null;

/** Map Horizon contract event topics to internal event names */
function resolveEventName(contractId: string, topic: string | string[]): string | null {
  const topicStr = Array.isArray(topic) ? topic[0] : topic;
  if (contractId === REGISTRY_CONTRACT_ID) {
    if (topicStr === 'register') return 'worker.registered';
    if (topicStr === 'toggle') return 'worker.toggled';
  }
  if (contractId === MARKET_CONTRACT_ID) {
    if (topicStr === 'tip') return 'tip.sent';
    if (topicStr === 'feetaken') return 'fee.taken';
  }
  if (contractId === REGISTRY_CONTRACT_ID || contractId === MARKET_CONTRACT_ID) {
    // Handle payment events with expanded topics
    if (topicStr === 'pay') return 'payment.completed';
  }
  return null;
}

/** @internal — exported for use by the jobs/horizon-poller.job.ts module */
// eslint-disable-next-line complexity -- pre-existing offender; split tracked in docs/complexity-offenders.md
export async function fetchContractEvents(contractId: string): Promise<void> {
  if (!contractId) return;

  try {
    // Get cursor from database
    const cursor = await indexerService.getOrCreateCursor(contractId);

    const records = await stellarRpcClient.getContractEvents(
      contractId,
      cursor.ledger > 0 ? Number(cursor.ledger) : undefined,
    );
    let lastLedger = cursor.ledger;
    let lastTxIndex = cursor.txIndex;

    for (const record of records) {
      try {
        // Extract ledger info from paging token (format: ledger-txindex-eventindex)
        const parts = record.paging_token.split('-');
        const ledger = BigInt(parts[0] || cursor.ledger);
        const txIndex = parseInt(parts[1] || '0');
        const eventIndex = parseInt(parts[2] || '0');

        // Ingest event into database
        const topic = record.topic?.[0] ?? '';
        await indexerService.ingestContractEvent({
          contractId: record.contract_id,
          eventName: topic,
          ledger,
          txIndex,
          eventIndex,
          indexed: { topic: record.topic },
          data: record.value as Record<string, unknown>,
        });

        // Publish to webhooks
        const eventName = resolveEventName(record.contract_id, topic);
        if (eventName) {
          await publishEvent(eventName, {
            contractId: record.contract_id,
            topic: record.topic,
            value: record.value,
            eventId: record.id,
          }).catch((err) => logger.error({ err, eventName }, 'Failed to publish webhook event'));
        }

        lastLedger = ledger;
        lastTxIndex = txIndex;
      } catch (err) {
        // Stop at the first failed write. Continuing would let the cursor move
        // past this record and skip it permanently; ingestion is idempotent, so
        // the next poll safely re-fetches from the last good checkpoint.
        logger.error({ err, record }, 'Failed to process event');
        break;
      }
    }

    // Only checkpoint forward progress
    const advanced =
      lastLedger > cursor.ledger || (lastLedger === cursor.ledger && lastTxIndex > cursor.txIndex);
    if (records.length > 0 && advanced) {
      await indexerService.updateCursor(contractId, lastLedger, lastTxIndex);
    }
  } catch (err) {
    logger.error({ err, contractId }, 'Horizon fetch error for contract');
  }
}

async function poll(): Promise<void> {
  try {
    await Promise.all([
      fetchContractEvents(REGISTRY_CONTRACT_ID),
      fetchContractEvents(MARKET_CONTRACT_ID),
    ]);
  } catch (err) {
    logger.warn({ err }, 'Horizon poll cycle error');
  } finally {
    pollTimer = setTimeout(poll, POLL_INTERVAL_MS);
  }
}

/** Start the Horizon polling background job */
export function startHorizonPoller(): void {
  if (!REGISTRY_CONTRACT_ID && !MARKET_CONTRACT_ID) {
    logger.info(
      'Horizon poller skipped — no contract IDs configured (REGISTRY_CONTRACT_ID / MARKET_CONTRACT_ID)',
    );
    return;
  }
  logger.info({ REGISTRY_CONTRACT_ID, MARKET_CONTRACT_ID }, 'Starting Horizon poller');
  pollTimer = setTimeout(poll, 0);
}

/** Stop the Horizon polling background job (useful in tests) */
export function stopHorizonPoller(): void {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
}
