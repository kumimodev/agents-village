// Quick review (v0.7.0): approve or reject finished jobs from the desktop strip.
// A verdict waits UNDO_MS before it is sent, so Undo really means "never happened". No DOM here.
// The strip window never takes the keyboard (WS_EX_NOACTIVATE), so reject reasons are buttons, not a text box.

import { REVIEW_OWNERS, reviewCardModel } from "./review_inbox.js";

export const UNDO_MS = 5000;
export const DOUBLE_CLICK_MS = 600;   // the next job slides under the mouse: a double click must not judge it too
export const REJECT_REASONS = Object.freeze([
  { label: "Unfinished", note: "Unfinished: parts of the job are missing. Please deliver everything the brief asks for." },
  { label: "Doesn't work", note: "Doesn't work: the result has errors. Please fix it and show the test output." },
  { label: "Not what I asked", note: "Not what was asked: please re-read the brief and redo it." },
  { label: "Wrong facts", note: "Wrong facts: some claims are not supported by the sources. Please check and correct them." },
]);

/** Finished jobs waiting for a verdict, longest-waiting first, as small cards. */
export function reviewQueue(state) {
  return (Array.isArray(state?.reviews) ? state.reviews : [])
    .filter((j) => j && typeof j === "object" && j.id)
    .map(reviewCardModel)
    .sort((a, b) => (a.finishedAt || "~").localeCompare(b.finishedAt || "~") || a.id.localeCompare(b.id))
    .map((m) => ({ ...m, ownerLabel: REVIEW_OWNERS.find((o) => o.id === m.owner)?.label || "Other" }));
}

/**
 * send(id, verdict, note) -> Promise; onChange() after every change; timers can be injected for tests.
 */
export function createQuickReview({ send, onChange = () => {}, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let cards = [], id = null, rejecting = false, waiting = null, error = "", decidedAt = -Infinity;
  const decided = new Set();   // hidden until the server drops them from the list
  const open = () => cards.filter((c) => !decided.has(c.id));

  /** Keep pointing at a job that still exists; `at` is where to continue when it is gone. */
  function settle(at = 0) {
    const list = open();
    if (!list.some((c) => c.id === id)) {
      id = list[Math.min(Math.max(at, 0), list.length - 1)]?.id ?? null;
      rejecting = false;
    }
  }
  async function flush() {
    if (!waiting) return;
    const w = waiting;
    waiting = null;
    clearTimer(w.timer);
    onChange();
    try {
      await send(w.id, w.verdict, w.note);
    } catch (e) {
      decided.delete(w.id);    // it was not saved: put it back in the list
      error = `Could not ${w.verdict} "${w.title}": ${e?.message || e}`;
      settle();
      onChange();
    }
  }
  /** `shown` is the job the clicked button belonged to: a verdict never lands on another job. */
  function decide(shown, verdict, note = "") {
    const list = open(), at = list.findIndex((c) => c.id === shown);
    if (at < 0 || now() - decidedAt < DOUBLE_CLICK_MS) return;
    decidedAt = now();
    flush();                   // only the newest verdict can be undone
    error = "";
    decided.add(shown);
    waiting = { id: shown, title: list[at].title, verdict, note, until: now() + UNDO_MS, timer: setTimer(flush, UNDO_MS) };
    rejecting = false;
    settle(at);
    onChange();
  }
  return {
    update(state) {
      const list = open(), at = list.findIndex((c) => c.id === id);
      cards = reviewQueue(state);
      for (const d of [...decided]) if (d !== waiting?.id && !cards.some((c) => c.id === d)) decided.delete(d);
      settle(at);
    },
    move(step) {
      const list = open(), at = list.findIndex((c) => c.id === id);
      if (at < 0) return;
      id = list[(at + step + list.length) % list.length].id;
      rejecting = false;
      onChange();
    },
    askReason(on) {
      rejecting = Boolean(on) && id !== null;
      if (rejecting) decidedAt = now();       // the first reason appears where "Reject..." was
      onChange();
    },
    approve: (shown) => decide(shown, "approve"),
    reject: (shown, reason) => { const r = REJECT_REASONS[reason]; if (r) decide(shown, "reject", r.note); },
    undo() {
      if (!waiting) return;
      clearTimer(waiting.timer);
      decided.delete(waiting.id);
      id = waiting.id;
      waiting = null;
      decidedAt = -Infinity;
      rejecting = false;
      onChange();
    },
    flush,
    view() {
      const list = open(), at = list.findIndex((c) => c.id === id);
      return {
        card: list[at] ?? null, at, total: list.length, rejecting, error,
        waiting: waiting && { verdict: waiting.verdict, title: waiting.title, seconds: Math.max(1, Math.ceil((waiting.until - now()) / 1000)) },
      };
    },
  };
}
