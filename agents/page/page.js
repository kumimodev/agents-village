// The page around the village: who is working, who needs you, the log and the weekly paper.
// It reads the state from the village itself (window.villageState in the frame), so there is only one poll.

import { paperView } from "./village/village_paper.js";
import { downloadShareCard } from "./share.js";
import { demoUsage } from "./village/demo_usage.js";
import { WORKERS } from "./village/pet_sprites.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const demo = params.has("demo") || document.documentElement.dataset.demo === "1";
const extra = ["festival", "weather", "hour"].filter((k) => params.get(k)).map((k) => `&${k}=${encodeURIComponent(params.get(k))}`).join("");
const favicon = document.querySelector("link[rel=icon]");
const frame = $("village"), stage = $("stage"), sprite = Object.fromEntries(WORKERS.map((w) => [w.id, w.sprite]));
const art = (id, mood) => `village/sprites/${sprite[id]}_${mood}_f1.png`;
frame.src = `village/strip.html?web=1&${demo ? "demo" : "agents"}=1${extra}`;

function el(tag, cls, ...kids) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids);
  return n;
}
const pic = (id, mood) => { const i = el("img"); i.src = art(id, mood); i.alt = ""; return i; };

// ---- village size: one row, or two rows at double size ----
let tall = false;
try { tall = localStorage.getItem("pv-tall") === "1"; } catch { /* private window */ }
function fit() {
  const w = stage.clientWidth, two = tall || w < 1000;
  const scale = two ? w / Math.max(640, Math.round(w / Math.max(1, Math.floor(w / 640)))) : Math.min(1, w / 1280);
  const fw = Math.ceil(w / scale), fh = two ? 320 : 160;
  frame.style.cssText = `width:${fw}px;height:${fh}px;transform:scale(${scale})`;
  stage.style.height = `${Math.round(fh * scale)}px`;
  $("size").setAttribute("aria-pressed", String(tall));
}
$("size").addEventListener("click", () => { tall = !tall; try { localStorage.setItem("pv-tall", tall ? "1" : "0"); } catch { /* fine */ } fit(); });
addEventListener("resize", fit);
fit();

// ---- float: the village in a small always-on-top window (Chrome and Edge: Document Picture-in-Picture) ----
const canFloat = "documentPictureInPicture" in window;
$("float").hidden = !canFloat;
let pip = null;
$("float").addEventListener("click", async () => {
  if (pip) { pip.close(); return; }
  pip = await documentPictureInPicture.requestWindow({ width: 960, height: 120 }).catch(() => null);
  if (!pip) return;
  const win = pip, d = win.document;
  d.title = "Agents Village";
  const css = d.createElement("style");
  css.textContent = "html,body{margin:0;height:100%;overflow:hidden;background:#11183a}iframe{border:0;display:block;transform-origin:0 0;image-rendering:pixelated}";
  d.head.append(css);
  const f = d.createElement("iframe");
  f.src = new URL(frame.getAttribute("src"), location.href).href;
  f.scrolling = "no";
  f.title = "The village";
  d.body.append(f);
  const fitPip = () => {        // one row; wide windows show more of the village, narrow ones scale it down
    const w = win.innerWidth, h = win.innerHeight, scale = Math.min(h / 160, w / 640);
    f.style.cssText = `width:${Math.ceil(w / scale)}px;height:160px;transform:scale(${scale})`;
  };
  win.addEventListener("resize", fitPip);
  fitPip();
  $("float").setAttribute("aria-pressed", "true");
  win.addEventListener("pagehide", () => { if (pip === win) pip = null; $("float").setAttribute("aria-pressed", "false"); });
});

// ---- notifications: off until you ask for them ----
let tell = false;
const canTell = "Notification" in window;
try { tell = canTell && Notification.permission === "granted" && localStorage.getItem("pv-tell") === "1"; } catch { /* private window */ }
const showTell = () => {
  const blocked = canTell && Notification.permission === "denied";
  $("tell").setAttribute("aria-pressed", String(tell));
  $("tell").textContent = blocked ? "Alerts blocked" : "Tell me";
  $("tell").title = blocked ? "This browser blocks notifications for this page. Allow them in the site settings (the icon left of the address) to get one when a villager needs you." : "Show a notification when a villager needs you";
};
$("tell").hidden = !canTell;
if (canTell) showTell();
$("tell").addEventListener("click", async () => {
  tell = !tell && (await Notification.requestPermission()) === "granted";
  try { localStorage.setItem("pv-tell", tell ? "1" : "0"); } catch { /* fine */ }
  showTell();
});
const told = new Set();
function notify(calls) {
  if (!tell) return;
  for (const w of calls) {
    const key = `${w.id}|${w.attention.since}`;
    if (told.has(key)) continue;
    told.add(key);
    if (document.hasFocus()) continue;       // you are already looking
    const n = new Notification(`${w.name} needs you in ${w.project}`, { body: w.attention.text, icon: art(w.id, "hungry"), tag: w.id });
    n.onclick = () => { window.focus(); n.close(); };
  }
}

