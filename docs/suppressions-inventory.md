# Suppressions and TODO inventory

Tracks every `eslint-disable`, `@ts-ignore`, `@ts-expect-error` and `TODO` in the repository (issue #2097). Every suppression must carry a reason on the same line, following the conventions in `eslint-base-rules.js` and `packages/sdk/docs/TYPE-SUPPRESSIONS.md`.

Re-run the inventory with:

```bash
git grep -n -I -E "@ts-ignore|@ts-nocheck|@ts-expect-error|eslint-disable|TODO|FIXME" -- ':!pnpm-lock.yaml' ':!CHANGELOG.md'
```

## Status

Counts after merging `main` (checked with `git grep` on the merged tree):

| Kind | Count | Disposition |
| --- | --- | --- |
| `eslint-disable` directives without a reason | 0 | Every directive carries a `-- <reason>` justification. |
| `eslint-disable` directives with a reason | 77 | Includes the complexity and size justifications in `docs/complexity-offenders.md`. |
| `@ts-expect-error` in source and tests | 2 | Both have a specific reason. |
| `@ts-ignore` in source | 0 | Forbidden. The SDK guard test (`packages/sdk/src/__tests__/no-ts-suppressions.test.ts`) enforces this for the SDK. |
| `TODO` in docs | 1 | Ticket needed, see below. |

The per-location tables below are the inventory as it stood when #2097 was first implemented. Some entries were removed by later upstream changes (for example, the `any` removals in #2082). Re-run the command above for the current list.

## Source suppressions

### `@typescript-eslint/no-explicit-any`

| Location | Reason |
| --- | --- |
| `packages/api/src/__tests__/helpers/fake-repositories.ts` (3 classes) | In-memory test doubles keep loose signatures for partial test data. |
| `packages/api/src/container/types.ts` (6 members) | Untyped Prisma-style delegate surface; callers narrow the results. Stronger typing is open work. |
| `packages/app/src/components/WorkerMap.tsx` (2) | Leaflet internals are not typed. |

### `@typescript-eslint/no-unused-vars`

| Location | Reason |
| --- | --- |
| `packages/api/src/services/auth.service.di.test.ts` | Destructuring removes `password` from the returned object. |
| `packages/api/src/services/user.service.di.test.ts` | Same as above. |

### `react-hooks/exhaustive-deps`

| Location | Reason |
| --- | --- |
| `packages/app/src/app/[locale]/auth-callback/page.tsx` | Effect depends on a subset of values by design. |
| `packages/app/src/app/[locale]/dashboard/page.tsx` | Effect depends on a subset of values by design. |
| `packages/app/src/components/ReviewsSection.tsx` | Effect depends on a subset of values by design. |
| `packages/app/src/hooks/useAsyncState.ts` | Only the function identity drives re-runs. |

### `@next/next/no-img-element`

| Location | Reason |
| --- | --- |
| `packages/app/src/components/ImageLightbox.tsx` | Dynamic full-size source; `next/image` sizing does not apply. |
| `packages/app/src/components/WorkerMap.tsx` | Dynamic map-popup source; `next/image` sizing does not apply. |

### Other

| Location | Rule | Reason |
| --- | --- | --- |
| `packages/app/src/components/LazyRoute.tsx` | `no-console` | Chunk-load failures are surfaced to the console. |
| `packages/mobile/src/app/(tabs)/__tests__/DiscoveryScreen.test.tsx` | `@typescript-eslint/no-require-imports` | `require()` runs after jest mocks are registered. |
| `packages/test-utils/src/express/index.ts` | `@typescript-eslint/no-var-requires` | `jsonwebtoken` is loaded lazily. |
| `packages/test-utils/src/factories/index.ts` | `@typescript-eslint/no-var-requires` | `@faker-js/faker` is loaded lazily. |

### `@ts-expect-error` with a reason

| Location | Reason |
| --- | --- |
| `packages/api/src/services/search.service.test.ts` | Simulates an untyped caller outside the allowed sort union. |
| `packages/monitoring/tests/alerts.test.ts` | Exercises the default branch. |

## TODOs

| Location | Text | Disposition |
| --- | --- | --- |
| `docs/api-contract-testing.md` | Reconciling `@bluecollar/types` with the API contract | Open. Needs a tracked issue before the doc is updated. |

## Notes

- `eslint-base-rules.js` and `packages/sdk/docs/TYPE-SUPPRESSIONS.md` contain directive examples in comments. They are documentation, not suppressions.
