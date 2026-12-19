/**
 * Tests for packages/test-utils/src/factories/index.ts
 *
 * Issue #2057 — Typed user, worker, job, payment factories
 *
 * Covers:
 *  - userFactory, authUserFactory, categoryFactory, workerFactory, reviewFactory
 *  - jobFactory, paymentFactory (new)
 *  - stellarAddressFactory
 *  - Each factory applies overrides correctly
 *  - Each factory produces deterministic, well-typed output
 */
import { describe, it, expect } from 'vitest';
import {
  authUserFactory,
  categoryFactory,
  jobFactory,
  paymentFactory,
  reviewFactory,
  stellarAddressFactory,
  userFactory,
  workerFactory,
} from '../src/factories/index';

// ─── userFactory ─────────────────────────────────────────────────────────────

describe('userFactory', () => {
  it('returns a user with all required fields', () => {
    const user = userFactory();
    expect(user.id).toBeTruthy();
    expect(user.email).toContain('@');
    expect(user.firstName).toBeTruthy();
    expect(user.lastName).toBeTruthy();
    expect(user.role).toBe('user');
    expect(user.verified).toBe(true);
    expect(user.createdAt).toBeInstanceOf(Date);
    expect(user.updatedAt).toBeInstanceOf(Date);
  });

  it('applies overrides', () => {
    const user = userFactory({ role: 'admin', verified: false, email: 'custom@test.com' });
    expect(user.role).toBe('admin');
    expect(user.verified).toBe(false);
    expect(user.email).toBe('custom@test.com');
  });

  it('produces different ids per call', () => {
    const a = userFactory();
    const b = userFactory();
    expect(a.id).not.toBe(b.id);
  });

  it('defaults avatar and walletAddress to null', () => {
    const user = userFactory();
    expect(user.avatar).toBeNull();
    expect(user.walletAddress).toBeNull();
  });
});

// ─── authUserFactory ──────────────────────────────────────────────────────────

describe('authUserFactory', () => {
  it('returns an auth user with required fields', () => {
    const user = authUserFactory();
    expect(user.id).toBeTruthy();
    expect(user.email).toContain('@');
    expect(user.role).toBe('user');
  });

  it('applies overrides', () => {
    const user = authUserFactory({ role: 'curator' });
    expect(user.role).toBe('curator');
  });
});

// ─── categoryFactory ──────────────────────────────────────────────────────────

describe('categoryFactory', () => {
  it('returns a category with all required fields', () => {
    const cat = categoryFactory();
    expect(cat.id).toBeTruthy();
    expect(cat.name).toBeTruthy();
    expect(cat.slug).toBe(cat.name.toLowerCase());
    expect(cat.createdAt).toBeInstanceOf(Date);
    expect(cat.updatedAt).toBeInstanceOf(Date);
  });

  it('applies overrides', () => {
    const cat = categoryFactory({ name: 'Welder', slug: 'welder' });
    expect(cat.name).toBe('Welder');
    expect(cat.slug).toBe('welder');
  });
});

// ─── workerFactory ────────────────────────────────────────────────────────────

describe('workerFactory', () => {
  it('returns a worker with all required fields', () => {
    const worker = workerFactory();
    expect(worker.id).toBeTruthy();
    expect(worker.name).toBeTruthy();
    expect(worker.categoryId).toBeTruthy();
    expect(worker.curatorId).toBeTruthy();
    expect(worker.isActive).toBe(true);
    expect(worker.isVerified).toBe(false);
    expect(worker.createdAt).toBeInstanceOf(Date);
  });

  it('applies overrides', () => {
    const worker = workerFactory({ isActive: false, isVerified: true });
    expect(worker.isActive).toBe(false);
    expect(worker.isVerified).toBe(true);
  });

  it('walletAddress starts with G and is 56 chars', () => {
    const worker = workerFactory();
    expect(worker.walletAddress).toHaveLength(56);
    expect(worker.walletAddress!.startsWith('G')).toBe(true);
  });
});

// ─── reviewFactory ────────────────────────────────────────────────────────────

