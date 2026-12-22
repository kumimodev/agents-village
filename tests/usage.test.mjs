import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { claudeRecords, codexRecords, codexLimit, createUsage, ampRecords, gooseRows, crushRows } from "../agents/usage.mjs";
import { demoUsage } from "../src/demo_usage.js";

// Every reader also has a default folder in the home folder: point them all at an empty one, so agents
// installed on the machine running the tests never change the results.
const EMPTY_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "pv-empty-home-"));
for (const k of ["HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "XDG_DATA_HOME", "XDG_CONFIG_HOME"]) process.env[k] = EMPTY_HOME;
for (const k of ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "GEMINI_CLI_HOME", "OPENCODE_DATA_DIR", "COPILOT_HOME", "QWEN_DATA_DIR", "AMP_DATA_DIR", "KIMI_SHARE_DIR", "GOOSE_PATH_ROOT", "CRUSH_GLOBAL_DATA", "GROK_HOME", "FACTORY_DIR", "VIBE_HOME", "PET_VILLAGE_HOME"]) delete process.env[k];
test.after(() => fs.rmSync(EMPTY_HOME, { recursive: true, force: true }));

const NOW = new Date(2026, 11, 22, 15).getTime(), iso = (h) => new Date(2026, 11, 22, h).toISOString();
const claudeLine = (id, h, out = 10, model = "claude-opus-5-5") => JSON.stringify({ type: "assistant", timestamp: iso(h), requestId: `r${id}`, message: { id: `m${id}`, model, content: [{ type: "text", text: "secret answer" }], usage: { input_tokens: 5, output_tokens: out, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000 } } });

test("Claude Code logs: one count per answer, all token kinds, by day and model", () => {
  const r = claudeRecords([claudeLine(1, 9), claudeLine(1, 9), claudeLine(2, 10, 20, "claude-haiku-5-5"), '{"type":"user","message":{"content":"hi"}}', "not json"].join("\n"));
  assert.equal(Object.keys(r).length, 2, "an answer written twice counts once");
  assert.deepEqual(Object.values(r).map((x) => [x.model, x.tokens, x.output]), [["claude-opus-5-5", 1115, 10], ["claude-haiku-5-5", 1125, 20]]);
  assert.doesNotMatch(JSON.stringify(r), /secret/, "no text is kept");
});

const ev = (h, payload, type = "event_msg") => JSON.stringify({ timestamp: iso(h), type, payload });
test("Codex logs: running totals become per-day amounts, newest plan limits win, newer per-request format preferred", () => {
  const old = [ev(8, { model: "gpt-5.5-codex", cwd: "/x" }, "turn_context"),
    ev(9, { type: "token_count", info: { total_token_usage: { total_tokens: 1000, output_tokens: 100 } }, rate_limits: { primary: { used_percent: 10, window_minutes: 300, resets_at: 1797912600 }, secondary: { used_percent: 30, window_minutes: 10080, resets_at: 1798142400 } } }),
    ev(10, { type: "token_count", info: { total_token_usage: { total_tokens: 1000, output_tokens: 100 } } }),
    ev(11, { type: "token_count", info: { total_token_usage: { total_tokens: 1600, output_tokens: 150 } }, rate_limits: { primary: { used_percent: 12.4, window_minutes: 300, resets_at: 1797912600 } } })].join("\n");
  const a = codexRecords(old);
  assert.deepEqual(a.records.map((r) => [r.model, r.tokens, r.output]), [["gpt-5.5-codex", 1000, 100], ["gpt-5.5-codex", 600, 50]]);
  assert.deepEqual(codexLimit(a.limits.primary), { label: "5-hour", used: 12, resets_at: 1797912600000 });
  assert.equal(codexLimit({ used_percent: 30, window_minutes: 10080 }).label, "Week");
  const b = codexRecords(old + "\n" + ev(12, { model: "gpt-5.6", usage: { total_tokens: 70, output_tokens: 7, reasoning_output_tokens: 3 } }, "token_usage_record"));
  assert.deepEqual(b.records.map((r) => [r.model, r.tokens, r.output]), [["gpt-5.6", 70, 10]], "no double counting when both formats are present");
});

test("usage scan: reads only new lines of growing files, keeps half-written lines for later, takes Claude plan limits", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "pv-usage-")), cdir = path.join(home, "claude", "proj"), xdir = path.join(home, "codex", "2026", "12", "22");
  fs.mkdirSync(cdir, { recursive: true }); fs.mkdirSync(xdir, { recursive: true });
  const cf = path.join(cdir, "s.jsonl");
  fs.writeFileSync(cf, claudeLine(1, 9) + "\n" + claudeLine(2, 10).slice(0, 40));          // the second line is still being written
  const lim = path.join(home, "limits.json"), u = createUsage({ qwenDir: path.join(home, "none-q"), vscodeDirs: [], claudeDir: path.join(home, "claude"), codexDir: path.join(home, "codex"), limitsFile: lim });
  let s = await u.scan(Date.now());
  assert.equal(s.providers.length, 1);
  assert.equal(s.providers[0].week.tokens, 1115);
  fs.appendFileSync(cf, claudeLine(2, 10).slice(40) + "\n");
  s = await u.scan(Date.now());
  assert.equal(s.providers[0].week.tokens, 2230, "the finished line is counted, the first one not twice");
  assert.match(s.providers[0].limits_hint, /status line/);
  u.claudeStatus({ five_hour: { used_percentage: 46, resets_at: Math.floor(Date.now() / 1000) + 3600 }, seven_day: { used_percentage: 71 } });
  fs.writeFileSync(path.join(xdir, "rollout-a.jsonl"), ev(9, { type: "token_count", info: { total_token_usage: { total_tokens: 500, output_tokens: 50 } }, rate_limits: { primary: { used_percent: 5, window_minutes: 300 } } }) + "\n");
  s = await u.scan(Date.now());
  assert.deepEqual(s.providers.map((p) => p.id), ["claude", "codex"]);
  assert.deepEqual(s.providers[0].limits.map((l) => [l.label, l.used]), [["5-hour", 46], ["Week", 71]]);
  assert.deepEqual(s.providers[1].limits.map((l) => [l.label, l.used]), [["5-hour", 5]]);
  const later = createUsage({ qwenDir: path.join(home, "none-q"), vscodeDirs: [], claudeDir: path.join(home, "claude"), codexDir: path.join(home, "codex"), limitsFile: lim });
  assert.deepEqual((await later.scan(Date.now())).providers[0].limits.map((l) => l.used), [46, 71], "limits survive a restart");
});

