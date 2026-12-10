import { onRequest } from 'firebase-functions/v2/https';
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
 * emulator) works end to end. It exposes no data and needs no authentication.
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
    time: new Date().toISOString(),
  });
}

export const health = onRequest({ region: REGION, cors: false }, handleHealth);
