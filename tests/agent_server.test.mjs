import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { addAntigravityHooks, addHooks, fromAntigravityHook, fromClaudeHook, fromGeminiHook, GEMINI_EVENTS, QWEN_EVENTS, DROID_EVENTS, COPILOT_EVENTS, fromCopilotHook, fromOpenCode, removeAntigravityHooks, hookEvents, programOf, removeHooks, toolLabel } from "../agents/claude_hooks.mjs";
import { commandName, isLocalHost, startServer } from "../agents/server.mjs";

const at = (p) => fileURLToPath(new URL(`../agents/${p}`, import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "pv-test-"));
const raw = (port, opts, body) => new Promise((resolve, reject) => {
  const r = http.request({ host: "127.0.0.1", port, ...opts }, (res) => { let d = ""; res.on("data", (x) => { d += x; }); res.on("end", () => resolve({ code: res.statusCode, body: d })); });
  r.on("error", reject);
  r.end(body);
});
/** Without blocking this process, which also runs the test server. */
const node = (args, { input = "", env = {} } = {}) => new Promise((resolve) => {
  const c = spawn(process.execPath, args, { env: { ...process.env, ...env } });
  let out = "", err = "";
  c.stdout.on("data", (d) => { out += d; }); c.stderr.on("data", (d) => { err += d; });
  c.on("close", (code) => resolve({ code, out, err }));
  c.stdin.end(input);
});
const hook = (o) => ({ session_id: "abc", cwd: "/home/me/secret-client/shop", ...o });

test("labels never carry prompts, paths, arguments or secrets", () => {
  const secret = "sk-12345";
  const events = [
    hook({ hook_event_name: "UserPromptSubmit", prompt: `use ${secret}` }),
    hook({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: `API_KEY=${secret} curl https://x/${secret}` } }),
    hook({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: `"${secret}" | cat` } }),
    hook({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: `TOKEN="a ${secret}" cmd` } }),
    hook({ hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: "/home/me/secret-client/shop/cart.ts", new_string: secret } }),
    hook({ hook_event_name: "Notification", notification_type: "permission_prompt", message: secret }),
    hook({ hook_event_name: "Stop", last_assistant_message: secret }),
  ].map(fromClaudeHook);
  assert.ok(events.every(Boolean));
  assert.ok(!JSON.stringify(events).includes(secret));
  assert.ok(!JSON.stringify(events).includes("secret-client"));
  assert.deepEqual(events.map((e) => e.label), ["", "Run curl", "Run command", "Run command", "Edit cart.ts", "Waiting for your OK", ""]);
});

test("tool names become short labels", () => {
  assert.equal(programOf("/usr/bin/git push"), "git");
  assert.equal(programOf(""), "command");
  assert.equal(toolLabel("mcp__github__create_issue"), "Use github");
  assert.equal(toolLabel("Edit", { file_path: "C:\\work\\app\\main.py" }), "Edit main.py");
  assert.equal(toolLabel("Read", null), "Read file");
});

test("hook events map to village events", () => {
  const type = (o) => fromClaudeHook(hook(o))?.type ?? null;
  assert.equal(type({ hook_event_name: "PreToolUse", tool_name: "AskUserQuestion" }), "needs");
  assert.equal(type({ hook_event_name: "PermissionRequest", tool_name: "Bash" }), "needs");
  assert.equal(type({ hook_event_name: "Notification", notification_type: "idle_prompt" }), null);
  assert.equal(type({ hook_event_name: "Notification", message: "Claude needs your permission to use Bash" }), "needs");
  assert.equal(type({ hook_event_name: "PostToolUseFailure", is_interrupt: true }), "interrupted");
  assert.equal(type({ hook_event_name: "Interrupt" }), "interrupted");
  assert.equal(type({ hook_event_name: "SessionEnd", reason: "clear" }), "end", "the session goes on under a new id");
  assert.equal(type({ hook_event_name: "SessionEnd", reason: "other" }), "end");
  assert.equal(fromClaudeHook({ hook_event_name: "Stop" }), null);
});

test("adding hooks keeps yours, can be repeated, and removing gives back the original", () => {
  const mine = { theme: "dark", hooks: { Stop: [{ hooks: [{ type: "command", command: "say done" }] }], PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "guard" }] }] } };
  const before = JSON.stringify(mine), once = addHooks(mine, "/h/pet-village-hook.mjs", "2.1.353"), twice = addHooks(once, "/h/pet-village-hook.mjs", "2.1.353");
  assert.equal(JSON.stringify(mine), before, "input is not changed");
  assert.deepEqual(twice, once);
  assert.equal(once.hooks.Stop.length, 2);
  assert.deepEqual(removeHooks(once), mine);
  assert.deepEqual(removeHooks(addHooks({}, "/h/pet-village-hook.mjs")), {});
  assert.ok(hookEvents("2.1.353 (Claude Code)").includes("Interrupt"));
  for (const v of ["2.1.100", "1.9.999", "", null]) assert.ok(!hookEvents(v).includes("Interrupt"), String(v));
});

test("server: serves the village, takes events, saves, and only talks to this computer", async () => {
  const home = tmp(), s = await startServer({ port: 0, home });
  try {
    assert.match((await raw(s.port, { path: "/" })).body, /Agents Village/);
    assert.equal((await raw(s.port, { path: "/village/strip.html" })).code, 200);
    for (const p of ["/village/../agents/cli.mjs", "/village/%2e%2e/package.json", "/village/..%2f..%2fpackage.json", "/%00", "/..%5cx", "/%"]) assert.equal((await raw(s.port, { path: p })).code, 404, p);
    const post = (headers, body = JSON.stringify({ type: "prompt", session: "x", project: "shop" })) => raw(s.port, { path: "/api/event", method: "POST", headers }, body);
    assert.equal((await post({ Host: "evil.example" })).code, 403);
    assert.equal((await post({ Origin: "https://evil.example" })).code, 403);
    assert.equal((await post({}, "{")).code, 400);
    assert.equal((await post({}, "x".repeat(20000))).code, 413);
    assert.equal((await raw(s.port, { path: "/api/state", headers: { Host: "evil.example" } })).code, 403);
    assert.equal((await post({})).code, 204);
    const st = JSON.parse((await raw(s.port, { path: "/api/state" })).body);
    assert.equal(st.totals.working, 1);
  } finally { await s.close(); }
  assert.equal(JSON.parse(fs.readFileSync(path.join(home, "village.json"), "utf8")).v, 1);
  fs.writeFileSync(path.join(home, "village.json"), "{broken");
  const again = await startServer({ port: 0, home });
  await again.close();
  assert.ok(fs.existsSync(path.join(home, "village.json.broken")), "a damaged save is kept aside, not overwritten");
  assert.ok(isLocalHost("localhost:4747") && isLocalHost("[::1]:1") && !isLocalHost("localhost.evil.example") && !isLocalHost(undefined));
});

