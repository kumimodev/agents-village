// Pure view-models for the compact 5-item strip toolbar (Agents Village v0.4.0).

import { researchCaps, researchUnreviewed } from "./research_caps.js";

export const REVIEW_BOARD_PATH = "review.html";
import { RESEARCH_BASE } from "./config.js";

export const DEFAULT_RESEARCH_BASE = RESEARCH_BASE;

/** Status dot for the mode selector: green=ready, amber=busy/warn, red=error. */
export function statusDotFor(engineState, { error = false } = {}) {
  if (error || engineState === "error" || engineState === "failed") {
    return { tone: "err", color: "#e0533d", label: "ERROR" };
  }
  if (engineState === "ready") return { tone: "ready", color: "#4fc36b", label: "READY" };
  if (engineState === "loading" || engineState === "busy") {
    return { tone: "warn", color: "#f0b429", label: "LOADING" };
  }
  return { tone: "warn", color: "#f0b429", label: "STOPPED" };
}

/** Compact `Workers 3/3` summary from per-worker toggle states (resolveToggleState output). */
export function workersSummary(toggleStates) {
  const list = Array.isArray(toggleStates) ? toggleStates : [];
  const total = list.length;
  const active = list.filter((t) => t && t.isOn && !t.offline).length;
  const tone = total === 0 || active === 0 ? "off" : active === total ? "ok" : "partial";
  return { active, total, tone, text: `Workers ${active}/${total}` };
}

/** `Q N · ! N` combined pill text. */
export function queuePillModel(queue, reviews) {
  const q = Math.max(0, Number(queue) || 0);
  const r = Math.max(0, Number(reviews) || 0);
  return {
    text: `Q ${q} · ! ${r}`,
    flash: r > 0,
    title: `${q} pending in queue · ${r} pending reviews (click to open Ops Drawer)`,
  };
}

/** Research badge from `state.research_alert`. */
export function researchBadgeModel(state) {
  const ra = state && typeof state === "object" ? state.research_alert : null;
  const raw = ra && typeof ra === "object" ? Number(ra.unreviewed_count) : NaN;
  const count = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  const alert = Boolean(ra && ra.alert === true);
  const message =
    ra && typeof ra.message === "string" && ra.message.trim()
      ? ra.message.trim()
      : alert
        ? "Unreviewed research reached the cap — review needed."
        : "";
  const base = count > 0 ? `Research ${count}` : "Research";
  const text = alert ? `${base}!` : base;
  const title = ra
    ? `Unreviewed research: ${count}${message ? ` — ${message}` : ""}`
    : "Browse local research digests";
  return { text, alert, count, title, tab: alert ? "review" : "research" };
}

/** Pixel-board model for the live unreviewed research count. The cap is read from the server state. */
export function unreviewedResearchBoardModel(state) {
  const ra = state && typeof state === "object" ? state.research_alert : null;
  const count = researchUnreviewed(state);
  const { total: cap } = researchCaps(state);
  const alert = Boolean(ra && ra.alert === true) || (cap !== null && count >= cap);
  const tone = alert ? "alert" : cap !== null && count >= Math.ceil(cap * 0.7) ? "warn" : "calm";
  return {
    count,
    cap,
    text: cap !== null ? `${count} / ${cap} unreviewed` : `${count} unreviewed`,
    tone,
    alert,
    title: `Unreviewed research: ${count}${cap !== null ? ` of ${cap}` : ""}${alert ? " — auto-refill paused; review needed" : ""}`,
  };
}

/** Review Board URL for a research server base URL. */
export function reviewBoardUrl(base) {
  const b = String(base || DEFAULT_RESEARCH_BASE).trim().replace(/\/+$/, "");
  return `${b}/${REVIEW_BOARD_PATH}`;
}

/** Research tabs of the unified window. */
export const RESEARCH_TABS = Object.freeze(["research", "review", "about"]);
/** Dashboard tabs of the unified window (inbox = "To review"). */
export const DASHBOARD_TABS = Object.freeze(["inbox", "pending", "history", "chart", "usage"]);
export const WINDOW_TABS = Object.freeze([...DASHBOARD_TABS, "research", "review", "paper", "about"]);
export function normalizeResearchTab(tab) {
  return RESEARCH_TABS.includes(tab) ? tab : "research";
}
/** Any tab of the single Agents Village window; unknown values fall back to `fallback`. */
export function normalizeWindowTab(tab, fallback = "inbox") {
  return WINDOW_TABS.includes(tab) ? tab : fallback;
}

/** Where the Village and settings menus open: left of the button bar, bottom-aligned with it, always inside the
    160px strip window (it sits on the taskbar, so nothing may stick out below). */
export function hudMenuPlace(hud, size, view) {
  const left = Math.max(4, Math.min(view.w - size.w - 4, hud.left - size.w - 6));
  const top = Math.max(4, Math.min(view.h - size.h - 4, hud.bottom - size.h));
  return { left: Math.round(left), top: Math.round(top) };
}
