const test = require("node:test");
const assert = require("node:assert");
const C = require("../src/lib.js");
const L = require("../src/layout.js");
const S = require("../src/share.js");
const I = require("../src/import.js");
const sheet = { length: 1000, width: 2070, grain: true };

test("huge trim does not hang", () => {
  const r = C.optimize([{ id: 1, name: "a", length: 500, width: 500, qty: 1 }], sheet, { kerf: 4, trim: 500 });
  assert.strictEqual(r.unplaced.length, 1);
});
test("invalid sizes are reported", () => {
  const r = C.optimize([{ id: 1, name: "z", length: 0, width: 400, qty: 2 }], sheet, { kerf: 4, trim: 10 });
  assert.strictEqual(r.unplaced.length, 2);
});
test("drawer box never has negative pieces", () => {
  const r = C.drawerBoxParts({ type: "drawer", width: 100, depth: 560, drawers: 1, drawerSystem: "tandembox", drawerHeight: "M" }, 64, { frontGap: 3 });
  assert.ok(r.warnings.includes("boxTooSmall"));
  assert.ok(r.parts.every((p) => p.length > 0 && p.width > 0));
});
test("tall unit splits the worktop", () => {
  const u = (id, type) => ({ id, type, width: 600, depth: 560, height: 720, legs: 120, wall: "A" });
  const r = L.computeLayout([u("a", "base"), u("t", "tall"), u("b", "base")], { shape: "straight", walls: { A: 3600 } });
  assert.deepStrictEqual(r.runs.map((x) => [x.from, x.length]), [[0, 620], [1180, 640]]);
});
test("link: whole counts, no zero size", () => {
  const c = S.readProject({ v: 1, cabinets: [{ type: "base", width: 0, doors: 2.4 }] }).cabinets[0];
  assert.strictEqual(c.doors, 2);
  assert.ok(c.width > 0);
});
test("import honours the unit in the cell", () => {
  const columns = { name: 0, length: 1, width: 2, qty: -1, material: -1, grain: -1, L1: -1, L2: -1, W1: -1, W2: -1, band: -1 };
  const p = I.toParts([["A", "60cm", "0.4m"]], { header: -1, columns, unit: "mm", materials: [{ id: "m", names: ["m"] }] }).parts[0];
  assert.deepStrictEqual([p.length, p.width], [600, 400]);
});