test("hook script: silent, always succeeds, and reaches the village", async () => {
  const home = tmp(), env = { PET_VILLAGE_HOME: home, PET_VILLAGE_PORT: "" }, file = at("pet-village-hook.mjs");
  const closed = await node([file], { input: JSON.stringify(hook({ hook_event_name: "Stop" })), env: { ...env, PET_VILLAGE_PORT: "9" } });
  assert.deepEqual(closed, { code: 0, out: "", err: "" });
  assert.deepEqual(await node([file], { input: "not json", env }), { code: 0, out: "", err: "" });
  const s = await startServer({ port: 0, home });
  try {
    assert.deepEqual(await node([file], { input: JSON.stringify(hook({ hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: "/a/b.txt" } })), env }), { code: 0, out: "", err: "" });
    const st = JSON.parse((await raw(s.port, { path: "/api/state" })).body);
    assert.deepEqual(st.workers.filter((w) => w.online).map((w) => [w.project, w.bubble]), [["shop", "Read b.txt"]]);
    const r = await node([at("cli.mjs"), "run", "--project", "ci", "--", process.execPath, "-e", "console.log('hi');process.exit(3)"], { env });
    assert.deepEqual([r.code, r.out.trim()], [3, "hi"]);
    const ok = await node([at("cli.mjs"), "run", "--project", "ci", "--", process.execPath, "-e", "0"], { env });
    assert.equal(ok.code, 0);
    const after = JSON.parse((await raw(s.port, { path: "/api/state" })).body);
    assert.deepEqual(after.history.filter((h) => h.project === "ci").map((h) => h.status), ["done", "failed"]);
    assert.match((await node([at("cli.mjs"), "status"], { env })).out, /shop: Read b\.txt/);
  } finally { await s.close(); }
  const alone = await node([at("cli.mjs"), "run", "--", process.execPath, "-e", "process.exit(4)"], { env });
  assert.equal(alone.code, 4, "run works even when the village is closed");
});

test("PET_VILLAGE_PORT moves the village itself, like the hooks that read it", async () => {
  const home = tmp(), port = 47000 + Math.floor(Math.random() * 900);
  const child = spawn(process.execPath, [at("cli.mjs"), "--no-open"], { env: { ...process.env, PET_VILLAGE_HOME: path.join(home, "pv"), CLAUDE_CONFIG_DIR: path.join(home, "claude"), PET_VILLAGE_PORT: String(port) } });
  try {
    let out = "";
    await new Promise((ok, no) => { child.stdout.on("data", (d) => { out += d; if (/open: http/.test(out)) ok(); }); child.on("exit", () => no(new Error(out))); setTimeout(() => no(new Error("no start: " + out)), 5000); });
    assert.match(out, new RegExp(`localhost:${port}`));
    assert.equal(fs.readFileSync(path.join(home, "pv", "port"), "utf8"), String(port), "hooks find it too");
  } finally { child.kill(); }
});

test("hints name the command people typed: npx (the README way) or the installed pet-village", () => {
  const home = tmp(), base = { ...process.env, PET_VILLAGE_HOME: path.join(home, "pv"), CLAUDE_CONFIG_DIR: path.join(home, "claude"), PET_VILLAGE_PORT: "1" };
  delete base.npm_command;
  // npx runs us from its _npx folder: a link with that name stands in for it
  const npxDir = path.join(home, "_npx", "x"); fs.mkdirSync(path.dirname(npxDir), { recursive: true }); fs.symlinkSync(fileURLToPath(new URL("..", import.meta.url)), npxDir, "junction");
  const run = (env, ...a) => spawnSync(process.execPath, [env.npm_command ? path.join(npxDir, "agents", "cli.mjs") : at("cli.mjs"), ...a], { env: { ...base, ...env }, encoding: "utf8" }).stdout;
  assert.match(run({ npm_command: "exec" }, "status"), /Open it with: npx github:kumimodev\/agents-village$/m);
  assert.match(run({ npm_command: "exec" }, "doctor"), /Connect it with: npx github:kumimodev\/agents-village install/);
  assert.match(run({ npm_command: "exec" }, "help"), /You started this with npx/);
  assert.match(run({}, "status"), /Open it with: pet-village$/m);
  assert.doesNotMatch(run({}, "help"), /npx/);
  assert.match(spawnSync(process.execPath, [at("cli.mjs"), "status"], { env: { ...base, npm_command: "exec" }, encoding: "utf8" }).stdout, /Open it with: pet-village$/m, "npm_command passed down from a parent npx is not enough");
});

test("the page learns what to type: the npx command for README users, pet-village otherwise", async () => {
  const npx = "/home/me/.npm/_npx/1a2b/node_modules/pet-village/agents/cli.mjs", win = "C:\\Users\\me\\AppData\\Local\\npm-cache\\_npx\\1a2b\\node_modules\\pet-village\\agents\\cli.mjs";
  assert.equal(commandName({ npm_command: "exec" }, npx), "npx github:kumimodev/agents-village");
  assert.equal(commandName({ npm_command: "exec" }, win), "npx github:kumimodev/agents-village");
  assert.equal(commandName({ npm_command: "exec" }, "/usr/lib/node_modules/pet-village/agents/cli.mjs"), "pet-village", "installed, but the terminal was started with npx");
  assert.equal(commandName({}, npx), "pet-village");
  const s = await startServer({ port: 0, home: tmp() });
  try {
    assert.equal(JSON.parse((await raw(s.port, { path: "/api/state" })).body).command, commandName());
  } finally { await s.close(); }
});

test("install and uninstall on a real settings file", () => {
  const home = tmp(), conf = path.join(home, "claude"), file = path.join(conf, "settings.json");
  const env = { ...process.env, PET_VILLAGE_HOME: path.join(home, "pv"), CLAUDE_CONFIG_DIR: conf };
  const cli = (...a) => spawnSync(process.execPath, [at("cli.mjs"), ...a], { env, encoding: "utf8" });
  assert.equal(cli("install").status, 0);
  assert.ok(fs.existsSync(path.join(home, "pv", "hook", "pet-village-hook.mjs")));
  assert.equal(cli("uninstall").status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), {});
  const original = '{\n    "theme": "dark", "model": "opus"\n}';
  fs.writeFileSync(file, original);
  cli("install");
  assert.ok(fs.readdirSync(conf).some((f) => f.includes("before-pet-village") && fs.readFileSync(path.join(conf, f), "utf8") === original), "exact backup");
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).model, "opus");
  fs.writeFileSync(file, "{ // comment\n}");
  const r = cli("install");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /left it alone/);
  assert.equal(fs.readFileSync(file, "utf8"), "{ // comment\n}");
});

