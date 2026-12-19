# Complexity and file-size offenders

Records every file or function that exceeds the limits in `eslint-base-rules.js` (issue #2098):

- `max-lines`: 500 lines, ignoring blank lines and comments.
- `complexity`: cyclomatic complexity of 15.

These limits are enforced as `error` in the api, app, sdk and types ESLint configs. Each offender is kept as it is and carries an inline justification, in the form `eslint-disable-next-line complexity -- ...` above the function, or `eslint-disable max-lines -- ...` at the top of the file. The justification points back to this document.

The line numbers below are the line of the function, or the first line of the file for `max-lines`, as ESLint reports them against the code before the inline comments were added.

Re-check with the package lint commands, for example `pnpm --filter @bluecollar/api lint`. Any new `max-lines` or `complexity` error must be fixed or justified inline and added to the table above.

## Offenders

| File | Line | Rule | Measured |
| --- | --- | --- | --- |
| `packages/api/src/__tests__/integration/contracts.integration.test.ts` | 597 | `max-lines` | 627 lines (max 500) |
| `packages/api/src/__tests__/integration/jobs.integration.test.ts` | 606 | `max-lines` | 625 lines (max 500) |
| `packages/api/src/clients/mock-stellar-rpc-server.ts` | 154 | `complexity` | 19 (max 15) |
| `packages/api/src/clients/mock-stellar-rpc-server.ts` | 239 | `complexity` | 18 (max 15) |
| `packages/api/src/clients/mock-stellar-rpc-server.ts` | 278 | `complexity` | 17 (max 15) |
| `packages/api/src/controllers/handler-error-paths.test.ts` | 636 | `max-lines` | 648 lines (max 500) |
| `packages/api/src/controllers/workers.ts` | 290 | `complexity` | 16 (max 15) |
| `packages/api/src/controllers/workers.ts` | 324 | `complexity` | 16 (max 15) |
| `packages/api/src/middleware/rate-limit.ts` | 82 | `complexity` | 18 (max 15) |
| `packages/api/src/openapi/spec.ts` | 578 | `max-lines` | 966 lines (max 500) |
| `packages/api/src/repositories/worker.repository.ts` | 172 | `complexity` | 20 (max 15) |
| `packages/api/src/services/analytics/export.service.ts` | 35 | `complexity` | 20 (max 15) |
| `packages/api/src/services/analytics/export.service.ts` | 114 | `complexity` | 17 (max 15) |
| `packages/api/src/services/analytics/worker.service.ts` | 161 | `complexity` | 20 (max 15) |
| `packages/api/src/services/csv-import.service.ts` | 55 | `complexity` | 24 (max 15) |
| `packages/api/src/services/notification.service.test.ts` | 690 | `max-lines` | 593 lines (max 500) |
| `packages/api/src/services/recommendation.service.ts` | 26 | `complexity` | 16 (max 15) |
| `packages/api/src/services/search.service.ts` | 53 | `complexity` | 29 (max 15) |
| `packages/api/src/services/worker-query.service.ts` | 25 | `complexity` | 26 (max 15) |
| `packages/api/src/services/worker-query.service.ts` | 125 | `complexity` | 22 (max 15) |
| `packages/api/src/services/worker.service.test.ts` | 657 | `max-lines` | 564 lines (max 500) |
| `packages/app/src/app/[locale]/auth/register/page.tsx` | 15 | `complexity` | 20 (max 15) |
| `packages/app/src/app/[locale]/dashboard/admin/users/page.tsx` | 26 | `complexity` | 21 (max 15) |
| `packages/app/src/app/[locale]/dashboard/workers/[id]/edit/page.tsx` | 21 | `complexity` | 16 (max 15) |
| `packages/app/src/components/Form/FileUpload.tsx` | 22 | `complexity` | 22 (max 15) |
| `packages/app/src/components/ProfilePreview.tsx` | 26 | `complexity` | 17 (max 15) |
| `packages/app/src/components/ReviewsSection.tsx` | 24 | `complexity` | 16 (max 15) |
| `packages/app/src/components/Table/Table.tsx` | 70 | `complexity` | 19 (max 15) |
| `packages/app/src/components/TipModal.tsx` | 28 | `complexity` | 28 (max 15) |
| `packages/app/src/components/WorkerCard.tsx` | 17 | `complexity` | 18 (max 15) |
| `packages/app/src/components/WorkerForm.tsx` | 105 | `complexity` | 16 (max 15) |
| `packages/app/src/components/WorkersDiscovery.tsx` | 47 | `complexity` | 17 (max 15) |
| `packages/app/src/components/wallet/TransactionHistory.tsx` | 47 | `complexity` | 17 (max 15) |
| `packages/app/src/lib/errors.ts` | 159 | `complexity` | 25 (max 15) |
| `packages/sdk/src/__tests__/sdk.error-retry.test.ts` | 665 | `max-lines` | 502 lines (max 500) |

## Plan

Split these into smaller functions or modules in follow-up work, starting with the largest `complexity` values (`search.service.ts`, `worker-query.service.ts`, `csv-import.service.ts`, `parseApiError`, `TipModal`). When an offender is split, remove its `eslint-disable` comment in the same change.
