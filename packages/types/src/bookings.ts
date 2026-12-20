// Bookings and booking request/query shapes.

import type { BookingStatus } from './status.js';

// ─── Bookings ─────────────────────────────────────────────────────────────────

export interface Booking {
  id: string;
  workerId: string;
  clientId: string;
  status: BookingStatus;
  scheduledAt?: string | null;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBookingBody {
  workerId: string;
  scheduledAt?: string;
  notes?: string;
}

export interface UpdateBookingBody {
  status?: BookingStatus;
  scheduledAt?: string;
  notes?: string;
}

export interface BookingQuery {
  page?: number;
  limit?: number;
  status?: BookingStatus;
  workerId?: string;
  clientId?: string;
}

export interface CreateBookingInput {
  workerId: string;
  requesterId: string;
  startTime: string;
  endTime: string;
  timezone?: string;
  note?: string;
  serviceDescription?: string;
}