// ---- sound: a soft two-note chime when a pet starts waiting for you (off until you switch it on) ----
let sound = false, audio = null;
try { sound = localStorage.getItem("pv-sound") === "1"; } catch { /* private window */ }
const showSound = () => $("sound").setAttribute("aria-pressed", String(sound));
showSound();
function chime() {
  try {
    audio ||= new AudioContext();
    const t = audio.currentTime;
    [[784, 0], [1047, 0.14]].forEach(([hz, at]) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = "triangle"; o.frequency.value = hz;
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(0.18, t + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.35);
      o.connect(g).connect(audio.destination);
      o.start(t + at); o.stop(t + at + 0.4);
    });
  } catch { /* no sound on this browser */ }
}
$("sound").addEventListener("click", () => {
  sound = !sound;
  try { localStorage.setItem("pv-sound", sound ? "1" : "0"); } catch { /* fine */ }
  showSound();
  if (sound) chime();                        // the click also lets the browser play sound later
});
const rung = new Set();
let firstLook = true;
function ring(calls) {
  const fresh = calls.filter((w) => !rung.has(`${w.id}|${w.attention.since}`));
  for (const w of fresh) rung.add(`${w.id}|${w.attention.since}`);
  if (fresh.length && sound && !firstLook) chime();    // not for calls that were already waiting when the page opened
  firstLook = false;
}
const hours = (ms) => (ms >= 3600e3 ? `${Math.floor(ms / 3600e3)}h ${Math.round((ms % 3600e3) / 60e3)}m` : `${Math.max(1, Math.round(ms / 60e3))} min`);
const secs = (ms) => (ms < 60e3 ? `${Math.max(1, Math.round(ms / 1000))}s` : `${Math.floor(ms / 60e3)}m ${Math.round((ms % 60e3) / 1000)}s`);

// ---- content ----
const span = (iso) => {
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60e3);
  return !(min >= 1) ? "just now" : min < 60 ? `${min} min` : `${Math.floor(min / 60)}h ${min % 60}m`;
};
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

const AGENTS = { claude: "Claude Code", codex: "Codex", gemini: "Gemini CLI", antigravity: "Antigravity", qwen: "Qwen Code", droid: "Droid", copilot: "Copilot CLI", opencode: "OpenCode" };
function card(w) {
  const mood = w.attention ? "hungry" : w.state === "idle" ? "idle" : "working";
  const doing = w.attention ? `Needs you: ${w.attention.text} (${span(w.attention.since) === "just now" ? "just now" : `waiting ${span(w.attention.since)}`})` : w.your_turn ? `Done, your turn (${span(w.your_turn)})` : w.state === "idle" ? `Ready (${span(w.since)})` : `${w.bubble || "Working"} (${span(w.since)})`;
  const bar = el("div", "bar", el("i"));
  bar.firstChild.style.width = `${Math.round(((w.xp - w.level_xp) / Math.max(1, w.next_xp - w.level_xp)) * 100)}%`;
  bar.title = `${plural(w.next_xp - w.xp, "task")} to level ${w.level + 1}. Worked ${hours(w.stats.work_ms_today || 0)} today, ${plural(w.stats.done_today, "task")} done.`;
  const name = el("div", "name", el("b", "", w.project), el("span", "", `${w.name} Lv ${w.level}`));
  if (AGENTS[w.agent]) name.firstChild.append(el("span", "agent", ` · ${AGENTS[w.agent]}`));
  if (Number.isFinite(w.context)) {
    const c = el("span", `ctx${w.context >= 80 ? " full" : ""}`, ` · ${w.context}% context`);
    c.title = "How full this session's context window is (from the Claude Code status line)";
    name.lastChild.append(c);
  }
  if (w.badges?.length) {
    const b = el("span", "badges", `★${w.badges.length}`);
    b.title = w.badges.map((x) => `${x.name}: ${x.how}`).join("\n");
    name.lastChild.append(" ", b);
  }
  return el("div", `card${w.attention ? " needs" : w.your_turn ? " turn" : ""}`, pic(w.id, mood), name, el("div", "doing", doing), bar);
}

