import { MODES, MODE_LABELS, nextModeFromClick, describeMode, pillFor } from "./goji_mode.js";
import { signalNote } from "./signal.js";
import { fpsFromQuery, frameMs } from "./frame_rate.js";
import { countReviews, pendingQueueCount } from "./state_diff.js";
import { petGroundOffset, shouldFlipSprite } from "./pet_layout.js";
import {
  WORKERS,
  SPRITE_STATES,
  SPRITE_FRAMES,
  spriteAssetUrl,
  spriteStateFor,
} from "./pet_sprites.js";
import {
  REMOTE_WORKERS,
  findWorkerForPet,
  findShownWorker,
  resolvePetMode,
  resolveToggleState,
  mergeWorkersPayload,
  rememberWorkerPets,
  createOptimisticToggleController,
} from "./worker_controls.js";
import { buildJunoMeterModel } from "./juno_meter.js";
import {
  statusDotFor,
  workersSummary,
  researchBadgeModel,
  hudMenuPlace,
} from "./strip_toolbar.js";
import {
  popoverKind,
  placePopover,
  buildOperatorModel,
  buildMeterModel,
  buildAgentModel,
  segmentAction,
} from "./pet_popover.js";
import { bubbleLabel, layoutBubbles, BUBBLE_H } from "./strip_bubbles.js";
import { formatCount, landmarkLayout, pendingNotes } from "./strip_landmarks.js";
import {
  hourSGT, darkAt, firefliesAt, fireSeat,
  createEffects, jobEvents, triggerEffect, stepEffects, planeX, packetPos, burstSparks,
} from "./village_ambiance.js";
import {
  queueText, needsAction, workerChipModel, junoChipModel, openButtonModel, pixelIconSvg,
} from "./strip_menu.js";
import { formatPatchNotesButton, resolveAppVersion } from "./app_version.js";
import { diegeticBuildings, buildingAt } from "./diegetic_buildings.js";
import { BOARD_W, MIN_VILLAGE_W, sceneryLayout } from "./strip_layout.js";
import { createScene } from "./village_scene.js";
import {
  PHASE,
  TRIP_SPEED,
  createTrip,
  classifyModeChange,
  applyTripEvent,
  stepTrip,
  dwellProgress,
} from "./strip_trips.js";
import { createFeelings, feel, isPetsWorker, jobOutcomes, lowPlan, moodFor, moodNote } from "./pet_moods.js";
import { keepBadges } from "./home_badges.js";
import { looksLikeMarkdown, markdownLite } from "./markdown_lite.js";
import { dreamingNow, dreamText, lastJobLabel } from "./pet_dreams.js";
import { SHOW_MS as WELCOME_MS, welcomeBack } from "./welcome_back.js";
import { attachHomePlans } from "./home_plans.js";
import { REJECT_REASONS, createQuickReview } from "./quick_review.js";
import { stuckBubble, stuckJobs, stuckNote } from "./stuck_jobs.js";
import { WEATHER_EVERY_MS, WEATHER_URL, festivalAt, previewOf, weatherFor } from "./village_season.js";
import { DASHBOARD_BASE } from "./config.js";
import { sharedPageState, waitForPageState } from "./shared_state.js";
import { agentMode, isWebMode, webBase, webMessageFor, villageRows, toVillagePoint, toViewRect } from "./web_mode.js";

// ?web=1: the same village inside the web dashboard (read-only; see web_mode.js).
const LOC = globalThis.location || { search: "", origin: "" };
const WEB = isWebMode(LOC.search);
if (WEB) document.body?.classList.add("web");
const AGENTS = agentMode(LOC.search);   // null | "agents" | "demo"
const villageHour = () => { const d = new Date(); return AGENTS ? d.getHours() + d.getMinutes() / 60 : hourSGT(); };
const HOUR = Number(new URLSearchParams(LOC.search || "").get("hour") || NaN);   // preview a time of day

const BASE = WEB ? webBase(LOC.search, LOC.origin) : DASHBOARD_BASE;
const STATE_URL = `${BASE}/api/state`;
const GROUND_H = 110;      // visible ground in the 160px strip (~50px transparent sky)
const PET_SIZE = 64;       // 2x integer scale for 32x32 pixel art
const WORK_OFF = 40;       // working/sleeping pet stands this far right of station center
const WANDER_L = 70;
const WANDER_R = 80;
const FIRE_GATHER_CHANCE = 0.3;   // idle wander picks a campfire seat this often
const VISIT_CHANCE = 0.3;         // ...or walks over to an idle friend
const VISIT_MAX = 300;            // only visit friends this close to its own desk, so nobody drifts across the village
const VISIT_GAP = 46;             // how close visitors stand
const CHAT_MS = 6000;

const tauri = () => window.__TAURI__;
const inv = (cmd, args) => {
  if (WEB) {
    const msg = webMessageFor(cmd, args);
    if (msg && window.parent !== window) window.parent.postMessage(msg, LOC.origin);
    return Promise.resolve(null);
  }
  try {
    const f = tauri()?.core?.invoke;
    return f ? f(cmd, args).catch(() => null) : Promise.resolve(null);
  } catch { return Promise.resolve(null); }
};

const canvas = document.getElementById("c");
const ctx = canvas.getContext("2d");
let W = 0, H = 0, dpr = 1;
// Phones are 3x, but the village is pixel art drawn at 2x: a 3x canvas cost twice the drawing work (measured 22% vs 12%
// of one core on a 390 px wide phone page) for a picture that looks the same. The desktop keeps the screen's own scale.
const MAX_WEB_DPR = 2;
const canvasDpr = () => (WEB ? Math.min(window.devicePixelRatio || 1, MAX_WEB_DPR) : window.devicePixelRatio || 1);
// Phones on the web: the village is cut into stacked rows. viewW = visible width; W = whole village (viewW * rows); H = one row.
let viewW = 0, rows = 1;
// Strips narrower than the village (small or heavily scaled monitors) show all of it, scaled down and standing on the bottom edge.
let zoom = 1;
let state = null;
let lulu = { mode: "off", engine_state: "stopped", pickup_running: false };
let reviews = 0, queue = 0;
const jobsSeen = new Map();       // claimed job -> when we first saw it
const calmed = new Set();         // stuck jobs you already clicked: keep the sign, stop the jumping
let stuck = [];
const stuckFor = (p) => stuck.find((j) => isPetsWorker(p.id, j.worker)) ?? null;
/** Agent village: sessions waiting for an answer raise the same alarm as a stuck job. */
const callsForHelp = (s) => s.workers.filter((w) => w?.attention).map((w) => ({
  key: `${w.id}|${w.attention.since}`, worker: w.id, title: w.project || w.id, bubble: "NEEDS YOU!", note: w.attention.text,
}));
let hudBusy = false;
const villageFx = createEffects();
let sgtHour = HOUR >= 0 && HOUR < 24 ? HOUR : villageHour();
let focusMode = false;

// ---- sprites: bundled ./sprites/<prefix>_<state>_f<1|2>.png (100% offline-safe, fallback to idle_f1) ----
const sprites = {};
for (const w of WORKERS) {
  sprites[w.id] = {};
  for (const st of SPRITE_STATES) {
    const frames = new Array(SPRITE_FRAMES.length).fill(null);
    sprites[w.id][st] = frames;
    for (let i = 0; i < SPRITE_FRAMES.length; i++) {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => { frames[i] = img; };
      img.onerror = () => { frames[i] = null; };
      img.src = spriteAssetUrl(w.sprite, st, SPRITE_FRAMES[i]);
    }
  }
}

function isLoaded(img) {
  return Boolean(img && img.complete && img.naturalWidth > 0);
}

function getPetSprite(p, frameIdx) {
  const bank = sprites[p.id];
  if (!bank) return null;
  const pair = bank[spriteStateFor(p.mood)];
  if (pair) {
    if (isLoaded(pair[frameIdx])) return pair[frameIdx];
    if (isLoaded(pair[1 - frameIdx])) return pair[1 - frameIdx];
  }
  const idle = bank.idle;
  if (idle) {
    if (isLoaded(idle[0])) return idle[0];
    if (isLoaded(idle[1])) return idle[1];
  }
  return null;
}

// ---- layout helpers ----
const groundY = () => H - GROUND_H;

// One layout for everything that stands still (strip_layout.js), rebuilt only when the size changes.
let sceneryKey = "";
let sceneryCache = null;
function currentScenery() {
  const key = `${W}x${H}`;
  if (key !== sceneryKey) {
    sceneryKey = key;
    sceneryCache = sceneryLayout(W, groundY(), BOARD_W, WORKERS);
  }
  return sceneryCache;
}
function slotCenter(i) {
  return currentScenery().centers[i];
}
const workSpot = (p) => slotCenter(p.slot) + WORK_OFF;

