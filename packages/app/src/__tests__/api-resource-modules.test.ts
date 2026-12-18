/**
 * Resource-split API client (issue #1986): a shared fetch wrapper in
 * lib/api/client.ts, with per-resource modules that call it and type their
 * responses.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { buildUrl, request, TOKEN_KEY, HttpError, NetworkError } from '@/lib/api/client';
import * as authApi from '@/lib/api/auth';
import * as jobsApi from '@/lib/api/jobs';
import * as paymentsApi from '@/lib/api/payments';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('API fetch wrapper (#1986)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('builds absolute URLs from paths with or without a leading slash', () => {
    expect(buildUrl('/v1/jobs')).toMatch(/\/v1\/jobs$/);
    expect(buildUrl('v1/jobs')).toMatch(/\/v1\/jobs$/);
    expect(buildUrl('https://example.com/x')).toBe('https://example.com/x');
  });

  it('attaches the stored JWT as a Bearer token', async () => {
    localStorage.setItem(TOKEN_KEY, 'abc123');
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await request('/v1/ping');
    const [, init] = fetchMock.mock.calls[0];
    expect((init as RequestInit).headers).toMatchObject({ Authorization: 'Bearer abc123' });
  });

  it('serialises JSON bodies and sets Content-Type', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    vi.stubGlobal('fetch', fetchMock);
    await request('/v1/things', { method: 'POST', body: { a: 1 } });
    const [, init] = fetchMock.mock.calls[0];
    expect((init as RequestInit).body).toBe('{"a":1}');
    expect((init as RequestInit).headers).toMatchObject({ 'Content-Type': 'application/json' });
  });

  it('throws HttpError carrying the server message and status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ message: 'Nope' }, 422)));
    await expect(request('/v1/things')).rejects.toBeInstanceOf(HttpError);
    await request('/v1/things').catch((err: HttpError) => {
      expect(err.message).toBe('Nope');
      expect(err.status).toBe(422);
    });
  });

  it('throws NetworkError when fetch rejects', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(request('/v1/things')).rejects.toBeInstanceOf(NetworkError);
  });
});

describe('Resource modules (#1986)', () => {
  it('exposes auth, jobs and payments as separate modules', () => {
    expect(typeof authApi.login).toBe('function');
    expect(typeof jobsApi.getJobs).toBe('function');
    expect(typeof paymentsApi.getInvoice).toBe('function');
  });

  it('jobs module requests the jobs resource path', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: [] }));
    vi.stubGlobal('fetch', fetchMock);
    await jobsApi.getJob('job-7');
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/v1\/jobs\/job-7$/);
    expect((init as RequestInit).method ?? 'GET').toBe('GET');
    vi.unstubAllGlobals();
  });

  it('jobs module encodes list filters into the query string', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: [], total: 0 }));
    vi.stubGlobal('fetch', fetchMock);
    await jobsApi.getJobs({ search: 'plumber', page: 2, minBudget: undefined });
    const [url] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('search=plumber');
    expect(String(url)).toContain('page=2');
    expect(String(url)).not.toContain('minBudget');
    vi.unstubAllGlobals();
  });

  it('auth module posts login credentials to the auth endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ token: 't' }));
    vi.stubGlobal('fetch', fetchMock);
    await authApi.login('a@b.co', 'pw');
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/auth\/login$|\/v1\/auth\/login$/);
    expect((init as RequestInit).method).toBe('POST');
    expect(JSON.parse((init as RequestInit).body as string)).toMatchObject({
      email: 'a@b.co',
      password: 'pw',
    });
    vi.unstubAllGlobals();
  });
});
