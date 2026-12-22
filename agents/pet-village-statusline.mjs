#!/usr/bin/env node
// Claude Code status line: this session's pet, and any other session that is waiting for you.
// Claude Code runs it often, so it is quick (half a second at most) and prints one short line or nothing.

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** state = the village's /api/state (or null when it is closed), session = this Claude Code session's id. */
/** Claude Code's own numbers -> a short warning when a plan limit is nearly used up. */
/** "plan 5h 46% · wk 71%", always when Claude Code knows it; "⚠" in front once a window passes 80%.
    PET_VILLAGE_PLAN=off hides it, PET_VILLAGE_PLAN=warn shows it only past 80%. */
export function planWarning(rl, mode = process.env.PET_VILLAGE_PLAN || "on") {
  if (mode === "off") return "";
  const all = [["5h", rl?.five_hour], ["wk", rl?.seven_day]].filter(([, w]) => w && w.used_percentage != null && Number.isFinite(Number(w.used_percentage)));
  const hot = all.some(([, w]) => Number(w.used_percentage) >= 80);
  if (!all.length || (mode === "warn" && !hot)) return "";
  return `${hot ? "⚠ " : ""}plan ${all.map(([n, w]) => `${n} ${Math.round(w.used_percentage)}%`).join(" · ")}`;
}

export function statusLine(state, session, warn = "") {
  if (!state?.workers) return "";
  const here = state.workers.filter((w) => w.online), me = here.find((w) => w.session && w.session === session);
  const others = here.filter((w) => w !== me), calls = others.filter((w) => w.attention);
  const parts = [me ? `🐾 ${me.name} Lv ${me.level}` : "🐾 Agents Village"];
  if (calls.length === 1) parts.push(`${calls[0].name} needs you in ${calls[0].project}`);
  else if (calls.length) parts.push(`${calls.length} villagers need you: ${calls.map((w) => w.project).join(", ")}`);
  const turns = others.filter((w) => w.your_turn);
  if (turns.length === 1) parts.push(`${turns[0].name} is done in ${turns[0].project}`);
  else if (turns.length) parts.push(`${turns.length} sessions done: ${turns.map((w) => w.project).join(", ")}`);
  const busy = others.filter((w) => !w.attention && w.state !== "idle").length;
  if (busy) parts.push(`${plural(busy, "other session")} working`);
  if (state.totals?.done_today) parts.push(`${plural(state.totals.done_today, "task")} done today`);
  if (warn) parts.push(warn);
  return parts.join(" · ");
}

function main() {
  const home = process.env.PET_VILLAGE_HOME || path.join(os.homedir(), ".pet-village");
  let port = Number(process.env.PET_VILLAGE_PORT) || 0;
  if (!port) try { port = Number(fs.readFileSync(path.join(home, "port"), "utf8")) || 0; } catch { /* default below */ }
  let input = "";
  // Exit once the line is printed and the limits are delivered; never later than half a second.
  let printed = false, sent = true;
  const bye = () => process.exit(0);
  const done = (line) => { if (printed) return; printed = true; if (line) process.stdout.write(`${line}\n`); if (sent) bye(); };
  setTimeout(bye, 500).unref();
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (d) => { input += d; });
  process.stdin.on("end", () => {
    let session = "", info = {};
    try { info = JSON.parse(input); session = String(info.session_id || ""); } catch { /* run by hand */ }
    // Plan limits and how full the context is: numbers only, to the village on this computer.
    const limits = JSON.stringify({ session, rate_limits: info.rate_limits || null, context_pct: info.context_window?.used_percentage ?? null });
    const post = http.request({ host: "127.0.0.1", port: port || 4747, path: "/api/limits", method: "POST", timeout: 300, headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(limits) } });
    sent = false;
    const over = () => { sent = true; if (printed) bye(); };
    post.on("response", (r) => { r.resume(); r.on("end", over); });
    post.on("error", over);
    post.on("close", over);
    post.on("timeout", () => post.destroy());
    post.end(limits);
    const req = http.get({ host: "127.0.0.1", port: port || 4747, path: "/api/state", timeout: 400 }, (r) => {
      let body = "";
      r.setEncoding("utf8");
      r.on("data", (d) => { body += d; });
      r.on("end", () => { try { done(statusLine(JSON.parse(body), session, planWarning(info.rate_limits))); } catch { done(""); } });
    });
    req.on("error", () => done(""));
    req.on("timeout", () => { req.destroy(); done(""); });
  });
}

const isMain = () => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url)); } catch { return false; } };
if (isMain()) main();
