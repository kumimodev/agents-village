#!/usr/bin/env node
// Runs on every Claude Code hook: tells the village what happened, then gets out of the way.
// Prints nothing (hook output could end up in Claude's context; Gemini CLI gets an empty {}) and never fails: no village running = no problem.

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fromAntigravityHook, fromClaudeHook, fromCopilotHook, fromGeminiHook } from "./claude_hooks.mjs";

const agent = process.argv[2] || "claude";
// Gemini CLI and Antigravity read a hook's output as JSON (Gemini shows anything else to you): {} means "carry on".
const json = ["gemini", "antigravity", "qwen", "droid"].includes(agent);
if (json) process.stdout.write("{}\n");
const bye = () => (json ? process.stdout.write("", () => process.exit(0)) : process.exit(0));   // let the {} reach Gemini first
// These agents wait for their hooks (no "async" option), so a stuck village may cost them at most 0.6 s per event.
setTimeout(bye, ["gemini", "antigravity", "droid", "copilot"].includes(agent) ? 600 : 1200).unref();
process.on("uncaughtException", bye);

const home = process.env.PET_VILLAGE_HOME || path.join(os.homedir(), ".pet-village");
let port = Number(process.env.PET_VILLAGE_PORT) || 0;
if (!port) try { port = Number(fs.readFileSync(path.join(home, "port"), "utf8")) || 0; } catch { /* default below */ }

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => { input += d; });
process.stdin.on("end", () => {
  const event = agent === "copilot" ? fromCopilotHook(JSON.parse(input), process.argv[3]) : agent === "gemini" ? fromGeminiHook(JSON.parse(input)) : agent === "antigravity" ? fromAntigravityHook(JSON.parse(input)) : fromClaudeHook(JSON.parse(input), ["codex", "qwen", "droid"].includes(agent) ? agent : "claude");
  if (!event) return bye();
  const body = JSON.stringify({ ...event, ts: Math.round(performance.timeOrigin) });
  const req = http.request({ host: "127.0.0.1", port: port || 4747, path: "/api/event", method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } }, (r) => { r.resume(); r.on("end", bye); });
  req.on("error", bye);
  req.end(body);
});
