"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Cutlist = require("../src/lib.js");
const Share = require("../src/share.js");

const S = { kerf: 4, trim: 10, drawerClearance: 10, carcassThickness: 18, frontGap: 3, edgeWaste: 10, hingeBoring: 5 };
const boards = (c = 18, f = 18, b = 3) => [{ id: "carcass", thickness: c }, { id: "front", thickness: f }, { id: "back", thickness: b }];
const unit = (type, o) => ({ ...Cutlist.CABINET_DEFAULTS[type], hingeGrid: true, ...o, type, id: "x", name: "T" });
const of = (parts, key) => parts.filter((p) => p.partKey === key).map((p) => [p.length, p.width, p.qty]);
const get = (plan, key, copy) => plan.parts.find((p) => p.key === key && (!copy || p.copy === copy));
const holes = (part, kind) => part.holes.filter((h) => h.kind === kind);
const r1 = (v) => Math.round(v * 10) / 10;

test("inset doors: size, plates and boring distance follow the Blum catalogue", () => {
  const cab = unit("wall", { width: 800, height: 720, depth: 320, doors: 2, shelves: 1, doorType: "inset" });
  const parts = Cutlist.cabinetParts(cab, S, boards(18, 19));
  // (764 - 3 gaps x 3) / 2 wide, 684 - 2 x 3 high
  assert.deepEqual(of(parts, "door"), [[678, 377.5, 2]]);
  // 20 mm behind the 19 mm door
  assert.deepEqual(of(parts, "shelf"), [[762, 281, 1]]);
  const plan = Cutlist.drillPlan(cab, S, boards(18, 19));
  // 37 + front thickness + 1.5
  assert.deepEqual([...new Set(holes(get(plan, "sideL"), "plate").map((h) => h.x))], [57.5]);
  // gap 3 mm = 7 - TB -> TB 4, cup centre 21.5 from the hinge edge (inside view of a left door: from the right)
  assert.deepEqual([...new Set(holes(get(plan, "door", 1), "cup").map((h) => r1(377.5 - h.x)))], [21.5]);
  assert.equal(Cutlist.cabinetHardware(cab, S, boards(18, 19)).hingesInset, 4);
});

test("inset doors: cups and plates are at the same height, doors stay inside their compartment", () => {
  for (const type of ["base", "wall", "tall", "wardrobe", "box"]) for (const doors of [1, 2, 3, 4]) for (const height of [500, 720, 1450, 2100]) for (const hingeGrid of [true, false]) {
    const cab = unit(type, { width: doors * 350, height, depth: 560, doors, shelves: 2, hingeGrid, doorType: "inset" });
    const t = Cutlist.roleThickness(cab, S, boards());
    const fronts = Cutlist.doorFronts(cab, S, t);
    const { bays, dividers } = Cutlist.compartments(cab, 18, 18, 18);
    assert.equal(fronts.length, doors);
    for (const f of fronts) assert.ok(bays.some((b) => f.x >= b.x + 2.9 && f.x + f.w <= b.x + b.w - 2.9), `${type} ${doors}`);
    const plan = Cutlist.drillPlan(cab, S, boards());
    const spanTop = 18;
    const cups = fronts.flatMap((f, i) => holes(get(plan, "door", i + 1), "cup").map((h) => r1(h.y + f.y)));
    const plates = plan.parts.filter((p) => /^(side|divider)/.test(p.key)).flatMap((p) => holes(p, "plate").map((h) => r1(h.y + (p.key.startsWith("divider") ? spanTop : 0))));
    for (const y of cups) assert.ok(plates.includes(r1(y - 16)) && plates.includes(r1(y + 16)), `${type} ${doors} ${height} cup ${y}`);
    assert.equal(dividers.length, doors > 2 ? Math.ceil(doors / 2) - 1 : 0);
  }
});