test("demo usage has the same shape", () => {
  const d = demoUsage(NOW);
  assert.equal(d.days.length, 7);
  assert.ok(d.providers.length >= 4 && d.providers.slice(0, 2).every((p) => p.limits.length));
  for (const p of d.providers) assert.ok(p.days.length === 7 && p.today.tokens > 0 && p.week.tokens >= p.today.tokens);
});

test("Gemini CLI: both file layouts, cached tokens not counted twice, only answers count", async () => {
  const { geminiRecords } = await import("../agents/usage.mjs");
  const msg = (id, h) => ({ id, timestamp: iso(h), type: "gemini", model: "gemini-3-pro", content: "secret", tokens: { input: 64754, output: 509, cached: 58371, thoughts: 20, tool: 0, total: 65283 } });
  const json = JSON.stringify({ sessionId: "s1", messages: [{ id: "u", type: "user", content: "hi", timestamp: iso(9) }, msg("a", 9)] });
  assert.deepEqual(Object.values(geminiRecords(json)).map((r) => [r.model, r.tokens, r.output]), [["gemini-3-pro", 65283, 529]]);
  const jsonl = [JSON.stringify({ sessionId: "s2", startTime: iso(8) }), JSON.stringify(msg("a", 10)), JSON.stringify(msg("b", 11)), '{"id":"c","typ'].join("\n");
  const r = geminiRecords(jsonl);
  assert.deepEqual(Object.keys(r), ["s2:a", "s2:b"]);
  assert.doesNotMatch(JSON.stringify(r), /secret/);
});

test("OpenCode: message files and the database both count, once each", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "pv-oc-")), oc = path.join(home, "opencode"), mdir = path.join(oc, "storage", "message", "ses_1");
  fs.mkdirSync(mdir, { recursive: true });
  const m = (id, extra = {}) => ({ id, sessionID: "ses_1", role: "assistant", modelID: "kimi-k2", providerID: "x", time: { created: Date.now() - 3600e3 }, tokens: { input: 100, output: 20, reasoning: 5, cache: { read: 1000, write: 50 } }, cost: 0, ...extra });
  fs.writeFileSync(path.join(mdir, "msg_a.json"), JSON.stringify(m("msg_a")));
  fs.writeFileSync(path.join(mdir, "msg_u.json"), JSON.stringify({ id: "msg_u", sessionID: "ses_1", role: "user", time: { created: Date.now() } }));
  let sqlite = null;
  try { sqlite = await import("node:sqlite"); } catch { /* older Node */ }
  if (sqlite) {
    const db = new sqlite.DatabaseSync(path.join(oc, "opencode.db"));
    db.exec("CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT)");
    const ins = db.prepare("INSERT INTO message VALUES (?, ?, ?, ?)");
    ins.run("msg_a", "ses_1", Date.now() - 3600e3, JSON.stringify(m("msg_a")));                 // same message as the file
    ins.run("msg_b", "ses_1", Date.now() - 1800e3, JSON.stringify(m("msg_b", { time: undefined })));
    ins.run("msg_c", "ses_1", Math.floor(Date.now() / 1000) - 600, JSON.stringify(m("msg_c", { time: undefined })));   // seconds, not ms
    ins.run("msg_old", "ses_1", Date.now() - 30 * 86400e3, JSON.stringify(m("msg_old", { time: undefined })));
    db.close();
  }
  const u = createUsage({ qwenDir: path.join(home, "none-q"), vscodeDirs: [], claudeDir: path.join(home, "none"), codexDir: path.join(home, "none"), geminiDir: path.join(home, "none"), openCodeDir: oc, limitsFile: path.join(home, "l.json") });
  const p = (await u.scan(Date.now())).providers.find((x) => x.id === "opencode");
  assert.ok(p);
  assert.equal(p.week.tokens, sqlite ? 3525 : 1175, "file + database, each message once, old ones left out");
  assert.equal((await u.scan(Date.now())).providers.find((x) => x.id === "opencode").week.tokens, p.week.tokens, "same answer from the cache");
  assert.deepEqual(Object.keys(p.today.models), ["kimi-k2"]);
});

