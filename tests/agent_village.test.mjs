import test from "node:test";
import assert from "node:assert/strict";
import { GONE_MS, PET_IDS, QUIET_MS, cleanEvent, createVillage, lastDays, levelFor, xpForLevel } from "../src/agent_village.js";
import { createDemo } from "../src/demo_village.js";
import { villageTimes } from "../src/newspaper.js";
import { diegeticBuildings } from "../src/diegetic_buildings.js";
import { buildAgentModel } from "../src/pet_popover.js";
import { agentMode } from "../src/web_mode.js";

const T = new Date(2026, 11, 22, 12).getTime(), MIN = 60e3;
const ev = (type, o = {}) => ({ type, session: "s1", project: "shop", agent: "claude", ...o });
const awake = (v, now = T) => v.state(now).workers.filter((w) => w.online);
const play = (v, ...steps) => steps.forEach(([type, at = T, o]) => v.apply(ev(type, { ts: at, ...o }), at));

test("a session wakes one villager, works, asks, finishes and earns a task", () => {
  const v = createVillage();
  assert.equal(awake(v).length, 0);
  play(v, ["start"], ["prompt"], ["activity", T, { label: "Edit cart.ts" }]);
  let [w] = awake(v);
  assert.deepEqual([w.project, w.state, w.bubble, w.claimed_now, w.attention], ["shop", "working", "Edit cart.ts", 1, null]);
  play(v, ["needs", T + 1, { label: "Allow: Run git" }]);
  assert.equal(awake(v, T + 500)[0].attention, null, "approved automatically within a moment: no alarm");
  [w] = awake(v, T + 2000);
  assert.equal(w.attention.text, "Allow: Run git");
  assert.equal(v.state(T + 2000).signs.post.label, "1");
  play(v, ["activity", T + 2002, { label: "Run git" }], ["done", T + 2003]);
  [w] = awake(v, T + 2003);
  assert.deepEqual([w.state, w.attention, w.stats.done_today, w.xp], ["idle", null, 1, 1]);
  assert.equal(v.state(T + 2003).history[0].status, "done");
  assert.equal(v.state(T + 2003).log.filter((l) => l.what === "needs you").length, 1);
});

test("late hooks after the end of a turn do not restart it; the next prompt does", () => {
  const v = createVillage();
  play(v, ["prompt"], ["done", T + 500]);
  assert.equal(v.apply(ev("activity", { ts: T + 100, label: "late" }), T + 600), false);
  assert.equal(awake(v, T + 600)[0].state, "idle");
  play(v, ["prompt", T + 900]);
  assert.equal(awake(v, T + 900)[0].state, "working");
});

test("Esc, silence and closed terminals never count as finished work", () => {
  const v = createVillage();
  play(v, ["prompt"], ["interrupted", T + 1]);
  assert.equal(awake(v, T + 1)[0].xp, 0);
  play(v, ["prompt", T + 2]);
  assert.equal(awake(v, T + 2 + QUIET_MS)[0].state, "idle");
  assert.equal(awake(v, T + 2 + GONE_MS).length, 0);
  assert.equal(v.state(T + 2 + GONE_MS).totals.tasks, 0);
});

test("a question can wait longer than the silence limit", () => {
  const v = createVillage();
  play(v, ["prompt"], ["needs", T + 1]);
  assert.ok(awake(v, T + QUIET_MS * 3)[0].attention);
});

test("a project keeps its villager, also after a restart; levels are kept", () => {
  const v = createVillage();
  play(v, ["prompt", T, { session: "a", project: "one" }], ["prompt", T, { session: "b", project: "two" }], ["done", T + 1, { session: "b", project: "two" }]);
  const pet = awake(v, T + 1).find((w) => w.project === "two").id;
  const again = createVillage(JSON.parse(JSON.stringify(v.save())));
  play(again, ["start", T + 5, { session: "c", project: "two" }]);
  assert.equal(awake(again, T + 5)[0].id, pet);
  assert.equal(awake(again, T + 5)[0].xp, 1);
});

