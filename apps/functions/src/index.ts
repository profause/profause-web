/**
 * Cloud Functions entry point. Every exported function is deployed; the bundle
 * is produced by scripts/build.mjs into lib/index.js (ADR-003).
 *
 * ADR-006 removed the recovery callable along with the rest of Phase 4's editorial sign-in
 * work, so `health` is again the only export. docs/FIREBASE.md §4 records what went and why
 * nothing replaces it; Phase 5 adds the ingestion functions here.
 */
export { health } from './health.js';