test("sliding doors: 24 mm overlap, 30 mm below the carcass, one compartment per door", () => {
  const cab = unit("wardrobe", { width: 2000, height: 2200, depth: 600, doors: 2, doorType: "sliding", footType: "adjustable", legHeight: 100 });
  assert.deepEqual(of(Cutlist.cabinetParts(cab, S, boards()), "door"), [[2230, 1012, 2]]);
  assert.deepEqual(of(Cutlist.cabinetParts(cab, S, boards()), "divider"), [[2164, 600, 1]]);
  const [a, b] = Cutlist.doorFronts(cab, S, Cutlist.roleThickness(cab, S, boards()));
  assert.equal(r1(a.x + a.w - b.x), 24);
  assert.deepEqual([a.x, r1(b.x + b.w)], [0, 2000]);
  // 18 mm door: EB 32 -> 14 mm between the doors; the rear one runs 8 mm in front of the carcass
  assert.deepEqual([a.z, b.z - a.z - 18, b.y], [8, 14, -2.5]);
  const hw = Cutlist.cabinetHardware(cab, S, boards());
  assert.deepEqual([hw.hinges, hw.handles, hw.slidingSets, hw.slidingDoors], [0, 0, 1, 2]);
  const plan = Cutlist.drillPlan(cab, S, boards());
  assert.equal(plan.parts.some((p) => p.holes.some((h) => ["plate", "cup", "handle"].includes(h.kind))), false);
  // the divider is hidden behind the overlap, for thick sides and three doors too
  for (const doors of [2, 3]) for (const c of [16, 18, 25, 38]) {
    const w = { ...cab, doors, width: 2700 };
    const f = Cutlist.doorFronts(w, S, Cutlist.roleThickness(w, S, boards(c)));
    Cutlist.compartments(w, c, c, c).dividers.forEach((x, k) => assert.ok(Math.abs(x + c / 2 - (f[k + 1].x + 12)) < 0.01, `${doors} ${c}`));
    assert.ok(f[0].x >= 0 && c - f[0].x <= 25 && Math.abs(f[0].x + f[doors - 1].x + f[doors - 1].w - 2700) < 0.01);
  }
});

test("sliding and lift doors report what does not fit", () => {
  const codes = (cab, m = boards()) => Cutlist.doorChecks(cab, S, m).map((c) => c.code);
  const slide = unit("wardrobe", { width: 2000, height: 2200, doors: 2, doorType: "sliding", footType: "adjustable", legHeight: 100 });
  assert.deepEqual(codes(slide), []);
  assert.deepEqual(codes({ ...slide, legHeight: 50 }), ["slideLegs"]);
  assert.equal(Cutlist.doorFronts({ ...slide, legHeight: 50 }, S, Cutlist.roleThickness(slide, S, []))[0].h, 2200);
  assert.deepEqual(codes({ ...slide, width: 900 }), ["slideWidth"]);
  assert.deepEqual(codes({ ...slide, height: 2590 }), ["slideHeight"]);
  assert.deepEqual(codes({ ...slide, width: 2900, height: 2500 }, boards(18, 25)), ["slideWeight"]);
  const lift = unit("wall", { width: 800, height: 400, depth: 320, doors: 1, doorType: "lift" });
  assert.deepEqual(codes(lift), []);
  assert.deepEqual(codes({ ...lift, height: 720 }), ["liftHeight"]);
  assert.deepEqual(codes({ ...lift, depth: 250 }), ["liftDepth"]);
  assert.deepEqual(codes({ ...lift, width: 300, height: 250 }), ["liftFactor"]);
  assert.deepEqual(codes({ ...lift, width: 1900 }), ["liftWidth"]);
  // drawer fronts or a kitchen floor unit: overlay doors, and it says so
  assert.deepEqual(codes({ ...lift, drawers: 1 }), ["fallback"]);
  assert.deepEqual(codes(unit("base", { doors: 2, doorType: "sliding" })), ["fallback"]);
});

test("lift door: one flap, drilled as in the AVENTOS HK top planning drawing", () => {
  const cab = unit("wall", { width: 800, height: 400, depth: 320, doors: 2, shelves: 1, doorType: "lift", handleType: "bar", handleSpacing: 128, handleTop: 60 });
  assert.deepEqual(of(Cutlist.cabinetParts(cab, S, boards()), "door"), [[397, 797, 1]]);
  const plan = Cutlist.drillPlan(cab, S, boards());
  for (const key of ["sideL", "sideR"]) assert.deepEqual(holes(get(plan, key), "lift").map((h) => [h.x, h.y, h.d, h.depth]), [37, 69, 133, 165].map((x) => [x, 54, 5, 11.5]));
  const flap = get(plan, "door");
  // SFA + 12.5 = 16.5 + 12.5 from both edges; 62 + FAo = 62 + 16.5 from the top
  assert.deepEqual([...new Set(holes(flap, "lift").map((h) => h.x))].sort((a, b) => a - b), [29, 768]);
  assert.deepEqual([...new Set(holes(flap, "lift").map((h) => h.y))], [78.5, 110.5, 142.5, 174.5]);
  assert.deepEqual(holes(flap, "handle").map((h) => [h.x, h.y]).sort((a, b) => a[0] - b[0]), [[334.5, 337], [462.5, 337]]);
  assert.equal(holes(flap, "cup").length, 0);
  // no shelf in the space of the mechanism
  assert.ok(holes(get(plan, "sideL"), "pin").every((h) => h.y >= 18 + 173));
  const hw = Cutlist.cabinetHardware(cab, S, boards());
  // 0.797 x 0.397 x 0.018 m x 700 kg/m3 = 3.99 kg; x 400 = 1595: both small sets fit, the stronger one is taken
  assert.deepEqual([hw.lifts, hw.liftKg, hw.liftFactor, hw.liftSet, hw.hinges, hw.handles], [1, 4, 1595, "22K2500", 0, 1]);
});