test("more sessions than pets: visitors wait and take the next free villager", () => {
  const v = createVillage();
  for (let i = 0; i < 10; i++) v.apply(ev("start", { session: `s${i}`, project: `p${i}` }), T);
  assert.equal(awake(v).length, 8);
  assert.equal(new Set(awake(v).map((w) => w.id)).size, 8);
  assert.equal(v.state(T).visitors, 2);
  v.apply(ev("end", { session: "s0" }), T + 1);
  assert.equal(v.state(T + 1).visitors, 1);
  assert.equal(awake(v, T + 1).length, 8);
});

test("levels", () => {
  assert.deepEqual([0, 2, 3, 11, 12, 27, 243].map(levelFor), [1, 1, 2, 2, 3, 4, 10]);
  for (let l = 1; l < 30; l++) { assert.equal(levelFor(xpForLevel(l)), l); if (l > 1) assert.equal(levelFor(xpForLevel(l) - 1), l - 1); }
});

test("odd events and damaged save files are harmless", () => {
  for (const bad of [null, 3, {}, { type: "prompt" }, { type: "hack", session: "x" }]) assert.equal(cleanEvent(bad, T), null);
  const e = cleanEvent({ type: "prompt", session: "x", project: "a\n\u0007b".padEnd(500, "z"), ts: 5 }, T);
  assert.ok(e.project.length <= 60 && !/[\u0000-\u001f]/.test(e.project) && e.ts === T);
  for (const junk of ["x", [], { pets: 4, daily: { hack: 1, "2026-12-22": 7 }, history: [null, 1], log: "x", seq: "?" }]) {
    const v = createVillage(junk);
    v.apply(ev("prompt"), T);
    assert.equal(awake(v).length, 1);
  }
});

test("days are calendar days in order", () => {
  const d = lastDays(T);
  assert.equal(d.length, 7);
  assert.equal(d[6], "2026-12-22");
  assert.equal(d[0], "2026-12-16");
});

test("demo: everything the village can show happens within two minutes", () => {
  const d = createDemo(T), seen = new Set();
  for (let s = 0; s <= 120; s++) {
    const x = d.state(T + s * 1000);
    assert.equal(x.totals.sessions, 5);
    for (const w of x.workers.filter((q) => q.online)) seen.add(w.attention ? "needs" : w.state);
    for (const h of x.history) seen.add(h.status);
  }
  for (const k of ["needs", "idle", "working", "done", "failed"]) assert.ok(seen.has(k), k);
});

test("newspaper only prints real numbers", () => {
  const quiet = villageTimes({});
  assert.equal(quiet.total, 0);
  assert.match(quiet.headline, /Quiet/);
  const v = createVillage();
  for (let i = 0; i < 4; i++) play(v, ["prompt", T + i * 10], ["done", T + i * 10 + 5]);
  const t = villageTimes(v.state(T + 100));
  assert.equal(t.total, 4);
  assert.match(t.headline, /worker of the week/);
  assert.equal(t.days.at(-1).count, 4);
  const queue = villageTimes({ daily: { days: ["2026-12-21"], series: { "pet-pip-2": [3], "pet-pip": [2] } } });
  assert.deepEqual([queue.stars[0].name, queue.stars[0].count], ["Pip", 5]);
});

test("the strip understands the agent village", () => {
  const v = createVillage();
  play(v, ["prompt"], ["needs", T + 1, { label: "Allow: Run git" }]);
  const s = v.state(T + 3000), w = s.workers.find((x) => x.online);
  assert.deepEqual(diegeticBuildings(s).map((b) => b.id), ["library", "forge", "watchtower"]);
  const m = buildAgentModel(w, { name: "Mira", nowMs: T + 2 * MIN });
  assert.equal(m.pill.label, "NEEDS YOU");
  assert.equal(buildAgentModel(null, { name: "Mira" }).pill.label, "ASLEEP");
  assert.deepEqual(["?web=1", "?web=1&agents=1", "?demo=1"].map(agentMode), [null, "agents", "demo"]);
  assert.equal(PET_IDS.length, 8);
});

