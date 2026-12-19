/**
 * Pagination limits for list controllers — issue #2031
 *
 * Verifies that messages, bookmarks and bookings:
 *  - keep the existing page/limit query params
 *  - default to page 1 / limit 20 when params are absent or invalid
 *  - cap oversized limits at 100 instead of passing them through
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

vi.mock('@/services/messaging.service.js', () => ({
  getUserConversations: vi.fn().mockResolvedValue({ data: [], meta: {} }),
}));
vi.mock('@/services/bookmark.service.js', () => ({
  listBookmarks: vi.fn().mockResolvedValue({ data: [], meta: {} }),
}));
vi.mock('@/services/booking.service.js', () => ({
  getRequesterBookings: vi.fn().mockResolvedValue({ data: [], meta: {} }),
  getWorkerBookings: vi.fn().mockResolvedValue({ data: [], meta: {} }),
}));

import * as bookingService from '@/services/booking.service.js';
import * as bookmarkService from '@/services/bookmark.service.js';
import * as messagingService from '@/services/messaging.service.js';
import { getMyBookings } from './bookings.js';
import { listMyBookmarks } from './bookmarks.js';
import { getConversations } from './messages.js';

function call(handler: (req: any, res: any, next: any) => unknown, query: Record<string, string>) {
  const req = { query, user: { id: 'user-1' }, params: {} } as unknown as Request;
  const res = { json: vi.fn(), status: vi.fn().mockReturnThis() } as unknown as Response;
  const next = vi.fn();
  return Promise.resolve(handler(req, res, next)).then(() => ({ req, res, next }));
}

describe('list pagination caps (#2031)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('GET conversations', () => {
    it('passes page and limit through unchanged', async () => {
      await call(getConversations, { page: '3', limit: '10' });
      expect(messagingService.getUserConversations).toHaveBeenCalledWith('user-1', 3, 10);
    });

    it('uses defaults when params are missing', async () => {
      await call(getConversations, {});
      expect(messagingService.getUserConversations).toHaveBeenCalledWith('user-1', 1, 20);
    });

    it('caps an oversized limit at 100', async () => {
      await call(getConversations, { limit: '5000' });
      expect(messagingService.getUserConversations).toHaveBeenCalledWith('user-1', 1, 100);
    });
  });

  describe('GET bookmarks', () => {
    it('passes page and limit through unchanged', async () => {
      await call(listMyBookmarks, { page: '2', limit: '15' });
      expect(bookmarkService.listBookmarks).toHaveBeenCalledWith('user-1', 2, 15);
    });

    it('falls back to defaults for non-numeric input and clamps negatives to 1', async () => {
      await call(listMyBookmarks, { page: 'abc', limit: '-4' });
      expect(bookmarkService.listBookmarks).toHaveBeenCalledWith('user-1', 1, 1);
      await call(listMyBookmarks, { page: 'abc', limit: 'xyz' });
      expect(bookmarkService.listBookmarks).toHaveBeenLastCalledWith('user-1', 1, 20);
    });

    it('caps an oversized limit at 100', async () => {
      await call(listMyBookmarks, { limit: '1000' });
      expect(bookmarkService.listBookmarks).toHaveBeenCalledWith('user-1', 1, 100);
    });
  });

  describe('GET bookings', () => {
    it('passes page and limit through to the requester list', async () => {
      await call(getMyBookings, { page: '4', limit: '25' });
      expect(bookingService.getRequesterBookings).toHaveBeenCalledWith(
        'user-1',
        expect.objectContaining({ page: 4, limit: 25 }),
      );
    });

    it('caps an oversized limit at 100', async () => {
      await call(getMyBookings, { limit: '999' });
      expect(bookingService.getRequesterBookings).toHaveBeenCalledWith(
        'user-1',
        expect.objectContaining({ limit: 100 }),
      );
    });
  });
});
