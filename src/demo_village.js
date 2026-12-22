// Demo: made-up coding sessions driving the real village engine. No server, no internet.

import { PET_IDS, createVillage, lastDays } from "./agent_village.js";

const CAST = [
  { session: "d1", agent: "claude", project: "pixel-shop", acts: ["Read cart.ts", "Edit cart.ts", "Run npm", "Edit prices.ts", "Run npm"], every: 1900, rest: 9 },
  { session: "d2", agent: "claude", project: "weather-api", acts: ["Search code", "Read routes.py", "Edit routes.py", "Run pytest"], every: 2600, rest: 12, asks: "Allow: Run git" },
  { session: "d3", agent: "codex", project: "tiny-game", acts: ["Edit player.lua", "Edit level2.lua", "Run love"], every: 3100, rest: 7 },
  { session: "d4", agent: "opencode", project: "blog", acts: ["Browse web", "Edit post.md"], every: 3400, rest: 16 },
  { session: "d5", agent: "gemini", project: "photo-sorter", acts: ["Read main.rs", "Edit main.rs", "Run cargo", "Edit exif.rs", "Run cargo"], every: 2300, rest: 10, fails: true },
];
const LENGTH = 14, ASK_STEPS = 6;

/** Deterministic: the same start time and clock always give the same village. */
export function createDemo(start) {
  const days = lastDays(start), xp = [46, 9, 74, 31, 118, 14, 5, 22], projects = CAST.map((c) => c.project);
  const pets = {}, daily = {};
  const earned = [["first", "owl"], ["first"], ["first", "marathon", "quick"], ["first", "bird"], ["first", "ten", "hundred", "owl", "marathon"], ["first"], ["first"], ["first", "quick"]];
  PET_IDS.forEach((id, i) => { pets[id] = { xp: xp[i], project: "", usedAt: 0, lastDone: start - 3600e3, badges: Object.fromEntries(earned[i].map((k, n) => [k, start - (n + 1) * 86400e3])) }; });
  [2, 0, 4, 1, 3].forEach((pet, i) => { pets[PET_IDS[pet]].project = projects[i]; });
  days.slice(0, -1).forEach((d, i) => { daily[d] = Object.fromEntries(PET_IDS.map((id, k) => [id, (k * 5 + i * 3 + (k ^ i)) % 7])); });
  daily[days.at(-1)] = Object.fromEntries(PET_IDS.map((id, k) => [id, k % 3]));     // a few done earlier today
  // a few tasks finished earlier by different agents, so the Village Times can tell the team story
  const earlier = [["claude", "pixel-shop", 0], ["codex", "tiny-game", 2], ["claude", "blog", 0], ["gemini", "photo-sorter", 4], ["opencode", "blog", 1], ["claude", "weather-api", 3], ["codex", "tiny-game", 2], ["claude", "pixel-shop", 0]];
  const history = earlier.map(([agent, project, pet], i) => ({ id: `e${i}`, status: "done", claimed_by: PET_IDS[pet], result_by: agent, project, title: project,
    started_at: new Date(start - (i + 1) * 3 * 3600e3 - 1800e3).toISOString(), finished_at: new Date(start - (i + 1) * 3 * 3600e3).toISOString(), review_status: "" }));
  const village = createVillage({ history, pets, daily, waits: { [days.at(-1)]: { n: 6, ms: 6 * 41e3, longest: 95e3 } }, work: Object.fromEntries(days.map((d, i) => [d, Object.fromEntries(PET_IDS.map((id, k) => [id, ((k * 7 + i * 5) % 9) * 9 * 60e3]))])) });
  const cast = CAST.map((c) => ({ ...c, step: 0, next: start }));
  const send = (c, type, at, label) => village.apply({ type, session: c.session, agent: c.agent, project: c.project, label, ts: at }, at);
  for (const c of cast) { send(c, "start", start); }
  cast.forEach((c, i) => { c.step = i * 5; c.next = start + i * 700; if (c.step % (LENGTH + c.rest) < LENGTH) send(c, "prompt", start); });

  function advance(now) {
    if (now - Math.min(...cast.map((c) => c.next)) > 120e3) cast.forEach((c) => { c.next = now; });   // tab slept: do not replay hours
    for (;;) {
      const c = cast.reduce((a, b) => (b.next < a.next ? b : a));
      if (c.next > now) return;
      const cycle = LENGTH + c.rest, k = c.step % cycle, round = Math.floor(c.step / cycle), at = c.next;
      if (k === 0) send(c, "prompt", at);
      else if (k === LENGTH) send(c, c.fails && round % 2 === 0 ? "failed" : "done", at);
      else if (k < LENGTH) {
        if (c.asks && k >= 5 && k < 5 + ASK_STEPS) { if (k === 5) send(c, "needs", at, c.asks); }
        else send(c, "activity", at, c.acts[k % c.acts.length]);
      }
      c.step++;
      c.next += c.every;
    }
  }
  return { state(now) { advance(now); return { ...village.state(now), demo: true }; } };
}
