// Pure remote worker toggle state & optimistic update controller for Agents Village.
// Supports Lulu (pet-lulu), Ren (pet-ren), and Pip (pet-pip) identically
// regardless of which host runs Agents Village.

export const REMOTE_WORKERS = Object.freeze([
  Object.freeze({ id: "pet-lulu", name: "Lulu" }),
  Object.freeze({ id: "pet-ren", name: "Ren" }),
  Object.freeze({ id: "pet-pip", name: "Pip" }),
]);

export const ONLINE_TIMEOUT_MS = 60_000;
export const TIMER_WORKER_ONLINE_TIMEOUT_MS = 180_000;
export const VALID_MODES = Object.freeze(["active", "paused"]);

const SAFE_WORKER_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const TIMER_WORKER_IDS = new Set([
  "pet-ren",
  "pet-mira",
  "pet-bram",
  "pet-nova",
]);

export function isValidWorkerId(workerId) {
  return (
    typeof workerId === "string" &&
    SAFE_WORKER_ID.test(workerId) &&
    !workerId.includes("..")
  );
}

export function isValidWorkerMode(mode) {
  return mode === "active" || mode === "paused";
}

function onlineTimeoutMsForWorker(worker) {
  return TIMER_WORKER_IDS.has(worker?.id)
    ? TIMER_WORKER_ONLINE_TIMEOUT_MS
    : ONLINE_TIMEOUT_MS;
}

/**
 * Parses an ISO-8601 timestamp string into epoch milliseconds, or returns null.
 */
