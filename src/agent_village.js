// The village for coding agents: turns "a session did X" events into the same state the strip already reads.
// Pure and browser-safe (the local server, the demo and the tests all use it). Time is passed in.
//
// Event: { agent, session, project, type, label?, ok?, ts?, quiet? }   quiet: ms of silence after which a working pet counts as stopped (1-12 min)
//   gone?: ms idle after which the session counts as closed, for agents that never say goodbye (5 min-2 h)
//   type: start | prompt | activity | needs | done | failed | interrupted | end

import { WORKERS } from "./pet_sprites.js";

export const PET_IDS = WORKERS.map((w) => w.id);
export const NAMES = Object.fromEntries(WORKERS.map((w) => [w.id, w.name]));
export const QUIET_MS = 12 * 60e3;       // working but silent this long (Esc on older versions, crash): treat as idle
export const GONE_MS = 2 * 3600e3;       // idle this long without a goodbye: the terminal was closed
export const CALL_AFTER_MS = 1500;
export const TURN_BUBBLE_MS = 15 * 60e3;  // a finished pet says "Your turn" this long       // a question answered faster than this was approved automatically
const KEEP_HISTORY = 60, KEEP_LOG = 80, KEEP_DAYS = 35, MAX_SESSIONS = 200;
const DAY = 86400e3;

/** Badges a pet can earn, in the order they are shown. */
export const BADGES = {
  first: { name: "First steps", how: "finished a first task" },
  quick: { name: "Quick reply", how: "got an answer within 5 seconds" },
  owl: { name: "Night owl", how: "finished a task between midnight and 5 am" },
  bird: { name: "Early bird", how: "finished a task between 5 and 7 am" },
  marathon: { name: "Marathon", how: "worked on one task for an hour" },
  ten: { name: "Busy day", how: "finished 10 tasks in one day" },
  hundred: { name: "Centurion", how: "finished 100 tasks" },
};

/** Tasks finished -> level: 1 at the start, then 3, 12, 27, 48... tasks. */
export const levelFor = (xp) => Math.floor(Math.sqrt(Math.max(0, Number(xp) || 0) / 3)) + 1;
export const xpForLevel = (level) => 3 * (level - 1) ** 2;

const text = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);
const iso = (ms) => (ms ? new Date(ms).toISOString() : null);
const TYPES = new Set(["start", "prompt", "activity", "needs", "done", "failed", "interrupted", "end", "adopt"]);