test("status line: only when you have none, removed again, and it shows who needs you", async () => {
  const home = tmp(), conf = path.join(home, "claude"), file = path.join(conf, "settings.json");
  const env = { ...process.env, PET_VILLAGE_HOME: path.join(home, "pv"), CLAUDE_CONFIG_DIR: conf };
  const cli = (...a) => spawnSync(process.execPath, [at("cli.mjs"), ...a], { env, encoding: "utf8" });
  assert.equal(cli("install", "--statusline").status, 0);
  const line = JSON.parse(fs.readFileSync(file, "utf8")).statusLine;
  assert.match(line.command, /pet-village-statusline|statusline\.mjs/);
  assert.equal(cli("uninstall").status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), {});
  fs.writeFileSync(file, JSON.stringify({ statusLine: { type: "command", command: "my-line" } }));
  const r = cli("install", "--statusline");
  assert.match(r.stdout, /already have one/);
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).statusLine.command, "my-line", "yours stays");
  cli("uninstall");
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).statusLine.command, "my-line");

  const { statusLine } = await import("../agents/pet-village-statusline.mjs");
  const w = (name, o) => ({ name, level: 2, online: true, state: "working", session: "", attention: null, project: name.toLowerCase(), ...o });
  const state = { workers: [w("Lulu", { session: "me" }), w("Mira", { attention: { text: "Allow: Run git" }, project: "weather-api" }), w("Bram"), w("Sol", { online: false })], totals: { done_today: 3 } };
  assert.equal(statusLine(state, "me"), "🐾 Lulu Lv 2 · Mira needs you in weather-api · 1 other session working · 3 tasks done today");
  assert.equal(statusLine(state, "someone-else"), "🐾 Agents Village · Mira needs you in weather-api · 2 other sessions working · 3 tasks done today");
  assert.equal(statusLine(null, "me"), "", "village closed: say nothing");
  const quiet = spawnSync(process.execPath, [at("pet-village-statusline.mjs")], { env: { ...env, PET_VILLAGE_PORT: "1" }, input: '{"session_id":"x"}', encoding: "utf8" });
  assert.deepEqual([quiet.status, quiet.stdout], [0, ""]);
});

test("Codex CLI: hooks.json in CODEX_HOME, same events as Claude Code, patch text never leaves", async () => {
  const home = tmp(), codexHome = path.join(home, "codex"), file = path.join(codexHome, "hooks.json");
  const env = { ...process.env, PET_VILLAGE_HOME: path.join(home, "pv"), CODEX_HOME: codexHome, CLAUDE_CONFIG_DIR: path.join(home, "claude") };
  const cli = (...a) => spawnSync(process.execPath, [at("cli.mjs"), ...a], { env, encoding: "utf8" });
  const r = cli("install", "--codex");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\/hooks/, "tells you to trust the hooks");
  const hooks = JSON.parse(fs.readFileSync(file, "utf8")).hooks;
  assert.ok(["SessionStart", "UserPromptSubmit", "PreToolUse", "PermissionRequest", "Stop", "SessionEnd"].every((e) => hooks[e]));
  assert.ok(hooks.SessionEnd[0].hooks[0].timeout <= 3 && hooks.Stop[0].hooks[0].command.endsWith(" codex"));
  assert.ok(!fs.existsSync(path.join(home, "claude", "settings.json")), "Claude Code left alone");
  assert.equal(cli("uninstall", "--codex").status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), {});

  const { fromClaudeHook, toolLabel } = await import("../agents/claude_hooks.mjs");
  const patch = "*** Begin Patch\n*** Update File: src/secret/plan.ts\n@@\n-const key = 'abc'\n+const key = 'xyz'\n*** End Patch";
  assert.equal(toolLabel("apply_patch", { command: patch }), "Edit plan.ts");
  const e = fromClaudeHook({ session_id: "c1", cwd: "/home/me/shop", hook_event_name: "PreToolUse", tool_name: "apply_patch", tool_input: { command: patch } }, "codex");
  assert.deepEqual(e, { agent: "codex", session: "c1", project: "shop", type: "activity", label: "Edit plan.ts" });
  assert.equal(fromClaudeHook({ session_id: "c1", cwd: "/x/shop", hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "git push" } }, "codex").label, "Allow: Run git");
});

test("doctor: says what is connected and what to do next", () => {
  const home = tmp();
  const env = { ...process.env, PET_VILLAGE_HOME: path.join(home, "pv"), CLAUDE_CONFIG_DIR: path.join(home, "claude"), CODEX_HOME: path.join(home, "codex"), PET_VILLAGE_PORT: "1" };
  const cli = (...a) => spawnSync(process.execPath, [at("cli.mjs"), ...a], { env, encoding: "utf8" });
  let r = cli("doctor");
  assert.equal(r.status, 0);
  assert.match(r.stdout, /Village closed[\s\S]*Open it with: pet-village[\s\S]*Claude Code not connected[\s\S]*pet-village install/);
  cli("install", "--statusline");
  r = cli("doctor");
  assert.match(r.stdout, /ok +Claude Code connected[\s\S]*ok +Hook script[\s\S]*ok +Status line on/);
});