export function parseLastSeenMs(lastSeen) {
  if (typeof lastSeen !== "string" || !lastSeen.trim()) return null;
  const ms = Date.parse(lastSeen);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Determines whether a worker is online:
 * 1. Uses the authoritative boolean `worker.online` from `GET /workers` when present.
 * 2. Fallback: timer workers allow 180s between heartbeats; continuous pollers allow 60s.
 */
export function isWorkerOnline(worker, nowMs = Date.now()) {
  if (!worker || typeof worker !== "object") return false;
  if (typeof worker.online === "boolean") {
    return worker.online;
  }
  const seenMs = parseLastSeenMs(worker.last_seen);
  if (seenMs === null) return false;
  return nowMs - seenMs <= onlineTimeoutMsForWorker(worker);
}

// The server can say which pet a worker belongs to ("villager": "lulu" on lulu-aider). Remembered here so that
// events and history from those workers reach the same pet. Keys are the pet's own word (lulu, ren, pip ...).
const PET_KEY = { "pet-mira": "mira", "pet-bram": "bram", "pet-lulu": "lulu", "pet-ren": "ren", "pet-pip": "pip", "pet-nova": "nova", "pet-coco": "coco", "pet-sol": "sol" };
const extraWorkers = new Map();   // worker id -> pet key, from the server's "villager" field
/** Learns the "villager" field of every worker in a state payload. */
export function rememberWorkerPets(workers) {
  if (!Array.isArray(workers)) return;
  for (const w of workers) if (w && typeof w.id === "string" && typeof w.pet === "string" && w.pet && !PET_KEY[w.id]) extraWorkers.set(w.id, w.pet.toLowerCase());
}
const ownIds = (petId) => (petId === "pet-pip" ? ["pet-pip", "pet-pip-2"] : [petId]);
/** Every worker that counts for a pet: its own, plus any the server tagged with it (for events, history, the paper). */
export function workerIdsForPet(petId) {
  const base = ownIds(petId), key = PET_KEY[petId];
  if (key) for (const [id, pet] of extraWorkers) if (pet === key && !base.includes(id)) base.push(id);
  return base;
}
const busy = (w) => (Array.isArray(w.current) ? w.current.length : Number(w.current) || 0) > 0 || Number(w.claimed_now) > 0;

// The worker a pet's on/off controls act on: only the villager's own workers (never a tagged extra like lulu-aider),
// the online one first, then the most recently seen. Keeps the original queue record.
export function findWorkerForPet(workers, petId, nowMs = Date.now()) {
  return pickWorker(workers, ownIds(petId), nowMs, false);
}

// The worker a pet shows (walk, bubble, mood): also the tagged extras, and a worker with a job comes first.
export function findShownWorker(workers, petId, nowMs = Date.now()) {
  if (!Array.isArray(workers)) return null;
  rememberWorkerPets(workers);
  return pickWorker(workers, workerIdsForPet(petId), nowMs, true);
}

function pickWorker(workers, ids, nowMs, busyFirst) {
  if (!Array.isArray(workers)) return null;
  let best = null;
  for (const worker of workers) {
    if (!worker || !ids.includes(worker.id)) continue;
    if (!best) {
      best = worker;
      continue;
    }
    // a worker with a job beats an idle one, an online one beats an offline one, then the most recently seen
    const online = isWorkerOnline(worker, nowMs), bestOnline = isWorkerOnline(best, nowMs);
    const working = busyFirst && online && busy(worker), bestWorking = busyFirst && bestOnline && busy(best);
    const seen = parseLastSeenMs(worker.last_seen) ?? -Infinity;
    const bestSeen = parseLastSeenMs(best.last_seen) ?? -Infinity;
    if (working !== bestWorking ? working : online !== bestOnline ? online : seen > bestSeen) best = worker;
  }
  return best;
}

/**
 * Normalizes a worker's mode field to `"active"` or `"paused"`.
 */
export function normalizeWorkerMode(worker) {
  if (worker && worker.mode === "paused") return "paused";
  return "active";
}

/**
 * Resolves the pet animation state (`offline` | `sleeping` | `working` | `idle`)
 * from worker data, effective mode, and online status.
 */
export function resolvePetMode(worker, { nowMs = Date.now(), optimisticMode = null } = {}) {
  if (!worker || typeof worker !== "object") return "offline";
  const online = isWorkerOnline(worker, nowMs);
  if (!online) return "offline";

  const mode = isValidWorkerMode(optimisticMode)
    ? optimisticMode
    : normalizeWorkerMode(worker);

  if (mode === "paused" || worker.enabled === false) {
    return "sleeping";
  }

  const rawState = String(worker.state || worker.status || "").toLowerCase();
  const claimedCount = Number(worker.claimed_now || 0);
  const hasCurrent = Array.isArray(worker.current) && worker.current.length > 0;
  const adhocWorking = Boolean(worker.adhoc && worker.adhoc.state === "working");
  if (
    claimedCount > 0 ||
    hasCurrent ||
    adhocWorking ||
    rawState === "working" ||
    rawState === "busy" ||
    rawState === "running" ||
    rawState === "typing"
  ) {
    return "working";
  }
  if (
    rawState === "sleeping" ||
    rawState === "sleep" ||
    rawState === "asleep" ||
    rawState === "paused"
  ) {
    return "sleeping";
  }
  return "idle";
}

function formatLastSeenAge(worker, nowMs) {
  const seenMs = parseLastSeenMs(worker?.last_seen);
  if (seenMs === null) return "never seen";
  const ageSec = Math.max(0, Math.round((nowMs - seenMs) / 1000));
  if (ageSec < 60) return `${ageSec}s ago`;
  if (ageSec < 3600) return `${Math.floor(ageSec / 60)}m ago`;
  if (ageSec < 86400) return `${Math.floor(ageSec / 3600)}h ago`;
  return `${Math.floor(ageSec / 86400)}d ago`;
}

/**
 * Computes the complete UI toggle model for a remote worker.
 */
export function resolveToggleState(
  worker,
  {
    id = worker?.id || "",
    name = worker?.name || worker?.id || "",
    nowMs = Date.now(),
    optimisticMode = null,
    pending = false,
    error = null,
  } = {},
) {
  const online = isWorkerOnline(worker, nowMs);
  const mode = isValidWorkerMode(optimisticMode)
    ? optimisticMode
    : normalizeWorkerMode(worker);
  const offline = !online;
  const isOn = online && mode === "active";
  const disabled = offline || Boolean(pending);
  const petMode = resolvePetMode(worker, { nowMs, optimisticMode });

  let label;
  let tooltip;
  if (offline) {
    label = "Offline";
    const seen = worker ? formatLastSeenAge(worker, nowMs) : "no heartbeat";
    tooltip = `${name} (${id}): Offline (${seen})`;
  } else if (pending) {
    label = isOn ? "ON…" : "OFF…";
    tooltip = `${name} (${id}): Updating mode to ${mode}…`;
  } else if (isOn) {
    label = "ON";
    tooltip = `${name} (${id}): Active — click to pause`;
  } else {
    label = "OFF";
    tooltip = `${name} (${id}): Paused — click to resume`;
  }

  if (error) {
    tooltip = `${tooltip} (Last toggle failed: ${error})`;
  }

  return {
    id,
    name,
    online,
    offline,
    mode,
    isOn,
    disabled,
    pending: Boolean(pending),
    error: error || null,
    petMode,
    label,
    tooltip,
  };
}

/**
 * Returns the next target mode (`"active"` | `"paused"`) when the user clicks a toggle,
 * or `null` if the worker is offline or already updating.
 */
export function nextModeForToggle(toggleState) {
  if (!toggleState || toggleState.offline || toggleState.disabled || toggleState.pending) {
    return null;
  }
  return toggleState.mode === "active" ? "paused" : "active";
}

/**
 * Merges `GET /workers` payload into `/api/state` payload without losing dashboard
 * stats, quota, reviews, or pending queues.
 *
 * When `workersPayload` comes directly from `GET /workers` (`source !== "api_state"`),
 * its `online`, `mode`, `last_seen`, `enabled`, and `claimed_now` fields are authoritative.
 * When only `/api/state` is available (whose proxy may use a 300s `last_seen_age`),
 * `online` is derived from each worker's heartbeat window unless it holds an active job.
 */
export function mergeWorkersPayload(statePayload, workersPayload, nowMs = Date.now()) {
  const workersIsApiState = Boolean(
    workersPayload &&
      typeof workersPayload === "object" &&
      workersPayload.source === "api_state",
  );
  const base =
    statePayload && typeof statePayload === "object"
      ? { ...statePayload }
      : workersIsApiState
        ? { ...workersPayload }
        : {};
  const stateWorkers = Array.isArray(base.workers) ? base.workers : [];
  const directWorkers =
    workersPayload && Array.isArray(workersPayload.workers) && !workersIsApiState
      ? workersPayload.workers
      : null;

  const refNowMs = (() => {
    const serverMs = parseLastSeenMs(base.server_time);
    return serverMs !== null ? serverMs : nowMs;
  })();

  if (!directWorkers) {
    // Re-evaluate the dashboard's 300s `online` value using each worker's heartbeat window.
    base.workers = stateWorkers.map((w) => {
      if (!w || typeof w !== "object") return w;
      const hasActiveWork =
        Number(w.claimed_now || 0) > 0 ||
        (Array.isArray(w.current) && w.current.length > 0) ||
        (w.adhoc && w.adhoc.state === "working");
      if (hasActiveWork) {
        return { ...w, online: true };
      }
      if (typeof w.last_seen_age === "number") {
        // Strip the dashboard's 300s `online` override so our worker-specific window applies.
        const { online: _ignored, ...rest } = w;
        const timeoutMs = onlineTimeoutMsForWorker(w);
        const online =
          typeof rest.last_seen === "string" && rest.last_seen.trim()
            ? isWorkerOnline(rest, refNowMs)
            : Number.isFinite(w.last_seen_age) &&
              w.last_seen_age >= 0 &&
              w.last_seen_age <= timeoutMs / 1000;
        return { ...rest, online };
      }
      return w;
    });
    return base;
  }

  const byId = new Map();
  for (const w of stateWorkers) {
    if (w && typeof w.id === "string") byId.set(w.id, { ...w });
  }
  for (const dw of directWorkers) {
    if (!dw || typeof dw.id !== "string") continue;
    const prev = byId.get(dw.id) || {};
    const online =
      typeof dw.online === "boolean" ? dw.online : isWorkerOnline(dw, refNowMs);
    const merged = {
      ...prev,
      ...dw,
      online,
      // Keep dashboard enrichments if absent from /workers
      stats: dw.stats ?? prev.stats,
      current: dw.current ?? prev.current,
      adhoc: dw.adhoc ?? prev.adhoc,
      pet: dw.pet ?? prev.pet,
    };
    byId.set(dw.id, merged);
  }
  base.workers = Array.from(byId.values());
  return base;
}

/**
 * Optimistic toggle controller with rollback on error and safe server reconciliation.
 */
export function createOptimisticToggleController({ setWorkerMode, onUpdate = () => {} }) {
  const entries = new Map();
  let seq = 0;

  function getEntry(workerId) {
    return (
      entries.get(workerId) || {
        optimisticMode: null,
        pending: false,
        error: null,
        settledSeq: 0,
      }
    );
  }

  function beginPoll() {
    return ++seq;
  }

  function getOverlay(workerId) {
    const e = getEntry(workerId);
    return {
      optimisticMode: e.optimisticMode,
      pending: e.pending,
      error: e.error,
    };
  }

  function setConfirmedMode(workerId, mode) {
    if (!isValidWorkerId(workerId) || !isValidWorkerMode(mode)) return;
    entries.set(workerId, {
      optimisticMode: mode,
      pending: false,
      error: null,
      settledSeq: ++seq,
    });
    onUpdate();
  }

  function reconcileFromServer(workers, pollSeq = null) {
    if (!Array.isArray(workers)) return;
    const byId = new Map(workers.filter((w) => w && w.id).map((w) => [w.id, w]));
    let changed = false;
    for (const [id, entry] of entries.entries()) {
      if (entry.pending) continue;
      if (entry.optimisticMode === null) continue;
      const serverWorker = byId.get(id);
      if (!serverWorker) continue;
      const serverMode = normalizeWorkerMode(serverWorker);
      const isFresherPoll = typeof pollSeq === "number" && pollSeq > (entry.settledSeq || 0);
      if (entry.optimisticMode === serverMode || isFresherPoll) {
        entries.set(id, {
          optimisticMode: null,
          pending: false,
          error: entry.error,
          settledSeq: entry.settledSeq || 0,
        });
        changed = true;
      }
    }
    if (changed) onUpdate();
  }

  function clearError(workerId) {
    const cur = entries.get(workerId);
    if (cur && cur.error) {
      entries.set(workerId, { ...cur, error: null });
      onUpdate();
    }
  }

  async function toggle(workerId, workerRecord, { nowMs = Date.now(), name = workerId } = {}) {
    if (!isValidWorkerId(workerId)) {
      return { ok: false, skipped: true, reason: "invalid_worker_id" };
    }
    const prev = getEntry(workerId);
    const currentToggle = resolveToggleState(workerRecord, {
      id: workerId,
      name,
      nowMs,
      ...prev,
    });
    const nextMode = nextModeForToggle(currentToggle);
    if (!nextMode) {
      return {
        ok: false,
        skipped: true,
        reason: currentToggle.offline ? "offline" : "busy",
      };
    }

    // Apply optimistic state immediately
    ++seq;
    entries.set(workerId, {
      optimisticMode: nextMode,
      pending: true,
      error: null,
      settledSeq: prev.settledSeq || 0,
    });
    onUpdate();

    try {
      const resp = await setWorkerMode(workerId, nextMode);
      const confirmedMode =
        resp && isValidWorkerMode(resp.mode) ? resp.mode : nextMode;
      entries.set(workerId, {
        optimisticMode: confirmedMode,
        pending: false,
        error: null,
        settledSeq: ++seq,
      });
      onUpdate();
      return { ok: true, mode: confirmedMode, response: resp };
    } catch (err) {
      // Roll back optimistic mode to previous confirmed state
      const msg =
        err && typeof err.message === "string" && err.message.trim()
          ? err.message.trim()
          : String(err || "request failed");
      entries.set(workerId, {
        optimisticMode: prev.optimisticMode,
        pending: false,
        error: msg,
        settledSeq: ++seq,
      });
      onUpdate();
      return { ok: false, rolledBack: true, error: msg };
    }
  }

  return {
    beginPoll,
    getOverlay,
    setConfirmedMode,
    reconcileFromServer,
    clearError,
    toggle,
  };
}
