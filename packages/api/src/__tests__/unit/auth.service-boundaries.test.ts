// Closes #2021

import { describe, it, expect, vi, beforeEach } from 'vitest';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

// ── Mocks ─────────────────────────────────────────────────────────────────────

vi.mock('../../repositories/user.repository.js', () => ({
  userRepository: {},
}));

vi.mock('../../config/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
}));

import { createAuthSessionService } from '../../services/auth-session.service.js';
import {
  createAuthRecoveryService,
  generateVerificationToken,
} from '../../services/auth-recovery.service.js';
import { generateRefreshToken } from '../../services/auth-session.service.js';
import { config } from '../../config/config.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

function sha256(value: string) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function makeDb() {
  return {
    refreshToken: {
      findUnique: vi.fn().mockResolvedValue(null),
      update: vi.fn().mockResolvedValue({}),
      create: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  };
}

function makeUserRepo() {
  return {
    findById: vi.fn().mockResolvedValue({ id: 'user-1', email: 'a@b.co', role: 'USER' }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ── Refresh-token session concerns ────────────────────────────────────────────

describe('auth session: refresh tokens', () => {
  it('generateRefreshToken stores only a SHA-256 hash of the raw token', () => {
    const { raw, hash, expiresAt } = generateRefreshToken();

    expect(raw).not.toBe(hash);
    expect(hash).toBe(sha256(raw));
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('rotateRefreshToken rejects an unknown token with 401', async () => {
    const db = makeDb();
    const service = createAuthSessionService({
      userRepository: makeUserRepo() as any,
      db: db as any,
    });

    await expect(service.rotateRefreshToken('not-a-real-token')).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(db.refreshToken.findUnique).toHaveBeenCalledWith({
      where: { tokenHash: sha256('not-a-real-token') },
    });
    expect(db.refreshToken.create).not.toHaveBeenCalled();
  });

  it('rotateRefreshToken rejects a revoked token with 401 and issues nothing', async () => {
    const db = makeDb();
    db.refreshToken.findUnique.mockResolvedValue({
      id: 'rt-1',
      userId: 'user-1',
      revokedAt: new Date(Date.now() - 1000),
      expiresAt: new Date(Date.now() + 60_000),
    });
    const service = createAuthSessionService({
      userRepository: makeUserRepo() as any,
      db: db as any,
    });

    await expect(service.rotateRefreshToken('revoked-token')).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(db.refreshToken.create).not.toHaveBeenCalled();
  });

  it('rotateRefreshToken rejects an expired token with 401', async () => {
    const db = makeDb();
    db.refreshToken.findUnique.mockResolvedValue({
      id: 'rt-2',
      userId: 'user-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() - 60_000),
    });
    const service = createAuthSessionService({
      userRepository: makeUserRepo() as any,
      db: db as any,
    });

    await expect(service.rotateRefreshToken('expired-token')).rejects.toMatchObject({
      statusCode: 401,
    });
  });

  it('rotateRefreshToken revokes the presented token and issues a new pair', async () => {
    const db = makeDb();
    db.refreshToken.findUnique.mockResolvedValue({
      id: 'rt-3',
      userId: 'user-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const service = createAuthSessionService({
      userRepository: makeUserRepo() as any,
      db: db as any,
    });

    const result = await service.rotateRefreshToken('valid-token');

    expect(db.refreshToken.update).toHaveBeenCalledWith({
      where: { id: 'rt-3' },
      data: { revokedAt: expect.any(Date) },
    });
    expect(db.refreshToken.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'user-1', tokenHash: expect.any(String) }),
    });
    expect(result.refreshToken).toEqual(expect.any(String));
    expect(result.refreshToken).not.toBe('valid-token');
    expect(result.token).toEqual(expect.any(String));
  });

  it('issued access tokens are JWTs signed with the configured secret and carry no purpose claim', async () => {
    const db = makeDb();
    db.refreshToken.findUnique.mockResolvedValue({
      id: 'rt-4',
      userId: 'user-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const service = createAuthSessionService({
      userRepository: makeUserRepo() as any,
      db: db as any,
    });

    const { token } = await service.rotateRefreshToken('valid-token-2');
    const payload = jwt.verify(token, config.auth.jwtSecret) as Record<string, unknown>;

    expect(payload.id).toBe('user-1');
    expect(payload.purpose).toBeUndefined();
  });
});

// ── Recovery-token concerns (kept separate from session tokens) ──────────────

describe('auth recovery: verification tokens', () => {
  it('generateVerificationToken produces a JWT tagged with the email-verify purpose', () => {
    const { raw, hash } = generateVerificationToken('user-42');
    const payload = jwt.verify(raw, config.auth.jwtSecret) as { id: string; purpose: string };

    expect(payload.id).toBe('user-42');
    expect(payload.purpose).toBe('email-verify');
    expect(hash).toBe(sha256(raw));
  });

  it('verifyAccount rejects a token that has the right signature but the wrong purpose', async () => {
    const wrongPurpose = jwt.sign({ id: 'user-1', purpose: 'access' }, config.auth.jwtSecret);
    const db = makeDb();
    const service = createAuthRecoveryService({
      userRepository: makeUserRepo() as any,
      mailer: { sendVerificationEmail: vi.fn(), sendPasswordResetEmail: vi.fn() } as any,
      db: db as any,
    });

    await expect(service.verifyAccount(wrongPurpose)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('verifyAccount rejects a session refresh token, which is not a JWT', async () => {
    const { raw } = generateRefreshToken();
    const service = createAuthRecoveryService({
      userRepository: makeUserRepo() as any,
      mailer: { sendVerificationEmail: vi.fn(), sendPasswordResetEmail: vi.fn() } as any,
      db: makeDb() as any,
    });

    await expect(service.verifyAccount(raw)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('resetPassword rejects an unknown reset token without touching sessions', async () => {
    const db = makeDb();
    const service = createAuthRecoveryService({
      userRepository: makeUserRepo() as any,
      mailer: { sendVerificationEmail: vi.fn(), sendPasswordResetEmail: vi.fn() } as any,
      db: db as any,
    });

    await expect(
      service.resetPassword('unknown-reset-token', 'NewPassword!123'),
    ).rejects.toBeDefined();
    expect(db.refreshToken.updateMany).not.toHaveBeenCalled();
  });
});
