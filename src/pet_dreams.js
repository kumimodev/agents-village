// Dreams: now and then a sleeping pet dreams about its last finished job ("ZZ RESEARCH-DESK"),
// so a glance at a sleeping village still says what each worker did last. One pet at a time.

import { isPetsWorker } from "./pet_moods.js";
import { BUBBLE_MAX_CHARS, slugLabel } from "./strip_bubbles.js";

const CYCLE_S = 40, SHOW_S = 5;   // 8 slots x 5 s = one dreamer at a time
const cache = new WeakMap();   // history array -> Map(petId -> label)

/** The category (or title) of the pet's most recent finished job, as a bubble word; "" if none. */
export function lastJobLabel(history, petId) {
  if (!Array.isArray(history)) return "";
  let memo = cache.get(history);
  if (!memo) cache.set(history, (memo = new Map()));
  if (memo.has(petId)) return memo.get(petId);
  let best = null;
  for (const h of history) {
    if (h?.status !== "done" || !isPetsWorker(petId, h.claimed_by || h.worker || h.result_by)) continue;
    if (!best || Date.parse(h.finished_at) > Date.parse(best.finished_at)) best = h;
  }
  const label = best ? (slugLabel(best.category) || slugLabel(String(best.title || "").split(/\s+/).slice(0, 2).join(" ")) || slugLabel(best.type)) : "";   // some jobs carry only a type
  memo.set(petId, label);
  return label;
}

/** Whether the pet in this slot is dreaming right now: 5 s out of every 40, one slot after another. */
export function dreamingNow(slot, nowMs) {
  return (((nowMs / 1000 + slot * SHOW_S) % CYCLE_S) + CYCLE_S) % CYCLE_S < SHOW_S;
}

/** The dream bubble text, or "". */
export function dreamText(history, petId) {
  const label = lastJobLabel(history, petId);
  return label ? `ZZ ${label.slice(0, BUBBLE_MAX_CHARS).replace(/-+$/, "")}` : "";
}
