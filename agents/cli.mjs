#!/usr/bin/env node
// pet-village: your coding agents as pets in a pixel village.

import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DROID_EVENTS, openCodePlugin, copilotHooks, removeCopilotHooks, addAntigravityHooks, addHooks, addStatusLine, hasOurLine, removeAntigravityHooks, removeHooks, removeStatusLine } from "./claude_hooks.mjs";
import { commandName, DEFAULT_PORT, startServer, villageHome } from "./server.mjs";

const HELP = `
Agents Village: your coding agents as pets in a pixel village.

  pet-village                 open the village
  pet-village demo            look around with made-up sessions
  pet-village install         connect Claude Code (adds hooks to its settings, with a backup)
                              add --statusline to also show the village under every prompt
                              add --codex to connect Codex CLI instead (~/.codex/hooks.json)
                              add --gemini to connect Gemini CLI instead (~/.gemini/settings.json)
                              add --antigravity to connect Antigravity instead (~/.gemini/config/hooks.json)
                              add --qwen to connect Qwen Code instead (~/.qwen/settings.json)
                              add --droid to connect Factory Droid instead (~/.factory/settings.json)
                              add --copilot to connect GitHub Copilot CLI instead (~/.copilot/hooks/pet-village.json)
                              add --opencode to connect OpenCode instead (a plugin in ~/.config/opencode/plugins)
                              add --all to connect every one of these that is on this computer
  pet-village uninstall       remove those hooks again
  pet-village run -- <cmd>    a pet works while any command runs, e.g. run -- npm test
  pet-village send <type>     report from your own tool: start, prompt, activity, needs, done, failed, end
  pet-village status          who is working and who needs you
  pet-village adopt <pet>     this project always gets that pet, e.g. adopt mira
  pet-village today           your day in a few lines
  pet-village usage [--json]  plan limits and tokens for your coding agents
  pet-village doctor          check that everything is connected

Options
  --port <n>       port for the village (default ${DEFAULT_PORT})
  --no-open        do not open the browser
  --project <name> --agent <name> --session <id> --label <text>    for run and send

Everything stays on this computer.
`;

// The command people typed, so every hint works for the README's npx way too (npm exec sets npm_command)
const ME = commandName();

const FLAGS = new Set(["no-open", "help", "statusline", "codex", "gemini", "antigravity", "qwen", "droid", "copilot", "opencode", "all", "json"]);
export function parseArgs(argv) {
  const o = { _: [], rest: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") { o.rest = argv.slice(i + 1); break; }
    if (a === "-h") o.help = true;
    else if (a.startsWith("--")) {
      const k = a.slice(2);
      if (FLAGS.has(k)) o[k] = true;
      else if (["port", "project", "agent", "session", "label"].includes(k) && argv[i + 1] !== undefined) o[k] = argv[++i];
      else throw new Error(`I don't know the option ${a}`);
    } else o._.push(a);
  }
  return o;
}

const portOf = (o) => {
  const saved = () => { try { return fs.readFileSync(path.join(villageHome(), "port"), "utf8"); } catch { return ""; } };
  return Number(o.port) || Number(process.env.PET_VILLAGE_PORT) || Number(saved()) || DEFAULT_PORT;
};
/** The project name sessions use for this folder: the nearest parent folder a session already reports,
    else the git repository's folder, else this folder. Lets `adopt` work from a subfolder. */
async function projectHere(o) {
  const known = new Set();
  try {
    const st = await fetch(`http://127.0.0.1:${portOf(o)}/api/state`, { signal: AbortSignal.timeout(1000) }).then((r) => r.json());
    for (const w of st?.workers || []) if (w.project) known.add(w.project);
  } catch { /* village closed */ }
  for (let d = process.cwd(); ; d = path.dirname(d)) {
    if (known.has(path.basename(d))) return path.basename(d);
    if (path.dirname(d) === d) break;
  }
  try { return path.basename(execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()); } catch { /* not a repository */ }
  return path.basename(process.cwd());
}

