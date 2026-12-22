// Diegetic hero buildings (Agents Village v0.4.0): live /api/state metrics shown as in-world
// "metric surfaces" (signboard / lantern / chalkboard) with 3 frames: calm / mid / alert.
// Pure view-models; positions live in strip_layout.js, drawing in village_scene.js. Data binding is just state -> frame index.

import { resolvePetMode } from "./worker_controls.js";
import { researchCaps, researchUnreviewed } from "./research_caps.js";

export const FRAMES = Object.freeze(["calm", "mid", "alert"]);
export const SURFACES = Object.freeze(["signboard", "lantern", "chalkboard"]);
export const QUEUE_ALERT_AT = 5;

const nonNeg = (n) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Math.floor(Number(n)) : 0);

/** tone ("calm" | "mid" | "alert") -> frame index 0..2. Unknown tones read as calm. */
export const frameIndex = (tone) => Math.max(0, FRAMES.indexOf(tone));

/** Owl Library — unreviewed research N/CAP on a signboard. CAP comes from the server state (never hard-coded). */
export function owlLibraryModel(state) {
  const ra = state && typeof state === "object" ? state.research_alert : null;
  const count = researchUnreviewed(state);
  const { total: cap } = researchCaps(state);
  const alert = Boolean(ra && typeof ra === "object" && ra.alert === true) || (cap !== null && count >= cap);
  const tone = alert ? "alert" : cap !== null && count >= Math.ceil(cap * 0.7) ? "mid" : "calm";
  return {
    id: "library",
    name: "Owl Library",
    surface: "signboard",
    tone,
    frame: frameIndex(tone),
    label: cap !== null ? `${count}/${cap}` : `${count}`,
    cap,
    tooltip: `Owl Library — ${count}${cap !== null ? ` of ${cap}` : ""} research items unreviewed${alert ? " (cap reached, auto-refill paused)" : ""}. Click to open the Review Board.`,
    action: { type: "research", tab: alert || count > 0 ? "review" : "research" },
  };
}

/** Number of workers currently working a job. */
export function activeJobCount(state, nowMs = Date.now()) {
  const list = state && Array.isArray(state.workers) ? state.workers : [];
  return list.filter((w) => resolvePetMode(w, { nowMs }) === "working").length;
}

/** Queue Forge — active / pending jobs on a lantern. */
export function queueForgeModel(state, nowMs = Date.now()) {
  const pending = state && Array.isArray(state.pending) ? state.pending.length : 0;
  const active = activeJobCount(state, nowMs);
  const tone = pending >= QUEUE_ALERT_AT ? "alert" : pending > 0 || active > 0 ? "mid" : "calm";
  return {
    id: "forge",
    name: "Queue Forge",
    surface: "lantern",
    tone,
    frame: frameIndex(tone),
    label: `${active}·${pending}`,
    active,
    pending,
    tooltip: `Queue Forge — ${active} active job${active === 1 ? "" : "s"}, ${pending} pending. Click to open the Ops Drawer.`,
    action: { type: "ops" },
  };
}

/** Watchtower — online workers / total on a chalkboard. */
export function watchtowerModel(state, nowMs = Date.now()) {
  const list = state && Array.isArray(state.workers) ? state.workers : [];
  const total = list.length;
  const online = list.filter((w) => resolvePetMode(w, { nowMs }) !== "offline").length;
  const tone = total === 0 || online === 0 ? "alert" : online < total ? "mid" : "calm";
  return {
    id: "watchtower",
    name: "Watchtower",
    surface: "chalkboard",
    tone,
    frame: frameIndex(tone),
    label: `${online}/${total}`,
    online,
    total,
    tooltip: `Watchtower — ${online} of ${total} workers online. Click to open the Workers panel.`,
    action: { type: "workers" },
  };
}

/** All hero buildings in left-to-right order. */
export function diegeticBuildings(state, nowMs = Date.now()) {
  if (state?.agents_village && state.signs) {
    return ["library", "forge", "watchtower"].map((id) => ({ id, ...state.signs[id], action: { type: "page", tab: id } }));
  }
  return [owlLibraryModel(state), queueForgeModel(state, nowMs), watchtowerModel(state, nowMs)];
}

/** Which building (if any) is under a point. rects: buildingLayout output (strip_layout.js). */
export function buildingAt(rects, x, y) {
  for (const [id, r] of Object.entries(rects)) {
    if (x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]) return id;
  }
  return null;
}
