// Closes #2020

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BookingStatus } from '@bluecollar/types';

// ── Mocks ─────────────────────────────────────────────────────────────────────
// The default repository is mocked so the module never touches Prisma; each
// test injects its own fake repository through createBookingService.

vi.mock('../../repositories/booking.repository.js', () => ({
  bookingRepository: {},
}));

vi.mock('../../queue/index.js', () => ({
  enqueueNotification: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../config/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
}));

import { enqueueNotification } from '../../queue/index.js';
import { createBookingService } from '../../services/booking.service.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

const FUTURE_DAY = '2035-03-05'; // a Tuesday (UTC)

function iso(time: string) {
  return `${FUTURE_DAY}T${time}:00.000Z`;
}

function makeRepo(overrides: Record<string, unknown> = {}) {
  const repo: Record<string, any> = {
    findWorkerById: vi.fn().mockResolvedValue({ id: 'worker-1', userId: 'worker-user-1' }),
    findAvailabilityByWorkerAndDay: vi.fn().mockResolvedValue([]),
    findConflicting: vi.fn().mockResolvedValue([]),
    createBooking: vi.fn(async (data: Record<string, unknown>) => ({
      id: 'booking-1',
      ...data,
      worker: { userId: 'worker-user-1' },
      requester: { firstName: 'Alice' },
    })),
    findBookingWithWorker: vi.fn(),
    findBookingWithCancelInfo: vi.fn(),
    updateBooking: vi.fn(async (_id: string, data: Record<string, unknown>) => ({
      id: _id,
      ...data,
    })),
    findWorkerBookings: vi.fn().mockResolvedValue([]),
    findRequesterBookings: vi.fn().mockResolvedValue([]),
    ...overrides,
  };
  return repo;
}

const baseInput = {
  workerId: 'worker-1',
  requesterId: 'requester-1',
  startTime: iso('10:00'),
  endTime: iso('11:00'),
  timezone: 'UTC',
  note: undefined,
  serviceDescription: 'Pipe repair',
};

beforeEach(() => {
  vi.clearAllMocks();
});

// ── Availability rules (pure, persistence-independent) ────────────────────────

