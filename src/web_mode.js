// "One village": the desktop strip (strip.html) also runs inside the web dashboard with ?web=1.
// Web mode is read-only: it reads the dashboard's own /api/state (same origin), hides the desktop
// toolbar and worker on/off switches, and asks the host page to switch tabs instead of opening windows.

export const WEB_MESSAGE_SOURCE = "pet-village-strip";

export function isWebMode(search) {
  return new URLSearchParams(search || "").get("web") === "1";
}

/**
 * &agents=1: the village of coding agents (agents/server.mjs): local clock, no internet calls at all.
 * &demo=1: the same, with made-up sessions that run in the page itself.
 */
export function agentMode(search) {
  const q = new URLSearchParams(search || "");
  return q.get("demo") === "1" ? "demo" : q.get("agents") === "1" ? "agents" : null;
}

/**
 * Dashboard base URL in web mode: the page's own origin (the dashboard serves the strip),
 * or ?api=http(s)://... for a preview server. Never anything that isn't plain http(s).
 */
export function webBase(search, origin) {
  const api = (new URLSearchParams(search || "").get("api") || "").replace(/\/+$/, "");
  if (/^https?:\/\/[^\s/?#]+$/i.test(api)) return api;
  return String(origin || "").replace(/\/+$/, "");
}

/**
 * Maps a desktop strip command (normally sent to the Tauri app) to a message for the web host page,
 * or null when the command means nothing on the web (drag, hit rects, hide strip, monitor, ...).
 */
export function webMessageFor(cmd, args) {
  const open = (tab) => ({ source: WEB_MESSAGE_SOURCE, type: "open", tab });
  if (cmd === "open_research") {
    // Desktop window tab ids -> web dashboard tab ids ("review" is the Review Board on the desktop, To review on the web).
    const tabs = { inbox: "review", review: "board", about: "notes" };
    return open(tabs[args?.tab] || "research");
  }
  if (cmd === "focus_main") return open("review");
  if (cmd === "open_workers") return open("usage");
  return null;
}

// ---- stacked rows (phones): the village is cut into equal halves shown one above the other ----
export const ROW_H = 160;

/** How many rows fit the frame: web_embed.js makes it 2 x 160px tall on phones, 160px otherwise. */
export const villageRows = (innerHeight) => (Number(innerHeight) >= ROW_H * 2 ? 2 : 1);

/** Screen point -> village point. */
export function toVillagePoint({ clientX, clientY }, viewW, rowH) {
  const r = Math.max(0, Math.floor(clientY / rowH));
  return { clientX: clientX + r * viewW, clientY: clientY - r * rowH };
}

/** Village rect [x, y, w, h] -> screen rect, in the row that holds its centre. */
export function toViewRect([x, y, w, h], viewW, rowH, rows) {
  const r = Math.max(0, Math.min(rows - 1, Math.floor((x + w / 2) / viewW)));
  return [x - r * viewW, y + r * rowH, w, h];
}
