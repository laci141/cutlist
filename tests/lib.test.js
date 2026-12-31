"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { optimize, edgeLength, cabinetParts, expandParts } = require("../src/lib.js");

const SHEET = { length: 2800, width: 2070, grain: false };
const SETTINGS = { kerf: 4, trim: 10, minOffcut: 100 };

function overlaps(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

test("expandParts makes one instance per quantity", () => {
  const items = expandParts([{ id: "a", name: "A", length: 500, width: 300, qty: 3 }]);
  assert.equal(items.length, 3);
  assert.deepEqual(items.map((i) => i.copy), [1, 2, 3]);
});

test("every part is placed inside the trimmed sheet without overlap", () => {
  const parts = [
    { id: "a", name: "Side", length: 720, width: 560, qty: 6 },
    { id: "b", name: "Shelf", length: 562, width: 540, qty: 5 },
    { id: "c", name: "Rail", length: 564, width: 100, qty: 8 },
  ];
  const r = optimize(parts, SHEET, SETTINGS);
  assert.equal(r.unplaced.length, 0);
  assert.equal(r.partCount, 19);
  const placed = r.sheets.flatMap((s) => s.placed);
  assert.equal(placed.length, 19);
  for (const s of r.sheets) {
    for (const p of s.placed) {
      assert.ok(p.x >= 10 && p.y >= 10, "respects edge trim");
      assert.ok(p.x + p.w <= 2790 && p.y + p.h <= 2060, "inside usable area");
    }
    for (let i = 0; i < s.placed.length; i++) {
      for (let j = i + 1; j < s.placed.length; j++) {
        assert.ok(!overlaps(s.placed[i], s.placed[j]), "no overlap");
      }
    }
  }
});

test("kerf keeps a gap between neighbouring parts", () => {
  const parts = [{ id: "a", name: "Strip", length: 1000, width: 200, qty: 2 }];
  const r = optimize(parts, SHEET, { kerf: 4, trim: 0, minOffcut: 0 });
  const [p, q] = r.sheets[0].placed;
  const gapX = Math.abs(p.x - q.x) - p.w;
  const gapY = Math.abs(p.y - q.y) - p.h;
  assert.ok(gapX >= 4 || gapY >= 4, `expected >=4 mm gap, got x=${gapX} y=${gapY}`);
});

test("grain-locked part is never rotated on a grained sheet", () => {
  const sheet = { length: 2800, width: 2070, grain: true };
  const parts = [{ id: "a", name: "Door", length: 2000, width: 400, qty: 4, grain: true }];
  const r = optimize(parts, sheet, SETTINGS);
  for (const p of r.sheets.flatMap((s) => s.placed)) {
    assert.equal(p.rotated, false);
    assert.equal(p.w, 2000);
  }
});

test("a part bigger than the sheet is reported as unplaced", () => {
  const parts = [{ id: "a", name: "Huge", length: 3000, width: 2500, qty: 1 }];
  const r = optimize(parts, SHEET, SETTINGS);
  assert.equal(r.unplaced.length, 1);
  assert.equal(r.sheetCount, 0);
});

test("rotation lets a tall part fit when grain allows it", () => {
  const parts = [{ id: "a", name: "Long", length: 2000, width: 2700, qty: 1 }];
  const r = optimize(parts, SHEET, SETTINGS);
  assert.equal(r.unplaced.length, 0);
  assert.equal(r.sheets[0].placed[0].rotated, true);
});

test("edgeLength sums banded edges times quantity", () => {
  const len = edgeLength({ length: 600, width: 400, qty: 2, edges: { L1: true, L2: false, W1: true, W2: false } });
  assert.equal(len, 2000);
});

test("base cabinet parts follow frameless construction", () => {
  const parts = cabinetParts(
    { id: "c1", name: "B60", type: "base", width: 600, height: 720, depth: 560, shelves: 1, doors: 1, drawers: 0 },
    { carcassThickness: 18, frontGap: 3 },
  );
  const byName = Object.fromEntries(parts.map((p) => [p.name, p]));
  assert.deepEqual([byName["B60 · Side"].length, byName["B60 · Side"].width, byName["B60 · Side"].qty], [720, 560, 2]);
  assert.equal(byName["B60 · Bottom"].length, 564);
  assert.equal(byName["B60 · Top rail"].qty, 2);
  assert.equal(byName["B60 · Shelf"].length, 562);
  assert.equal(byName["B60 · Back"].material, "back");
  assert.deepEqual([byName["B60 · Door"].length, byName["B60 · Door"].width], [717, 597]);
});

test("wall cabinet gets a full top instead of rails", () => {
  const parts = cabinetParts(
    { id: "c2", name: "W80", type: "wall", width: 800, height: 720, depth: 320, shelves: 2, doors: 2, drawers: 0 },
    { carcassThickness: 18, frontGap: 3 },
  );
  const names = parts.map((p) => p.name);
  assert.ok(names.includes("W80 · Top"));
  assert.ok(!names.includes("W80 · Top rail"));
  const door = parts.find((p) => p.name === "W80 · Door");
  assert.deepEqual([door.qty, door.width], [2, 397]);
});

const { cabinetHeights, cabinetHardware, hingesPerDoor } = require("../src/lib.js");

test("total height mode subtracts the legs from the carcass", () => {
  assert.deepEqual(cabinetHeights({ height: 1500, legHeight: 120, heightMode: "total" }), { carcass: 1380, legs: 120, total: 1500 });
  assert.deepEqual(cabinetHeights({ height: 720, legHeight: 120, heightMode: "carcass" }), { carcass: 720, legs: 120, total: 840 });
});

test("total height mode changes the generated side length", () => {
  const parts = cabinetParts(
    { id: "c", name: "T", type: "tall", width: 600, height: 1500, depth: 560, shelves: 0, doors: 1, drawers: 0, legHeight: 120, heightMode: "total" },
    { carcassThickness: 18, frontGap: 3 },
  );
  assert.equal(parts.find((p) => p.name === "T · Side").length, 1380);
});

test("hinge count follows door height", () => {
  assert.deepEqual([700, 900, 1200, 1900, 2300].map(hingesPerDoor), [2, 2, 3, 4, 5]);
});

test("hardware counts legs, hinges, handles and holes", () => {
  const settings = { frontGap: 3 };
  const base = cabinetHardware({ width: 800, height: 720, legHeight: 120, doors: 2, drawers: 0, shelves: 1, handleType: "bar", handleSpacing: 160 }, settings);
  assert.deepEqual([base.legs, base.hinges, base.handles, base.handleHoles, base.handleSpacing, base.shelfPins], [4, 4, 2, 4, 160, 4]);
  const wide = cabinetHardware({ width: 1000, height: 720, legHeight: 120, doors: 0, drawers: 3, shelves: 0, handleType: "knob" }, settings);
  assert.deepEqual([wide.legs, wide.handles, wide.handleHoles, wide.runnerPairs, wide.handleSpacing], [6, 3, 3, 3, 0]);
  const wall = cabinetHardware({ width: 600, height: 720, legHeight: 0, doors: 1, drawers: 0, shelves: 2, handleType: "none" }, settings);
  assert.deepEqual([wall.legs, wall.handles, wall.handleHoles], [0, 0, 0]);
});

const { cabinetRoles } = require("../src/lib.js");

test("side thickness of the chosen boards sets the inner width", () => {
  const mats = [{ id: "oak22", thickness: 22 }, { id: "carcass", thickness: 18 }, { id: "white16", thickness: 16 }];
  const parts = cabinetParts(
    { id: "c", name: "S", type: "sink", width: 800, height: 720, depth: 560, shelves: 1, doors: 2, drawers: 0, materials: { sideL: "oak22", sideR: "white16", body: "carcass", shelf: "white16" } },
    { carcassThickness: 18, frontGap: 3 },
    mats,
  );
  const by = Object.fromEntries(parts.map((p) => [p.name, p]));
  assert.ok(!by["S · Side"], "different sides are listed separately");
  assert.equal(by["S · Left side"].material, "oak22");
  assert.equal(by["S · Right side"].material, "white16");
  assert.equal(by["S · Bottom"].length, 800 - 22 - 16);
  assert.equal(by["S · Shelf"].material, "white16");
});

test("worktop is added per floor cabinet only when enabled", () => {
  const s = { carcassThickness: 18, frontGap: 3 };
  const base = cabinetParts({ id: "b", name: "B", type: "base", width: 600, height: 720, depth: 560, shelves: 0, doors: 1, drawers: 0, worktop: true }, s, []);
  const wt = base.find((p) => p.name === "B · Worktop");
  assert.deepEqual([wt.length, wt.width, wt.material, wt.edgeBand], [600, 600, "worktop", "eb-decor"]);
  const wall = cabinetParts({ id: "w", name: "W", type: "wall", width: 600, height: 720, depth: 320, shelves: 0, doors: 1, drawers: 0, worktop: true }, s, []);
  assert.ok(!wall.some((p) => p.name === "W · Worktop"));
});

test("old cabinets without roles fall back to the classic boards", () => {
  const r = cabinetRoles({});
  assert.deepEqual([r.materials.sideL, r.materials.back, r.materials.front, r.edges.front], ["carcass", "back", "front", "eb-decor"]);
});

test("bottom and top follow the old body board until they are set on their own", () => {
  const old = cabinetRoles({ materials: { body: "oak22" }, edges: { body: "eb-oak" } });
  assert.deepEqual([old.materials.bottom, old.materials.top, old.edges.bottom, old.edges.top], ["oak22", "oak22", "eb-oak", "eb-oak"]);
  const own = cabinetRoles({ materials: { body: "oak22", bottom: "white16", top: "carcass" }, edges: { body: "eb-oak", bottom: "eb-white" } });
  assert.deepEqual([own.materials.bottom, own.materials.top, own.edges.bottom, own.edges.top], ["white16", "carcass", "eb-white", "eb-oak"]);
  const mats = [{ id: "oak22", thickness: 22 }, { id: "white16", thickness: 16 }, { id: "carcass", thickness: 18 }];
  const parts = cabinetParts({ id: "c", name: "K", type: "wall", width: 600, height: 720, depth: 320, shelves: 0, doors: 1, drawers: 0, materials: { body: "oak22", bottom: "white16", top: "carcass" } }, { carcassThickness: 18, frontGap: 3 }, mats);
  const by = Object.fromEntries(parts.map((p) => [p.name, p]));
  assert.equal(by["K · Bottom"].material, "white16");
  assert.equal(by["K · Top"].material, "carcass");
});

test("a piece longer than the board is split into equal pieces", () => {
  const sheet = { length: 4100, width: 600, grain: true, trim: 0 };
  const r = optimize([{ id: "w", name: "Worktop", length: 5000, width: 600, qty: 1, grain: true }], sheet, { kerf: 4, trim: 10 });
  assert.equal(r.unplaced.length, 0);
  const placed = r.sheets.flatMap((s) => s.placed);
  assert.deepEqual(placed.map((p) => p.w).sort(), [2500, 2500]);
  assert.deepEqual(placed.map((p) => p.name).sort(), ["Worktop (1/2)", "Worktop (2/2)"]);
  assert.deepEqual(r.split, [{ partId: "w", name: "Worktop", pieces: 2 }]);
});

test("board trim overrides the global trim (worktop 0 mm)", () => {
  const part = [{ id: "w", name: "Worktop", length: 800, width: 600, qty: 1 }];
  const noTrim = optimize(part, { length: 4100, width: 600, grain: true, trim: 0 }, { kerf: 4, trim: 10 });
  assert.equal(noTrim.unplaced.length, 0);
  const globalTrim = optimize(part, { length: 4100, width: 600, grain: true }, { kerf: 4, trim: 10 });
  assert.equal(globalTrim.unplaced.length, 1, "600 wide does not fit 600 - 2*10");
});

test("too wide pieces still stay unplaced", () => {
  const r = optimize([{ id: "x", name: "X", length: 500, width: 3000, qty: 1, grain: true }], { length: 2800, width: 2070, grain: true }, { kerf: 4, trim: 10 });
  assert.equal(r.unplaced.length, 1);
});

const { drawerBoxParts, pickNominalLength } = require("../src/lib.js");
const BASE = { id: "d", name: "D", type: "drawer", width: 600, height: 720, depth: 560, shelves: 0, doors: 0, drawers: 3 };
const S = { carcassThickness: 18, frontGap: 3, drawerClearance: 10 };

test("nominal length is the largest Blum NL that fits the depth", () => {
  assert.equal(pickNominalLength(560, 10), 550);
  assert.equal(pickNominalLength(500, 10), 450);
  assert.equal(pickNominalLength(250, 10), null);
});

test("TANDEMBOX antaro: bottom LW-75 x NL-24, back LW-87 x 84 (height M)", () => {
  const r = drawerBoxParts({ ...BASE, drawerSystem: "tandembox", drawerHeight: "M" }, 564, S);
  assert.equal(r.nl, 550);
  assert.deepEqual(r.parts, [
    { name: "Drawer bottom", length: 489, width: 526, qty: 3 },
    { name: "Drawer back", length: 477, width: 84, qty: 3 },
  ]);
});

test("LEGRABOX: bottom LW-35 x NL-10, back LW-38 x 63 (height M)", () => {
  const r = drawerBoxParts({ ...BASE, drawerSystem: "legrabox", drawerHeight: "M", drawerNL: 500 }, 564, S);
  assert.deepEqual(r.parts, [
    { name: "Drawer bottom", length: 529, width: 490, qty: 3 },
    { name: "Drawer back", length: 526, width: 63, qty: 3 },
  ]);
});

test("unknown back height gives a warning instead of a wrong part", () => {
  const r = drawerBoxParts({ ...BASE, drawerSystem: "tandembox", drawerHeight: "X" }, 564, S);
  assert.deepEqual(r.parts.map((p) => p.name), ["Drawer bottom"]);
  assert.deepEqual(r.warnings, ["noBackHeight"]);
});

test("MOVENTO wooden box: inside width LW-42, sides NL long", () => {
  const r = drawerBoxParts({ ...BASE, drawerSystem: "movento", drawerBoxHeight: 150 }, 564, S);
  assert.deepEqual(r.parts, [
    { name: "Drawer side", length: 550, width: 150, qty: 6 },
    { name: "Drawer front/back", length: 522, width: 121, qty: 6 },
    { name: "Drawer bottom", length: 522, width: 518, qty: 3 },
  ]);
});

test("drawer box parts are added to the cabinet on the drawer board", () => {
  const parts = cabinetParts({ ...BASE, drawerSystem: "legrabox", drawerHeight: "C" }, S, [{ id: "carcass", thickness: 18 }]);
  const back = parts.find((p) => p.name === "D · Drawer back");
  assert.deepEqual([back.length, back.width, back.qty, back.material], [526, 148, 3, "drawer16"]);
  const none = cabinetParts({ ...BASE }, S, []);
  assert.ok(!none.some((p) => /Drawer (bottom|back)/.test(p.name)));
});

test("Blum back heights match the Blum planning documents", () => {
  const { DRAWER_SYSTEMS } = require("../src/lib.js");
  // TANDEMBOX antaro ordering info p5/7/11/15/21, LEGRABOX ordering info p11/15/23/33/63
  assert.deepEqual(DRAWER_SYSTEMS.tandembox.backH, { N: 69, M: 84, K: 116, C: 167, D: 199 });
  assert.deepEqual(DRAWER_SYSTEMS.legrabox.backH, { N: 39, M: 63, K: 101, C: 148, F: 212 });
  for (const k of ["tandembox", "legrabox", "movento"]) {
    assert.ok(Object.values(DRAWER_SYSTEMS[k].verified).every(Boolean), `${k} fully verified`);
  }
});

const { drillPlan, drillDxf, hingePositions, runnerScrews } = require("../src/lib.js");
const DS = { carcassThickness: 18, frontGap: 3, drawerClearance: 10 };

test("hinge positions: 100 mm from both ends, extra hinges evenly between", () => {
  assert.deepEqual(hingePositions(717, 2, 100), [100, 617]);
  assert.deepEqual(hingePositions(2097, 5, 100), [100, 574.3, 1048.5, 1522.8, 1997]);
  assert.deepEqual(hingePositions(717, 2, 80), [80, 637]);
});

test("door: Blum cup Ø35 × 13 at 5 mm boring distance, plate 37/32 on the hinge side", () => {
  const p = drillPlan({ id: "b", type: "base", width: 600, height: 720, depth: 560, shelves: 0, doors: 1, drawers: 0, handleType: "none" }, DS, []);
  const door = p.parts.find((x) => x.key === "door");
  assert.deepEqual(door.holes.map((h) => [h.kind, h.x, h.y, h.d, h.depth]), [["cup", 574.5, 100, 35, 13], ["cup", 574.5, 617, 35, 13]], "hinged on the left side: seen from inside the cups are on the right");
  const left = p.parts.find((x) => x.key === "sideL");
  assert.deepEqual(left.holes.map((h) => [h.x, h.y]), [[37, 85.5], [37, 117.5], [37, 602.5], [37, 634.5]]);
  assert.ok(!p.parts.some((x) => x.key === "sideR"), "single door: no plate holes on the right side");
});

test("shelf pins: full 32 mm rows, 37 mm from front and back", () => {
  const p = drillPlan({ id: "w", type: "wall", width: 600, height: 720, depth: 320, shelves: 2, doors: 0, drawers: 0 }, DS, []);
  const pins = p.parts.find((x) => x.key === "sideL").holes;
  assert.ok(pins.every((h) => h.kind === "pin" && h.d === 5 && h.depth === 13));
  assert.deepEqual([...new Set(pins.map((h) => h.x))], [37, 283]);
  const ys = [...new Set(pins.map((h) => h.y))];
  assert.ok(ys.every((y, i) => i === 0 || y - ys[i - 1] === 32), "32 mm pitch");
});

test("Blum runner screws come from the cabinet profile tables", () => {
  assert.deepEqual(runnerScrews("tandembox", 500), [19, 37, 261, 293]);
  assert.deepEqual(runnerScrews("legrabox", 550), [19, 37, 69, 243, 261, 293, 357]);
  assert.deepEqual(runnerScrews("movento", 500), []);
  const p = drillPlan({ id: "d", type: "drawer", width: 600, height: 720, depth: 560, shelves: 0, doors: 0, drawers: 3, drawerSystem: "tandembox", drawerHeight: "M", handleType: "bar", handleSpacing: 128 }, DS, []);
  const runner = p.parts.find((x) => x.key === "sideL").holes.filter((h) => h.kind === "runner");
  assert.equal(runner.length, 3 * 4);
  const ys = [...new Set(runner.map((h) => h.y))];
  assert.ok(ys.every((y) => y > 0 && y < 720), "runner holes inside the side: " + ys);
  assert.deepEqual(ys, [(237 + 3) - 1.5 - 33, 2 * 240 - 1.5 - 33, 3 * 240 - 1.5 - 33]);
  const front = p.parts.find((x) => x.key === "drawerFront");
  assert.deepEqual(front.holes.map((h) => [h.x, h.y]), [[234.5, 45], [362.5, 45]]);
});

test("DXF has outlines, circles on hole layers and a valid end", () => {
  const plan = drillPlan({ id: "b", type: "base", width: 600, height: 720, depth: 560, shelves: 1, doors: 1, drawers: 0, handleType: "knob" }, DS, []);
  const dxf = drillDxf([{ name: "B", plan }]);
  assert.match(dxf, /^999\r\n[^\r]*millimetres\r\n0\r\nSECTION\r\n2\r\nHEADER/);
  assert.match(dxf, /\r\n0\r\nSECTION\r\n2\r\nENTITIES/);
  assert.match(dxf, /CUP_D35_13/);
  assert.match(dxf, /HANDLE_D5_THROUGH/);
  assert.ok(dxf.trim().endsWith("EOF"));
  assert.equal((dxf.match(/\r\nCIRCLE\r\n/g) || []).length, plan.parts.reduce((s, p) => s + p.holes.length, 0));
});

test("dining table with panel legs: top, 2 legs, rail", () => {
  const { CABINET_DEFAULTS } = require("../src/lib.js");
  const cab = { id: "t", name: "T", type: "diningTable", ...CABINET_DEFAULTS.diningTable };
  const parts = cabinetParts(cab, { carcassThickness: 18, frontGap: 3 }, [{ id: "front", thickness: 25 }, { id: "carcass", thickness: 18 }]);
  const by = Object.fromEntries(parts.map((p) => [p.name, p]));
  assert.deepEqual([by["T · Tabletop"].length, by["T · Tabletop"].width, by["T · Tabletop"].material], [1600, 900, "front"]);
  assert.deepEqual([by["T · Leg"].length, by["T · Leg"].width, by["T · Leg"].qty], [725, 800, 2]);
  assert.deepEqual([by["T · Rail"].length, by["T · Rail"].width], [1600 - 100 - 36, 100]);
  assert.equal(parts.length, 3);
});

test("desk gets a modesty panel, coffee table a lower shelf, bought legs only the top", () => {
  const { CABINET_DEFAULTS, cabinetHardware } = require("../src/lib.js");
  const S = { carcassThickness: 18, frontGap: 3 };
  const desk = cabinetParts({ id: "d", name: "D", type: "desk", ...CABINET_DEFAULTS.desk }, S, []);
  assert.ok(desk.some((p) => p.name === "D · Modesty panel" && p.width === 400));
  const coffee = cabinetParts({ id: "c", name: "C", type: "coffeeTable", ...CABINET_DEFAULTS.coffeeTable }, S, []);
  assert.ok(coffee.some((p) => p.name === "C · Lower shelf"));
  const metal = { id: "m", name: "M", type: "diningTable", ...CABINET_DEFAULTS.diningTable, legType: "metal" };
  assert.deepEqual(cabinetParts(metal, S, []).map((p) => p.name), ["M · Tabletop"]);
  assert.equal(cabinetHardware(metal, S).tableLegs, 4);
  assert.equal(cabinetHardware({ ...metal, legType: "frame" }, S).tableFrames, 2);
});

test("wardrobe: full top, hat shelf, hanging rail in the hardware", () => {
  const { CABINET_DEFAULTS, cabinetHardware, categoryOf } = require("../src/lib.js");
  const cab = { id: "w", name: "W", type: "wardrobe", ...CABINET_DEFAULTS.wardrobe };
  const names = cabinetParts(cab, { carcassThickness: 18, frontGap: 3 }, []).map((p) => p.name);
  assert.ok(names.includes("W · Top") && names.includes("W · Fixed shelf") && !names.includes("W · Top rail"));
  const hw = cabinetHardware(cab, { carcassThickness: 18, frontGap: 3 });
  assert.deepEqual([hw.rails, hw.railLength, hw.hinges], [1, 962, 2 * 5]);
  assert.equal(categoryOf("tvUnit"), "living");
  assert.equal(categoryOf("sink"), "kitchen");
});

test("corner cabinets: blind corner door + blind panel, L-corner two legs and two doors", () => {
  const { CABINET_DEFAULTS } = require("../src/lib.js");
  const S = { carcassThickness: 18, frontGap: 3 };
  const blind = cabinetParts({ id: "b", name: "B", type: "cornerBlind", ...CABINET_DEFAULTS.cornerBlind }, S, []);
  const by = Object.fromEntries(blind.map((p) => [p.name, p]));
  assert.deepEqual([by["B · Door"].width, by["B · Door"].qty], [1100 - 600 - 3, 1]);
  assert.deepEqual([by["B · Blind panel"].width, by["B · Blind panel"].material], [597, "carcass"]);
  const l = cabinetParts({ id: "l", name: "L", type: "cornerL", ...CABINET_DEFAULTS.cornerL }, S, []);
  const bl = Object.fromEntries(l.map((p) => [p.name, p]));
  assert.deepEqual([bl["L · Bottom"].length, bl["L · Bottom (leg)"].length], [882, 322]);
  assert.deepEqual([bl["L · Door"].width, bl["L · Door"].qty], [337, 2]);
});

const Cutlist = require("../src/lib.js");

test("feet: none ignores leg height, adjustable range, auto count, plinth part", () => {
  const base = { ...Cutlist.CABINET_DEFAULTS.base, id: "f", name: "F" };
  assert.equal(Cutlist.cabinetHeights({ ...base, footType: "none", legHeight: 120 }).legs, 0);
  const adj = { ...base, footType: "adjustable", legHeight: 120, legMin: 100, legMax: 150, legLoad: 100 };
  const hw = Cutlist.cabinetHardware(adj, { frontGap: 3 });
  assert.deepEqual([hw.legs, hw.footType, hw.legMin, hw.legMax, hw.legLoad], [4, "adjustable", 100, 150, 100]);
  assert.equal(Cutlist.cabinetHardware({ ...adj, width: 900 }, {}).legs, 6);
  assert.equal(Cutlist.cabinetHardware({ ...adj, legCount: 5 }, {}).legs, 5);
  assert.equal(Cutlist.legOutOfRange(adj), false);
  assert.equal(Cutlist.legOutOfRange({ ...adj, legHeight: 160 }), true);
  assert.equal(Cutlist.legOutOfRange({ ...adj, footType: "fixed", legHeight: 160 }), false);
  const parts = Cutlist.cabinetParts({ ...adj, footType: "plinth" }, { frontGap: 3, carcassThickness: 18 }, []);
  const plinth = parts.find((p) => p.partKey === "plinth");
  assert.deepEqual([plinth.length, plinth.width], [600, 120]);
  assert.ok(!Cutlist.cabinetParts(adj, { frontGap: 3, carcassThickness: 18 }, []).some((p) => p.partKey === "plinth"));
});

test("door handle holes follow handleTop / handleSide / orientation", () => {
  const cab = { ...Cutlist.CABINET_DEFAULTS.base, id: "h", name: "H", doors: 1, handleType: "bar", handleSpacing: 160, handleTop: 60, handleSide: 35, handleOrient: "v" };
  const holes = (c) => Cutlist.drillPlan(c, { frontGap: 3, carcassThickness: 18 }).parts.find((p) => p.key === "door").holes.filter((h) => h.kind === "handle");
  const v = holes(cab);
  assert.deepEqual(v.map((h) => h.y), [60, 220]);
  assert.ok(v.every((h) => h.x === v[0].x));
  const hz = holes({ ...cab, handleOrient: "h" });
  assert.deepEqual(hz.map((h) => h.y), [60, 60]);
  assert.equal(Math.abs(hz[0].x - hz[1].x), 160);
  const door = Cutlist.drillPlan({ ...cab, type: "wall" }, { frontGap: 3, carcassThickness: 18 }).parts.find((p) => p.key === "door");
  assert.deepEqual(door.holes.filter((h) => h.kind === "handle").map((h) => Math.round(door.h - h.y)), [60, 220]);
  assert.equal(holes({ ...cab, handleType: "knob" }).length, 1);
});

test("drawer handle follows the vertical / horizontal setting", () => {
  const { drawerHandleHoles } = require("../src/lib.js");
  const xy = (r) => r.holes.map((q) => [q.x, q.y]);
  // no direction saved (old projects) and horizontal: centred, 45 mm from the top
  assert.deepEqual(xy(drawerHandleHoles({ handleType: "bar", handleSpacing: 128 }, 597, 237, 60)), [[234.5, 45], [362.5, 45]]);
  assert.deepEqual(xy(drawerHandleHoles({ handleType: "bar", handleSpacing: 128, handleOrient: "h" }, 597, 237, 60)), [[234.5, 45], [362.5, 45]]);
  // vertical: centred across, first hole at handleTop
  const v = drawerHandleHoles({ handleType: "bar", handleSpacing: 128, handleOrient: "v", handleTop: 50 }, 597, 357, 60);
  assert.equal(v.vertical, true);
  assert.deepEqual(xy(v), [[298.5, 50], [298.5, 178]]);
  // vertical that would run past the lower edge: centred in the height
  assert.deepEqual(xy(drawerHandleHoles({ handleType: "bar", handleSpacing: 192, handleOrient: "v", handleTop: 50 }, 597, 237, 60)), [[298.5, 22.5], [298.5, 214.5]]);
  // does not fit at all: horizontal, fits = false
  const no = drawerHandleHoles({ handleType: "bar", handleSpacing: 340, handleOrient: "v", handleTop: 50 }, 497, 357, 60);
  assert.equal(no.vertical, false);
  assert.equal(no.fits, false);
});

test("drawer handle: own direction and position override the defaults", () => {
  const { drawerHandleHoles } = Cutlist;
  const xy = (r) => r.holes.map((q) => [q.x, q.y]);
  const base = { handleType: "bar", handleSpacing: 160, handleOrient: "v", handleTop: 60, handleSide: 35 };
  // own direction wins over the door direction
  assert.deepEqual(xy(drawerHandleHoles({ ...base, drawerHandleOrient: "h" }, 497, 357, 60)), [[168.5, 45], [328.5, 45]]);
  assert.deepEqual(xy(drawerHandleHoles({ ...base, handleOrient: "h", drawerHandleOrient: "v" }, 497, 357, 60)), [[248.5, 60], [248.5, 220]]);
  // own top and side, seen from the front
  assert.deepEqual(xy(drawerHandleHoles({ ...base, drawerHandleOrient: "h", drawerHandleTop: 80, drawerHandleAlign: "left", drawerHandleSide: 50 }, 497, 357, 60)), [[50, 80], [210, 80]]);
  assert.deepEqual(xy(drawerHandleHoles({ ...base, drawerHandleAlign: "right", drawerHandleSide: 50 }, 497, 357, 60)), [[447, 60], [447, 220]]);
  // too low: moved up, 15 mm stays free
  const low = drawerHandleHoles({ ...base, drawerHandleTop: 300 }, 497, 357, 60);
  assert.equal(low.moved, true);
  assert.equal(low.holes[1].y, 342);
  assert.equal(drawerHandleHoles({ ...base, handleSpacing: 480, drawerHandleOrient: "h" }, 497, 357, 60).wide, true);
  // the drilling plan shows the inside face, so left becomes right
  const cab = { ...Cutlist.CABINET_DEFAULTS.drawer, ...base, id: "x", type: "drawer", width: 500, height: 720, drawers: 2, drawerHandleAlign: "left", drawerHandleSide: 50 };
  const front = Cutlist.drillPlan(cab, { frontGap: 3, carcassThickness: 18 }).parts.find((p) => p.key === "drawerFront");
  assert.deepEqual(front.holes.map((h) => [h.x, h.y]), [[447, 60], [447, 220]]);
});

test("drilling plan shows the inside face: door and right side are mirrored", () => {
  const cab = { ...Cutlist.CABINET_DEFAULTS.base, id: "m", name: "M", width: 800, height: 720, depth: 560, doors: 2, drawers: 0, shelves: 0, handleType: "bar", handleSpacing: 128, handleOrient: "v", handleTop: 60, handleSide: 35 };
  const plan = drillPlan(cab, DS, []);
  const xs = (key, copy, kind) => [...new Set(plan.parts.find((p) => p.key === key && (p.copy || 1) === copy).holes.filter((h) => h.kind === kind).map((h) => h.x))];
  // door width (800 - 6) / 2 = 397; door 1 hinges on the left side of the cabinet
  assert.deepEqual([xs("door", 1, "cup"), xs("door", 1, "handle")], [[374.5], [35]]);
  assert.deepEqual([xs("door", 2, "cup"), xs("door", 2, "handle")], [[22.5], [362]]);
  // x of both sides is measured from the front edge, the DXF of the right side is the mirror image
  assert.deepEqual([xs("sideL", 1, "plate"), xs("sideR", 1, "plate")], [[37], [37]]);
  const circles = (key) => [...drillDxf([{ name: "M", plan: { parts: plan.parts.filter((p) => p.key === key) } }]).matchAll(/PLATE_D5_13\r\n10\r\n([\d.]+)/g)].map((m) => Number(m[1]));
  assert.ok(circles("sideL").length > 0 && circles("sideL").every((x) => x === 37));
  assert.ok(circles("sideR").length > 0 && circles("sideR").every((x) => x === 560 - 37));
});

test("bed: frame parts and hardware from the mattress size", () => {
  const S = { carcassThickness: 18, frontGap: 3 };
  const bed = (over = {}) => ({ id: "b", name: "B", type: "bed", ...Cutlist.CABINET_DEFAULTS.bed, ...over });
  const by = (c) => Object.fromEntries(cabinetParts(c, S, []).map((p) => [p.partKey, [p.length, p.width, p.qty]]));
  // 1600 x 2000 mattress + 10 mm play, 18 mm boards
  assert.deepEqual(by(bed()), {
    bedHead: [1646, 1000, 1], bedFoot: [1646, 380, 1], bedSide: [2010, 230, 2], bedStrip: [2010, 60, 4], bedBeam: [2010, 100, 2],
  });
  const g = Cutlist.bedGeometry(bed(), 18, 18, 18);
  assert.deepEqual([g.outW, g.outL, g.slatY, g.beamY, g.bases, g.baseW], [1646, 2046, 280, 180, 2, 800]);
  const hw = Cutlist.cabinetHardware(bed(), S);
  assert.deepEqual([hw.bedFittings, hw.bedFeet, hw.bedFootHeight, hw.slatBases, hw.legs, hw.hinges, hw.handles, hw.shelfPins], [4, 2, 180, 2, 0, 0, 0, 0]);
  // single bed: no centre beam, one slatted base
  assert.equal(by(bed({ width: 900 })).bedBeam, undefined);
  assert.deepEqual([Cutlist.cabinetHardware(bed({ width: 900 }), S).bedFeet, Cutlist.cabinetHardware(bed({ width: 900 }), S).slatBases], [0, 1]);
  // different side boards are listed separately, thick ends make the bed longer, not the sides
  const two = by(bed({ materials: { sideL: "a", sideR: "b" } }));
  assert.deepEqual([two.bedSideL, two.bedSideR], [[2010, 230, 1], [2010, 230, 1]]);
  assert.equal(Cutlist.bedGeometry(bed(), 18, 18, 36).outL, 2082);
  assert.equal(Cutlist.bedGeometry(bed({ bedRecess: 200 }), 18, 18, 18).stripFits, false);
  assert.equal(drillPlan(bed(), DS, []).parts.length, 0);
});

test("corner units keep their fixed door count in cutting, drilling and hardware", () => {
  const S = { carcassThickness: 18, frontGap: 3 };
  for (const [type, n] of [["cornerL", 2], ["cornerBlind", 1]]) for (const typed of [0, 1, 2, 3]) {
    const c = { id: "k", name: "K", type, ...Cutlist.CABINET_DEFAULTS[type], doors: typed };
    const cut = cabinetParts(c, S, []).filter((p) => p.partKey === "door").reduce((s, p) => s + p.qty, 0);
    const drill = drillPlan(c, DS, []).parts.filter((p) => p.key === "door").length;
    assert.deepEqual([cut, drill, Cutlist.cabinetHardware(c, S).hinges], [n, n, 2 * n], `${type}, typed ${typed}`);
  }
});

test("drawer front grain: vertical swaps length and width, saved cabinets stay horizontal", () => {
  const S = { carcassThickness: 18, frontGap: 3 };
  const c = { id: "d", name: "D", type: "drawer", ...Cutlist.CABINET_DEFAULTS.drawer };
  const front = (over) => { const p = cabinetParts({ ...c, ...over }, S, []).find((q) => q.partKey === "drawerFront"); return [p.length, p.width, p.qty, p.grain]; };
  assert.deepEqual(front({}), [597, 237, 3, true]);
  assert.deepEqual(front({ drawerGrain: "h" }), [597, 237, 3, true]);
  assert.deepEqual(front({ drawerGrain: "v" }), [237, 597, 3, true]);
  // the drilling plan does not depend on the grain
  assert.deepEqual(drillPlan({ ...c, drawerGrain: "v" }, DS, []), drillPlan(c, DS, []));
});

test("bed storage: drawers and bedding box add their parts, a saved bed without the setting is unchanged", () => {
  const S = { carcassThickness: 18, frontGap: 3 };
  const bed = (over = {}) => ({ id: "b", name: "B", type: "bed", ...Cutlist.CABINET_DEFAULTS.bed, ...over });
  const by = (c) => Object.fromEntries(cabinetParts(c, S, []).map((p) => [p.partKey, [p.length, p.width, p.qty]]));
  const old = bed();
  delete old.bedStorage;
  assert.deepEqual(by(old), by(bed({ bedStorage: "none" })));
  const d = by(bed({ bedStorage: "drawers" }));
  assert.deepEqual([d.bedDrwFront, d.bedDrwSide, d.bedDrwEnd, d.bedDrwBottom], [[990, 130, 4], [600, 82, 8], [914, 82, 8], [950, 600, 4]]);
  // box + bottom + caster stay under the side board
  const st = Cutlist.bedGeometry(bed({ bedStorage: "drawers" }), 18, 18, 18, 18).storage;
  assert.equal(st.caster + 18 + st.boxH, 150 - st.gap);
  assert.equal(Cutlist.cabinetHardware(bed({ bedStorage: "drawers" }), S).casters, 16);
  // single bed: narrower drawers so that the two sides do not meet
  assert.equal(by(bed({ width: 900, bedStorage: "drawers" })).bedDrwBottom[1], 440);
  // no room under the side boards: no drawer parts
  assert.equal(by(bed({ bedClear: 100, bedStorage: "drawers" })).bedDrwFront, undefined);
  const x = by(bed({ bedStorage: "box" }));
  assert.deepEqual([x.bedBoxSide, x.bedBoxEnd, x.bedBoxBottom], [[2000, 232, 4], [713, 232, 4], [2000, 749, 2]]);
  assert.equal(Cutlist.cabinetHardware(bed({ bedStorage: "box" }), S).bedLifts, 2);
});

test("continuous grain: the drawer fronts are cut from one strip, in order along the grain", () => {
  const S = { carcassThickness: 18, frontGap: 3, kerf: 4, trim: 10 };
  const sheet = { length: 2800, width: 2070, grain: true };
  const cab = { id: "d", name: "D", type: "drawer", ...Cutlist.CABINET_DEFAULTS.drawer, drawerGrain: "v", drawerFlow: true };
  const fronts = (c, sh = sheet) => {
    const parts = cabinetParts(c, S, []).filter((p) => p.partKey === "drawerFront").map((p) => ({ ...p, id: "f" }));
    const r = Cutlist.optimize(parts, sh, S);
    return { r, placed: r.sheets.flatMap((s) => s.placed).sort((a, b) => a.copy - b.copy) };
  };
  const on = fronts(cab);
  const [a, b, c] = on.placed;
  assert.equal(on.r.partCount, 3);
  assert.deepEqual([b.y, c.y, b.x, c.x], [a.y, a.y, a.x + a.w + 4, a.x + 2 * (a.w + 4)]);
  assert.deepEqual(on.placed.map((p) => [p.copy, p.w, p.h]), [[1, 237, 597], [2, 237, 597], [3, 237, 597]]);
  // off, horizontal grain or a plain board: ordinary separate pieces
  assert.ok(fronts({ ...cab, drawerFlow: false }).placed.every((p) => !p.flow));
  assert.ok(fronts({ ...cab, drawerGrain: "h" }).placed.every((p) => !p.flow));
  assert.ok(fronts(cab, { ...sheet, grain: false }).placed.every((p) => !p.flow));
  // a strip longer than the board falls back to separate pieces
  assert.equal(fronts(cab, { length: 600, width: 2070, grain: true }).r.unplaced.length, 0);
});

test("shelf pins never run into hinge plate holes, whatever the cabinet height", () => {
  const S = { ...DS };
  const make = (over) => drillPlan({ id: "h", type: "base", width: 600, height: 720, depth: 560, shelves: 1, doors: 1, drawers: 0, handleType: "none", ...over }, S, []);
  for (const hingeGrid of [undefined, true]) {
    for (const hingeOffset of [80, 100]) {
      for (let height = 400; height <= 2400; height += 1) {
        const p = drillPlan({ id: "h", type: "tall", width: 600, height, depth: 560, shelves: 1, doors: height % 2 ? 1 : 2, drawers: 0, handleType: "none", hingeGrid }, { ...S, hingeOffset }, []);
        for (const side of p.parts.filter((x) => x.key.startsWith("side"))) {
          const front = side.holes.filter((h) => h.x === 37).map((h) => h.y).sort((a, b) => a - b);
          for (let i = 1; i < front.length; i++) assert.ok(front[i] - front[i - 1] >= 10 - 1e-6, `${height} ${hingeGrid}: ${front[i - 1]} / ${front[i]}`);
        }
      }
    }
  }
  // saved cabinet: hinges stay where they were, the blocked heights are gone on both sides, front and back
  const old = make({});
  assert.deepEqual(old.parts.find((x) => x.key === "door").holes.map((h) => h.y), [100, 617]);
  for (const key of ["sideL", "sideR"]) {
    const pins = old.parts.find((x) => x.key === key).holes.filter((h) => h.kind === "pin");
    assert.equal(pins.length, 28);
    assert.ok(!pins.some((h) => [82, 114, 594, 626].includes(h.y)));
  }
});

test("hinges on the 32 mm row: equal at both ends, plates and pins share one row", () => {
  assert.deepEqual(hingePositions(717, 2, 100, true), [102.5, 614.5]);
  for (let h = 400; h <= 2400; h += 1) {
    const count = h <= 900 ? 2 : h <= 1600 ? 3 : h <= 2000 ? 4 : 5;
    const ys = hingePositions(h, count, 100, true);
    assert.ok(Math.abs(ys[0] - 100) <= 8 && Math.abs(ys[0] - (h - ys[count - 1])) < 0.11, String(h));
    assert.ok(ys.every((y) => Math.abs(((y - ys[0]) / 32) % 1) < 1e-6), String(h));
  }
  const p = drillPlan({ id: "g", type: "base", width: 600, height: 720, depth: 560, shelves: 1, doors: 1, drawers: 0, handleType: "none", hingeGrid: true }, DS, []);
  const row = p.parts.find((x) => x.key === "sideL").holes.filter((h) => h.x === 37).map((h) => h.y).sort((a, b) => a - b);
  assert.equal(row.length, 18);
  assert.ok(row.every((y, i) => i === 0 || y - row[i - 1] === 32), "one unbroken row, no hole twice");
  const other = p.parts.find((x) => x.key === "sideR").holes.filter((h) => h.x === 37).map((h) => h.y);
  assert.deepEqual(other, row, "shelf pins level on both sides");
});
