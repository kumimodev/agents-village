// The Village Times: a small weekly paper written from the numbers. Works for the queue dashboard and the agent village.
// Only counts that are really in the state are printed.

import { WORKERS } from "./pet_sprites.js";
import { isPetsWorker } from "./pet_moods.js";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dayName = (key) => { const [y, m, d] = String(key).split("-").map(Number); return DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] || key; };
const AGENT_NAMES = { claude: "Claude Code", codex: "Codex", gemini: "Gemini CLI", antigravity: "Antigravity", qwen: "Qwen Code", droid: "Droid", copilot: "Copilot CLI", opencode: "OpenCode" };
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** { headline, lead, stories: [{ title, text }], total, stars: [{ id, name, count }], days: [{ day, count }] } */
export function villageTimes(state) {
  const days = Array.isArray(state?.daily?.days) ? state.daily.days : [], series = state?.daily?.series || {};
  const at = (row, i) => Math.max(0, Number(Array.isArray(row) ? row[i] : 0) || 0);
  const perDay = days.map((day, i) => ({ day: dayName(day), count: Object.values(series).reduce((n, r) => n + at(r, i), 0) }));
  const total = perDay.reduce((n, d) => n + d.count, 0);
  const stars = WORKERS.map((w) => ({
    id: w.id, name: w.name, sprite: w.sprite,
    count: Object.entries(series).filter(([id]) => isPetsWorker(w.id, id)).reduce((n, [, r]) => n + days.reduce((k, _, i) => k + at(r, i), 0), 0),
  })).filter((s) => s.count > 0).sort((a, b) => b.count - a.count);
  if (!total) return { headline: "Quiet week in the village", lead: "The campfire was warm and nobody was in a hurry.", stories: [], total: 0, stars, days: perDay };

  const best = stars[0], busiest = perDay.reduce((a, b) => (b.count > a.count ? b : a)), today = perDay.at(-1);
  const stories = [{ title: `${busiest.day} was the busiest day`, text: `${plural(busiest.count, "task")} done, out of ${total} this week.` }];
  if (stars.length > 1) {
    const [a, b] = stars, gap = a.count - b.count;
    stories.push(gap === 0 ? { title: "A tie at the top", text: `${a.name} and ${b.name} both finished ${a.count}.` }
      : { title: gap <= Math.max(2, a.count * 0.1) ? "A close race" : `${b.name} takes second place`, text: `${b.name} finished ${b.count}, ${gap} behind ${a.name}.` });
  }
  const since = Date.parse(state?.server_time || "") - 7 * 86400e3, team = {};      // agent village: which agents did the work
  for (const h of Array.isArray(state?.history) ? state.history : []) if (h?.status === "done" && AGENT_NAMES[h.result_by] && !(Date.parse(h.finished_at) < since)) team[h.result_by] = (team[h.result_by] || 0) + 1;
  const crew = Object.entries(team).sort((x, y) => y[1] - x[1]).map(([id, n]) => `${AGENT_NAMES[id]} ${n}`);
  const recent = Object.values(team).reduce((a, b) => a + b, 0);
  if (crew.length > 1) stories.push({ title: "Team effort", text: `Of the last ${plural(recent, "finished task")}: ${crew.slice(0, -1).join(", ")} and ${crew.at(-1)}.` });
  const failed = (Array.isArray(state?.history) ? state.history : []).filter((h) => h?.status === "failed").length;
  if (failed) stories.push({ title: "Bumps on the road", text: `${plural(failed, "recent task")} did not work out. Pats are welcome.` });
  const top = (state?.workers || []).filter((w) => w?.level > 1).sort((x, y) => y.level - x.level)[0];
  if (top) stories.push({ title: `Level ${top.level} and counting`, text: `${top.name} has finished ${plural(top.xp, "task")} in total, the most experienced villager in the village.` });
  const t = state?.totals || {}, hours = (ms) => (ms >= 3600e3 ? `${Math.floor(ms / 3600e3)}h ${Math.round((ms % 3600e3) / 60e3)}m` : `${Math.max(1, Math.round(ms / 60e3))} min`);
  if (t.work_ms_week >= 60e3) stories.push({ title: `${hours(t.work_ms_week)} of work`, text: `That is how long the villagers worked for you this week${t.calls_week ? `. You answered ${plural(t.calls_week, "call")} for help, usually within ${Math.max(1, Math.round(t.wait_avg_week_ms / 1000))} seconds` : ""}.` });
  const weekAgo = Date.parse(state?.server_time || "") - 7 * 86400e3;
  const fresh = (state?.workers || []).flatMap((w) => (w.badges || []).filter((b) => Date.parse(b.at) >= weekAgo).map((b) => `${w.name} (${b.name})`));
  if (fresh.length) stories.push({ title: fresh.length === 1 ? "A new badge" : `${fresh.length} new badges`, text: `Well done, ${fresh.slice(0, 4).join(", ")}${fresh.length > 4 ? " and more" : ""}.` });
  if (today.count === 0) stories.push({ title: "Today", text: "Nothing finished yet. The day is young." });
  const tied = best && stars[1]?.count === best.count;
  return { headline: tied ? `${best.name} and ${stars[1].name} share first place` : best ? `${best.name} is worker of the week` : `${plural(total, "task")} done this week`, lead: `${plural(total, "task")} finished in the village in 7 days${best && !tied ? `, ${best.count} of them by ${best.name}` : ""}.`, stories, total, stars, days: perDay };
}

/** The "Share my week" picture in a few lines (agent village). */
/** usage: the /api/usage answer, optional. Adds the week's tokens when there are any. */
export function weekCard(state, usage = null) {
  const t = villageTimes(state), hours = (ms) => (ms >= 3600e3 ? `${Math.floor(ms / 3600e3)}h ${Math.round((ms % 3600e3) / 60e3)}m` : `${Math.max(1, Math.round(ms / 60e3))} min`), tot = state.totals || {}, lines = [];
  if (tot.work_ms_week >= 60e3) lines.push(`${hours(tot.work_ms_week)} of work by my coding agents`);
  lines.push(`${plural(t.total, "task")} finished`);
  if (tot.calls_week) lines.push(`${plural(tot.calls_week, "call")} answered in ${Math.max(1, Math.round(tot.wait_avg_week_ms / 1000))}s on average`);
  const badges = (state.workers || []).reduce((n, w) => n + (w.badges?.length || 0), 0);
  if (badges) lines.push(`${plural(badges, "badge")} earned so far`);
  const used = (usage?.providers || []).filter((p) => p.week?.tokens > 0), tokens = used.reduce((n, p) => n + p.week.tokens, 0);
  if (tokens) {
    const big = tokens >= 1e9 ? `${(tokens / 1e9).toFixed(1)}B` : tokens >= 1e6 ? `${Math.round(tokens / 1e6)}M` : `${Math.max(1, Math.round(tokens / 1e3))}k`;
    const names = used.map((p) => p.name), who = names.length <= 2 ? names.join(" and ") : `${names.length} agents`;
    lines.splice(1, 0, `${big} tokens with ${who}`);
  }
  return { title: "My week in Agents Village", lines: lines.slice(0, 5), star: t.stars[0] || null };
}
