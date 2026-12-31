/*
 * 3D export: SketchUp (.skp, 2017 format, opens in 2017 and newer) and STL.
 * Input is viewer.solids() of view3d.js: every part with its flat faces.
 * The scene is in metres with y up; both files use millimetre sizes with z up.
 * The .skp is written by OpenSKP (MIT, src/vendor/openskp-bundle.js), loaded only for this.
 */
const IN = 25.4; // SketchUp keeps lengths in inches

// 1e-6 mm: equal parts compare equal, and slanted faces stay flat enough for the writer; + 0 turns -0 into 0
const r6 = (n) => Math.round(n * 1e6) / 1e6 + 0;

/** Column-major 4x4 in metres, y up -> { r: 3x3 rows, t: [x, y, z] in mm }, z up. */
function placement(m) {
  const e = (row, col) => m[col * 4 + row];
  // new axes: X = x, Y = -z, Z = y
  const src = [0, 2, 1];
  const sign = [1, -1, 1];
  const r = [0, 1, 2].map((i) => [0, 1, 2].map((j) => sign[i] * sign[j] * e(src[i], src[j])));
  return { r, t: [0, 1, 2].map((i) => sign[i] * e(src[i], 3) * 1000) };
}

const toMm = ([x, y, z]) => [x * 1000, -z * 1000, y * 1000];
const apply = ({ r, t }, p) => [0, 1, 2].map((i) => r[i][0] * p[0] + r[i][1] * p[1] + r[i][2] * p[2] + t[i]);

function bounds(points) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const p of points) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  return { lo, hi };
}

/** All parts in mm; the lowest corner of everything together is at 0, 0, 0. */
function model(solids) {
  const list = solids.map((s) => ({ ...s, place: placement(s.matrix), faces: s.faces.map((f) => f.map(toMm)) }));
  if (!list.length) throw new Error("nothing to export");
  const { lo } = bounds(list.flatMap((s) => s.faces.flat().map((p) => apply(s.place, p))));
  for (const s of list) s.place.t = s.place.t.map((v, i) => v - lo[i]);
  return list;
}

/** Binary STL in mm. Every part is a closed body of its own. */
export function toStl(solids) {
  const tris = [];
  for (const s of model(solids)) {
    for (const face of s.faces) {
      const p = face.map((q) => apply(s.place, q));
      for (let i = 1; i < p.length - 1; i++) tris.push([p[0], p[i], p[i + 1]]);
    }
  }
  const out = new DataView(new ArrayBuffer(84 + 50 * tris.length));
  out.setUint32(80, tris.length, true);
  let at = 84;
  for (const [a, b, c] of tris) {
    const u = b.map((v, i) => v - a[i]);
    const w = c.map((v, i) => v - a[i]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const len = Math.hypot(...n) || 1;
    for (const v of [...n.map((x) => x / len), ...a, ...b, ...c]) { out.setFloat32(at, v, true); at += 4; }
    at += 2;
  }
  return new Uint8Array(out.buffer);
}

/** Sizes shown in SketchUp's Entity Info / Component Attributes, in mm. */
function sizeAttributes(name, size) {
  const sorted = [...size].sort((a, b) => b - a);
  const mm = (v) => String(Math.round(v * 10) / 10);
  return [["Cutlist", { name, length_mm: mm(sorted[0]), width_mm: mm(sorted[1]), thickness_mm: mm(sorted[2]) }]];
}

/**
 * SketchUp model: one component per furniture piece, inside it one component per part.
 * Equal parts share one definition, so editing one door in SketchUp edits all of them.
 */
export function toSkp(solids, openskp) {
  const skp = openskp.create();
  skp.setDocumentOptions({ lengthUnit: 2, lengthPrecision: 1 });

  const parts = model(solids);
  const materials = new Map();
  const names = new Set();
  const unique = (name, seen) => { let n = name; for (let i = 2; seen.has(n); i++) n = `${name} #${i}`; seen.add(n); return n; };
  for (const s of parts) {
    const key = s.material + "|" + s.color;
    if (!materials.has(key)) {
      const rgb = [1, 3, 5].map((i) => parseInt(s.color.slice(i, i + 2), 16));
      materials.set(key, skp.addMaterial(unique(s.material || s.color, names), rgb));
    }
    s.paint = materials.get(key);
  }

  // part definitions: origin at the lowest corner of the part
  const defs = new Map();
  const defNames = new Set();
  for (const s of parts) {
    const { lo, hi } = bounds(s.faces.flat());
    const size = hi.map((v, i) => v - lo[i]);
    const faces = s.faces.map((f) => f.map((p) => p.map((v, i) => r6(v - lo[i]))));
    s.t = apply(s.place, lo);
    const key = JSON.stringify([s.name, faces]);
    if (!defs.has(key)) {
      const [a, b, c] = [...size].sort((x, y) => y - x).map((v) => Math.round(v * 10) / 10);
      const name = unique(`${s.name} ${a}×${b}×${c}`, defNames);
      const round = !s.flat; // legs, handles: no lines between the narrow faces
      defs.set(key, skp.addComponentDefinition(name, (def) => {
        for (const f of faces) def.addFace(f.map((p) => p.map((v) => v / IN)), round && f.length === 4 ? { softEdges: true, smoothEdges: true } : {});
      }, { attributeDicts: sizeAttributes(name, size) }));
    }
    s.def = defs.get(key);
  }

  // one component per furniture piece, origin at its lowest corner
  const groups = new Map();
  for (const s of parts) {
    if (!groups.has(s.group)) groups.set(s.group, []);
    groups.get(s.group).push(s);
  }
  const placed = [];
  for (const list of groups.values()) {
    const { lo } = bounds(list.flatMap((s) => s.faces.flat().map((p) => apply(s.place, p))));
    const name = unique(list[0].groupName || "Cutlist", defNames);
    const def = skp.addComponentDefinition(name, (d) => {
      for (const s of list) {
        d.addInstance(s.def, {
          name: s.name,
          translation: s.t.map((v, i) => r6(v - lo[i]) / IN),
          matrix3x3: s.place.r.flat().map((v) => Math.round(v * 1e9) / 1e9 + 0),
          material: s.paint,
        });
      }
    });
    placed.push({ def, name, t: lo });
  }
  // the 2017 format takes every definition before the first placement
  for (const p of placed) skp.addInstance(p.def, { name: p.name, translation: p.t.map((v) => r6(v) / IN) });
  return skp.toBytes();
}