test("answered calls: how long villagers waited for you today, saved, auto-approvals not counted", () => {
  const v = createVillage();
  play(v, ["start"], ["prompt"], ["needs", T, { label: "Allow: Run git" }], ["activity", T + 500]);
  assert.equal(v.state(T + 500).totals.calls_today, 0, "approved automatically");
  play(v, ["needs", T + MIN], ["activity", T + 3 * MIN], ["needs", T + 4 * MIN], ["done", T + 5 * MIN]);
  const t = v.state(T + 5 * MIN).totals;
  assert.deepEqual([t.calls_today, t.wait_avg_ms, t.wait_longest_ms], [2, 1.5 * MIN, 2 * MIN]);
  const again = createVillage(JSON.parse(JSON.stringify(v.save())));
  assert.equal(again.state(T + 6 * MIN).totals.calls_today, 2);
  assert.equal(again.state(T + 86400e3).totals.calls_today, 0, "a new day starts at zero");
  assert.ok(createDemo(T).state(T).totals.calls_today > 0, "the demo shows some");
});

test("working time: counted while working, not while waiting or idle, and in the paper", () => {
  const v = createVillage();
  play(v, ["start"], ["prompt"], ["activity", T + 10 * MIN], ["needs", T + 20 * MIN], ["activity", T + 25 * MIN]);
  assert.equal(v.state(T + 30 * MIN).workers.find((w) => w.online).stats.work_ms_today, 25 * MIN, "20 before the call, 5 after, the wait does not count");
  play(v, ["done", T + 35 * MIN]);
  assert.equal(v.state(T + 90 * MIN).totals.work_ms_today, 30 * MIN, "idle time does not count");
  play(v, ["prompt", T + 100 * MIN], ["activity", T + 101 * MIN]);
  assert.equal(v.state(T + 101 * MIN + QUIET_MS).totals.work_ms_today, 31 * MIN, "a silent session stops counting at its last sign of life");
  const again = createVillage(JSON.parse(JSON.stringify(v.save())));
  assert.equal(again.state(T + 200 * MIN).totals.work_ms_week, 31 * MIN);
  assert.ok(villageTimes(again.state(T + 200 * MIN)).stories.some((st) => st.title === "31 min of work"));
});

test("your turn: a finished session waits for your next message, until you send one", async () => {
  const v = createVillage();
  play(v, ["start"], ["prompt"], ["activity", T + MIN]);
  assert.equal(awake(v, T + MIN)[0].your_turn, null);
  play(v, ["done", T + 2 * MIN]);
  assert.equal(awake(v, T + 3 * MIN)[0].your_turn, new Date(T + 2 * MIN).toISOString());
  play(v, ["prompt", T + 4 * MIN]);
  assert.equal(awake(v, T + 4 * MIN)[0].your_turn, null);
  play(v, ["failed", T + 5 * MIN]);
  assert.equal(awake(v, T + 5 * MIN)[0].your_turn, null, "trouble is not a finished task");
  const { statusLine } = await import("../agents/pet-village-statusline.mjs");
  const st = { workers: [{ name: "Lulu", level: 1, online: true, session: "me", state: "working" }, { name: "Mira", level: 1, online: true, state: "idle", project: "blog", your_turn: "x" }], totals: {} };
  assert.equal(statusLine(st, "me"), "🐾 Lulu Lv 1 · Mira is done in blog");
});

test("badges: earned once each, logged, saved, and shown with how they were earned", () => {
  const v = createVillage(), keys = (now) => awake(v, now)[0].badges.map((b) => b.key);
  play(v, ["start"], ["prompt"], ["done", T + MIN]);
  assert.deepEqual(keys(T + MIN), ["first"]);
  play(v, ["prompt", T + 2 * MIN], ["needs", T + 3 * MIN], ["activity", T + 3 * MIN + 3000]);
  for (let m = 10; m <= 60; m += 10) play(v, ["activity", T + 3 * MIN + m * MIN]);
  play(v, ["done", T + 64 * MIN]);
  assert.deepEqual(keys(T + 64 * MIN), ["first", "quick", "marathon"]);
  for (let i = 0; i < 8; i++) play(v, ["prompt", T + (70 + i) * MIN], ["done", T + (70 + i) * MIN + 1000]);
  assert.deepEqual(keys(T + 80 * MIN), ["first", "quick", "marathon", "ten"], "10 tasks today");
  const night = new Date(2026, 11, 23, 2).getTime();
  play(v, ["prompt", night], ["done", night + MIN]);
  assert.ok(keys(night + MIN).includes("owl"));
  assert.equal(v.state(night + MIN).log.filter((l) => l.what === "earned the First steps badge").length, 1, "only once");
  const again = createVillage(JSON.parse(JSON.stringify(v.save())));
  again.apply(ev("start", { ts: night + 2 * MIN }), night + 2 * MIN);
  assert.equal(awake(again, night + 2 * MIN)[0].badges.find((b) => b.key === "owl").how, "finished a task between midnight and 5 am");
});

