/**
 * Client/server logger for the app package (#2090).
 *
 * This is the only module allowed to call `console` directly; every other
 * file must import `logger` from here. The `no-console` exemption for this
 * file is a targeted override in `.eslintrc.js`, not a weakening of the shared
 * baseline in `eslint-base-rules.js`.
 *
 * Debug output is suppressed in production builds. Error and warning output
 * is always emitted so that failures remain visible in browser and server logs.
 */

type LogArgs = unknown[];

const isProduction = process.env.NODE_ENV === 'production';

export const logger = {
  debug(...args: LogArgs): void {
    if (!isProduction) console.debug(...args);
  },
  info(...args: LogArgs): void {
    if (!isProduction) console.info(...args);
  },
  warn(...args: LogArgs): void {
    console.warn(...args);
  },
  error(...args: LogArgs): void {
    console.error(...args);
  },
};
