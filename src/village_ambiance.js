// Agents Village v0.4.2 ambiance: SGT day/night light, fireflies, the cozy campfire,
// and lightweight job animations (airplane fly-by, handoff packet, harvest burst).
// Pure + deterministic (time is always passed in) so it is unit-testable; drawing lives in village_scene.js and strip.js.

import { diffState } from "./state_diff.js";
import { STONE_PALETTE, STONE_OUTLINE } from "./pet_sprites.js";

// ---- time of day (SGT, UTC+8) ----
export function hourSGT(nowMs = Date.now()) {
  const d = new Date(nowMs + 8 * 3600e3);
  return d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
}

const DARK = [[0, 0.55], [5, 0.55], [6.6, 0.25], [8, 0], [16.4, 0], [18, 0.16], [19.5, 0.42], [21, 0.55], [24, 0.55]];

/** Darkness 0 (full day) .. 0.55 (deep night), piecewise-linear over the SGT hour. */
export function darkAt(h) {
  const hh = ((Number(h) % 24) + 24) % 24;
  for (let i = 0; i < DARK.length - 1; i++) {
    const [h0, v0] = DARK[i], [h1, v1] = DARK[i + 1];
    if (hh >= h0 && hh <= h1) return v0 + ((v1 - v0) * (hh - h0)) / Math.max(1e-6, h1 - h0);
  }
  return 0;
}

export const NIGHT_FIREFLY_AT = 0.3;
export const isNight = (dark) => dark > NIGHT_FIREFLY_AT;

/** Light for the scene painter: night 0..1, and dusk 0..1 (a warm band peaking around sunrise and sunset). */
export function lightAt(h) {
  const hh = ((Number(h) % 24) + 24) % 24;
  const bump = (peak, before, after) => Math.max(0, 1 - Math.abs(hh - peak) / (hh < peak ? before : after));
  return { night: darkAt(hh) / 0.55, dusk: Math.min(1, 1.25 * Math.max(bump(18.6, 1.6, 1.2), bump(6.6, 1.1, 1.2))) };
}

// ---- fireflies (night only) ----
function mulberry(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const FIREFLY_COUNT = 9;
/** Blinking firefly positions in meadow space; empty by day. */
export function firefliesAt(t, W, groundY, dark) {
  if (!isNight(dark)) return [];
  const r = mulberry(99), out = [];
  for (let i = 0; i < FIREFLY_COUNT; i++) {
    const x = ((r() * W + Math.sin(t * 0.6 + i) * 12) % W + W) % W;
    const y = groundY + 36 - r() * 34 + Math.cos(t * 0.8 + i * 2) * 5;
    const on = Math.floor(t * 1.3 + i * 1.9) % 4 !== 0;
    out.push({ x, y, on, alpha: Math.min(1, dark * 2) * 0.3 });
  }
  return out;
}

// ---- cozy campfire ----
/** Campfire x: the free meadow gap between the last two worker stations (no cottage/tree/building there). */
export function campfireX(slotCenters) {
  const n = slotCenters.length;
  if (n < 2) return 0;
  return Math.round((slotCenters[n - 2] + slotCenters[n - 1]) / 2);
}

/** Spots around the fire where idle pets sit (alternating left/right, a few px apart). */
export function fireSeat(fireX, index) {
  const side = index % 2 === 0 ? -1 : 1;
  return fireX + side * (22 + Math.floor(index / 2) * 10);
}

// ---- job animations ----
export const MAX_PLANES = 3, MAX_PACKETS = 6, MAX_BURSTS = 6, MAX_SPARKS = 80;

export function createEffects() {
  return { t: 0, planes: [], packets: [], bursts: [], harvested: 0 };
}

/** Which job events (if any) a state change implies: "done" (done_today up) / "handoff" (claimed_now up). */
export function jobEvents(prev, next) {
  if (!prev || !next) return [];
  const ev = [];
  for (const c of diffState(prev, next).changes) {
    if (c.type === "done_today" && Number(c.to) > Number(c.from ?? 0) && c.from != null) ev.push({ type: "done", id: c.id });
    else if (c.type === "claimed_now" && Number(c.to) > Number(c.from)) ev.push({ type: "handoff", id: c.id });
  }
  return ev;
}

/** Spawn animations. place: {from:{x,y}, to:{x,y}} for handoff, {x,y} for burst, W for plane. */
export function triggerEffect(fx, ev, place) {
  if (ev.type === "handoff") {
    if (fx.packets.length >= MAX_PACKETS) fx.packets.shift();
    fx.packets.push({ t0: fx.t, dur: 1.4, from: place.from, to: place.to, id: ev.id });
  } else if (ev.type === "done") {
    fx.harvested++;
    if (fx.bursts.length >= MAX_BURSTS) fx.bursts.shift();
    fx.bursts.push({ t0: fx.t, dur: 1.2, x: place.x, y: place.y, id: ev.id });
    if (fx.planes.length < MAX_PLANES) {
      const ltr = fx.harvested % 2 === 0;
      fx.planes.push({ t0: fx.t + fx.planes.length * 0.6, dur: 9, dir: ltr ? 1 : -1, y: 6 + (fx.planes.length % 3) * 5, W: place.W || 800 });
    }
  }
}

export function stepEffects(fx, dt) {
  fx.t += dt;
  fx.planes = fx.planes.filter((p) => fx.t - p.t0 < p.dur);
  fx.packets = fx.packets.filter((p) => fx.t - p.t0 < p.dur);
  fx.bursts = fx.bursts.filter((b) => fx.t - b.t0 < b.dur);
}

export const planeX = (p, t) => {
  const k = (t - p.t0) / p.dur;
  if (k < 0) return null;
  const span = p.W + 80;
  return p.dir > 0 ? -40 + k * span : p.W + 40 - k * span;
};

/** Packet position along an arc from->to. */
export function packetPos(pk, t) {
  const k = Math.max(0, Math.min(1, (t - pk.t0) / pk.dur));
  return { x: pk.from.x + (pk.to.x - pk.from.x) * k, y: pk.from.y + (pk.to.y - pk.from.y) * k - Math.sin(Math.PI * k) * 18, k };
}

/** Burst sparks: 8 radial pixels fading out. */
export function burstSparks(b, t) {
  const k = Math.max(0, Math.min(1, (t - b.t0) / b.dur));
  const cols = ["#ffd84a", "#fff1b8", "#f4a6c9", "#8fe0bd"];
  const out = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, r = 4 + k * 20;
    out.push({ x: b.x + Math.cos(a) * r, y: b.y + Math.sin(a) * r * 0.8 - k * 6, alpha: 1 - k, color: cols[i % 4] });
  }
  return out;
}

// ---- v0.4.5 Five-Color Stones (五色石) contrast-verified pixel palette ----
export const WUSESHI_PALETTE = Object.freeze({
  outline: STONE_OUTLINE,
  red:    STONE_PALETTE.lulu,
  green:  STONE_PALETTE.ren,
  yellow: STONE_PALETTE.pip,
  white:  STONE_PALETTE.mira,
  purple: STONE_PALETTE.bram,
  blue:   STONE_PALETTE.nova,
});
