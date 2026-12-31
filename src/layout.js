/*
 * cutlist kitchen layout: places kitchen cabinets along the walls of a
 * straight, L, U, galley or island kitchen. Plan coordinates in mm: origin at
 * the inner corner of wall A (top-left), x to the right, y into the room.
 * Returns placements (plan rectangle + 3D origin/rotation), walls, openings,
 * warnings, the work triangle and one-piece worktop runs. Pure functions.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Layout = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SHAPES = ["straight", "L", "U", "galley", "island"];
  const WALLS_OF = { straight: ["A"], L: ["A", "B"], U: ["C", "A", "B"], galley: ["A", "B"], island: ["A", "I"] };
  const DEFAULT_LAYOUT = {
    shape: "straight",
    walls: { A: 3600, B: 2800, C: 2800 },
    aisle: 1200,
    islandOffset: 600,
    wallHeight: 2600,
    wallUnitBottom: 1450, // assumption: wall units hang 1450 mm above the floor
    openings: [],
    worktopRun: false,
  };
  // work triangle (Wikipedia "Kitchen work triangle"): sum 4–8 m, each leg 1.2–2.7 m
  const TRIANGLE = { minTotal: 4000, maxTotal: 8000, minLeg: 1200, maxLeg: 2700 };
  const MIN_AISLE = 1200;
  const OVERHANG = 20;
  const TALL = ["tall"];

  const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

  function normalize(layout) {
    const l = { ...DEFAULT_LAYOUT, ...(layout || {}) };
    l.walls = { ...DEFAULT_LAYOUT.walls, ...((layout && layout.walls) || {}) };
    l.openings = Array.isArray(l.openings) ? l.openings : [];
    if (!SHAPES.includes(l.shape)) l.shape = "straight";
    return l;
  }

  /**
   * cabinets: [{ id, name, type, width, depth, height, legs, wall, appliance }]
   * (kitchen cabinets only, in list order). Wall units (type "wall") form the
   * upper layer; everything else is the floor layer.
   */
  function computeLayout(cabinets, layoutIn) {
    const L = normalize(layoutIn);
    const walls = WALLS_OF[L.shape];
    const warnings = [];
    const placements = {};
    const wallOf = (c) => (walls.includes(c.wall) ? c.wall : "A");
    const layerOf = (c) => (c.type === "wall" ? "wall" : "floor");
    const groups = {};
    for (const c of cabinets) {
      const k = wallOf(c) + "|" + layerOf(c);
      (groups[k] = groups[k] || []).push(c);
    }
    const list = (wall, layer) => groups[wall + "|" + layer] || [];
    const depthOf = (wall, layer) => Math.max(0, ...list(wall, layer).map((c) => num(c.depth)));
    const A = num(L.walls.A, 3600);
    const B = num(L.walls.B, 2800);
    const C = num(L.walls.C, 2800);

    // galley / island geometry
    const dAf = depthOf("A", "floor") || 560;
    const galleyY = dAf + num(L.aisle, MIN_AISLE) + (depthOf("B", "floor") || 560);
    const islandFront = dAf + num(L.aisle, MIN_AISLE);

    const wallLen = { A, B: L.shape === "galley" ? A : B, C, I: A };
    const wallDefs = [];
    if (walls.includes("A")) wallDefs.push({ id: "A", x1: 0, y1: 0, x2: A, y2: 0 });
    if (L.shape === "L" || L.shape === "U") wallDefs.push({ id: "B", x1: A, y1: 0, x2: A, y2: B });
    if (L.shape === "U") wallDefs.push({ id: "C", x1: 0, y1: 0, x2: 0, y2: C });
    if (L.shape === "galley") wallDefs.push({ id: "B", x1: 0, y1: galleyY, x2: A, y2: galleyY });

    for (const layer of ["floor", "wall"]) {
      const a = list("A", layer);
      const lastA = a[a.length - 1];
      const cornerLeg = lastA && lastA.type === "cornerL" ? num(lastA.width) : 0;
      const firstC = list("C", layer)[0];
      const startA = L.shape === "U" ? Math.max(depthOf("C", layer), firstC && firstC.type === "cornerL" ? num(firstC.width) : 0) : 0;
      const startSide = cornerLeg || depthOf("A", layer); // B and C runs start below the A run
      const yBase = layer === "wall" ? num(L.wallUnitBottom, 1450) : 0;

      for (const wall of walls) {
        let s = wall === "A" ? startA : wall === "I" ? num(L.islandOffset) : L.shape === "galley" ? 0 : startSide;
        for (const c of list(wall, layer)) {
          const W = num(c.width);
          const D = num(c.depth);
          let p;
          if (wall === "A") p = { rect: [s, 0, W, D], origin: [s, D], rot: 0 };
          else if (wall === "B" && L.shape !== "galley") p = { rect: [A - D, s, D, W], origin: [A - D, s], rot: -90 };
          else if (wall === "C") p = { rect: [0, s, D, W], origin: [D, s + W], rot: 90 };
          else if (wall === "B") p = { rect: [s, galleyY - D, W, D], origin: [s + W, galleyY - D], rot: 180 };
          else p = { rect: [s, islandFront, W, D], origin: [s + W, islandFront], rot: 180 };
          placements[c.id] = { ...p, wall, layer, from: s, to: s + W, y: yBase, cabinet: c };
          s += W;
        }
        const end = s;
        if (wall !== "I" && end > wallLen[wall] + 0.5) warnings.push({ code: "overflow", wall, layer, over: Math.round(end - wallLen[wall]) });
      }
    }

    // dead corner: two floor runs meet without a corner unit
    if (L.shape === "L" || L.shape === "U") {
      const a = list("A", "floor");
      const pairs = L.shape === "U" ? [["B", a[a.length - 1]], ["C", a[0]]] : [["B", a[a.length - 1]]];
      for (const [side, end] of pairs) {
        if (a.length && list(side, "floor").length && !(end && /^corner/.test(end.type))) warnings.push({ code: "deadCorner", wall: side });
        // a corner unit must reach the corner, otherwise it leaves a gap
        if (side === "B" && end && /^corner/.test(end.type)) {
          const gap = A - placements[end.id].to;
          if (gap > 1) warnings.push({ code: "cornerGap", wall: side, name: end.name, gap: Math.round(gap) });
        }
      }
    }
    if ((L.shape === "galley" || L.shape === "island") && num(L.aisle) < MIN_AISLE) warnings.push({ code: "aisle", aisle: num(L.aisle), min: MIN_AISLE });

    // openings: window in front of wall units / tall units, door blocked by any unit
    const openings = L.openings.filter((o) => walls.includes(o.wall) && o.wall !== "I");
    for (const o of openings) {
      const from = num(o.from);
      const to = from + num(o.width);
      const over = Math.max(-from, to - wallLen[o.wall]);
      if (over > 0.5) warnings.push({ code: "openOut", wall: o.wall, type: o.type, over: Math.round(over) });
      const bottom = o.type === "door" ? 0 : num(o.sill);
      const top = bottom + num(o.height);
      for (const c of cabinets) {
        const p = placements[c.id];
        if (!p || p.wall !== o.wall) continue;
        const v0 = p.y;
        const v1 = p.y + num(c.legs) + num(c.height) + (p.layer === "floor" && !TALL.includes(c.type) ? 40 : 0);
        if (p.from < to && p.to > from && v0 < top && v1 > bottom) warnings.push({ code: o.type === "door" ? "door" : "window", wall: o.wall, name: c.name, id: c.id });
      }
    }

    // work triangle: front centre of the first sink, hob and fridge
    const front = (c) => {
      const p = placements[c.id];
      const [x, y, w, h] = p.rect;
      if (p.rot === 0) return [x + w / 2, y + h];
      if (p.rot === -90) return [x, y + h / 2];
      if (p.rot === 90) return [x + w, y + h / 2];
      return [x + w / 2, y];
    };
    const pick = (k) => cabinets.find((c) => c.appliance === k && placements[c.id]);
    const pts = ["sink", "hob", "fridge"].map((k) => { const c = pick(k); return c ? { key: k, id: c.id, at: front(c) } : null; });
    let triangle = null;
    if (pts.every(Boolean)) {
      const d = (p, q) => Math.round(Math.hypot(p.at[0] - q.at[0], p.at[1] - q.at[1]));
      const legs = [d(pts[0], pts[1]), d(pts[1], pts[2]), d(pts[2], pts[0])];
      const total = legs.reduce((s, v) => s + v, 0);
      const legsOk = legs.every((v) => v >= TRIANGLE.minLeg && v <= TRIANGLE.maxLeg);
      triangle = { points: pts, legs, total, totalOk: total >= TRIANGLE.minTotal && total <= TRIANGLE.maxTotal, legsOk };
    }

    // one-piece worktop runs (floor units except tall), corners joined
    const runs = [];
    const hasTop = (c) => !TALL.includes(c.type);
    // a tall unit between two worktop units cuts the run in two
    const spans = (wall) => {
      const out = [];
      let tall = false;
      for (const c of list(wall, "floor").slice().sort((x, y) => placements[x.id].from - placements[y.id].from)) {
        if (!hasTop(c)) { if (out.length) out[out.length - 1].tallAfter = true; tall = true; continue; }
        const p = placements[c.id];
        const depth = num(p.cabinet.depth) + 40;
        const last = out[out.length - 1];
        if (last && !tall) { last.to = Math.max(last.to, p.to); last.depth = Math.max(last.depth, depth); }
        else out.push({ from: p.from, to: p.to, depth, tallBefore: tall, tallAfter: false });
        tall = false;
      }
      return out;
    };
    const [sA, sB, sC, sI] = ["A", "B", "C", "I"].map((w) => (walls.includes(w) ? spans(w) : []));
    const endA = sA[sA.length - 1];
    const cornerB = (L.shape === "L" || L.shape === "U") && endA && !endA.tallAfter && sB[0] && !sB[0].tallBefore;
    const cornerC = L.shape === "U" && sA[0] && !sA[0].tallBefore && sC[0] && !sC[0].tallBefore;
    const left = () => OVERHANG;
    const right = () => OVERHANG;
    const add = (wall, s, from, to) => runs.push({ wall, from, length: to - from, depth: s.depth });
    for (const s of sA) add("A", s, cornerC && s === sA[0] ? 0 : Math.max(0, s.from - left(s)), cornerB && s === endA ? A : s.to + right(s));
    for (const [w, segs, joined] of [["B", sB, cornerB], ["C", sC, cornerC]]) {
      for (const s of segs) {
        const atCorner = joined && s === segs[0] && L.shape !== "galley";
        add(w, s, atCorner ? sA[0].depth : s.from - left(s), s.to + right(s));
      }
    }
    for (const s of sI) add("I", s, s.from - left(s), s.to + right(s));

    const bounds = { w: Math.max(A, ...Object.values(placements).map((p) => p.rect[0] + p.rect[2])), h: Math.max(L.shape === "galley" ? galleyY : 0, L.shape === "L" || L.shape === "U" ? Math.max(B, L.shape === "U" ? C : 0) : 0, ...Object.values(placements).map((p) => p.rect[1] + p.rect[3])) };
    return { layout: L, walls: wallDefs, openings, placements, warnings, triangle, runs, bounds, galleyY, islandFront };
  }

  /** Insert a cabinet into another wall at a position along it (drag & drop). */
  function moveCabinet(cabinets, id, wall, alongMm, layoutIn) {
    const res = computeLayout(cabinets, layoutIn);
    const moving = cabinets.find((c) => c.id === id);
    if (!moving) return cabinets;
    const layer = moving.type === "wall" ? "wall" : "floor";
    const rest = cabinets.filter((c) => c.id !== id);
    const sameRow = rest.filter((c) => { const p = res.placements[c.id]; return p && p.wall === wall && p.layer === layer; });
    const before = sameRow.filter((c) => { const p = res.placements[c.id]; return (p.from + p.to) / 2 < alongMm; });
    const anchor = before.length ? before[before.length - 1] : null;
    const moved = { ...moving, wall };
    if (anchor) {
      const i = rest.indexOf(anchor);
      rest.splice(i + 1, 0, moved);
    } else if (sameRow.length) {
      rest.splice(rest.indexOf(sameRow[0]), 0, moved);
    } else rest.push(moved);
    return rest;
  }

  return { SHAPES, WALLS_OF, DEFAULT_LAYOUT, TRIANGLE, MIN_AISLE, computeLayout, moveCabinet, normalize };
});
