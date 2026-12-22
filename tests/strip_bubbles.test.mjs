import test from "node:test";
import assert from "node:assert/strict";
import { bubbleLabel, slugLabel, layoutBubbles, BUBBLE_H, BUBBLE_MAX_CHARS } from "../src/strip_bubbles.js";

test("slugLabel normalises separators and strips junk", () => {
  assert.equal(slugLabel("code_change"), "CODE-CHANGE");
  assert.equal(slugLabel("  Summary!! "), "SUMMARY");
  assert.equal(slugLabel(null), "");
  assert.equal(slugLabel({}), "");
});

test("bubbleLabel prefers category and appends ellipsis", () => {
  assert.equal(bubbleLabel({ current: [{ category: "summary", title: "x" }] }), "SUMMARY...");
  assert.equal(bubbleLabel({ current_task: { kind: "code-change" } }), "CODE-CHANGE...");
  assert.equal(bubbleLabel({ category: "research" }), "RESEARCH...");
});

test("bubbleLabel falls back to title, then WORKING", () => {
  assert.equal(bubbleLabel({ current: [{ title: "Fix bug" }] }), "FIX-BUG...");
  assert.equal(bubbleLabel({ current_task: "refactor" }), "REFACTOR...");
  assert.equal(bubbleLabel({}), "WORKING...");
  assert.equal(bubbleLabel(null), "WORKING...");
});

test("bubbleLabel truncates long labels without dangling dashes", () => {
  const out = bubbleLabel({ category: "a-very-long-category-name-indeed" });
  assert.ok(out.endsWith("..."));
  assert.ok(out.length <= BUBBLE_MAX_CHARS + 3);
  assert.ok(!out.includes("-..."));
});

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w;

test("layout clamps to canvas edges and keeps tail inside", () => {
  const m = layoutBubbles(
    [
      { key: "l", anchorX: 0, textW: 60, bottom: 30 },
      { key: "r", anchorX: 500, textW: 60, bottom: 30 },
    ],
    400
  );
  const l = m.get("l"), r = m.get("r");
  assert.ok(l.x >= 2);
  assert.ok(r.x + r.w <= 398);
  for (const b of [l, r]) assert.ok(b.tailX >= b.x && b.tailX < b.x + b.w);
});

test("layout never clips at the top", () => {
  const b = layoutBubbles([{ key: "a", anchorX: 100, textW: 50, bottom: 3 }], 400).get("a");
  assert.ok(b.y >= 2);
  assert.equal(b.h, BUBBLE_H);
});

test("neighbouring bubbles never overlap, in either direction", () => {
  const items = [
    { key: "a", anchorX: 380, textW: 70, bottom: 30 },
    { key: "b", anchorX: 390, textW: 70, bottom: 30 },
    { key: "c", anchorX: 400, textW: 70, bottom: 30 },
  ];
  const m = layoutBubbles(items, 480);
  const boxes = ["a", "b", "c"].map((k) => m.get(k));
  for (let i = 0; i < boxes.length; i++) {
    assert.ok(boxes[i].x >= 2 && boxes[i].x + boxes[i].w <= 478);
    for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlaps(boxes[i], boxes[j]));
  }
});

test("empty / invalid input yields empty layout", () => {
  assert.equal(layoutBubbles([], 400).size, 0);
  assert.equal(layoutBubbles(null, 400).size, 0);
});
