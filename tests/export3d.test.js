"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

/** Box of w x h x d mm (x, y up, z) with its lowest corner at `at`, as view3d.js describes it. */
function box(name, w, h, d, at, o = {}) {
  const [x, y, z] = [w / 2000, h / 2000, d / 2000];
  return {
    group: "g", groupName: "Cabinet", name, flat: true, color: "#c49a6c", material: "Oak",
    matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, at[0] / 1000 + x, at[1] / 1000 + y, at[2] / 1000 + z, 1],
    faces: [
      [[x, -y, -z], [x, y, -z], [x, y, z], [x, -y, z]], [[-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z]],
      [[-x, y, -z], [-x, y, z], [x, y, z], [x, y, -z]], [[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]],
      [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]], [[-x, -y, -z], [-x, y, -z], [x, y, -z], [x, -y, -z]],
    ],
    ...o,
  };
}

function readStl(bytes) {
  const v = new DataView(bytes.buffer);
  const n = v.getUint32(80, true);
  assert.equal(bytes.length, 84 + 50 * n);
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  let volume = 0;
  for (let i = 0; i < n; i++) {
    const p = [0, 1, 2].map((k) => [0, 1, 2].map((j) => v.getFloat32(84 + 50 * i + 12 + 12 * k + 4 * j, true)));
    for (const q of p) q.forEach((c, j) => { lo[j] = Math.min(lo[j], c); hi[j] = Math.max(hi[j], c); });
    const [a, b, c] = p;
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return { n, lo, hi, volume };
}

test("STL: millimetres, z up, on the floor at 0,0,0, faces outwards", async () => {
  const { toStl } = await import("../src/export3d.js");
  const r = readStl(toStl([box("side", 21, 2000, 550, [100, 80, -700]), box("side", 21, 2000, 550, [879, 80, -700])]));
  assert.equal(r.n, 24);
  r.lo.forEach((c) => assert.ok(Math.abs(c) < 0.01));
  assert.deepEqual(r.hi.map(Math.round), [800, 550, 2000]);
  assert.ok(Math.abs(r.volume - 2 * 21 * 2000 * 550) < 50, String(r.volume)); // negative if the faces looked inwards
});

test("SketchUp: 2017 file, equal parts share one component", async () => {
  const { toSkp } = await import("../src/export3d.js");
  const calls = { defs: [], placed: 0, options: null };
  const real = await import("../src/vendor/openskp-bundle.js");
  const openskp = {
    create() {
      const b = real.create();
      const add = b.addComponentDefinition.bind(b);
      b.addComponentDefinition = (name, build, o) => { calls.defs.push(name); return add(name, build, o); };
      const opt = b.setDocumentOptions.bind(b);
      b.setDocumentOptions = (o) => { calls.options = o; opt(o); };
      return b;
    },
  };
  const bytes = toSkp([box("Door", 264, 1597, 21, [0, 0, 0]), box("Door", 264, 1597, 21, [267, 0, 0]), box("Shelf", 758, 21, 530, [0, 0, 0])], openskp);
  assert.deepEqual(calls.defs, ["Door 1597×264×21", "Shelf 758×530×21", "Cabinet"]);
  assert.equal(calls.options.lengthUnit, 2); // millimetres
  assert.ok(Buffer.from(bytes).toString("latin1").includes("{\0" + "1\0" + "7\0") || Buffer.from(bytes).toString("utf16le").includes("{17.") || Buffer.from(bytes).toString("latin1").includes("{17."), "version 17");
  assert.ok(bytes.length > 5000);
});

test("nothing to export is an error, not an empty file", async () => {
  const { toStl } = await import("../src/export3d.js");
  assert.throws(() => toStl([]), /nothing/);
});
