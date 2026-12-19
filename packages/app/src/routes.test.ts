import { describe, it, expect } from 'vitest';
import {
  ROUTES,
  routeBuilders,
  routeEntries,
  publicRoutes,
  protectedRoutes,
  isStaticRoute,
  isPublicRoute,
  isProtectedRoute,
  workerDetailPath,
  categoryDetailPath,
  isProtectedPath,
  getLoginPath,
} from './routes';

describe('ROUTES', () => {
  it('defines expected static paths', () => {
    expect(ROUTES.home).toBe('/');
    expect(ROUTES.dashboard).toBe('/dashboard');
    expect(ROUTES.wallet).toBe('/wallet');
    expect(ROUTES.profile).toBe('/profile');
    expect(ROUTES.privacy).toBe('/privacy');
    expect(ROUTES.terms).toBe('/terms');
    expect(ROUTES.howItWorks).toBe('/how-it-works');
    expect(ROUTES.categories).toBe('/categories');
    expect(ROUTES.login).toBe('/auth/login');
    expect(ROUTES.register).toBe('/auth/register');
  });
});

describe('routeBuilders', () => {
  it('builds worker detail paths', () => {
    expect(routeBuilders.workerDetail('abc-123')).toBe('/workers/abc-123');
  });

  it('encodes worker ids', () => {
    expect(routeBuilders.workerDetail('a/b c')).toBe('/workers/a%2Fb%20c');
  });

  it('builds category detail paths', () => {
    expect(routeBuilders.categoryDetail('plumbing')).toBe('/categories/plumbing');
  });

  it('encodes category slugs', () => {
    expect(routeBuilders.categoryDetail('home & garden')).toBe('/categories/home%20%26%20garden');
  });
});

describe('convenience path helpers', () => {
  it('workerDetailPath matches routeBuilders.workerDetail', () => {
    expect(workerDetailPath('x')).toBe(routeBuilders.workerDetail('x'));
  });

  it('categoryDetailPath matches routeBuilders.categoryDetail', () => {
    expect(categoryDetailPath('y')).toBe(routeBuilders.categoryDetail('y'));
  });
});

describe('routeEntries', () => {
  it('contains an entry for every static route', () => {
    const paths = routeEntries.map((e) => e.path);
    for (const path of Object.values(ROUTES)) {
      expect(paths).toContain(path);
    }
  });

  it('marks home as public', () => {
    const home = routeEntries.find((e) => e.path === ROUTES.home);
    expect(home?.isPublic).toBe(true);
  });

  it('marks dashboard as protected', () => {
    const dashboard = routeEntries.find((e) => e.path === ROUTES.dashboard);
    expect(dashboard?.isPublic).toBe(false);
  });
});

describe('publicRoutes', () => {
  it('includes public paths', () => {
    expect(publicRoutes).toContain(ROUTES.home);
    expect(publicRoutes).toContain(ROUTES.login);
    expect(publicRoutes).toContain(ROUTES.register);
    expect(publicRoutes).toContain(ROUTES.privacy);
    expect(publicRoutes).toContain(ROUTES.terms);
    expect(publicRoutes).toContain(ROUTES.howItWorks);
    expect(publicRoutes).toContain(ROUTES.categories);
  });

  it('excludes protected paths', () => {
    expect(publicRoutes).not.toContain(ROUTES.dashboard);
    expect(publicRoutes).not.toContain(ROUTES.wallet);
    expect(publicRoutes).not.toContain(ROUTES.profile);
  });
});

describe('protectedRoutes', () => {
  it('includes protected paths', () => {
    expect(protectedRoutes).toContain(ROUTES.dashboard);
    expect(protectedRoutes).toContain(ROUTES.wallet);
    expect(protectedRoutes).toContain(ROUTES.profile);
  });

  it('excludes public paths', () => {
    expect(protectedRoutes).not.toContain(ROUTES.home);
    expect(protectedRoutes).not.toContain(ROUTES.login);
  });
});

describe('isStaticRoute', () => {
  it('returns true for known static routes', () => {
    expect(isStaticRoute(ROUTES.home)).toBe(true);
    expect(isStaticRoute(ROUTES.dashboard)).toBe(true);
  });

  it('returns false for unknown routes', () => {
    expect(isStaticRoute('/unknown')).toBe(false);
    expect(isStaticRoute('/workers/abc')).toBe(false);
  });
});

describe('isPublicRoute', () => {
  it('returns true for public routes', () => {
    expect(isPublicRoute(ROUTES.home)).toBe(true);
    expect(isPublicRoute(ROUTES.login)).toBe(true);
  });

  it('returns false for protected routes', () => {
    expect(isPublicRoute(ROUTES.dashboard)).toBe(false);
  });
});

describe('isProtectedRoute', () => {
  it('returns true for protected routes', () => {
    expect(isProtectedRoute(ROUTES.dashboard)).toBe(true);
    expect(isProtectedRoute(ROUTES.wallet)).toBe(true);
  });

  it('returns false for public routes', () => {
    expect(isProtectedRoute(ROUTES.home)).toBe(false);
  });
});

describe('isProtectedPath', () => {
  it('flags protected routes under any locale prefix', () => {
    expect(isProtectedPath('/en/dashboard')).toBe(true);
    expect(isProtectedPath('/fr/wallet')).toBe(true);
  });

  it('flags nested paths beneath a protected route', () => {
    expect(isProtectedPath('/en/wallet/history')).toBe(true);
  });

  it('does not flag public routes or lookalike prefixes', () => {
    expect(isProtectedPath('/en/workers')).toBe(false);
    expect(isProtectedPath('/en')).toBe(false);
    expect(isProtectedPath('/en/dashboards')).toBe(false);
  });
});

describe('getLoginPath', () => {
  it('builds a locale-prefixed login path', () => {
    expect(getLoginPath('es')).toBe('/es/auth/login');
  });

  it('defaults to the en locale', () => {
    expect(getLoginPath()).toBe('/en/auth/login');
  });
});
