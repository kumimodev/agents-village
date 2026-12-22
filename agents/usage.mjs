// Usage viewer: plan limits and tokens per provider, read only from files on this computer.
//   Claude Code: token counts from its session logs (~/.claude/projects/**/*.jsonl), plan limits from the status line.
//   Codex CLI:   token counts and plan limits from its session logs (~/.codex/sessions/**/rollout-*.jsonl).
//   Also Gemini CLI, OpenCode, Copilot CLI, Qwen Code, Amp, Kimi CLI, Goose, Crush, OpenClaude, Grok Build, Droid, Mistral Vibe, Zed,
//   and the Cline, Roo Code and Kilo Code editor extensions.
// Only numbers are kept (model, tokens, time, limits). Nothing from those files is stored or sent anywhere.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { dayKey, lastDays } from "../src/agent_village.js";

const WEEK = 8 * 86400e3;          // a little more than 7 days, so the oldest day is complete

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const add = (day, model, tokens, output) => {
  const m = ((day.models ||= {})[model] ||= { tokens: 0, output: 0 });
  m.tokens += tokens; m.output += output; day.tokens = (day.tokens || 0) + tokens; day.output = (day.output || 0) + output;
};

/** Claude Code log lines -> state.records { id: { day, model, tokens, output } }: one entry per answer, however often it was written. */
export function feedClaude(state, text) {
  const out = (state.records ||= {});
  for (const line of text.split("\n")) {
    if (!line.includes('"usage"')) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    const m = o?.message, u = m?.usage;
    if (!u || !o.timestamp) continue;
    const tokens = num(u.input_tokens) + num(u.output_tokens) + num(u.cache_creation_input_tokens) + num(u.cache_read_input_tokens);
    if (!tokens) continue;
    const key = m.id || o.requestId ? `${m.id || ""}:${o.requestId || ""}` : `line:${o.uuid || `${o.timestamp}:${tokens}:${Object.keys(out).length}`}`;
    out[key] = { day: dayKey(Date.parse(o.timestamp)), model: String(m.model || "unknown").slice(0, 40), tokens, output: num(u.output_tokens) };
  }
  return state;
}
export const claudeRecords = (text) => feedClaude({}, text).records;

/** Codex rollout lines -> state { perRequest, fromTotals, limits }. Reads both log formats. */
export function feedCodex(state, text) {
  state.perRequest ||= []; state.fromTotals ||= []; state.model ||= "codex";
  for (const line of text.split("\n")) {
    if (!line.includes('"turn_context"') && !line.includes('"token_count"') && !line.includes('"token_usage_record"')) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    const p = o?.payload, at = Date.parse(o?.timestamp);
    if (!p || !Number.isFinite(at)) continue;
    if (o.type === "turn_context" && p.model) state.model = String(p.model).slice(0, 40);
    else if (o.type === "token_usage_record" && p.usage) {
      state.perRequest.push({ day: dayKey(at), model: String(p.model || state.model).slice(0, 40), tokens: num(p.usage.total_tokens), output: num(p.usage.output_tokens) + num(p.usage.reasoning_output_tokens) });
    } else if (o.type === "event_msg" && p.type === "token_count") {
      const t = p.info?.total_token_usage;
      if (t) {     // a running total for the session: count what was added since the last one
        const now = { tokens: num(t.total_tokens), output: num(t.output_tokens) + num(t.reasoning_output_tokens) }, was = state.lastTotal || { tokens: 0, output: 0 };
        if (now.tokens > was.tokens) state.fromTotals.push({ day: dayKey(at), model: state.model, tokens: now.tokens - was.tokens, output: Math.max(0, now.output - was.output) });
        state.lastTotal = now;
      }
      const r = p.rate_limits;
      if (r && at >= (state.limits?.at || 0)) state.limits = { at, primary: r.primary || state.limits?.primary || null, secondary: r.secondary || state.limits?.secondary || null };
    }
  }
  return state;
}
export function codexRecords(text) {
  const st = feedCodex({}, text);
  return { records: st.perRequest.length ? st.perRequest : st.fromTotals, limits: st.limits || null };
}

/** Gemini CLI session file (one JSON document in older versions, JSON lines in newer ones) -> { id: record }.
    tokens.input already includes tokens.cached, so the total is input + output + thoughts + tool. */
export function geminiRecords(text) {
  const out = {};
  let msgs = [], session = "";
  try {
    const doc = JSON.parse(text);
    msgs = Array.isArray(doc) ? doc : Array.isArray(doc?.messages) ? doc.messages : [doc];   // [doc]: a JSON lines file with one line so far
    session = doc?.sessionId || "";
  } catch {
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        const o = JSON.parse(line);
        if (o?.sessionId && !o.type) session = o.sessionId;
        if (Array.isArray(o?.messages)) msgs.push(...o.messages); else msgs.push(o);
      } catch { /* half-written line */ }
    }
  }
  msgs.forEach((m, i) => {
    const t = m?.tokens, at = Date.parse(m?.timestamp);
    if (!t || m.type !== "gemini" || !Number.isFinite(at)) return;
    const tokens = num(t.total) || num(t.input) + num(t.output) + num(t.thoughts) + num(t.tool);
    if (tokens) out[`${m.sessionId || session}:${m.id || i}`] = { day: dayKey(at), model: String(m.model || "gemini").slice(0, 40), tokens, output: num(t.output) + num(t.thoughts) };
  });
  return out;
}

