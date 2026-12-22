// Pure view-models for the redesigned strip menu: Workers (sprite chips) / Queue / Open, plus the gear menu.
// Red is reserved for "action needed" (reviews waiting, research cap reached, a failed toggle).

import { WORKERS, spriteAssetUrl } from "./pet_sprites.js";

const count = (n) => Math.max(0, Math.floor(Number(n) || 0));

/** Plain-words queue text, e.g. "10 queued, 8 need review". */
export function queueText(queue, reviews) {
  const q = count(queue);
  const r = count(reviews);
  const head = q === 0 ? "Nothing queued" : `${q} queued`;
  const tail = r === 0 ? "none need review" : r === 1 ? "1 needs review" : `${r} need review`;
  return q === 0 && r === 0 ? "Nothing queued, nothing to review" : `${head}, ${tail}`;
}

/** True when the user has something to act on; only then does the menu turn red. */
export function needsAction({ reviews = 0, researchAlert = false } = {}) {
  return count(reviews) > 0 || Boolean(researchAlert);
}

/** Sprite state for a worker chip. Offline uses the full-colour sleeping art, not the grey one; the dot and text show offline. */
export function chipSpriteState(toggleState) {
  if (!toggleState || toggleState.offline) return "sleeping";
  return toggleState.isOn ? "idle" : "sleeping";
}

/** Model for one worker chip from resolveToggleState(). Name + status dot only; details live in the tooltip. */
export function workerChipModel(toggleState, workerId) {
  const w = WORKERS.find((x) => x.id === workerId);
  const ts = toggleState || {};
  const sprite = w ? w.sprite : "lulu";
  const dot = ts.offline ? "offline" : ts.isOn ? "on" : "paused";
  return {
    id: workerId,
    name: ts.name || (w ? w.name : workerId),
    dot,
    spriteUrl: spriteAssetUrl(sprite, chipSpriteState(ts), 1),
    disabled: Boolean(ts.disabled),
    pending: Boolean(ts.pending),
    error: Boolean(ts.error),
    title: ts.tooltip || "",
  };
}

/** Mira is a read-only chip: the quota only shows on hover. */
export function junoChipModel(meterModel) {
  const m = meterModel || {};
  return {
    name: "Mira",
    spriteUrl: spriteAssetUrl("mira", m.status === "sleeping" ? "sleeping" : m.status === "working" ? "working" : "idle", 1),
    dot: m.status || "idle",
    title: `Mira quota — ${m.tooltip || "no data yet"}`,
  };
}

/** The one Open button: where it goes. `tab` null means "just show the window on its last tab". */
export function openButtonModel({ reviews = 0, researchAlert = false } = {}) {
  if (researchAlert) return { label: "Open Agents Village", sub: "research cap reached", tab: "review", action: true };
  if (count(reviews) > 0) return { label: "Open Agents Village", sub: `${count(reviews)} to review`, tab: "inbox", action: true };
  return { label: "Open Agents Village", sub: "", tab: null, action: false };
}

/** Gear menu entries, in order. */
export const GEAR_ITEMS = Object.freeze(["focus", "monitor", "version", "hide"]);

// 8x8 pixel icons ('#' = filled). Rendered as crisp SVG so they match the pixel frame at any DPI.
export const PIXEL_ICONS = Object.freeze({
  workers: ["........", ".##..##.", "#..##..#", "#......#", ".#....#.", "..#..#..", "...##...", "........"],
  queue: ["........", ".######.", "........", ".######.", "........", ".####...", "........", "........"],
  open: [".######.", "#......#", "#.####.#", "#.#..#.#", "#.#..#.#", "#.#.##.#", "#.#..#.#", "########"],
  gear: ["...##...", ".#.##.#.", "..####..", "###..###", "###..###", "..####..", ".#.##.#.", "...##..."],
});

/** Inline SVG markup for a pixel icon (throws on unknown names). */
export function pixelIconSvg(name, color = "currentColor") {
  const rows = PIXEL_ICONS[name];
  if (!rows) throw new RangeError(`Unknown pixel icon: ${String(name)}`);
  const rects = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === "#") rects.push(`<rect x="${x}" y="${y}" width="1" height="1"/>`);
  });
  return `<svg class="px-icon" viewBox="0 0 8 8" width="12" height="12" shape-rendering="crispEdges" fill="${color}" aria-hidden="true">${rects.join("")}</svg>`;
}