// ---- pets ----
const pets = WORKERS.map((w, i) => ({
  ...w,
  slot: i,
  x: 0,
  fy: 58 + (i % 2) * 8,     // foot Y offset below groundY()
  dir: 1,
  target: null,
  wait: 0,
  moving: false,
  mode: "offline",
  mood: "offline",
  feelings: createFeelings(),
  hungryJob: false,         // picked up a job; eats when it reaches the desk
  roam: false,              // current walk may leave the home patch (campfire or a friend)
  friend: null,
  chatUntil: 0,
  prevMode: null,
  trip: createTrip(),
  task: "",
  taskSrc: null,
  bob: Math.random() * 6,
  stepAcc: 0,
}));

// Home village badges: worked out from the job history, kept in this browser once earned, shown on the pet card.
const BADGE_STORE = "pv-home-badges";
function giveHomeBadges(st) {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(BADGE_STORE) || "{}"); } catch { /* start fresh */ }
  const { saved: next, list } = keepBadges(st, saved);
  try { localStorage.setItem(BADGE_STORE, JSON.stringify(next)); } catch { /* private mode: badges last until reload */ }
  homeBadges = list;
}
let homeBadges = {};                                  // petId -> badges, read by the pet card

// "While you were away": greet once per absence of 4+ hours (welcome_back.js). The last look is saved each minute.
const LOOK_STORE = "pv-last-look";
let welcome = null, lookSavedAt = 0;
document.addEventListener?.("visibilitychange", () => { if (!document.hidden) { lookSavedAt = 0; wokeUp(); } });   // back on the page: check again
function noteLook(st) {
  if (document.hidden) return;                          // a background tab is not a look
  const now = Date.now();
  if (!lookSavedAt) {                                   // first data since the strip or page opened
    let last = NaN;
    try { last = Number(localStorage.getItem(LOOK_STORE)); } catch { /* no storage */ }
    const w = welcomeBack(st.history, last || NaN, now);
    if (w) welcome = { ...w, until: now + WELCOME_MS };
  }
  if (now - lookSavedAt >= 60e3) {
    lookSavedAt = now;
    try { localStorage.setItem(LOOK_STORE, String(now)); } catch { /* private mode */ }
  }
}

// What the pet shows (it may be a tagged helper like lulu-aider while that one works) ...
function workerState(p) {
  return findShownWorker(state?.workers, p.id);
}
// ... and the worker its on/off buttons switch (always the pet's own).
function controlWorker(p) {
  return findWorkerForPet(state?.workers, p.id);
}

function petMode(p) {
  const ws = workerState(p);
  if (!ws) return "offline";
  const overlay = toggleCtl.getOverlay(ws.id);
  return resolvePetMode(ws, { optimisticMode: overlay.optimisticMode });
}

// Memoised per worker snapshot so the label is not rebuilt every frame.
function taskLabel(p) {
  const ws = workerState(p);
  if (ws !== p.taskSrc || !p.task) {
    p.taskSrc = ws;
    p.task = ws ? (typeof ws.bubble === "string" && ws.bubble ? ws.bubble.toUpperCase().slice(0, 18) : bubbleLabel(ws)) : "";
  }
  return p.task;
}

const landmarks = () => currentScenery().landmarks;

const isFree = (p) => p.mode === "idle" && p.trip.phase === PHASE.FREE;
/** An idle friend nearby who isn't already chatting. */
function pickFriend(p, now) {
  const near = pets.filter((q) => q !== p && isFree(q) && q.chatUntil < now && !q.friend && Math.abs(q.x - slotCenter(p.slot)) <= VISIT_MAX);
  return near.length ? near[Math.floor(Math.random() * near.length)] : null;
}
/** The visitor has arrived: if the friend is still there, both stop, face each other and chat. */
function startChat(p, now) {
  const q = p.friend;
  p.friend = null;
  if (!q || !isFree(q) || Math.abs(q.x - p.x) > VISIT_GAP * 1.8) return;
  for (const a of [p, q]) {
    a.chatUntil = now + CHAT_MS;
    a.target = null;
    a.roam = false;
    a.friend = null;
    a.wait = CHAT_MS / 1000;
    a.moving = false;
  }
  p.dir = q.x > p.x ? 1 : -1;
  q.dir = -p.dir;
}

const readMood = (p, now) => moodFor({ mode: p.mode, feelings: p.feelings, worker: workerState(p), slot: p.slot, now });

function stepPets(dt) {
  const now = Date.now();
  for (const p of pets) {
    p.mode = petMode(p);
    const ev = classifyModeChange(p.prevMode, p.mode);
    p.prevMode = p.mode;
    if (ev) p.trip = applyTripEvent(p.trip, ev);
    if (ev) p.hungryJob = ev === "claim";
    if (p.hungryJob && p.mode === "working" && p.trip.phase === PHASE.FREE) { p.hungryJob = false; p.feelings = feel(p.feelings, "started", now); }
    p.mood = readMood(p, now);
    if (!isFree(p)) { p.chatUntil = 0; p.friend = null; p.roam = false; }
    if (p.mode === "working") taskLabel(p); else { p.task = ""; p.taskSrc = null; }
    p.bob += dt * 6;

    const home = slotCenter(p.slot);
    const minX = Math.max(BOARD_W + 20, home - WANDER_L);
    const maxX = Math.min(W - 20, home + WANDER_R);

    const lm = landmarks();
    const step = stepTrip(
      p.trip,
      p.x,
      { pending: lm.pending.spotX, station: workSpot(p), mailbox: lm.mailbox.spotX, home },
      dt
    );
    p.trip = step.trip;
    if (step.goalX != null) {
      // Trip leg: walk the road at a steady pace, then face the landmark while dwelling.
      const walkFy = 58 + (p.slot % 2) * 8;
      const fdy = walkFy - p.fy;
      p.fy = Math.abs(fdy) > 0.5 ? p.fy + Math.max(-45 * dt, Math.min(45 * dt, fdy)) : walkFy;
      const tdx = step.goalX - p.x;
      if (Math.abs(tdx) > 1.5) {
        p.x += Math.max(-TRIP_SPEED * dt, Math.min(TRIP_SPEED * dt, tdx));
        p.dir = tdx > 0 ? 1 : -1;
        p.moving = true;
      } else {
        p.x = step.goalX;
        if (step.facing) p.dir = step.facing;
        p.moving = false;
      }
      p.target = null;
      p.wait = 0;
      continue;
    }

    const atStation = p.mode === "working" || p.mode === "offline" || p.mode === "sleeping";
    const targetFy = atStation ? 44 : 58 + (p.slot % 2) * 8;
    const dy = targetFy - p.fy;
    if (Math.abs(dy) > 0.5) {
      p.fy += Math.max(-45 * dt, Math.min(45 * dt, dy));
    } else {
      p.fy = targetFy;
    }

    if (atStation) {
      const tx = workSpot(p);
      const dx = tx - p.x;
      if (Math.abs(dx) > 1.5) {
        p.x += Math.max(-80 * dt, Math.min(80 * dt, dx));
        p.dir = dx > 0 ? 1 : -1;
        p.moving = true;
      } else {
        p.x = tx;
        p.dir = -1;               // face the station
        p.moving = Math.abs(dy) > 0.5;
      }
      p.target = null;
      continue;
    }

    if (p.wait > 0) {
      p.wait -= dt;
      p.moving = Math.abs(dy) > 0.5;
      continue;
    }
    if (p.target != null && !p.roam) p.target = Math.max(minX, Math.min(maxX, p.target));
    if (p.target == null || Math.abs(p.target - p.x) < 2) {
      if (p.target != null) {
        p.target = null;
        p.wait = (p.roam ? 4 : 1.5) + Math.random() * 3.5;   // linger longer by the fire
        p.roam = false;
        p.moving = false;
        if (p.friend) startChat(p, now);
        continue;
      }
      const dice = Math.random(), friend = dice >= FIRE_GATHER_CHANCE && dice < FIRE_GATHER_CHANCE + VISIT_CHANCE ? pickFriend(p, now) : null;
      p.roam = dice < FIRE_GATHER_CHANCE || Boolean(friend);
      if (friend) {
        p.friend = friend;
        p.target = Math.max(BOARD_W + 20, Math.min(W - 20, friend.x + (p.x < friend.x ? -VISIT_GAP : VISIT_GAP)));
        friend.wait = Math.max(friend.wait, 6);              // it saw you coming
      } else if (p.roam) {
        p.target = Math.max(BOARD_W + 20, Math.min(W - 20, fireSeat(fireX(), p.slot)));   // warm up by the campfire
      } else {
        p.target = minX + Math.random() * Math.max(10, maxX - minX);
      }
    }
    const newDir = p.target > p.x ? 1 : -1;
    p.dir = newDir;
    // smooth pixel steps: advance in whole-pixel increments
    p.stepAcc += 28 * dt;
    const whole = Math.floor(p.stepAcc);
    if (whole > 0) {
      p.stepAcc -= whole;
      p.x += newDir * whole;
    }
    p.moving = true;
  }
}