describe('reviewFactory', () => {
  it('returns a review with all required fields', () => {
    const review = reviewFactory();
    expect(review.id).toBeTruthy();
    expect(review.rating).toBeGreaterThanOrEqual(1);
    expect(review.rating).toBeLessThanOrEqual(5);
    expect(review.workerId).toBeTruthy();
    expect(review.authorId).toBeTruthy();
    expect(review.createdAt).toBeInstanceOf(Date);
  });

  it('applies overrides', () => {
    const review = reviewFactory({ rating: 5, comment: 'Excellent' });
    expect(review.rating).toBe(5);
    expect(review.comment).toBe('Excellent');
  });
});

// ─── jobFactory ───────────────────────────────────────────────────────────────

describe('jobFactory', () => {
  it('returns a job with all required fields', () => {
    const job = jobFactory();
    expect(job.id).toBeTruthy();
    expect(job.title).toBeTruthy();
    expect(job.description).toBeTruthy();
    expect(job.budget).toBeGreaterThan(0);
    expect(job.status).toBe('open');
    expect(job.categoryId).toBeTruthy();
    expect(job.posterId).toBeTruthy();
    expect(job.workerId).toBeNull();
    expect(job.createdAt).toBeInstanceOf(Date);
    expect(job.updatedAt).toBeInstanceOf(Date);
  });

  it('applies status override', () => {
    const job = jobFactory({ status: 'in_progress' });
    expect(job.status).toBe('in_progress');
  });

  it('applies budget override', () => {
    const job = jobFactory({ budget: 999 });
    expect(job.budget).toBe(999);
  });

  it('allows linking a worker', () => {
    const workerId = 'worker-uuid-123';
    const job = jobFactory({ workerId, status: 'in_progress' });
    expect(job.workerId).toBe(workerId);
    expect(job.status).toBe('in_progress');
  });

  it('produces different ids per call', () => {
    const a = jobFactory();
    const b = jobFactory();
    expect(a.id).not.toBe(b.id);
  });

  it('allows all valid status values', () => {
    const statuses = ['open', 'in_progress', 'completed', 'cancelled'] as const;
    for (const status of statuses) {
      const job = jobFactory({ status });
      expect(job.status).toBe(status);
    }
  });
});

// ─── paymentFactory ───────────────────────────────────────────────────────────

describe('paymentFactory', () => {
  it('returns a payment with all required fields', () => {
    const payment = paymentFactory();
    expect(payment.id).toBeTruthy();
    expect(payment.amount).toBeGreaterThan(0);
    expect(payment.currency).toBe('XLM');
    expect(payment.status).toBe('pending');
    expect(payment.txHash).toBeNull();
    expect(payment.payerId).toBeTruthy();
    expect(payment.payeeId).toBeTruthy();
    expect(payment.jobId).toBeNull();
    expect(payment.createdAt).toBeInstanceOf(Date);
    expect(payment.updatedAt).toBeInstanceOf(Date);
  });

  it('applies status override', () => {
    const payment = paymentFactory({ status: 'completed' });
    expect(payment.status).toBe('completed');
  });

  it('applies amount override', () => {
    const payment = paymentFactory({ amount: 500 });
    expect(payment.amount).toBe(500);
  });

  it('applies txHash override', () => {
    const hash = 'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890';
    const payment = paymentFactory({ txHash: hash });
    expect(payment.txHash).toBe(hash);
  });

  it('allows linking a job', () => {
    const jobId = 'job-uuid-456';
    const payment = paymentFactory({ jobId });
    expect(payment.jobId).toBe(jobId);
  });

  it('produces different ids per call', () => {
    const a = paymentFactory();
    const b = paymentFactory();
    expect(a.id).not.toBe(b.id);
  });

  it('allows all valid status values', () => {
    const statuses = ['pending', 'completed', 'failed', 'refunded'] as const;
    for (const status of statuses) {
      const payment = paymentFactory({ status });
      expect(payment.status).toBe(status);
    }
  });
});

// ─── stellarAddressFactory ────────────────────────────────────────────────────

describe('stellarAddressFactory', () => {
  it('returns a 56-character string starting with G', () => {
    const addr = stellarAddressFactory();
    expect(addr).toHaveLength(56);
    expect(addr.startsWith('G')).toBe(true);
  });

  it('produces different addresses per call', () => {
    const a = stellarAddressFactory();
    const b = stellarAddressFactory();
    expect(a).not.toBe(b);
  });
});
