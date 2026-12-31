"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Cutlist = require("../src/lib.js");

const S = { kerf: 4, trim: 10, drawerClearance: 10, carcassThickness: 18, frontGap: 3, edgeWaste: 10, hingeBoring: 5 };
const T21 = [{ id: "carcass", thickness: 21 }, { id: "front", thickness: 21 }, { id: "back", thickness: 3 }];
const unit = (type, o) => ({ ...Cutlist.CABINET_DEFAULTS[type], hingeGrid: true, ...o, type, id: "x", name: "T" });
const of = (parts, key) => parts.filter((p) => p.partKey === key);
const CARCASS = ["base", "wall", "tall", "wardrobe", "bookcase", "tvUnit", "box"];
const each = (fn) => {
  for (const type of CARCASS) for (const doors of [3, 4, 5, 6]) for (const drawers of [0, 2]) for (const drawerPos of ["top", "bottom"]) for (const height of [720, 1450, 2100]) for (const hingeGrid of [true, false]) {
    const cab = unit(type, { width: doors * 300, height, depth: 560, doors, drawers, drawerPos, shelves: 2, hingeGrid });
    fn(cab, JSON.stringify({ type, doors, drawers, drawerPos, height, hingeGrid }));
  }
};

test("the 800 mm cabinet from the chat gets one divider and shelves per compartment", () => {
  const parts = Cutlist.cabinetParts(unit("tall", { width: 800, height: 2000, depth: 550, doors: 3, drawers: 2, shelves: 4 }), S, T21);
  // 2000 - 21 top - 400 drawer part - half of the 21 mm shelf
  assert.deepEqual(of(parts, "divider").map((p) => [p.length, p.width, p.qty]), [[1568.5, 550, 1]]);
  assert.deepEqual(of(parts, "shelf").map((p) => [p.length, p.qty]), [[499.8, 4], [233.2, 4]]);
  assert.deepEqual(of(parts, "fixedShelf").map((p) => [p.length, p.qty]), [[758, 1]]);
});

test("one or two doors: no divider, corner units neither", () => {
  for (const type of CARCASS) for (const doors of [0, 1, 2]) assert.equal(of(Cutlist.cabinetParts(unit(type, { doors }), S, []), "divider").length, 0);
  for (const type of ["cornerL", "cornerBlind"]) assert.equal(of(Cutlist.cabinetParts(unit(type, { doors: 4 }), S, []), "divider").length, 0);
});

test("sides, dividers and compartments fill the width; every hinge edge has a board behind it", () => {
  each((cab, what) => {
    const { dividers, bays } = Cutlist.compartments(cab, 18, 18, 18);
    assert.ok(Math.abs(bays.reduce((s, b) => s + b.w, 0) + 18 * (dividers.length + 2) - cab.width) < 1e-6, what);
    const boards = [0, ...dividers, cab.width - 18];
    const dw = cab.width / cab.doors;
    for (let i = 0; i < cab.doors; i++) {
      const edge = Cutlist.hingeLeft(i, cab.doors) ? i * dw : (i + 1) * dw;
      assert.ok(boards.some((x) => edge >= x - 0.01 && edge <= x + 18.01), `door ${i + 1} ${what}`);
    }
  });
});

test("every door has its mounting plates, on the right face, once", () => {
  each((cab, what) => {
    const plan = Cutlist.drillPlan(cab, S, []);
    const door = plan.parts.find((p) => p.key === "door");
    const cups = door.holes.filter((h) => h.kind === "cup").length;
    const sides = plan.parts.filter((p) => /^(side|divider)/.test(p.key));
    // a through hole in a divider serves the doors on both faces
    const plates = sides.reduce((s, p) => s + p.holes.filter((h) => h.kind === "plate").length, 0);
    const shared = Cutlist.compartments(cab, 0, 0, 0).dividers.filter((_, k) => 2 * k + 2 < cab.doors && Cutlist.hingeLeft(2 * k + 2, cab.doors)).length;
    assert.equal(plates, 2 * cups * (cab.doors - shared), what);
    assert.equal(Cutlist.cabinetHardware(cab, S).hinges, cups * cab.doors, what);
  });
});

test("holes stay on their board and never touch each other, with every carcass joint", () => {
  for (const joint of ["", "confirmat", "dowel"]) each((cab, what) => {
    for (const drawerSystem of ["none", "tandembox"]) for (const p of Cutlist.drillPlan({ ...cab, drawerSystem }, { ...S, joint }, []).parts) {
      const w = `${joint} ${p.key} ${what}`;
      const face = p.holes.filter((h) => h.kind !== "edge").sort((a, b) => a.y - b.y);
      for (const h of face) assert.ok(h.x - h.d / 2 > 0 && h.x + h.d / 2 < p.w && h.y - h.d / 2 > 0 && h.y + h.d / 2 < p.h, `outside ${JSON.stringify(h)} ${w}`);
      for (let i = 0; i < face.length; i++) for (let j = i + 1; j < face.length && face[j].y - face[i].y < 60; j++) {
        const a = face[i], b = face[j];
        if (Math.hypot(a.x - b.x, a.y - b.y) < (a.d + b.d) / 2 + 2) assert.fail(`touch ${JSON.stringify([a, b])} ${w}`);
      }
    }
  });
});