async function send(o, event) {
  try {
    const r = await fetch(`http://127.0.0.1:${portOf(o)}/api/event`, { method: "POST", body: JSON.stringify(event), signal: AbortSignal.timeout(1000) });
    return r.ok;
  } catch { return false; }
}

function openBrowser(url) {
  const [cmd, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}

async function start(o, demo) {
  // PET_VILLAGE_PORT moves the village too, not only the hooks and commands that read it (they used to disagree)
  const port = o.port !== undefined ? Number(o.port) : (!demo && Number(process.env.PET_VILLAGE_PORT)) || DEFAULT_PORT + (demo ? 1 : 0);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("--port needs a number");
  let v;
  try { v = await startServer({ port, demo }); } catch (e) {
    if (e.code !== "EADDRINUSE") throw e;
    const mine = await fetch(`http://127.0.0.1:${port}/api/state`, { signal: AbortSignal.timeout(1000) }).then((r) => r.json()).catch(() => null);
    if (!mine?.agents_village) throw new Error(`Port ${port} is used by another program. Try: ${ME} --port ${port + 10}`);
    console.log(`The village is already open: http://localhost:${port}`);
    if (!o["no-open"]) openBrowser(`http://localhost:${port}`);
    return;
  }
  console.log(`\n  Agents Village${demo ? " (demo)" : ""} is open: ${v.url}\n`);
  if (!demo && !connected()) console.log(`  Claude Code is not connected yet. In another terminal: ${ME} install\n`);
  console.log("  Press Ctrl+C to close it.");
  if (!o["no-open"]) openBrowser(v.url);
  for (const s of ["SIGINT", "SIGTERM"]) process.once(s, async () => { await v.close(); process.exit(0); });
}

// ---- Claude Code ----
let codex = false, gemini = false, ag = false, qwen = false, droid = false, copilot = false, opencode = false;
const openCodeHome = (home = os.homedir(), env = process.env) => path.join(env.XDG_CONFIG_HOME || path.join(home, ".config"), "opencode");
const openCodeFile = () => path.join(openCodeHome(), "plugins", "pet-village.js");
const openCodeOn = () => { try { return fs.readFileSync(openCodeFile(), "utf8").includes("pet-village-hook"); } catch { return false; } };   // --codex: Codex CLI's hooks.json; --gemini: Gemini CLI's settings.json; --antigravity
const factoryHome = (home = os.homedir(), env = process.env) => env.FACTORY_DIR || path.join(home, ".factory");
const copilotHome = (home = os.homedir(), env = process.env) => env.COPILOT_HOME || path.join(home, ".copilot");
const settingsFile = () => (copilot ? path.join(copilotHome(), "hooks", "pet-village.json") : droid ? path.join(factoryHome(), "settings.json") : qwen ? path.join(os.homedir(), ".qwen", "settings.json") : ag ? path.join(os.homedir(), ".gemini", "config", "hooks.json") : codex ? path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "hooks.json")
  : gemini ? path.join(process.env.GEMINI_CLI_HOME || os.homedir(), ".gemini", "settings.json")
  : path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "settings.json"));
