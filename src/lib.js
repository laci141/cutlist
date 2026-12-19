/*
 * cutlist core library: guillotine sheet packing, kitchen cabinet part
 * generation and edge banding totals. Pure functions, no DOM access.
 * Works as a browser global (window.Cutlist) and as a CommonJS module (tests).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Cutlist = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---------------------------------------------------------------- packing

  const SORTS = {
    area: (a, b) => b.w * b.h - a.w * a.h,
    longSide: (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h),
    perimeter: (a, b) => b.w + b.h - (a.w + a.h),
    width: (a, b) => b.w - a.w || b.h - a.h,
  };

  const FITS = {
    // Best short side fit: smallest leftover on the tighter side.
    bssf: (fr, w, h) => Math.min(fr.w - w, fr.h - h),
    // Best area fit: smallest free rectangle that still fits.
    baf: (fr, w, h) => fr.w * fr.h - w * h,
  };

  const SPLITS = ["shorterLeftover", "longerLeftover", "horizontal", "vertical"];

  /** Expands {qty} parts into single instances with stable ids. */
  function expandParts(parts) {
    const out = [];
    for (const p of parts) {
      const qty = Math.max(0, Math.floor(Number(p.qty) || 0));
      for (let i = 0; i < qty; i++) {
        out.push({
          partId: p.id,
          name: p.name,
          copy: i + 1,
          qty,
          // length runs along the grain (sheet X axis), width across it
          w: Number(p.length),
          h: Number(p.width),
          grain: Boolean(p.grain),
        });
      }
    }
    return out;
  }

  function orientations(item, grainLocked, W, H) {
    const opts = [{ w: item.w, h: item.h, rotated: false }];
    if (!grainLocked && item.w !== item.h) opts.push({ w: item.h, h: item.w, rotated: true });
    return opts.filter((o) => o.w <= W && o.h <= H);
  }

  function splitFree(fr, w, h, kerf, rule) {
    const rw = fr.w - w - kerf; // leftover to the right of the part
    const rh = fr.h - h - kerf; // leftover below the part
    let horizontal; // true: full-width cut first (bottom strip spans fr.w)
    if (rule === "horizontal") horizontal = true;
    else if (rule === "vertical") horizontal = false;
    else if (rule === "shorterLeftover") horizontal = rw < rh;
    else horizontal = rw >= rh;

    const out = [];
    if (horizontal) {
      if (rw > 0) out.push({ x: fr.x + w + kerf, y: fr.y, w: rw, h });
      if (rh > 0) out.push({ x: fr.x, y: fr.y + h + kerf, w: fr.w, h: rh });
    } else {
      if (rw > 0) out.push({ x: fr.x + w + kerf, y: fr.y, w: rw, h: fr.h });
      if (rh > 0) out.push({ x: fr.x, y: fr.y + h + kerf, w, h: rh });
    }
    return out;
  }

  /**
   * Packs item instances onto identical sheets with one heuristic.
   * Every cut runs edge to edge (guillotine), so a panel saw can follow it.
   */
  function packOnce(items, sheet, settings, sortKey, fitKey, split) {
    const trim = boardTrim(sheet, settings);
    const kerf = Math.max(0, Number(settings.kerf) || 0);
    const W = sheet.length - 2 * trim;
    const H = sheet.width - 2 * trim;
    const sheets = [];
    const unplaced = [];
    const sorted = items.slice().sort(SORTS[sortKey]);
    const score = FITS[fitKey];

    for (const item of sorted) {
      const opts = orientations(item, item.grain && sheet.grain, W, H);
      if (!opts.length) {
        unplaced.push(item);
        continue;
      }
      let best = null;
      for (let s = 0; s < sheets.length; s++) {
        const free = sheets[s].free;
        for (let f = 0; f < free.length; f++) {
          for (const o of opts) {
            if (o.w <= free[f].w && o.h <= free[f].h) {
              const sc = score(free[f], o.w, o.h);
              if (!best || sc < best.sc) best = { s, f, o, sc };
            }
          }
        }
      }
      if (!best) {
        sheets.push({ free: [{ x: 0, y: 0, w: W, h: H }], placed: [] });
        const o = opts[0];
        best = { s: sheets.length - 1, f: 0, o, sc: 0 };
      }
      const sh = sheets[best.s];
      const fr = sh.free[best.f];
      sh.placed.push({
        partId: item.partId,
        name: item.name,
        copy: item.copy,
        qty: item.qty,
        x: fr.x + trim,
        y: fr.y + trim,
        w: best.o.w,
        h: best.o.h,
        rotated: best.o.rotated,
      });
      sh.free.splice(best.f, 1, ...splitFree(fr, best.o.w, best.o.h, kerf, split));
    }

    for (const sh of sheets) {
      sh.free = sh.free.map((r) => ({ x: r.x + trim, y: r.y + trim, w: r.w, h: r.h }));
    }
    return { sheets, unplaced };
  }

  function usedArea(sheet) {
    return sheet.placed.reduce((sum, p) => sum + p.w * p.h, 0);
  }

  function largestFree(sheet) {
    return sheet.free.reduce((m, r) => Math.max(m, r.w * r.h), 0);
  }

  /**
   * Tries every sort/fit/split combination and keeps the best layout:
   * fewest sheets, then the biggest single reusable offcut on the last sheet.
   */
  /** Edge trim of a board: its own value (e.g. 0 for finished worktops) or the global setting. */
  function boardTrim(sheet, settings) {
    const own = sheet.trim;
    if (own !== undefined && own !== null && own !== "" && Number.isFinite(Number(own))) return Math.max(0, Number(own));
    return Math.max(0, Number(settings.trim) || 0);
  }

  /**
   * A piece longer than the board is cut into 2, 3... equal pieces along its
   * length (to be joined), as long as its width fits. Grain-locked pieces keep
   * their direction; others may be split along whichever side fits.
   */
  function splitOversize(items, sheet, settings) {
    const trim = boardTrim(sheet, settings);
    const W = sheet.length - 2 * trim;
    const H = sheet.width - 2 * trim;
    const out = [];
    const splitInfo = [];
    for (const it of items) {
      const locked = it.grain && sheet.grain;
      if (orientations(it, locked, W, H).length) { out.push(it); continue; }
      let n = 0;
      if (it.h <= H) n = Math.ceil(it.w / W);
      else if (!locked && it.w <= H) n = Math.ceil(it.h / W);
      if (!n || n < 2) { out.push(it); continue; }
      const alongW = it.h <= H;
      for (let k = 1; k <= n; k++) {
        out.push({
          ...it,
          name: `${it.name} (${k}/${n})`,
          piece: k,
          pieces: n,
          w: alongW ? it.w / n : it.w,
          h: alongW ? it.h : it.h / n,
        });
      }
      if (it.copy === 1) splitInfo.push({ partId: it.partId, name: it.name, pieces: n });
    }
    return { items: out, splitInfo };
  }

  function optimize(parts, sheet, settings) {
    const split0 = splitOversize(expandParts(parts).filter((i) => i.w > 0 && i.h > 0), sheet, settings);
    const items = split0.items;
    let best = null;
    for (const sortKey of Object.keys(SORTS)) {
      for (const fitKey of Object.keys(FITS)) {
        for (const split of SPLITS) {
          const r = packOnce(items, sheet, settings, sortKey, fitKey, split);
          const last = r.sheets[r.sheets.length - 1];
          const key = [r.unplaced.length, r.sheets.length, last ? -largestFree(last) : 0];
          if (!best || lexLess(key, best.key)) best = { key, result: r, heuristic: `${sortKey}/${fitKey}/${split}` };
        }
      }
    }
    const { sheets, unplaced } = best.result;
    const sheetArea = sheet.length * sheet.width;
    const used = sheets.reduce((s, sh) => s + usedArea(sh), 0);
    const minSide = Math.max(0, Number(settings.minOffcut) || 0);
    return {
      sheets: sheets.map((sh) => ({
        placed: sh.placed,
        free: sh.free,
        offcuts: sh.free.filter((r) => Math.min(r.w, r.h) >= minSide),
        utilization: sheetArea ? usedArea(sh) / sheetArea : 0,
      })),
      unplaced,
      sheetCount: sheets.length,
      partCount: items.length,
      usedArea: used,
      totalArea: sheets.length * sheetArea,
      utilization: sheets.length ? used / (sheets.length * sheetArea) : 0,
      heuristic: best.heuristic,
      split: split0.splitInfo,
    };
  }

  function lexLess(a, b) {
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return a[i] < b[i];
    }
    return false;
  }

  // ----------------------------------------------------------- edge banding

  /** Edge banding length in mm for one part row (all copies). */
  function edgeLength(part) {
    const e = part.edges || {};
    const per = (e.L1 ? 1 : 0) * part.length + (e.L2 ? 1 : 0) * part.length +
      (e.W1 ? 1 : 0) * part.width + (e.W2 ? 1 : 0) * part.width;
    return per * Math.max(0, Number(part.qty) || 0);
  }

  // -------------------------------------------------------- kitchen cabinets

  const CABINET_DEFAULTS = {
    base: { width: 600, height: 720, depth: 560, shelves: 1, doors: 1, drawers: 0, legHeight: 120, heightMode: "carcass", handleType: "bar", handleSpacing: 128, drawerSystem: "none", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
    drawer: { width: 600, height: 720, depth: 560, shelves: 0, doors: 0, drawers: 3, legHeight: 120, heightMode: "carcass", handleType: "bar", handleSpacing: 128, drawerSystem: "tandembox", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
    sink: { width: 800, height: 720, depth: 560, shelves: 0, doors: 2, drawers: 0, legHeight: 120, heightMode: "carcass", handleType: "bar", handleSpacing: 128, drawerSystem: "none", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
    wall: { width: 600, height: 720, depth: 320, shelves: 2, doors: 1, drawers: 0, legHeight: 0, heightMode: "carcass", handleType: "bar", handleSpacing: 128, drawerSystem: "none", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
    tall: { width: 600, height: 2100, depth: 560, shelves: 4, doors: 2, drawers: 0, legHeight: 120, heightMode: "carcass", handleType: "bar", handleSpacing: 128, drawerSystem: "none", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
  };

  /** Standard bar handle hole spacings (32 mm system multiples, plus 96). */
  const HANDLE_SPACINGS = [64, 96, 128, 160, 192, 224, 256, 320];

  /**
   * Heights of one cabinet. heightMode "total" means the entered height
   * includes the legs (e.g. 1500 total, 120 legs, 1380 carcass).
   */
  function cabinetHeights(cab) {
    const legs = Math.max(0, Number(cab.legHeight) || 0);
    const entered = Number(cab.height) || 0;
    const carcass = cab.heightMode === "total" ? entered - legs : entered;
    return { carcass, legs, total: carcass + legs };
  }

  /**
   * Rule-of-thumb hinge count by door height for ~600 mm wide doors
   * (interpolated from hinge maker charts; heavy doors need more).
   */
  function hingesPerDoor(doorHeight) {
    if (doorHeight <= 900) return 2;
    if (doorHeight <= 1600) return 3;
    if (doorHeight <= 2000) return 4;
    return 5;
  }

  /** Hardware for one cabinet: legs, hinges, handles and their drill holes, runners, shelf pins. */
  // ------------------------------------------------------------ Blum drawers

  /**
   * Blum drawer systems: deductions in mm from LW (inside cabinet width) and
   * NL (nominal length). "verified" marks values confirmed from Blum
   * Blum documents (page references in docs/blum-drawers.md):
   * LEGRABOX ordering and planning information (cme172774), TANDEMBOX
   * antaro ordering and planning information (cme108331), MOVENTO 769R
   * specifications (mov769r).
   */
  const DRAWER_SYSTEMS = {
    tandembox: {
      kind: "metal", label: "TANDEMBOX antaro",
      bottomW: 75, bottomL: 24, backW: 87, thickness: 16,
      backH: { N: 69, M: 84, K: 116, C: 167, D: 199 },
      verified: { bottomW: true, bottomL: true, backW: true, N: true, M: true, K: true, C: true, D: true },
    },
    legrabox: {
      kind: "metal", label: "LEGRABOX",
      bottomW: 35, bottomL: 10, backW: 38, thickness: 16,
      backH: { N: 39, M: 63, K: 101, C: 148, F: 212 },
      verified: { bottomW: true, bottomL: true, backW: true, N: true, M: true, K: true, C: true, F: true },
    },
    movento: {
      kind: "wood", label: "MOVENTO / TANDEM",
      insideW: 42, sideT: 16, recess: 13, notchH: 13, notchW: 50, lengthDeduct: 0, thickness: 16,
      verified: { insideW: true, sideT: true, notchH: true, notchW: true, recess: true, lengthDeduct: true },
    },
  };

  /** Common Blum nominal lengths (mm). */
  const NOMINAL_LENGTHS = [270, 300, 350, 400, 450, 500, 550, 600, 650];

  /** Largest nominal length that fits the inside depth minus a clearance (null if none). */
  function pickNominalLength(insideDepth, clearance, list) {
    const fit = (list || NOMINAL_LENGTHS).filter((nl) => nl <= insideDepth - (Number(clearance) || 0));
    return fit.length ? Math.max(...fit) : null;
  }

  /**
   * Wooden parts of the drawer boxes of one cabinet (per drawer, times count).
   * Metal systems: bottom + back. Wooden (MOVENTO/TANDEM): 2 sides, inner
   * front + back between the sides, bottom recessed from the lower edge.
   * Returns { parts: [{name, length, width, qty}], nl, warnings: [] }.
   */
  function drawerBoxParts(cab, innerWidth, settings) {
    const out = { parts: [], nl: null, warnings: [] };
    const drawers = Number(cab.drawers) || 0;
    const sys = (settings.drawerSystems || DRAWER_SYSTEMS)[cab.drawerSystem];
    if (!drawers || !sys) return out;
    const nl = Number(cab.drawerNL) > 0 ? Number(cab.drawerNL) : pickNominalLength(Number(cab.depth) || 0, settings.drawerClearance ?? 10);
    out.nl = nl;
    if (!nl) { out.warnings.push("noNL"); return out; }
    const LW = innerWidth;
    if (sys.kind === "metal") {
      const backH = sys.backH && sys.backH[cab.drawerHeight];
      out.parts.push({ name: "Drawer bottom", length: LW - sys.bottomW, width: nl - sys.bottomL, qty: drawers });
      if (backH > 0) out.parts.push({ name: "Drawer back", length: LW - sys.backW, width: backH, qty: drawers });
      else out.warnings.push("noBackHeight");
      return out;
    }
    // wooden drawer box
    const { carcass } = cabinetHeights(cab);
    const gap = Number(settings.frontGap) || 3;
    const frontH = (carcass - gap * drawers) / drawers;
    const boxH = Number(cab.drawerBoxHeight) > 0 ? Number(cab.drawerBoxHeight) : Math.max(60, Math.round(frontH - 40));
    const inside = LW - sys.insideW;
    const len = nl - (Number(sys.lengthDeduct) || 0);
    const t = Number(sys.sideT) || 16;
    out.parts.push({ name: "Drawer side", length: len, width: boxH, qty: 2 * drawers });
    out.parts.push({ name: "Drawer front/back", length: inside, width: boxH - sys.recess - t, qty: 2 * drawers });
    out.parts.push({ name: "Drawer bottom", length: inside, width: len - 2 * t, qty: drawers });
    return out;
  }

  function cabinetHardware(cab, settings) {
    const gap = Number(settings.frontGap) || 3;
    const { carcass, legs } = cabinetHeights(cab);
    const W = Number(cab.width) || 0;
    const doors = Number(cab.doors) || 0;
    const drawers = Number(cab.drawers) || 0;
    const fronts = doors + drawers;
    const legCount = legs > 0 ? (W > 800 ? 6 : 4) : 0;
    const handleType = cab.handleType || "none";
    const holesPerHandle = handleType === "bar" ? 2 : handleType === "knob" ? 1 : 0;
    const handles = holesPerHandle ? fronts : 0;
    return {
      legs: legCount,
      legHeight: legs,
      hinges: doors * hingesPerDoor(carcass - gap),
      handles,
      handleType,
      handleSpacing: handleType === "bar" ? Number(cab.handleSpacing) || 128 : 0,
      handleHoles: handles * holesPerHandle,
      runnerPairs: drawers,
      drawerSystem: drawers && cab.drawerSystem && cab.drawerSystem !== "none" ? cab.drawerSystem : "",
      drawerHeight: cab.drawerHeight || "",
      shelfPins: 4 * (Number(cab.shelves) || 0),
    };
  }

  // stable keys for translating generated part names in the UI
  const PART_KEYS = {
    Side: "side", "Left side": "sideL", "Right side": "sideR", Worktop: "worktop", Bottom: "bottom", "Top rail": "topRail", Top: "top",
    "Fixed shelf": "fixedShelf", Shelf: "shelf", Back: "back", Door: "door",
    "Drawer front": "drawerFront", "Drawer bottom": "drawerBottom", "Drawer back": "drawerBack",
    "Drawer side": "drawerSide", "Drawer front/back": "drawerInner",
  };

  const BAND_FRONT = { L1: true, L2: false, W1: false, W2: false };
  const BAND_ALL = { L1: true, L2: true, W1: true, W2: true };
  const BAND_NONE = { L1: false, L2: false, W1: false, W2: false };

  /**
   * Generates parts for one frameless (European style) cabinet.
   * Construction: sides run full height, bottom/top sit between the sides,
   * base units get two 100 mm top rails instead of a full top (worktop
   * covers them), the back is a thin panel applied to the rear, fronts are
   * full overlay with a uniform gap.
   */
  /** Material roles of a cabinet and their fallback board ids (older projects). */
  const ROLE_DEFAULTS = {
    sideL: "carcass", sideR: "carcass", body: "carcass", shelf: "carcass",
    back: "back", front: "front", worktop: "worktop", drawer: "drawer16",
  };
  const EDGE_DEFAULTS = {
    sideL: "eb-white", sideR: "eb-white", body: "eb-white", shelf: "eb-white",
    front: "eb-decor", worktop: "eb-decor", drawer: "eb-white",
  };
  const FLOOR_TYPES = ["base", "drawer", "sink"];

  /** Board and edge band id per role, with fallbacks for cabinets saved before roles existed. */
  function cabinetRoles(cab) {
    return {
      materials: { ...ROLE_DEFAULTS, ...(cab.materials || {}) },
      edges: { ...EDGE_DEFAULTS, ...(cab.edges || {}) },
    };
  }

  /**
   * Generates parts for one frameless (European style) cabinet.
   * Construction: sides run full height, bottom/top sit between the sides,
   * base units get two 100 mm top rails instead of a full top (worktop
   * covers them), the back is a thin panel applied to the rear, fronts are
   * full overlay with a uniform gap. Each role (left/right side, body,
   * shelves, back, fronts, worktop) can use its own board; the inner width
   * comes from the real side thicknesses. materials: board list ({id, thickness}).
   */
  function cabinetParts(cab, settings, materials) {
    const fallback = Number(settings.carcassThickness) || 18;
    const byId = {};
    for (const m of materials || []) byId[m.id] = m;
    const { materials: mat, edges: eb } = cabinetRoles(cab);
    const thick = (id) => (byId[id] && Number(byId[id].thickness) > 0 ? Number(byId[id].thickness) : fallback);
    const gap = Number(settings.frontGap) || 3;
    const W = Number(cab.width);
    const H = cabinetHeights(cab).carcass;
    const D = Number(cab.depth);
    const inner = W - thick(mat.sideL) - thick(mat.sideR);
    const label = cab.name || cab.type;
    const parts = [];
    const add = (name, length, width, qty, role, edges, grain) => {
      if (qty <= 0 || length <= 0 || width <= 0) return;
      parts.push({
        name: `${label} · ${name}`,
        partKey: PART_KEYS[name],
        length: Math.round(length * 10) / 10,
        width: Math.round(width * 10) / 10,
        qty,
        material: mat[role],
        edgeBand: role === "back" ? "" : eb[role],
        edges: { ...edges },
        grain: Boolean(grain),
        cabinetId: cab.id,
      });
    };

    if (mat.sideL === mat.sideR && eb.sideL === eb.sideR) {
      add("Side", H, D, 2, "sideL", BAND_FRONT, true);
    } else {
      add("Left side", H, D, 1, "sideL", BAND_FRONT, true);
      add("Right side", H, D, 1, "sideR", BAND_FRONT, true);
    }
    add("Bottom", inner, D, 1, "body", BAND_FRONT, true);
    if (FLOOR_TYPES.includes(cab.type)) {
      // sink bases keep the rails, the sink cut-out is in the worktop only
      add("Top rail", inner, 100, 2, "body", BAND_FRONT, true);
    } else {
      add("Top", inner, D, 1, "body", BAND_FRONT, true);
    }
    if (cab.type === "tall") add("Fixed shelf", inner, D - 20, 1, "shelf", BAND_FRONT, true);
    // loose shelves: 2 mm play, set back 20 mm from the front edge
    add("Shelf", inner - 2, D - 20, Number(cab.shelves) || 0, "shelf", BAND_FRONT, true);
    add("Back", W - 4, H - 4, 1, "back", BAND_NONE, false);

    const doors = Number(cab.doors) || 0;
    const drawers = Number(cab.drawers) || 0;
    if (doors > 0) {
      add("Door", H - gap, (W - gap * doors) / doors, doors, "front", BAND_ALL, true);
    }
    if (drawers > 0) {
      add("Drawer front", W - gap, (H - gap * drawers) / drawers, drawers, "front", BAND_ALL, true);
    }
    // drawer boxes (Blum) on the chosen drawer board
    const box = drawerBoxParts(cab, inner, settings);
    for (const bp of box.parts) {
      add(bp.name, bp.length, bp.width, bp.qty, "drawer", bp.name === "Drawer side" || bp.name === "Drawer front/back" ? BAND_FRONT : BAND_NONE, false);
    }
    // worktop per floor cabinet: cabinet width, 40 mm front overhang, front edge banded
    if (cab.worktop && FLOOR_TYPES.includes(cab.type)) {
      add("Worktop", W, D + 40, 1, "worktop", BAND_FRONT, true);
    }
    return parts;
  }

  return {
    optimize,
    boardTrim,
    expandParts,
    edgeLength,
    cabinetParts,
    drawerBoxParts,
    pickNominalLength,
    DRAWER_SYSTEMS,
    NOMINAL_LENGTHS,
    cabinetRoles,
    ROLE_DEFAULTS,
    EDGE_DEFAULTS,
    FLOOR_TYPES,
    cabinetHeights,
    cabinetHardware,
    hingesPerDoor,
    HANDLE_SPACINGS,
    CABINET_DEFAULTS,
  };
});
