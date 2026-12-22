// Claude (Mira) real usage / activity meter with a clean quota telemetry hook.
// Never fabricates numbers or fake percentages when real telemetry is absent.

import { isWorkerOnline, resolvePetMode } from "./worker_controls.js";

export const JUNO_WORKER_ID = "pet-mira";

function nonNegIntOrNull(val) {
  if (typeof val !== "number" || !Number.isFinite(val) || val < 0) return null;
  return Math.round(val);
}

function clampFraction(val) {
  if (typeof val !== "number" || !Number.isFinite(val)) return null;
  if (val < 0 || val > 1) return null;
  return val;
}

/**
 * Formats seconds into a concise duration label (e.g. `45s`, `7m 16s`, `1h 2m`).
 */
export function formatDuration(seconds) {
  const s = nonNegIntOrNull(seconds);
  if (s === null) return null;
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return remS > 0 ? `${m}m ${remS}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return remM > 0 ? `${h}h ${remM}m` : `${h}h`;
}

function parseQuotaRecord(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (raw.ok === false) return null;

  // Shape A: direct fraction { remaining_fraction | remaining | used_fraction, window?, reset? }
  const directRem =
    clampFraction(raw.remaining_fraction) ??
    clampFraction(raw.remaining) ??
    (clampFraction(raw.used_fraction) !== null ? 1 - raw.used_fraction : null);

  if (directRem !== null) {
    return {
      remainingFraction: directRem,
      remainingPercent: Math.round(directRem * 100),
      window: typeof raw.window === "string" && raw.window ? raw.window : null,
      reset: typeof (raw.reset || raw.reset_time) === "string" ? raw.reset || raw.reset_time : null,
      source: typeof raw.source === "string" && raw.source ? raw.source : "telemetry",
    };
  }

  // Shape B: { buckets: [{ window, remaining | remaining_fraction, reset }] }
  // or { groups: [{ name, buckets: [...] }] } (mirrors dashboard's agy quota shape)
  const buckets = [];
  if (Array.isArray(raw.buckets)) {
    buckets.push(...raw.buckets);
  }
  if (Array.isArray(raw.groups)) {
    for (const g of raw.groups) {
      if (g && Array.isArray(g.buckets)) buckets.push(...g.buckets);
    }
  }

  let tightest = null;
  for (const b of buckets) {
    if (!b || typeof b !== "object") continue;
    const rem =
      clampFraction(b.remaining_fraction) ??
      clampFraction(b.remaining) ??
      (clampFraction(b.used_fraction) !== null ? 1 - b.used_fraction : null);
    if (rem === null) continue;
    if (!tightest || rem < tightest.remainingFraction) {
      tightest = {
        remainingFraction: rem,
        remainingPercent: Math.round(rem * 100),
        window: typeof b.window === "string" && b.window ? b.window : null,
        reset: typeof (b.reset || b.reset_time) === "string" ? b.reset || b.reset_time : null,
        source: typeof raw.source === "string" && raw.source ? raw.source : "telemetry",
      };
    }
  }
  return tightest;
}

/**
 * Clean hook for Claude/Mira quota telemetry.
 * Checks (in priority order):
 * 1. Optional `quotaProvider({ state, worker })` callback
 * 2. `state.quota.claude` or `state.quota.mira`
 * 3. `worker.quota`
 * Returns `null` whenever no valid telemetry is present (never fabricates).
 */
export function extractJunoQuotaTelemetry(state, worker, quotaProvider = null) {
  if (typeof quotaProvider === "function") {
    try {
      const provided = quotaProvider({ state, worker });
      const parsed = parseQuotaRecord(provided);
      if (parsed) return parsed;
    } catch {
      // Telemetry hook errors must never break the HUD
    }
  }

  const fromState =
    parseQuotaRecord(state?.quota?.claude) || parseQuotaRecord(state?.quota?.mira);
  if (fromState) return fromState;

  return parseQuotaRecord(worker?.quota);
}

/** Compact token count: 999, 12.3k, 647k, 1.2M. Returns null for invalid input. */
export function formatTokens(n) {
  const v = nonNegIntOrNull(n);
  if (v === null) return null;
  const fmt = (x, u) => `${x >= 100 ? Math.round(x) : Math.round(x * 10) / 10}${u}`;
  if (v < 1000) return String(v);
  if (v < 1e6) return fmt(v / 1e3, "k");
  if (v < 1e9) return fmt(v / 1e6, "M");
  return fmt(v / 1e9, "B");
}

function parseUsageWindow(raw) {
  if (!raw || typeof raw !== "object") return null;
  const input = nonNegIntOrNull(raw.input_tokens);
  const output = nonNegIntOrNull(raw.output_tokens);
  const cacheCreate = nonNegIntOrNull(raw.cache_creation_tokens);
  const cacheRead = nonNegIntOrNull(raw.cache_read_tokens);
  if (input === null && output === null && cacheCreate === null && cacheRead === null) return null;
  const [i, o, cc, cr] = [input ?? 0, output ?? 0, cacheCreate ?? 0, cacheRead ?? 0];
  return {
    inputTokens: i,
    outputTokens: o,
    cacheCreationTokens: cc,
    cacheReadTokens: cr,
    // Fresh work excludes cache reads, which dwarf everything else and are cheap.
    freshTokens: i + o + cc,
    totalTokens: i + o + cc + cr,
    turns: nonNegIntOrNull(raw.turns),
    jobs: nonNegIntOrNull(raw.jobs),
  };
}

/**
 * Rolling-window token usage (`five_hour` / `weekly`) from local Claude logs, as served by the
 * dashboard under `quota.claude`. Works without any % cap. Returns null when absent/invalid.
 */
export function extractJunoUsageTelemetry(state, worker) {
  for (const raw of [state?.quota?.claude, state?.quota?.mira, worker?.quota]) {
    if (!raw || typeof raw !== "object" || raw.ok === false) continue;
    const fiveHour = parseUsageWindow(raw.five_hour);
    const weekly = parseUsageWindow(raw.weekly);
    if (fiveHour || weekly) return { fiveHour, weekly };
  }
  return null;
}

function findJunoWorker(state) {
  if (!state || !Array.isArray(state.workers)) return null;
  return (
    state.workers.find((w) => w && w.id === JUNO_WORKER_ID) ||
    state.workers.find((w) => w && w.pet === "mira") ||
    null
  );
}

function jobsWeekFromDaily(state, workerId) {
  const series = state?.daily?.series;
  if (!series || typeof series !== "object") return null;
  const arr = series[workerId];
  if (!Array.isArray(arr) || arr.length === 0) return null;
  let total = 0;
  for (const n of arr) {
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return null;
    total += n;
  }
  return Math.round(total);
}

/**
 * Builds the view model for Mira's (Claude's) usage / activity meter from real
 * `/workers` and queue stats. Never invents counts or percentages.
 */
export function buildJunoMeterModel(state, { nowMs = Date.now(), quotaProvider = null } = {}) {
  const worker = findJunoWorker(state);
  const stats = worker && typeof worker.stats === "object" && worker.stats ? worker.stats : null;

  const online = worker ? isWorkerOnline(worker, nowMs) : false;
  const status = worker ? resolvePetMode(worker, { nowMs }) : "unknown";

  const doneToday = nonNegIntOrNull(stats?.done_today);
  const jobsWeek =
    nonNegIntOrNull(stats?.jobs_week) ??
    (worker ? jobsWeekFromDaily(state, worker.id) : null);
  const avgSeconds = nonNegIntOrNull(stats?.avg_seconds);
  const claimedNow = worker
    ? Math.max(
        nonNegIntOrNull(worker.claimed_now) ?? 0,
        Array.isArray(worker.current) ? worker.current.length : 0,
      )
    : 0;
  const lastFinishedAt =
    typeof stats?.last_finished_at === "string" && stats.last_finished_at
      ? stats.last_finished_at
      : null;

  const quota = extractJunoQuotaTelemetry(state, worker, quotaProvider);
  const usage = extractJunoUsageTelemetry(state, worker);

  const barPercent = quota ? quota.remainingPercent : null;
  let barSeverity = null;
  if (barPercent !== null) {
    barSeverity = barPercent < 10 ? "crit" : barPercent < 30 ? "low" : "ok";
  }

  // Build compact HUD readout strictly from real numbers
  const parts = [];
  if (barPercent !== null) {
    parts.push(`${barPercent}%`);
  }
  if (usage) {
    if (usage.fiveHour) parts.push(`5h ${formatTokens(usage.fiveHour.freshTokens)}`);
    if (usage.weekly) parts.push(`wk ${formatTokens(usage.weekly.freshTokens)}`);
  }
  if (doneToday !== null && jobsWeek !== null) {
    parts.push(`${doneToday}d/${jobsWeek}w`);
  } else if (doneToday !== null) {
    parts.push(`${doneToday}d`);
  } else if (jobsWeek !== null) {
    parts.push(`${jobsWeek}w`);
  } else if (claimedNow > 0) {
    parts.push(`${claimedNow} active`);
  }

  const compactText =
    parts.length > 0
      ? `Mira ${parts.join(" · ")}`
      : worker
        ? `Mira ${status.toUpperCase()}`
        : "Mira --";

  const tooltipLines = [];
  if (!worker) {
    tooltipLines.push("Mira (Claude): waiting for worker stats");
  } else {
    const stateLabel =
      status === "working"
        ? `Working (${claimedNow || 1} active)`
        : status === "sleeping"
          ? "Paused"
          : status === "offline"
            ? "Offline"
            : "Idle";
    tooltipLines.push(`Mira (Claude / ${worker.id}): ${stateLabel}`);
    const statParts = [];
    if (doneToday !== null) statParts.push(`${doneToday} today`);
    if (jobsWeek !== null) statParts.push(`${jobsWeek} this week`);
    const avgFmt = formatDuration(avgSeconds);
    if (avgFmt) statParts.push(`avg ${avgFmt}`);
    if (statParts.length > 0) {
      tooltipLines.push(`Activity: ${statParts.join(" · ")}`);
    } else {
      tooltipLines.push("Activity: no queue stats reported yet");
    }
    if (quota) {
      const win = quota.window ? ` (${quota.window})` : "";
      const reset = quota.reset ? ` · resets ${quota.reset}` : "";
      tooltipLines.push(`Quota remaining${win}: ${quota.remainingPercent}%${reset}`);
    } else if (!usage) {
      tooltipLines.push("Quota telemetry: not exposed by CLI (activity-only)");
    }
    if (usage) {
      const line = (label, u) => {
        const bits = [
          `${formatTokens(u.freshTokens)} tokens (in ${formatTokens(u.inputTokens)}, out ${formatTokens(u.outputTokens)}, cache write ${formatTokens(u.cacheCreationTokens)})`,
          `cache read ${formatTokens(u.cacheReadTokens)}`,
        ];
        if (u.turns !== null) bits.push(`${u.turns} turns`);
        if (u.jobs !== null) bits.push(`${u.jobs} jobs`);
        return `${label}: ${bits.join(" · ")}`;
      };
      if (usage.fiveHour) tooltipLines.push(line("Last 5h", usage.fiveHour));
      if (usage.weekly) tooltipLines.push(line("Last 7d", usage.weekly));
      if (!quota) tooltipLines.push("Plan cap % not exposed by Anthropic (local log totals)");
    }
  }

  return {
    workerId: worker ? worker.id : JUNO_WORKER_ID,
    online,
    status,
    claimedNow,
    doneToday,
    jobsWeek,
    avgSeconds,
    lastFinishedAt,
    quota,
    usage,
    barPercent,
    barSeverity,
    compactText,
    tooltip: tooltipLines.join("\n"),
  };
}
