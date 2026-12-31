"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Cutlist = require("../src/lib.js");

const S = { kerf: 4, trim: 10, drawerClearance: 10, carcassThickness: 18, frontGap: 3, edgeWaste: 10 };
const unit = (type, o) => ({ ...Cutlist.CABINET_DEFAULTS[type], hingeGrid: true, ...o, type, id: "x", name: "T" });
const part = (parts, key) => parts.filter((p) => p.partKey === key);
const CARCASS = ["base", "drawer", "sink", "wall", "tall", "wardrobe", "dresser", "nightstand", "bookcase", "tvUnit", "shoeCabinet", "box"];

test("doors and drawers never cover the same part of the front, at every height and count", () => {
  for (const type of CARCASS) for (let height = 500; height <= 2600; height += 50) for (const drawers of [1, 2, 3]) for (const drawerPos of ["", "top", "bottom"]) for (const drawerZone of [0, 150, 700, 3000]) {
    const cab = unit(type, { height, doors: 2, drawers, drawerPos, drawerZone });
    const f = Cutlist.frontLayout(cab, S);
    const what = JSON.stringify({ type, height, drawers, drawerPos, drawerZone });
    assert.ok(f.doorH > 0 && f.drawerH > 0, what);
    const door = [f.doorTop, f.doorTop + f.doorH];
    const drw = [f.drawerTop, f.drawerTop + drawers * f.drawerH + (drawers - 1) * 3];
    assert.ok(door[1] <= drw[0] - 2.99 || drw[1] <= door[0] - 2.99, `overlap ${what}`);
    // together with the gaps they fill the carcass height
    assert.ok(Math.abs(f.doorH + drawers * f.drawerH + 3 * (drawers + 1) - height) < 1e-6, what);
    const parts = Cutlist.cabinetParts(cab, S, []);
    assert.ok(Math.abs(part(parts, "door")[0].length - f.doorH) < 0.06, what);
    const fr = part(parts, "drawerFront")[0];
    assert.ok(Math.abs((cab.drawerGrain === "v" ? fr.length : fr.width) - f.drawerH) < 0.06, what);
  }
});

test("wardrobe-like unit from the chat: 2000 high, 3 doors, 2 drawers below", () => {
  const cab = unit("tall", { width: 800, height: 2000, depth: 550, doors: 3, drawers: 2 });
  const parts = Cutlist.cabinetParts(cab, S, []);
  assert.deepEqual([part(parts, "door")[0].length, part(parts, "door")[0].qty], [1597, 3]);
  assert.deepEqual([part(parts, "drawerFront")[0].width, part(parts, "drawerFront")[0].qty], [197, 2]);
  assert.equal(part(parts, "fixedShelf")[0].qty, 1);
  assert.equal(Cutlist.cabinetHardware(cab, S).hinges, 9); // 1597 mm: 3 per door, not 4
});

test("drawers go on top in kitchen floor units, below in other furniture, and can be moved", () => {
  const on = (type, o) => Cutlist.frontLayout(unit(type, { doors: 1, drawers: 1, ...o }), S).onTop;
  assert.equal(on("base"), true);
  assert.equal(on("tall"), false);
  assert.equal(on("base", { drawerPos: "bottom" }), false);
  assert.equal(on("tall", { drawerPos: "top" }), true);
});

test("a divider shelf separates doors and drawers", () => {
  const n = (type, o) => part(Cutlist.cabinetParts(unit(type, o), S, []), "fixedShelf").reduce((a, p) => a + p.qty, 0);
  assert.equal(n("box", { doors: 1, drawers: 0 }), 0);
  assert.equal(n("box", { doors: 1, drawers: 1 }), 1);
  assert.equal(n("tall", { doors: 1, drawers: 0 }), 1);
  assert.equal(n("tall", { doors: 1, drawers: 1 }), 1);
  assert.equal(n("wardrobe", { doors: 2, drawers: 2 }), 2);
});

test("drilling: hinges and pins stay behind the doors, runners behind the drawers", () => {
  for (const drawerPos of ["top", "bottom"]) for (let height = 700; height <= 2600; height += 50) {
    const cab = unit("box", { height, depth: 560, doors: 2, drawers: 2, shelves: 2, drawerPos, drawerSystem: "tandembox" });
    const f = Cutlist.frontLayout(cab, S);
    const plan = Cutlist.drillPlan(cab, S, []);
    for (const side of plan.parts.filter((p) => p.key.startsWith("side"))) {
      const of = (...k) => side.holes.filter((h) => k.includes(h.kind));
      assert.ok(of("plate").length && of("runner").length, "holes expected");
      for (const h of of("plate", "pin")) assert.ok(h.y > f.doorTop && h.y < f.doorTop + f.doorH && Math.abs(h.y - f.divider) > 20, `${h.kind} ${h.y} at ${height} ${drawerPos}`);
      for (const h of of("runner")) assert.ok(h.y > f.drawerTop && h.y < f.drawerTop + f.zone, `runner ${h.y} at ${height} ${drawerPos}`);
    }
    // the cup on the door and the plate on the side meet at the same height
    const door = plan.parts.find((p) => p.key === "door");
    const plates = plan.parts[0].holes.filter((h) => h.kind === "plate").map((h) => h.y);
    for (const cup of door.holes.filter((h) => h.kind === "cup")) assert.ok(plates.some((y) => Math.abs(y + 16 - (cup.y + f.doorTop)) < 0.06), "cup and plate");
  }
});

test("only doors or only drawers: the whole front, as before", () => {
  const d = Cutlist.frontLayout(unit("tall", { height: 2100, doors: 2, drawers: 0 }), S);
  assert.deepEqual([d.split, d.doorTop, d.doorH], [false, 1.5, 2097]);
  const w = Cutlist.frontLayout(unit("dresser", { height: 800, doors: 0, drawers: 4 }), S);
  assert.deepEqual([w.split, w.drawerTop, w.drawerH], [false, 1.5, 197]);
});
