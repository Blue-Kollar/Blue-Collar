import { trace, context, propagation, SpanStatusCode, type Attributes } from '@opentelemetry/api';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { Resource } from '@opentelemetry/resources';
import { NodeSDK, type NodeSDKConfiguration } from '@opentelemetry/sdk-node';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace-base';
import {
  SEMRESATTRS_DEPLOYMENT_ENVIRONMENT,
  SEMRESATTRS_SERVICE_NAME,
  SEMRESATTRS_SERVICE_VERSION,
} from '@opentelemetry/semantic-conventions';
import { createServiceLogger } from '@/utils/logger.js';

const logger = createServiceLogger('Tracing');

// Set propagator
propagation.setGlobalPropagator(new W3CTraceContextPropagator());

const exporter = new OTLPTraceExporter({
  url: process.env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://localhost:4318/v1/traces',
  headers: {
    'Content-Type': 'application/json',
  },
});

const resource = new Resource({
  [SEMRESATTRS_SERVICE_NAME]: process.env.OTEL_SERVICE_NAME || 'blue-collar-api',
  [SEMRESATTRS_SERVICE_VERSION]: process.env.npm_package_version || '1.0.0',
  [SEMRESATTRS_DEPLOYMENT_ENVIRONMENT]: process.env.NODE_ENV || 'development',
});

const sdk = new NodeSDK({
  resource: resource as unknown as NodeSDKConfiguration['resource'],
  traceExporter: exporter as unknown as NodeSDKConfiguration['traceExporter'],
  spanProcessor: new BatchSpanProcessor(exporter) as unknown as NodeSDKConfiguration['spanProcessor'],
  instrumentations: [
    new HttpInstrumentation({
      ignoreIncomingPaths: ['/health', '/metrics', '/favicon.ico'],
      requestHook: (span, request) => {
        span.setAttribute('http.request.method', (request as { method?: string }).method ?? '');
        span.setAttribute('http.url', (request as { url?: string }).url ?? '');
      },
      responseHook: (span, response) => {
        span.setAttribute('http.status_code', response.statusCode ?? 0);
      },
    }),
    new ExpressInstrumentation({
      ignoreLayers: ['middleware', 'static'],
      requestHook: (span, request) => {
        const route = request.route;
        span.setAttribute('express.route', route);
        span.setAttribute('http.route', route);
        
        // Add user ID if available
        const userId = (request.request as { user?: { id: string } }).user?.id;
        if (userId) {
          span.setAttribute('user.id', userId);
        }
      },
    }),
    new PgInstrumentation({
      requestHook: (span, queryInfo) => {
        const sanitizedQuery = queryInfo.query.text.replace(/\s+/g, ' ').trim();
        span.setAttribute('db.query.text', sanitizedQuery);
        span.setAttribute('db.system', 'postgresql');
      },
      responseHook: (span, result) => {
        span.setAttribute('db.rows_affected', result.data.rowCount || 0);
      },
    }),
  ],
});

export const initializeTracing = () => {
  if (process.env.OTEL_DISABLED === 'true') {
    logger.info('OpenTelemetry tracing is disabled');
    return;
  }

  try {
    sdk.start();
    logger.info('OpenTelemetry tracing initialized');
  } catch (error) {
    logger.error('Failed to initialize OpenTelemetry', error);
  }
};

export const shutdownTracing = async () => {
  try {
    await sdk.shutdown();
    logger.info('OpenTelemetry tracing shut down successfully');
  } catch (error) {
    logger.error('Error shutting down OpenTelemetry', error);
  }
};

// Helper to start a span
export const startSpan = (name: string, attributes?: Attributes) => {
  const tracer = trace.getTracer('blue-collar-api');
  const span = tracer.startSpan(name, {
    attributes: {
      ...attributes,
      'service.name': process.env.OTEL_SERVICE_NAME || 'blue-collar-api',
    },
  });
  return { span, ctx: trace.setSpan(context.active(), span) };
};

/**
 * Minimal span surface used by the error helper. Declared locally because the
 * `@opentelemetry/api` `Span` type is only available when the (optional) OTel
 * packages are installed — this avoids `any` without a hard dependency.
 */
interface EndableSpan {
  setStatus(status: { code: number; message?: string }): void
  recordException(error: Error): void
  end(): void
}

// Helper to end a span with error handling
export const endSpanWithError = (span: EndableSpan, error: Error) => {
  span.setStatus({
    code: SpanStatusCode.ERROR,
    message: error.message,
  });
  span.recordException(error);
  span.end();
};

export { sdk, trace, context, propagation };
