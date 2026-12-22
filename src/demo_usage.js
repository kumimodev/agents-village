// Made-up usage for the demo and the screenshots, same shape as agents/usage.mjs scan(). No files, no internet.

import { lastDays } from "./agent_village.js";

export function demoUsage(now) {
  const days = lastDays(now), at = new Date(now - 4 * 60e3).toISOString(), hour = 3600e3;
  const week = (n) => days.map((_, i) => Math.round(n * (0.55 + ((i * 37) % 10) / 12)));
  const claudeDays = week(9.5e6), codexDays = week(2.1e6), geminiDays = week(1.4e6).map((v, i) => (i < 2 ? 0 : v)), clineDays = week(6e5), gooseDays = week(8e5).map((v, i) => (i % 3 === 1 ? 0 : v)), ampDays = week(1.1e6), sum = (a) => a.reduce((x, y) => x + y, 0);
  return {
    days, scanned_at: new Date(now).toISOString(), demo: true,
    providers: [
      { id: "claude", name: "Claude Code", limits: [{ label: "5-hour", used: 46, resets_at: now + 2.3 * hour }, { label: "Week", used: 71, resets_at: now + 52 * hour }], limits_at: at,
        today: { tokens: claudeDays.at(-1), output: Math.round(claudeDays.at(-1) * 0.02), models: { "claude-opus-5-5": { tokens: Math.round(claudeDays.at(-1) * 0.7), output: 0 }, "claude-sonnet-5-5": { tokens: Math.round(claudeDays.at(-1) * 0.3), output: 0 } } },
        week: { tokens: sum(claudeDays), output: Math.round(sum(claudeDays) * 0.02), models: {} }, days: claudeDays },
      { id: "codex", name: "Codex", limits: [{ label: "5-hour", used: 12, resets_at: now + 4.1 * hour }, { label: "Week", used: 33, resets_at: now + 101 * hour }], limits_at: at,
        today: { tokens: codexDays.at(-1), output: Math.round(codexDays.at(-1) * 0.04), models: { "gpt-5.5-codex": { tokens: codexDays.at(-1), output: 0 } } },
        week: { tokens: sum(codexDays), output: Math.round(sum(codexDays) * 0.04), models: {} }, days: codexDays },
      { id: "gemini", name: "Gemini CLI", limits: [], limits_at: null, limits_hint: "",
        today: { tokens: geminiDays.at(-1), output: Math.round(geminiDays.at(-1) * 0.03), models: { "gemini-3-pro": { tokens: geminiDays.at(-1), output: 0 } } },
        week: { tokens: sum(geminiDays), output: Math.round(sum(geminiDays) * 0.03), models: {} }, days: geminiDays },
      { id: "amp", name: "Amp", limits: [], limits_at: null, limits_hint: "",
        today: { tokens: ampDays.at(-1), output: Math.round(ampDays.at(-1) * 0.02), models: { "claude-sonnet-5-5": { tokens: ampDays.at(-1), output: 0 } } },
        week: { tokens: sum(ampDays), output: Math.round(sum(ampDays) * 0.02), models: {} }, days: ampDays },
      { id: "goose", name: "Goose", limits: [], limits_at: null, limits_hint: "",
        today: { tokens: gooseDays.at(-1), output: Math.round(gooseDays.at(-1) * 0.03), models: { "gpt-5.5": { tokens: gooseDays.at(-1), output: 0 } } },
        week: { tokens: sum(gooseDays), output: Math.round(sum(gooseDays) * 0.03), models: {} }, days: gooseDays },
      { id: "cline", name: "Cline", limits: [], limits_at: null, limits_hint: "",
        today: { tokens: clineDays.at(-1), output: Math.round(clineDays.at(-1) * 0.03), models: { cline: { tokens: clineDays.at(-1), output: 0 } } },
        week: { tokens: sum(clineDays), output: Math.round(sum(clineDays) * 0.03), models: {} }, days: clineDays },
    ],
  };
}
