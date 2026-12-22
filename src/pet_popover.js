// Pure view-model + placement helpers for the anchored per-pet mini-popovers (v0.3.0).
//
// Operator pets (Lulu, Pip, Ren) get an OFF | LOCAL | QUEUE control and a READY pill.
// Meter pets (Mira, Bram, Nova) get live usage meters. Nothing here touches the DOM, and no
// number is ever invented: missing telemetry yields an explicit "no data" row, not a bar.

import { MODES, MODE_LABELS, pillFor } from "./goji_mode.js";
import { resolveToggleState } from "./worker_controls.js";
import { buildJunoMeterModel, formatTokens } from "./juno_meter.js";

export const OPERATOR_STATIONS = Object.freeze(["lulu", "pip", "ren"]);
export const METER_STATIONS = Object.freeze(["mira", "bram", "nova"]);

export function popoverKind(station) {
  if (OPERATOR_STATIONS.includes(station)) return "operator";
  if (METER_STATIONS.includes(station)) return "meter";
  return null;
}

// ---- placement -----------------------------------------------------------------------------

/**
 * Anchors a popover of `size` to a sprite rect, clamped inside `viewport`.
 * Prefers above the sprite, then below, then (when neither fits, e.g. the 160px strip window)
 * pins to the top edge overlapping the sprite so the controls always stay reachable.
 * `arrowX` is the sprite centre in popover-local coordinates (clamped away from the corners).
 */
export function placePopover({ anchor, size, viewport, gap = 8, margin = 4 }) {
  const [ax, ay, aw, ah] = anchor;
  const maxLeft = Math.max(margin, viewport.w - size.w - margin);
  const centre = ax + aw / 2;
  const left = Math.round(Math.min(maxLeft, Math.max(margin, centre - size.w / 2)));

  const aboveTop = ay - gap - size.h;
  const belowTop = ay + ah + gap;
  let placement;
  let top;
  if (aboveTop >= margin) {
    placement = "above";
    top = aboveTop;
  } else if (belowTop + size.h <= viewport.h - margin) {
    placement = "below";
    top = belowTop;
  } else {
    placement = "overlay";
    top = margin;
  }
  const arrowX = Math.round(Math.min(size.w - 10, Math.max(10, centre - left)));
  return { left, top: Math.round(top), placement, arrowX };
}

// ---- operator popover (Lulu / Pip / Ren) ------------------------------------------------

const READY_PILL = {
  ready: { label: "READY", tone: "ready" },
  busy: { label: "BUSY", tone: "busy" },
  paused: { label: "PAUSED", tone: "idle" },
  offline: { label: "OFFLINE", tone: "offline" },
  loading: { label: "LOADING", tone: "busy" },
  stopped: { label: "STOPPED", tone: "offline" },
};

function segments(active, enabledModes, reasons = {}) {
  return MODES.map((m) => ({
    mode: m,
    label: MODE_LABELS[m],
    active: m === active,
    disabled: !enabledModes.includes(m),
    title: reasons[m] || "",
  }));
}

/**
 * Operator popover model. Lulu maps 1:1 onto the engine modes. Pip/Ren are remote workers that
 * only expose active|paused, so OFF = paused and QUEUE = active; LOCAL is shown but disabled.
 */
export function buildOperatorModel(station, { name, lulu, worker, toggle, nowMs = Date.now() } = {}) {
  const title = name || station;
  if (station === "lulu" && lulu) {      // no lulu status (web village): Lulu's card shows its queue worker like Pip and Ren
    const mode = MODES.includes(lulu?.mode) ? lulu.mode : "off";
    const pill = pillFor(lulu?.engine_state, mode);
    const key = String(lulu?.engine_state || "stopped");
    const tone = key === "ready" ? "ready" : key === "loading" ? "busy" : "offline";
    return {
      kind: "operator",
      station,
      title,
      pill: { label: pill.label, tone },
      segments: segments(mode, MODES),
      note: lulu?.model ? String(lulu.model) : "",
    };
  }

  const ts = resolveToggleState(worker || null, { id: worker?.id || "", name: title, nowMs, ...(toggle || {}) });
  let pill;
  if (ts.offline) pill = READY_PILL.offline;
  else if (ts.petMode === "working") pill = READY_PILL.busy;
  else if (ts.isOn) pill = READY_PILL.ready;
  else pill = READY_PILL.paused;

  const active = ts.isOn ? "queue" : "off";
  const localReason = `${title} has no local mode (remote worker: OFF or QUEUE only)`;
  return {
    kind: "operator",
    station,
    title,
    workerId: worker?.id || "",
    pill,
    segments: ts.offline
      ? segments(active, [], { off: ts.tooltip, local: localReason, queue: ts.tooltip })
      : segments(active, ts.pending ? [] : ["off", "queue"], { local: localReason }),
    note: ts.error ? `Last change failed: ${ts.error}` : ts.offline ? ts.tooltip : "",
  };
}

/** Which action a segment click triggers: null = no-op. */
export function segmentAction(station, model, clickedMode) {
  const seg = model.segments.find((s) => s.mode === clickedMode);
  if (!seg || seg.disabled || seg.active) return null;
  if (station === "lulu") return { type: "lulu", mode: clickedMode };
  return { type: "worker", workerId: model.workerId, workerMode: clickedMode === "queue" ? "active" : "paused" };
}

// ---- meter popover (Mira / Bram / Nova) -----------------------------------------------------