/** One OpenCode message (a JSON file, or a row's JSON in its database) -> record, for assistant messages with tokens. */
export function openCodeRecord(o) {
  const t = o?.tokens, at = num(o?.time?.created) || num(o?.time_created) || Date.parse(o?.timestamp || "");
  if (!t || (o.role && o.role !== "assistant") || !Number.isFinite(at) || !at) return null;
  const tokens = num(t.input) + num(t.output) + num(t.reasoning) + num(t.cache?.read) + num(t.cache?.write);
  if (!tokens) return null;
  return { day: dayKey(at), model: String(o.modelID || o.model?.id || o.model || "opencode").slice(0, 40), tokens, output: num(t.output) + num(t.reasoning) };
}

/** GitHub Copilot CLI events.jsonl -> state.records: the exact totals per model that a session writes when it ends
    (session.shutdown, data.modelMetrics). inputTokens already includes cache reads and writes. */
export function feedCopilot(state, text) {
  state.records ||= [];
  for (const line of text.split("\n")) {
    if (!line.includes('"session.shutdown"')) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    const at = Date.parse(o?.timestamp), mm = o?.data?.modelMetrics;
    if (o?.type !== "session.shutdown" || !mm || typeof mm !== "object" || !Number.isFinite(at)) continue;
    for (const [model, m] of Object.entries(mm)) {
      const u = m?.usage || {}, tokens = num(u.totalTokens) || num(u.inputTokens) + num(u.outputTokens);
      if (tokens) state.records.push({ day: dayKey(at), model: String(model).split("/").pop().slice(0, 40), tokens, output: num(u.outputTokens) });
    }
  }
  return state;
}

/** Cline, Roo Code, Kilo Code (VS Code extensions): a task's ui_messages.json -> { taskId:index: record }.
    Each "api_req_started" message carries its counts as a JSON string in "text": tokensIn, tokensOut, cacheReads, cacheWrites; ts is in ms.
    With apiProtocol "openai" tokensIn already includes the cached part, so cache reads are not added again.
    These files hold every tool output of a task and can reach tens of MB, so they are scanned, not parsed:
    a raw "ts": or "say": can only be a message's own field, because inside "text" every quote is escaped. */
export function clineRecords(text, task, model = "cline") {
  const out = {}, MARK = /"say"\s*:\s*"api_req_started"/g, TS = /"ts"\s*:\s*(\d+)/g;
  const field = (seg, name) => { let v = null; for (const m of seg.matchAll(new RegExp(`\\\\"${name}\\\\"\\s*:\\s*(\\d+|\\\\"\\w+\\\\")`, "g"))) v = m[1]; return v; };
  const starts = [];
  for (const m of text.matchAll(TS)) starts.push(m.index);
  let i = 0;
  for (const m of text.matchAll(MARK)) {
    while (i + 1 < starts.length && starts[i + 1] < m.index) i++;          // this message's "ts"
    if (starts[i] === undefined || starts[i] > m.index) continue;
    const end = starts[i + 1] ?? text.length, seg = text.slice(m.index, end), at = num(text.slice(starts[i]).match(/^"ts"\s*:\s*(\d+)/)?.[1]);
    const openai = /openai/.test(field(seg, "apiProtocol") || ""), tin = num(field(seg, "tokensIn")), tout = num(field(seg, "tokensOut"));
    const tokens = tin + tout + num(field(seg, "cacheWrites")) + (openai ? 0 : num(field(seg, "cacheReads")));
    if (tokens && at) out[`${task}:${i}`] = { day: dayKey(at), model, tokens, output: tout };
  }
  return out;
}

/** Qwen Code chat lines (~/.qwen/projects/<project>/chats/*.jsonl) -> state.records: assistant lines with usageMetadata.
    promptTokenCount already includes cachedContentTokenCount. Format from third-party readers, not checked with real Qwen Code. */
export function feedQwen(state, text) {
  const out = (state.records ||= {});
  for (const line of text.split("\n")) {
    if (!line.includes('"usageMetadata"')) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    const u = o?.usageMetadata, at = Date.parse(o?.timestamp);
    if (!u || !Number.isFinite(at)) continue;
    const tokens = num(u.totalTokenCount) || num(u.promptTokenCount) + num(u.candidatesTokenCount) + num(u.thoughtsTokenCount);
    if (!tokens) continue;
    out[`${o.sessionId || ""}:${o.uuid || `${o.timestamp}:${tokens}`}`] = { day: dayKey(at), model: String(o.model || "qwen").slice(0, 40), tokens, output: num(u.candidatesTokenCount) + num(u.thoughtsTokenCount) };
  }
  return state;
}

/** Amp thread file (~/.local/share/amp/threads, any depth) -> { thread:event: record }. Uses the usage ledger when there is one
    (cache counts come from the answer it points to), else each answer's own usage. Format from CodeBurn's notes, untested with real Amp. */
export function ampRecords(text, file = "") {
  const out = {};
  let t;
  try { t = JSON.parse(text); } catch { return out; }
  const msgs = Array.isArray(t?.messages) ? t.messages : [], byId = new Map(msgs.filter((m) => m?.messageId).map((m) => [m.messageId, m]));
  const events = Array.isArray(t?.usageLedger?.events) ? t.usageLedger.events : [];
  const put = (key, at, model, input, output, cw, cr, total) => {
    const sum = input + output + cw + cr, extra = Math.max(0, total - sum);       // anything the parts miss counts as output
    if (sum + extra && at) out[`${t.id || file}:${key}`] = { day: dayKey(at), model: String(model || "amp").slice(0, 40), tokens: sum + extra, output: output + extra };
  };
  if (events.length) {
    const cached = new Set();      // two events for one answer: its cache counts once
    for (const e of events) {
      const m = byId.get(e?.toMessageId), u = (m && !cached.has(m) && cached.add(m) && m.usage) || {};
      put(e?.id || `${e?.timestamp}:${e?.model}`, when(e?.timestamp), e?.model, num(e?.tokens?.input), num(e?.tokens?.output), num(u.cacheCreationInputTokens), num(u.cacheReadInputTokens), num(e?.tokens?.total));
    }
  } else {
    msgs.forEach((m, i) => {
      const u = m?.usage;
      if (!u || (m.role && m.role !== "assistant")) return;
      put(m.messageId || i, when(u.timestamp || m.timestamp), u.model, num(u.inputTokens), num(u.outputTokens), num(u.cacheCreationInputTokens), num(u.cacheReadInputTokens), num(u.totalTokens));
    });
  }
  return out;
}