test("Copilot CLI: totals per model from the end of each session", async () => {
  const { feedCopilot } = await import("../agents/usage.mjs");
  const shut = JSON.stringify({ type: "session.shutdown", timestamp: iso(12), data: { sessionId: "c1", modelMetrics: {
    "claude-sonnet-4.5": { requests: { count: 7 }, usage: { inputTokens: 90000, outputTokens: 3000, reasoningTokens: 500, cacheReadTokens: 60000, cacheWriteTokens: 0 } },
    "copilot/gpt-5-mini": { usage: { inputTokens: 1000, outputTokens: 100, totalTokens: 1100 } } } } });
  const st = feedCopilot({}, [JSON.stringify({ type: "user.message", data: { content: "secret" } }), JSON.stringify({ type: "assistant.message", data: { outputTokens: 50 } }), shut].join("\n"));
  assert.deepEqual(st.records.map((r) => [r.model, r.tokens, r.output]), [["claude-sonnet-4.5", 93000, 3000], ["gpt-5-mini", 1100, 100]]);
  assert.doesNotMatch(JSON.stringify(st), /secret/);
});

test("review fixes: Codex keeps the week when a later reading has only the 5-hour window", () => {
  const ev2 = (h, rl) => JSON.stringify({ timestamp: iso(h), type: "event_msg", payload: { type: "token_count", info: null, rate_limits: rl } });
  const a = codexRecords([ev2(9, { primary: { used_percent: 10, window_minutes: 300 }, secondary: { used_percent: 30, window_minutes: 10080 } }), ev2(11, { primary: { used_percent: 12, window_minutes: 300 } })].join("\n"));
  assert.equal(a.limits.primary.used_percent, 12);
  assert.equal(a.limits.secondary.used_percent, 30);
});

test("review fixes: Claude lines without ids are all counted", () => {
  const line = (h) => JSON.stringify({ type: "assistant", timestamp: iso(h), message: { model: "m", usage: { input_tokens: 1, output_tokens: 1 } } });
  assert.equal(Object.keys(claudeRecords([line(9), line(10), line(11)].join("\n"))).length, 3);
});

test("review fixes: a Gemini JSON lines file with a single message counts", async () => {
  const { geminiRecords } = await import("../agents/usage.mjs");
  const one = JSON.stringify({ id: "a", sessionId: "s", timestamp: iso(9), type: "gemini", model: "g", tokens: { input: 10, output: 5, total: 15 } });
  assert.equal(Object.values(geminiRecords(one))[0]?.tokens, 15);
});

test("review fixes: plan windows whose reset time has passed are not shown", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "pv-exp-")), lim = path.join(home, "limits.json"), now = Date.now();
  fs.writeFileSync(lim, JSON.stringify({ at: now - 2 * 3600e3, windows: [{ label: "5-hour", used: 92, resets_at: now - 1800e3 }, { label: "Week", used: 40, resets_at: now + 86400e3 }] }));
  const u = createUsage({ qwenDir: path.join(home, "none-q"), vscodeDirs: [], claudeDir: path.join(home, "c"), codexDir: path.join(home, "x"), geminiDir: path.join(home, "g"), openCodeDir: path.join(home, "o"), copilotDir: path.join(home, "p"), limitsFile: lim });
  assert.deepEqual((await u.scan(now)).providers[0].limits.map((l) => [l.label, l.used]), [["Week", 40]]);
});