test("today: a short summary, or a hint when the village is closed", () => {
  const r = spawnSync(process.execPath, [at("cli.mjs"), "today"], { env: { ...process.env, PET_VILLAGE_PORT: "1", PET_VILLAGE_HOME: tmp() }, encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /closed/);
});

test("status line shows plan use; a warning sign past 80%; can be turned off", async () => {
  const { planWarning } = await import("../agents/pet-village-statusline.mjs");
  const rl = (a, b) => ({ five_hour: { used_percentage: a, resets_at: 1 }, seven_day: { used_percentage: b } });
  assert.equal(planWarning(rl(46.4, 71), "on"), "plan 5h 46% · wk 71%");
  assert.equal(planWarning(rl(84, 71), "on"), "⚠ plan 5h 84% · wk 71%");
  assert.equal(planWarning(rl(46, 71), "warn"), "");
  assert.equal(planWarning(rl(84, 71), "warn"), "⚠ plan 5h 84% · wk 71%");
  assert.equal(planWarning(rl(84, 71), "off"), "");
  assert.equal(planWarning(undefined, "on"), "", "API key users have no plan: say nothing");
  assert.equal(planWarning({ five_hour: { used_percentage: null } }, "on"), "");
});

test("Gemini CLI: its hook events become village events, with the same privacy", () => {
  const secret = "sk-999";
  const g = (o) => fromGeminiHook(hook({ timestamp: "2026-12-22T10:00:00Z", transcript_path: "/x", ...o }));
  const evs = [
    g({ hook_event_name: "SessionStart", source: "startup" }),
    g({ hook_event_name: "BeforeAgent", prompt: `fix ${secret}` }),
    g({ hook_event_name: "BeforeTool", tool_name: "run_shell_command", tool_input: { command: `TOKEN=${secret} npm test` } }),
    g({ hook_event_name: "BeforeTool", tool_name: "replace", tool_input: { file_path: "/home/me/secret-client/shop/cart.ts", new_string: secret } }),
    g({ hook_event_name: "AfterTool", tool_name: "read_file", tool_input: { file_path: "C:\\w\\notes.md" }, tool_response: { llmContent: secret } }),
    g({ hook_event_name: "AfterTool", tool_name: "mcp_github_create_issue", tool_input: { body: secret } }),
    g({ hook_event_name: "Notification", notification_type: "ToolPermission", message: secret, details: { file: secret } }),
    g({ hook_event_name: "BeforeTool", tool_name: "ask_user", tool_input: { question: secret } }),
    g({ hook_event_name: "AfterAgent", prompt_response: secret }),
    g({ hook_event_name: "SessionEnd", reason: "exit" }),
  ];
  assert.deepEqual(evs.map((e) => [e.type, e.label]), [["start", ""], ["prompt", ""], ["activity", "Run npm"], ["activity", "Edit cart.ts"], ["activity", "Read notes.md"],
    ["activity", "Use github"], ["needs", "Waiting for your OK"], ["needs", "Question for you"], ["done", ""], ["end", ""]]);
  assert.ok(evs.every((e) => e.agent === "gemini" && e.project === "shop"));
  assert.ok(!JSON.stringify(evs).includes(secret) && !JSON.stringify(evs).includes("secret-client"));
  assert.equal(g({ hook_event_name: "BeforeModel", llm_request: {} }), null, "model calls are too frequent to matter");
  assert.equal(fromGeminiHook({ hook_event_name: "BeforeTool" }), null);
});

test("Gemini CLI: install writes its settings.json (ms timeouts, no async), keeps yours, and its hook answers {}", async () => {
  const home = tmp(), gdir = path.join(home, "g"), file = path.join(gdir, ".gemini", "settings.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const mine = { theme: "Dracula", hooks: { BeforeTool: [{ matcher: "write_file", hooks: [{ type: "command", command: "my-check.sh" }] }] } };
  fs.writeFileSync(file, JSON.stringify(mine));
  const env = { ...process.env, PET_VILLAGE_HOME: path.join(home, "pv"), GEMINI_CLI_HOME: gdir, CLAUDE_CONFIG_DIR: path.join(home, "claude") };
  const cli = (...a) => spawnSync(process.execPath, [at("cli.mjs"), ...a], { env, encoding: "utf8" });
  const r = cli("install", "--gemini");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Gemini CLI/);
  const got = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual(Object.keys(got.hooks).sort(), [...GEMINI_EVENTS].sort());
  assert.equal(got.hooks.BeforeTool[0].hooks[0].command, "my-check.sh", "yours stays first");
  const ours = got.hooks.SessionEnd[0].hooks[0];
  assert.match(ours.command, /pet-village-hook\.mjs" gemini$/);
  assert.equal(ours.timeout, 3000);
  assert.equal(ours.async, undefined);
  assert.ok(!fs.existsSync(path.join(home, "claude", "settings.json")), "Claude Code is not touched");
  assert.match(cli("doctor").stdout, /Gemini CLI connected/);
  assert.equal(cli("uninstall", "--gemini").status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), mine);

  const s = await startServer({ port: 0, home: path.join(home, "pv") });
  try {
    const out = await node([at("pet-village-hook.mjs"), "gemini"], { input: JSON.stringify(hook({ hook_event_name: "BeforeTool", tool_name: "read_file", tool_input: { file_path: "/a/plan.md" } })), env: { PET_VILLAGE_HOME: path.join(home, "pv"), PET_VILLAGE_PORT: "" } });
    assert.deepEqual(out, { code: 0, out: "{}\n", err: "" });
    const st = JSON.parse((await raw(s.port, { path: "/api/state" })).body);
    assert.deepEqual(st.workers.filter((w) => w.online).map((w) => [w.agent, w.project, w.bubble]), [["gemini", "shop", "Read plan.md"]]);
  } finally { await s.close(); }
  const closed = await node([at("pet-village-hook.mjs"), "gemini"], { input: "not json", env: { PET_VILLAGE_HOME: path.join(home, "pv"), PET_VILLAGE_PORT: "9" } });
  assert.deepEqual(closed, { code: 0, out: "{}\n", err: "" }, "still a clean answer when anything goes wrong");
});

test("Antigravity: camelCase hook input becomes village events, cancel and error are told apart, nothing private leaks", () => {
  const secret = "sk-777";
  const a = (o) => fromAntigravityHook({ conversationId: "c1", workspacePaths: ["/home/me/secret-client/shop"], cwd: "/home/me/secret-client/shop", transcriptPath: "/x", modelName: "m", lastUserInput: secret, ...o });
  const evs = [
    a({ hookEventName: "SessionStart" }),
    a({ hookEventName: "PreInvocation", invocationNum: 0 }),
    a({ hookEventName: "PreToolUse", toolCall: { id: "t", name: "run_command", args: { CommandLine: `TOKEN=${secret} npm test`, WaitMsBeforeAsync: 5000 } } }),
    a({ hookEventName: "PostToolUse", toolCall: { name: "edit_file", args: { Path: "/home/me/secret-client/shop/cart.ts", Replacement: secret } }, result: secret }),
    a({ hookEventName: "PreToolUse", toolCall: { name: "call_mcp_tool", args: { ServerName: "github", ToolName: "x", Arguments: { body: secret } } } }),
    a({ hookEventName: "PreToolUse", toolCall: { name: "ask_question", args: { question: secret } } }),
    a({ hookEventName: "Stop", terminationReason: "NO_TOOL_CALL", fullyIdle: true }),
  ];
  assert.deepEqual(evs.map((e) => [e.type, e.label]), [["start", ""], ["prompt", ""], ["activity", "Run npm"], ["activity", "Edit cart.ts"], ["activity", "Use github"], ["needs", "Question for you"], ["done", ""]]);
  assert.ok(evs.every((e) => e.agent === "antigravity" && e.project === "shop"));
  assert.ok(!JSON.stringify(evs).includes(secret) && !JSON.stringify(evs).includes("secret-client"));
  assert.equal(a({ hookEventName: "PreInvocation", invocationNum: 3 }), null, "later calls add nothing, and may come after Stop");
  assert.deepEqual([a({ hookEventName: "PreInvocation" }), a({ hookEventName: "PreInvocation", invocationNum: null })].map((x) => [x.type, x.label]), [["activity", ""], ["activity", ""]], "unnumbered calls still count as work");
  assert.deepEqual(["view_file", "write_to_file", "replace_file_content"].map((name, i) => a({ hookEventName: "PreToolUse", toolCall: { name, args: [{ AbsolutePath: "/p/app.ts" }, { TargetFile: "/p/b.md" }, { TargetFile: "C:\\p\\c.py" }][i] } }).label), ["Read app.ts", "Edit b.md", "Edit c.py"]);
  assert.equal(a({ hookEventName: "PreToolUse", toolCall: { name: "list_dir", args: {} } }).label, "Look around");
  assert.equal(evs[0].gone, 30 * 60e3);
  assert.equal(a({ hookEventName: "Stop", terminationReason: "USER_CANCELED", fullyIdle: true }).type, "interrupted");
  assert.equal(a({ hookEventName: "Stop", terminationReason: "ERROR", fullyIdle: true }).type, "failed");
  assert.equal(a({ hookEventName: "Stop", terminationReason: "NO_TOOL_CALL", fullyIdle: false }), null);
  assert.equal(fromAntigravityHook({ hookEventName: "Stop" }), null);
});

test("Antigravity: install adds one named group to ~/.gemini/config/hooks.json, yours stay, uninstall takes only ours", () => {
  const home = tmp(), file = path.join(home, ".gemini", "config", "hooks.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const mine = { "my-linter": { enabled: true, PostToolUse: [{ matcher: "edit_file", hooks: [{ command: "./lint.sh" }] }] } };
  fs.writeFileSync(file, JSON.stringify(mine));
  const env = { ...process.env, HOME: home, USERPROFILE: home, PET_VILLAGE_HOME: path.join(home, "pv"), CLAUDE_CONFIG_DIR: path.join(home, "claude") };
  const cli = (...x) => spawnSync(process.execPath, [at("cli.mjs"), ...x], { env, encoding: "utf8" });
  const r = cli("install", "--antigravity");
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual(Object.keys(got), ["my-linter", "pet-village"]);
  assert.deepEqual(Object.keys(got["pet-village"]), ["enabled", "SessionStart", "PreInvocation", "PreToolUse", "PostToolUse", "Stop"]);
  assert.match(got["pet-village"].Stop[0].command, /pet-village-hook\.mjs" antigravity$/);
  assert.equal(got["pet-village"].PreToolUse[0].hooks[0].timeout, 3);
  assert.match(cli("doctor").stdout, /Antigravity connected/);
  assert.equal(cli("uninstall", "--antigravity").status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), mine);
  assert.deepEqual(removeAntigravityHooks(addAntigravityHooks({}, "/h/pet-village-hook.mjs")), {});
});

test("Qwen Code: Claude-style hooks with Gemini tool names, installed in ~/.qwen/settings.json next to yours", () => {
  const q = (o) => fromClaudeHook({ session_id: "q1", cwd: "/w/shop", ...o }, "qwen");
  assert.deepEqual([
    q({ hook_event_name: "UserPromptSubmit", submitted_prompt: "secret" }),
    q({ hook_event_name: "PreToolUse", tool_name: "run_shell_command", tool_input: { command: "TOKEN=x npm test" } }),
    q({ hook_event_name: "PostToolUse", tool_name: "edit", tool_input: { file_path: "/w/shop/cart.ts" } }),
    q({ hook_event_name: "Notification", notification_type: "permission_prompt" }),
    q({ hook_event_name: "Stop" }),
  ].map((e) => [e.agent, e.type, e.label]), [["qwen", "prompt", ""], ["qwen", "activity", "Run npm"], ["qwen", "activity", "Edit cart.ts"], ["qwen", "needs", "Waiting for your OK"], ["qwen", "done", ""]]);

  const home = tmp(), file = path.join(home, ".qwen", "settings.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const mine = { security: { auth: { selectedType: "openai" } }, hooks: { Stop: [{ hooks: [{ type: "command", command: "say done" }] }] } };
  fs.writeFileSync(file, JSON.stringify(mine));
  const env = { ...process.env, HOME: home, USERPROFILE: home, PET_VILLAGE_HOME: path.join(home, "pv"), CLAUDE_CONFIG_DIR: path.join(home, "claude") };
  const cli = (...x) => spawnSync(process.execPath, [at("cli.mjs"), ...x], { env, encoding: "utf8" });
  assert.equal(cli("install", "--qwen").status, 0);
  const got = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual(Object.keys(got.hooks).sort(), [...QWEN_EVENTS].sort());
  assert.equal(got.hooks.Stop[0].hooks[0].command, "say done");
  assert.match(got.hooks.Stop[1].hooks[0].command, /pet-village-hook\.mjs" qwen$/);
  assert.equal(got.hooks.Stop[1].hooks[0].async, undefined, "end of turn waits, so the last task is not lost");
  assert.equal(got.hooks.PreToolUse[0].hooks[0].async, true);
  assert.match(cli("doctor").stdout, /Qwen Code connected/);
  assert.equal(cli("uninstall", "--qwen").status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), mine);
});

test("install --all connects every agent found on this computer, uninstall --all takes them all out", () => {
  const home = tmp();
  fs.mkdirSync(path.join(home, ".codex")); fs.mkdirSync(path.join(home, ".qwen"));
  fs.mkdirSync(path.join(home, ".gemini")); fs.writeFileSync(path.join(home, ".gemini", "settings.json"), '{"theme":"x"}');
  const env = { ...process.env, HOME: home, USERPROFILE: home, PET_VILLAGE_HOME: path.join(home, "pv"), CLAUDE_CONFIG_DIR: path.join(home, ".claude"), CODEX_HOME: "", GEMINI_CLI_HOME: "", XDG_CONFIG_HOME: "", XDG_DATA_HOME: "", FACTORY_DIR: "", COPILOT_HOME: "" };
  const cli = (...x) => spawnSync(process.execPath, [at("cli.mjs"), ...x], { env, encoding: "utf8" });
  const r = cli("install", "--all");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Found: Claude Code, Codex, Gemini CLI, Qwen Code\n/);
  const files = [[".claude", "settings.json"], [".codex", "hooks.json"], [".gemini", "settings.json"], [".qwen", "settings.json"]].map((p) => path.join(home, ...p));
  for (const f of files) assert.match(fs.readFileSync(f, "utf8"), /pet-village-hook/, f);
  assert.ok(!fs.existsSync(path.join(home, ".gemini", "config", "hooks.json")), "Antigravity is not on this computer, so it is left alone");
  assert.equal(cli("uninstall", "--all").status, 0);
  for (const f of files) assert.doesNotMatch(fs.readFileSync(f, "utf8"), /pet-village-hook/, f);
  assert.equal(JSON.parse(fs.readFileSync(files[2], "utf8")).theme, "x");
});

test("Factory Droid: Claude-style hooks with Droid's tool names, installed in ~/.factory/settings.json next to yours", () => {
  const d = (o) => fromClaudeHook({ session_id: "d1", cwd: "/w/shop", permission_mode: "auto-low", ...o }, "droid");
  assert.deepEqual([
    d({ hook_event_name: "SessionStart", source: "startup" }),
    d({ hook_event_name: "UserPromptSubmit", prompt: "secret" }),
    d({ hook_event_name: "PreToolUse", tool_name: "Execute", tool_input: { command: "API_KEY=x npm test" } }),
    d({ hook_event_name: "PostToolUse", tool_name: "Create", tool_input: { file_path: "/w/shop/new.ts", content: "secret" } }),
    d({ hook_event_name: "PreToolUse", tool_name: "ApplyPatch", tool_input: { input: "*** Begin Patch\n*** Update File: src/cart.ts\n+secret" } }),
    d({ hook_event_name: "PreToolUse", tool_name: "LS", tool_input: {} }),
    d({ hook_event_name: "Notification", notification_type: "permission_prompt", message: "Droid needs your permission" }),
    d({ hook_event_name: "Notification", notification_type: "idle_prompt" }),
    d({ hook_event_name: "Stop", tool_execution_count: 3 }),
    d({ hook_event_name: "SessionEnd", reason: "prompt_input_exit" }),
  ].map((e) => e && [e.agent, e.type, e.label]), [["droid", "start", ""], ["droid", "prompt", ""], ["droid", "activity", "Run npm"], ["droid", "activity", "Edit new.ts"], ["droid", "activity", "Edit cart.ts"],
    ["droid", "activity", "Look around"], ["droid", "needs", "Waiting for your OK"], null, ["droid", "done", ""], ["droid", "end", ""]]);

  const home = tmp(), file = path.join(home, ".factory", "settings.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const mine = { model: "custom:glm-5", hooks: { Stop: [{ hooks: [{ type: "command", command: "say done", timeout: 10 }] }] } };
  fs.writeFileSync(file, JSON.stringify(mine));
  fs.writeFileSync(path.join(home, ".factory", "hooks.json"), JSON.stringify({ Notification: [{ hooks: [{ type: "command", command: "notify" }] }], hooks: { Stop: [] } }));
  const env = { ...process.env, HOME: home, USERPROFILE: home, PET_VILLAGE_HOME: path.join(home, "pv"), CLAUDE_CONFIG_DIR: path.join(home, "claude"),
    CODEX_HOME: "", GEMINI_CLI_HOME: "", XDG_CONFIG_HOME: "", XDG_DATA_HOME: "", FACTORY_DIR: "", COPILOT_HOME: "" };      // only the temp home counts
  const cli = (...x) => spawnSync(process.execPath, [at("cli.mjs"), ...x], { env, encoding: "utf8" });
  const r = cli("install", "--droid");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /hooks\.json also sets Notification, Stop/, "says when its own hooks.json would win for an event");
  const got = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual(Object.keys(got.hooks).sort(), [...DROID_EVENTS].sort());
  assert.equal(got.hooks.Stop[0].hooks[0].command, "say done");
  const ours = got.hooks.PreToolUse[0].hooks[0];
  assert.match(ours.command, /pet-village-hook\.mjs" droid$/);
  assert.deepEqual([ours.timeout, ours.async, got.hooks.PreToolUse[0].matcher], [3, undefined, undefined], "whole seconds, no unknown keys, every tool");
  assert.match(cli("doctor").stdout, /Droid connected/);
  assert.doesNotMatch(cli("doctor").stdout, /older Agents Village/);
  fs.appendFileSync(path.join(home, "pv", "hook", "claude_hooks.mjs"), "\n// an older copy\n");
  assert.match(cli("doctor").stdout, /installed hook files are from an older Agents Village \(or missing\)\.\n\s+Update them with: pet-village install --droid\n/, "only the agents you connected");
  assert.equal(cli("install", "--droid").status, 0);
  fs.rmSync(path.join(home, "pv", "hook", "pet-village-statusline.mjs"));
  assert.match(cli("doctor").stdout, /older Agents Village \(or missing\)/, "a missing copy counts too");
  assert.equal(cli("install", "--droid").status, 0);
  fs.mkdirSync(path.join(home, ".qwen"));
  assert.match(cli("doctor").stdout, /Also on this computer, not connected: Qwen Code\. Connect them all: pet-village install --all/);
  assert.equal(cli("uninstall", "--droid").status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), mine);
});

test("Copilot CLI: hooks in a file of their own, event name passed by the command, nothing printed", () => {
  const c = (event, o) => fromCopilotHook({ sessionId: "c1", cwd: "/w/shop", timestamp: 1, ...o }, event);
  assert.deepEqual([
    c("sessionStart", { source: "new", initialPrompt: "secret" }),
    c("userPromptSubmitted", { prompt: "secret" }),
    c("preToolUse", { toolName: "bash", toolArgs: JSON.stringify({ command: "TOKEN=x npm test" }) }),
    c("postToolUse", { toolName: "edit", toolArgs: { path: "/w/shop/cart.ts", new_str: "secret" }, toolResult: { resultType: "success", textResultForLlm: "secret" } }),
    c("permissionRequest", { toolName: "bash", toolArgs: { command: "rm -rf build" } }),
    c("errorOccurred", { error: { message: "secret" }, recoverable: true }),
    c("errorOccurred", { error: { message: "secret" } }),
    c("agentStop", { stopReason: "end_turn" }),
    c("sessionEnd", { reason: "user_exit" }),
    fromCopilotHook({ timestamp: 1 }, "preToolUse"),
  ].map((e) => e && [e.agent, e.type, e.label]), [["copilot", "start", ""], ["copilot", "prompt", ""], ["copilot", "activity", "Run npm"], ["copilot", "activity", "Edit cart.ts"],
    ["copilot", "needs", "Allow: Run rm"], null, ["copilot", "failed", ""], ["copilot", "done", ""], ["copilot", "end", ""], null]);

  const home = tmp(), file = path.join(home, ".copilot", "hooks", "pet-village.json");
  fs.mkdirSync(path.join(home, ".copilot", "hooks"), { recursive: true });
  const theirs = path.join(home, ".copilot", "hooks", "mine.json"), mineBody = '{"version":1,"hooks":{"agentStop":[{"type":"command","bash":"say done"}]}}';
  fs.writeFileSync(theirs, mineBody);
  const env = { ...process.env, HOME: home, USERPROFILE: home, PET_VILLAGE_HOME: path.join(home, "pv"), CLAUDE_CONFIG_DIR: path.join(home, "claude"), COPILOT_HOME: "" };
  const cli = (...x) => spawnSync(process.execPath, [at("cli.mjs"), ...x], { env, encoding: "utf8" });
  const r = cli("install", "--copilot");
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(got.version, 1);
  assert.deepEqual(Object.keys(got.hooks), COPILOT_EVENTS);
  assert.match(got.hooks.preToolUse[0].command, /pet-village-hook\.mjs" copilot preToolUse$/);
  assert.equal(got.hooks.preToolUse[0].timeoutSec, 3);
  assert.match(got.hooks.preToolUse[0].bash, /copilot preToolUse$/, "bash and powershell forms too");
  assert.equal(fromCopilotHook({ cwd: "/w/shop", toolName: "view", toolArgs: { path: "a.md" } }, "preToolUse").session, "dir:/w/shop", "no session id: one villager per folder");
  assert.equal(cli("install", "--copilot").status, 0);
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).hooks.agentStop.length, 1, "installing twice does not add twice");
  // the hook itself prints nothing (empty output = Copilot's normal approval) and exits 0 even with no village and bad input
  for (const input of ['{"sessionId":"c1","cwd":"/w","toolName":"bash","toolArgs":{"command":"ls"}}', "not json"]) {
    const h = spawnSync(process.execPath, [at("pet-village-hook.mjs"), "copilot", "preToolUse"], { input, env: { ...env, PET_VILLAGE_PORT: "1" }, encoding: "utf8" });
    assert.deepEqual([h.status, h.stdout], [0, ""]);
  }
  assert.match(cli("doctor").stdout, /Copilot CLI connected/);
  assert.equal(cli("uninstall", "--copilot").status, 0);
  assert.ok(!fs.existsSync(file), "our file is removed");
  assert.equal(fs.readFileSync(theirs, "utf8"), mineBody, "your own hook file is untouched");
});

test("OpenCode: a plugin of its own sends sessions to the village without waiting; uninstall removes it", async () => {
  const state = { helpers: new Map() }, o = (kind, x) => fromOpenCode(kind, x, "/w/shop", state);
  assert.deepEqual([
    o("event", { type: "session.created", properties: { info: { id: "s1", directory: "/w/cafe" } } }),
    o("event", { type: "session.created", properties: { info: { id: "s2", parentID: "s1", directory: "/w/cafe" } } }),
    o("chat.message", { sessionID: "s1", agent: "build" }),
    o("tool", { tool: "bash", sessionID: "s1", callID: "c", args: { command: "SECRET=1 npm test" } }),
    o("tool", { tool: "edit", sessionID: "s1", args: { filePath: "/w/shop/cart.ts", oldString: "secret" } }),
    o("event", { type: "permission.updated", properties: { id: "p", sessionID: "s1", type: "bash", title: "secret" } }),
    o("event", { type: "permission.asked", properties: { sessionID: "s1" } }),
    o("event", { type: "permission.replied", properties: { sessionID: "s1", permissionID: "p", response: "once" } }),
    o("event", { type: "session.idle", properties: { sessionID: "s1" } }),
    o("event", { type: "session.error", properties: { sessionID: "s1", error: { name: "MessageAbortedError" } } }),
    o("event", { type: "session.error", properties: { sessionID: "s1", error: { name: "APIError" } } }),
    o("event", { type: "session.deleted", properties: { info: { id: "s1" } } }),
    o("event", { type: "message.part.updated", properties: {} }),
    o("tool", { tool: "read", sessionID: "s2", args: { filePath: "/w/x" } }),
    o("event", { type: "session.idle", properties: { sessionID: "s2" } }),
    o("event", { type: "permission.asked", properties: { sessionID: "s2" } }),
  ].map((e) => e && [e.type, e.label, e.project]), [["start", "", "cafe"], null, ["prompt", "", "shop"], ["activity", "Run npm", "shop"], ["activity", "Edit cart.ts", "shop"],
    ["needs", "Waiting for your OK", "shop"], ["needs", "Waiting for your OK", "shop"], ["activity", "Working", "shop"], ["done", "", "shop"], ["interrupted", "", "shop"], ["failed", "", "shop"], ["end", "", "shop"], null, null, null, ["needs", "Waiting for your OK", "shop"]], "a helper's sub-session never becomes a villager");

  const home = tmp(), env = { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: "", PET_VILLAGE_HOME: path.join(home, "pv"), CLAUDE_CONFIG_DIR: path.join(home, "claude") };
  const cli = (...x) => spawnSync(process.execPath, [at("cli.mjs"), ...x], { env, encoding: "utf8" });
  const r = cli("install", "--opencode");
  assert.equal(r.status, 0, r.stderr);
  const file = path.join(home, ".config", "opencode", "plugins", "pet-village.js");
  // load the plugin the way OpenCode would and let it talk to a real village
  const v = await startServer({ port: 0, home: path.join(home, "pv2") });
  const before = process.env.PET_VILLAGE_PORT;
  process.env.PET_VILLAGE_PORT = String(v.port);
  try {
    const copy = path.join(home, "plugin-copy.mjs");      // OpenCode (Bun) reads .js as a module; old Node needs .mjs for that
    fs.copyFileSync(file, copy);
    const mod = await import(pathToFileURL(copy).href);
    const hooks = await mod.PetVillage({ directory: "/w/shop", project: {}, client: {}, worktree: "/w/shop" });
    await hooks.event({ event: { type: "session.created", properties: { info: { id: "oc1", directory: "/w/shop" } } } });
    await hooks["tool.execute.before"]({ tool: "read", sessionID: "oc1", callID: "c" }, { args: { filePath: "/w/shop/README.md" } });
    await hooks.event({ event: { type: "nonsense" } });
    await new Promise((ok) => setTimeout(ok, 300));
    const st = await fetch(`http://127.0.0.1:${v.port}/api/state`).then((x) => x.json());
    const pet = JSON.stringify(st);
    assert.match(pet, /Read README\.md/);
    assert.match(pet, /opencode/);
  } finally { if (before === undefined) delete process.env.PET_VILLAGE_PORT; else process.env.PET_VILLAGE_PORT = before; await v.close(); }
  assert.match(cli("doctor").stdout, /OpenCode connected/);
  assert.equal(cli("uninstall", "--opencode").status, 0);
  assert.ok(!fs.existsSync(file));
  fs.writeFileSync(file, "// someone else's plugin\n");
  assert.notEqual(cli("install", "--opencode").status, 0, "a file that is not ours is left alone");
  assert.equal(fs.readFileSync(file, "utf8"), "// someone else's plugin\n");
});

test("Qwen Code 0.31 hook input (copied from a real offline run): one task from start to done", () => {
  const s = "8198bd70-1a07-4dc1-a99c-c5b022c2aa5e", base = { session_id: s, cwd: "/w/tiny-shop", permission_mode: "auto", transcript_path: "/x.jsonl" };
  const run = [
    { hook_event_name: "SessionStart", source: "startup", model: "fake-model" },
    { hook_event_name: "Notification", message: "Successfully authenticated with openai", notification_type: "auth_success", title: "Authentication successful" },
    { hook_event_name: "UserPromptSubmit", prompt_id: `${s}########0`, prompt: "What files are here?", submitted_prompt: "What files are here?" },
    { hook_event_name: "PreToolUse", tool_name: "glob", tool_input: { pattern: "*" }, tool_use_id: "toolu_1", tool_call_id: "call_1" },
    { hook_event_name: "PostToolUse", tool_name: "glob", tool_input: { pattern: "*" }, tool_response: "{'llmContent': 'Found 1 file(s)'}", tool_use_id: "toolu_1", tool_call_id: "call_1", duration_ms: 29 },
    { hook_event_name: "Stop", stop_hook_active: false, last_assistant_message: "All done: I looked at the files.", context_usage: 0.006, context_limit: 200000, input_tokens: 1200 },
  ].map((h) => fromClaudeHook({ ...base, ...h }, "qwen"));
  assert.deepEqual(run.map((e) => e && [e.type, e.label, e.project]), [["start", "", "tiny-shop"], null, ["prompt", "", "tiny-shop"], ["activity", "Search code", "tiny-shop"], ["activity", "Search code", "tiny-shop"], ["done", "", "tiny-shop"]]);
  assert.doesNotMatch(JSON.stringify(run), /files are here|All done/, "no prompt or answer text");
});

test("OpenCode 1.19.6 plugin messages (copied from a real offline run): start, prompt, tool, permission, done", () => {
  const s = "ses_d62490faeffe4lbF3xSlas58Nx", dir = "/w/blog", state = { helpers: new Map() };
  const ev = (type, properties) => fromOpenCode("event", { id: "evt_1", type, properties }, dir, state);
  const run = [
    ev("session.created", { sessionID: s, info: { id: s, slug: "happy-harbor", version: "1.19.6", projectID: "global", directory: dir, title: "New session" } }),
    fromOpenCode("chat.message", { sessionID: s }, dir, state),
    ev("session.status", { sessionID: s, status: { type: "busy" } }),
    ev("catalog.updated", {}),
    fromOpenCode("tool", { tool: "bash", sessionID: s, callID: "call_1", args: { command: "ls", description: "List files" } }, dir, state),
    ev("permission.asked", { id: "per_1", sessionID: s, permission: "bash", patterns: ["ls"], metadata: { command: "ls" }, always: ["ls *"], tool: { messageID: "msg_1", callID: "call_1" } }),
    ev("permission.replied", { sessionID: s, requestID: "per_1", reply: "reject" }),
    ev("session.status", { sessionID: s, status: { type: "idle" } }),
    ev("session.idle", { sessionID: s }),
  ];
  assert.deepEqual(run.filter(Boolean).map((e) => [e.agent, e.session, e.project, e.type, e.label]), [
    ["opencode", s, "blog", "start", ""], ["opencode", s, "blog", "prompt", ""], ["opencode", s, "blog", "activity", "Run ls"],
    ["opencode", s, "blog", "needs", "Waiting for your OK"], ["opencode", s, "blog", "activity", "Working"], ["opencode", s, "blog", "done", ""],
  ]);
});

test("Copilot CLI 1.0.129 hook input (copied from a real offline run): one task, and the permission names the command", () => {
  const s = "862a3aac-4675-4d9c-b9bf-19f2ec9f75e4", cwd = "/w/notes", at = { sessionId: s, timestamp: 1797942420812, cwd };
  const run = [
    ["sessionStart", { ...at, source: "new", initialPrompt: "What files are here?" }],
    ["userPromptSubmitted", { ...at, prompt: "What files are here?" }],
    ["preToolUse", { ...at, toolCallId: "call_1", toolName: "bash", toolArgs: { command: "ls", description: "List files" } }],
    ["permissionRequest", { hookName: "permissionRequest", ...at, toolName: "bash", toolInput: { command: "ls" }, permissionSuggestions: [] }],
    ["postToolUse", { ...at, toolCallId: "call_1", toolName: "bash", toolArgs: { command: "ls", description: "List files" }, toolResult: { resultType: "success", textResultForLlm: "a.txt" } }],
    ["agentStop", { ...at, transcriptPath: "/x/events.jsonl", stopReason: "end_turn", stop_hook_active: false }],
    ["sessionEnd", { ...at, reason: "complete" }],
  ].map(([event, h]) => fromCopilotHook(h, event));
  assert.deepEqual(run.map((e) => [e.session, e.project, e.type, e.label]), [
    [s, "notes", "start", ""], [s, "notes", "prompt", ""], [s, "notes", "activity", "Run ls"], [s, "notes", "needs", "Allow: Run ls"],
    [s, "notes", "activity", "Run ls"], [s, "notes", "done", ""], [s, "notes", "end", ""],
  ]);
  assert.doesNotMatch(JSON.stringify(run), /files are here|a\.txt/, "no prompt or output text");
});

test("Codex 0.179.0 hook input (copied from a real offline run): one task from start to end", () => {
  const s = "01a29dbb-80b4-7061-90b9-bc0771c70c0d", t = "01a29dbb-80bf-7572-ba9f-335ddec4e18d";
  const base = { session_id: s, transcript_path: "/x/rollout.jsonl", cwd: "/w/game", model: "fake-model", permission_mode: "default" };
  const run = [
    { hook_event_name: "SessionStart", source: "startup" },
    { hook_event_name: "UserPromptSubmit", turn_id: t, prompt: "What files are here?" },
    { hook_event_name: "PreToolUse", turn_id: t, tool_name: "Bash", tool_input: { command: "ls" }, tool_use_id: "call_1" },
    { hook_event_name: "PostToolUse", turn_id: t, tool_name: "Bash", tool_input: { command: "ls" }, tool_response: "main.lua\n", tool_use_id: "call_1" },
    { hook_event_name: "Stop", turn_id: t, stop_hook_active: false, last_assistant_message: "All done: I looked at the files." },
    { hook_event_name: "SessionEnd", reason: "other" },
  ].map((h) => fromClaudeHook({ ...base, ...h }, "codex"));
  assert.deepEqual(run.map((e) => e && [e.agent, e.type, e.label, e.project]), [["codex", "start", "", "game"], ["codex", "prompt", "", "game"], ["codex", "activity", "Run ls", "game"], ["codex", "activity", "Run ls", "game"], ["codex", "done", "", "game"], ["codex", "end", "", "game"]]);
  assert.doesNotMatch(JSON.stringify(run), /files are here|main\.lua|All done/, "no prompt, output or answer text");
});

test("Factory Droid 1.39.0 hook input (copied from a real offline run): one task from start to end", () => {
  const s = "5e16a080-c48f-4543-8907-8f89379dbca1", base = { session_id: s, transcript_path: "/x/s.jsonl", cwd: "/w/shop", permission_mode: "auto-low" };
  const ls = { command: "ls", riskLevel: "low", riskLevelReason: "Only lists files" };
  const run = [
    { hook_event_name: "SessionStart", source: "startup", CLAUDE_ENV_FILE: "/x/env.sh" },
    { hook_event_name: "UserPromptSubmit", message_id: "m1", prompt: "List the files", has_images: false },
    { hook_event_name: "PreToolUse", tool_name: "Execute", tool_input: ls },
    { hook_event_name: "PostToolUse", tool_name: "Execute", tool_input: ls, tool_response: "cart.ts\n\n\n[Process exited with code 0]" },
    { hook_event_name: "Stop", message_id: "m2", stop_hook_active: false, tool_execution_count: 1, elapsed_time: 237, session_kind: "user" },
    { hook_event_name: "SessionEnd", message_id: "m2", reason: "other", session_duration_ms: 439, message_count: 9 },
  ].map((h) => fromClaudeHook({ ...base, ...h }, "droid"));
  assert.deepEqual(run.map((e) => e && [e.agent, e.type, e.label, e.project]), [["droid", "start", "", "shop"], ["droid", "prompt", "", "shop"], ["droid", "activity", "Run ls", "shop"], ["droid", "activity", "Run ls", "shop"], ["droid", "done", "", "shop"], ["droid", "end", "", "shop"]]);
  assert.doesNotMatch(JSON.stringify(run), /List the files|cart\.ts/, "no prompt or output text");
});