/** Kimi CLI wire.jsonl (~/.kimi/sessions/<hash>/<session>/wire.jsonl) -> state.records: StatusUpdate lines with token_usage.
    Lines are { timestamp (seconds), message: { type, payload } }; input_other excludes the two cache counts. */
export function feedKimi(state, text, model = "kimi") {
  const out = (state.records ||= {});
  for (const line of text.split("\n")) {
    if (!line.includes('"token_usage"')) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    const m = o?.message, p = m?.payload, u = p?.token_usage, ts = num(o?.timestamp);
    if (!u || (m.type && m.type !== "StatusUpdate") || !ts) continue;
    const tokens = num(u.input_other) + num(u.output) + num(u.input_cache_read) + num(u.input_cache_creation);
    if (tokens) out[p.message_id || `${ts}:${tokens}`] = { day: dayKey(ts < 1e11 ? ts * 1000 : ts), model, tokens, output: num(u.output) };
  }
  return state;
}

/** Goose's sessions.db (SQLite): one usage_ledger row per model call (Goose 1.42+), else each session's running totals.
    input_tokens already includes the cache counts. Crush keeps running totals per session in each project's .crush/crush.db. */
export function gooseRows(db, now) {
  const out = {}, cols = (t) => db.prepare(`SELECT name FROM pragma_table_info('${t}')`).all().map((c) => c.name);
  const since = Math.floor((now - WEEK) / 1000);
  if (cols("usage_ledger").includes("created_timestamp")) {
    for (const r of db.prepare(`SELECT id, session_id, created_timestamp, model, input_tokens, output_tokens, total_tokens FROM usage_ledger WHERE (CASE WHEN created_timestamp > 100000000000 THEN created_timestamp / 1000 ELSE created_timestamp END) > ${since}`).all()) {
      const ts = num(r.created_timestamp), tokens = num(r.total_tokens) || num(r.input_tokens) + num(r.output_tokens);
      if (tokens) out[`ledger:${r.id}`] = { day: dayKey(ts < 1e11 ? ts * 1000 : ts), model: String(r.model || "goose").slice(0, 40), tokens, output: num(r.output_tokens) };
    }
    return out;
  }
  const sc = cols("sessions");
  if (!sc.includes("accumulated_total_tokens")) return out;
  for (const r of db.prepare(`SELECT id, updated_at, accumulated_total_tokens AS t, ${sc.includes("accumulated_output_tokens") ? "accumulated_output_tokens" : "0"} AS o FROM sessions`).all()) {
    const u = String(r.updated_at || ""), at = Date.parse(u.replace(" ", "T") + (/(z|[+-]\d\d:?\d\d)$/i.test(u) ? "" : "Z"));
    if (num(r.t) && Number.isFinite(at) && now - at < WEEK) out[`session:${r.id}`] = { day: dayKey(at), model: "goose", tokens: num(r.t), output: num(r.o) };
  }
  return out;
}
export function crushRows(db, now) {
  const out = {}, since = Math.floor((now - WEEK) / 1000);
  const models = new Map();
  try { for (const r of db.prepare("SELECT session_id, model, COUNT(*) AS n FROM messages WHERE model IS NOT NULL AND model != '' GROUP BY session_id, model ORDER BY n").all()) models.set(r.session_id, r.model); } catch { /* no model column */ }
  for (const r of db.prepare(`SELECT id, prompt_tokens, completion_tokens, updated_at FROM sessions WHERE parent_session_id IS NULL AND (CASE WHEN updated_at > 100000000000 THEN updated_at / 1000 ELSE updated_at END) > ${since}`).all()) {
    const tokens = num(r.prompt_tokens) + num(r.completion_tokens), ts = num(r.updated_at);
    if (tokens) out[r.id] = { day: dayKey(ts < 1e11 ? ts * 1000 : ts), model: String(models.get(r.id) || "crush").slice(0, 40), tokens, output: num(r.completion_tokens) };
  }
  return out;
}

const when = (v) => (typeof v === "number" || /^\d+(\.\d+)?$/.test(String(v ?? "")) ? (num(v) < 1e11 ? num(v) * 1000 : num(v)) : Date.parse(v || ""));

/** Grok Build usage.json (~/.grok, any depth): { turns: [{ turnId, endedAt, primaryModelId, inputTokens, outputTokens, ... }] }.
    inputTokens already includes both cache counts and outputTokens includes reasoning. Format from CodeBurn's reader. */
export function grokRecords(text, file = "") {
  const out = {};
  let o;
  try { o = JSON.parse(text); } catch { return out; }
  (Array.isArray(o?.turns) ? o.turns : []).forEach((t, i) => {
    const at = when(t?.endedAt), tokens = num(t?.inputTokens) + num(t?.outputTokens);
    if (tokens && Number.isFinite(at) && at) out[t.turnId || `${file}:${i}`] = { day: dayKey(at), model: String(t.primaryModelId || o.session?.primaryModelId || "grok").slice(0, 40), tokens, output: num(t.outputTokens) };
  });
  return out;
}