test("Cline family: api_req_started counts per task, newer copy of a task wins, no text kept", async () => {
  const { clineRecords, vscodeStorage } = await import("../agents/usage.mjs");
  const ts = new Date(2026, 11, 22, 10).getTime();
  const ui = JSON.stringify([
    { ts, type: "say", say: "text", text: "secret prompt" },
    { ts, type: "say", say: "api_req_started", text: JSON.stringify({ request: "secret", tokensIn: 10, tokensOut: 20, cacheReads: 300, cacheWrites: 40, cost: 0.01 }) },
    { ts, type: "say", say: "api_req_started", text: "{broken" },
    { ts: ts + 1, type: "say", say: "api_req_started", text: JSON.stringify({ tokensIn: 1, tokensOut: 2 }) }]);
  const r = clineRecords(ui, "t1", "roo");
  assert.deepEqual(Object.entries(r).map(([k, v]) => [k, v.model, v.tokens, v.output]), [["t1:1", "roo", 370, 20], ["t1:3", "roo", 3, 2]]);
  assert.doesNotMatch(JSON.stringify(r), /secret/);
  assert.deepEqual(clineRecords("not json", "t"), {});
  assert.equal(vscodeStorage("/h", "linux", {})[0], path.join("/h", ".config", "Code", "User", "globalStorage"));
  assert.equal(vscodeStorage("C:\\Users\\a", "win32", { APPDATA: "C:\\R" })[3], path.join("C:\\R", "Cursor", "User", "globalStorage"));

  const home = fs.mkdtempSync(path.join(os.tmpdir(), "pv-cline-"));
  const put = (editor, ext, task, data, ago) => {
    const d = path.join(home, editor, ext, "tasks", task); fs.mkdirSync(d, { recursive: true });
    const f = path.join(d, "ui_messages.json"); fs.writeFileSync(f, data);
    const t = new Date(NOW - ago); fs.utimesSync(f, t, t);
  };
  put("code", "saoudrizwan.claude-dev", "t1", ui, 3600e3);
  put("cursor", "saoudrizwan.claude-dev", "t1", JSON.stringify([JSON.parse(ui)[1]]), 60e3);     // newer copy: one request only
  put("code", "kilocode.kilo-code", "k1", ui, 3600e3);
  const u = createUsage({ claudeDir: path.join(home, "n"), codexDir: path.join(home, "n"), geminiDir: path.join(home, "n"), openCodeDir: path.join(home, "n"), copilotDir: path.join(home, "n"), qwenDir: path.join(home, "n"),
    vscodeDirs: [path.join(home, "code"), path.join(home, "cursor")], limitsFile: path.join(home, "l.json") });
  const s = await u.scan(NOW);
  assert.deepEqual(s.providers.map((p) => [p.id, p.name, p.week.tokens]), [["cline", "Cline", 370], ["kilo", "Kilo Code", 373]]);
  assert.ok(u.sources().some((x) => x.name === "Roo Code" && !x.found));
});

test("Qwen Code chats: usageMetadata per answer, repeated lines count once", async () => {
  const { feedQwen } = await import("../agents/usage.mjs");
  const line = (id, h) => JSON.stringify({ uuid: id, sessionId: "s", timestamp: iso(h), type: "assistant", model: "qwen3-coder-plus", message: { parts: [{ text: "secret" }] },
    usageMetadata: { promptTokenCount: 1000, cachedContentTokenCount: 800, candidatesTokenCount: 50, thoughtsTokenCount: 10, totalTokenCount: 1060 } });
  const st = feedQwen({}, [line("a", 9), line("a", 9), line("b", 10), JSON.stringify({ type: "user", message: "hi" }), "junk"].join("\n"));
  assert.deepEqual(Object.values(st.records).map((r) => [r.model, r.tokens, r.output]), [["qwen3-coder-plus", 1060, 60], ["qwen3-coder-plus", 1060, 60]]);
  assert.doesNotMatch(JSON.stringify(st), /secret/);
});

