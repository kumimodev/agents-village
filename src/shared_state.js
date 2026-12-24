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
