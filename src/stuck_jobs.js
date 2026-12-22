// Stuck job alarm (v0.7.0): which claimed jobs have been running for far too long. Pure; time is passed in.
// The queue has no start time, so it comes from the "working" event, else from when this app first saw the job.

const MIN = 60e3;
export const LIMIT_MIN = 30 * MIN;       // never call a job stuck before this
export const LIMIT_MAX = 90 * MIN;
export const LIMIT_UNKNOWN = 45 * MIN;   // worker without an average yet
export const TIMES_USUAL = 3;
export const SILENT_MS = 5 * MIN;        // lease ran out this long ago: the worker stopped answering

export const stuckLimit = (avgSeconds) =>
  Number(avgSeconds) > 0 ? Math.min(LIMIT_MAX, Math.max(LIMIT_MIN, Number(avgSeconds) * 1000 * TIMES_USUAL)) : LIMIT_UNKNOWN;

const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);

/**
 * [{ key, id, worker, title, minutes, usual, silent }], longest first.
 * `seen` (a Map kept by the caller) remembers when each claimed job was first noticed.
 */
export function stuckJobs(state, seen, now) {
  const started = new Map(), alive = new Set(), out = [];
  for (const e of list(state?.events)) {
    if (e.type === "working" && Number(e.ts) > 0) started.set(`${e.key}|${e.worker}`, Math.max(started.get(`${e.key}|${e.worker}`) || 0, e.ts * 1000));
  }
  for (const w of list(state?.workers)) for (const j of list(w.current)) {
    if (!j.id) continue;
    const key = `${j.id}|${w.id}|${j.attempts ?? 0}`;   // a retry starts a new clock
    alive.add(key);
    if (!seen.has(key)) seen.set(key, now);
    const ran = now - (started.get(`job:${j.id}|${w.id}`) ?? seen.get(key));
    const lease = Date.parse(j.lease_expires || "");
    const silent = Number.isFinite(lease) && now - lease >= SILENT_MS;
    if (!silent && ran < stuckLimit(w.stats?.avg_seconds)) continue;
    out.push({
      key, id: j.id, worker: w.id, title: String(j.title || j.category || "job"), silent,
      minutes: Math.max(1, Math.floor(ran / MIN)),
      usual: Number(w.stats?.avg_seconds) > 0 ? Math.max(1, Math.round(w.stats.avg_seconds / 60)) : null,
    });
  }
  for (const key of [...seen.keys()]) if (!alive.has(key)) seen.delete(key);
  return out.sort((a, b) => b.minutes - a.minutes);
}

export const durationText = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)}h ${min % 60}m`);
export const stuckBubble = (s) => (s.silent ? "NO ANSWER!" : `STUCK ${durationText(s.minutes).toUpperCase()}!`);
export const stuckNote = (s) =>
  s.silent ? `No answer from this worker while on: ${s.title}`
    : `Stuck? ${durationText(s.minutes)} on: ${s.title}${s.usual ? ` (usually ${durationText(s.usual)})` : ""}`;
