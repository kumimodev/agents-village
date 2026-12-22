import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WORKERS } from "../src/pet_sprites.js";
import {
  MIN_VILLAGE_W, STATION_SIZE, slotCenters, sceneryLayout, staticBuildingBoxes, allStaticBoxes, rectsOverlapX,
} from "../src/strip_layout.js";

const WIDTHS = [1280, 1366, 1440, 1536, 1600, 1920, 2560, 3840, 5120];

function findOverlaps(boxes, predicate) {
  const hits = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (predicate(a.rect, b.rect)) {
        hits.push(
          `${a.id} [${a.rect[0]}..${a.rect[0] + a.rect[2]}] overlaps ${b.id} [${b.rect[0]}..${b.rect[0] + b.rect[2]}]`,
        );
      }
    }
  }
  return hits;
}

test("nothing that stands in the village overlaps or leaves the canvas, at any width", () => {
  assert.equal(MIN_VILLAGE_W, 1280);
  for (const W of WIDTHS) {
    const boxes = allStaticBoxes(W);
    assert.deepEqual(findOverlaps(boxes, rectsOverlapX), [], `overlaps at W=${W}`);
    for (const { id, rect: [x, y, w, h] } of boxes) {
      assert.ok(x >= 0 && x + w <= W, `${id} inside the sides at W=${W}`);
      assert.ok(y >= 0 && y + h <= 110, `${id} fits the strip's height`);
    }
  }
});

test("every building, desk, the cottage, the Five-Color Stones and the campfire are there at every width", () => {
  for (const W of WIDTHS) {
    const ids = new Set(staticBuildingBoxes(W).map((b) => b.id));
    for (const id of ["pending", "library", "forge", "watchtower", "mailbox", "cottage:mid", "wuseshi", "campfire", ...WORKERS.map((w) => `station:${w.station}`)]) {
      assert.ok(ids.has(id), `${id} at W=${W}`);
    }
  }
});

test("desks keep the workers' order, one per worker, and every worker's desk has a size", () => {
  for (const w of WORKERS) assert.ok(STATION_SIZE[w.station], w.station);
  for (const W of WIDTHS) {
    const c = slotCenters(W);
    assert.equal(c.length, WORKERS.length);
    c.reduce((a, b) => { assert.ok(b > a, `ascending at W=${W}`); return b; });
  }
});

test("wide screens get trees, lamps and bushes; the narrowest keeps at least some trees", () => {
  const wide = sceneryLayout(1920);
  assert.ok(wide.trees.length >= 5 && wide.lamps.length >= 3 && wide.bushes.length >= 1);
  assert.ok(sceneryLayout(1280).trees.length >= 2);
});

test("layout sizes match the painted art (grid pixels x 2, outline included)", () => {
  const art = readFileSync(new URL("../src/village_art.js", import.meta.url), "utf8");
  const L = sceneryLayout(1920), size = (name) => art.match(new RegExp(`ART\\.${name}=\\([^)]*\\)=>sprite\\((\\d+),(\\d+)`)).slice(1).map((n) => (Number(n) + 2) * 2);
  for (const s of L.stations) assert.deepEqual(s.rect.slice(2), size(s.station), s.station);
  for (const [id, r] of Object.entries(L.heroes)) assert.deepEqual(r.slice(2), size(id === "watchtower" ? "tower" : id), id);
  assert.deepEqual(L.cottages[0].rect.slice(2), size("cottage"));
  assert.deepEqual(L.wuseshi.rect.slice(2), size("crystals"));
  assert.deepEqual(L.landmarks.pending.rect.slice(2), size("board"));
  assert.deepEqual(L.landmarks.mailbox.rect.slice(2), size("post"));
});