const agentName = () => (copilot ? "Copilot CLI" : droid ? "Droid" : qwen ? "Qwen Code" : ag ? "Antigravity" : codex ? "Codex" : gemini ? "Gemini CLI" : "Claude Code");
function readSettings() {
  let raw;
  try { raw = fs.readFileSync(settingsFile(), "utf8"); } catch (e) { if (e.code === "ENOENT") return { raw: null, json: {} }; throw e; }
  let json;
  try { json = JSON.parse(raw.replace(/^\uFEFF/, "") || "{}"); } catch { throw new Error(`${settingsFile()} is not valid JSON, so I left it alone. Fix it first, then try again.`); }
  if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error(`${settingsFile()} does not look like ${agentName()} settings, so I left it alone.`);
  return { raw, json };
}
const connected = () => { try { return JSON.stringify(readSettings().json).includes("pet-village-hook"); } catch { return false; } };
function writeSettings(raw, json) {
  const file = fs.existsSync(settingsFile()) ? fs.realpathSync(settingsFile()) : settingsFile();   // keep symlinked dotfiles
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let backup = null;
  if (raw !== null) {
    backup = `${file}.before-pet-village-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    fs.writeFileSync(backup, raw, { mode: 0o600 });
  }
  const mode = raw === null ? 0o600 : fs.statSync(file).mode;
  fs.writeFileSync(`${file}.pet-village-tmp`, `${JSON.stringify(json, null, 2)}\n`, { mode });
  fs.renameSync(`${file}.pet-village-tmp`, file);
  return backup;
}
function install(o = {}) {
  if (opencode) return installOpenCode();
  const { raw, json } = readSettings();
  let version = "";
  if (!codex && !gemini && !ag && !qwen && !droid && !copilot) try { version = execFileSync("claude", ["--version"], { encoding: "utf8", timeout: 8000, stdio: ["ignore", "pipe", "ignore"], shell: process.platform === "win32" }); } catch { /* not on PATH: only the classic events */ }
  // Copied to a fixed place, so it keeps working when npx cleans its cache.
  const dir = path.join(villageHome(), "hook"), here = path.dirname(fileURLToPath(import.meta.url));
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ["pet-village-hook.mjs", "claude_hooks.mjs", "pet-village-statusline.mjs"]) fs.copyFileSync(path.join(here, f), path.join(dir, f));
  if (codex) {
    const backup = writeSettings(raw, addHooks(json, path.join(dir, "pet-village-hook.mjs"), "", "codex"));
    return console.log(`Connected to Codex. One more step: start codex, type /hooks and trust the Agents Village hooks.\n  Hooks:  ${settingsFile()}${backup ? `\n  Backup: ${backup}` : ""}\n  Undo:   ${ME} uninstall --codex`);
  }
  if (qwen) {
    const backup = writeSettings(raw, addHooks(json, path.join(dir, "pet-village-hook.mjs"), "", "qwen"));
    return console.log(`Connected to Qwen Code. Sessions you start from now on show up in the village (type /hooks in qwen to see them).\n  Settings: ${settingsFile()}${backup ? `\n  Backup:   ${backup}` : ""}\n  Undo:     ${ME} uninstall --qwen`);
  }
  if (copilot) {
    const rest = removeCopilotHooks(json) || {}, ours = copilotHooks(path.join(dir, "pet-village-hook.mjs")), hooks = { ...(rest.hooks || {}) };
    for (const [e, list] of Object.entries(ours.hooks)) hooks[e] = [...(Array.isArray(hooks[e]) ? hooks[e] : []), ...list];
    const backup = writeSettings(raw, { ...rest, version: 1, hooks });
    return console.log(`Connected to Copilot CLI. Sessions you start from now on show up in the village.\n  Hooks:  ${settingsFile()} (a file of its own)${backup ? `\n  Backup: ${backup}` : ""}\n  Undo:   ${ME} uninstall --copilot`);
  }
  if (droid) {
    const backup = writeSettings(raw, addHooks(json, path.join(dir, "pet-village-hook.mjs"), "", "droid"));
    let note = "";      // an event in ~/.factory/hooks.json replaces the same event in settings.json
    try { const h = JSON.parse(fs.readFileSync(path.join(factoryHome(), "hooks.json"), "utf8")), same = DROID_EVENTS.filter((e) => h && (h[e] || h.hooks?.[e])); if (same.length) note = `\n  Note:     ${path.join(factoryHome(), "hooks.json")} also sets ${same.join(", ")}; Droid uses those instead of ours for these events.`; } catch { /* no hooks.json */ }
    return console.log(`Connected to Droid. Sessions you start from now on show up in the village (type /hooks in droid to see them).\n  Settings: ${settingsFile()}${backup ? `\n  Backup:   ${backup}` : ""}${note}\n  Undo:     ${ME} uninstall --droid`);
  }
  if (ag) {
    const backup = writeSettings(raw, addAntigravityHooks(json, path.join(dir, "pet-village-hook.mjs")));
    return console.log(`Connected to Antigravity. Conversations you start from now on show up in the village (type /hooks to see them).\n  Hooks:  ${settingsFile()}${backup ? `\n  Backup: ${backup}` : ""}\n  Undo:   ${ME} uninstall --antigravity`);
  }
  if (gemini) {
    const backup = writeSettings(raw, addHooks(json, path.join(dir, "pet-village-hook.mjs"), "", "gemini"));
    return console.log(`Connected to Gemini CLI. Sessions you start from now on show up in the village (type /hooks in gemini to see them).\n  Settings: ${settingsFile()}${backup ? `\n  Backup:   ${backup}` : ""}\n  Undo:     ${ME} uninstall --gemini`);
  }
  let next = addHooks(json, path.join(dir, "pet-village-hook.mjs"), version), line = "";
  if (o.statusline) {
    const withLine = addStatusLine(next, path.join(dir, "pet-village-statusline.mjs"));
    if (withLine) { next = withLine; line = "\n  Status line: on (shows your villager and which other session needs you)"; }
    else line = `\n  Status line: you already have one, so I left it. To use ours instead, set its command to:\n    node "${path.join(dir, "pet-village-statusline.mjs").replace(/\\/g, "/")}"`;
  }
  const backup = writeSettings(raw, next);
  console.log(`Connected. Claude Code sessions you start from now on show up in the village.${line}\n  Settings: ${settingsFile()}${backup ? `\n  Backup:   ${backup}` : ""}\n  Undo:     ${ME} uninstall`);
}
function installOpenCode() {
  const dir = path.join(villageHome(), "hook"), here = path.dirname(fileURLToPath(import.meta.url));
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ["pet-village-hook.mjs", "claude_hooks.mjs", "pet-village-statusline.mjs"]) fs.copyFileSync(path.join(here, f), path.join(dir, f));
  const file = openCodeFile();
  if (fs.existsSync(file) && !openCodeOn()) throw new Error(`${file} already exists and is not ours, so I left it alone.`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, openCodePlugin(path.join(dir, "claude_hooks.mjs"), villageHome()));
  console.log(`Connected to OpenCode. Sessions you start from now on show up in the village.\n  Plugin: ${file} (a file of its own)\n  Undo:   ${ME} uninstall --opencode`);
}
/** Which agents live on this computer, judged by their settings folders. Claude Code is always included. */
export function agentsHere(home = os.homedir(), env = process.env) {
  const has = (...p) => fs.existsSync(path.join(...p));
  return [["claude", "Claude Code", true], ["codex", "Codex", has(env.CODEX_HOME || path.join(home, ".codex"))],
    ["gemini", "Gemini CLI", has(env.GEMINI_CLI_HOME || home, ".gemini", "settings.json")],
    ["antigravity", "Antigravity", has(home, ".gemini", "antigravity-cli") || has(home, ".gemini", "antigravity") || has(home, ".gemini", "antigravity-ide") || has(home, ".gemini", "config", "hooks.json")],
    ["qwen", "Qwen Code", has(home, ".qwen")], ["droid", "Droid", has(factoryHome(home, env))], ["copilot", "Copilot CLI", has(copilotHome(home, env))],
    ["opencode", "OpenCode", has(openCodeHome(home, env)) || has(env.XDG_DATA_HOME || path.join(home, ".local", "share"), "opencode")]].filter((a) => a[2]).map(([id, name]) => ({ id, name }));
}
function forEachAgent(o, fn) {
  const found = agentsHere();
  console.log(`Found: ${found.map((a) => a.name).join(", ")}\n`);
  let failed = 0;
  for (const a of found) {
    codex = a.id === "codex"; gemini = a.id === "gemini"; ag = a.id === "antigravity"; qwen = a.id === "qwen"; droid = a.id === "droid"; copilot = a.id === "copilot"; opencode = a.id === "opencode";
    try { fn(o); } catch (e) { failed++; console.log(`${a.name}: ${e.message}`); }
    console.log("");
  }
  codex = gemini = ag = qwen = droid = copilot = opencode = false;
  if (failed) process.exitCode = 1;
}

function uninstall() {
  if (opencode) {
    if (!openCodeOn()) return console.log("OpenCode was not connected. Nothing changed.");
    fs.unlinkSync(openCodeFile());
    return console.log(`Disconnected. Your villagers and their levels are kept in ${villageHome()}.\n  Removed: ${openCodeFile()}`);
  }
  const { raw, json } = readSettings();
  if (!connected() && !hasOurLine(json)) return console.log(`${agentName()} was not connected. Nothing changed.`);
  if (copilot) {      // our own file: it goes, unless you added hooks of your own to it
    const rest = removeCopilotHooks(json);
    if (rest) writeSettings(raw, rest); else fs.unlinkSync(settingsFile());
    return console.log(`Disconnected. Your villagers and their levels are kept in ${villageHome()}.${rest ? "" : `\n  Removed: ${settingsFile()}`}`);
  }
  const backup = writeSettings(raw, ag ? removeAntigravityHooks(json) : removeStatusLine(removeHooks(json)));
  console.log(`Disconnected. Your villagers and their levels are kept in ${villageHome()}.\n  Backup: ${backup}`);
}

// ---- any other tool ----
async function run(o) {
  const [cmd, ...args] = o.rest;
  if (!cmd) throw new Error(`What should I run? Example: ${ME} run -- npm test`);
  const name = path.basename(cmd).slice(0, 20);
  const e = { agent: o.agent || name, session: o.session || `run-${randomUUID()}`, project: o.project || path.basename(process.cwd()) };
  const tell = (type, label) => send(o, { ...e, type, label });
  const child = spawn(cmd, args, { stdio: "inherit", shell: process.platform === "win32" });
  const ended = new Promise((r) => { child.on("error", (err) => { console.error(err.message); r([127, null]); }); child.on("exit", (code, sig) => r([code, sig])); });
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => { if (s === "SIGTERM") child.kill(s); });   // Ctrl+C already reaches the child
  await tell("prompt");
  await tell("activity", o.label || `Run ${name}`);
  const beat = setInterval(() => tell("activity", o.label || `Run ${name}`), 60e3);
  const [code, sig] = await ended;
  clearInterval(beat);
  await tell(sig || code === 130 ? "interrupted" : code === 0 ? "done" : "failed");
  await new Promise((r) => setTimeout(r, 0));
  process.exitCode = sig ? 128 + (os.constants.signals[sig] || 0) : code;
}

async function status(o) {
  const s = await fetch(`http://127.0.0.1:${portOf(o)}/api/state`, { signal: AbortSignal.timeout(1500) }).then((r) => r.json()).catch(() => null);
  if (!s) { console.log(`The village is closed. Open it with: ${ME}`); process.exitCode = 1; return; }
  const here = s.workers.filter((w) => w.online);
  if (!here.length) console.log("Everyone is asleep.");
  for (const w of here) console.log(`${w.name.padEnd(5)} Lv${String(w.level).padEnd(3)} ${w.project}: ${w.attention ? `NEEDS YOU (${w.attention.text})` : w.state === "idle" ? "ready" : w.bubble || "working"}`);
}

const hm = (ms) => (ms >= 3600e3 ? `${Math.floor(ms / 3600e3)}h ${Math.round((ms % 3600e3) / 60e3)}m` : `${Math.round(ms / 60e3)} min`);
async function today(o) {
  const s = await fetch(`http://127.0.0.1:${portOf(o)}/api/state`, { signal: AbortSignal.timeout(1500) }).then((r) => r.json()).catch(() => null);
  if (!s) { console.log(`The village is closed. Open it with: ${ME}`); process.exitCode = 1; return; }
  const t = s.totals, n = (v, one) => `${v} ${one}${v === 1 ? "" : "s"}`, day = new Date().toDateString().slice(0, 10);
  const lines = [`Agents Village, ${day}`, `  ${n(t.done_today, "task")} done, ${hm(t.work_ms_today || 0)} of work`];
  if (t.calls_today) lines.push(`  ${n(t.calls_today, "call")} for help answered, usually in ${Math.max(1, Math.round(t.wait_avg_ms / 1000))} seconds`);
  const best = [...s.workers].sort((a, b) => (b.stats?.done_today || 0) - (a.stats?.done_today || 0))[0];
  if (best?.stats?.done_today) lines.push(`  Busiest pet: ${best.name} (${best.project}), ${n(best.stats.done_today, "task")}`);
  const midnight = new Date().setHours(0, 0, 0, 0), badges = s.workers.flatMap((w) => (w.badges || []).filter((b) => Date.parse(b.at) >= midnight).map((b) => `${w.name} ${b.name}`));
  if (badges.length) lines.push(`  New badges: ${badges.join(", ")}`);
  console.log(lines.join("\n"));
}

async function usage(o = {}) {
  // Counted right here from the log files, so it works with the village closed too.
  const { createUsage } = await import("./usage.mjs");
  const u = await createUsage().scan();
  if (o.json) return console.log(JSON.stringify(u, null, 2));
  if (!u.providers.length) return console.log(`No coding agent logs from the last 7 days on this computer. "${ME} doctor" shows where each of the tools it reads is looked for.`);
  const big = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
  const bar = (p) => `[${"#".repeat(Math.round(Math.min(100, p) / 10)).padEnd(10, ".")}]`;
  for (const p of u.providers) {
    console.log(`${p.name}`);
    for (const l of p.limits) console.log(`  ${l.label.padEnd(7)} plan ${bar(l.used)} ${String(l.used).padStart(3)}%${l.resets_at ? `  resets ${new Date(l.resets_at).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}` : ""}`);
    if (!p.limits.length && p.limits_hint) console.log(`  ${p.limits_hint}`);
    console.log(`  Tokens   today ${big(p.today.tokens)}, 7 days ${big(p.week.tokens)} (cache included)`);
  }
}

async function doctor(o) {
  if (o.json) { const { createUsage } = await import("./usage.mjs"); return console.log(JSON.stringify({ usage_sources: createUsage().sources() }, null, 2)); }
  const ok = (good, text, fix = "") => { console.log(`${good ? "ok  " : "--  "} ${text}${!good && fix ? `\n      ${fix}` : ""}`); return good; };
  const [major, minor] = process.versions.node.split(".").map(Number);
  ok(major > 18 || (major === 18 && minor >= 17), `Node ${process.versions.node}`, "Agents Village needs Node 18.17 or newer.");
  const s = await fetch(`http://127.0.0.1:${portOf(o)}/api/state`, { signal: AbortSignal.timeout(1500) }).then((r) => r.json()).catch(() => null);
  ok(Boolean(s?.agents_village), `Village ${s?.agents_village ? `open on port ${portOf(o)}, ${s.totals.sessions} session(s) now` : `closed (port ${portOf(o)})`}`, `Open it with: ${ME}`);
  const look = (isCodex, isGemini = false, isAg = false, isQwen = false, isDroid = false, isCopilot = false) => { codex = isCodex; gemini = isGemini; ag = isAg; qwen = isQwen; droid = isDroid; copilot = isCopilot; try { const { json } = readSettings(); return { file: settingsFile(), json }; } catch (e) { return { file: settingsFile(), error: e.message }; } finally { codex = false; gemini = false; ag = false; qwen = false; droid = false; copilot = false; } };
  const claude = look(false), cx = look(true), gm = look(false, true), agy = look(false, false, true), qw = look(false, false, false, true), dr = look(false, false, false, false, true), cp = look(false, false, false, false, false, true), hookIn = (c) => JSON.stringify(c.json || {}).includes("pet-village-hook");
  const hookFile = path.join(villageHome(), "hook", "pet-village-hook.mjs");
  if (claude.error) ok(false, "Claude Code settings", claude.error);
  else ok(hookIn(claude), `Claude Code ${hookIn(claude) ? "connected" : "not connected"} (${claude.file})`, `Connect it with: ${ME} install   (or use the plugin)`);
  if ([claude, cx, gm, agy, qw, dr, cp].some(hookIn) || openCodeOn()) ok(fs.existsSync(hookFile), `Hook script ${hookFile}`, `It is missing. Run ${ME} install again.`);
  if (hasOurLine(claude.json)) console.log("ok   Status line on");
  else if (claude.json?.statusLine) console.log("     Status line: you use your own");
  if (cx.error) ok(false, "Codex hooks", cx.error);
  else if (hookIn(cx)) console.log(`ok   Codex connected (${cx.file}). If its villagers never wake up, trust the hooks with /hooks in codex.`);
  if (gm.error) ok(false, "Gemini CLI settings", gm.error);
  else if (hookIn(gm)) console.log(`ok   Gemini CLI connected (${gm.file})`);
  if (agy.error) ok(false, "Antigravity hooks", agy.error);
  else if (hookIn(agy)) console.log(`ok   Antigravity connected (${agy.file})`);
  if (qw.error) ok(false, "Qwen Code settings", qw.error);
  else if (hookIn(qw)) console.log(`ok   Qwen Code connected (${qw.file})`);
  if (dr.error) ok(false, "Droid settings", dr.error);
  else if (hookIn(dr)) console.log(`ok   Droid connected (${dr.file})`);
  if (cp.error) ok(false, "Copilot CLI hooks", cp.error);
  else if (hookIn(cp)) console.log(`ok   Copilot CLI connected (${cp.file})`);
  if (openCodeOn()) console.log(`ok   OpenCode connected (${openCodeFile()})`);
  const on = { claude: hookIn(claude), codex: hookIn(cx), gemini: hookIn(gm), antigravity: hookIn(agy), qwen: hookIn(qw), droid: hookIn(dr), copilot: hookIn(cp), opencode: openCodeOn() };
  // install copies the hook files to a fixed place; after an update that copy stays the old version until you install again
  const here = path.dirname(fileURLToPath(import.meta.url)), read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
  const stale = ["pet-village-hook.mjs", "claude_hooks.mjs", "pet-village-statusline.mjs"].some((f) => { const src = read(path.join(here, f)); return src !== null && src !== read(path.join(villageHome(), "hook", f)); })
    || (on.opencode && read(openCodeFile()) !== openCodePlugin(path.join(villageHome(), "hook", "claude_hooks.mjs"), villageHome()));
  if (Object.values(on).some(Boolean) && stale) {
    const flag = { claude: hasOurLine(claude.json) ? " --statusline" : "", codex: " --codex", gemini: " --gemini", antigravity: " --antigravity", qwen: " --qwen", droid: " --droid", copilot: " --copilot", opencode: " --opencode" };
    console.log(`--   The installed hook files are from an older Agents Village (or missing).\n      Update them with: ${Object.keys(on).filter((k) => on[k]).map((k) => `${ME} install${flag[k]}`).join("  and  ")}`);
  }
  const idle = agentsHere().filter((a) => a.id !== "claude" && !on[a.id]);
  if (idle.length) console.log(`     Also on this computer, not connected: ${idle.map((a) => a.name).join(", ")}. Connect them all: ${ME} install --all`);
  const { createUsage } = await import("./usage.mjs");
  const tilde = (p) => (p.startsWith(os.homedir()) ? `~${p.slice(os.homedir().length)}` : p);
  const src = createUsage().sources(), seen = src.filter((x) => x.found);
  ok(seen.length > 0, `Usage: ${seen.length ? `reads ${seen.map((x) => x.name).join(", ")}` : "no agent logs found"}`, `Looked in (one place per tool):\n${src.map((x) => `        ${x.name}: ${tilde(x.dir)}`).join("\n")}`);
  const missing = src.filter((y) => !y.found);
  if (seen.length && missing.length) console.log(`     Not found (fine if you do not use them): ${missing.map((x) => x.name).join(", ")}. Where each one is looked for: ${ME} doctor --json`);
  const plan = createUsage().claudePlan();
  if (seen.some((x) => x.name === "Claude Code")) console.log(plan ? `ok   Claude plan limits known (${plan.label} ${plan.used}%)` : `     Claude plan limits appear once the Agents Village status line runs (${ME} install --statusline)`);
  console.log(`     Villagers and levels are kept in ${villageHome()}`);
}

export async function main(argv) {
  const o = parseArgs(argv), cmd = o._[0] || "start";
  if (o.help || cmd === "help") return console.log(ME === "pet-village" ? HELP : `${HELP}\nYou started this with npx: type "${ME}" wherever it says pet-village.\n`);
  if (cmd === "start") return start(o, false);
  if (cmd === "demo") return start(o, true);
  codex = Boolean(o.codex); gemini = !codex && Boolean(o.gemini); ag = !codex && !gemini && Boolean(o.antigravity); qwen = !codex && !gemini && !ag && Boolean(o.qwen); droid = !codex && !gemini && !ag && !qwen && Boolean(o.droid); copilot = !codex && !gemini && !ag && !qwen && !droid && Boolean(o.copilot); opencode = !codex && !gemini && !ag && !qwen && !droid && !copilot && Boolean(o.opencode);
  if (cmd === "install") return o.all ? forEachAgent(o, install) : install(o);
  if (cmd === "uninstall") return o.all ? forEachAgent(o, uninstall) : uninstall();
  if (cmd === "run") return run(o);
  if (cmd === "status") return status(o);
  if (cmd === "doctor") return doctor(o);
  if (cmd === "today") return today(o);
  if (cmd === "usage") return usage(o);
  if (cmd === "adopt") {
    const pet = o._[1], project = o.project || (await projectHere(o));
    const names = ["Mira", "Bram", "Lulu", "Ren", "Pip", "Nova", "Coco", "Sol"];
    if (!pet || !names.some((n) => n.toLowerCase() === pet.toLowerCase())) throw new Error(`Which villager? One of: ${names.join(", ")}`);
    if (!(await send(o, { type: "adopt", session: "cli", agent: "you", project, label: pet }))) throw new Error(`The village is closed. Open it with: ${ME}`);
    return console.log(`${pet[0].toUpperCase()}${pet.slice(1).toLowerCase()} now looks after ${project}.`);
  }
  if (cmd === "send") {
    const type = o._[1];
    if (!["start", "prompt", "activity", "needs", "done", "failed", "interrupted", "end"].includes(type)) throw new Error("send needs one of: start, prompt, activity, needs, done, failed, end");
    const project = o.project || path.basename(process.cwd()), agent = o.agent || "agent";
    if (!(await send(o, { type, agent, project, session: o.session || `${agent}-${project}`, label: o.label || "" }))) throw new Error(`The village is closed. Open it with: ${ME}`);
    return;
  }
  throw new Error(`I don't know "${cmd}". Try: ${ME} help`);
}

const isMain = () => { try { return fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } };
if (isMain()) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
