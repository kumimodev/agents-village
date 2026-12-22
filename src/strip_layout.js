// Pure static layout and bounding boxes for the village strip (v0.5.0 "new look").
// Single source of truth for strip.js, village_scene.js and the tests: buildings, desks and landmarks stand in one row
// and never overlap; trees, bushes and lamps are backdrop and only fill gaps that are wide enough.
//
// The village is laid out as two halves, each spread evenly over its own half of the width. Phones show the halves as
// two stacked rows (web_mode.js), so nothing may cross the middle.

import { WORKERS } from "./pet_sprites.js";
import { landmarkLayout, PENDING_W, MAILBOX_W } from "./strip_landmarks.js";
import { campfireX } from "./village_ambiance.js";

export const GRID = 2;             // scenery is painted on a half-size grid, like the pets
export const BACK_BY = 43;         // ground line of the buildings (grid rows; the ground starts at row 25)
export const DESK_BY = 46;         // ground line of the desks
export const BOARD_W = 80;         // left column kept for the job board
/** Narrowest village that fits everything. Narrower strips are drawn at this width and scaled down. */
export const MIN_VILLAGE_W = 1280;
const EDGE = 6;

// Sizes in CSS pixels, outline included: [width, height].
export const STATION_SIZE = Object.freeze({
  mira: [76, 60], bram: [80, 72], lulu: [72, 56], ren: [56, 84], pip: [80, 60], nova: [72, 72], coco: [68, 68], sol: [68, 64],
});
export const HERO_SIZE = Object.freeze({ library: [84, 88], forge: [88, 84], watchtower: [64, 88] });
const COTTAGE = [92, 82], STONES = [68, 44], FIRE_W = 28;
const DEFAULT_STATION = [72, 60];
const stationSize = (w) => STATION_SIZE[w.station] || DEFAULT_STATION;

// Left to right. Numbers are desk slots (WORKERS order).
const LEFT = ["board", "library", 0, 1, "forge", 2, 3, "stones"];
const RIGHT = ["watchtower", 4, "cottage", 5, 6, "fire", 7, "post"];

function widthOf(item, workers) {
  if (typeof item === "number") return stationSize(workers[item])[0];
  return { board: PENDING_W, post: MAILBOX_W, cottage: COTTAGE[0], stones: STONES[0], fire: FIRE_W }[item] ?? HERO_SIZE[item][0];
}

/** Centres for one half: equal gaps, first/last item against the outer edge. */
function spread(items, x0, x1, padL, padR, workers) {
  const ws = items.map((i) => widthOf(i, workers));
  const free = x1 - x0 - padL - padR - ws.reduce((a, b) => a + b, 0);
  const gap = free / (items.length - 1);
  const out = new Map();
  let x = x0 + padL;
  items.forEach((it, i) => { out.set(it, Math.round(x + ws[i] / 2)); x += ws[i] + gap; });
  return out;
}

function positions(W, workers) {
  const half = W / 2;
  const keep = (list) => list.filter((i) => typeof i !== "number" || i < workers.length);
  const right = [...RIGHT];
  // Any extra future worker stands before the post office.
  for (let i = 8; i < workers.length; i++) right.splice(right.length - 1, 0, i);
  // The right half starts with a wider margin so Ren and the stones never crowd the watchtower on wide screens.
  const pad = Math.max(4, (half - 640) / 16);
  return new Map([
    ...spread(keep(LEFT), 0, half, EDGE, pad, workers),
    ...spread(keep(right), half, W, pad, EDGE, workers),
  ]);
}

/** Desk centres, in WORKERS order. */
export function slotCenters(W, workerCount = WORKERS.length) {
  const pos = positions(W, WORKERS.slice(0, workerCount));
  return Array.from({ length: Math.min(workerCount, WORKERS.length) }, (_, i) => pos.get(i));
}

const box = (cx, w, h, by) => [Math.round(cx - w / 2), by * GRID - h + GRID, w, h];

/** Clickable building rects [x, y, w, h]. */
export function buildingLayout(W, workers = WORKERS) {
  const pos = positions(W, workers);
  return Object.fromEntries(Object.entries(HERO_SIZE).map(([id, [w, h]]) => [id, box(pos.get(id), w, h, BACK_BY)]));
}

