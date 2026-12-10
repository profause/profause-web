/**
 * Cloud Functions entry point. Every exported function is deployed; the bundle
 * is produced by scripts/build.mjs into lib/index.js (ADR-003).
 */
export { health } from './health.js';
export { bootstrapAdminClaim } from './auth/bootstrap-admin-claim.js';