test("Gemini CLI 0.74 session file (shape copied from a real run): rewritten messages count once", async () => {
  const { geminiRecords } = await import("../agents/usage.mjs");
  const tok = { input: 1200, output: 30, cached: 0, thoughts: 0, tool: 0, total: 1230 };
  const lines = [
    { sessionId: "2d50", projectHash: "afe2", startTime: "2026-12-22T05:18:40.428Z", lastUpdated: "2026-12-22T05:18:40.428Z", kind: "main" },
    { id: "u1", timestamp: "2026-12-22T05:18:41.621Z", type: "user", content: [{ text: "secret prompt" }] },
    { $set: { lastUpdated: "2026-12-22T05:18:41.621Z" } },
    { id: "g1", timestamp: "2026-12-22T05:18:41.735Z", type: "gemini", content: "", thoughts: [], tokens: tok, model: "gemini-2.5-pro" },
    { id: "g1", timestamp: "2026-12-22T05:18:41.735Z", type: "gemini", content: "", thoughts: [], tokens: tok, model: "gemini-2.5-pro", toolCalls: [{ name: "read_file", args: { file_path: "secret.md" }, status: "scheduled" }] },
    { id: "g1", timestamp: "2026-12-22T05:18:41.735Z", type: "gemini", content: "", thoughts: [], tokens: tok, model: "gemini-2.5-pro", toolCalls: [{ name: "read_file", args: { file_path: "secret.md" }, status: "success" }] },
    { id: "u2", timestamp: "2026-12-22T05:18:41.906Z", type: "user", content: [{ functionResponse: { name: "read_file", response: { output: "secret" } } }] },
    { id: "g2", timestamp: "2026-12-22T05:18:41.914Z", type: "gemini", content: "secret answer", thoughts: [], tokens: tok, model: "gemini-2.5-pro" },
  ].map((o) => JSON.stringify(o)).join("\n") + "\n";
  const r = geminiRecords(lines);
  assert.deepEqual(Object.keys(r), ["2d50:g1", "2d50:g2"]);
  assert.equal(Object.values(r).reduce((a, x) => a + x.tokens, 0), 2460);
  assert.doesNotMatch(JSON.stringify(r), /secret/);
});

test("Cline family: OpenAI-style counts are not doubled, pretty files work, a 40 MB task is scanned quickly", async () => {
  const { clineRecords } = await import("../agents/usage.mjs");
  const ts = new Date(2026, 11, 22, 10).getTime(), req = (o) => ({ ts, type: "say", say: "api_req_started", text: JSON.stringify(o) });
  const r = clineRecords(JSON.stringify([req({ apiProtocol: "openai", tokensIn: 50000, tokensOut: 100, cacheReads: 40000, cacheWrites: 0 }), req({ apiProtocol: "anthropic", tokensIn: 10, tokensOut: 100, cacheReads: 40000, cacheWrites: 5 })]), "t");
  assert.deepEqual(Object.values(r).map((x) => x.tokens), [50100, 40115]);
  const sneaky = req({ request: 'user wrote "tokensIn":999999 and \\"tokensOut\\":5', tokensIn: 1, tokensOut: 2 });
  assert.deepEqual(Object.values(clineRecords(JSON.stringify([sneaky], null, 2), "t")).map((x) => x.tokens), [3], "text inside the request is not mistaken for counts");
  const big = [];
  for (let k = 0; k < 400; k++) big.push({ ts: ts + k, type: "say", say: "tool", text: "x".repeat(100000) }, req({ request: "y".repeat(1000), tokensIn: 1, tokensOut: 1 }));
  const text = JSON.stringify(big), t0 = performance.now(), many = clineRecords(text, "t");
  assert.equal(Object.keys(many).length, 400);
  assert.ok(text.length > 40e6 && performance.now() - t0 < 1500, `took ${Math.round(performance.now() - t0)} ms`);
});