// ---- drawing primitives ----
function px(x, y, w, h, c) {
  ctx.fillStyle = c;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

// ---- pets ----
function petRect(p) {
  const footY = groundY() + p.fy;
  const lift = p.floating ? 10 : -petGroundOffset(p.floating, p.mode);
  const top = Math.max(0, footY - PET_SIZE - lift);
  return [Math.round(p.x - PET_SIZE / 2), Math.round(top), PET_SIZE, PET_SIZE];
}

function drawFallbackPet(p, drawTop) {
  const bottom = drawTop + PET_SIZE;
  px(-15, bottom - 26, 30, 22, p.color);
  px(-11, bottom - 40, 22, 16, p.color);
  px(-11, bottom - 46, 5, 6, p.color);
  px(6, bottom - 46, 5, 6, p.color);
  if (!p.floating) {
    px(-11, bottom - 4, 7, 4, "#3b2c22");
    px(4, bottom - 4, 7, 4, "#3b2c22");
  }
  if (p.mode === "sleeping" || p.mode === "offline") {
    px(-7, bottom - 33, 4, 2, "#111");
    px(3, bottom - 33, 4, 2, "#111");
  } else {
    px(-6, bottom - 35, 3, 3, "#111");
    px(3, bottom - 35, 3, 3, "#111");
  }
}

const textWidthCache = new Map();
function textWidth(text) {
  let w = textWidthCache.get(text);
  if (w === undefined) {
    ctx.font = "bold 8px Consolas, monospace";
    w = Math.ceil(ctx.measureText(text).width);
    if (textWidthCache.size > 64) textWidthCache.clear();
    textWidthCache.set(text, w);
  }
  return w;
}

function bubbleText(p) {
  // the greeting is short-lived, so it goes first; a stuck job keeps its bubble afterwards
  if (welcome && welcome.petId === p.id) { if (Date.now() < welcome.until) return welcome.text; welcome = null; }
  const sj = stuckFor(p);
  if (sj) return sj.bubble || stuckBubble(sj);
  if (p.trip.phase === PHASE.DELIVER) return "DELIVERED!";
  if (p.mode === "working" && p.trip.phase === PHASE.FREE) return p.task;
  const ws = workerState(p);
  if (ws?.your_turn && ws.bubble) return ws.bubble.toUpperCase().slice(0, 18);   // agent village: finished, waiting for you
  if (!AGENTS && (p.mode === "sleeping" || p.mode === "offline") && dreamingNow(p.slot, Date.now())) return dreamText(state?.history, p.id);
  return "";
}

function drawBubbles(requests, now) {
  if (requests.length === 0) return;
  const boxes = layoutBubbles(
    requests.map((r) => ({ key: r.p.id, anchorX: r.p.x, textW: textWidth(r.text), bottom: r.bottom })),
    W
  );
  const hop = Math.floor(now / 500) % 2;
  ctx.font = "bold 8px Consolas, monospace";
  ctx.textAlign = "left";
  for (const { p, text, alarm, dream } of requests) {
    const b = boxes.get(p.id);
    const by = b.y - (dream ? 0 : hop);              // dreams float still
    px(b.x, by, b.w, BUBBLE_H, "#2a211c");
    px(b.x + 1, by + 1, b.w - 2, BUBBLE_H - 2, alarm ? "#ffd0c4" : dream ? "#e6defa" : "#fff4d6");
    px(b.x + 1, by + 1, 3, BUBBLE_H - 2, alarm ? "#e0533d" : dream ? "#8a78c0" : p.stone.base);
    px(b.x + 3, by + 1, 1, BUBBLE_H - 2, alarm ? "#9c2f22" : dream ? "#5a4a8a" : p.stone.shadow);
    px(b.tailX - 2, by + BUBBLE_H, 5, 1, "#2a211c");
    px(b.tailX - 1, by + BUBBLE_H + 1, 3, 1, "#2a211c");
    px(b.tailX - 1, by + BUBBLE_H - 1, 3, 1, "#fff4d6");
    ctx.fillStyle = "#2a211c";
    ctx.fillText(text, b.x + 6, by + 9);
  }
}

function drawParcel(x, y) {
  x = Math.round(x); y = Math.round(y);
  px(x - 5, y - 4, 10, 8, "#c9a56a");
  px(x - 5, y - 4, 10, 2, "#e3c78e");
  px(x - 5, y + 2, 10, 2, "#8a6a43");
  px(x - 1, y - 4, 2, 8, "#d9534f");
}

function drawSparkles(cx, cy, progress) {
  const spec = [[-14, 0], [12, -4], [-6, -10], [8, -14], [0, -18]];
  spec.forEach(([ox, oy], i) => {
    const phase = (progress * 1.6 + i * 0.17) % 1;
    const size = phase < 0.5 ? 2 : 1;
    px(cx + ox, cy + oy - phase * 14, size, size, i % 2 ? "#fff6c0" : "#ffd36b");
  });
}

const HEART = ["rr.rr", "rrrrr", ".rrr.", "..r.."], NOTE = [".kkk", ".k.k", ".k..", "kk.."], DOTS = ["....", "....", "k.k.k"];
const MARK = { r: "#ff5d7c", k: "#2a211c", w: "#ffffff", a: "#e0533d" };
const BANG = [".kkk.", "kaaak", "kawak", "kawak", "kaaak", "kawak", "kaaak", ".kkk."];
/** Small marks drawn in 2px pixels, like the pets. */
function drawMark(rows, x, y) {
  rows.forEach((row, j) => [...row].forEach((ch, i) => { if (MARK[ch]) px(x + i * 2, y + j * 2, 2, 2, MARK[ch]); }));
}
function drawHearts(p, top, left) {
  [[-34, 0], [26, 0.33], [-26, 0.66], [32, 0.9]].forEach(([dx, ph]) => {
    const f = (1 - left / 2600 + ph) % 1;
    ctx.globalAlpha = Math.min(1, (1 - f) * 1.6);
    drawMark(HEART, p.x + dx - 5 + Math.sin(f * 6) * 3, top + 40 - f * 34);
  });
  ctx.globalAlpha = 1;
}
/** Red "!" signs waving on both sides. */
function drawAlarm(p, top, now) {
  const wave = Math.floor(now / 260) % 2;
  drawMark(BANG, p.x - 42, top + 14 + (wave ? 0 : 4));
  drawMark(BANG, p.x + 32, top + 14 + (wave ? 4 : 0));
}
/** Two friends take turns: a little cloud with dots, a tune or a heart. */
function drawChat(p, top, now) {
  const turn = Math.floor(now / 1100);
  if ((turn + (p.dir > 0 ? 1 : 0)) % 2) return;
  const x = Math.round(p.x + p.dir * 12 - 9), y = Math.max(2, top - 4);
  px(x, y + 1, 18, 12, "#2a211c"); px(x + 1, y, 16, 14, "#2a211c");
  px(x + 1, y + 1, 16, 12, "#fff4d6");
  px(x + 7, y + 13, 4, 2, "#fff4d6"); px(x + 6, y + 14, 1, 1, "#2a211c"); px(x + 11, y + 14, 1, 1, "#2a211c"); px(x + 7, y + 15, 4, 1, "#2a211c");
  drawMark([DOTS, NOTE, HEART][Math.floor(turn / 2 + p.slot) % 3], x + 4, y + 3);
}

function drawPet(p, now) {
  const footY = groundY() + p.fy;
  let by = 0;
  if (p.floating) {
    by = -8 + Math.round(Math.sin(now / 480 + p.slot) * 4);
  } else if (p.moving) {
    by = Math.sin(p.bob * 2.2) > 0 ? -1 : 0;
  }
  const sj = stuckFor(p), alarm = sj && !calmed.has(sj.key);
  if (alarm) by -= Math.round(Math.abs(Math.sin(now / 190)) * 6);   // jumps up and down for help
  const petting = p.feelings.petUntil - Date.now();
  if (petting > 0 && p.mode !== "offline" && p.mode !== "sleeping") by -= Math.round(Math.abs(Math.sin(petting / 210)) * 7);

  ctx.save();
  const shadowRx = p.floating ? 11 : 16;
  const shadowRy = p.floating ? 3 : 4;
  ctx.fillStyle = p.mode === "offline" ? "rgba(28,20,12,0.18)" : "rgba(28,20,12,0.34)";
  ctx.beginPath();
  ctx.ellipse(Math.round(p.x), Math.round(footY - 2), shadowRx, shadowRy, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const frameMs = p.mode === "working" ? 260 : 480;
  const frameIdx = Math.floor((now + p.slot * 130) / frameMs) % 2;
  const img = getPetSprite(p, frameIdx);
  const groundOffset = img ? petGroundOffset(p.floating, p.mode) : 0;
  const drawTop = Math.round(footY - PET_SIZE + by + groundOffset);

  ctx.save();
  ctx.translate(Math.round(p.x), 0);
  if (shouldFlipSprite(p.sprite, p.dir)) ctx.scale(-1, 1);
  if (img) {
    ctx.imageSmoothingEnabled = false;
    const sc = PET_SIZE / img.naturalHeight;
    const dw = Math.round(img.naturalWidth * sc);
    ctx.drawImage(img, -Math.round(dw / 2), drawTop, dw, PET_SIZE);
  } else {
    drawFallbackPet(p, drawTop);
  }
  ctx.restore();

  const phase = p.trip.phase;
  if (phase === PHASE.TO_MAILBOX) {
    drawParcel(p.x + p.dir * 18, drawTop + 36);
  } else if (phase === PHASE.DELIVER) {
    const prog = dwellProgress(p.trip);
    const mb = landmarks().mailbox;
    const sx = p.x + p.dir * 18, sy = drawTop + 36;
    const ex = mb.cx, ey = mb.rect[1] + 24;
    if (prog < 0.6) {
      const k = prog / 0.6;
      drawParcel(sx + (ex - sx) * k, sy + (ey - sy) * k - Math.sin(k * Math.PI) * 8);
    }
    drawSparkles(Math.round(mb.cx), mb.rect[1] + 10, prog);
  }

  if (p.mode === "offline" || p.mode === "sleeping") {
    const t = now / 700;
    ctx.fillStyle = "#cfd8ff";
    ctx.textAlign = "left";
    for (let k = 0; k < 3; k++) {
      const f = (t + k / 3) % 1;
      ctx.globalAlpha = 1 - f;
      ctx.font = `bold ${9 + k * 3}px Consolas, monospace`;
      ctx.fillText("z", Math.round(p.x + 10 + k * 7 + Math.sin(f * 6) * 2), Math.round(drawTop + 14 - f * 22));
    }
    ctx.globalAlpha = 1;
  }
  if (alarm) drawAlarm(p, drawTop, now);
  if (petting > 0) drawHearts(p, drawTop, petting);
  if (p.chatUntil > Date.now()) drawChat(p, drawTop, now);
  return drawTop;
}

// ---- world landmarks: hero buildings, Pending sign, and Review mailbox ----
const buildingRects = () => currentScenery().heroes;

function landmarkRects() {
  const lm = landmarks();
  return [lm.pending.rect, lm.mailbox.rect, ...Object.values(buildingRects())];
}

const tipEl = document.getElementById("village-tip");
function buildingUnder(e) {
  const id = buildingAt(buildingRects(), e.clientX, e.clientY);
  return id ? diegeticBuildings(state).find((b) => b.id === id) : null;
}
function showTip(b, e) {
  if (!tipEl) return;
  if (!b) { tipEl.hidden = true; return; }
  tipEl.textContent = b.tooltip;
  tipEl.hidden = false;
  const w = tipEl.offsetWidth;
  tipEl.style.left = `${Math.max(4, Math.min(viewW - w - 4, e.clientX - w / 2))}px`;
  tipEl.style.top = `${Math.max(2, e.clientY - tipEl.offsetHeight - 10)}px`;
}
function runBuildingAction(b) {
  const a = b.action;
  if (a.type === "research") openResearch(a.tab);
  else if (a.type === "workers") { if (WEB) inv("open_workers"); else workersBtn.click(); }
  else inv("focus_main");
}

// ---- scenery (village_scene.js), fireflies, job animations ----
const scene = createScene();
const fireX = () => currentScenery().fire.x;
let hudLeft = Infinity;   // desktop button bar: name boards under it move up onto the path

function drawScene(now) {
  const own = AGENTS ? state?.signs : null;     // the agent village brings its own signs
  const signs = Object.fromEntries(diegeticBuildings(state).map((b) => [b.id, { label: b.label, frame: b.frame }]));
  scene.paint(ctx, {
    W, layout: currentScenery(), modes: pets.map((p) => p.mode), hour: sgtHour, sky: WEB, signs, weather, festival,
    ...(own ? { board: { ...own.board, busy: own.board.label !== "0", notes: 0 }, post: { ...own.post, busy: own.post.label !== "0" } } : {
    board: { label: formatCount(queue), busy: queue > 0, notes: pendingNotes(queue) },
    post: { label: formatCount(reviews), busy: reviews > 0 } }),
  }, now);
  const label = own ? `Agents Village. ${state.workers.filter((w) => w.online).map((w) => `${w.name}: ${w.project}, ${w.attention ? "needs you" : w.state}`).join(". ") || "Everyone is asleep"}.`
    : `Agents Village. Research ${signs.library.label}. Jobs active and pending ${signs.forge.label}. Workers online ${signs.watchtower.label}. ${reviews} to review.${stuck.length ? ` Stuck: ${stuck.map((j) => j.title).join(", ")}.` : ""}`;
  if (label !== sceneLabel) canvas.setAttribute("aria-label", sceneLabel = label);
}
let sceneLabel = "";

const preview = previewOf(LOC.search);
let weather = preview.weather || "clear";
let festival = preview.festival;
async function pollWeather() {
  if (!preview.festival) festival = festivalAt(Date.now(), { local: !!AGENTS });   // the agent village goes by the viewer's own date
  if (preview.weather || AGENTS) return;    // the agent village never calls the internet
  try {
    const r = await fetch(WEATHER_URL, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
    if (r.ok) weather = weatherFor(await r.json());
  } catch { /* offline: keep the last weather */ }
}

function drawFireflies(now) {
  for (const ff of firefliesAt(now / 1000, W, groundY(), darkAt(sgtHour))) {
    if (!ff.on) continue;
    ctx.globalAlpha = ff.alpha; px(ff.x - 1, ff.y - 1, 3, 3, "#e8f58a");
    ctx.globalAlpha = 1; px(ff.x, ff.y, 1, 1, "#f6ffb0");
  }
}

const PLANE_BITS = [
  ".............kk.....", "......rrrr...rr.....", ".....rwwwwrrrrw.....", "..rrrrwwwbbwwwwwkk..",
  "yrwwwwwwwwwwwwwwwwkk", ".rrrrrrrrrrrrrrrwk..", "...kk.rwwwwr.kk.....", ".....kk....kk.......",
];
const PLANE_PAL = { w: "#f6f2e8", r: "#e5534b", k: "#3a3550", y: "#f2c14e", b: "#7fb7e8" };
function drawPlane(pl) {
  const x = planeX(pl, villageFx.t);
  if (x == null) return;
  const y = Math.round(pl.y + Math.sin(villageFx.t * 3 + pl.t0) * 1.2), flip = pl.dir < 0;
  PLANE_BITS.forEach((row, ry) => {
    for (let i = 0; i < row.length; i++) {
      const ch = row[flip ? row.length - 1 - i : i];
      if (ch !== ".") px(x + i, y + ry, 1, 1, PLANE_PAL[ch]);
    }
  });
}

function drawJobAnimations() {
  villageFx.planes.forEach(drawPlane);
  for (const pk of villageFx.packets) {
    const q = packetPos(pk, villageFx.t);
    px(q.x - 3, q.y - 3, 7, 6, "#7fb7e8"); px(q.x, q.y - 3, 1, 6, "#e5534b"); px(q.x - 3, q.y - 1, 7, 1, "#e5534b");
  }
  for (const b of villageFx.bursts) {
    for (const s of burstSparks(b, villageFx.t)) { ctx.globalAlpha = s.alpha; px(s.x - 1, s.y, 3, 1, s.color); px(s.x, s.y - 1, 1, 3, s.color); }
  }
  ctx.globalAlpha = 1;
}

function runJobEvents(prev, next) {
  const gy = groundY();
  for (const ev of jobEvents(prev, next)) {
    const p = pets.find((q) => isPetsWorker(q.id, ev.id));
    if (!p) continue;
    if (ev.type === "handoff") {
      const forge = buildingRects().forge;
      triggerEffect(villageFx, ev, { from: { x: forge[0] + forge[2] / 2, y: forge[1] + forge[3] }, to: { x: workSpot(p), y: gy + 30 } });
    } else {
      triggerEffect(villageFx, ev, { x: Math.round(p.x), y: gy + 20, W });
      p.feelings = feel(p.feelings, "done", Date.now());
    }
  }
  for (const o of jobOutcomes(prev, next)) {
    const p = pets.find((q) => isPetsWorker(q.id, o.worker));
    if (p) p.feelings = feel(p.feelings, o.type, Date.now());
  }
}

function draw(now = performance.now()) {
  if (canvasDpr() !== dpr || window.innerWidth !== viewW || window.innerHeight !== H * rows) {
    resize(false);
  }
  if (rows === 1) {
    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, H * (1 - zoom) * dpr);
    paintVillage(now);
    return;
  }
  for (let r = 0; r < rows; r++) {
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, -r * viewW * dpr, r * H * dpr);
    ctx.beginPath();
    ctx.rect(r * viewW, 0, viewW, H);
    ctx.clip();
    paintVillage(now);
    ctx.restore();
  }
}

function paintVillage(now) {
  ctx.clearRect(0, 0, W, H);   // transparent sky: nothing drawn above scenery
  drawScene(now);
  const requests = [];
  for (const p of [...pets].sort((a, b) => (a.fy - b.fy) || (a.x - b.x))) {
    const drawTop = drawPet(p, now);
    const text = bubbleText(p);
    if (text) requests.push({ p, text, alarm: Boolean(stuckFor(p)), dream: text.startsWith("ZZ "), bottom: drawTop + 4 - 5 });
  }
  scene.rain(ctx, { W, weather }, now);
  scene.names(ctx, pets.map((p) => ({ name: p.name, level: workerState(p)?.level, x: slotCenter(p.slot), raised: slotCenter(p.slot) + 26 > hudLeft })));
  drawBubbles(requests, now);
  drawFireflies(now);
  drawJobAnimations();
  if (AGENTS !== "demo") drawNoSignal();
}

// 30 frames a second is plenty for 2-frame pixel art and roughly halves the work of an always-on strip
// (a 144 Hz screen would otherwise draw it 144 times a second); a still village gets 15 (src/frame_rate.js).
// ?fps=60 brings back the old rate.
const FIXED_FPS = fpsFromQuery(LOC.search);
let last = performance.now() - 1000;                  // the first picture is drawn at once, not after a sleep
// On a phone the village scrolls out of sight while you read the list below it; browsers keep drawing
// same-site frames anyway. Out of sight, skip the pictures (pets wait) and look again twice a second.
let outOfSight = false;
if ((WEB || AGENTS) && typeof IntersectionObserver === "function") {
  new IntersectionObserver((seen) => { outOfSight = !seen[seen.length - 1].isIntersecting; }).observe(canvas);
}
// The desktop strip hides itself during fullscreen games and when you hide it from the tray. Don't draw a hidden
// window: ask Tauri once a second (a failed question counts as shown, so the village can never get stuck blank).
let stripHidden = false;
const stripWin = !WEB ? tauri()?.window?.getCurrentWindow?.() : null;
if (stripWin?.isVisible) {
  setInterval(() => {
    Promise.resolve(stripWin.isVisible()).then((v) => {
      const wasHidden = stripHidden;
      stripHidden = v === false;
      if (wasHidden && !stripHidden) wokeUp();         // back after a game: fresh news at once, no false no-signal
    }, () => { stripHidden = false; });
  }, 1000);
}
// Hidden during a game: ask the server every 30 s instead of every 5 s (less network traffic mid-game).
const HIDDEN_POLL_MS = 30_000;
let lastPollStart = 0;
function frame(now) {
  if (outOfSight || stripHidden) {
    last = now;                                          // no catching up and no "woke up" when it comes back
    setTimeout(() => requestAnimationFrame(frame), 500);
    return;
  }
  const want = frameMs({ fixedFps: FIXED_FPS, pets, weather, fx: villageFx });
  if (now - last < want - 2) {                       // not yet time for the next picture: sleep until it is
    const wait = want - (now - last) - 4;
    if (wait > 4) setTimeout(() => requestAnimationFrame(frame), wait); else requestAnimationFrame(frame);
    return;
  }
  if (now - last > 3000 && last > 0) wokeUp();        // frames stopped for a while: the page was asleep
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!(HOUR >= 0 && HOUR < 24)) sgtHour = villageHour();
  stepEffects(villageFx, dt);
  stepPets(dt);
  draw(now);
  requestAnimationFrame(frame);
}

