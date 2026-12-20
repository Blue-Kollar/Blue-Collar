import { getRequestConfig } from 'next-intl/server';
import { logger } from '@/lib/logger';

export default getRequestConfig(async ({ locale }) => ({
  locale: locale ?? 'en',
  messages: (await import(`../messages/${locale}.json`)).default,
  onError(error) {
    if (error.code === 'MISSING_MESSAGE') {
      // eslint-disable-next-line no-console -- diagnostic output: packages/app has no shared logger yet (see eslint-base-rules.js)
      logger.warn(`[i18n] Missing message: ${error.message}`);
      return;
    }
    // eslint-disable-next-line no-console -- diagnostic output: packages/app has no shared logger yet (see eslint-base-rules.js)
    logger.error(error);
  },
  getMessageFallback({ namespace, key, error }) {
    const path = [namespace, key].filter(Boolean).join('.');
    if (error.code === 'MISSING_MESSAGE') {
      return path;
    }
    return path;
  },
}));
