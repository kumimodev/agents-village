export const MODES = ["off", "local", "queue"];

export const MODE_LABELS = { off: "OFF", local: "LOCAL", queue: "QUEUE" };

const DESCRIPTIONS = {
  off: "Lulu is off: engine stopped, no queue pickup",
  local: "Lulu runs the local engine for direct use only",
  queue: "Lulu runs the engine and picks up jobs from the village queue",
};

export function isValidMode(mode) {
  return MODES.includes(mode);
}

/** Returns the mode to switch to after clicking `clicked`, or null if nothing should change. */
export function nextModeFromClick(current, clicked) {
  if (!isValidMode(clicked)) return null;
  if (clicked === current) return null;
  return clicked;
}

export function describeMode(mode) {
  return DESCRIPTIONS[mode] || "Unknown mode";
}

const PILLS = {
  stopped: { label: "STOPPED", color: "#9a9a9a" },
  loading: { label: "LOADING", color: "#f0b429" },
  ready: { label: "READY", color: "#4fc36b" },
};

/** Maps engine_state -> { label, color }. Unknown states are treated as stopped. */
export function pillFor(engineState, _mode) {
  return { ...(PILLS[engineState] || PILLS.stopped) };
}