test("the paper congratulates badges earned this week", () => {
  const story = villageTimes(createDemo(T).state(T)).stories.find((s) => /new badge/.test(s.title));
  assert.ok(story, "the demo villagers earned some this week");
  assert.match(story.text, /^Well done, \w+ \(/);
});

test("a finished villager says Your turn for a while", () => {
  const v = createVillage();
  play(v, ["start"], ["prompt"], ["done", T + MIN]);
  assert.equal(awake(v, T + 2 * MIN)[0].bubble, "Your turn");
  assert.equal(awake(v, T + 17 * MIN)[0].bubble, "", "quiet after 15 minutes");
  assert.ok(awake(v, T + 17 * MIN)[0].your_turn, "the card still says it");
});

test("adopt: a project keeps the villager you chose, an open session moves over, unknown villagers are refused", () => {
  const v = createVillage();
  play(v, ["start"], ["prompt"]);
  const before = awake(v)[0].id;
  const want = PET_IDS.find((id) => id !== before);
  const name = v.state(T).workers.find((w) => w.id === want).name;
  assert.equal(v.apply({ type: "adopt", session: "cli", project: "shop", label: name.toLowerCase() }, T + 1), true);
  const [w] = awake(v, T + 1);
  assert.deepEqual([w.id, w.project, w.state], [want, "shop", "working"], "the working session moved to the chosen villager");
  assert.equal(v.state(T + 1).history[0].claimed_by, want);
  play(v, ["end", T + 2], ["start", T + 3, { session: "s2" }]);
  assert.equal(awake(v, T + 3)[0].id, want, "a new session of the project gets the same villager");
  assert.equal(v.apply({ type: "adopt", session: "cli", project: "shop", label: "rex" }, T + 4), false);
  assert.equal(v.state(T + 4).log[0].what, "came to work");
});

test("share card: the week in a few lines, with the worker of the week", async () => {
  const { weekCard } = await import("../src/newspaper.js");
  const card = weekCard(createDemo(T).state(T));
  assert.equal(card.title, "My week in Agents Village");
  assert.match(card.lines.join("\n"), /of work by my coding agents[\s\S]*tasks finished[\s\S]*badges earned/);
  assert.ok(card.star?.name);
});

test("review fixes: adopting a working session keeps the time already worked with the old villager", async () => {
  const { createVillage } = await import("../src/agent_village.js");
  const v = createVillage(), t0 = new Date(2026, 11, 22, 9).getTime();
  v.apply({ type: "prompt", session: "s1", agent: "claude", project: "shop" }, t0);
  const w0 = v.state(t0).workers.find((w) => w.project === "shop"), first = w0.id;
  const otherName = w0.name === "Mira" ? "Bram" : "Mira", other = v.state(t0).workers.find((w) => w.name === otherName).id;
  for (let m = 10; m <= 120; m += 10) v.apply({ type: "activity", session: "s1", agent: "claude", project: "shop", label: "Edit a.js" }, t0 + m * 60e3);
  v.apply({ type: "adopt", session: "cli", agent: "you", project: "shop", label: otherName }, t0 + 2 * 3600e3);
  const st = v.state(t0 + 2 * 3600e3 + 60e3), by = Object.fromEntries(st.workers.map((w) => [w.id, w.stats.work_ms_today]));
  assert.ok(by[first] >= 2 * 3600e3 - 1000, "old villager keeps its two hours");
  assert.ok(by[other] <= 61e3, "new villager starts from the adoption");
});

test("share card adds the week's tokens when usage is known", async () => {
  const { weekCard } = await import("../src/newspaper.js");
  const { createDemo } = await import("../src/demo_village.js");
  const T = new Date(2026, 11, 22, 15).getTime(), st = createDemo(T).state(T);
  const plain = weekCard(st);
  const withUse = weekCard(st, { providers: [{ name: "Claude Code", week: { tokens: 678.5e6 } }, { name: "Codex", week: { tokens: 12.8e6 } }] });
  assert.equal(withUse.lines[1], "691M tokens with Claude Code and Codex");
  assert.ok(withUse.lines.length <= 5 && withUse.lines.length >= plain.lines.length);
  assert.deepEqual(weekCard(st, { providers: [] }).lines, plain.lines);
});

test("Gemini: a failed model call (no end-of-turn event) frees the villager after 5 quiet minutes, a running tool keeps the 12", async () => {
  const { fromGeminiHook, GEMINI_QUIET } = await import("../agents/claude_hooks.mjs");
  const g = (name, o = {}) => fromGeminiHook({ session_id: "g1", cwd: "/w/shop", hook_event_name: name, ...o });
  const v = createVillage(), at = (e, t) => v.apply({ ...e, ts: t }, t);
  at(g("SessionStart"), T); at(g("BeforeAgent"), T + 1);
  assert.equal(awake(v, T + GEMINI_QUIET - 1000)[0].state, "working");
  assert.equal(awake(v, T + GEMINI_QUIET + 10)[0].state, "idle", "the model call failed: nothing came back");
  at(g("BeforeAgent"), T + 400e3); at(g("BeforeTool", { tool_name: "run_shell_command", tool_input: { command: "npm run build" } }), T + 401e3);
  assert.equal(awake(v, T + 401e3 + 10 * 60e3)[0].state, "working", "a long build is still a build");
  assert.equal(awake(v, T + 401e3 + QUIET_MS + 10)[0].state, "idle");
  assert.equal(cleanEvent({ type: "prompt", session: "x", quiet: 5 }, T).quiet, 0, "nonsense quiet values are ignored");
  assert.equal(cleanEvent({ type: "prompt", session: "x", quiet: 1e9 }, T).quiet, QUIET_MS);
});

test("an agent that never says goodbye frees its villager after the idle time it asked for", () => {
  const v = createVillage(), e = (type, t) => v.apply({ type, session: "a1", project: "shop", agent: "antigravity", gone: 30 * 60e3, ts: t }, t);
  e("prompt", T); e("done", T + 1000);
  assert.equal(awake(v, T + 29 * 60e3).length, 1);
  assert.equal(awake(v, T + 31 * 60e3).length, 0, "closed after 30 idle minutes, not 2 hours");
  e("prompt", T + 40 * 60e3); v.apply({ type: "needs", session: "a1", project: "shop", agent: "antigravity", gone: 30 * 60e3, label: "Question for you", ts: T + 40 * 60e3 + 1 }, T + 40 * 60e3 + 1);
  assert.equal(awake(v, T + 80 * 60e3)[0]?.attention?.text, "Question for you", "a question waits for you over lunch");
  assert.equal(cleanEvent({ type: "prompt", session: "x", gone: 1000 }, T).gone, 0);
  assert.equal(cleanEvent({ type: "prompt", session: "x", gone: 1e12 }, T).gone, GONE_MS);
});

test("Village Times: a 'Team effort' story when more than one agent finished tasks, never for queue workers", () => {
  const v = createVillage(), run = (session, agent, t) => { v.apply({ type: "prompt", session, project: session, agent, ts: t }, t); v.apply({ type: "done", session, project: session, agent, ts: t + 10 }, t + 10); };
  run("a", "claude", T); run("a", "claude", T + 100); run("b", "gemini", T + 200); run("c", "codex", T + 300); run("a", "claude", T + 400);
  const story = villageTimes(v.state(T + 1000)).stories.find((s) => s.title === "Team effort");
  assert.equal(story?.text, "Of the last 5 finished tasks: Claude Code 3, Codex 1 and Gemini CLI 1.");
  const solo = createVillage(); [0, 100].forEach((d) => { solo.apply({ type: "prompt", session: "a", project: "a", agent: "claude", ts: T + d }, T + d); solo.apply({ type: "done", session: "a", project: "a", agent: "claude", ts: T + d + 10 }, T + d + 10); });
  assert.ok(!villageTimes(solo.state(T + 1000)).stories.some((s) => s.title === "Team effort"));
  const queue = { server_time: new Date(T).toISOString(), daily: { days: ["2026-12-22"], series: { "desk-worker": [3] } }, history: [{ status: "done", result_by: "desk-worker", finished_at: new Date(T).toISOString() }, { status: "done", result_by: "vm-worker", finished_at: new Date(T).toISOString() }] };
  assert.ok(!villageTimes(queue).stories.some((s) => s.title === "Team effort"));
});
