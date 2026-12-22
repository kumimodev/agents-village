// Badges for the home village's villagers, worked out from the dashboard's job history and kept once earned.
// (The agent village has its own badges in agent_village.js.) Times of day are Singapore time, like the village sky.

import { WORKERS } from "./pet_sprites.js";
import { isPetsWorker } from "./pet_moods.js";

export const HOME_BADGES = Object.freeze({
  night_owl: { name: "Night owl", text: "Finished a job between midnight and 5 am" },
  early_bird: { name: "Early bird", text: "Finished a job between 5 and 7 am" },
  hard_worker: { name: "Hard worker", text: "10 jobs finished in one day" },
  gold_star: { name: "Gold star", text: "5 jobs approved in review" },
  comeback: { name: "Comeback", text: "Finished a job right after a failed one" },
});
const sgtHour = (ms) => new Date(ms + 8 * 3600e3).getUTCHours();

/** { petId: { badgeKey: earnedAtMs } } from one state payload (only what this payload proves). */
export function badgesFrom(state) {
  const out = {}, hist = (Array.isArray(state?.history) ? state.history : []).filter((h) => h && Number.isFinite(Date.parse(h.finished_at)))
    .sort((a, b) => Date.parse(a.finished_at) - Date.parse(b.finished_at));
  const give = (pet, key, at) => { const b = (out[pet] ||= {}); if (!b[key] || at < b[key]) b[key] = at; };
  for (const w of WORKERS) {
    const mine = hist.filter((h) => isPetsWorker(w.id, h.claimed_by || h.worker || h.result_by));   // result_by is the model name on the home server
    let approved = 0, lastFailed = false;
    for (const h of mine) {
      const at = Date.parse(h.finished_at), hr = sgtHour(at);
      if (h.status === "done") {
        if (hr < 5) give(w.id, "night_owl", at);
        else if (hr < 7) give(w.id, "early_bird", at);
        if (lastFailed) give(w.id, "comeback", at);
        if (h.review_status === "approved" && ++approved === 5) give(w.id, "gold_star", at);
      }
      if (h.status === "done" || h.status === "failed") lastFailed = h.status === "failed";
    }
    const days = Array.isArray(state?.daily?.days) ? state.daily.days : [], series = state?.daily?.series || {};
    days.forEach((day, i) => {
      const n = Object.entries(series).filter(([id]) => isPetsWorker(w.id, id)).reduce((k, [, r]) => k + (Number(Array.isArray(r) ? r[i] : 0) || 0), 0);
      const at = Date.parse(`${day}T23:59:00+08:00`);
      if (n >= 10 && Number.isFinite(at)) give(w.id, "hard_worker", at);
    });
  }
  return out;
}

/** Adds this payload's badges to the saved ones (earliest time wins) and returns { petId: [{ key, name, text, at }] }. */
export function keepBadges(state, saved = {}) {
  const all = {};                                   // only well-formed saved entries (pet -> badge -> time in ms)
  for (const [pet, got] of Object.entries(saved && typeof saved === "object" ? saved : {})) if (got && typeof got === "object")
    for (const [k, at] of Object.entries(got)) if (HOME_BADGES[k] && Number.isFinite(at) && Number.isFinite(new Date(at).getTime())) (all[pet] ||= {})[k] = at;
  for (const [pet, got] of Object.entries(badgesFrom(state))) for (const [k, at] of Object.entries(got)) {
    const b = (all[pet] ||= {});
    if (!(b[k] <= at)) b[k] = at;
  }
  const list = Object.fromEntries(Object.entries(all).map(([pet, got]) => [pet, Object.keys(HOME_BADGES).filter((k) => got[k]).map((k) => ({ key: k, ...HOME_BADGES[k], at: new Date(got[k]).toISOString() }))]));
  return { saved: all, list };
}
