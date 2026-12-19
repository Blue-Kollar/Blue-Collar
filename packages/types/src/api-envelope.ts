// API response envelope and pagination shapes.
//
//
// ─── Null / undefined convention (#1297) ─────────────────────────────────────
//
// These types sit at the API/client boundary and are serialised to/from JSON.
// JSON has `null` but not `undefined`, so fields that may be absent in a JSON
// response are typed as `T | null` (Prisma-originated nullable columns) or as
// optional (`T?`) when they are truly absent rather than explicitly cleared.
//
// Rule of thumb:
//   • Use `string | null`  — field exists in the DB schema as nullable and the
//     API sends `null` when no value is set (Prisma columns, JSON payloads).
//   • Use `field?: T`      — field may be omitted entirely from the response
//     (e.g., pagination meta is absent on single-item responses).
//   • Do NOT use `null` for internal/service-layer types that never reach JSON.
//     Those live in packages/api and should use `undefined` per
//     docs/NULL_UNDEFINED_CONVENTIONS.md.
//
// Changing existing `string | null` fields to `string | undefined` would be a
// breaking API contract change and is deliberately deferred per that doc.
// ─────────────────────────────────────────────────────────────────────────────

/** Standard API envelope returned by all endpoints. */
export interface ApiResponse<T = undefined> {
  data?: T;
  meta?: Meta;
  /** 'success' on 2xx, 'error' on 4xx/5xx responses. */
  status: 'success' | 'error';
  code: number;
  message?: string;
  token?: string;
}

export interface Meta {
  total: number;
  page: number;
  limit: number;
  pages: number;
}

/** Paginated list response. */
export interface PaginatedResult<T> {
  data: T[];
  meta: Meta;
}

/** Paginated list response. */
export type PaginatedResponse<T> = ApiResponse<T[]> & { meta: Meta };