test("Amp, Kimi CLI, Goose, Crush and OpenClaude: counted from their own files, nothing else kept", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "pv-more-")), at = (h) => new Date(2026, 11, 22, h).getTime();
  const put = (f, body) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); const s = new Date(NOW - 3600e3); fs.utimesSync(f, s, s); };
  // Amp: the ledger event points to the answer that holds the cache counts; a total beyond the parts is output
  put(path.join(home, "amp", "T-1.json"), JSON.stringify({ id: "T-1", messages: [{ role: "user", content: "secret" }, { role: "assistant", messageId: 7, usage: { cacheCreationInputTokens: 50, cacheReadInputTokens: 500 } }],
    usageLedger: { events: [{ id: "e1", timestamp: new Date(at(9)).toISOString(), model: "claude-sonnet-5-5", tokens: { input: 10, output: 20, total: 40 }, toMessageId: 7 }] } }));
  put(path.join(home, "amp", "T-2.json"), JSON.stringify({ id: "T-2", messages: [{ role: "assistant", messageId: 1, usage: { model: "gpt-5.5", inputTokens: 100, outputTokens: 5, timestamp: at(10) } }] }));
  // Kimi CLI: StatusUpdate lines, timestamp in seconds, model from config.toml
  put(path.join(home, "kimi", "config.toml"), 'default_model = "kimi-k2"\n');
  const st = (id, s) => JSON.stringify({ timestamp: at(11) / 1000 + s, message: { type: "StatusUpdate", payload: { message_id: id, token_usage: { input_other: 30, output: 7, input_cache_read: 300, input_cache_creation: 3 } } } });
  put(path.join(home, "kimi", "sessions", "abc", "s1", "wire.jsonl"), [JSON.stringify({ type: "metadata", protocol_version: "1" }), st("m1", 0), st("m1", 1), st("m2", 2), JSON.stringify({ timestamp: at(11) / 1000, message: { type: "TurnBegin", payload: { user_input: "secret" } } })].join("\n") + "\n");
  // OpenClaude: Claude Code's own log format
  put(path.join(home, "ocl", "proj", "s.jsonl"), claudeLine(1, 12) + "\n");
  let sqlite;
  try { sqlite = await import("node:sqlite"); } catch { /* old Node: Goose and Crush need SQLite */ }
  if (sqlite) {
    const goose = path.join(home, "goose.db"), g = new sqlite.DatabaseSync(goose);
    g.exec("CREATE TABLE sessions (id TEXT, updated_at TIMESTAMP, accumulated_total_tokens INTEGER, accumulated_output_tokens INTEGER); CREATE TABLE usage_ledger (id INTEGER PRIMARY KEY, session_id TEXT, created_timestamp INTEGER, model TEXT, input_tokens INTEGER, output_tokens INTEGER, total_tokens INTEGER, cache_read_tokens INTEGER, cache_write_tokens INTEGER)");
    g.prepare("INSERT INTO usage_ledger (session_id, created_timestamp, model, input_tokens, output_tokens, total_tokens) VALUES (?, ?, ?, ?, ?, ?)").run("s", Math.floor(at(13) / 1000), "gpt-5.5", 900, 100, 1000);
    g.prepare("INSERT INTO usage_ledger (session_id, created_timestamp, model, input_tokens, output_tokens, total_tokens) VALUES (?, ?, ?, ?, ?, ?)").run("s", Math.floor(at(13) / 1000) - 30 * 86400, "old", 1, 1, 2);
    g.close();
    const proj = path.join(home, "repo"), c = new sqlite.DatabaseSync((fs.mkdirSync(path.join(proj, ".crush"), { recursive: true }), path.join(proj, ".crush", "crush.db")));
    c.exec("CREATE TABLE sessions (id TEXT, parent_session_id TEXT, title TEXT, prompt_tokens INTEGER, completion_tokens INTEGER, cost REAL, updated_at INTEGER, created_at INTEGER); CREATE TABLE messages (id TEXT, session_id TEXT, role TEXT, parts TEXT, model TEXT, created_at INTEGER)");
    const s = Math.floor(at(14) / 1000);
    c.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, 0, ?, ?)").run("top", null, "secret title", 400, 40, s, s);
    c.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, 0, ?, ?)").run("child", "top", "t", 9, 9, s, s);
    for (const m of ["glm-5", "glm-5", "other"]) c.prepare("INSERT INTO messages VALUES ('x', 'top', 'assistant', '[]', ?, ?)").run(m, s);
    c.close();
    put(path.join(home, "crush", "projects.json"), JSON.stringify({ projects: [{ path: proj, data_dir: ".crush" }, { path: path.join(home, "gone") }] }));
  }
  const n = path.join(home, "none");
  const u = createUsage({ claudeDir: n, codexDir: n, geminiDir: n, openCodeDir: n, copilotDir: n, qwenDir: n, vscodeDirs: [], limitsFile: path.join(home, "l.json"),
    ampDir: path.join(home, "amp"), kimiDir: path.join(home, "kimi"), gooseDb: path.join(home, "goose.db"), crushData: path.join(home, "crush"), openClaudeDir: path.join(home, "ocl") });
  const r = await u.scan(NOW), by = Object.fromEntries(r.providers.map((p) => [p.id, p]));
  assert.deepEqual(by.amp.today.models, { "claude-sonnet-5-5": { tokens: 580, output: 20 }, "gpt-5.5": { tokens: 105, output: 5 } }, "Amp: 10+20+50+500 (total 40 < parts), and the answer's own usage without a ledger");
  assert.deepEqual(by.kimi.today.models, { "kimi-k2": { tokens: 680, output: 14 } }, "Kimi: two answers (m1 written twice counts once)");
  assert.equal(by.openclaude.today.tokens, 1115);
  if (sqlite) {
    assert.deepEqual(by.goose.today.models, { "gpt-5.5": { tokens: 1000, output: 100 } }, "Goose: ledger rows of this week only");
    assert.deepEqual(by.crush.today.models, { "glm-5": { tokens: 440, output: 40 } }, "Crush: top-level sessions, most used model; a missing project is skipped");
  }
  assert.doesNotMatch(JSON.stringify(r), /secret/);
  assert.ok(u.sources().some((s) => s.name === "Goose"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
});