test("blind holes from both faces of a divider never meet inside the board", () => {
  each((cab, what) => {
    const plan = Cutlist.drillPlan(cab, S, []);
    for (const l of plan.parts.filter((p) => p.key === "dividerL")) {
      const r = plan.parts.find((p) => p.key === "dividerR" && p.copy === l.copy);
      if (!r) continue;
      for (const a of l.holes) for (const b of r.holes) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 7, `${JSON.stringify([a, b])} ${what}`);
    }
  });
});

test("carcass joints: every edge hole meets a face hole at the same place", () => {
  const cab = unit("tall", { width: 800, height: 2000, depth: 550, doors: 3, drawers: 2, shelves: 4 });
  const plan = Cutlist.drillPlan(cab, { ...S, joint: "confirmat" }, T21);
  const get = (k) => plan.parts.find((p) => p.key === k);
  const count = (k, kind) => get(k).holes.filter((h) => h.kind === kind).length;
  const ys = (k) => [...new Set(get(k).holes.filter((h) => h.kind === "joint").map((h) => h.y))].sort((a, b) => a - b);
  assert.deepEqual(ys("sideL"), [10.5, 1600, 1989.5]);
  assert.deepEqual(ys("sideR"), ys("sideL"));
  // the divider stands on the shelf over the drawers, under the top
  assert.deepEqual([ys("top"), ys("fixedShelf")], [[512.3], [512.3]]);
  assert.equal(count("dividerL", "edge"), count("top", "joint") + count("fixedShelf", "joint"));
  const edges = plan.parts.reduce((s, p) => s + p.holes.filter((h) => h.kind === "edge").length, 0);
  const faces = plan.parts.reduce((s, p) => s + p.holes.filter((h) => h.kind === "joint").length, 0);
  assert.equal(edges, faces);
  assert.equal(Cutlist.cabinetHardware(cab, { ...S, joint: "confirmat" }).connectors, faces);
  // 50 mm screw through 21 mm: 29 mm left + 2 mm
  assert.deepEqual([...new Set(get("bottom").holes.filter((h) => h.kind === "edge").map((h) => `${h.d}x${h.depth}`))], ["5x31"]);
  assert.equal(Cutlist.drillPlan(cab, S, T21).parts.some((p) => p.holes.some((h) => h.kind === "joint")), false);
});

test("edge band is taken off the cut size only where it is glued", () => {
  const door = { length: 1597, width: 263.7, edges: { L1: true, L2: true, W1: true, W2: true } };
  assert.deepEqual(Cutlist.cutSize(door, 2), { length: 1593, width: 259.7 });
  assert.deepEqual(Cutlist.cutSize({ length: 2000, width: 550, edges: { L1: true } }, 0.8), { length: 2000, width: 549.2 });
  assert.deepEqual(Cutlist.cutSize({ length: 796, width: 1996, edges: {} }, 2), { length: 796, width: 1996 });
});

test("DXF: rows never overlap, outlines are closed, text is ASCII, layers are listed", () => {
  const cabs = [["Szekrény őű", "tall", 2400], ["Dulap ț", "base", 720], ["Schränk ß", "tall", 2000]].map(([name, type, height]) => ({
    name, plan: Cutlist.drillPlan(unit(type, { width: 900, height, doors: 3, drawers: 2 }), { ...S, joint: "dowel" }, []),
  }));
  const dxf = Cutlist.drillDxf(cabs);
  assert.match(dxf, /^[\x20-\x7e\r\n]*$/);
  const L = dxf.split("\r\n");
  const boxes = [], used = new Set(), table = new Set();
  let cur = null;
  for (let i = 0; i + 1 < L.length; i += 2) {
    const [c, v] = [L[i], L[i + 1]];
    if (c === "0") {
      if (v === "POLYLINE") boxes.push((cur = { xs: [], ys: [], closed: false }));
      else if (v !== "VERTEX") cur = null;
      cur && (cur.vertex = v === "VERTEX");
      if (v === "LAYER") table.add(L[i + 3]);
    }
    if (c === "8") used.add(v);
    if (!cur) continue;
    if (!cur.vertex && c === "70") cur.closed = v === "1";
    if (cur.vertex && c === "10") cur.xs.push(Number(v));
    if (cur.vertex && c === "20") cur.ys.push(Number(v));
  }
  assert.equal(boxes.length, cabs.reduce((s, c) => s + c.plan.parts.length, 0));
  assert.deepEqual([...used].filter((l) => !table.has(l)), []);
  for (const b of boxes) assert.ok(b.closed && b.xs.length === 4);
  const r = boxes.map((b) => [Math.min(...b.xs), Math.max(...b.xs), Math.min(...b.ys), Math.max(...b.ys)]);
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
    const [a, b] = [r[i], r[j]];
    assert.ok(a[1] < b[0] || b[1] < a[0] || a[3] < b[2] || b[3] < a[2], `parts ${i} and ${j} overlap`);
  }
});

test("hinge sides: pairs share a divider, a last single door hangs on the right side", () => {
  const sides = (n) => Array.from({ length: n }, (_, i) => (Cutlist.hingeLeft(i, n) ? "L" : "R")).join("");
  assert.deepEqual([1, 2, 3, 4, 5].map(sides), ["L", "LR", "LRR", "LRLR", "LRLRR"]);
  const half = (doors) => Cutlist.halfOverlayDoors(unit("tall", { doors }));
  assert.deepEqual([half(1), half(2), half(3), half(4)], [[], [], [1], [1, 2]]);
});