let shown = {};
/** Redraw a part only when its data changed, so scrolling and selecting text are not disturbed. */
const when = (key, data, draw) => { const j = JSON.stringify(data); if (shown[key] !== j) { shown[key] = j; draw(); } };

let last = null, lastAt = 0;
function tick() {
  let s = null;
  try { s = frame.contentWindow.villageState; } catch { /* still loading */ }
  if (s && s !== last) { last = s; lastAt = Date.now(); }
  if (!last) return;
  if (Date.now() - lastAt > 8000) { $("now").textContent = `The village is closed. Start it again with: ${last.command || "pet-village"}`; $("now").classList.remove("off"); $("alert").classList.add("off"); shown.alert = ""; document.title = "Agents Village (closed)"; return; }
  s = last;
  const here = s.workers.filter((w) => w.online).sort((a, b) => Boolean(b.attention) - Boolean(a.attention) || Boolean(b.your_turn) - Boolean(a.your_turn)), minute = Math.floor(Date.now() / 60e3);
  const calls = here.filter((w) => w.attention), n = s.totals.needs;
  notify(calls);
  ring(calls);
  document.title = n ? `(${n}) needs you - Agents Village` : "Agents Village";
  const icon = calls.length ? art(calls[0].id, "hungry") : "village/sprites/lulu_happy_f1.png";
  if (favicon.getAttribute("href") !== icon) favicon.setAttribute("href", icon);   // the tab shows a hungry pet too
  const tot = s.totals, bits = [`${plural(tot.working, "session")} working`, `${plural(tot.done_today, "task")} done today`];
  if (tot.work_ms_today >= 60e3) bits.push(`${hours(tot.work_ms_today)} of work for you`);
  if (tot.calls_today) bits.push(`${plural(tot.calls_today, "call")} answered, usually in ${secs(tot.wait_avg_ms)}`);
  if (s.visitors) bits.push(`${plural(s.visitors, "visitor")} waiting for a free villager`);
  $("now").textContent = `${s.demo ? "Demo with made-up sessions. " : ""}${bits.join(" · ")}`;
  when("alert", calls.map((w) => [w.project, w.attention.text]), () => {
    $("alert").classList.toggle("off", !calls.length);
    $("now").classList.toggle("off", calls.length > 0);       // same slot (#line), so nothing jumps
    $("alert").textContent = calls.map((w) => `${w.name} needs you in ${w.project}: ${w.attention.text}`).join("  |  ");
  });
  when("cards", [minute, here], () => $("cards").replaceChildren(...here.map(card)));
  $("empty").hidden = here.length > 0;
  if (s.command) for (const pre of $("empty").querySelectorAll("pre[data-args]")) { const text = `${s.command} ${pre.dataset.args}`; if (pre.textContent !== text) pre.textContent = text; }   // only when it changes: a rewrite every tick would drop the reader's selection   // npx users have no pet-village command
  when("asleep", s.workers.filter((w) => !w.online).map((w) => [w.id, w.level, w.project]), () =>
    $("asleep").replaceChildren(...s.workers.filter((w) => !w.online).map((w) => { const n2 = el("div", "nap", pic(w.id, "sleeping"), `${w.name} Lv ${w.level}`); n2.title = [w.project && `Last seen in ${w.project}`, ...(w.badges || []).map((x) => `★ ${x.name}`)].filter(Boolean).join("\n"); return n2; })));
  when("log", s.log, () => $("log").replaceChildren(...s.log.map((l) => {
    const t = el("time", "", new Date(l.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }));
    return el("li", l.what === "needs you" ? "needs" : /^(reached|earned)/.test(l.what) ? "level" : "", t, el("div", "", el("b", "", l.name), " ", el("span", "", `${l.what} in ${l.project}`)));
  })));
  when("paper", [s.daily, new Date().toDateString(), s.workers.map((w) => w.level), s.history.filter((h) => h.status === "failed").length], () => {
    const share = el("button", "share", "Share my week");
    share.type = "button";
    share.title = "Save a picture of your week to post anywhere";
    share.addEventListener("click", () => downloadShareCard(last, lastUsage));
    $("paper").replaceChildren(paperView(s), share);
  });
  drawn = true;
}
setInterval(tick, 400);
// Show the parts below the village once the first news and the usage are drawn; after 3 s at the latest (a closed village).
let drawn = false, usageTried = false;
const reveal = () => document.body.classList.add("ready");
const readyCheck = setInterval(() => { if (drawn && usageTried) { reveal(); clearInterval(readyCheck); } }, 100);
setTimeout(reveal, 3000);

