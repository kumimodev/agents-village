// Agents Village scene painter (v0.5.0): sky, scenery, lighting and the small moving parts, on a half-size grid.
// strip.js blits the result at 2x and then draws the pets, bubbles and job animations on top.
// The still picture (scenery + light) is cached and only repainted when something on it changes.
import { ART, HS, INK, R, RAMP, cv, ground, hedge, hills, txt } from "./village_art.js";
import { lightAt } from "./village_ambiance.js";
import { BACK_BY, DESK_BY, GRID } from "./strip_layout.js";

export const GRID_H = 80;                       // 160px strip
const TONES = ["#eafff2", "#ffd15c", "#ff7a5c"]; // calm / mid / alert sign text
const g = (v) => Math.round(v / GRID);

function glow(c, x, y, r, color, alpha) {
  c.fillStyle = color;
  c.globalAlpha = alpha * 0.13;
  for (let n = 9; n > 0; n--) {
    const k = (r * n) / 9;
    for (let j = -Math.round(k); j <= k; j++) {
      const w = Math.round(Math.sqrt(Math.max(0, k * k - j * j)));
      c.fillRect(Math.round(x - w), Math.round(y + j), w * 2, 1);
    }
  }
  c.globalAlpha = 1;
}

function shadow(c, x, y, rx) {
  c.fillStyle = "rgba(30,16,40,0.34)";
  for (let j = -2; j <= 2; j++) {
    const w = Math.round(rx * Math.sqrt(1 - (j * j) / 7));
    c.fillRect(Math.round(x - w), y + j, w * 2, 1);
  }
}

const mixHex = (a, b, t) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("");
const LOOK = {
  day: { sky: ["#4d9be0", "#7dbdec", "#b5dff0", "#e3f3e8"], far: "#8fc3cf", near: "#6fae9e", tint: "#ffffff" },
  dusk: { sky: ["#4a3f7c", "#8d5a92", "#dd7f83", "#ffc58a"], far: "#a0648c", near: "#6d4a78", tint: "#e9b9b4" },
  night: { sky: ["#0e1236", "#182052", "#27346e", "#3f5288"], far: "#22305f", near: "#182448", tint: "#8c94cf" },
};
const WET = { rain: 0.55, storm: 0.8, cloudy: 0.38 };   // cloudy: overcast, so no sun, moon or stars either
/** Colours for an hour of the day: day fades to night, with a warm band at sunrise and sunset. Bad weather greys them. */
export function lookAt(hour, weather = "clear") {
  const { night, dusk } = lightAt(hour);
  const blend = (d, n, s) => mixHex(mixHex(d, n, night), s, dusk);
  const { day: D, night: N, dusk: S } = LOOK, wet = WET[weather] || 0;
  const grey = (c, to) => mixHex(c, mixHex(to, "#1a2036", night), wet);
  return {
    night, dusk, wet, glow: Math.max(night * 0.75, dusk * 0.4, wet > 0.5 ? 0.25 : 0),
    sky: D.sky.map((c, i) => grey(blend(c, N.sky[i], S.sky[i]), ["#5a6b84", "#71849a", "#8c9eae", "#a9b8bf"][i])),
    far: grey(blend(D.far, N.far, S.far), "#7e929c"), near: grey(blend(D.near, N.near, S.near), "#5f7c7c"),
    tint: mixHex(blend(D.tint, N.tint, S.tint), night > 0.5 ? "#7a83b8" : "#b4c0d4", wet > 0.5 ? wet : 0),
  };
}

