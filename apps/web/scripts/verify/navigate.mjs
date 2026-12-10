/**
 * Navigation with a diagnosis (P2-09 follow-up; a Phase 6 requirement).
 *
 * The browser pass failed once on a machine at load average 76 — an unrelated Docker
 * backend and `cfprefsd` — and the output said only `FAIL responsive` above a Playwright
 * `TimeoutError` for one route. Read from the outside, that is "the responsive layout is
 * broken", which cost an investigation; the tree was fine and the immediate re-run was
 * green in 22.85 s against 1107 s. So a navigation that does not finish now reports what
 * the machine was doing *before* it names the route:
 *
 *   FAIL 30.0s elapsed, load average 76.14 76.60 43.68 (1/5/15 min) on 10 CPUs — 1280 /projects did not finish loading
 *     the page reported no error: the 30s navigation timeout was crossed while the machine was loaded, so re-run before reading this as a layout defect
 *
 * Three rules this module keeps, because they are what makes the message honest:
 *
 * 1. **Nothing is asserted differently.** A timeout is still a failure; only the words
 *    around it change. A retry is allowed but must be printed — a silent retry is a
 *    check that misreports how often it passes, which is the same defect as a check that
 *    cannot see its subject.
 * 2. **The load average is measured, not described.** `os.loadavg()` is the kernel's
 *    number; on Windows it is `[0, 0, 0]`, so the line says "unavailable" there rather
 *    than printing a zero that looks like an idle machine.
 * 3. **The elapsed time is the whole attempt**, not the timeout value, so a route that
 *    finished loading in 4 s and then starved somewhere else reads differently from one
 *    that never answered.
 *
 * `NAV_TIMEOUT_MS` and `NAV_RETRIES` exist so the diagnostic can be exercised on a green
 * tree (`NAV_TIMEOUT_MS=1`) instead of waiting for a loaded machine: a message nobody has
 * ever seen printed is a message that may not print.
 */
import { cpus, loadavg } from 'node:os';

/** The pass's default: long enough for a cold `astro preview`, short enough to fail. */
export const NAVIGATION_TIMEOUT_MS = 30_000;

function fromEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** `load average 76.14 76.60 43.68 (1/5/15 min) on 10 CPUs`, or "unavailable" on Windows. */
export function machineLoad() {
  const averages = loadavg();
  if (averages.every((value) => value === 0) && process.platform === 'win32') {
    return 'load average unavailable on this platform';
  }
  const [one, five, fifteen] = averages.map((value) => value.toFixed(2));
  return `load average ${one} ${five} ${fifteen} (1/5/15 min) on ${cpus().length} CPUs`;
}

/** `1.4s`, or `1ms` below a second: `NAV_TIMEOUT_MS=1` must not read as `0.0s`. */
function seconds(ms) {
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;
}

/**
 * `page.goto` with a diagnosis on failure. Returns
 * `{ ok, response, elapsedMs, attempts }` — never throws for a navigation problem, so a
 * caller decides whether a missing page is one failed route or the end of the run.
 */
export async function navigate(page, url, options = {}) {
  const {
    label = url,
    waitUntil = 'load',
    timeoutMs = fromEnv('NAV_TIMEOUT_MS', NAVIGATION_TIMEOUT_MS),
    retries = fromEnv('NAV_RETRIES', 1),
  } = options;
  const attempts = retries + 1;
  const startedAt = Date.now();
  let lastError;
  let timedOutOnce = false;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const attemptStart = Date.now();
    try {
      const response = await page.goto(url, { waitUntil, timeout: timeoutMs });
      return { ok: true, response, elapsedMs: Date.now() - startedAt, attempts: attempt };
    } catch (error) {
      lastError = error;
      const attemptElapsed = Date.now() - attemptStart;
      // A retry after a timeout can fail with a different error — Playwright aborts the
      // second navigation against a page still stuck in the first — so the diagnosis is
      // "did any attempt time out", not "what did the last attempt say".
      if (error?.name === 'TimeoutError') timedOutOnce = true;

      if (attempt < attempts) {
        console.log(
          `RETRY ${seconds(attemptElapsed)} elapsed, ${machineLoad()} — ${label} ` +
            `${error?.name === 'TimeoutError' ? 'timed out' : 'failed'}; ` +
            `retrying (attempt ${attempt + 1} of ${attempts})`,
        );
      }
    }
  }

  const elapsedMs = Date.now() - startedAt;
  console.log(
    `FAIL ${seconds(elapsedMs)} elapsed${attempts > 1 ? ` over ${attempts} attempts` : ''}, ` +
      `${machineLoad()} — ${label} did not finish loading`,
  );
  console.log(
    timedOutOnce
      ? `  the page reported no error: the ${seconds(timeoutMs)} navigation timeout was crossed, ` +
          'and the load average above is what the machine was doing — re-run before reading ' +
          'this as a layout defect'
      : `  navigation error: ${String(lastError?.message ?? lastError).split('\n')[0]}`,
  );

  return { ok: false, error: lastError, elapsedMs, attempts };
}