/** Session totals that some tools keep instead of per-answer counts, counted on the day the session last changed:
    Factory Droid (<session>.settings.json: model, tokenUsage) and Mistral Vibe (meta.json: stats, end_time, config.active_model). */
export function droidRecord(text, mtime) {
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  const u = o?.tokenUsage;
  const tokens = num(u?.inputTokens) + num(u?.outputTokens) + num(u?.cacheCreationTokens) + num(u?.cacheReadTokens) + num(u?.thinkingTokens);
  return tokens ? { day: dayKey(mtime), model: String(o.model || "droid").replace(/^custom:/, "").slice(0, 40), tokens, output: num(u.outputTokens) + num(u.thinkingTokens) } : null;
}
export function vibeRecord(text, mtime) {
  let o;
  try { o = JSON.parse(text); } catch { return null; }
  const st = o?.stats, tokens = num(st?.session_prompt_tokens) + num(st?.session_completion_tokens), at = when(o?.end_time);     // still running: the file's time, not the start
  return tokens ? { day: dayKey(Number.isFinite(at) && at ? at : mtime), model: String(o.config?.active_model || "mistral-vibe").slice(0, 40), tokens, output: num(st.session_completion_tokens) } : null;
}

/** Zed's agent threads (threads.db): each thread's JSON (zstd-packed) has cumulative_token_usage and model { provider, model };
    there is no time per request, so a thread counts on the day it was last updated. */
export function zedRows(db, now) {
  const out = {};
  for (const r of db.prepare("SELECT id, updated_at, data_type, data FROM threads").all()) {
    const at = Date.parse(r.updated_at);
    if (!Number.isFinite(at) || now - at > WEEK) continue;
    let o;
    if (r.data_type === "zstd" && !zlib.zstdDecompressSync) continue;          // packed threads need Node 22.15+ (doctor says so)
    try { o = JSON.parse(r.data_type === "zstd" ? zlib.zstdDecompressSync(r.data) : Buffer.from(r.data).toString("utf8")); } catch { continue; }
    const u = o?.cumulative_token_usage || {};
    const tokens = num(u.input_tokens) + num(u.output_tokens) + num(u.cache_creation_input_tokens) + num(u.cache_read_input_tokens);
    if (tokens) out[r.id] = { day: dayKey(at), model: String(o.model?.model || "zed").slice(0, 40), tokens, output: num(u.output_tokens) };
  }
  return out;
}

/** VS Code's globalStorage folders on this computer (stable, Insiders, VSCodium, Cursor, Windsurf). */
export function vscodeStorage(home = os.homedir(), platform = process.platform, env = process.env) {
  const base = platform === "win32" ? env.APPDATA || path.join(home, "AppData", "Roaming") : platform === "darwin" ? path.join(home, "Library", "Application Support") : env.XDG_CONFIG_HOME || path.join(home, ".config");
  return ["Code", "Code - Insiders", "VSCodium", "Cursor", "Windsurf"].map((app) => path.join(base, app, "User", "globalStorage"));
}
const CLINE_FAMILY = [["cline", "Cline", "saoudrizwan.claude-dev"], ["roo", "Roo Code", "rooveterinaryinc.roo-cline"], ["kilo", "Kilo Code", "kilocode.kilo-code"]];

/** Rate limit window -> { label, used, resets_at (ms) }. */
const windowLabel = (min) => (!min ? "Limit" : min <= 300 ? `${Math.round(min / 60)}-hour` : min >= 10000 ? "Week" : `${Math.round(min / 1440)}-day`);
export function codexLimit(w) {
  if (!w || !Number.isFinite(Number(w.used_percent))) return null;
  return { label: windowLabel(num(w.window_minutes)), used: Math.round(num(w.used_percent)), resets_at: w.resets_at ? num(w.resets_at) * 1000 : null };
}