/** Local calendar day, e.g. "2026-12-22". */
export function dayKey(ms) {
  const d = new Date(ms), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
/** The last n calendar days, oldest first (noon steps, so clock changes cannot skip a day). */
export function lastDays(now, n = 7) {
  const noon = new Date(now); noon.setHours(12, 0, 0, 0);
  return Array.from({ length: n }, (_, i) => dayKey(noon.getTime() - (n - 1 - i) * DAY));
}

/** Clean an incoming event, or null when it makes no sense. */
export function cleanEvent(e, now) {
  if (!e || typeof e !== "object" || !TYPES.has(e.type)) return null;
  const session = text(e.session, 100);
  if (!session) return null;
  const ts = Number(e.ts);
  return {
    type: e.type, session, agent: text(e.agent, 24) || "agent", project: text(e.project, 60) || "project",
    label: text(e.label, 40), ts: Number.isFinite(ts) && Math.abs(now - ts) < 60e3 ? ts : now,
    quiet: Number(e.quiet) >= 60e3 ? Math.min(QUIET_MS, Number(e.quiet)) : 0,
    gone: Number(e.gone) >= 5 * 60e3 ? Math.min(GONE_MS, Number(e.gone)) : 0,
  };
}

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
function restore(saved) {
  const s = obj(saved), pets = {}, daily = {};
  for (const id of PET_IDS) {
    const p = obj(obj(s.pets)[id]);
    const badges = Object.fromEntries(Object.entries(obj(p.badges)).filter(([k, at]) => BADGES[k] && Number(at) > 0).map(([k, at]) => [k, Number(at)]));
    pets[id] = { xp: Math.max(0, Math.floor(Number(p.xp) || 0)), project: text(p.project, 60), lastDone: Number(p.lastDone) || 0, usedAt: Number(p.usedAt) || 0, badges };
  }
  for (const [day, row] of Object.entries(obj(s.daily))) {
    if (!/^\d{4}-\d\d-\d\d$/.test(day)) continue;
    daily[day] = {};
    for (const id of PET_IDS) if (Number(obj(row)[id]) > 0) daily[day][id] = Math.floor(Number(row[id]));
  }
  const waits = {};
  for (const [day, w] of Object.entries(obj(s.waits))) {
    const n = Math.floor(Number(obj(w).n) || 0);
    if (/^\d{4}-\d\d-\d\d$/.test(day) && n > 0) waits[day] = { n, ms: Math.max(0, Number(w.ms) || 0), longest: Math.max(0, Number(w.longest) || 0) };
  }
  const work = {};
  for (const [day, row] of Object.entries(obj(s.work))) {
    if (!/^\d{4}-\d\d-\d\d$/.test(day)) continue;
    work[day] = {};
    for (const id of PET_IDS) if (Number(obj(row)[id]) > 0) work[day][id] = Math.round(Number(row[id]));
  }
  const rows = (v, n) => (Array.isArray(v) ? v.filter((r) => r && typeof r === "object") : []).slice(0, n);
  return { pets, daily, waits, work, history: rows(s.history, KEEP_HISTORY).filter((h) => h.status !== "claimed"), log: rows(s.log, KEEP_LOG), seq: Math.max(0, Math.floor(Number(s.seq) || 0)) };
}

export function createVillage(saved) {
  const S = restore(saved), sessions = new Map();
  /** A call you answered: how long the pet waited for you. */
  /** Time a pet spent working, booked on the day the stretch ended. */
  function worked(s, until, now) {
    if (!s.pet || s.status !== "working") return;
    const ms = Math.max(0, Math.min(until, now) - s.since), day = (S.work[dayKey(now)] ||= {});
    if (ms) day[s.pet] = (day[s.pet] || 0) + ms;
  }
  function earn(s, key, now) {
    const p = s.pet && S.pets[s.pet];
    if (!p || p.badges[key]) return;
    p.badges[key] = now;
    say(s, `earned the ${BADGES[key].name} badge`, now);
  }
  function answered(s, now) {
    const w = (S.waits[dayKey(now)] ||= { n: 0, ms: 0, longest: 0 }), ms = Math.max(0, now - s.since);
    w.n++; w.ms += ms; w.longest = Math.max(w.longest, ms);
    if (ms <= 5000) earn(s, "quick", now);
  }

  const petOf = (id) => [...sessions.values()].find((s) => s.pet === id);
  /** A project keeps its pet; otherwise a pet without a project; otherwise the one unused for longest. */
  function seat(s, now) {
    if (s.pet) return;
    const free = PET_IDS.filter((id) => !petOf(id));
    if (!free.length) return;
    s.pet = free.find((id) => S.pets[id].project === s.project) ?? free.find((id) => !S.pets[id].project)
      ?? free.reduce((a, b) => (S.pets[b].usedAt < S.pets[a].usedAt ? b : a));
    S.pets[s.pet].project = s.project;
    S.pets[s.pet].usedAt = now;
  }
  function say(s, what, now) {
    S.log.unshift({ at: iso(now), pet: s.pet, name: NAMES[s.pet] || "Visitor", project: s.project, agent: s.agent, what });
    S.log.length = Math.min(S.log.length, KEEP_LOG);
  }
  function begin(s, now) {
    if (s.turn) return;
    s.turn = { id: `t${++S.seq}`, status: "claimed", claimed_by: s.pet, result_by: s.agent, project: s.project, title: s.project, started_at: iso(now), finished_at: null, review_status: "" };
    S.history.unshift(s.turn);
    S.history.length = Math.min(S.history.length, KEEP_HISTORY);
  }
  function finish(s, status, now) {
    const t = s.turn;
    if (!t) return;
    s.turn = null;
    t.claimed_by = s.pet;
    t.finished_at = iso(now);
    t.status = status;
    if (status === "stopped") { S.history = S.history.filter((h) => h !== t); return; }   // not a finished task
    if (status !== "done" || !s.pet) return;
    const p = S.pets[s.pet], before = levelFor(p.xp), day = (S.daily[dayKey(now)] ||= {});
    p.xp++;
    p.lastDone = now;
    day[s.pet] = (day[s.pet] || 0) + 1;
    if (levelFor(p.xp) > before) say(s, `reached level ${levelFor(p.xp)}`, now);
    const hour = new Date(now).getHours();
    earn(s, "first", now);
    if (hour < 5) earn(s, "owl", now);
    else if (hour < 7) earn(s, "bird", now);
    if (now - Date.parse(t.started_at) >= 3600e3) earn(s, "marathon", now);
    if (day[s.pet] >= 10) earn(s, "ten", now);
    if (p.xp >= 100) earn(s, "hundred", now);
  }
  function drop(s, now) { worked(s, s.at, now); finish(s, "stopped", now); sessions.delete(s.id); }

  function tidy(now) {
    for (const s of [...sessions.values()]) {
      if (s.status === "working" && now - s.at >= (s.quiet || QUIET_MS)) { worked(s, s.at, now); finish(s, "stopped", now); s.status = "idle"; s.label = ""; }
      if (now - s.at >= (s.status === "idle" && s.gone ? s.gone : GONE_MS)) drop(s, now);     // a short "gone" only for idle pets: never while asking or working
    }
    for (const s of sessions.values()) if (s.status === "needs" && !s.called && now - s.since >= CALL_AFTER_MS) { s.called = true; say(s, "needs you", now); }
    for (const s of sessions.values()) seat(s, now);          // a visitor takes a seat that became free
    for (const d of Object.keys(S.daily).sort().slice(0, -KEEP_DAYS)) delete S.daily[d];
    for (const d of Object.keys(S.waits).sort().slice(0, -KEEP_DAYS)) delete S.waits[d];
    for (const d of Object.keys(S.work).sort().slice(0, -KEEP_DAYS)) delete S.work[d];
  }

  /** "This project is Mira's": the pet keeps it from now on, and an open session moves over when Mira is free. */
  function adopt(project, who, now) {
    const want = String(who || "").toLowerCase(), id = PET_IDS.find((k) => k === want || NAMES[k].toLowerCase() === want);
    if (!id) return false;
    for (const k of PET_IDS) if (k !== id && S.pets[k].project === project) S.pets[k].project = "";
    S.pets[id].project = project;
    const s = [...sessions.values()].find((x) => x.project === project && x.pet !== id);
    if (s && !petOf(id)) {
      if (s.turn) s.turn.claimed_by = id;
      if (s.status === "working") { worked(s, now, now); s.since = now; }   // time so far stays with the old pet
      s.pet = id;
    }
    S.log.unshift({ at: iso(now), pet: id, name: NAMES[id], project, agent: "", what: "was adopted" });
    S.log.length = Math.min(S.log.length, KEEP_LOG);
    return true;
  }

  /** Returns true when the event was used. */
  function apply(raw, now) {
    const e = cleanEvent(raw, now);
    if (!e) return false;
    tidy(now);
    if (e.type === "adopt") return adopt(e.project, e.label, now);
    let s = sessions.get(e.session);
    if (e.type === "end") { if (s) { say(s, "went home", now); drop(s, now); tidy(now); } return Boolean(s); }
    if (!s) {
      if (sessions.size >= MAX_SESSIONS) return false;
      s = { id: e.session, agent: e.agent, project: e.project, pet: null, status: "idle", label: "", at: now, since: now, closed: 0, turn: null };
      sessions.set(s.id, s);
      seat(s, now);
      say(s, "came to work", now);
    }
    // Hooks run side by side, so an "activity" sent before the end of a turn can arrive after it.
    if ((e.type === "activity" || e.type === "needs") && e.ts <= s.closed) return false;
    s.at = now; s.quiet = e.quiet || 0; s.gone = e.gone || 0;
    const go = (status) => { if (s.status !== status) { if (s.status === "needs" && s.called) answered(s, now); worked(s, now, now); s.status = status; s.since = now; } };
    switch (e.type) {
      case "prompt": s.doneAt = 0; go("working"); s.label = "Thinking"; begin(s, now); say(s, "started a task", now); break;
      case "activity": go("working"); if (e.label) s.label = e.label; begin(s, now); break;
      case "needs": if (s.status !== "needs") s.called = false; go("needs"); s.label = e.label || "Waiting for your answer"; break;
      case "done": if (s.turn) { say(s, "finished a task", now); s.doneAt = now; } finish(s, "done", now); go("idle"); s.label = ""; s.closed = e.ts; break;
      case "failed": s.doneAt = 0; if (s.turn) say(s, "ran into trouble", now); finish(s, "failed", now); go("idle"); s.label = ""; s.closed = e.ts; break;
      case "interrupted": finish(s, "stopped", now); go("idle"); s.label = ""; s.closed = e.ts; break;
      default: break;
    }
    return true;
  }

  function state(now) {
    tidy(now);
    const today = S.daily[dayKey(now)] || {}, days = lastDays(now), todayKey = dayKey(now);
    /** Booked work plus the stretch running right now. */
    const workMs = (id, day) => (S.work[day]?.[id] || 0) + (day === todayKey && petOf(id)?.status === "working" ? Math.max(0, now - petOf(id).since) : 0);
    const workers = PET_IDS.map((id) => {
      const s = petOf(id), p = S.pets[id], level = levelFor(p.xp);
      return {
        id, name: NAMES[id], session: s?.id || "", online: Boolean(s), enabled: true, state: !s ? "offline" : s.status === "idle" ? "idle" : "working",
        claimed_now: s?.turn ? 1 : 0, last_seen: iso(s?.at), project: s?.project || p.project, agent: s?.agent || "",
        current: s && s.status !== "idle" ? [{ id: s.turn?.id || s.id, title: s.project, category: s.label }] : [],
        bubble: s && s.status !== "idle" && !(s.status === "needs" && s.called) ? s.label : s?.status === "idle" && s.doneAt && now - s.doneAt < TURN_BUBBLE_MS ? "Your turn" : "",
        attention: s?.status === "needs" && s.called ? { text: s.label, since: iso(s.since) } : null,
        your_turn: s?.status === "idle" && s.doneAt ? iso(s.doneAt) : null,     // finished, waiting for your next message
        since: iso(s?.since), badges: Object.keys(BADGES).filter((k) => p.badges[k]).map((k) => ({ key: k, ...BADGES[k], at: iso(p.badges[k]) })), level, xp: p.xp, next_xp: xpForLevel(level + 1), level_xp: xpForLevel(level),
        stats: { work_ms_today: workMs(id, todayKey), work_ms_week: days.reduce((n, d) => n + workMs(id, d), 0), done_today: today[id] || 0, jobs_total: p.xp, jobs_week: days.reduce((n, d) => n + (S.daily[d]?.[id] || 0), 0), last_finished_at: iso(p.lastDone || now) },
      };
    });
    const count = (f) => [...sessions.values()].filter(f).length;
    const needs = count((s) => s.status === "needs" && s.called), working = count((s) => s.status === "working");
    const wait = S.waits[dayKey(now)] || { n: 0, ms: 0, longest: 0 };
    const week = days.reduce((a, d) => ({ n: a.n + (S.waits[d]?.n || 0), ms: a.ms + (S.waits[d]?.ms || 0) }), { n: 0, ms: 0 });
    const done = Object.values(today).reduce((a, b) => a + b, 0), levels = workers.reduce((n, w) => n + w.level, 0);
    const sign = (label, tooltip, frame = 0) => ({ label: String(label), tooltip, frame });
    return {
      agents_village: true, server_time: iso(now), workers, visitors: count((s) => !s.pet),
      pending: [], reviews: [], events: [], history: S.history.map((h) => ({ ...h })), log: S.log.map((l) => ({ ...l })),
      totals: { needs, working, sessions: sessions.size, done_today: done, tasks: workers.reduce((n, w) => n + w.xp, 0),
        calls_today: wait.n, wait_avg_ms: wait.n ? Math.round(wait.ms / wait.n) : 0, wait_longest_ms: wait.longest,
        work_ms_today: workers.reduce((n, w) => n + w.stats.work_ms_today, 0), work_ms_week: workers.reduce((n, w) => n + w.stats.work_ms_week, 0),
        calls_week: week.n, wait_avg_week_ms: week.n ? Math.round(week.ms / week.n) : 0 },
      daily: { days, series: Object.fromEntries(PET_IDS.map((id) => [id, days.map((d) => S.daily[d]?.[id] || 0)])) },
      signs: {
        library: sign(`LV${levels}`, `Village level ${levels}: all villager levels added up. Finish tasks to grow.`),
        forge: sign(working, `${working} session${working === 1 ? "" : "s"} working right now`, working ? 1 : 0),
        watchtower: sign(`${sessions.size}/8`, `${sessions.size} session${sessions.size === 1 ? "" : "s"} open`),
        board: { title: "DONE", label: String(Math.min(done, 999)) },
        post: { title: "NEEDS", label: String(needs) },
      },
    };
  }
  return { apply, state, save: () => ({ v: 1, seq: S.seq, pets: S.pets, daily: S.daily, waits: S.waits, work: S.work, history: S.history, log: S.log }) };
}
