"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Layout = require("../src/layout.js");

const cab = (id, type, width, wall, extra = {}) => ({ id, name: id, type, width, depth: type === "wall" ? 320 : 560, height: type === "tall" ? 2100 : 720, legs: type === "wall" ? 0 : 120, wall, ...extra });

test("straight: cabinets placed left to right, wall units above", () => {
  const r = Layout.computeLayout([cab("a", "base", 600), cab("b", "sink", 800), cab("w", "wall", 600)], { shape: "straight" });
  assert.deepEqual(r.placements.a.rect, [0, 0, 600, 560]);
  assert.deepEqual(r.placements.b.rect, [600, 0, 800, 560]);
  assert.deepEqual([r.placements.w.rect, r.placements.w.y], [[0, 0, 600, 320], 1450]);
});

test("L: B run starts below the A run; blind corner closes the corner", () => {
  const cabs = [cab("a", "base", 600, "A"), cab("k", "cornerBlind", 1100, "A"), cab("b", "base", 600, "B")];
  const r = Layout.computeLayout(cabs, { shape: "L", walls: { A: 1700, B: 2000 } });
  assert.deepEqual(r.placements.b.rect, [1700 - 560, 560, 560, 600]);
  assert.equal(r.placements.b.rot, -90);
  assert.ok(!r.warnings.some((w) => w.code === "deadCorner"));
  const dead = Layout.computeLayout([cab("a", "base", 600, "A"), cab("b", "base", 600, "B")], { shape: "L" });
  assert.ok(dead.warnings.some((w) => w.code === "deadCorner"));
});

test("L-corner unit: the B run starts after its 900 mm leg", () => {
  const r = Layout.computeLayout([cab("l", "cornerL", 900, "A"), cab("b", "base", 600, "B")], { shape: "L", walls: { A: 900, B: 2000 } });
  assert.equal(r.placements.b.rect[1], 900);
});

test("U: A run starts after the C run depth, C faces +x", () => {
  const r = Layout.computeLayout([cab("c", "base", 600, "C"), cab("a", "base", 600, "A")], { shape: "U" });
  assert.equal(r.placements.a.rect[0], 560);
  assert.deepEqual([r.placements.c.rot, r.placements.c.rect], [90, [0, 560, 560, 600]]);
});

test("overflow, window and door warnings", () => {
  const cabs = [cab("a", "base", 2000, "A"), cab("b", "base", 2000, "A"), cab("w", "wall", 800, "A")];
  const r = Layout.computeLayout(cabs, { shape: "straight", walls: { A: 3600 }, openings: [{ id: "o", wall: "A", type: "window", from: 200, width: 900, sill: 1000, height: 1200 }, { id: "d", wall: "A", type: "door", from: 3000, width: 900, height: 2000 }] });
  assert.deepEqual(r.warnings.find((w) => w.code === "overflow"), { code: "overflow", wall: "A", layer: "floor", over: 400 });
  assert.ok(r.warnings.some((w) => w.code === "window" && w.id === "w"));
  assert.ok(r.warnings.some((w) => w.code === "door" && w.id === "b"));
});

test("work triangle: legs and total checked against 1.2–2.7 m and 4–8 m", () => {
  const cabs = [cab("s", "sink", 800, "A", { appliance: "sink" }), cab("x", "base", 1200, "A"), cab("h", "base", 600, "A", { appliance: "hob" }), cab("f", "tall", 600, "B", { appliance: "fridge" })];
  const r = Layout.computeLayout(cabs, { shape: "L", walls: { A: 3600, B: 2800 } });
  assert.equal(r.triangle.legs[0], 2300 - 400);
  assert.ok(r.triangle.total > 0);
  assert.equal(typeof r.triangle.totalOk, "boolean");
});

test("one-piece worktop: L runs joined at the corner, tall units excluded", () => {
  const cabs = [cab("t", "tall", 600, "A"), cab("a", "base", 1800, "A"), cab("k", "cornerBlind", 1100, "A"), cab("b", "base", 1200, "B")];
  const r = Layout.computeLayout(cabs, { shape: "L", walls: { A: 3500, B: 2800 } });
  const A = r.runs.find((x) => x.wall === "A");
  const B = r.runs.find((x) => x.wall === "B");
  assert.deepEqual([A.from, A.length, A.depth], [580, 3500 - 580, 600]);
  assert.deepEqual([B.from, B.length], [600, 560 + 1200 + 20 - 600]);
});

test("galley and island: second row faces back, aisle warning", () => {
  const g = Layout.computeLayout([cab("a", "base", 600, "A"), cab("b", "base", 600, "B")], { shape: "galley", aisle: 1000 });
  assert.equal(g.placements.b.rot, 180);
  assert.equal(g.placements.b.rect[1], 560 + 1000);
  assert.ok(g.warnings.some((w) => w.code === "aisle"));
  const i = Layout.computeLayout([cab("a", "base", 600, "A"), cab("i", "base", 1200, "I")], { shape: "island", islandOffset: 600 });
  assert.deepEqual(i.placements.i.rect, [600, 560 + 1200, 1200, 560]);
});

test("moveCabinet inserts at the drop position on another wall", () => {
  const cabs = [cab("a", "base", 600, "A"), cab("b", "base", 600, "A"), cab("c", "base", 600, "B")];
  const moved = Layout.moveCabinet(cabs, "a", "B", 1000, { shape: "L" });
  assert.deepEqual(moved.map((c) => c.id + c.wall), ["bA", "cB", "aB"]);
  const front = Layout.moveCabinet(cabs, "b", "A", 10, { shape: "L" });
  assert.deepEqual(front.map((c) => c.id), ["b", "a", "c"]);
});

test("corner unit that does not reach the corner is reported", () => {
  const r = Layout.computeLayout([cab("a", "base", 600, "A"), cab("k", "cornerBlind", 1100, "A"), cab("b", "base", 600, "B")], { shape: "L", walls: { A: 2600 } });
  assert.deepEqual(r.warnings.find((w) => w.code === "cornerGap"), { code: "cornerGap", wall: "B", name: "k", gap: 900 });
});

test("an opening that sticks out of its wall gives a warning", () => {
  const cab = [{ id: "a", name: "A", type: "base", width: 600, depth: 560, height: 720, legs: 100, wall: "A" }];
  const ok = Layout.computeLayout(cab, { shape: "straight", walls: { A: 3000 }, openings: [{ wall: "A", type: "window", from: 500, width: 1000, sill: 1000, height: 1000 }] });
  assert.equal(ok.warnings.filter((w) => w.code === "openOut").length, 0);
  const bad = Layout.computeLayout(cab, { shape: "straight", walls: { A: 3000 }, openings: [{ wall: "A", type: "door", from: 2500, width: 900, sill: 0, height: 2000 }] });
  assert.deepEqual(bad.warnings.filter((w) => w.code === "openOut").map((w) => w.over), [400]);
});