export function sceneryLayout(W, groundY = 50, boardW = BOARD_W, workers = WORKERS) {
  const pos = positions(W, workers);
  const landmarks = landmarkLayout(W, groundY, boardW);
  const heroes = buildingLayout(W, workers);
  const stations = workers.map((w, i) => {
    const [sw, sh] = stationSize(w), cx = pos.get(i);
    return { id: `station:${w.station}`, station: w.station, cx, rect: box(cx, sw, sh, DESK_BY) };
  });
  const centers = stations.map((s) => s.cx);
  const cottages = [{ id: "cottage:mid", x: pos.get("cottage"), rect: box(pos.get("cottage"), ...COTTAGE, BACK_BY) }];
  const wuseshi = { id: "wuseshi", x: pos.get("stones"), rect: box(pos.get("stones"), ...STONES, DESK_BY) };
  const fire = { id: "campfire", x: campfireX(centers.slice(0, 8)), by: groundY + 50 };
  fire.rect = [fire.x - FIRE_W / 2, fire.by - 22, FIRE_W, 26];

  // Free gaps between neighbours, left to right: a lamp or bush needs a little room, a tree stands behind.
  const solid = [
    { rect: landmarks.pending.rect }, ...Object.values(heroes).map((rect) => ({ rect })), ...stations, ...cottages, wuseshi, fire, { rect: landmarks.mailbox.rect },
  ].sort((a, b) => a.rect[0] - b.rect[0]);
  const trees = [], bushes = [], lamps = [];
  const kinds = ["green", "pine", "pink", "green2", "autumn", "pine", "pink", "green2"];
  for (let i = 0; i + 1 < solid.length; i++) {
    const l = solid[i].rect[0] + solid[i].rect[2], r = solid[i + 1].rect[0], room = r - l, x = Math.round((l + r) / 2);
    if (l < W / 2 && r > W / 2) continue;   // keep the phone's cut line clear
    // Trees are tall and wide, so they peek out from behind their neighbours; every second gap keeps the hedge visible.
    if (i % 2 === 1 && room >= 4) trees.push({ id: `tree:${i}`, x, kind: kinds[(i >> 1) % kinds.length] });
    if (i % 3 === 1 && room >= 24) lamps.push({ id: `lamp:${i}`, x, rect: [x - 10, DESK_BY * GRID - 68, 20, 72] });
    else if (room >= 48) bushes.push({ id: `bush:${i}`, x, seed: i + 2, rect: [x - 24, DESK_BY * GRID - 28, 48, 28] });
  }
  return { centers, stations, trees, cottages, bushes, lamps, wuseshi, fire, heroes, landmarks };
}

/** Everything that stands in the row: landmarks, hero buildings, desks, cottage, Five-Color Stones, campfire. */
export function staticBuildingBoxes(W, groundY = 50, boardW = BOARD_W, workers = WORKERS) {
  const L = sceneryLayout(W, groundY, boardW, workers);
  return [
    { id: "pending", kind: "landmark", rect: L.landmarks.pending.rect },
    ...Object.entries(L.heroes).map(([id, rect]) => ({ id, kind: "hero", rect })),
    { id: "mailbox", kind: "landmark", rect: L.landmarks.mailbox.rect },
    ...L.stations.map((s) => ({ id: s.id, kind: "station", rect: s.rect })),
    ...L.cottages.map((c) => ({ id: c.id, kind: "cottage", rect: c.rect })),
    { id: "campfire", kind: "campfire", rect: L.fire.rect },
    { id: "wuseshi", kind: "wuseshi", rect: L.wuseshi.rect },
  ];
}

/** The row plus lamps and bushes (trees are backdrop and may peek out from behind things). */
export function allStaticBoxes(W, groundY = 50, boardW = BOARD_W, workers = WORKERS) {
  const L = sceneryLayout(W, groundY, boardW, workers);
  return [
    ...staticBuildingBoxes(W, groundY, boardW, workers),
    ...L.lamps.map((l) => ({ id: l.id, kind: "lamp", rect: l.rect })),
    ...L.bushes.map((b) => ({ id: b.id, kind: "bush", rect: b.rect })),
  ];
}

/** Returns true when two [x, y, w, h] rects have strictly positive horizontal overlap. */
export function rectsOverlapX(a, b) {
  return Math.min(a[0] + a[2], b[0] + b[2]) > Math.max(a[0], b[0]);
}

/** Returns true when two [x, y, w, h] rects intersect in both X and Y. */
export function rectsOverlap(a, b) {
  return rectsOverlapX(a, b) && Math.min(a[1] + a[3], b[1] + b[3]) > Math.max(a[1], b[1]);
}