test("push to open: TIP-ON in the front edge, clear of all face holes, no handles", () => {
  for (const type of ["base", "wall", "tall", "wardrobe", "box"]) for (const doors of [1, 2, 3, 4]) for (const drawers of [0, 2]) for (const height of [500, 720, 1450, 2100]) for (const joint of ["", "minifix", "dowel"]) for (const hingeGrid of [true, false]) {
    const what = JSON.stringify({ type, doors, drawers, height, joint, hingeGrid });
    const cab = unit(type, { width: doors * 400, height, depth: 560, doors, drawers, shelves: 2, hingeGrid, opening: "push", handleType: "bar" });
    const plan = Cutlist.drillPlan(cab, { ...S, joint }, boards());
    const tips = plan.parts.flatMap((p) => holes(p, "tip").map((h) => ({ p, h })));
    const doorH = get(plan, "door", 1).h;
    assert.equal(tips.length, doors, what);
    for (const { p, h } of tips) {
      assert.deepEqual([h.x, h.d, h.depth, h.z], [0, 10, doorH > 1300 ? 76 : 50, 9], what);
      assert.ok(h.y > 20 && h.y < p.h - 20, what);
      for (const q of p.holes) if (q !== h && q.kind !== "edge" && q.x - q.d / 2 < h.depth + 2) assert.ok(Math.abs(q.y - h.y) >= q.d / 2 + 5 + 2, `${JSON.stringify([q, h])} ${what}`);
    }
    assert.equal(plan.parts.some((p) => holes(p, "handle").length), false, what);
    const hw = Cutlist.cabinetHardware(cab, S, boards());
    assert.equal(hw.tipOnShort + hw.tipOnLong, doors);
    assert.deepEqual([hw.handles, hw.hingesUnsprung, hw.tipOnDrawers], [0, hw.hinges, drawers]);
  }
  // single left door: in the right side; a pair: both in the bottom, beside the middle
  const one = Cutlist.drillPlan(unit("wall", { width: 400, doors: 1, opening: "push" }), S, []);
  assert.equal(holes(get(one, "sideR"), "tip").length, 1);
  const two = Cutlist.drillPlan(unit("wall", { width: 800, doors: 2, opening: "push" }), S, []);
  assert.deepEqual(holes(get(two, "bottom"), "tip").map((h) => r1(h.y + 18)), [358.5, 441.5]);
  // inset doors have no board edge behind them: adapter plates instead
  const inset = unit("wall", { doors: 2, doorType: "inset", opening: "push" });
  assert.equal(Cutlist.drillPlan(inset, S, []).parts.some((p) => holes(p, "tip").length), false);
  assert.deepEqual([Cutlist.cabinetHardware(inset, S).tipOnLong, Cutlist.cabinetHardware(inset, S).tipOnPlates], [2, 2]);
});

test("back panel in a groove: panel, shelves, drawers and grooves fit together", () => {
  const cab = unit("wall", { width: 800, height: 720, depth: 320, doors: 2, shelves: 2, backMount: "groove" });
  const parts = Cutlist.cabinetParts(cab, S, boards());
  // inside 764 x 684, 8 mm into each groove, 1 mm play per side
  assert.deepEqual(of(parts, "back"), [[778, 698, 1]]);
  // 320 - 18 - 3.5 usable, - 20 at the front
  assert.deepEqual(of(parts, "shelf"), [[762, 278.5, 2]]);
  const plan = Cutlist.drillPlan(cab, S, boards());
  for (const key of ["sideL", "sideR", "bottom", "top"]) {
    const p = get(plan, key);
    assert.deepEqual(p.grooves, [{ x: 298.5, y: 0, w: 3.5, h: p.h, depth: 8 }], key);
  }
  assert.ok(holes(get(plan, "sideL"), "pin").every((h) => h.x === 37 || h.x === 261.5));
  // a 16 mm board is not cut deeper than half
  assert.equal(Cutlist.backPanel(cab, { ...S, grooveDepth: 12 }, { back: 3, sideL: 16, sideR: 18, top: 18, bottom: 18 }).depth, 8);
  // the runner length follows the depth in front of the panel: 510 - 21.5 - 10 < 500
  const dresser = unit("dresser", { depth: 510, backMount: "groove" });
  assert.equal(Cutlist.drawerBoxParts(dresser, 764, S, 3).nl, 450);
  assert.equal(Cutlist.drawerBoxParts({ ...dresser, backMount: "applied" }, 764, S, 3).nl, 500);
  // kitchen floor unit: only the rear rail is grooved
  const base = Cutlist.drillPlan(unit("base", { backMount: "groove" }), S, boards());
  assert.deepEqual(base.parts.filter((p) => p.grooves).map((p) => `${p.key}${p.copy || ""}`), ["sideL", "sideR", "bottom", "topRail2"]);
  assert.equal(get(base, "topRail", 2).grooves[0].x, 78.5);
});

