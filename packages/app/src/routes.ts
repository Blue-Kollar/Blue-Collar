/**
 * Centralized routing configuration.
 *
 * All application routes are defined here as a single source of truth.
 * Use the typed `ROUTES` map and the helper functions below instead of
 * hardcoding path strings throughout the app.
 */

/**
 * Static route paths that take no parameters.
 */
export const ROUTES = {
  home: '/',
  dashboard: '/dashboard',
  wallet: '/wallet',
  profile: '/profile',
  privacy: '/privacy',
  terms: '/terms',
  howItWorks: '/how-it-works',
  categories: '/categories',
  login: '/auth/login',
  register: '/auth/register',
} as const;

/**
 * Parameterized route builders. Each function returns a fully-formed path.
 */
export const routeBuilders = {
  /**
   * Detail page for a specific worker.
   * @example workerDetail('abc-123') => '/workers/abc-123'
   */
  workerDetail: (workerId: string): string => `/workers/${encodeURIComponent(workerId)}`,

  /**
   * Category listing page for a specific category.
   * @example categoryDetail('plumbing') => '/categories/plumbing'
   */
  categoryDetail: (categorySlug: string): string =>
    `/categories/${encodeURIComponent(categorySlug)}`,
} as const;

/**
 * Union type of all static route paths.
 */
export type StaticRoute = (typeof ROUTES)[keyof typeof ROUTES];

/**
 * Union type of all parameterized route builder names.
 */
export type RouteBuilderName = keyof typeof routeBuilders;

/**
 * A route entry used for sitemap generation and navigation.
 */
export interface RouteEntry {
  /** The path for the route. */
  path: string;
  /** Optional human-readable label. */
  label?: string;
  /** Whether the route is publicly accessible (no auth required). */
  isPublic: boolean;
}

/**
 * All static routes as an array of entries, useful for menus and sitemaps.
 */
export const routeEntries: readonly RouteEntry[] = [
  { path: ROUTES.home, label: 'Home', isPublic: true },
  { path: ROUTES.howItWorks, label: 'How It Works', isPublic: true },
  { path: ROUTES.categories, label: 'Categories', isPublic: true },
  { path: ROUTES.privacy, label: 'Privacy', isPublic: true },
  { path: ROUTES.terms, label: 'Terms', isPublic: true },
  { path: ROUTES.login, label: 'Log In', isPublic: true },
  { path: ROUTES.register, label: 'Register', isPublic: true },
  { path: ROUTES.dashboard, label: 'Dashboard', isPublic: false },
  { path: ROUTES.wallet, label: 'Wallet', isPublic: false },
  { path: ROUTES.profile, label: 'Profile', isPublic: false },
] as const;

/**
 * List of public route paths (no authentication required).
 * Used for sitemap generation and public navigation.
 */
export const publicRoutes: readonly string[] = routeEntries
  .filter((entry) => entry.isPublic)
  .map((entry) => entry.path);

/**
 * List of protected route paths (authentication required).
 */
export const protectedRoutes: readonly string[] = routeEntries
  .filter((entry) => !entry.isPublic)
  .map((entry) => entry.path);

/**
 * Type guard to check whether a given path is a known static route.
 */
export function isStaticRoute(path: string): path is StaticRoute {
  return (Object.values(ROUTES) as readonly string[]).includes(path);
}

/**
 * Type guard to check whether a given path is a public route.
 */
export function isPublicRoute(path: string): boolean {
  return publicRoutes.includes(path);
}

/**
 * Type guard to check whether a given path is a protected route.
 */
export function isProtectedRoute(path: string): boolean {
  return protectedRoutes.includes(path);
}

/**
 * Build a worker detail path.
 * Convenience re-export of `routeBuilders.workerDetail`.
 */
export const workerDetailPath = routeBuilders.workerDetail;

/**
 * Build a category detail path.
 * Convenience re-export of `routeBuilders.categoryDetail`.
 */
export const categoryDetailPath = routeBuilders.categoryDetail;

/** Locale segments the middleware recognises as a path prefix. */
const LOCALE_PREFIX = /^\/(en|fr|es|pt)(?=\/|$)/;

/**
 * Remove a leading locale segment: `/en/dashboard` becomes `/dashboard`
 * and `/fr` becomes `/`.
 */
function stripLocale(pathname: string): string {
  const rest = pathname.replace(LOCALE_PREFIX, '');
  return rest === '' ? '/' : rest;
}

/**
 * Whether a locale-prefixed pathname (e.g. `/en/dashboard`) requires auth.
 * Matches a protected route exactly or any path beneath it.
 */
export function isProtectedPath(pathname: string): boolean {
  const path = stripLocale(pathname);
  return protectedRoutes.some((route) => path === route || path.startsWith(`${route}/`));
}

/** Locale-prefixed login path used when redirecting unauthenticated users. */
export function getLoginPath(locale: string = 'en'): string {
  return `/${locale}${ROUTES.login}`;
}
