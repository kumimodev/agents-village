// Local village server: no dependencies, only listens on this computer, never calls out.

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createVillage } from "../src/agent_village.js";
import { createDemo } from "../src/demo_village.js";
import { demoUsage } from "../src/demo_usage.js";
import { createUsage } from "./usage.mjs";

export const DEFAULT_PORT = 4747;
/** The command people typed: the README's npx way (npm exec sets npm_command) or the installed pet-village. Hints and the page use it. */
// Both checks: npm_command is inherited (a terminal or agent started with npx passes it on), the _npx folder is where npx runs us from.
export const commandName = (env = process.env, script = process.argv[1] || "") => (env.npm_command === "exec" && /[\\/]_npx[\\/]/.test(script) ? "npx github:kumimodev/agents-village" : "pet-village");
export const villageHome = () => process.env.PET_VILLAGE_HOME || path.join(os.homedir(), ".pet-village");

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOTS = [["/village/", path.join(HERE, "..", "src")], ["/", path.join(HERE, "page")]];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".json": "application/json", ".svg": "image/svg+xml" };
const MAX_BODY = 16 * 1024;

function fileFor(url) {
  let p;
  try { p = decodeURIComponent(url); } catch { return null; }
  if (p.includes("\0") || p.includes("\\")) return null;
  const [prefix, root] = ROOTS.find(([r]) => p.startsWith(r)) || [];
  if (!root) return null;
  const file = path.resolve(root, `.${path.sep}${p.slice(prefix.length) || "index.html"}`);
  return file.startsWith(root + path.sep) && TYPES[path.extname(file)] ? file : null;
}

/** Only this computer's own addresses: stops a web page from reaching the village through a trick domain name. */
export const isLocalHost = (host) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host || "");

function readSaved(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) {
    if (e.code !== "ENOENT") try { fs.renameSync(file, `${file}.broken`); } catch { /* start fresh anyway */ }
    return null;
  }
}

export function startServer({ port = DEFAULT_PORT, demo = false, home = villageHome() } = {}) {
  const saveFile = path.join(home, "village.json"), portFile = path.join(home, "port");
  const village = demo ? createDemo(Date.now()) : createVillage(readSaved(saveFile));
  let timer = null;
  const usage = demo ? null : createUsage({ limitsFile: path.join(home, "limits.json") }), context = new Map();   // session -> { pct, at }, from the status line
  let usageCache = null, usageScan = null;
  function save() {
    clearTimeout(timer);
    timer = null;
    if (demo) return;
    try {
      fs.writeFileSync(`${saveFile}.tmp`, JSON.stringify(village.save()), { mode: 0o600 });
      fs.renameSync(`${saveFile}.tmp`, saveFile);
    } catch (e) { console.error(`Could not save the village: ${e.message}`); }
  }

  const server = http.createServer((req, res) => {
    const reply = (code, body = "", type = "text/plain; charset=utf-8") => {
      res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" });
      res.end(req.method === "HEAD" ? undefined : body);
    };
    if (!isLocalHost(req.headers.host)) return reply(403, "This village only answers on localhost.");
    const url = req.url.split("?")[0];
    if (req.method === "POST" && url === "/api/limits") {     // from the Claude Code status line
      if (req.headers.origin || demo) return reply(403, "Only the status line sends this.");
      let body = "";
      req.setEncoding("utf8");
      req.on("data", (d) => { body = (body + d).slice(0, MAX_BODY); });
      req.on("end", () => {
        let o;
        try { o = JSON.parse(body); } catch { return reply(400, "Not JSON"); }
        if (o?.rate_limits) usage.claudeStatus(o.rate_limits);
        const pct = typeof o?.context_pct === "number" ? o.context_pct : NaN;   // null means "not known", not 0
        if (o?.session && Number.isFinite(pct)) context.set(String(o.session).slice(0, 100), { pct: Math.round(pct), at: Date.now() });
        for (const [k, v] of context) if (Date.now() - v.at > 3 * 3600e3) context.delete(k);
        reply(204);
      });
      return;
    }
    if (req.method === "POST" && url === "/api/event") {
      if (req.headers.origin || demo) return reply(403, "Events come from hooks and the command line, not from web pages.");
      let body = "", tooBig = false;
      req.setEncoding("utf8");
      req.on("data", (d) => { if (!tooBig && (body += d).length > MAX_BODY) { tooBig = true; body = ""; } });
      req.on("end", () => {
        if (tooBig) return reply(413, "Too big");
        let event;
        try { event = JSON.parse(body); } catch { return reply(400, "Not JSON"); }
        if (village.apply(event, Date.now())) timer ??= setTimeout(save, 1000);
        reply(204);
      });
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") return reply(405, "Not allowed");
    if (url === "/api/state") {
      const st = village.state(Date.now());
      const plan = usage?.claudePlan();
      for (const w of st.workers) {
        if (context.has(w.session)) w.context = context.get(w.session).pct;
        if (plan && w.online && w.agent === "claude") w.plan = plan;      // pets look hungry when the plan is nearly used up
      }
      st.command = commandName();   // the page's "how to connect" box shows what to type
      return reply(200, JSON.stringify(st), TYPES[".json"]);
    }
    if (url === "/api/usage") {
      if (demo) return reply(200, JSON.stringify(demoUsage(Date.now())), TYPES[".json"]);
      // Counting runs in the background with breaks, so hooks are never kept waiting. The first visit waits for it.
      if (!usageCache || Date.now() - usageCache.at > 20e3) usageScan ||= usage.scan().then((u) => { usageCache = { at: Date.now(), body: JSON.stringify(u) }; }).catch(() => {}).finally(() => { usageScan = null; });
      if (usageCache) return reply(200, usageCache.body, TYPES[".json"]);
      usageScan.then(() => reply(200, usageCache?.body || '{"providers":[]}', TYPES[".json"]));
      return;
    }
    const file = fileFor(url);
    if (!file) return reply(404, "Not found");
    fs.readFile(file, (err, data) => (err ? reply(404, "Not found") : reply(200, data, TYPES[path.extname(file)])));
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const real = server.address().port;
      if (!demo) { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(portFile, String(real)); }
      resolve({ port: real, url: `http://localhost:${real}`, close: () => { if (timer) save(); server.closeAllConnections?.(); return new Promise((r) => server.close(r)); } });
    });
  });
}
