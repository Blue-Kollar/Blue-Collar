# Complexity and file-size offenders

Records every file or function that exceeds the limits in `eslint-base-rules.js` (issue #2098):

- `max-lines`: 500 lines, ignoring blank lines and comments.
- `complexity`: cyclomatic complexity of 15.

These limits are enforced as `error` in the api, app, sdk and types ESLint configs. Each offender is kept as it is and carries an inline justification, in the form `eslint-disable-next-line complexity -- ...` above the function, or `eslint-disable max-lines -- ...` at the top of the file. The justification points back to this document.

Current state after merging `main`: the `app`, `sdk` and `types` packages have no offenders. Several offenders recorded in the original #2098 pass were split upstream and are no longer listed.

Re-check with the package lint commands, for example `pnpm --filter @bluecollar/api lint`. Any new `max-lines` or `complexity` error must be fixed or justified inline and added to the table below.

## Offenders

| File | Line | Rule | Measured |
| --- | --- | --- | --- |
| `packages/api/src/controllers/workers.ts` | 290 | `complexity` | 16 (max 15) |
| `packages/api/src/controllers/workers.ts` | 324 | `complexity` | 16 (max 15) |
| `packages/api/src/repositories/worker.repository.ts` | 172 | `complexity` | 20 (max 15) |
| `packages/api/src/services/horizon-poller.service.ts` | 40 | `complexity` | 16 (max 15) |
| `packages/api/src/services/notification.service.test.ts` | 690 | `max-lines` | 593 lines (max 500) |

## Plan

Split these into smaller functions or modules in follow-up work, starting with the largest `complexity` value (`worker.repository.ts`). When an offender is split, remove its `eslint-disable` comment in the same change.
