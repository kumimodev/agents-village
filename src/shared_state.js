// On the web dashboard the page around the village already downloads /api/state every 6 s (about 0.5 MB each).
// web_dashboard.js offers that copy as window.pvVillageState(); the village reads it instead of downloading its own.

/** Older than this and the page's copy is not news any more (two of its polls missed). */
export const SHARED_MAX_AGE_MS = 12_000;

/**
 * The page's latest state, as a private copy (the village adds fields to what it gets), or null: fetch it yourself.
 * Null when there is no page around us, it is another site, the page has no data yet, or its copy is too old
 * (a background tab slows the page's polling; the village's own download then decides between news and no signal).
 */
export function sharedPageState(win, now = Date.now(), maxAgeMs = SHARED_MAX_AGE_MS) {
  let shared;
  try {
    if (!win || win.parent === win) return null;
    const offer = win.parent.pvVillageState;
    if (typeof offer !== "function") return null;
    shared = offer();
  } catch {
    return null;   // a parent on another site throws on any access
  }
  if (!shared || !shared.state || typeof shared.at !== "number") return null;
  if (now - shared.at > maxAgeMs) return null;
  return copyOf(shared.state);
}

// structuredClone arrived in Safari 15.4; older iPhones get the JSON way (the state came from JSON anyway).
const copyOf = (v) => (typeof structuredClone === "function" ? structuredClone(v) : JSON.parse(JSON.stringify(v)));

/** Longest the village waits at start for the page's first copy (that download takes about a second). */
export const FIRST_WAIT_MS = 2500;

/** Inside the web dashboard (its page has the #pv-strip box), not the public agent page or a bare strip. */
export function insideDashboard(win) {
  try {
    return !!(win && win.parent !== win && win.parent.document?.getElementById?.("pv-strip"));
  } catch {
    return false;
  }
}

/**
 * At start the page and the village both asked for the state at once (measured: page 0.20 s, village 0.43 s),
 * one extra download of ~85 KB every time the dashboard opens. Inside the dashboard the village waits for the
 * page's copy instead, up to maxWaitMs; null means: fetch it yourself.
 */
export async function waitForPageState(win, { maxWaitMs = FIRST_WAIT_MS, stepMs = 150, now = Date.now, sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)) } = {}) {
  if (!insideDashboard(win)) return null;
  const end = now() + maxWaitMs;
  for (;;) {
    const shared = sharedPageState(win, now());
    if (shared || now() >= end) return shared;
    await sleep(stepMs);
  }
}
