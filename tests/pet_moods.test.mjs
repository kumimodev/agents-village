import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createFeelings, feel, isHungry, isPetsWorker, jobOutcomes, moodFor, moodNote, SICK_MS, HAPPY_MS, EAT_MS, PET_MS, HUNGRY_AFTER_MS } from "../src/pet_moods.js";
import { SPRITE_STATES } from "../src/pet_sprites.js";
import { festivalAt, previewOf, weatherFor } from "../src/village_season.js";

const T = Date.parse("2026-12-21T04:00:00Z");
const fed = { stats: { last_finished_at: new Date(T - 60e3).toISOString() } };
const mood = (f, o = {}) => moodFor({ mode: "idle", feelings: f, worker: fed, now: T, ...o });

test("a failed job makes the villager sick for a short while, an approved one makes it happy", () => {
  const sick = feel(createFeelings(), "failed", T);
  assert.equal(mood(sick), "sick");
  assert.equal(mood(sick, { now: T + SICK_MS }), "idle");
  const happy = feel(sick, "approved", T);
  assert.equal(mood(happy), "happy");
  assert.equal(mood(happy, { now: T + HAPPY_MS }), "idle");
});

test("petting cheers a sick or hungry villager up at once; sleeping villagers keep sleeping", () => {
  const f = feel(feel(createFeelings(), "failed", T), "petted", T);
  assert.equal(mood(f), "happy");
  assert.equal(mood(f, { now: T + PET_MS }), "idle");
  assert.equal(mood(f, { mode: "sleeping" }), "sleeping");
  assert.equal(mood(f, { mode: "offline" }), "offline");
  for (let s = 0; s < 600; s += 5) assert.notEqual(mood(f, { worker: {}, now: T + PET_MS + s * 1000 }), "hungry");
});

test("a new job is eaten first, then worked on; work hides older moods", () => {
  const f = feel(feel(createFeelings(), "failed", T), "started", T);
  assert.equal(mood(f, { mode: "working" }), "eating");
  assert.equal(mood(f, { mode: "working", now: T + EAT_MS }), "working");
});

test("hunger needs a day without work and only shows a small part of the time", () => {
  assert.equal(isHungry(fed, T), false);
  assert.equal(isHungry({ stats: { last_finished_at: new Date(T - HUNGRY_AFTER_MS).toISOString() } }, T), true);
  let shown = 0;
  for (let s = 0; s < 1200; s++) if (mood(createFeelings(), { worker: {}, now: T + s * 1000 }) === "hungry") shown++;
  assert.ok(shown > 0 && shown / 1200 <= 0.13, `${shown} of 1200 seconds`);
});

test("every mood has a picture the strip loads", () => {
  for (const m of ["idle", "working", "happy", "eating", "hungry", "sick", "sleeping"]) assert.ok(SPRITE_STATES.includes(m), m);
  assert.equal(moodNote("idle"), "");
});

test("job outcomes: only changes since the last poll count, and rejected jobs still name their worker", () => {
  const h = (o) => ({ history: [{ id: "a", status: "done", review_status: "pending", claimed_by: "pet-pip-2", ...o }] });
  assert.deepEqual(jobOutcomes(null, h({})), []);
  assert.deepEqual(jobOutcomes({ history: [] }, h({ status: "failed" })), []);
  assert.deepEqual(jobOutcomes(h({}), h({})), []);
  assert.deepEqual(jobOutcomes(h({}), h({ review_status: "approved" })), [{ type: "approved", worker: "pet-pip-2" }]);
  assert.deepEqual(jobOutcomes(h({}), h({ status: "failed", review_status: "rejected", claimed_by: null })), [{ type: "failed", worker: "pet-pip-2" }]);
  assert.ok(isPetsWorker("pet-pip", "pet-pip-2") && isPetsWorker("pet-mira", "pet-mira"));
  assert.ok(!isPetsWorker("pet-mira", "pet-pip-2"));
});

