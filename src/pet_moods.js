// Pet moods (v0.6.0): which of the 8 pictures a pet shows, from what its worker is doing and what just happened.
// Gentle on purpose: bad moods are short, and petting a pet always cheers it up. Pure; time is passed in.

import { workerIdsForPet } from "./worker_controls.js";

export const SICK_MS = 10 * 60e3;        // after a failed or rejected job
export const HAPPY_MS = 3 * 60e3;        // after a job is approved
export const DONE_HAPPY_MS = 20e3;       // after finishing a job
export const EAT_MS = 8e3;               // when it sits down to a new job
export const PET_MS = 2600;              // after you click it
export const CARED_MS = 20 * 60e3;       // petting also keeps hunger away for a while
export const HUNGRY_AFTER_MS = 24 * 3600e3;
const HUNGRY_EVERY_MS = 120e3, HUNGRY_SHOW_MS = 15e3;

export const createFeelings = () => ({ sickUntil: 0, happyUntil: 0, eatUntil: 0, petUntil: 0, caredUntil: 0 });

const rows = (s) => new Map((Array.isArray(s?.history) ? s.history : []).filter((h) => h?.id).map((h) => [h.id, h]));

/** What happened to finished jobs between two polls: [{ type: "failed" | "approved", worker }]. */
export function jobOutcomes(prev, next) {
  if (!prev || !next) return [];
  const before = rows(prev), out = [];
  for (const [id, h] of rows(next)) {
    const p = before.get(id);
    if (!p) continue;                    // old news from before the app started
    const worker = p.claimed_by || h.claimed_by;   // the server clears claimed_by on a rejected job
    if (!worker) continue;
    if (p.status !== "failed" && h.status === "failed") out.push({ type: "failed", worker });
    else if (p.review_status === "pending" && h.review_status === "approved") out.push({ type: "approved", worker });
  }
  return out;
}

/** Does this worker id belong to this pet? */
export const isPetsWorker = (petId, workerId) => petId === workerId || workerIdsForPet(petId).includes(workerId);

export function feel(f, type, now) {
  switch (type) {
    case "failed": return { ...f, sickUntil: now + SICK_MS, happyUntil: 0 };
    case "approved": return { ...f, happyUntil: now + HAPPY_MS, sickUntil: 0 };
    case "done": return { ...f, happyUntil: Math.max(f.happyUntil, now + DONE_HAPPY_MS) };
    case "started": return { ...f, eatUntil: now + EAT_MS };
    case "petted": return { ...f, petUntil: now + PET_MS, caredUntil: now + CARED_MS, sickUntil: 0 };
    default: return f;
  }
}

export const LOW_PLAN = 90;
/** The worker's plan (agent village: from the Claude Code status line) is at 90% or more and has not reset yet. */
export const lowPlan = (worker, now) => Number(worker?.plan?.used) >= LOW_PLAN && !(worker.plan.resets_at && Date.parse(worker.plan.resets_at) <= now);

/** Long time without a job. A worker that never finished one counts as hungry too. */
export function isHungry(worker, now) {
  const at = Date.parse(worker?.stats?.last_finished_at || "");
  return !Number.isFinite(at) || now - at >= HUNGRY_AFTER_MS;
}

/**
 * Picture for a pet: idle | working | happy | eating | hungry | sick | sleeping | offline.
 * Hunger only peeks out now and then (15 seconds every 2 minutes, not all pets at once).
 */
export function moodFor({ mode, feelings: f, worker, slot = 0, now }) {
  if (mode === "offline" || mode === "sleeping") return mode;
  if (now < f.petUntil) return "happy";
  if (mode === "working") return now < f.eatUntil ? "eating" : "working";
  if (lowPlan(worker, now)) return "hungry";          // the plan is nearly used up: no snacks until it resets
  if (now < f.sickUntil) return "sick";
  if (now < f.happyUntil) return "happy";
  if (now >= f.caredUntil && isHungry(worker, now) && (now + slot * 17e3) % HUNGRY_EVERY_MS < HUNGRY_SHOW_MS) return "hungry";
  return mode;
}

const NOTES = {
  happy: "Happy", eating: "Digging into a new job", sick: "A job didn't work out. Give a pat!", hungry: "Hungry for a job",
};
export function moodNote(mood, worker, now = Date.now()) {
  if (mood === "hungry" && lowPlan(worker, now)) {
    const at = Date.parse(worker.plan.resets_at || ""), d = new Date(at);
    // a reset more than a day away gets its weekday, so "14:00" is never mistaken for this afternoon
    const hhmm = !Number.isFinite(at) ? "" : `${at - now > 20 * 3600e3 ? `${d.toLocaleDateString("en", { weekday: "short" })} ` : ""}${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}`;
    return `${worker.plan.label || "Plan"} plan ${Math.round(worker.plan.used)}% used: low on snacks${hhmm ? ` until ${hhmm}` : ""}`;
  }
  return NOTES[mood] || "";
}