describe('booking availability rules', () => {
  it('accepts a slot fully inside an availability window', async () => {
    const repo = makeRepo({
      findAvailabilityByWorkerAndDay: vi
        .fn()
        .mockResolvedValue([{ startTime: '09:00', endTime: '17:00' }]),
    });
    const service = createBookingService({ bookingRepository: repo as any });

    await expect(service.createBooking(baseInput as any)).resolves.toBeDefined();
    expect(repo.createBooking).toHaveBeenCalledTimes(1);
  });

  it('rejects a slot that extends beyond the availability window with 409', async () => {
    const repo = makeRepo({
      findAvailabilityByWorkerAndDay: vi
        .fn()
        .mockResolvedValue([{ startTime: '09:00', endTime: '10:30' }]),
    });
    const service = createBookingService({ bookingRepository: repo as any });

    await expect(service.createBooking(baseInput as any)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(repo.createBooking).not.toHaveBeenCalled();
  });

  it('treats a worker with no availability rows as unrestricted', async () => {
    const repo = makeRepo({ findAvailabilityByWorkerAndDay: vi.fn().mockResolvedValue([]) });
    const service = createBookingService({ bookingRepository: repo as any });

    await expect(service.createBooking(baseInput as any)).resolves.toBeDefined();
  });

  it('rejects an end time that is not after the start time with 400', async () => {
    const repo = makeRepo();
    const service = createBookingService({ bookingRepository: repo as any });

    await expect(
      service.createBooking({ ...baseInput, endTime: iso('09:00') } as any),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('rejects booking yourself with 400', async () => {
    const repo = makeRepo();
    const service = createBookingService({ bookingRepository: repo as any });

    await expect(
      service.createBooking({ ...baseInput, requesterId: 'worker-1' } as any),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

// ── Overlap prevention (transactional) ────────────────────────────────────────

describe('booking overlap prevention', () => {
  it('rejects a slot that overlaps an existing booking with 409', async () => {
    const repo = makeRepo({
      findConflicting: vi
        .fn()
        .mockResolvedValue([
          { startTime: new Date(iso('10:30')), endTime: new Date(iso('11:30')) },
        ]),
    });
    const service = createBookingService({ bookingRepository: repo as any });

    await expect(service.createBooking(baseInput as any)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(repo.createBooking).not.toHaveBeenCalled();
    expect(enqueueNotification).not.toHaveBeenCalled();
  });

  it('allows back-to-back bookings that only touch at a boundary', async () => {
    const repo = makeRepo({
      findConflicting: vi
        .fn()
        .mockResolvedValue([
          { startTime: new Date(iso('09:00')), endTime: new Date(iso('10:00')) },
        ]),
    });
    const service = createBookingService({ bookingRepository: repo as any });

    await expect(service.createBooking(baseInput as any)).resolves.toBeDefined();
  });

  it('runs the conflict check and the insert inside the repository transaction', async () => {
    const tx = makeRepo();
    const repo = makeRepo({
      transaction: vi.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
    });
    const service = createBookingService({ bookingRepository: repo as any });

    await service.createBooking(baseInput as any);

    expect(repo.transaction).toHaveBeenCalledTimes(1);
    expect(tx.findConflicting).toHaveBeenCalledWith('worker-1', expect.any(Date), expect.any(Date));
    expect(tx.createBooking).toHaveBeenCalledTimes(1);
    expect(enqueueNotification).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'booking_request', userId: 'worker-user-1' }),
    );
  });

  it('does not persist or notify when the transaction callback fails', async () => {
    const tx = makeRepo({
      findConflicting: vi
        .fn()
        .mockResolvedValue([
          { startTime: new Date(iso('10:00')), endTime: new Date(iso('11:00')) },
        ]),
    });
    const repo = makeRepo({
      transaction: vi.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
    });
    const service = createBookingService({ bookingRepository: repo as any });

    await expect(service.createBooking(baseInput as any)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(tx.createBooking).not.toHaveBeenCalled();
    expect(enqueueNotification).not.toHaveBeenCalled();
  });
});

// ── Thin-adapter contract: role branching and HTTP-facing behaviour ───────────

describe('booking listing and status transitions', () => {
  it('getMyBookings lists worker bookings for the WORKER role', async () => {
    const repo = makeRepo();
    const service = createBookingService({ bookingRepository: repo as any });

    await service.getMyBookings('user-1', 'WORKER', { page: 2, limit: 5 });

    expect(repo.findWorkerBookings).toHaveBeenCalledWith('user-1', {
      page: 2,
      limit: 5,
      status: undefined,
    });
    expect(repo.findRequesterBookings).not.toHaveBeenCalled();
  });

  it('getMyBookings lists requester bookings for any other role', async () => {
    const repo = makeRepo();
    const service = createBookingService({ bookingRepository: repo as any });

    await service.getMyBookings('user-1', 'USER');

    expect(repo.findRequesterBookings).toHaveBeenCalledWith('user-1', {
      page: 1,
      limit: 20,
      status: undefined,
    });
    expect(repo.findWorkerBookings).not.toHaveBeenCalled();
  });

  it('confirmBooking rejects a caller who is not the assigned worker with 403', async () => {
    const repo = makeRepo({
      findBookingWithWorker: vi.fn().mockResolvedValue({
        id: 'booking-1',
        workerId: 'worker-1',
        requesterId: 'requester-1',
        status: BookingStatus.Pending,
        startTime: new Date(iso('10:00')),
      }),
    });
    const service = createBookingService({ bookingRepository: repo as any });

    await expect(service.confirmBooking('booking-1', 'someone-else')).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(repo.updateBooking).not.toHaveBeenCalled();
  });

  it('confirmBooking only confirms bookings that are still pending', async () => {
    const repo = makeRepo({
      findBookingWithWorker: vi.fn().mockResolvedValue({
        id: 'booking-1',
        workerId: 'worker-1',
        requesterId: 'requester-1',
        status: BookingStatus.Cancelled,
        startTime: new Date(iso('10:00')),
      }),
    });
    const service = createBookingService({ bookingRepository: repo as any });

    await expect(service.confirmBooking('booking-1', 'worker-1')).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('cancelBooking forbids users who are neither requester nor worker', async () => {
    const repo = makeRepo({
      findBookingWithCancelInfo: vi.fn().mockResolvedValue({
        id: 'booking-1',
        requesterId: 'requester-1',
        worker: { userId: 'worker-user-1' },
        status: BookingStatus.Pending,
        startTime: new Date(iso('10:00')),
      }),
    });
    const service = createBookingService({ bookingRepository: repo as any });

    await expect(service.cancelBooking('booking-1', 'stranger')).rejects.toMatchObject({
      statusCode: 403,
    });
  });
});