/** Log files changed in the last 8 days. Walks folders without blocking: a break every 200 entries. */
async function recentFiles(dir, match, now) {
  const out = [];
  let n = 0;
  const walk = async (d, depth) => {
    let list;
    try { list = await fs.promises.readdir(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (++n % 200 === 0) await new Promise((ok) => setImmediate(ok));
      const f = path.join(d, e.name);
      if (e.isDirectory() && depth < 6) await walk(f, depth + 1);
      else if (e.isFile() && match(e.name)) {
        try { const st = await fs.promises.stat(f); if (now - st.mtimeMs < WEEK) out.push({ f, size: st.size, mtime: st.mtimeMs }); } catch { /* gone */ }
      }
    }
  };
  await walk(dir, 0);
  return out;
}

/** Keeps parsed files between calls, so only new or grown files are read again. */
export function createUsage({ claudeDir, codexDir, geminiDir, openCodeDir, copilotDir, qwenDir, vscodeDirs, ampDir, kimiDir, gooseDb, crushData, openClaudeDir, grokDir, droidDir, vibeDir, zedDb, limitsFile } = {}) {
  const home = os.homedir(), dataHome = process.env.XDG_DATA_HOME || path.join(home, ".local", "share");
  const ampHomes = () => (ampDir ? [ampDir] : process.env.AMP_DATA_DIR ? process.env.AMP_DATA_DIR.split(",").map((d) => path.join(d.trim(), "threads")) : [path.join(dataHome, "amp", "threads")]);
  const kimiHome = () => kimiDir || process.env.KIMI_SHARE_DIR || path.join(home, ".kimi");
  const gooseDbs = () => (gooseDb ? [gooseDb] : process.env.GOOSE_PATH_ROOT ? [path.join(process.env.GOOSE_PATH_ROOT, "data", "sessions", "sessions.db")]
    : process.platform === "win32" ? ["data", ""].map((x) => path.join(process.env.APPDATA || path.join(home, "AppData", "Roaming"), "Block", "goose", x, "sessions", "sessions.db"))
    : process.platform === "darwin" ? [path.join(home, "Library", "Application Support", "Block", "goose", "sessions", "sessions.db")] : [path.join(dataHome, "goose", "sessions", "sessions.db")]);
  const crushHome = () => crushData || process.env.CRUSH_GLOBAL_DATA || (process.env.XDG_DATA_HOME ? path.join(process.env.XDG_DATA_HOME, "crush")
    : process.platform === "win32" ? path.join(process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "crush") : path.join(home, ".local", "share", "crush"));
  const openClaudeHome = () => openClaudeDir || path.join(home, ".openclaude", "projects");
  const grokHome = () => grokDir || process.env.GROK_HOME || path.join(home, ".grok");
  const droidHome = () => droidDir || path.join(process.env.FACTORY_DIR || path.join(home, ".factory"), "sessions");
  const vibeHome = () => vibeDir || path.join(process.env.VIBE_HOME || path.join(home, ".vibe"), "logs", "session");
  const zedDbFile = () => zedDb || (process.platform === "darwin" ? path.join(home, "Library", "Application Support", "Zed", "threads", "threads.db")
    : process.platform === "win32" ? path.join(process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "Zed", "threads", "threads.db") : path.join(dataHome, "zed", "threads", "threads.db"));
  const qwenHome = () => qwenDir || process.env.QWEN_DATA_DIR || path.join(os.homedir(), ".qwen", "projects");
  // the extension's folders: every VS Code-like editor, plus Cline's own ~/.cline/data
  const clineRoots = (ext) => [...(vscodeDirs || vscodeStorage()).map((d) => path.join(d, ext)), ...(ext === "saoudrizwan.claude-dev" && !vscodeDirs ? [path.join(os.homedir(), ".cline", "data")] : [])];
  const limitsAt = limitsFile || path.join(process.env.PET_VILLAGE_HOME || path.join(os.homedir(), ".pet-village"), "limits.json");
  const claudeHome = () => claudeDir || path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "projects");
  const copilotHome = () => copilotDir || path.join(process.env.COPILOT_HOME || path.join(os.homedir(), ".copilot"), "session-state");
  const geminiHome = () => geminiDir || path.join(process.env.GEMINI_CLI_HOME || os.homedir(), ".gemini", "tmp");
  const openCodeHome = () => openCodeDir || process.env.OPENCODE_DATA_DIR || path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "opencode");
  // Small files that are rewritten as a whole (Gemini, OpenCode, ...): read again only when their size or time changes
  // (a running total can be rewritten with the same number of digits).
  const whole = new Map();
  async function readWhole(x, parse) {
    const f = x.f, size = `${x.size}:${x.mtime}`, c = whole.get(f);
    if (c && c.size === size) return c.value;
    let value = {};
    try { value = parse(await fs.promises.readFile(f, "utf8")) || {}; } catch { /* unreadable */ }
    whole.set(f, { size, value });
    await pause();
    return value;
  }
  let sqliteMod;
  async function loadSqlite() {
    if (sqliteMod !== undefined) return sqliteMod;
    try {
      const warn = process.emitWarning;
      process.emitWarning = (w, ...rest) => (String(w).includes("SQLite") ? undefined : warn.call(process, w, ...rest));
      try { sqliteMod = await import("node:sqlite"); } finally { process.emitWarning = warn; }
    } catch { sqliteMod = null; }
    return sqliteMod;
  }
  /** Rows from one SQLite file through read(db) -> { id: record }; read again only when the file (or its -wal) changed. */
  async function dbRecords(f, now, readRows) {
    const stamp = ["", "-wal"].map((x) => { try { const st = fs.statSync(f + x); return `${st.size}:${st.mtimeMs}`; } catch { return "-"; } }).join("|");
    if (stamp.startsWith("-")) return {};
    const was = dbCache.get(f);
    if (was && was.stamp === stamp && now - was.at < 3600e3) return was.value;
    const sqlite = await loadSqlite();
    if (!sqlite) return {};
    let db, value = {};
    try { db = new sqlite.DatabaseSync(f, { readOnly: true }); value = readRows(db, now); dbCache.set(f, { stamp, value, at: now }); } catch { value = was?.value || {}; /* busy right now: keep the last count */ } finally { try { db?.close(); } catch { /* closed */ } }
    await pause();
    return value;
  }
  // OpenCode 1.2+ keeps messages in a database. Node's built-in SQLite reader is used when it is there.
  const dbCache = new Map();
  async function openCodeDb(dir, now) {
    let names = [];
    try { names = fs.readdirSync(dir).filter((n) => /^opencode.*\.db$/.test(n)); } catch { return {}; }
    const out = {};
    for (const n of names) {
      const f = path.join(dir, n), stamp = ["", "-wal"].map((x) => { try { const st = fs.statSync(f + x); return `${st.size}:${st.mtimeMs}`; } catch { return "-"; } }).join("|");
      const was = dbCache.get(f);
      if (was && was.stamp === stamp) { Object.assign(out, was.value); continue; }      // unchanged since the last count
      const value = {};
      const sqlite = await loadSqlite();
      if (!sqlite) return out;
      let db;
      try {
        db = new sqlite.DatabaseSync(f, { readOnly: true });
        for (const table of ["message", "session_message"]) {
          const cols = db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all().map((c) => c.name);
          if (!cols.includes("data")) continue;
          const ms = Math.floor(now - WEEK);      // times may be stored in milliseconds or in seconds
          const since = cols.includes("time_created") ? ` WHERE time_created > ${ms} OR (time_created < 100000000000 AND time_created > ${Math.floor(ms / 1000)})` : "";
          for (const row of db.prepare(`SELECT ${cols.includes("id") ? "id, " : ""}${cols.includes("time_created") ? "time_created, " : ""}data FROM ${table}${since}`).all()) {
            let o;
            try { o = JSON.parse(row.data); } catch { continue; }
            const tc = num(row.time_created), rec = openCodeRecord({ time_created: tc && tc < 1e11 ? tc * 1000 : tc, ...o });
            if (rec) value[`${o.sessionID || ""}:${o.id || row.id}`] = rec;
          }
        }
        dbCache.set(f, { stamp, value });
      } catch { /* locked, or a layout we do not know */ } finally { try { db?.close(); } catch { /* closed */ } }
      Object.assign(out, value);
      await pause();
    }
    return out;
  }
  const codexHome = () => codexDir || path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "sessions");
  // Per file: how far it was read and what was found so far. Growing logs are read only from where we stopped,
  // a bit at a time with breaks in between, so the village keeps answering hooks while it counts.
  const cache = new Map();
  const CHUNK = 4 * 1024 * 1024;
  const pause = () => new Promise((ok) => setImmediate(ok));
  async function read(f, size, feed) {
    let c = cache.get(f);
    if (!c || size < c.offset) cache.set(f, (c = { offset: 0, rest: Buffer.alloc(0), state: {} }));
    if (size === c.offset) return c.state;
    let fd;
    try { fd = fs.openSync(f, "r"); } catch { return c.state; }
    try {
      while (c.offset < size) {
        const buf = Buffer.alloc(Math.min(CHUNK, size - c.offset));
        const n = fs.readSync(fd, buf, 0, buf.length, c.offset);
        if (!n) break;
        c.offset += n;
        const all = c.rest.length ? Buffer.concat([c.rest, buf.subarray(0, n)]) : buf.subarray(0, n);
        const cut = all.lastIndexOf(10) + 1;          // whole lines only; the rest waits for the next read
        c.rest = Buffer.from(all.subarray(cut));
        if (cut) feed(c.state, all.subarray(0, cut).toString("utf8"));
        await pause();
      }
    } finally { fs.closeSync(fd); }
    return c.state;
  }
  let claudeLimits = null, wrote = 0;     // the latest plan limits the status line saw, kept in limits.json
  try { const j = JSON.parse(fs.readFileSync(limitsAt, "utf8")); if (Number(j?.at) > 0 && Array.isArray(j.windows)) claudeLimits = j; } catch { /* none yet */ }

  function summary(days, records) {
    const byDay = Object.fromEntries(days.map((d) => [d, {}]));
    for (const r of records) if (byDay[r.day]) add(byDay[r.day], r.model, r.tokens, r.output);
    const today = byDay[days.at(-1)], week = {};
    for (const d of days) for (const [m, v] of Object.entries(byDay[d].models || {})) add(week, m, v.tokens, v.output);
    return { today: { tokens: today.tokens || 0, output: today.output || 0, models: today.models || {} }, week: { tokens: week.tokens || 0, output: week.output || 0, models: week.models || {} }, days: days.map((d) => byDay[d].tokens || 0) };
  }

  async function scan(now = Date.now()) {
    const days = lastDays(now), providers = [];
    const claudeFiles = await recentFiles(claudeHome(), (n) => n.endsWith(".jsonl"), now);
    if (claudeFiles.length || claudeLimits) {
      const seen = new Map();
      for (const { f, size } of claudeFiles) for (const [id, r] of Object.entries((await read(f, size, feedClaude)).records || {})) seen.set(id, r);
      // a window whose reset time has passed no longer says anything: wait for the status line's next reading
      const fresh = claudeLimits && now - claudeLimits.at < 6 * 3600e3 ? claudeLimits.windows.filter((w) => !w.resets_at || w.resets_at > now) : [];
      const limits = fresh.length ? { at: claudeLimits.at, windows: fresh } : null;
      providers.push({ id: "claude", name: "Claude Code", ...summary(days, [...seen.values()]), limits: limits?.windows || [], limits_at: limits ? new Date(limits.at).toISOString() : null,
        limits_hint: limits ? "" : "Plan limits appear once the Agents Village status line runs (pet-village install --statusline)." });
    }
    const codexFiles = await recentFiles(codexHome(), (n) => n.startsWith("rollout-") && n.endsWith(".jsonl"), now);
    if (codexFiles.length) {
      const records = [];
      let latest = null;
      for (const { f, size } of codexFiles) {
        const st = await read(f, size, feedCodex);
        records.push(...(st.perRequest?.length ? st.perRequest : st.fromTotals || []));
        if (st.limits && (!latest || st.limits.at > latest.at)) latest = st.limits;
      }
      providers.push({ id: "codex", name: "Codex", ...summary(days, records), limits: latest ? [codexLimit(latest.primary), codexLimit(latest.secondary)].filter((l) => l && (!l.resets_at || l.resets_at > now)) : [],
        limits_at: latest ? new Date(latest.at).toISOString() : null, limits_hint: latest ? "" : "Plan limits appear after your next Codex session." });
    }
    const geminiFiles = await recentFiles(geminiHome(), (n) => n.startsWith("session-") && /\.jsonl?$/.test(n), now);
    if (geminiFiles.length) {
      const seen = new Map();
      for (const x of geminiFiles) for (const [id, rec] of Object.entries(await readWhole(x, geminiRecords))) seen.set(id, rec);
      if (seen.size) providers.push({ id: "gemini", name: "Gemini CLI", ...summary(days, [...seen.values()]), limits: [], limits_at: null, limits_hint: "" });
    }
    const ocDir = openCodeHome(), ocFiles = await recentFiles(path.join(ocDir, "storage", "message"), (n) => n.endsWith(".json"), now);
    const ocSeen = new Map(Object.entries(await openCodeDb(ocDir, now)));
    for (const x of ocFiles) {
      const f = x.f, v = await readWhole(x, (t) => { const o = JSON.parse(t), rec = openCodeRecord(o); return rec ? { [`${o.sessionID || ""}:${o.id || f}`]: rec } : {}; });
      for (const [id, rec] of Object.entries(v)) if (!ocSeen.has(id)) ocSeen.set(id, rec);
    }
    if (ocSeen.size) providers.push({ id: "opencode", name: "OpenCode", ...summary(days, [...ocSeen.values()]), limits: [], limits_at: null, limits_hint: "" });
    const copilotFiles = await recentFiles(copilotHome(), (n) => n === "events.jsonl", now);
    const cpRecords = [];
    for (const { f, size } of copilotFiles) cpRecords.push(...((await read(f, size, feedCopilot)).records || []));
    if (cpRecords.length) providers.push({ id: "copilot", name: "Copilot CLI", ...summary(days, cpRecords), limits: [], limits_at: null, limits_hint: "Copilot CLI writes its totals when a session ends." });
    const qwenFiles = await recentFiles(qwenHome(), (n) => n.endsWith(".jsonl"), now);
    const qwSeen = new Map();
    for (const { f, size } of qwenFiles) for (const [id, r] of Object.entries((await read(f, size, feedQwen)).records || {})) qwSeen.set(id, r);
    if (qwSeen.size) providers.push({ id: "qwen", name: "Qwen Code", ...summary(days, [...qwSeen.values()]), limits: [], limits_at: null, limits_hint: "" });
    const clineFiles = [];
    for (const [id, name, ext] of CLINE_FAMILY) {
      const tasks = new Map();     // the same task in two editors: the newer copy wins
      for (const root of clineRoots(ext)) {
        for (const x of await recentFiles(path.join(root, "tasks"), (n) => n === "ui_messages.json", now)) {
          const task = path.basename(path.dirname(x.f)), was = tasks.get(task);
          if (!was || x.mtime > was.mtime) tasks.set(task, x);
        }
      }
      const records = [];
      for (const [task, x] of tasks) { clineFiles.push(x); records.push(...Object.values(await readWhole(x, (t) => clineRecords(t, task, id)))); }
      if (records.length) providers.push({ id, name, ...summary(days, records), limits: [], limits_at: null, limits_hint: "" });
    }
    const none = { limits: [], limits_at: null, limits_hint: "" };
    const ampFiles = [], ampSeen = new Map();
    for (const dir of ampHomes()) ampFiles.push(...await recentFiles(dir, (n) => n.endsWith(".json"), now));
    for (const x of ampFiles) for (const [id, rec] of Object.entries(await readWhole(x, (t) => ampRecords(t, x.f)))) ampSeen.set(`${x.f}:${id}`, rec);
    if (ampSeen.size) providers.push({ id: "amp", name: "Amp", ...summary(days, [...ampSeen.values()]), ...none });
    const kimiFiles = await recentFiles(path.join(kimiHome(), "sessions"), (n) => n === "wire.jsonl", now), kimiSeen = new Map();
    if (kimiFiles.length) {
      let model = "kimi";
      try { model = (fs.readFileSync(path.join(kimiHome(), "config.toml"), "utf8").match(/^\s*default_model\s*=\s*["']([^"']+)["']/m)?.[1] || model).slice(0, 40); } catch { /* no config */ }
      for (const { f, size } of kimiFiles) for (const [id, r] of Object.entries((await read(f, size, (st, t) => feedKimi(st, t, model))).records || {})) kimiSeen.set(`${path.dirname(f)}:${id}`, r);
    }
    if (kimiSeen.size) providers.push({ id: "kimi", name: "Kimi CLI", ...summary(days, [...kimiSeen.values()]), ...none });
    const goose = {};
    for (const f of gooseDbs()) for (const [id, rec] of Object.entries(await dbRecords(f, now, gooseRows))) goose[`${f}:${id}`] = rec;
    if (Object.keys(goose).length) providers.push({ id: "goose", name: "Goose", ...summary(days, Object.values(goose)), ...none });
    const crush = {};
    let projects = [];
    try { const list = JSON.parse(fs.readFileSync(path.join(crushHome(), "projects.json"), "utf8"))?.projects; if (Array.isArray(list)) projects = list; } catch { /* Crush not used here */ }
    for (const pr of projects.slice(0, 50)) {
      if (typeof pr?.path !== "string") continue;
      try {
        const f = path.resolve(pr.path, typeof pr.data_dir === "string" && pr.data_dir ? pr.data_dir : ".crush", "crush.db");
        for (const [id, rec] of Object.entries(await dbRecords(f, now, crushRows))) crush[`${f}:${id}`] = rec;
      } catch { /* one odd entry does not stop the count */ }
    }
    if (Object.keys(crush).length) providers.push({ id: "crush", name: "Crush", ...summary(days, Object.values(crush)), ...none, limits_hint: "Crush keeps one running total per session, counted on the day it was last used." });
    const ocl = await recentFiles(openClaudeHome(), (n) => n.endsWith(".jsonl"), now), oclSeen = new Map();
    for (const { f, size } of ocl) for (const [id, r] of Object.entries((await read(f, size, feedClaude)).records || {})) oclSeen.set(id, r);
    if (oclSeen.size) providers.push({ id: "openclaude", name: "OpenClaude", ...summary(days, [...oclSeen.values()]), ...none });
    const grokFiles = await recentFiles(grokHome(), (n) => n === "usage.json", now), grokSeen = new Map();
    for (const x of grokFiles) for (const [id, rec] of Object.entries(await readWhole(x, (t) => grokRecords(t, x.f)))) grokSeen.set(id, rec);     // a turn found in two places counts once
    if (grokSeen.size) providers.push({ id: "grok", name: "Grok Build", ...summary(days, [...grokSeen.values()]), ...none });
    const totals = "Keeps one running total per session, counted on the day it was last used.";
    const droidFiles = await recentFiles(droidHome(), (n) => n.endsWith(".settings.json"), now), droid = [];
    for (const x of droidFiles) { const r = await readWhole(x, (t) => ({ r: droidRecord(t, x.mtime) })); if (r.r) droid.push(r.r); }
    if (droid.length) providers.push({ id: "droid", name: "Droid", ...summary(days, droid), ...none, limits_hint: totals });
    const vibeFiles = await recentFiles(vibeHome(), (n) => n === "meta.json", now), vibe = [];
    for (const x of vibeFiles) { const r = await readWhole(x, (t) => ({ r: vibeRecord(t, x.mtime) })); if (r.r) vibe.push(r.r); }
    if (vibe.length) providers.push({ id: "vibe", name: "Mistral Vibe", ...summary(days, vibe), ...none, limits_hint: totals });
    const zed = Object.values(await dbRecords(zedDbFile(), now, zedRows));
    if (zed.length) providers.push({ id: "zed", name: "Zed", ...summary(days, zed), ...none, limits_hint: "Zed keeps one running total per thread, counted on the day it was last used." });
    const live = new Set([...claudeFiles, ...codexFiles, ...copilotFiles, ...qwenFiles, ...kimiFiles, ...ocl].map((x) => x.f)), liveWhole = new Set([...geminiFiles, ...ocFiles, ...clineFiles, ...ampFiles, ...grokFiles, ...droidFiles, ...vibeFiles].map((x) => x.f));
    for (const f of cache.keys()) if (!live.has(f)) cache.delete(f);
    for (const f of whole.keys()) if (!liveWhole.has(f)) whole.delete(f);
    return { providers, days, scanned_at: new Date(now).toISOString() };
  }

  /** From the Claude Code status line: { five_hour: { used_percentage, resets_at }, seven_day: {...} } (resets in seconds). */
  function claudeStatus(rl, now = Date.now()) {
    const w = (v, label) => (v && Number.isFinite(Number(v.used_percentage)) ? { label, used: Math.round(num(v.used_percentage)), resets_at: v.resets_at ? num(v.resets_at) * 1000 : null } : null);
    const windows = [w(rl?.five_hour, "5-hour"), w(rl?.seven_day, "Week")].filter(Boolean);
    if (windows.length) {
      claudeLimits = { at: now, windows };
      if (now - wrote > 30e3) {          // the status line runs often: a fresh copy every 30 seconds is plenty
        wrote = now;
        try { fs.mkdirSync(path.dirname(limitsAt), { recursive: true }); fs.writeFileSync(limitsAt, JSON.stringify(claudeLimits), { mode: 0o600 }); } catch { /* keep it in memory */ }
      }
    }
    return windows.length > 0;
  }
  /** The fullest Claude plan window that has not reset yet: { label, used, resets_at (ISO) }, or null. Cheap: no files read. */
  function claudePlan(now = Date.now()) {
    if (!claudeLimits || now - claudeLimits.at > 6 * 3600e3) return null;
    const w = claudeLimits.windows.filter((x) => !x.resets_at || x.resets_at > now).sort((a, b) => b.used - a.used)[0];
    return w ? { label: w.label, used: w.used, resets_at: w.resets_at ? new Date(w.resets_at).toISOString() : null } : null;
  }
  /** Where each agent's logs are expected, and whether that folder exists. For `doctor`. */
  function sources() {
    const oc = openCodeHome();
    return [["Claude Code", claudeHome()], ["Codex", codexHome()], ["Gemini CLI", geminiHome()], ["OpenCode", oc], ["Copilot CLI", copilotHome()], ["Qwen Code", qwenHome()],
      ...CLINE_FAMILY.map(([, name, ext]) => [name, clineRoots(ext).find((d) => fs.existsSync(d)) || clineRoots(ext)[0]]),
      ["Amp", ampHomes()[0]], ["Kimi CLI", kimiHome()], ["Goose", gooseDbs().find((f) => fs.existsSync(f)) || gooseDbs()[0]], ["Crush", crushHome()], ["OpenClaude", openClaudeHome()],
      ["Grok Build", grokHome()], ["Droid", droidHome()], ["Mistral Vibe", vibeHome()], [zlib.zstdDecompressSync ? "Zed" : "Zed (needs Node 22.15+)", zedDbFile()]]
      .map(([name, dir]) => ({ name, dir, found: fs.existsSync(dir) }));
  }
  return { scan, claudeStatus, claudePlan, sources };
}