// ---- quick review (desktop only; the web village stays read-only) ----
const reviewEl = document.getElementById("quick-review");
let reviewOpen = false, reviewKey = "";
const quick = createQuickReview({
  send: async (jobId, verdict, note) => {
    const invoke = tauri()?.core?.invoke;
    if (WEB || !invoke) throw new Error("reviewing only works in the desktop app");
    await invoke("review_job", { baseUrl: BASE, jobId, verdict, note });
    pollState();
  },
  onChange: () => renderReview(),
});
function openReview() {
  reviewOpen = true;
  reviewKey = "";
  renderReview();
}
function closeReview() {
  if (!reviewOpen) return;      // a verdict already given is still sent when its 5 seconds are up
  reviewOpen = false;
  reviewEl.hidden = true;
  requestAnimationFrame(() => reportRects(false));
}
function qrButton(cls, label, onClick, title = "") {
  const b = el("button", `qr-btn ${cls}`, label);
  b.type = "button";
  b.title = title;
  b.addEventListener("click", onClick);
  return b;
}
function renderReview() {
  if (!reviewOpen || !reviewEl) return;
  const v = quick.view(), c = v.card;
  const key = JSON.stringify([c, v.at, v.total, v.rejecting, v.error, v.waiting?.title, v.waiting?.verdict]);
  if (key === reviewKey) {      // same job on show: only the countdown moves, so scrolling and clicks are not disturbed
    const n = reviewEl.querySelector?.(".qr-undo");
    if (n && v.waiting) n.textContent = `Undo (${v.waiting.seconds})`;
    return;
  }
  reviewKey = key;
  const full = () => { closeReview(); inv("focus_main"); };
  const head = el("div", "qr-head");
  head.appendChild(el("span", "pp-name", c ? `To review ${v.at + 1}/${v.total}` : "To review"));
  // One line for "what just happened" so the result below never changes size.
  const news = v.waiting ? `${v.waiting.verdict === "approve" ? "Approved" : "Rejected"}: ${v.waiting.title}` : v.error;
  const meta = el("span", `qr-meta${!v.waiting && v.error ? " bad" : ""}`, news || (c ? `${c.category} by ${c.by} for ${c.ownerLabel}` : ""));
  meta.title = news;
  head.appendChild(meta);
  if (v.waiting) head.appendChild(qrButton("qr-undo", `Undo (${v.waiting.seconds})`, () => quick.undo()));
  if (c) {
    if (v.total > 1) head.append(qrButton("nav", "<", () => quick.move(-1), "Previous job"), qrButton("nav", ">", () => quick.move(1), "Next job"));
  }
  head.appendChild(qrButton("nav", "x", closeReview, "Close"));
  const parts = [head];
  if (c) {
    parts.push(el("div", "qr-title", c.title));
    if (c.notice) parts.push(el("pre", "qr-result bad", c.notice));
    else if (!looksLikeMarkdown(c.result)) parts.push(el("pre", "qr-result", c.result));                 // diffs and logs as written
    else { const r = el("div", "qr-result md"); r.innerHTML = markdownLite(c.result); parts.push(r); }   // escaped first: safe
    const row = el("div", "qr-row");
    if (v.rejecting) {
      row.appendChild(el("span", "qr-ask", "Why?"));
      REJECT_REASONS.forEach((r, i) => row.appendChild(qrButton("no", r.label, () => quick.reject(c.id, i), r.note)));
      row.append(qrButton("", "Other...", full, "Opens Agents Village, where you can type a note"), qrButton("", "Back", () => quick.askReason(false)));
    } else {
      row.append(qrButton("ok", "Approve", () => quick.approve(c.id)), qrButton("no", "Reject...", () => quick.askReason(true)), qrButton("", "Open full list", full));
    }
    parts.push(row);
  } else {
    parts.push(el("div", "qr-title", "All done, nothing left to review."));
  }
  reviewEl.replaceChildren(...parts);
  reviewEl.hidden = false;
  const [mx] = toScreenRect(landmarks().mailbox.rect);
  reviewEl.style.left = `${Math.max(4, Math.round(mx - reviewEl.offsetWidth - 8))}px`;
  requestAnimationFrame(() => reportRects(false));
}
setInterval(renderReview, 250);

