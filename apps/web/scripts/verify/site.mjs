/**
 * The site's origin, in one place for the gate.
 *
 * It was spelled five times across four files — three times in `build.mjs` (the canonical
 * expectation, the og:image path and the og:image URL), once in `script-scope.mjs` (the
 * origin rule) and once in `seo.mjs` (`SITE`) — and each spelling was a place a rebuild of
 * the domain could miss. F50.
 *
 * It stays a literal rather than being read off the sitemap: a rule about where a script may
 * load from, or which canonical is correct, should stand on its own value instead of deriving
 * "the site" from a sibling artefact that may be absent or itself wrong. `apps/web/src/lib/
 * site.ts` carries the same URL for the application; the gate cannot import it (a `.mjs` node
 * script has no TypeScript loader), so the duplication that is left is between the gate and
 * the app, and it is asserted from the other side by the canonical and og:url checks.
 */
export const SITE_ORIGIN = 'https://profause.online';