test("review fixes: odd Amp, Goose and Crush data is counted right or skipped, never breaks the scan", async (t) => {
  const at = new Date(2026, 11, 22, 9).getTime();
  const ev = (id) => ({ id, timestamp: at, model: "m", tokens: { input: 1, output: 1 }, toMessageId: 5 });
  const a = ampRecords(JSON.stringify({ messages: [{ messageId: 5, usage: { cacheReadInputTokens: 100 } }], usageLedger: { events: [ev("a"), ev("b")] } }), "/x/T.json");
  assert.deepEqual(Object.values(a).map((r) => r.tokens), [102, 2], "one answer's cache counts once");
  assert.ok(Object.keys(a)[0].startsWith("/x/T.json:"), "a thread without an id is keyed by its file");
  let sqlite;
  try { sqlite = await import("node:sqlite"); } catch { return; }
  const g = new sqlite.DatabaseSync(":memory:");
  g.exec("CREATE TABLE usage_ledger (id INTEGER PRIMARY KEY, session_id TEXT, created_timestamp INTEGER, model TEXT, input_tokens INTEGER, output_tokens INTEGER, total_tokens INTEGER)");
  g.prepare("INSERT INTO usage_ledger (created_timestamp, model, total_tokens) VALUES (?, 'new', 10), (?, 'old', 20)").run(at, at - 30 * 86400e3);
  assert.deepEqual(Object.values(gooseRows(g, NOW)).map((r) => r.model), ["new"], "millisecond times: only this week");
  const g2 = new sqlite.DatabaseSync(":memory:");
  g2.exec("CREATE TABLE sessions (id TEXT, updated_at TIMESTAMP, accumulated_total_tokens INTEGER, accumulated_output_tokens INTEGER)");
  g2.prepare("INSERT INTO sessions VALUES ('s', ?, 50, 5)").run("2026-12-22 03:00:00-05:00");
  assert.equal(Object.values(gooseRows(g2, NOW))[0]?.tokens, 50, "a time with a negative offset still parses");
  const c = new sqlite.DatabaseSync(":memory:");
  c.exec("CREATE TABLE sessions (id TEXT, parent_session_id TEXT, prompt_tokens INTEGER, completion_tokens INTEGER, updated_at INTEGER)");
  c.prepare("INSERT INTO sessions VALUES ('s', NULL, 7, 3, ?)").run(at);
  const cr = Object.values(crushRows(c, NOW));
  assert.equal(cr.length, 1); assert.equal(cr[0].tokens, 10, "millisecond times work too");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "pv-odd-")), n = path.join(home, "none");
  fs.mkdirSync(path.join(home, "crush")); fs.writeFileSync(path.join(home, "crush", "projects.json"), JSON.stringify({ projects: [{ path: 123 }, { path: home, data_dir: 5 }] }));
  const u = createUsage({ claudeDir: n, codexDir: n, geminiDir: n, openCodeDir: n, copilotDir: n, qwenDir: n, vscodeDirs: [], ampDir: n, kimiDir: n, gooseDb: path.join(n, "g.db"), crushData: path.join(home, "crush"), openClaudeDir: n, limitsFile: path.join(home, "l.json") });
  assert.deepEqual((await u.scan(NOW)).providers, []);
  fs.writeFileSync(path.join(home, "crush", "projects.json"), JSON.stringify({ projects: {} }));
  assert.deepEqual((await u.scan(NOW)).providers, []);
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
});

