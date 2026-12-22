// "While you were away": after 4+ hours without a look at the village, the pet that did the most work
// greets you with how many jobs finished meanwhile ("12 DONE WHILE AWAY"), for a few seconds.

import { WORKERS } from "./pet_sprites.js";
import { isPetsWorker } from "./pet_moods.js";

export const AWAY_MS = 4 * 3600e3, SHOW_MS = 15e3;

/** { petId, text } for a greeting, or null when there was no real absence or nothing finished. */
export function welcomeBack(history, lastLookMs, nowMs) {
  if (!Number.isFinite(lastLookMs) || nowMs - lastLookMs < AWAY_MS || !Array.isArray(history)) return null;
  const done = history.filter((h) => h?.status === "done" && Date.parse(h.finished_at) > lastLookMs);
  if (!done.length) return null;
  const by = WORKERS.map((w) => ({ id: w.id, n: done.filter((h) => isPetsWorker(w.id, h.claimed_by || h.worker || h.result_by)).length })).sort((a, b) => b.n - a.n);
  return { petId: by[0].n ? by[0].id : WORKERS[0].id, text: `${done.length} DONE WHILE AWAY` };
}