test("minifix: housing, bolt axis and grooves", () => {
  const J = { ...S, joint: "minifix" };
  const cab = unit("wall", { width: 800, height: 720, depth: 320, doors: 2, backMount: "groove" });
  const plan = Cutlist.drillPlan(cab, J, boards(22));
  const bottom = get(plan, "bottom");
  // 22 mm board: housing for 19 mm, bolt 9.5 mm from the inside face
  assert.deepEqual([...new Set(holes(bottom, "cam").map((h) => `${h.d}x${h.depth}`))], ["15x14"]);
  assert.deepEqual([...new Set(holes(bottom, "edge").map((h) => `${h.d}x${h.depth} z${h.z}`))], ["8x24 z9.5"]);
  assert.deepEqual([...new Set(holes(bottom, "cam").map((h) => h.y))], [24, bottom.h - 24]);
  assert.deepEqual([...new Set(holes(get(plan, "sideL"), "joint").map((h) => `${h.d}x${h.depth} y${h.y}`))], ["5x12 y707.5", "5x12 y12.5"]);
  assert.equal(Cutlist.cabinetHardware(cab, J, boards(22)).connectors, holes(bottom, "cam").length + holes(get(plan, "top"), "cam").length);
  assert.deepEqual([12, 15, 16, 18, 21, 25, 38].map((t) => Cutlist.minifixHousing(t).depth), [9.5, 12, 12.5, 13.5, 14, 16.5, 19.5]);
});

test("no hole runs into another hole, a groove or the edge of its board", () => {
  for (const joint of ["", "confirmat", "dowel", "minifix"]) for (const type of ["base", "wall", "tall", "wardrobe", "box"]) for (const doorType of Cutlist.DOOR_TYPES) for (const doors of [1, 2, 3, 4]) for (const drawers of [0, 2]) for (const height of [400, 720, 2100]) for (const depth of [320, 560]) for (const backMount of Cutlist.BACK_MOUNTS) {
    const cab = unit(type, { width: doors * 400, height, depth, doors, drawers, shelves: 2, doorType, backMount, handleType: "knob" });
    for (const p of Cutlist.drillPlan(cab, { ...S, joint }, boards()).parts) {
      const w = JSON.stringify({ part: p.key, copy: p.copy, joint, type, doorType, doors, drawers, height, depth, backMount });
      const face = p.holes.filter((h) => h.kind !== "edge" && h.kind !== "tip").sort((a, b) => a.y - b.y);
      for (const h of face) {
        assert.ok(h.x - h.d / 2 > 0 && h.x + h.d / 2 < p.w && h.y - h.d / 2 > 0 && h.y + h.d / 2 < p.h, `outside ${JSON.stringify(h)} ${w}`);
        for (const g of p.grooves || []) assert.ok(h.x + h.d / 2 < g.x - 1 || h.x - h.d / 2 > g.x + g.w + 1, `groove ${JSON.stringify([h, g])} ${w}`);
      }
      for (let i = 0; i < face.length; i++) for (let j = i + 1; j < face.length && face[j].y - face[i].y < 60; j++) {
        const [a, b] = [face[i], face[j]];
        if (Math.hypot(a.x - b.x, a.y - b.y) < (a.d + b.d) / 2 + 2) assert.fail(`touch ${JSON.stringify([a, b])} ${w}`);
      }
    }
  }
});

test("DXF: grooves and edge drilling have their own layers, layer names are valid", () => {
  const cab = unit("wall", { width: 800, doors: 2, doorType: "overlay", opening: "push", backMount: "groove" });
  const dxf = Cutlist.drillDxf([{ name: "A", plan: Cutlist.drillPlan(cab, { ...S, joint: "minifix" }, boards()) }]);
  const L = dxf.split("\r\n");
  const layers = new Set();
  for (let i = 0; i + 1 < L.length; i += 2) if (L[i] === "8") layers.add(L[i + 1]);
  for (const l of layers) assert.match(l, /^[A-Z0-9_]{1,31}$/);
  for (const l of ["GROOVE_W3P5_8", "EDGE_TIP_D10_50", "CAM_D15_13P5", "EDGE_D8_24"]) assert.ok(layers.has(l), l);
});

test("links keep the new fields and drop unknown values", () => {
  const read = (c) => Share.readProject({ v: 1, cabinets: [{ type: "wall", ...c }] }).cabinets[0];
  const c = read({ doorType: "lift", opening: "push", backMount: "groove" });
  assert.deepEqual([c.doorType, c.opening, c.backMount], ["lift", "push", "groove"]);
  assert.equal(read({ doorType: "<b>" }).doorType, undefined);
});