// ---- hit rects & focus rect ----
let lastRects = "";
function reportRects(force) {
  const hud = document.getElementById("hud").getBoundingClientRect();
  hudLeft = WEB || hud.width <= 0 ? Infinity : hud.left / zoom;
  const extra = [];
  if (hudPopoverEl && !hudPopoverEl.hidden) {
    const hr = hudPopoverEl.getBoundingClientRect();
    extra.push([hr.left, hr.top, hr.width, hr.height]);
  }
  if (popoverEl && !popoverEl.hidden) {
    const pr = popoverEl.getBoundingClientRect();
    extra.push([pr.left, pr.top, pr.width, pr.height]);
  }
  if (reviewOpen) {
    const qr = reviewEl.getBoundingClientRect();
    extra.push([qr.left, qr.top, qr.width, qr.height]);
  }
  const rects = [[hud.left, hud.top, hud.width, hud.height], ...extra, ...[...landmarkRects(), ...pets.map(petRect)].map(toScreenRect)]
    .map((r) => r.map((n) => Math.round(n)));
  const key = JSON.stringify(rects);
  if (!force && key === lastRects) return;
  lastRects = key;
  inv("set_hit_rects", { r: rects });
}

const focusBtn = document.getElementById("focus");
const moreBtn = document.getElementById("more");
let lastFocusRect = "";
function sendFocusRect(force) {
  if (!moreBtn) return;
  // In focus mode the strip is click-through except this rect; the ⋯ button exits focus mode.
  const r = moreBtn.getBoundingClientRect();
  const rect = { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
  const key = JSON.stringify(rect);
  if (!force && key === lastFocusRect) return;
  lastFocusRect = key;
  inv("set_focus_rect", rect);
}

function resize(skipReport) {
  const prevW = W;
  dpr = canvasDpr();
  viewW = window.innerWidth;
  rows = WEB ? villageRows(window.innerHeight) : 1;
  W = viewW * rows;
  zoom = rows === 1 && W > 0 ? Math.min(1, W / MIN_VILLAGE_W) : 1;
  W = Math.round(W / zoom);
  H = window.innerHeight / rows;
  if (WEB) document.body?.classList.toggle?.("rows", rows > 1);
  canvas.width = Math.round(viewW * dpr);
  canvas.height = Math.round(H * rows * dpr);
  if (prevW > 0 && W > 0 && prevW !== W) {
    const ratio = W / prevW;
    for (const p of pets) {
      p.x = Math.max(BOARD_W + 20, Math.min(W - 20, p.x * ratio));
      if (p.target != null) {
        p.target = Math.max(BOARD_W + 20, Math.min(W - 20, p.target * ratio));
      }
    }
  }
  if (!skipReport) {
    reportRects(true);
    requestAnimationFrame(() => sendFocusRect(true));
  }
}
window.addEventListener("resize", () => resize(false));

const villageEvent = (ev) => (rows === 1
  ? { clientX: ev.clientX / zoom, clientY: (ev.clientY - H * (1 - zoom)) / zoom }
  : toVillagePoint(ev, viewW, H));
// Village rect -> screen rect.
const toScreenRect = (r) => (rows === 1
  ? [r[0] * zoom, r[1] * zoom + H * (1 - zoom), r[2] * zoom, r[3] * zoom]
  : toViewRect(r, viewW, H, rows));

// ---- clicks on canvas: pets open an anchored popover, the Village Board opens the Ops Drawer ----
const inRect = (e, r) => e.clientX >= r[0] && e.clientX <= r[0] + r[2] && e.clientY >= r[1] && e.clientY <= r[1] + r[3];
canvas.addEventListener("click", (ev) => {
  const e = villageEvent(ev);
  const pet = [...pets].reverse().find((p) => inRect(e, petRect(p)));
  if (pet) {
    pet.feelings = feel(pet.feelings, "petted", Date.now());
    pet.mood = readMood(pet, Date.now());
    const sj = stuckFor(pet);
    if (sj) calmed.add(sj.key);
    closeReview();
    showTip(null);
    if (popover.station === pet.station) closePopover(); else openPopover(pet);
    return;
  }
  closePopover();
  closeHudPopover();
  const hero = buildingUnder(e);
  if (!WEB && reviewEl && !hero && inRect(e, landmarks().mailbox.rect) && (reviewOpen || quick.view().total || quick.view().waiting)) {
    if (reviewOpen) closeReview(); else openReview();
    return;
  }
  closeReview();
  if (hero) {
    runBuildingAction(hero);
    return;
  }
  if ([landmarks().pending.rect, landmarks().mailbox.rect].some((r) => inRect(e, r))) {
    inv("focus_main");
  }
});
canvas.addEventListener("mouseleave", () => showTip(null));
/** One line about a pet for its hover tip: what it is doing, or what it did last. */
function petTip(p) {
  const last = AGENTS ? "" : lastJobLabel(state?.history, p.id).toLowerCase();
  const won = AGENTS ? 0 : homeBadges[p.id]?.length || 0;
  const doing = stuckFor(p) ? "stuck, needs a look" : p.mode === "working" ? `working${p.task ? ` on ${p.task.replace(/\.+$/, "").toLowerCase()}` : ""}`
    : p.mode === "sleeping" ? "asleep (paused)" : p.mode === "offline" ? "offline" : "ready for a job";
  return [`${p.name}: ${doing}`, p.mode !== "working" && last ? `last job: ${last}` : "", won ? `${won} badge${won === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");
}
canvas.addEventListener("mousemove", (ev) => {
  const e = villageEvent(ev);
  const pet = AGENTS ? null : [...pets].reverse().find((p) => inRect(e, petRect(p)));   // agent cards say it all already
  showTip(pet && popover.station !== pet.station ? { tooltip: petTip(pet) } : buildingUnder(e), ev);
  canvas.style.cursor = pets.some((p) => inRect(e, petRect(p))) || landmarkRects().some((r) => inRect(e, r)) ? "pointer" : "default";
});

// ---- anchored pet popover ----
const popoverEl = document.getElementById("pet-popover");
const popover = { station: null };

function popoverModel(p) {
  const nowMs = Date.now();
  if (AGENTS) return buildAgentModel(workerState(p), { name: p.name, nowMs });
  if (popoverKind(p.station) === "operator") {
    const ws = controlWorker(p);
    return buildOperatorModel(p.station, {
      name: p.name,
      lulu: WEB ? null : lulu,                 // the web cannot see Lulu's engine on the desktop
      worker: ws,
      toggle: toggleCtl.getOverlay(ws?.id ?? p.id),
      nowMs,
    });
  }
  return buildMeterModel(p.station, state, { name: p.name, nowMs, quotaProvider: getJunoQuotaProvider() });
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function renderPopover() {
  const p = pets.find((x) => x.station === popover.station);
  if (!p || !popoverEl) return;
  const m = popoverModel(p);
  popoverEl.replaceChildren();
  const head = el("div", "pp-head");
  head.appendChild(el("span", "pp-name", m.title));
  if (m.pill) head.appendChild(el("span", `pp-pill ${m.pill.tone}`, m.pill.label));
  popoverEl.appendChild(head);

  if (m.kind === "operator") {
    const seg = el("div", "pp-seg");
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", `${m.title} mode`);
    for (const sg of m.segments) {
      const b = el("button", sg.active ? "active" : "", sg.label);
      b.type = "button";
      b.disabled = sg.disabled;
      b.title = sg.title;
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(sg.active));
      b.addEventListener("click", () => onSegment(p, m, sg.mode));
      seg.appendChild(b);
    }
    popoverEl.appendChild(seg);
  } else {
    for (const r of m.rows) {
      const row = el("div", "pp-row");
      row.appendChild(el("span", "pp-label", r.label));
      row.appendChild(el("span", "pp-text", r.text));
      if (r.percent !== null) {
        const bar = el("span", "pp-bar");
        const fill = el("span", `pp-fill ${r.severity && r.severity !== "ok" ? r.severity : ""}`);
        fill.style.width = `${r.percent}%`;
        bar.appendChild(fill);
        row.appendChild(bar);
      }
      popoverEl.appendChild(row);
    }
  }
  const sj = stuckFor(p), ws = workerState(p), note = lowPlan(ws, Date.now()) ? moodNote("hungry", ws) : moodNote(p.mood, ws);   // a pat cheers it up, the plan note stays
  if (sj) popoverEl.appendChild(el("div", "pp-note alarm", sj.note || stuckNote(sj)));
  if (note) popoverEl.appendChild(el("div", "pp-note", note));
  if (m.note) popoverEl.appendChild(el("div", "pp-note", m.note));
  const won = AGENTS ? null : homeBadges[p.id];       // home badges (the agent card lists its own)
  if (won?.length) {
    const b = el("div", "pp-note pp-badges", `Badges: ${won.map((x) => x.name).join(", ")}`);
    b.title = won.map((x) => `${x.name}: ${x.text}`).join("\n");
    popoverEl.appendChild(b);
  }
  positionPopover(p);
}

function positionPopover(p) {
  popoverEl.hidden = false;
  const size = { w: popoverEl.offsetWidth, h: popoverEl.offsetHeight };
  const pos = placePopover({ anchor: toScreenRect(petRect(p)), size, viewport: { w: viewW, h: H * rows } });
  popoverEl.style.left = `${pos.left}px`;
  popoverEl.style.top = `${pos.top}px`;
  popoverEl.dataset.placement = pos.placement;
  popoverEl.style.setProperty("--arrow-x", `${pos.arrowX}px`);
  requestAnimationFrame(() => reportRects(false));
}

async function onSegment(p, m, mode) {
  if (WEB) return;   // read-only on the web
  const act = segmentAction(p.station, m, mode);
  if (!act) return;
  if (act.type === "lulu") {
    const res = await inv("set_goji_mode", { mode: act.mode });
    lulu = res || { ...lulu, mode: act.mode };
    renderHud();
  } else {
    const ws = controlWorker(p);
    const res = await toggleCtl.toggle(act.workerId, ws, { name: p.name });
    if (res && res.ok) pollState();
  }
}

function openPopover(p) {
  popover.station = p.station;
  renderPopover();
  popoverEl.focus({ preventScroll: true });
}

function closePopover() {
  if (popover.station === null) return;
  popover.station = null;
  popoverEl.hidden = true;
  popoverEl.replaceChildren();
  requestAnimationFrame(() => reportRects(false));
}

window.addEventListener("keydown", (e) => { if (e.key === "Escape") { closePopover(); closeHudPopover(); closeReview(); } });
window.addEventListener("blur", () => { closePopover(); closeHudPopover(); });

// ---- HUD ----
const modesEl = document.getElementById("modes");
const statusDotEl = document.getElementById("status-dot");
const workersBtn = document.getElementById("workers");
const queueTextEl = document.getElementById("queue-text");
const openBtn = document.getElementById("open");
const openSubEl = document.getElementById("open-sub");
const needBadgeEl = document.getElementById("need-badge");
const junoImgEl = document.getElementById("mira-img");
const workerTogglesEl = document.getElementById("worker-toggles");
const menuSections = ["workers-section", "queue-section", "open-section"].map((id) => document.getElementById(id)).filter(Boolean);
const morePanelEl = document.getElementById("more-menu");
const junoMeterEl = document.getElementById("mira-meter");
const junoDotEl = document.getElementById("mira-dot");
const junoTextEl = document.getElementById("mira-text");
const junoBarEl = document.getElementById("mira-bar");
const junoBarFillEl = document.getElementById("mira-bar-fill");

// ---- single anchored popover shared by [Workers ▾] and [⋯] ----
const hudPopoverEl = document.getElementById("hud-popover");
const hudPopover = { kind: null };
function positionHudPopover() {
  hudPopoverEl.classList.toggle("wide", hudPopover.kind === "workers");
  hudPopoverEl.classList.toggle("compact", hudPopover.kind === "more");
  hudPopoverEl.hidden = false;
  const { left, top } = hudMenuPlace(document.getElementById("hud").getBoundingClientRect(), { w: hudPopoverEl.offsetWidth, h: hudPopoverEl.offsetHeight }, { w: window.innerWidth, h: window.innerHeight });
  hudPopoverEl.style.left = `${left}px`;
  hudPopoverEl.style.top = `${top}px`;
  requestAnimationFrame(() => reportRects(false));
}
function openHudPopover(kind) {
  closePopover();
  hudPopover.kind = kind;
  for (const sec of menuSections) sec.hidden = kind !== "workers";
  morePanelEl.hidden = kind !== "more";
  workersBtn.setAttribute("aria-expanded", String(kind === "workers"));
  moreBtn.setAttribute("aria-expanded", String(kind === "more"));
  positionHudPopover();
}
function closeHudPopover() {
  if (hudPopover.kind === null) return;
  hudPopover.kind = null;
  hudPopoverEl.hidden = true;
  workersBtn.setAttribute("aria-expanded", "false");
  moreBtn.setAttribute("aria-expanded", "false");
  requestAnimationFrame(() => reportRects(false));
}
function toggleHudPopover(kind) {
  if (hudPopover.kind === kind) closeHudPopover(); else openHudPopover(kind);
}
workersBtn.addEventListener("click", () => toggleHudPopover("workers"));
function setFocusMode(f) {
  focusMode = f;
  focusBtn.classList.toggle("active", focusMode);
  moreBtn.classList.toggle("active", focusMode);
  inv("set_focus_mode", { f: focusMode });
}
moreBtn.addEventListener("click", () => {
  if (focusMode) { setFocusMode(false); closeHudPopover(); return; }
  toggleHudPopover("more");
});

// Clean hook for external Claude/Mira quota telemetry providers.
let customJunoQuotaProvider = null;
function getJunoQuotaProvider() {
  if (typeof customJunoQuotaProvider === "function") return customJunoQuotaProvider;
  if (typeof window.__PET_VILLAGE_JUNO_QUOTA__ === "function") {
    return window.__PET_VILLAGE_JUNO_QUOTA__;
  }
  return null;
}
window.petVillage = Object.freeze({
  setJunoQuotaProvider(fn) {
    customJunoQuotaProvider = typeof fn === "function" ? fn : null;
    renderHud();
  },
});

async function postWorkerMode(workerId, mode) {
  const invoke = tauri()?.core?.invoke;
  if (invoke) {
    return await invoke("set_worker_mode", { workerId, mode });
  }
  const url = `${BASE}/workers/${encodeURIComponent(workerId)}/mode`;
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode }),
  });
  if (!r.ok) {
    throw new Error(`HTTP ${r.status}`);
  }
  const text = await r.text();
  return text.trim() ? JSON.parse(text) : { id: workerId, mode };
}

const toggleCtl = createOptimisticToggleController({
  setWorkerMode: postWorkerMode,
  onUpdate: () => renderHud(),
});

const workerToggleBtns = new Map();
if (workerTogglesEl) {
  for (const rw of REMOTE_WORKERS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip offline";
    btn.dataset.workerId = rw.id;
    btn.disabled = true;
    btn.setAttribute("aria-pressed", "false");

    const img = document.createElement("img");
    img.alt = "";
    img.src = spriteAssetUrl(WORKERS.find((w) => w.id === rw.id)?.sprite || rw.id, spriteStateFor("offline"), 1);
    const labelSpan = document.createElement("span");
    labelSpan.textContent = rw.name;
    const dot = document.createElement("span");
    dot.className = "wtoggle-dot";
    for (const c of [img, labelSpan, dot]) btn.appendChild(c);

    btn.addEventListener("click", async () => {
      const ws = controlWorker(rw);
      if (!ws) return;
      const res = await toggleCtl.toggle(ws.id, ws, { name: rw.name });
      if (res && res.ok) {
        pollState();
      }
    });

    workerTogglesEl.appendChild(btn);
    workerToggleBtns.set(rw.id, { btn, img, rw });
  }
}

let menuWorkersTitle = "";
function renderWorkerToggles() {
  const nowMs = Date.now();
  const toggleStates = [];
  for (const { btn, img, rw } of workerToggleBtns.values()) {
    const ws = findWorkerForPet(state?.workers, rw.id, nowMs);
    const id = ws?.id ?? rw.id;
    const overlay = toggleCtl.getOverlay(id);
    const ts = resolveToggleState(ws, {
      id,
      name: rw.name,
      nowMs,
      ...overlay,
    });
    const chip = workerChipModel(ts, rw.id);
    btn.disabled = chip.disabled;
    btn.setAttribute("aria-pressed", String(ts.isOn));
    btn.classList.toggle("on", chip.dot === "on");
    btn.classList.toggle("paused", chip.dot === "paused");
    btn.classList.toggle("offline", chip.dot === "offline");
    btn.classList.toggle("pending", chip.pending);
    btn.classList.toggle("err", chip.error);
    btn.title = chip.title;
    if (img.dataset.url !== chip.spriteUrl) { img.dataset.url = chip.spriteUrl; img.src = chip.spriteUrl; }
    toggleStates.push(ts);
  }
  const sum = workersSummary(toggleStates);
  menuWorkersTitle = `${sum.active} of ${sum.total} workers active`;
}

function renderJunoMeter() {
  if (!junoMeterEl || !junoTextEl || !junoDotEl) return;
  const m = buildJunoMeterModel(state, {
    nowMs: Date.now(),
    quotaProvider: getJunoQuotaProvider(),
  });
  junoTextEl.textContent = m.compactText;
  const jc = junoChipModel(m);
  junoMeterEl.title = jc.title;
  junoDotEl.className = `mira-dot ${m.status}`;
  if (junoImgEl && junoImgEl.dataset.url !== jc.spriteUrl) { junoImgEl.dataset.url = jc.spriteUrl; junoImgEl.src = jc.spriteUrl; }
  if (junoBarEl && junoBarFillEl) {
    if (m.barPercent !== null) {
      junoBarEl.hidden = false;
      junoBarFillEl.style.width = `${m.barPercent}%`;
      junoBarFillEl.className =
        m.barSeverity && m.barSeverity !== "ok"
          ? `mira-bar-fill ${m.barSeverity}`
          : "mira-bar-fill";
    } else {
      junoBarEl.hidden = true;
      junoBarFillEl.style.width = "0%";
      junoBarFillEl.className = "mira-bar-fill";
    }
  }
}

for (const m of MODES) {
  const b = document.createElement("button");
  b.dataset.mode = m;
  b.textContent = MODE_LABELS[m];
  b.title = describeMode(m);
  b.addEventListener("click", async () => {
    const next = nextModeFromClick(lulu.mode, m);
    if (next == null) return;
    const res = await inv("set_goji_mode", { mode: next });
    if (res) lulu = res; else lulu = { ...lulu, mode: next };
    renderHud();
  });
  modesEl.appendChild(b);
}

// Pixel icons on the section headings and the gear button.
if (typeof document.querySelectorAll === "function") {
  for (const el of document.querySelectorAll("[data-icon]")) el.insertAdjacentHTML("afterbegin", pixelIconSvg(el.dataset.icon));
}
let researchModel = researchBadgeModel(null);
const count0 = (n) => Math.max(0, Math.floor(Number(n) || 0));
function renderHud() {
  for (const b of modesEl.children) b.classList.toggle("active", b.dataset.mode === lulu.mode);
  const p = pillFor(lulu.engine_state, lulu.mode);
  const dot = statusDotFor(lulu.engine_state, { error: Boolean(lulu.error || lulu.last_error) });
  statusDotEl.className = dot.tone;
  statusDotEl.title = `Engine ${p.label}${lulu.mode ? ` · mode ${MODE_LABELS[lulu.mode] || lulu.mode}` : ""}`;
  renderWorkerToggles();
  renderJunoMeter();
  researchModel = researchBadgeModel(state);
  const need = needsAction({ reviews, researchAlert: researchModel.alert });
  const qText = queueText(queue, reviews);
  queueTextEl.textContent = qText;
  queueTextEl.classList.toggle("need", count0(reviews) > 0);
  const ob = openButtonModel({ reviews, researchAlert: researchModel.alert });
  openSubEl.textContent = ob.sub;
  openBtn.classList.toggle("need", ob.action);
  needBadgeEl.hidden = !need;
  workersBtn.classList.toggle("need", need);
  workersBtn.title = `${menuWorkersTitle}. ${qText}${researchModel.alert ? ". Research cap reached" : ""}`;
  if (focusBtn) focusBtn.classList.toggle("active", focusMode);
  moreBtn.classList.toggle("active", focusMode);
  if (hudPopover.kind !== null) positionHudPopover();
  if (popover.station !== null) renderPopover();
  requestAnimationFrame(() => { reportRects(false); sendFocusRect(false); });
}

const monitorBtn = document.getElementById("monitor");
let monitorSwitching = false;
function updateMonitorTooltip(info) {
  if (!monitorBtn || !info) return;
  const idx = (info.index ?? 0) + 1;
  const total = info.total ?? 1;
  const label = info.name ? ` — ${info.name}` : "";
  monitorBtn.title = `Switch monitor (${idx}/${total}${label})`;
}
if (monitorBtn) {
  monitorBtn.addEventListener("click", async () => {
    if (monitorSwitching) return;
    monitorSwitching = true;
    try {
      const info = await inv("cycle_strip_monitor");
      if (info) updateMonitorTooltip(info);
    } finally {
      monitorSwitching = false;
    }
  });
}

if (focusBtn) {
  focusBtn.addEventListener("click", () => {
    setFocusMode(!focusMode);
    closeHudPopover();
  });
}
openBtn.addEventListener("click", () => {
  closeHudPopover();
  const ob = openButtonModel({ reviews, researchAlert: researchModel.alert });
  if (ob.tab) openResearch(ob.tab); else inv("focus_main");
});
document.getElementById("hide").addEventListener("click", () => { closeHudPopover(); inv("hide_strip"); });
function openResearch(tab) {
  try {
    localStorage.setItem("pet-village-research-tab", tab);
  } catch {
    // The Rust event below still selects the requested tab when storage is unavailable.
  }
  inv("open_research", { tab });
}
const versionBtn = document.getElementById("version");
if (versionBtn) {
  versionBtn.addEventListener("click", () => { closeHudPopover(); openResearch("about"); });
  if (!AGENTS) resolveAppVersion({
    getTauriVersion: () => tauri()?.app?.getVersion?.(),
    fetchChangelog: () => fetch("./changelog.json").then((r) => (r.ok ? r.json() : null)),
  }).then((version) => {
    versionBtn.textContent = formatPatchNotesButton(version);
  });
}

// Keep Focus button and Monitor tooltip in sync with tray actions.
try {
  const listen = tauri()?.event?.listen;
  if (listen) {
    Promise.resolve(listen("focus-mode", (e) => {
      focusMode = Boolean(e && e.payload);
      if (focusBtn) focusBtn.classList.toggle("active", focusMode);
      moreBtn.classList.toggle("active", focusMode);
    })).catch(() => {});
    Promise.resolve(listen("strip-monitor-changed", (e) => {
      if (e && e.payload) updateMonitorTooltip(e.payload);
      requestAnimationFrame(() => resize(false));
    })).catch(() => {});
    Promise.resolve(listen("worker-mode-changed", (e) => {
      const payload = e && e.payload;
      if (payload && typeof payload.id === "string" && typeof payload.mode === "string") {
        toggleCtl.setConfirmedMode(payload.id, payload.mode);
        pollState();
      }
    })).catch(() => {});
  }
} catch { /* not in Tauri */ }

// HUD layout changes (content, hide/show) -> re-measure #focus
if (typeof ResizeObserver !== "undefined") {
  new ResizeObserver(() => { sendFocusRect(false); reportRects(false); }).observe(document.getElementById("hud"));
}

function endDrag() {
  if (!hudBusy) return;
  hudBusy = false;
  inv("set_dragging", { d: false });
}
window.addEventListener("mouseup", endDrag);
window.addEventListener("blur", endDrag);

// ---- polling ----
let demo = null;
let firstStateAsk = true;
async function fetchVillageState() {
  if (AGENTS === "demo") {
    demo ||= (await import("./demo_village.js")).createDemo(Date.now());
    return demo.state(Date.now());
  }
  const invoke = tauri()?.core?.invoke;
  if (invoke) {
    const raw = await invoke("fetch_village_state", { url: STATE_URL });
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  }
  if (WEB) {
    // the dashboard page already has it: don't download it twice (at start, wait for the page's first copy)
    const shared = sharedPageState(window) ?? (firstStateAsk ? await waitForPageState(window) : null);
    firstStateAsk = false;
    if (shared) return shared;
  }
  const r = await fetch(STATE_URL, { cache: "no-store" });
  if (!r.ok) throw new Error(r.status);
  return r.json();
}

async function fetchWorkersData() {
  if (WEB) return null;   // the queue API needs a token; /api/state already carries the workers
  const invoke = tauri()?.core?.invoke;
  if (invoke) {
    return await invoke("fetch_workers");
  }
  const r = await fetch(`${BASE}/workers`, { cache: "no-store" });
  if (!r.ok) throw new Error(r.status);
  return r.json();
}

let lastStateOk = 0, signalGrace = 0;
const startedAt = Date.now();
// Back from a background tab, sleep or a long game: timers were paused, so ask at once and give the answer
// a few seconds before calling it "no signal".
function wokeUp() {
  signalGrace = Date.now() + 8000;
  pollState();
}
function drawNoSignal() {
  if (Date.now() < signalGrace) return;
  const text = signalNote(lastStateOk, startedAt, Date.now());
  if (!text) return;
  ctx.font = "bold 8px Consolas, monospace";
  ctx.textAlign = "left";
  const w = Math.ceil(ctx.measureText(text).width) + 12, x = 4, y = 4;
  px(x, y, w, BUBBLE_H, "#2a211c");
  px(x + 1, y + 1, w - 2, BUBBLE_H - 2, "#ffd0c4");
  px(x + 1, y + 1, 3, BUBBLE_H - 2, "#e0533d");
  ctx.fillStyle = "#2a211c";
  ctx.fillText(text, x + 7, y + 9);
}

async function pollState() {
  // A background dashboard tab: coming back asks at once (wokeUp). Not the agent village: its page sends
  // "needs you" alerts from a background tab, and its server is on the same computer anyway.
  if (WEB && !AGENTS && document.hidden) return;
  if (stripHidden && Date.now() - lastPollStart < HIDDEN_POLL_MS) return;
  lastPollStart = Date.now();
  const pollSeq = toggleCtl.beginPoll();
  const [stateRes, workersRes] = await Promise.allSettled([
    fetchVillageState(),
    fetchWorkersData(),
  ]);
  const statePayload = stateRes.status === "fulfilled" ? stateRes.value : null;
  const workersPayload = workersRes.status === "fulfilled" ? workersRes.value : null;
  if (statePayload || workersPayload) lastStateOk = Date.now();   // on the desktop the workers API alone is still news
  if (!statePayload && !workersPayload) return;

  const next = mergeWorkersPayload(statePayload, workersPayload);
  const prevState = state;
  state = next;
  rememberWorkerPets(next?.workers);           // workers the server tags with a pet (lulu-aider) act through that pet
  if (!AGENTS && statePayload) { try { giveHomeBadges(next); } catch (e) { console.warn("badges skipped:", e); } }
  if (!AGENTS && statePayload) noteLook(next);
  if (!AGENTS) attachHomePlans(next);                    // Bram and Nova look hungry when their plan is nearly used up
  if (AGENTS) window.villageState = next;      // the page around the village reads it from here
  runJobEvents(prevState, next);
  if (statePayload) {
    stuck = AGENTS ? callsForHelp(statePayload) : stuckJobs(statePayload, jobsSeen, Date.now());
    for (const key of [...calmed]) if (!stuck.some((j) => j.key === key)) calmed.delete(key);
    quick.update(statePayload);
    renderReview();
  }
  toggleCtl.reconcileFromServer(next.workers, pollSeq);
  if (statePayload) {
    reviews = countReviews(next);
    queue = pendingQueueCount(next);
  }
  renderHud();
}
async function pollGoji() {
  const s = await inv("get_goji_status");
  if (s) { lulu = s; renderHud(); }
}

resize(true);
renderHud();
for (const p of pets) p.x = workSpot(p);
draw();
reportRects(true);
sendFocusRect(true);
inv("strip_ready");
inv("get_strip_monitor").then((info) => {
  if (info) updateMonitorTooltip(info);
});
pollState();
pollGoji();
pollWeather();
setInterval(pollState, AGENTS ? 1200 : 5000);
setInterval(pollWeather, WEATHER_EVERY_MS);
setInterval(pollGoji, 3000);
setInterval(() => { reportRects(false); sendFocusRect(false); }, 400);
requestAnimationFrame(frame);