test("Grok Build, Droid, Mistral Vibe and Zed: per turn where the tool keeps it, else per session", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "pv-four-")), at = (h) => new Date(2026, 11, 22, h).getTime();
  const put = (f, body) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); const s = new Date(at(14)); fs.utimesSync(f, s, s); };
  const turn = (id, h) => ({ turnId: id, endedAt: new Date(at(h)).toISOString(), primaryModelId: "grok-5", inputTokens: 1000, outputTokens: 50, cachedReadTokens: 800, reasoningTokens: 20 });
  put(path.join(home, "grok", "agent-host", "sessions", "u1", "usage.json"), JSON.stringify({ turns: [turn("t1", 9), turn("t2", 10)] }));
  put(path.join(home, "grok", "sessions", "%2Fx", "u1", "usage.json"), JSON.stringify({ turns: [turn("t2", 10)] }));
  put(path.join(home, "droid", "proj", "s1.settings.json"), JSON.stringify({ model: "custom:glm-5", tokenUsage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 300, cacheCreationTokens: 5, thinkingTokens: 10 } }));
  put(path.join(home, "droid", "proj", "s1.jsonl"), '{"type":"message","message":{"content":"secret"}}\n');
  put(path.join(home, "vibe", "s-1", "meta.json"), JSON.stringify({ session_id: "s-1", start_time: new Date(at(8)).toISOString(), end_time: new Date(at(11)).toISOString(), title: "secret", stats: { session_prompt_tokens: 700, session_completion_tokens: 70 }, config: { active_model: "devstral-2" } }));
  let sqlite;
  try { sqlite = await import("node:sqlite"); } catch { /* old Node */ }
  const zedFile = path.join(home, "threads.db"), zedOk = Boolean(sqlite && (await import("node:zlib")).zstdCompressSync);
  if (zedOk) {
    const z = (await import("node:zlib")).zstdCompressSync, db = new sqlite.DatabaseSync(zedFile);
    db.exec("CREATE TABLE threads (id TEXT PRIMARY KEY, summary TEXT, updated_at TEXT, data_type TEXT, data BLOB)");
    const thread = (u) => JSON.stringify({ title: "secret", messages: [], cumulative_token_usage: u, model: { provider: "anthropic", model: "claude-sonnet-5-5" } });
    db.prepare("INSERT INTO threads VALUES (?, 's', ?, 'zstd', ?)").run("a", new Date(at(12)).toISOString(), z(Buffer.from(thread({ input_tokens: 40, output_tokens: 4, cache_read_input_tokens: 400 }))));
    db.prepare("INSERT INTO threads VALUES (?, 's', ?, 'json', ?)").run("b", new Date(at(13)).toISOString(), Buffer.from(thread({ input_tokens: 6 })));
    db.prepare("INSERT INTO threads VALUES (?, 's', ?, 'json', ?)").run("old", new Date(at(13) - 30 * 86400e3).toISOString(), Buffer.from(thread({ input_tokens: 9 })));
    db.close();
  }
  const n = path.join(home, "none");
  const u = createUsage({ claudeDir: n, codexDir: n, geminiDir: n, openCodeDir: n, copilotDir: n, qwenDir: n, vscodeDirs: [], ampDir: n, kimiDir: n, gooseDb: path.join(n, "g"), crushData: n, openClaudeDir: n,
    grokDir: path.join(home, "grok"), droidDir: path.join(home, "droid"), vibeDir: path.join(home, "vibe"), zedDb: zedFile, limitsFile: path.join(home, "l.json") });
  const r = await u.scan(NOW), by = Object.fromEntries(r.providers.map((p) => [p.id, p]));
  assert.deepEqual(by.grok.today.models, { "grok-5": { tokens: 2100, output: 100 } }, "Grok: cache is inside inputTokens; a turn found in two files counts once");
  assert.deepEqual(by.droid.today.models, { "glm-5": { tokens: 435, output: 30 } });
  assert.deepEqual(by.vibe.today.models, { "devstral-2": { tokens: 770, output: 70 } });
  if (zedOk) assert.deepEqual(by.zed.today.models, { "claude-sonnet-5-5": { tokens: 450, output: 4 } }, "Zed: packed and plain threads of this week");
  assert.doesNotMatch(JSON.stringify(r), /secret/);
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
});

test("review fixes: a running total rewritten with the same length is read again; an open Vibe session counts on its last day", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "pv-stale-")), n = path.join(home, "none");
  const yesterday = new Date(NOW - 86400e3), today = new Date(NOW - 3600e3);
  const f = path.join(home, "droid", "p", "s.settings.json"), v = path.join(home, "vibe", "s", "meta.json");
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.mkdirSync(path.dirname(v), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ model: "m", tokenUsage: { inputTokens: 12345 } })); fs.utimesSync(f, yesterday, yesterday);
  fs.writeFileSync(v, JSON.stringify({ start_time: yesterday.toISOString(), end_time: null, stats: { session_prompt_tokens: 50 } })); fs.utimesSync(v, today, today);
  const u = createUsage({ claudeDir: n, codexDir: n, geminiDir: n, openCodeDir: n, copilotDir: n, qwenDir: n, vscodeDirs: [], ampDir: n, kimiDir: n, gooseDb: path.join(n, "g"), crushData: n, openClaudeDir: n,
    grokDir: n, droidDir: path.join(home, "droid"), vibeDir: path.join(home, "vibe"), zedDb: path.join(n, "z"), limitsFile: path.join(home, "l.json") });
  let by = Object.fromEntries((await u.scan(NOW)).providers.map((p) => [p.id, p]));
  assert.equal(by.droid.today.tokens, 0); assert.equal(by.droid.week.tokens, 12345);
  assert.equal(by.vibe.today.tokens, 50, "no end time yet: the file's time, not the start");
  fs.writeFileSync(f, JSON.stringify({ model: "m", tokenUsage: { inputTokens: 12399 } })); fs.utimesSync(f, today, today);
  by = Object.fromEntries((await u.scan(NOW)).providers.map((p) => [p.id, p]));
  assert.equal(by.droid.today.tokens, 12399, "same size, newer time: read again and moved to today");
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
});
