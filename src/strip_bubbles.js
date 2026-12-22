// Pure activity-bubble helpers for the desktop strip: label derivation and collision-free layout.

export const BUBBLE_MAX_CHARS = 14;
export const BUBBLE_FALLBACK = "WORKING";
export const BUBBLE_H = 13;
export const BUBBLE_PAD_X = 10;     // total horizontal padding (accent bar + inner margins)
export const BUBBLE_EDGE = 2;       // min gap to the canvas edge
export const BUBBLE_GAP = 3;        // min gap between neighbouring bubbles
export const BUBBLE_MIN_TOP = 2;    // keeps the 1px "hop" animation inside the canvas
export const BUBBLE_TAIL_INSET = 3;

const str = (v) => (typeof v === "string" || typeof v === "number" ? String(v) : "");

/** "code_change" / "Code change" -> "CODE-CHANGE"; strips anything outside [A-Z0-9-]. */
export function slugLabel(raw) {
  return str(raw)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function firstCategoryOf(t) {
  if (typeof t === "string") return slugLabel(t);
  if (t && typeof t === "object") {
    return slugLabel(t.category || t.kind || t.type) || slugLabel(t.title || t.name || t.summary || t.text || t.prompt);
  }
  return "";
}

/**
 * Speech-bubble text for a working worker, e.g. "SUMMARY...", "CODE-CHANGE...".
 * Prefers the job category; falls back to the job title, then "WORKING...".
 */
export function bubbleLabel(worker) {
  let slug = "";
  if (worker && typeof worker === "object") {
    const cur = Array.isArray(worker.current) ? worker.current[0] : null;
    slug =
      firstCategoryOf(cur) ||
      firstCategoryOf(worker.current_task || worker.task || worker.job || worker.current_job) ||
      slugLabel(worker.category || worker.task_category) ||
      slugLabel(worker.task_title || worker.current_title || worker.title);
  }
  slug = (slug || BUBBLE_FALLBACK).slice(0, BUBBLE_MAX_CHARS).replace(/-+$/, "");
  return `${slug}...`;
}

/**
 * Lay out one row of bubbles so none clip at the canvas edges or overlap each other.
 *
 * items: [{ key, anchorX, textW, bottom }] (anchorX = pet centre, bottom = y where the tail starts)
 * Returns Map(key -> { x, y, w, h, tailX }) with integer pixel geometry.
 * 1-D label spreading: sweep right to resolve overlaps, then sweep left to undo right overflow.
 */
export function layoutBubbles(items, canvasW) {
  const out = new Map();
  if (!Array.isArray(items) || items.length === 0) return out;

  const boxes = items
    .map((it) => {
      const w = Math.max(BUBBLE_PAD_X + 1, Math.ceil(it.textW) + BUBBLE_PAD_X);
      return { key: it.key, anchorX: it.anchorX, w, bottom: it.bottom, x: Math.round(it.anchorX - w / 2) };
    })
    .sort((a, b) => a.anchorX - b.anchorX);

  const minX = BUBBLE_EDGE;
  boxes[0].x = Math.max(minX, boxes[0].x);
  for (let i = 1; i < boxes.length; i++) {
    const prev = boxes[i - 1];
    boxes[i].x = Math.max(boxes[i].x, minX, prev.x + prev.w + BUBBLE_GAP);
  }
  const last = boxes[boxes.length - 1];
  const overflow = last.x + last.w + BUBBLE_EDGE - canvasW;
  if (overflow > 0) last.x -= overflow;
  for (let i = boxes.length - 2; i >= 0; i--) {
    const next = boxes[i + 1];
    boxes[i].x = Math.min(boxes[i].x, next.x - BUBBLE_GAP - boxes[i].w);
  }
  // If the row cannot fit at all, the left clamp wins (never draw off the left edge).
  for (const b of boxes) {
    const x = Math.max(minX, b.x);
    const y = Math.max(BUBBLE_MIN_TOP, Math.round(b.bottom - BUBBLE_H));
    const tailX = Math.max(x + BUBBLE_TAIL_INSET, Math.min(x + b.w - BUBBLE_TAIL_INSET - 1, Math.round(b.anchorX)));
    out.set(b.key, { x, y, w: b.w, h: BUBBLE_H, tailX });
  }
  return out;
}
