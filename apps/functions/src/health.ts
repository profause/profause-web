import { onRequest } from 'firebase-functions/v2/https';
import { BUILD_ID } from './build-id.js';
import { logger } from './logging.js';

/** Single place to change the deployment region. */
export const REGION = 'europe-west1';

/** The subset of the request/response pair the handler uses, so it stays unit-testable. */
export interface HealthRequest {
  method?: string;
  path?: string;
}

export interface HealthResponse {
  status(code: number): HealthResponse;
  json(payload: unknown): unknown;
}

/**
 * Phase 1 smoke function: proves the Functions toolchain (bundle, deploy target,
 * emulator) works end to end. It exposes no data and needs no credential.
 */
export function handleHealth(request: HealthRequest, response: HealthResponse): void {
  if (request.method !== 'GET') {
    response.status(405).json({ ok: false, error: 'method_not_allowed' });
    return;
  }

  logger.info('health check', { path: request.path });
  response.status(200).json({
    ok: true,
    service: 'profause-web-functions',
    // Which build is answering. A function instance loads its bundle at first invocation and
    // keeps it, so this names the code being served, not whatever `lib/` holds now —
    // `tests/functions/build-id-emulator.test.ts` fails naming both ids when they differ (F17).
    buildId: BUILD_ID,
    time: new Date().toISOString(),
  });
}

export const health = onRequest({ region: REGION, cors: false }, handleHealth);