// ---- usage: plan limits and tokens per provider, counted from files on this computer ----
const big = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
const until = (ms) => {
  const min = Math.max(0, Math.round((ms - Date.now()) / 60e3));
  return min < 60 ? `in ${min} min` : min < 2880 ? `in ${Math.floor(min / 60)}h ${min % 60}m` : new Date(ms).toLocaleDateString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
};
function usageCard(p) {
  const card = el("div", "use", el("div", "use-h", el("b", "", p.name), el("span", "", p.limits_at ? `limits as of ${new Date(p.limits_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}` : "")));
  for (const l of p.limits) {
    const bar = el("div", "bar", el("i"));
    bar.firstChild.style.width = `${Math.min(100, l.used)}%`;
    bar.classList.toggle("warm", l.used >= 60 && l.used < 85);
    bar.classList.toggle("hot", l.used >= 85);
    card.append(el("div", "use-row", el("span", "", `${l.label} plan`), el("b", "", `${l.used}%`), el("span", "soft", l.resets_at ? `resets ${until(l.resets_at)}` : "")), bar);
  }
  if (!p.limits.length && p.limits_hint) card.append(el("p", "soft hint", p.limits_hint));
  const top = Math.max(1, ...p.days), spark = el("div", "spark");
  p.days.forEach((d, i) => { const b = el("i"); b.style.height = `${Math.max(2, Math.round((d / top) * 26))}px`; b.title = `${big(d)} tokens`; if (i === p.days.length - 1) b.className = "today"; spark.append(b); });
  const models = Object.entries(p.today.models).sort((a, b) => b[1].tokens - a[1].tokens).slice(0, 3).map(([m, v]) => `${m.replace(/^claude-/, "")} ${big(v.tokens)}`).join(", ");
  card.append(el("div", "use-row tokens", el("span", "", `Today ${big(p.today.tokens)} tokens`), el("span", "soft", `7 days ${big(p.week.tokens)}`), spark));
  if (models && Object.keys(p.today.models).join() !== p.id) card.append(el("p", "soft models", models));
  card.title = "Tokens include cache reads and writes. Counted from the agent's own log files on this computer.";
  return card;
}
/** "Claude Code 5-hour plan 92%, resets in 41 min" for every plan at 80% or more. */
export function planWarnings(providers, at = Date.now()) {
  const out = [];
  for (const p of providers) for (const l of p.limits || []) {
    if (l.used < 80 || (l.resets_at && l.resets_at < at)) continue;
    out.push(`⚠ ${p.name} ${l.label.toLowerCase()} plan ${l.used}%${l.resets_at ? `, resets ${until(l.resets_at)}` : ""}`);
  }
  return out;
}
let usageShown = "", lastUsage = null;
async function loadUsage() {
  let u = null;
  const staticDemo = document.documentElement.dataset.demo === "1";   // the GitHub Pages demo has no server: don't ask it
  if (!staticDemo) try { const r = await fetch("api/usage"); if (r.ok) u = await r.json(); } catch { /* the village is closed */ }
  if (!u && demo) u = demoUsage(Date.now());
  lastUsage = u;
  usageTried = true;
  const key = JSON.stringify(u?.providers || []) + Math.floor(Date.now() / 60e3);   // "resets in" moves every minute
  if (key === usageShown) return;
  usageShown = key;
  const warn = planWarnings(u?.providers || []);
  $("plan-warn").hidden = !warn.length;
  $("plan-warn").textContent = warn.join("  ·  ");
  $("usage-h").hidden = !u?.providers?.length;
  $("usage").replaceChildren(...(u?.providers || []).map(usageCard));
}
loadUsage();
setInterval(loadUsage, 30e3);
