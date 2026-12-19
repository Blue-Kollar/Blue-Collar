import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('configuration at module initialization', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each(['DATABASE_URL', 'JWT_SECRET', 'GOOGLE_CLIENT_SECRET', 'MAIL_PASS'])(
    'rejects startup without %s before consumers receive config',
    async (key) => {
      vi.stubEnv(key, undefined);
      await expect(import('./config.js')).rejects.toThrow(`Config error: ${key}`);
    },
  );

  it('shares the validated startup values with legacy consumers even after env changes', async () => {
    vi.stubEnv('PORT', '4060');
    vi.stubEnv('MAIL_PORT', '2525');
    vi.stubEnv('ALLOWED_ORIGINS', 'https://one.test, https://two.test');
    const { config } = await import('./config.js');

    vi.stubEnv('PORT', 'invalid');
    vi.stubEnv('MAIL_PORT', '0');
    vi.stubEnv('ALLOWED_ORIGINS', 'https://later.test');
    const { env } = await import('./env.js');

    expect(config.port).toBe(4060);
    expect(config.mail.port).toBe(2525);
    expect(config.allowedOrigins).toEqual(['https://one.test', 'https://two.test']);
    expect(env.PORT).toBe(config.port);
    expect(env.MAIL_PORT).toBe(config.mail.port);
    expect(env.ALLOWED_ORIGINS).toEqual(config.allowedOrigins);
  });
});
