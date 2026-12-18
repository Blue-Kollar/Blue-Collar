/**
 * Integration tests for auth endpoints — packages/api/src/__tests__/integration/auth.unit.test.ts
 *
 * This file covers endpoints not exercised by auth.integration.test.ts:
 *   PUT /api/auth/reset-password
 *   PUT /api/auth/verify-account
 *   POST /api/auth/refresh
 *   POST /api/auth/resend-verification
 *
 * Suites for POST /api/auth/register, POST /api/auth/login,
 * DELETE /api/auth/logout, GET /api/auth/me, and
 * POST /api/auth/forgot-password have been removed — they duplicate
 * coverage already provided by auth.integration.test.ts at the same
 * HTTP-stack abstraction level.
 *
 * Issue: #2062
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';

// ─── Env setup ────────────────────────────────────────────────────────────────
process.env.JWT_SECRET = 'test-integration-secret';
process.env.APP_URL = 'http://localhost:3000';
process.env.NODE_ENV = 'test';

// ─── Mocks (must come before imports that use mocked modules) ─────────────────

vi.mock('../../db.js', () => ({
  db: {
    user: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    refreshToken: {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}));

vi.mock('../../config/env.js', () => ({
  env: {
    JWT_SECRET: 'test-integration-secret',
    DATABASE_URL: 'postgresql://localhost:5432/test',
    PORT: 3000,
    GOOGLE_CLIENT_ID: 'test-google-client-id',
    GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
    MAIL_HOST: 'smtp.test.local',
    MAIL_PORT: 587,
    MAIL_USER: 'test-user',
    MAIL_PASS: 'test-pass',
    APP_URL: 'http://localhost:3000',
  },
}));

vi.mock('../../mailer/transport.js', () => ({
  transporter: {
    sendMail: vi.fn().mockResolvedValue({ messageId: 'test-message-id' }),
  },
}));

vi.mock('../../mailer/index.js', () => ({
  sendVerificationEmail: vi.fn().mockResolvedValue(undefined),
  sendPasswordResetEmail: vi.fn().mockResolvedValue(undefined),
  sendModerationEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../config/redis.js', () => ({
  redis: {
    connect: vi.fn().mockResolvedValue(undefined),
    ping: vi.fn().mockResolvedValue('PONG'),
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue('OK'),
    del: vi.fn().mockResolvedValue(1),
    quit: vi.fn().mockResolvedValue(undefined),
  },
  cacheMetrics: { hits: 0, misses: 0 },
}));

vi.mock('../../monitoring/tracing.js', () => ({
  initializeTracing: vi.fn(),
}));

vi.mock('../../services/reminder.service.js', () => ({
  startReminderScheduler: vi.fn(),
}));

vi.mock('../../services/horizon-poller.service.js', () => ({
  startHorizonPoller: vi.fn(),
}));

vi.mock('../../monitoring/business-metrics.js', () => ({
  metricsRecorder: { startPeriodicSync: vi.fn() },
}));

vi.mock('../../config/passport.js', () => ({
  default: {
    initialize: () => (_req: any, _res: any, next: any) => next(),
    authenticate: () => (_req: any, _res: any, next: any) => next(),
    use: vi.fn(),
  },
}));

// ─── Imports (after mocks) ────────────────────────────────────────────────────

import { db } from '@/db.js';
import app from '@/index.js';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 'user-test-1',
    email: 'alice@example.com',
    firstName: 'Alice',
    lastName: 'Smith',
    role: 'user',
    verified: true,
    password: '$argon2id$v=19$m=65536,t=3,p=4$somesalt$somehash',
    googleId: null,
    walletAddress: null,
    avatar: null,
    bio: null,
    phone: null,
    locationId: null,
    resetToken: null,
    resetTokenExpiry: null,
    verificationToken: null,
    verificationTokenExpiry: null,
    twoFactorEnabled: false,
    twoFactorSecret: null,
    twoFactorBackupCodes: [],
    referralCode: null,
    onboardingCompleted: false,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

// ─── PUT /api/auth/reset-password ─────────────────────────────────────────────

describe('PUT /api/auth/reset-password', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns 200 on successful password reset', async () => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const user = makeUser({
      resetToken: tokenHash,
      resetTokenExpiry: new Date(Date.now() + 60000),
    });

    vi.mocked(db.user.findFirst).mockResolvedValue(user as never);
    vi.mocked(db.user.update).mockResolvedValue(user as never);

    const res = await request(app).put('/api/auth/reset-password').send({
      token: rawToken,
      password: 'NewSecurePass123!',
    });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
    expect(res.body.message).toBe('Password reset successful');
  });

  it('returns 400 for invalid or expired token', async () => {
    vi.mocked(db.user.findFirst).mockResolvedValue(null as never);

    const res = await request(app).put('/api/auth/reset-password').send({
      token: 'invalid-token',
      password: 'NewSecurePass123!',
    });

    expect(res.status).toBe(400);
    expect(res.body.status).toBe('error');
  });

  it('returns 422 when token or password is missing', async () => {
    const res = await request(app).put('/api/auth/reset-password').send({
      token: 'some-token',
    });

    expect(res.status).toBe(422);
  });
});

// ─── PUT /api/auth/verify-account ─────────────────────────────────────────────

describe('PUT /api/auth/verify-account', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns 400 when token is missing', async () => {
    const res = await request(app).put('/api/auth/verify-account').send({});

    expect(res.status).toBe(400);
    expect(res.body.status).toBe('error');
  });

  it('returns 400 for an invalid token', async () => {
    const res = await request(app).put('/api/auth/verify-account').send({ token: 'invalid-token' });

    expect(res.status).toBe(400);
  });

  it('returns 200 when email is successfully verified', async () => {
    const rawToken = jwt.sign(
      { id: 'user-test-1', purpose: 'email-verify' },
      'test-integration-secret',
      { expiresIn: '24h' },
    );
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const user = makeUser({
      verified: false,
      verificationToken: tokenHash,
      verificationTokenExpiry: new Date(Date.now() + 86400000),
    });

    vi.mocked(db.user.findUnique).mockResolvedValue(user as never);
    vi.mocked(db.user.update).mockResolvedValue({ ...user, verified: true } as never);

    const res = await request(app).put('/api/auth/verify-account').send({ token: rawToken });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
    expect(res.body.message).toMatch(/verified/i);
  });

  it('returns 200 for already-verified account', async () => {
    const rawToken = jwt.sign(
      { id: 'user-test-1', purpose: 'email-verify' },
      'test-integration-secret',
      { expiresIn: '24h' },
    );
    const user = makeUser({ verified: true });
    vi.mocked(db.user.findUnique).mockResolvedValue(user as never);

    const res = await request(app).put('/api/auth/verify-account').send({ token: rawToken });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/already verified/i);
  });
});

// ─── POST /api/auth/refresh ───────────────────────────────────────────────────

describe('POST /api/auth/refresh', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns 400 when refreshToken is missing', async () => {
    const res = await request(app).post('/api/auth/refresh').send({});

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/refreshToken is required/i);
  });

  it('returns 401 for invalid refresh token', async () => {
    vi.mocked(db.refreshToken.findUnique).mockResolvedValue(null as never);

    const res = await request(app).post('/api/auth/refresh').send({
      refreshToken: 'invalid-refresh-token',
    });

    expect(res.status).toBe(401);
  });

  it('returns 200 with new token pair for valid refresh token', async () => {
    const rawToken = crypto.randomBytes(40).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const user = makeUser();

    vi.mocked(db.refreshToken.findUnique).mockResolvedValue({
      id: 'rt-1',
      userId: user.id,
      tokenHash,
      revokedAt: null,
      expiresAt: new Date(Date.now() + 86400000),
    } as never);
    vi.mocked(db.refreshToken.update).mockResolvedValue({ id: 'rt-1' } as never);
    vi.mocked(db.user.findUnique).mockResolvedValue(user as never);
    vi.mocked(db.refreshToken.create).mockResolvedValue({ id: 'rt-2' } as never);

    const res = await request(app).post('/api/auth/refresh').send({
      refreshToken: rawToken,
    });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
    expect(res.body.token).toBeDefined();
    expect(res.body.refreshToken).toBeDefined();
  });
});

// ─── POST /api/auth/resend-verification ───────────────────────────────────────

describe('POST /api/auth/resend-verification', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns 200 for any email (prevents enumeration)', async () => {
    vi.mocked(db.user.findUnique).mockResolvedValue(null as never);

    const res = await request(app)
      .post('/api/auth/resend-verification')
      .send({ email: 'ghost@example.com' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
  });

  it('resends email for unverified user and returns 200', async () => {
    const user = makeUser({ verified: false });
    vi.mocked(db.user.findUnique).mockResolvedValue(user as never);
    vi.mocked(db.user.update).mockResolvedValue({ ...user, verificationToken: 'hash' } as never);

    const res = await request(app)
      .post('/api/auth/resend-verification')
      .send({ email: 'alice@example.com' });

    expect(res.status).toBe(200);
  });

  it('returns 422 when email is missing', async () => {
    const res = await request(app).post('/api/auth/resend-verification').send({});

    expect(res.status).toBe(422);
  });
});
