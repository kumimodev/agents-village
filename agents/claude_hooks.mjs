// Claude Code <-> Agents Village: hook input -> village event, and adding/removing the hooks in settings.json.
// Only a short label leaves the hook ("Edit app.js", "Run npm"): never a prompt, file content, full path or command line.

import path from "node:path";

const CORE = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Notification", "Stop", "SessionEnd"];
const NEWER = ["PermissionRequest", "PostToolUseFailure", "StopFailure", "Interrupt"];
/** Older versions may not know the newer events, so those are only added from the version they were tested on. */
export const NEWER_SINCE = [2, 1, 353];
export const MARK = "pet-village-hook";

const base = (p) => path.basename(String(p || "").replace(/\\/g, "/"));
/** Program name of a shell command: skips VAR=value parts, which may hold secrets. */
export function programOf(command) {
  for (const w of String(command || "").trim().split(/\s+/)) {
    if (/^\w+=/.test(w)) { if (/["'`$(]/.test(w)) return "command"; continue; }
    return /^[\w./\\-]{1,80}$/.test(w) ? base(w).slice(0, 20) || "command" : "command";
  }
  return "command";
}

const GEMINI_TOOLS = {
  write_file: ["Edit", "file_path"], replace: ["Edit", "file_path"], edit: ["Edit", "file_path"], read_file: ["Read", "file_path"], read_many_files: ["Read files"],
  run_shell_command: ["Run", "command"], glob: ["Search code"], grep_search: ["Search code"], search_file_content: ["Search code"], list_directory: ["Look around"],
  web_fetch: ["Browse web"], google_web_search: ["Browse web"], write_todos: ["Plan"], ask_user: ["Question for you"], exit_plan_mode: ["Plan is ready"],
};

const DROID_TOOLS = { Execute: ["Run", "command"], Create: ["Edit", "file_path"], ApplyPatch: ["Edit"], LS: ["Look around"], FetchUrl: ["Browse web"], Script: ["Run script"] };

export function toolLabel(name, input = {}) {
  const n = String(name || ""), i = input && typeof input === "object" ? input : {};
  if (n === "apply_patch") {                 // Codex: only the first file name, never the patch itself
    const f = String(i.command || i.input || "").match(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/m)?.[1];
    return `Edit ${base(f).slice(0, 34) || "files"}`;
  }
  if (GEMINI_TOOLS[n]) {                    // Gemini CLI's own tool names
    const [verb, key] = GEMINI_TOOLS[n];
    return key === "command" ? `Run ${programOf(i.command)}` : key ? `${verb} ${base(i[key]) || "file"}` : verb;
  }
  const gm = n.match(/^mcp_([A-Za-z0-9-]+)_/);       // Gemini names MCP tools mcp_<server>_<tool>
  if (gm) return `Use ${gm[1]}`.slice(0, 40);
  if (DROID_TOOLS[n]) {                      // Factory Droid's own tool names (Read, Edit, Grep, Glob, Task are Claude's)
    const [verb, key] = DROID_TOOLS[n];
    if (n === "ApplyPatch") return `Edit ${base(String(i.patch || i.input || "").match(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/m)?.[1]).slice(0, 34) || "files"}`;
    return key === "command" ? `Run ${programOf(i.command)}` : key ? `${verb} ${base(i[key] || i.path) || "file"}` : verb;
  }
  if (["Edit", "MultiEdit", "Write", "NotebookEdit"].includes(n)) return `Edit ${base(i.file_path || i.notebook_path) || "file"}`;
  if (n === "Read") return `Read ${base(i.file_path) || "file"}`;
  if (n === "Bash" || n === "PowerShell") return `Run ${programOf(i.command)}`;
  if (n === "Grep" || n === "Glob") return "Search code";
  if (n === "WebFetch" || n === "WebSearch") return "Browse web";
  if (n === "Task" || n === "Agent") return "Ask a helper";
  if (n === "TodoWrite" || /^Task[A-Z]/.test(n)) return "Plan";
  if (n === "AskUserQuestion") return "Question for you";
  if (n === "ExitPlanMode") return "Plan is ready";
  const mcp = n.match(/^mcp__(.+?)__/);
  return (mcp ? `Use ${mcp[1]}` : n || "Working").slice(0, 40);
}

const ASKS = new Set(["AskUserQuestion", "ExitPlanMode"]);
const NOTICES = new Set(["permission_prompt", "elicitation_dialog", "elicitation_url_dialog", "agent_needs_input"]);

/** Claude Code hook input -> village event, or null when there is nothing to show. */
export function fromClaudeHook(h, agent = "claude") {
  if (!h || typeof h !== "object" || !h.session_id) return null;
  const e = (type, label = "") => ({ agent, session: String(h.session_id), project: base(h.cwd) || "project", type, label });
  const tool = () => toolLabel(h.tool_name, h.tool_input);
  switch (h.hook_event_name) {
    case "SessionStart": return e(h.source === "compact" ? "activity" : "start");
    case "UserPromptSubmit": return e("prompt");
    case "PreToolUse": return ASKS.has(h.tool_name) ? e("needs", tool()) : e("activity", tool());
    case "PostToolUse": case "PostToolUseFailure": return h.is_interrupt ? e("interrupted") : e("activity", tool());
    case "PermissionRequest": return e("needs", ASKS.has(h.tool_name) ? tool() : `Allow: ${tool()}`);
    case "Notification":
      if (h.notification_type ? NOTICES.has(h.notification_type) : /permission/i.test(h.message || "")) return e("needs", "Waiting for your OK");
      return null;                       // "still idle" reminders are not a call for help
    case "Stop": return e("done");
    case "StopFailure": return e("failed");
    case "Interrupt": return e("interrupted");
    case "SessionEnd": return e("end");   // also after /clear and /resume: those continue under a new session id
    default: return null;
  }
}

/** Qwen Code has Claude Code's hook events and fields (in ~/.qwen/settings.json, timeouts in seconds) with Gemini's tool names. */
export const QWEN_EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionRequest", "Notification", "Stop", "StopFailure", "SessionEnd"];

/** Gemini CLI hook input (same field names as Claude Code's, its own event names) -> village event.
    Gemini sends no end-of-turn event when a model call fails or a turn is cancelled, so while it is only waiting
    for the model (after a prompt or a tool) a pet that hears nothing for 5 minutes counts as stopped. */
export const GEMINI_QUIET = 5 * 60e3;
export function fromGeminiHook(h) {
  if (!h || typeof h !== "object" || !h.session_id) return null;
  const e = (type, label = "", quiet = 0) => ({ agent: "gemini", session: String(h.session_id), project: base(h.cwd) || "project", type, label, ...(quiet ? { quiet } : {}) });
  switch (h.hook_event_name) {
    case "SessionStart": return e("start");
    case "BeforeAgent": return e("prompt", "", GEMINI_QUIET);
    case "BeforeTool": return ["ask_user", "exit_plan_mode"].includes(h.tool_name) ? e("needs", toolLabel(h.tool_name)) : e("activity", toolLabel(h.tool_name, h.tool_input));
    case "AfterTool": return e("activity", toolLabel(h.tool_name, h.tool_input), GEMINI_QUIET);
    case "Notification": return h.notification_type === "ToolPermission" ? e("needs", "Waiting for your OK") : null;
    case "AfterAgent": return e("done");
    case "SessionEnd": return e("end");
    default: return null;
  }
}
/** Gemini CLI's hooks live in ~/.gemini/settings.json; timeouts there are in milliseconds. */
export const GEMINI_EVENTS = ["SessionStart", "BeforeAgent", "BeforeTool", "AfterTool", "Notification", "AfterAgent", "SessionEnd"];

/** Antigravity CLI / IDE hook input (camelCase: conversationId, hookEventName, toolCall { name, args }) -> village event.
    It has no permission event, so its pets can ask questions but cannot show "Allow?". */
const AG_TOOLS = { read_file: ["Read", 1], view_file: ["Read", 1], write_file: ["Edit", 1], write_to_file: ["Edit", 1], edit_file: ["Edit", 1], replace_file_content: ["Edit", 1],
  multi_replace_file_content: ["Edit", 1], list_dir: ["Look around"], find_by_name: ["Search code"], grep_search: ["Search code"], codebase_search: ["Search code"],
  search_web: ["Browse web"], read_url_content: ["Browse web"], invoke_subagent: ["Ask a helper"], manage_task: ["Plan"], ask_question: ["Question for you"] };
const AG_PATH = ["Path", "AbsolutePath", "TargetFile", "FilePath", "File"];        // the name differs between tools and versions
export function antigravityLabel(call) {
  const n = String(call?.name || ""), a = call?.args && typeof call.args === "object" ? call.args : {};
  if (n === "run_command") return `Run ${programOf(a.CommandLine)}`;
  if (n === "call_mcp_tool") return `Use ${String(a.ServerName || "tools").replace(/[^\w-]/g, "").slice(0, 30) || "tools"}`;
  const t = AG_TOOLS[n];
  return t ? (t[1] ? `${t[0]} ${base(a[AG_PATH.find((k) => a[k])]) || "file"}` : t[0]) : toolLabel(n);
}
export function fromAntigravityHook(h) {
  if (!h || typeof h !== "object" || !h.conversationId) return null;
  const dir = h.cwd || (Array.isArray(h.workspacePaths) ? h.workspacePaths[0] : "");
  // no goodbye event: a conversation left idle for 30 minutes counts as closed, so its pet is free again
  const e = (type, label = "") => ({ agent: "antigravity", session: String(h.conversationId), project: base(dir) || "project", type, label, gone: 30 * 60e3 });
  switch (h.hookEventName) {
    case "SessionStart": return e("start");
    case "PreInvocation": {          // the first model call starts a turn; later ones say nothing new (and may come after Stop)
      const n = h.invocationNum;
      if (n === 0 || n === "0") return e("prompt");
      return n === undefined || n === null ? e("activity") : null;   // unnumbered: still counts as work, keeps the last label
    }
    case "PreToolUse": return h.toolCall?.name === "ask_question" ? e("needs", "Question for you") : e("activity", antigravityLabel(h.toolCall));
    case "PostToolUse": return e("activity", antigravityLabel(h.toolCall));
    case "Stop":
      if (h.fullyIdle === false) return null;                                          // helpers are still at work
      return h.terminationReason === "USER_CANCELED" ? e("interrupted") : h.terminationReason === "ERROR" ? e("failed") : e("done");
    default: return null;
  }
}
/** Antigravity keeps hooks in ~/.gemini/config/hooks.json: named groups at the top level, timeouts in seconds. */
export const AG_NAME = "pet-village";
export function addAntigravityHooks(file, hookFile) {
  const command = `node "${hookFile.replace(/\\/g, "/")}" antigravity`, h = { type: "command", command, timeout: 3 };
  return { ...removeAntigravityHooks(file), [AG_NAME]: { enabled: true, SessionStart: [h], PreInvocation: [h], PreToolUse: [{ matcher: "*", hooks: [h] }], PostToolUse: [{ matcher: "*", hooks: [h] }], Stop: [h] } };
}
export function removeAntigravityHooks(file) {
  const out = { ...(file || {}) };
  if (JSON.stringify(out[AG_NAME] || "").includes(MARK)) delete out[AG_NAME];        // only our own group: yours stay as they are
  return out;
}

export function hookEvents(version) {
  const v = String(version || "").match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number);
  const newer = v && (v[0] - NEWER_SINCE[0] || v[1] - NEWER_SINCE[1] || v[2] - NEWER_SINCE[2]) >= 0;
  return newer ? [...CORE, ...NEWER] : CORE;
}

const isOurs = (h) => [h?.command, h?.bash, h?.powershell].some((c) => typeof c === "string" && c.includes(MARK));

/** Settings without our hooks; everything else stays exactly as it was. */
export function removeHooks(settings) {
  const out = { ...settings };
  if (!out.hooks || typeof out.hooks !== "object") return out;
  const hooks = {};
  for (const [event, groups] of Object.entries(out.hooks)) {
    if (!Array.isArray(groups)) { hooks[event] = groups; continue; }
    const kept = groups.map((g) => (Array.isArray(g?.hooks) && g.hooks.some(isOurs) ? { ...g, hooks: g.hooks.filter((h) => !isOurs(h)) } : g))
      .filter((g, i) => g === groups[i] || g.hooks.length);
    if (kept.length || !groups.length) hooks[event] = kept;
  }
  if (Object.keys(hooks).length) out.hooks = hooks; else delete out.hooks;
  return out;
}

/** End-of-turn hooks run in order (a few hundredths of a second), or a closing session would lose its last task. */
const WAITS = new Set(["Stop", "StopFailure", "Interrupt", "SessionEnd"]);

/** Codex CLI has the same kind of hooks (~/.codex/hooks.json); SessionEnd and Interrupt may take at most 3 seconds there. */
export const CODEX_EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PermissionRequest", "PostToolUse", "Stop", "Interrupt", "SessionEnd"];

/** GitHub Copilot CLI: hooks in their own file (~/.copilot/hooks/pet-village.json, timeouts in seconds). The input has no event
    name, so the command passes it. camelCase fields: sessionId, cwd, toolName, toolArgs (an object or a JSON string). From GitHub's docs.
    The hook prints nothing: empty output keeps Copilot's normal approval flow. */
export const COPILOT_EVENTS = ["sessionStart", "userPromptSubmitted", "preToolUse", "postToolUse", "postToolUseFailure", "permissionRequest", "agentStop", "errorOccurred", "sessionEnd"];
export function copilotHooks(hookFile) {
  const f = hookFile.replace(/\\/g, "/");
  // "command" is the cross-platform form; "bash" and "powershell" are given too, for versions that only read those
  const hook = (e) => { const c = `node "${f}" copilot ${e}`; return { type: "command", command: c, bash: c, powershell: `& ${c}`, timeoutSec: 3 }; };
  return { version: 1, hooks: Object.fromEntries(COPILOT_EVENTS.map((e) => [e, [hook(e)]])) };
}
/** Our hooks out of a Copilot hooks file; null when nothing else is left in it (the file can go). */
export function removeCopilotHooks(file) {
  const hooks = {};
  for (const [e, list] of Object.entries(file?.hooks || {})) {
    const kept = Array.isArray(list) ? list.filter((h) => !isOurs(h)) : list;
    if (!Array.isArray(kept) || kept.length) hooks[e] = kept;
  }
  return Object.keys(hooks).length ? { ...file, hooks } : null;
}
const COPILOT_TOOLS = { bash: ["Run", "command"], powershell: ["Run", "command"], shell: ["Run", "command"], view: ["Read", "path"], read: ["Read", "path"],
  edit: ["Edit", "path"], create: ["Edit", "path"], str_replace: ["Edit", "path"], write: ["Edit", "path"], glob: ["Search code"], grep: ["Search code"], web_fetch: ["Browse web"], web_search: ["Browse web"] };
export function copilotLabel(name, args) {
  let a = args;
  if (typeof a === "string") { try { a = JSON.parse(a); } catch { a = {}; } }
  a = a && typeof a === "object" ? a : {};
  const t = COPILOT_TOOLS[String(name || "")];
  if (!t) return toolLabel(name, a);
  return t[1] === "command" ? `Run ${programOf(a.command)}` : t[1] ? `${t[0]} ${base(a.path || a.file_path || a.filePath) || "file"}` : t[0];
}
export function fromCopilotHook(h, event) {
  if (!h || typeof h !== "object" || !(h.sessionId || h.cwd)) return null;
  // no session id (older versions): one pet per folder
  const e = (type, label = "") => ({ agent: "copilot", session: String(h.sessionId || `dir:${h.cwd}`), project: base(h.cwd) || "project", type, label });
  switch (event) {
    case "sessionStart": return e("start");
    case "userPromptSubmitted": return e("prompt");
    case "preToolUse": case "postToolUse": case "postToolUseFailure": return e("activity", copilotLabel(h.toolName, h.toolArgs));
    case "permissionRequest": return e("needs", `Allow: ${copilotLabel(h.toolName, h.toolArgs ?? h.toolInput)}`);
    case "agentStop": return e("done");
    case "errorOccurred": return h.recoverable === true ? null : e("failed");      // a later tool call or stop puts it right
    case "sessionEnd": return e("end");
    default: return null;
  }
}

/** OpenCode: a plugin (~/.config/opencode/plugins/pet-village.js) passes what it hears here. Names from OpenCode's own
    plugin and SDK type files (@opencode-ai/plugin, @opencode-ai/sdk 1.19): events { type, properties }, chat.message (a prompt),
    tool.execute.before ({ tool, sessionID, args }). Checked with a real OpenCode 1.19.6 run (offline). */
const OPENCODE_TOOLS = { bash: ["Run", "command"], read: ["Read", "filePath"], edit: ["Edit", "filePath"], write: ["Edit", "filePath"], patch: ["Edit"], multiedit: ["Edit", "filePath"],
  glob: ["Search code"], grep: ["Search code"], list: ["Look around"], webfetch: ["Browse web"], websearch: ["Browse web"], todowrite: ["Plan"], todoread: ["Plan"], task: ["Ask a helper"] };
export function fromOpenCode(kind, x, directory = "", state = { helpers: new Map() }) {
  if (!x || typeof x !== "object") return null;
  // helpers' sub-sessions (task tool) stay hidden: remembered (with their parent) when created, and what they do is skipped,
  // except a question for you, which shows on the parent's pet
  const e = (session, type, label = "", dir = directory) => (session && !state.helpers.has(String(session)) ? { agent: "opencode", session: String(session), project: base(dir) || "project", type, label } : null);
  if (kind === "chat.message") return e(x.sessionID, "prompt");
  if (kind === "tool") {
    const t = OPENCODE_TOOLS[String(x.tool || "")], a = x.args && typeof x.args === "object" ? x.args : {};
    const label = !t ? toolLabel(x.tool, a) : t[1] === "command" ? `Run ${programOf(a.command)}` : t[1] ? `${t[0]} ${base(a[t[1]] || a.path) || "file"}` : t[0];
    return e(x.sessionID, "activity", label);
  }
  const p = x.properties || {};
  switch (x.type) {
    case "session.created":
      if (p.info?.parentID) { if (state.helpers.size > 500) state.helpers.clear(); state.helpers.set(String(p.info.id), String(p.info.parentID)); return null; }
      return e(p.info?.id, "start", "", p.info?.directory || directory);
    case "session.idle": return e(p.sessionID, "done");
    case "session.error": return e(p.sessionID, p.error?.name === "MessageAbortedError" ? "interrupted" : "failed");
    case "permission.updated": case "permission.asked": { let s = String(p.sessionID || ""); for (let i = 0; i < 5 && state.helpers.has(s); i++) s = state.helpers.get(s); return e(s, "needs", "Waiting for your OK"); }
    case "permission.replied": return e(p.sessionID, "activity", "Working");      // replaces "Waiting for your OK"
    case "session.deleted": return e(p.info?.id, "end");
    default: return null;
  }
}
/** The plugin file: imports the mapping above from the installed copy and sends without waiting, so OpenCode never slows down. */
export function openCodePlugin(hooksFile, villageHome) {
  return `// Agents Village for OpenCode: your sessions as pets. Added by "pet-village install --opencode"; "pet-village uninstall --opencode" removes it. ${MARK}
// Only a short label leaves this file ("Edit app.js", "Run npm"): never a prompt, file content or command line.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const HOOKS = ${JSON.stringify(hooksFile)}, HOME = ${JSON.stringify(villageHome)};
export const PetVillage = async ({ directory }) => {
  const { fromOpenCode } = await import(pathToFileURL(HOOKS).href).catch(() => ({}));
  if (!fromOpenCode) return {};
  const send = (ev) => {
    if (!ev) return;
    let port = Number(process.env.PET_VILLAGE_PORT) || 0;
    if (!port) try { port = Number(readFileSync(HOME + "/port", "utf8")) || 0; } catch { /* default */ }
    fetch(\`http://127.0.0.1:\${port || 4747}/api/event\`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...ev, ts: Date.now() }), signal: AbortSignal.timeout(1500) }).catch(() => {});
  };
  const safe = (f) => async (...a) => { try { send(f(...a)); } catch { /* never in OpenCode's way */ } }, state = { helpers: new Map() };
  return {
    event: safe(({ event }) => fromOpenCode("event", event, directory, state)),
    "chat.message": safe((input) => fromOpenCode("chat.message", input, directory, state)),
    "tool.execute.before": safe((input, output) => fromOpenCode("tool", { ...input, args: output?.args }, directory, state)),
  };
};
`;
}

/** Factory Droid: Claude Code's hook events and fields (~/.factory/settings.json, timeouts in whole seconds), its own tool names.
    Its hooks have no "async" option, so ours stay short (3 seconds at most; normally a few hundredths). From Factory's docs. */
export const DROID_EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Notification", "Stop", "SessionEnd"];

export function addHooks(settings, hookFile, version, agent = "claude") {
  const codex = agent === "codex", gemini = agent === "gemini", qwen = agent === "qwen", droid = agent === "droid";
  const out = removeHooks(settings || {}), command = `node "${hookFile.replace(/\\/g, "/")}"${codex || gemini || qwen || droid ? ` ${agent}` : ""}`;
  out.hooks = { ...(out.hooks || {}) };
  for (const event of codex ? CODEX_EVENTS : gemini ? GEMINI_EVENTS : qwen ? QWEN_EVENTS : droid ? DROID_EVENTS : hookEvents(version)) {
    const hook = gemini ? { name: "pet-village", type: "command", command, timeout: 3000 } : { type: "command", command, timeout: codex || droid ? 3 : 5 };
    if (!WAITS.has(event) && !gemini && !droid) hook.async = true;      // never slows Claude down
    out.hooks[event] = [...(out.hooks[event] || []), { hooks: [hook] }];
  }
  return out;
}

// ---- status line (only when the settings have none, so we never replace yours) ----
export const LINE_MARK = "pet-village-statusline";
export const hasOurLine = (settings) => typeof settings?.statusLine?.command === "string" && settings.statusLine.command.includes(LINE_MARK);

/** Settings with our status line, or null when you already have another one. */
export function addStatusLine(settings, lineFile) {
  if (settings?.statusLine && !hasOurLine(settings)) return null;
  return { ...settings, statusLine: { type: "command", command: `node "${lineFile.replace(/\\/g, "/")}"`, padding: 0 } };
}
export function removeStatusLine(settings) {
  if (!hasOurLine(settings)) return settings;
  const out = { ...settings };
  delete out.statusLine;
  return out;
}