function severity(remainingPercent) {
  if (remainingPercent === null || remainingPercent === undefined) return null;
  return remainingPercent < 10 ? "crit" : remainingPercent < 30 ? "low" : "ok";
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

function junoRows(state, opts) {
  const m = buildJunoMeterModel(state, opts);
  const rows = [];
  if (m.usage?.fiveHour) rows.push({ label: "5h", text: `${formatTokens(m.usage.fiveHour.freshTokens)} tok`, percent: null, severity: null });
  if (m.usage?.weekly) rows.push({ label: "7d", text: `${formatTokens(m.usage.weekly.freshTokens)} tok`, percent: null, severity: null });
  if (m.quota) {
    rows.push({
      label: m.quota.window || "quota",
      text: `${m.quota.remainingPercent}% left`,
      percent: m.quota.remainingPercent,
      severity: severity(m.quota.remainingPercent),
    });
  }
  const note = m.usage && !m.quota ? "Plan cap % not exposed by Anthropic (local log totals)" : "";
  return { rows, note, status: m.status };
}

function kiwaRows(state) {
  const agy = state?.quota?.agy;
  const rows = [];
  if (agy && agy.ok !== false && Array.isArray(agy.groups)) {
    for (const g of agy.groups) {
      for (const b of Array.isArray(g?.buckets) ? g.buckets : []) {
        const rem = typeof b?.remaining === "number" && b.remaining >= 0 && b.remaining <= 1 ? Math.round(b.remaining * 100) : null;
        if (rem === null) continue;
        rows.push({ label: `${g.name || "agy"}${b.window ? " " + b.window : ""}`, text: `${rem}% left`, percent: rem, severity: severity(rem) });
        if (rows.length >= 4) return { rows, note: "" };
      }
    }
  }
  return { rows, note: "" };
}

function kopiRows(state) {
  const c = state?.quota?.copilot;
  if (!c || c.ok === false) return { rows: [], note: "" };
  const used = num(c.used);
  const limit = num(c.limit);
  if (used === null) return { rows: [], note: "" };
  const parts = [`${used.toLocaleString("en-US")}`];
  let percent = null;
  if (limit && limit > 0) {
    parts[0] += ` / ${limit.toLocaleString("en-US")}`;
    percent = Math.max(0, Math.min(100, Math.round(((limit - used) / limit) * 100)));
  }
  const reset = typeof c.reset === "string" && c.reset ? ` · resets ${c.reset}` : "";
  const src = c.source === "manual" ? "Manual count (no Copilot usage API)" : "";
  return { rows: [{ label: "Monthly", text: parts[0] + reset, percent, severity: severity(percent) }], note: src };
}

/** Meter popover model for Mira / Bram / Nova. `rows` is empty when no real telemetry exists. */
export function buildMeterModel(station, state, { name, nowMs = Date.now(), quotaProvider = null } = {}) {
  const title = name || station;
  const r = station === "mira" ? junoRows(state, { nowMs, quotaProvider }) : station === "bram" ? kiwaRows(state) : kopiRows(state);
  return {
    kind: "meter",
    station,
    title,
    rows: r.rows,
    note: r.rows.length === 0 ? "No usage telemetry yet" : r.note,
    pill: r.status ? { label: String(r.status).toUpperCase(), tone: r.status === "working" ? "busy" : r.status === "offline" ? "offline" : "idle" } : null,
  };
}

// ---- agent village (Claude Code and friends) ------------------------------------------------

const ago = (iso, nowMs) => {
  const min = Math.floor((nowMs - Date.parse(iso || "")) / 60e3);
  return !Number.isFinite(min) ? "" : min < 1 ? "just now" : min < 60 ? `${min} min` : `${Math.floor(min / 60)}h ${min % 60}m`;
};

const AGENT_NAMES = { claude: "Claude", codex: "Codex", gemini: "Gemini", antigravity: "Antigravity", qwen: "Qwen", droid: "Droid", copilot: "Copilot", opencode: "OpenCode" };
/** What a pet's session is doing, its level and how far the next level is. */
export function buildAgentModel(w, { name, nowMs = Date.now() } = {}) {
  const rows = [], online = Boolean(w?.online);
  if (w?.project) rows.push({ label: online ? "On" : "Last", text: online && AGENT_NAMES[w.agent] ? `${w.project} · ${AGENT_NAMES[w.agent]}` : w.project, percent: null });
  if (online && w.state !== "idle") rows.push({ label: "For", text: ago(w.since, nowMs), percent: null });
  if (w) {
    const span = Math.max(1, w.next_xp - w.level_xp);
    rows.push({ label: `Lv ${w.level}`, text: `${w.xp - w.level_xp}/${span}`, percent: Math.round(((w.xp - w.level_xp) / span) * 100), severity: "ok" });
    rows.push({ label: "Today", text: `${w.stats?.done_today || 0} done`, percent: null });
  }
  if (w?.badges?.length) rows.push({ label: "Badges", text: w.badges.map((b) => b.name).join(", "), percent: null });
  const pill = !online ? ["ASLEEP", "offline"] : w.attention ? ["NEEDS YOU", "busy"] : w.your_turn ? ["YOUR TURN", "ready"] : w.state === "idle" ? ["READY", "ready"] : ["WORKING", "busy"];
  return { kind: "meter", title: name, rows, note: online ? (w.your_turn ? `Finished ${ago(w.your_turn, nowMs) === "just now" ? "just now" : `${ago(w.your_turn, nowMs)} ago`}. Your turn!` : w.state === "idle" ? "Waiting for your next idea" : "") : "Open a session to wake me up", pill: { label: pill[0], tone: pill[1] } };
}
