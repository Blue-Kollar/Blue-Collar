import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { getLocale } from './format';

export { formatCurrency, formatNumber, getLocale, setLocale } from './format';

// Stellar-domain helpers now live in the shared SDK. Re-exported here so
// existing `@/lib/utils` imports keep working without a repo-wide rename.
// Subpath import: keeps the SDK root (clients, Stellar SDK) out of this module.
import {
  formatWalletAddress,
  formatXLM as formatXLMForLocale,
} from '@bluecollar/sdk/utils/stellar';

export {
  STROOPS_PER_XLM,
  MAX_DECIMAL_PLACES,
  formatWalletAddress,
  isValidStellarAddress,
} from '@bluecollar/sdk/utils/stellar';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(date: string | Date, opts?: Intl.DateTimeFormatOptions): string {
  return new Date(date).toLocaleDateString(getLocale(), {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...opts,
  });
}

export function truncate(str: string, maxLength: number): string {
  if (str.length <= maxLength) return str;
  return str.slice(0, maxLength).trimEnd() + '…';
}

// Show first N and last N chars of a Stellar address (account or muxed): GABC…WXYZ
export function formatStellarAddress(
  address: string,
  { prefixLength = 4, suffixLength = 4 }: { prefixLength?: number; suffixLength?: number } = {},
): string {
  return formatWalletAddress(address, { prefixLength, suffixLength });
}

/**
 * Locale-aware XLM formatter. The canonical (locale-agnostic) implementation
 * is in @bluecollar/sdk; this wrapper applies the app's active locale.
 */
export function formatXLM(stroops: number | bigint): string {
  return formatXLMForLocale(stroops, getLocale());
}

/**
 * Format an ISO timestamp as a short time string, e.g. "3:45 PM".
 * Centralises the inline toLocaleTimeString calls from MessageThread.tsx.
 * Closes #1209
 */
export function formatTime(iso: string | Date, opts?: Intl.DateTimeFormatOptions): string {
  return new Date(iso).toLocaleTimeString(getLocale(), {
    hour: 'numeric',
    minute: '2-digit',
    ...opts,
  });
}

/**
 * Format an ISO timestamp as a relative human-readable string,
 * e.g. "Just now", "5m ago", "3h ago", "2d ago", or a localised date
 * for anything older than `oldAfterDays` (default: 7 days).
 *
 * Centralises the ad-hoc `timeAgo` helpers that were previously duplicated
 * in ConversationList.tsx and notifications/page.tsx.
 * Closes #1209
 */
export function formatRelativeTime(iso: string | Date, oldAfterDays = 7): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < oldAfterDays) return `${days}d ago`;
  return date.toLocaleDateString(getLocale(), { month: 'short', day: 'numeric', year: 'numeric' });
}