test("weather codes, and junk reads as clear", () => {
  const w = (weather_code) => weatherFor({ current: { weather_code } });
  assert.deepEqual([0, 2, 3, 45, 51, 53, 55, 61, 80, 65, 95].map(w), ["clear", "clear", "cloudy", "cloudy", "cloudy", "cloudy", "cloudy", "rain", "rain", "storm", "storm"]);
  // drizzle stays cloudy whatever falls; rain needs some water (an old reply without the amount still rains)
  const wp = (weather_code, precipitation) => weatherFor({ current: { weather_code, precipitation } });
  assert.deepEqual([wp(53, 0.15), wp(61, 0.05), wp(61, 0.3), wp(80, 0), wp(81, 1.2), wp(95, 0)], ["cloudy", "cloudy", "rain", "cloudy", "rain", "storm"]);
  for (const junk of [null, {}, { current: {} }, { current: { weather_code: "x" } }]) assert.equal(weatherFor(junk), "clear");
});

test("festivals follow the Singapore date, lunar ones included", () => {
  const at = (d) => festivalAt(Date.parse(`${d}T12:00:00+08:00`));
  assert.equal(at("2026-12-21"), "christmas");
  assert.equal(at("2026-12-27"), null);
  assert.equal(at("2026-10-31"), "halloween");
  for (const d of ["2027-02-05", "2027-02-07", "2027-02-20", "2028-01-26", "2029-02-13"]) assert.equal(at(d), "newyear", d);
  assert.equal(at("2027-03-01"), null);
  for (const d of ["2026-09-25", "2027-09-15", "2028-10-03"]) assert.equal(at(d), "midautumn", d);
  assert.equal(festivalAt(Date.parse("2026-11-30T16:30:00Z")), "christmas", "already 1 December in Singapore");
  // agent village: the viewer's own date (this test process runs in TZ=America/Los_Angeles below)
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", `import { festivalAt } from ${JSON.stringify(new URL("../src/village_season.js", import.meta.url).href)}; const t = Date.parse("2026-11-30T16:30:00Z"); console.log(festivalAt(t, { local: true }), festivalAt(t))`], { env: { ...process.env, TZ: "America/Los_Angeles" }, encoding: "utf8" });
  assert.equal(r.stdout.trim(), "null christmas", "still 30 November in Los Angeles, already Christmas time in Singapore");
});

test("preview switches only accept known names", () => {
  assert.deepEqual(previewOf("?web=1&weather=rain&festival=newyear"), { weather: "rain", festival: "newyear" });
  assert.deepEqual(previewOf("?weather=<x>&festival=toString"), { weather: null, festival: null });
});

test("a nearly used-up plan makes idle villagers hungry, with a note; working villagers keep working", async () => {
  const { moodFor, moodNote, createFeelings } = await import("../src/pet_moods.js");
  const now = Date.now(), f = createFeelings();
  const worker = { stats: { last_finished_at: new Date(now).toISOString() }, plan: { label: "5-hour", used: 93, resets_at: new Date(now + 3600e3).toISOString() } };
  assert.equal(moodFor({ mode: "idle", feelings: f, worker, now }), "hungry");
  assert.equal(moodFor({ mode: "working", feelings: f, worker, now }), "working");
  assert.match(moodNote("hungry", worker, now), /^5-hour plan 93% used: low on snacks until \d\d:\d\d$/);
  assert.equal(moodFor({ mode: "idle", feelings: f, worker: { ...worker, plan: { ...worker.plan, used: 60 } }, now }), "idle");
  assert.equal(moodFor({ mode: "idle", feelings: f, worker: { ...worker, plan: { ...worker.plan, resets_at: new Date(now - 1).toISOString() } }, now }), "idle", "after the reset");
  assert.equal(moodNote("hungry", { stats: {} }, now), "Hungry for a job");
});

test("a low plan note gives the weekday when the reset is days away", async () => {
  const { moodNote } = await import("../src/pet_moods.js");
  const now = new Date(2026, 11, 22, 10).getTime();
  const w = (ms) => ({ plan: { label: "Week", used: 92, resets_at: new Date(now + ms).toISOString() } });
  assert.match(moodNote("hungry", w(4 * 86400e3), now), /until Sat \d\d:\d\d$/);
  assert.match(moodNote("hungry", w(3 * 3600e3), now), /until \d\d:\d\d$/);
});