const sprites = new Map();
/** Painted once per kind; `off` = the same desk with its lights out (that worker is offline). */
function art(kind, make, off = false) {
  const key = kind + (off ? ":off" : "");
  let s = sprites.get(key);
  if (!s) {
    s = make();
    if (off) {
      const c = s.getContext("2d");
      c.globalCompositeOperation = "source-atop";
      R(c, 0, 0, s.width, s.height, "rgba(34,30,58,0.5)");
      c.globalCompositeOperation = "source-over";
    }
    sprites.set(key, s);
  }
  return s;
}
const TREES = {
  green: () => ART.tree(RAMP.leaf, 3), green2: () => ART.tree(RAMP.leaf, 23), pink: () => ART.tree(RAMP.pink, 11),
  autumn: () => ART.tree(RAMP.autumn, 17), pine: () => ART.pine(),
};
const HEROES = { library: ART.library, forge: ART.forge, watchtower: ART.tower };

export function createScene() {
  const S = { key: "", still: null, tinted: null, mask: null, skyKey: "", sky: null, landW: 0 };

  function land(W) {
    if (S.landW === W) return;
    S.landW = W;
    S.ground = ground(W, GRID_H);
    S.hedge = hedge(W);
    S.far = hills(W, 34, "#fff", 12, 5, 1);
    S.near = hills(W, 34, "#fff", 7, 4, 4);
    for (const k of ["still", "tinted", "mask", "sky", "tmp"]) S[k] = cv(W, GRID_H);
    S.key = S.skyKey = "";
  }

  /** Scenery + light. `m`: { layout, off: [bool per desk], hour } */
  function paintStill(W, m, look) {
    const L = m.layout, c = S.still.getContext("2d");
    c.globalCompositeOperation = "source-over";
    c.clearRect(0, 0, W, GRID_H);
    c.drawImage(S.hedge, 0, 8);
    c.drawImage(S.ground, 0, 0);
    const put = (s, cx, by) => {
      shadow(c, g(cx) + 1, by, s.width * 0.48);
      c.drawImage(s, Math.round(g(cx) - s.width / 2), by - s.height + 1);
    };
    for (const t of L.trees) {
      const xmas = m.festival === "christmas" && t.kind === "pine";
      put(art(xmas ? "tree:xmas" : `tree:${t.kind}`, xmas ? ART.xmas : TREES[t.kind]), t.x, BACK_BY - 3);
    }
    for (const [id, r] of Object.entries(L.heroes)) put(art(id, HEROES[id]), r[0] + r[2] / 2, BACK_BY);
    for (const h of L.cottages) put(art("cottage", ART.cottage), h.x, BACK_BY);
    const lm = L.landmarks;
    put(art(`board:${m.board?.title || ""}`, () => ART.board(m.board?.title)), lm.pending.rect[0] + lm.pending.rect[2] / 2, DESK_BY - 1);
    put(art(`post:${m.post?.title || ""}`, () => ART.post(m.post?.title)), lm.mailbox.cx, DESK_BY - 1);
    if (L.wuseshi) put(art("stones", ART.crystals), L.wuseshi.x, DESK_BY);
    for (const b of L.bushes) put(art(`bush:${b.seed % 4}`, () => ART.bush(b.seed, ["#ff9db1", null, "#fff0a8", "#c3a4ff"][b.seed % 4])), b.x, DESK_BY - 1);
    for (const l of L.lamps) put(art("lamp", ART.lamp), l.x, DESK_BY + 2);
    L.stations.forEach((s, i) => put(art(`desk:${s.station}`, ART[s.station] || ART.pip, m.off[i]), s.cx, DESK_BY));
    decorate(c, W, m);
    if (look.tint === "#ffffff") return;

    // Light: a tint over the whole scene, with warm pools around lamps, doors, screens and the fire, multiplied in.
    const t = S.tinted.getContext("2d");
    t.globalCompositeOperation = "source-over";
    R(t, 0, 0, W, GRID_H, look.tint);
    t.globalCompositeOperation = "lighter";
    const a = look.glow;
    for (const l of L.lamps) glow(t, g(l.x), DESK_BY - 24, 26, "#ffb765", 0.75 * a);
    glow(t, g(L.fire.x), 46, 35, "#ff9a4a", 0.95 * a);
    for (const h of [...Object.values(L.heroes).map((r) => r[0] + r[2] / 2), ...L.cottages.map((h) => h.x), lm.mailbox.cx]) glow(t, g(h), BACK_BY - 8, 18, "#ffb765", 0.7 * a);
    L.stations.forEach((s, i) => {
      if (m.off[i]) return;
      if (s.station === "bram") glow(t, g(s.cx) + 10, 30, 14, "#5fd8c8", 0.7 * a);
      if (s.station === "mira") glow(t, g(s.cx), 36, 13, "#7fd8a0", 0.5 * a);
    });
    const k = S.mask.getContext("2d");   // only where the scene is painted: the desktop sky stays see-through
    k.globalCompositeOperation = "source-over";
    k.clearRect(0, 0, W, GRID_H);
    k.drawImage(S.still, 0, 0);
    k.globalCompositeOperation = "source-in";
    k.drawImage(S.tinted, 0, 0);
    c.globalCompositeOperation = "multiply";
    c.drawImage(S.mask, 0, 0);
    c.globalCompositeOperation = "source-over";
    for (const l of L.lamps) glow(c, g(l.x), DESK_BY - 26, 7, "#ffd98a", 0.5 * a);
  }

  function paintSky(W, look, fullMoon) {
    const c = S.sky.getContext("2d");
    c.globalCompositeOperation = "source-over";
    for (let y = 0; y < GRID_H; y++) {
      const v = (Math.min(39, y) / 40) * 3, i = Math.floor(v), f = v - i;
      R(c, 0, y, W, 1, look.sky[i]);
      if (f > 0.55) {
        c.fillStyle = look.sky[Math.min(3, i + 1)];
        for (let x = y % 2; x < W; x += f > 0.8 ? 2 : 4) c.fillRect(x, y, 1, 1);
      }
    }
    if (look.night > 0.5 && look.wet < 0.3) {
      const n = Math.round(W / 13);
      for (let i = 0; i < n; i++) R(c, HS(i, 61) * W, HS(i, 62) * 26, 1, 1, i % 5 ? "#cdd6ff" : "#7c88c8");
    }
    // sun or moon
    const x = Math.round(W * 0.72), moon = look.night > 0.5, y = moon ? 10 : Math.round(9 + 11 * look.dusk);
    const r = moon && fullMoon ? 7 : 5;
    if (look.wet < 0.3) {
    glow(c, x, y, moon ? r * 2.4 : 15, moon ? "#aab8ff" : "#fff0b0", moon ? 0.3 : 0.5);
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      if (i * i + j * j >= r * r + 3) continue;
      if (moon && !fullMoon && (i - 3) ** 2 + (j + 2) ** 2 <= 18) continue;
      R(c, x + i, y + j, 1, 1, moon ? "#fff6d8" : look.dusk > 0.5 ? "#ffd68a" : "#fffbe0");
    }
    }
    const t = S.tmp.getContext("2d");
    for (const [img, color, dy] of [[S.far, look.far, -4], [S.near, look.near, 0]]) {
      t.globalCompositeOperation = "source-over";
      t.clearRect(0, 0, W, GRID_H);
      t.drawImage(img, 0, dy);
      t.globalCompositeOperation = "source-in";
      R(t, 0, 0, W, GRID_H, color);
      c.drawImage(S.tmp, 0, 0);
    }
  }

  /**
   * Paint onto ctx (CSS pixels). m: { W, layout, modes: [per desk], hour, sky, signs, board, post, flags }
   * signs: { library|forge|watchtower: { label, frame } }; board / post: count text + whether it needs attention.
   */
  function paint(ctx, m, now) {
    const W = Math.ceil(m.W / GRID), t = now / 1000;
    land(W);
    // Light moves slowly: 5-minute steps are invisible and keep the cached picture useful.
    const step = Math.round(m.hour * 12) / 12, look = lookAt(step, m.weather);
    const off = m.modes.map((x) => x === "offline");
    const key = `${step}|${off.map(Number).join("")}|${m.weather}|${m.festival}|${m.post?.title}`;
    if (key !== S.key) { S.key = key; paintStill(W, { layout: m.layout, off, festival: m.festival, post: m.post, board: m.board }, look); }

    ctx.save();
    ctx.scale(GRID, GRID);
    ctx.imageSmoothingEnabled = false;
    if (m.sky) {
      const skyKey = `${step}|${m.weather}|${m.festival}`;
      if (S.skyKey !== skyKey) { S.skyKey = skyKey; paintSky(W, look, m.festival === "midautumn"); }
      ctx.drawImage(S.sky, 0, 0);
    }
    if (look.night < 0.6 || look.wet) clouds(ctx, W, t, look);
    ctx.drawImage(S.still, 0, 0);
    moving(ctx, m, t, look);
    if (look.wet > 0.5) smoke(ctx, g(m.layout.fire.x), 43, t, 3);
    lights(ctx, m, t, look);
    signs(ctx, m, t);
    ctx.restore();
  }

  function clouds(c, W, t, look) {
    const gray = (a) => mixHex(a, mixHex("#76869a", "#2a3352", look.night), look.wet);
    const colors = [gray(mixHex("#cfe6f2", "#c98aa0", look.dusk)), gray(mixHex("#ffffff", "#f0b0a4", look.dusk))];
    c.globalAlpha = look.wet ? 0.9 : 1 - look.night / 0.6;
    const n = Math.ceil(W / (look.wet ? 60 : 130));
    for (let k = 0; k < n; k++) {
      const x = Math.round((k * (look.wet ? 61 : 137) + t * (1.2 + (k % 3) * 0.4)) % (W + 50)) - 40, y = Math.round(4 + HS(k, 91) * 9);
      for (const [dx, dy, w, h, z] of [[0, 4, 26, 3, 0], [3, 2, 20, 3, 1], [7, 0, 10, 3, 1], [16, 1, 6, 2, 1]]) R(c, x + dx, y + dy, w, h, colors[z]);
    }
    c.globalAlpha = 1;
  }

  function smoke(c, x, y, t, n) {
    for (let k = 0; k < n; k++) {
      const f = (t * 0.28 + k / n) % 1, r = 1 + f * 3;
      c.globalAlpha = (1 - f) * 0.6;
      R(c, x + Math.sin(f * 5 + k) * 2 + f * 5 - r / 2, y - f * 13, r, r, "#e9e4ee");
    }
    c.globalAlpha = 1;
  }

  function moving(c, m, t, look) {
    const L = m.layout;
    L.stations.forEach((s, i) => deskParts(c, s.station, g(s.cx), m.modes[i], t));
    if (m.signs.forge.frame > 0) smoke(c, g(L.heroes.forge[0]) + 35, 5, t, 4);
    for (const h of L.cottages) smoke(c, g(h.x) + 13, 6, t, 3);
    // campfire
    const fx = g(L.fire.x), fy = 50;
    shadow(c, fx, fy, 10);
    for (let i = 0; i < 9; i++) R(c, fx - 1 + Math.cos(i * 0.698) * 8, fy - 1 + Math.sin(i * 0.698) * 2, 3, 2, RAMP.stone[2 + (i % 2)]);
    R(c, fx - 6, fy - 2, 12, 2, RAMP.wood[1]);
    R(c, fx - 4, fy - 4, 8, 2, RAMP.wood[2]);
    for (let i = -5; i <= 5; i++) {
      const h = (6 - Math.abs(i)) * (1.5 + 0.5 * Math.sin(t * 9 + i * 1.7)) * (look.wet > 0.5 ? 0.45 : 1);   // sulks in the rain
      for (let j = 0; j < h; j++) R(c, fx + i, fy - 3 - j, 1, 1, j < h * 0.35 ? "#fff3b8" : j < h * 0.65 ? "#ffc14f" : "#f0703a");
    }
    if (look.glow > 0.2) glow(c, fx, fy - 5, 9 + (Math.floor(t * 9) % 2), "#ff9a4a", 0.3 * look.glow);
  }

  function deskParts(c, station, x, mode, t) {
    if (mode === "offline") return;
    const on = mode === "working", top = (h) => DESK_BY - h - 1;   // first inside row of a sprite(h)
    if (station === "mira") {
      for (const dx of [-14, 0]) {
        R(c, x + dx, top(28) + 2, 10, 8, "#17303c");
        for (let k = 0; k < 4; k++) R(c, x + dx + (k % 2), top(28) + 3 + k * 2, 3 + HS(k + (on ? Math.floor(t * 5) : 0), dx + 20) * 6, 1, on ? ["#8df0a4", "#ffe49e", "#7cc4ff", "#8df0a4"][k] : "#4f7f86");
      }
    } else if (station === "bram") {
      const sp = on ? 2.5 : 1;
      for (let k = 0; k < 3; k++) R(c, x + 11 + Math.cos(t * sp + k * 2.1) * 9, top(34) + 8 + Math.sin(t * sp + k * 2.1) * 5, 1, 1, "#fff6c0");
    } else if (station === "lulu") {
      const spin = t * (on ? 14 : 3);
      for (const dx of [-7, 7]) for (let k = 0; k < 4; k++) for (let r = 1; r < 6; r++) R(c, x + dx + Math.cos(spin + k * 1.571) * r, top(26) + 11 + Math.sin(spin + k * 1.571) * r, 1, 1, "#9fe6ff");
      for (let k = 0; k < 14; k++) R(c, x - 14 + k * 2, top(26) + 21, 2, 1, ["#ff5d73", "#ffb02e", "#46e06a", "#4cc3ff", "#b58be0"][(k + Math.floor(t * 4)) % 5]);
    } else if (station === "ren") {
      const rate = on ? 8 : mode === "sleeping" ? 1 : 2;
      for (let u = 0; u < 6; u++) for (let l = 0; l < 3; l++) R(c, x - 9 + l * 2, top(40) + 4 + Math.floor(u * 5.5), 1, 1, HS(u * 3 + l, Math.floor(t * rate)) > 0.35 ? "#5cf08a" : "#ffb02e");
    } else if (station === "pip") {
      const spin = t * (on ? 4.5 : 0.45);
      for (let k = 0; k < 6; k++) for (let r = 1; r < 9; r++) R(c, x + Math.cos(spin + k * 1.047) * r, top(28) + 14 + Math.sin(spin + k * 1.047) * r, 1, 1, "#ffb3c4");
      R(c, x - 1, top(28) + 13, 3, 3, "#ffd877");
    } else if (station === "nova") smoke(c, x - 5, top(34) + 12, t, on ? 3 : 2);
    else if (station === "coco") smoke(c, x - 8, top(32) + 11, t, on ? 3 : 2);
    else if (station === "sol" && on) R(c, x + 7, top(30) + 3, 2, 1, Math.floor(t * 2) % 2 ? "#5cf08a" : "#2f9a5c");
  }

  function signs(c, m, t) {
    const L = m.layout, blink = Math.floor(t * 2.2) % 2 === 0;
    const at = { library: [26, BACK_BY - 42 + 20], forge: [20, BACK_BY - 40 + 21], watchtower: [24, BACK_BY - 42 + 17] };
    const dx = { library: 0, forge: -6, watchtower: 0 };
    for (const [id, [w, y]] of Object.entries(at)) {
      const r = L.heroes[id], s = m.signs[id], cx = g(r[0] + r[2] / 2) + dx[id], tone = TONES[s.frame];
      const alert = s.frame === 2 && blink;
      if (alert) R(c, cx - w / 2 + 1, y, w - 2, 7, "#6b2a30");
      txt(c, s.label, cx, y + 1, alert ? "#fff4d8" : tone);
      R(c, cx - w / 2 + 1, y + 6, w - 2, 1, s.frame === 0 ? "#8fe8c8" : tone);
    }
    const lm = L.landmarks, bx = g(lm.pending.rect[0] + lm.pending.rect[2] / 2), by = DESK_BY - 1;
    txt(c, m.board.label, bx + 1, by - 38 + 21, m.board.busy ? "#ffd15c" : "#8a7a80");
    [[7, -24, "#fff4d8"], [-12, -18, "#a4dfca"], [9, -18, "#f8c868"]].slice(0, m.board.notes).forEach(([x, y, q]) => { R(c, bx + x, by + y, 4, 5, q); R(c, bx + x + 1, by + y - 1, 2, 1, "#db4c50"); });
    const px = g(lm.mailbox.cx);
    txt(c, m.post.label, px, by - 42 + 26, m.post.busy ? "#ff7a5c" : "#8a7a80");
    if (m.post.busy) { // raised mail flag
      const up = Math.floor(t * 3) % 2;
      R(c, px + 15, by - 17 - up, 1, 9 + up, INK);
      R(c, px + 11, by - 17 - up, 4, 4, "#ffd15c");
    }
  }

  // ---- festivals ----
  /** Strings hang between the tops of neighbouring buildings and desks: [x, y] every few pixels. */
  function strings(L, W) {
    const tops = [L.landmarks.pending.rect, ...Object.values(L.heroes), ...L.stations.map((s) => s.rect), ...L.cottages.map((c) => c.rect), L.landmarks.mailbox.rect]
      .map((r) => [g(r[0] + r[2] / 2), Math.max(9, g(r[1]) + 9)]).sort((a, b) => a[0] - b[0]);
    const lines = [];
    for (let i = 0; i + 1 < tops.length; i++) {
      const [x0, y0] = tops[i], [x1, y1] = tops[i + 1], n = x1 - x0, sag = Math.min(8, 2 + n / 14), pts = [];
      for (let k = 0; k <= n; k++) pts.push([x0 + k, Math.round(y0 + ((y1 - y0) * k) / n + sag * 4 * (k / n) * (1 - k / n))]);
      lines.push(pts);
    }
    return lines.filter((p) => p[0][0] <= W);
  }
  const BULBS = { christmas: ["#ff5a5a", "#ffd84a", "#5fe08a", "#6ab8ff"], halloween: ["#ff9a3c", "#b07cff"] };
  const LANTERNS = { newyear: ["#e0382f"], midautumn: ["#ff7a4a", "#ffd15c", "#7adfb0", "#ff8fb8"] };

  /** The still part: cords, pumpkins and presents. */
  function decorate(c, W, m) {
    if (!m.festival) return;
    const L = m.layout;
    for (const pts of strings(L, W)) for (const [x, y] of pts) R(c, x, y, 1, 1, "#3a2430");
    const beside = [L.cottages[0].x + 34, L.landmarks.mailbox.cx - 34, L.heroes.library[0] + 6].map(g);
    if (m.festival === "halloween") beside.forEach((x, i) => { const s = art(`pumpkin${i % 2}`, () => ART.pumpkin(i % 2)); c.drawImage(s, Math.round(x - s.width / 2), DESK_BY + 2 - s.height); });
    if (m.festival === "christmas") beside.forEach((x, i) => { const s = art(`gift${i}`, () => ART.gift(i)); c.drawImage(s, Math.round(x - s.width / 2), DESK_BY + 2 - s.height); });
  }
  /** The glowing part, painted after the night tint: twinkling bulbs, or lanterns that sway a little. */
  function lights(c, m, t, look) {
    const bulbs = BULBS[m.festival], lanterns = LANTERNS[m.festival];
    if (!bulbs && !lanterns) return;
    // Lanterns are big: keep them off the number signs.
    const L = m.layout, signsAt = [...Object.values(L.heroes), L.landmarks.pending.rect, L.landmarks.mailbox.rect].map((r) => g(r[0] + r[2] / 2));
    let n = 0;
    for (const pts of S.cords(m)) {
      if (bulbs) for (let k = 3; k < pts.length - 2; k += 6) {
        const [x, y] = pts[k], i = n++, on = Math.floor(t * 1.5 + i * 0.7) % 4 !== 0, q = bulbs[i % bulbs.length];
        if (on) { c.globalAlpha = 0.3; R(c, x - 1, y, 4, 4, q); c.globalAlpha = 1; }
        R(c, x, y + 1, 2, 2, on ? q : mixHex(q, "#2a1a2b", 0.5));
      } else for (let k = 8; k < pts.length - 5; k += 14) {
        const i = n++, q = lanterns[i % lanterns.length], y = pts[k][1], x = pts[k][0] + Math.round(Math.sin(t * 1.3 + i) * 0.6);
        if (signsAt.some((s) => Math.abs(s - x) < 18)) continue;
        if (look.glow > 0.2) glow(c, x, y + 4, 9, q, 0.45 * look.glow);
        R(c, x - 1, y + 1, 3, 1, "#7a2a22"); R(c, x - 2, y + 2, 5, 4, q); R(c, x - 3, y + 3, 7, 2, q);
        R(c, x - 1, y + 2, 1, 4, "#ffe2a0"); R(c, x - 1, y + 6, 3, 1, "#ffc14f"); R(c, x, y + 7, 1, 2, "#ffc14f");
      }
    }
  }
  S.cords = (m) => { if (S.cordsFor !== m.layout) { S.cordsFor = m.layout; S.cordsPts = strings(m.layout, Math.ceil(m.W / GRID)); } return S.cordsPts; };

  /** Rain falls in front of everything. */
  function rain(ctx, m, now) {
    if (m.weather !== "rain" && m.weather !== "storm") return;
    const W = Math.ceil(m.W / GRID), t = now / 1000, heavy = m.weather === "storm", n = Math.round(W / (heavy ? 3 : 6));
    ctx.save();
    ctx.scale(GRID, GRID);
    ctx.fillStyle = "rgba(196,222,250,0.55)";
    for (let i = 0; i < n; i++) {
      const y = (HS(i, 81) * GRID_H + t * (heavy ? 190 : 140)) % GRID_H, x = (HS(i, 82) * W + W * 4 - ((t * 20) % W)) % W;
      ctx.fillRect(Math.round(x), Math.round(y), 1, heavy ? 5 : 4);
    }
    for (let i = 0; i < n / 3; i++) { // splashes on the path
      const beat = Math.floor(t * 6 + i * 0.37);
      ctx.fillRect(Math.round(HS(i, beat) * W), Math.round(47 + HS(beat, i) * 27), 2, 1);
    }
    ctx.restore();
  }

  /** Little name boards along the front grass; `raised` ones sit on the path instead (the desktop button bar covers the grass there). */
  function names(ctx, stations) {
    ctx.save();
    ctx.scale(GRID, GRID);
    for (const { name, level, x, raised } of stations) {
      const lv = level ? String(level) : "", w = (name.length + (lv ? lv.length + 1 : 0)) * 4 + 5, X = Math.round(g(x) - w / 2), y = raised ? 48 : 67;
      R(ctx, X, y, w, 9, INK);
      R(ctx, X + 1, y + 1, w - 2, 7, RAMP.wood[1]);
      R(ctx, X + 1, y + 1, w - 2, 1, RAMP.wood[3]);
      if (!lv) { txt(ctx, name, g(x), y + 2, "#fff4d8"); continue; }
      txt(ctx, name, X + 3 + (name.length * 4 - 1) / 2, y + 2, "#fff4d8");
      txt(ctx, lv, X + w - 2 - (lv.length * 4 - 1) / 2, y + 2, "#ffd15c");   // pet level
    }
    ctx.restore();
  }

  return { paint, names, rain };
}
