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
  /**
   * Size on the saw of a part whose edge band is glued on without pre-milling:
   * the finished size minus the band on each banded edge. L1/L2 are the long
   * edges (they take from the width), W1/W2 the short ones (from the length).
   */
  function cutSize(part, bandThickness) {
    const t = Math.max(0, Number(bandThickness) || 0);
    const e = part.edges || {};
    const r = (v) => Math.round(v * 10) / 10;
    return {
      length: r(Number(part.length) - t * ((e.W1 ? 1 : 0) + (e.W2 ? 1 : 0))),
      width: r(Number(part.width) - t * ((e.L1 ? 1 : 0) + (e.L2 ? 1 : 0))),
    };
  }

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
          ...(p.flow ? { flow: true } : {}),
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
        ...(item.strip ? { strip: item.strip } : {}),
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
  function splitCount(it, sheet, settings) {
    const trim = boardTrim(sheet, settings);
    const W = sheet.length - 2 * trim;
    const H = sheet.width - 2 * trim;
    // the trim eats the whole board: nothing fits, and nothing can be split (W = 0 would give Infinity)
    if (!(W > 0 && H > 0)) return 1;
    const locked = it.grain && sheet.grain;
    if (orientations(it, locked, W, H).length) return 1;
    if (it.h <= H) return Math.max(1, Math.ceil(it.w / W));
    if (!locked && it.w <= H) return Math.max(1, Math.ceil(it.h / W));
    return 1;
  }

  function splitOversize(items, sheet, settings) {
    const trim = boardTrim(sheet, settings);
    const W = sheet.length - 2 * trim;
    const H = sheet.width - 2 * trim;
    const out = [];
    const splitInfo = [];
    for (const it of items) {
      const locked = it.grain && sheet.grain;
      if (orientations(it, locked, W, H).length) { out.push(it); continue; }
      const n = splitCount(it, sheet, settings);
      if (n < 2) { out.push(it); continue; }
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

  /**
   * Pieces marked "flow" are packed as one strip along the grain (saw kerf
   * between them) so the pattern runs through. A strip that does not fit on
   * the board, or a board without grain, leaves the pieces separate.
   */
  function joinStrips(items, sheet, settings) {
    const trim = boardTrim(sheet, settings);
    const kerf = Math.max(0, Number(settings.kerf) || 0);
    const out = [];
    for (const it of items) {
      const len = it.w * it.qty + kerf * (it.qty - 1);
      const joins = it.flow && sheet.grain && it.grain && it.qty > 1 && len <= sheet.length - 2 * trim && it.h <= sheet.width - 2 * trim;
      if (!joins) out.push(it);
      else if (it.copy === 1) out.push({ ...it, w: len, strip: { n: it.qty, w: it.w, kerf } });
    }
    return out;
  }

  /** Cuts placed strips back into their pieces; copy 1 (the top drawer) comes first along the grain. */
  function cutStrips(result) {
    for (const sh of result.sheets) {
      sh.placed = sh.placed.flatMap((p) => (p.strip
        ? Array.from({ length: p.strip.n }, (_, i) => ({ ...p, strip: undefined, flow: true, copy: i + 1, x: p.x + i * (p.strip.w + p.strip.kerf), w: p.strip.w }))
        : [p]));
    }
    return result;
  }

  function optimize(parts, sheet, settings) {
    const valid = (i) => Number.isFinite(i.w) && Number.isFinite(i.h) && i.w > 0 && i.h > 0;
    const all = expandParts(parts);
    // never dropped silently: a piece without a real size is reported with the ones that do not fit
    const invalid = all.filter((i) => !valid(i));
    const joined = joinStrips(all.filter(valid), sheet, settings);
    const split0 = splitOversize(joined, sheet, settings);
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
    const { sheets, unplaced } = cutStrips(best.result);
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
      unplaced: [...unplaced, ...invalid],
      sheetCount: sheets.length,
      partCount: items.reduce((n, i) => n + (i.strip ? i.strip.n : 1), 0),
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
    // corner units: blind corner (part hidden behind the next run) and L-corner 900 × 900
    cornerBlind: { width: 1100, height: 720, depth: 560, shelves: 1, doors: 1, drawers: 0, blind: 600, legHeight: 120, heightMode: "carcass", handleType: "bar", handleSpacing: 128, drawerSystem: "none", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
    cornerL: { width: 900, height: 720, depth: 560, shelves: 1, doors: 2, drawers: 0, legHeight: 120, heightMode: "carcass", handleType: "bar", handleSpacing: 128, drawerSystem: "none", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
    // furniture templates (sizes: common retail ranges, see docs/furniture.md)
    diningTable: { width: 1600, height: 750, depth: 900, shelves: 0, doors: 0, drawers: 0, legType: "panel", legHeight: 0, heightMode: "total", handleType: "none", handleSpacing: 128, drawerSystem: "none", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
    desk: { width: 1400, height: 740, depth: 700, shelves: 0, doors: 0, drawers: 0, legType: "panel", legHeight: 0, heightMode: "total", handleType: "none", handleSpacing: 128, drawerSystem: "none", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
    coffeeTable: { width: 1100, height: 420, depth: 600, shelves: 0, doors: 0, drawers: 0, legType: "panel", legHeight: 0, heightMode: "total", handleType: "none", handleSpacing: 128, drawerSystem: "none", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
    // bed: width × depth = mattress size, height = top edge of the frame from the floor
    bed: { width: 1600, height: 380, depth: 2000, bedHead: 1000, bedClear: 150, bedRecess: 100, bedPlay: 10, bedStorage: "none", shelves: 0, doors: 0, drawers: 0, legHeight: 0, heightMode: "total", handleType: "none", handleSpacing: 128, drawerSystem: "none", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
    wardrobe: { width: 1000, height: 2200, depth: 600, shelves: 0, doors: 2, drawers: 0, rails: 1, legHeight: 0, heightMode: "carcass", handleType: "bar", handleSpacing: 192, drawerSystem: "none", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
    dresser: { width: 800, height: 800, depth: 450, shelves: 0, doors: 0, drawers: 4, legHeight: 100, heightMode: "carcass", handleType: "bar", handleSpacing: 128, drawerSystem: "tandembox", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
    nightstand: { width: 450, height: 450, depth: 400, shelves: 0, doors: 0, drawers: 2, legHeight: 100, heightMode: "carcass", handleType: "bar", handleSpacing: 128, drawerSystem: "tandembox", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
    bookcase: { width: 800, height: 2000, depth: 300, shelves: 4, doors: 0, drawers: 0, legHeight: 0, heightMode: "carcass", handleType: "none", handleSpacing: 128, drawerSystem: "none", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
    tvUnit: { width: 1600, height: 350, depth: 400, shelves: 0, doors: 0, drawers: 2, legHeight: 100, heightMode: "carcass", handleType: "bar", handleSpacing: 128, drawerSystem: "tandembox", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
    shoeCabinet: { width: 800, height: 1000, depth: 350, shelves: 4, doors: 2, drawers: 0, legHeight: 100, heightMode: "carcass", handleType: "bar", handleSpacing: 128, drawerSystem: "none", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
    box: { width: 600, height: 600, depth: 400, shelves: 1, doors: 1, drawers: 0, legHeight: 0, heightMode: "carcass", handleType: "bar", handleSpacing: 128, drawerSystem: "none", drawerHeight: "M", drawerNL: 0, drawerBoxHeight: 0 },
  };

  /** Template groups for the furniture picker. */
  const CATEGORIES = {
    kitchen: ["base", "drawer", "sink", "wall", "tall", "cornerBlind", "cornerL"],
    tables: ["diningTable", "desk", "coffeeTable"],
    bedroom: ["bed", "wardrobe", "dresser", "nightstand"],
    living: ["bookcase", "tvUnit"],
    other: ["shoeCabinet", "box"],
  };
  const TABLE_TYPES = CATEGORIES.tables;
  const BED_STRIP = 60; // height of the slat support strips
  const BED_BEAM = 100; // height of the centre beam
  const BED_BEAM_FROM = 1400; // mattress width from which a centre beam (and two slatted bases) is used

  /** Doors a cabinet really gets: corner units have a fixed number, whatever was typed. */
  const doorCount = (cab) => {
    if (cab.type === "cornerL") return 2;
    if (cab.type === "cornerBlind") return 1;
    const n = Number(cab.doors) || 0;
    const kind = doorKind(cab);
    // one flap over the whole front; sliding door sets are made for two or three doors
    return kind === "lift" ? 1 : kind === "sliding" ? Math.min(3, Math.max(2, n)) : n;
  };

  // ------------------------------------------------------------ door types, push to open, back panel

  /** overlay: in front of the carcass (default), inset: between the sides, sliding: Hettich TopLine L, lift: Blum AVENTOS HK top. */
  const DOOR_TYPES = ["overlay", "inset", "sliding", "lift"];
  const BACK_MOUNTS = ["applied", "groove"];
  const plainBox = (cab) => cab.type !== "cornerL" && cab.type !== "cornerBlind" && cab.type !== "bed" && !TABLE_TYPES.includes(cab.type);

  /**
   * Door type a cabinet really gets. The special doors need the whole front, so a cabinet
   * with drawer fronts keeps overlay doors; sliding doors hang on a full top panel, which
   * kitchen floor units do not have.
   */
  function doorKind(cab) {
    const kind = DOOR_TYPES.includes(cab.doorType) ? cab.doorType : "overlay";
    if (!(Number(cab.doors) > 0) || Number(cab.drawers) > 0 || !plainBox(cab)) return "overlay";
    return kind === "sliding" && FLOOR_TYPES.includes(cab.type) ? "overlay" : kind;
  }

  /** Doors that open when pushed (Blum TIP-ON, unsprung hinges): no handles on this cabinet. */
  const pushToOpen = (cab) => cab.opening === "push" && plainBox(cab) && doorKind(cab) !== "sliding" && doorCount(cab) + (Number(cab.drawers) || 0) > 0;

  /** Handle type of the fronts: none with push to open, and none on sliding doors (12-14 mm between them). */
  const handleTypeOf = (cab) => (pushToOpen(cab) || doorKind(cab) === "sliding" ? "none" : cab.handleType || "none");

  /** Thickness of every board role of a cabinet, mm. */
  function roleThickness(cab, settings, materials) {
    const fallback = Number(settings.carcassThickness) || 18;
    const byId = {};
    for (const m of materials || []) byId[m.id] = m;
    const out = {};
    for (const [role, id] of Object.entries(cabinetRoles(cab).materials)) out[role] = byId[id] && Number(byId[id].thickness) > 0 ? Number(byId[id].thickness) : fallback;
    return out;
  }

  /**
   * Back panel: applied to the rear edges, or in a groove (cab.backMount "groove") cut into
   * the sides, bottom and top. grooveInset: rear edge of the carcass to the groove, 18 mm by
   * default, so wall hanging brackets fit behind (Hettich SAH: 16-20 mm). The groove is at most
   * half a board deep and 0.5 mm wider than the panel; the panel has 1 mm play on every side.
   * usable: depth in front of the panel, for shelves, dividers and drawers.
   */
  function backPanel(cab, settings, t) {
    const D = Number(cab.depth) || 0;
    if (cab.backMount !== "groove" || cab.type === "cornerL" || cab.type === "bed" || TABLE_TYPES.includes(cab.type)) return { groove: false, inset: 0, width: 0, depth: 0, usable: D };
    const own = (v, d) => (Number(v) > 0 ? Number(v) : d);
    const inset = Math.min(50, own(settings.grooveInset, 18));
    const width = Math.round((t.back + 0.5) * 10) / 10;
    const depth = Math.min(own(settings.grooveDepth, 8), ...[t.sideL, t.sideR, t.top, t.bottom].map((v) => v / 2));
    return { groove: true, inset, width, depth, usable: Math.round((D - inset - width) * 10) / 10 };
  }

  /**
   * Hettich TopLine L, doors in front of the top panel (planning drawing): the doors overlap
   * by 24 mm and cover at most 25 mm of a side; the rear door runs 8 mm in front of the
   * carcass, the front door 2.5 mm higher. The guide sits under the bottom panel, the doors
   * reach 30 mm below it and need another 30 mm to the floor.
   */
  const SLIDING = { overlap: 24, sideCover: 25, gapToCarcass: 8, frontUp: 2.5, below: 30, minLegs: 60, minW: 550, maxW: 1500, maxH: 2600, maxKg: 50, maxT: 50, maxTop: 25 };
  /** Installation dimension EB of the front door by door thickness; EB minus the thickness is the gap between the doors. */
  const SLIDING_EB = [[12, 24], [16, 29], [20, 32], [25, 36], [30, 42], [35, 47], [40, 52], [50, 62]];

  /** Blum AVENTOS HK top (catalogue 2024/25 p. 46-48): limits, power factor per lift mechanism set, drilling. */
  const LIFT = {
    minH: 205, maxH: 600, maxW: 1800, minInnerH: 173, minDepth: 261, maxKg: 18, maxTopCover: 25.4,
    sets: [["22K2300", 420, 1610], ["22K2500", 930, 2800], ["22K2700", 1730, 5200], ["22K2900", 3200, 9000]],
    sideX: [37, 69, 133, 165], sideY: 36, frontX: 12.5, frontY: 62,
  };

  /** Weight of a board in kg; 700 kg/m3 is an assumption for chipboard. */
  const boardKg = (w, h, t) => (w * h * t * 700) / 1e9;

  /**
   * Doors as seen from the front, mm: x from the left edge and y from the top of the carcass,
   * z = distance of the inner face from the carcass front (negative: inside).
   * Not for corner units.
   */
  function doorFronts(cab, settings, t) {
    const gap = Number(settings.frontGap) || 3;
    const W = Number(cab.width) || 0;
    const H = cabinetHeights(cab).carcass;
    const n = doorCount(cab);
    const kind = doorKind(cab);
    const fl = frontLayout(cab, settings);
    if (!n || !plainBox(cab)) return [];
    if (kind === "sliding") {
      const { x, w, step } = slidingWidths(W, n, t.sideL, t.sideR);
      const below = cab.type === "wall" || cabinetHeights(cab).legs >= SLIDING.minLegs ? SLIDING.below : 0;
      const eb = (SLIDING_EB.find(([max]) => t.front <= max) || SLIDING_EB[SLIDING_EB.length - 1])[1];
      return Array.from({ length: n }, (_, i) => {
        const front = i % 2 === 1; // the second door runs on the front track
        return { x: x + i * step, y: front ? -SLIDING.frontUp : 0, w, h: H + below, z: SLIDING.gapToCarcass + (front ? eb : 0), front };
      });
    }
    if (kind === "inset") {
      const { bays } = compartments(cab, t.sideL, t.sideR, t.bottom);
      const h = H - t.top - t.bottom - 2 * gap;
      return bays.flatMap((b, k) => {
        const m = Math.min(2, n - 2 * k);
        const w = (b.w - gap * (m + 1)) / m;
        return Array.from({ length: m }, (_, j) => ({ x: b.x + gap + j * (w + gap), y: t.top + gap, w, h, z: -t.front }));
      });
    }
    const w = (W - gap * n) / n;
    return Array.from({ length: n }, (_, i) => ({ x: gap / 2 + i * (w + gap), y: fl.doorTop, w, h: fl.doorH, z: 0 }));
  }

  function slidingWidths(W, n, tL, tR) {
    const left = Math.min(tL, SLIDING.sideCover);
    const w = (W - tL - tR + left + Math.min(tR, SLIDING.sideCover) + SLIDING.overlap * (n - 1)) / n;
    return { x: tL - left, w, step: w - SLIDING.overlap };
  }

  /** Lift mechanism of a flap: weight, power factor (cabinet height x weight) and the strongest set that fits, "" when none does. */
  function liftChoice(cab, settings, t) {
    const [f] = doorFronts(cab, settings, t);
    const kg = boardKg(f.w, f.h, t.front);
    const factor = cabinetHeights(cab).carcass * kg;
    // Blum recommends the stronger one where two ranges overlap
    const fit = LIFT.sets.filter(([, lo, hi]) => factor >= lo && factor <= hi).pop();
    return { kg, factor: Math.round(factor), set: fit ? fit[0] : "" };
  }

  /** Limits of the chosen doors that this cabinet does not meet: [{ code, ...numbers }], codes are translated in the app. */
  /** Door sizes and positions as drilled: corner units have their own door width. */
  function hingedFronts(cab, settings, t) {
    if (cab.type !== "cornerBlind" && cab.type !== "cornerL") return doorFronts(cab, settings, t);
    const gap = Number(settings.frontGap) || 3;
    const W = Number(cab.width) || 0;
    const D = Number(cab.depth) || 0;
    const fl = frontLayout(cab, settings);
    const w = cab.type === "cornerBlind" ? W - (Number(cab.blind) || D + 40) - gap : W - D - gap;
    return Array.from({ length: doorCount(cab) }, () => ({ y: fl.doorTop, w, h: fl.doorH }));
  }

  function doorChecks(cab, settings, materials) {
    const out = [];
    const kind = doorKind(cab);
    const wanted = DOOR_TYPES.includes(cab.doorType) ? cab.doorType : "overlay";
    if (wanted !== kind && doorCount(cab) > 0 && plainBox(cab)) out.push({ code: "fallback" });
    const t = roleThickness(cab, settings, materials);
    if (doorCount(cab) > 0 && handleTypeOf(cab) !== "none" && cab.type !== "bed" && !TABLE_TYPES.includes(cab.type)) {
      const front = hingedFronts(cab, settings, t)[0];
      const h = doorHandleHoles({ ...cab, handleType: handleTypeOf(cab) }, front.w, front.h, settings, kind === "lift");
      const sp = Number(cab.handleSpacing) || 128;
      if (!h.fits) out.push({ code: "handleNone", sp });
      else if (h.turned) out.push({ code: h.vertical ? "handleUpright" : "handleLevel", sp });
      else if (h.moved) out.push({ code: "handleMoved" });
    }
    if (kind !== "sliding" && kind !== "lift") return out;
    const H = cabinetHeights(cab);
    const f = doorFronts(cab, settings, t)[0];
    if (kind === "sliding") {
      const kg = boardKg(f.w, f.h, t.front);
      if (cab.type !== "wall" && H.legs < SLIDING.minLegs) out.push({ code: "slideLegs", min: SLIDING.minLegs });
      if (f.w < SLIDING.minW || f.w > SLIDING.maxW) out.push({ code: "slideWidth", w: f.w, min: SLIDING.minW, max: SLIDING.maxW });
      if (f.h > SLIDING.maxH) out.push({ code: "slideHeight", h: f.h, max: SLIDING.maxH });
      if (kg > SLIDING.maxKg) out.push({ code: "slideWeight", kg, max: SLIDING.maxKg });
      if (t.front < 10 || t.front > SLIDING.maxT || t.top > SLIDING.maxTop) out.push({ code: "slideThick", top: SLIDING.maxTop });
      return out;
    }
    const lift = liftChoice(cab, settings, t);
    if (H.carcass < LIFT.minH || H.carcass > LIFT.maxH || H.carcass - t.top - t.bottom < LIFT.minInnerH) out.push({ code: "liftHeight", min: LIFT.minH, max: LIFT.maxH });
    if (Number(cab.width) > LIFT.maxW) out.push({ code: "liftWidth", max: LIFT.maxW });
    if (backPanel(cab, settings, t).usable < LIFT.minDepth) out.push({ code: "liftDepth", min: LIFT.minDepth });
    if (lift.kg > LIFT.maxKg) out.push({ code: "liftWeight", kg: lift.kg, max: LIFT.maxKg });
    if (!lift.set) out.push({ code: "liftFactor", f: lift.factor });
    if (t.top - (Number(settings.frontGap) || 3) / 2 > LIFT.maxTopCover) out.push({ code: "liftTop", max: LIFT.maxTopCover });
    return out;
  }

  /**
   * Bed frame measures in mm from the mattress size.
   * Headboard and footboard stand on the floor and cover the full outer width,
   * the side boards sit between them (bed rail connectors) above the floor gap.
   * The slatted base lies on strips (two layers, so the ledge is wider than the
   * free play around the base) and, from 1400 mm, on a doubled centre beam.
   */
  function bedGeometry(cab, tL, tR, tEnd, tBody = 18) {
    const n = (v, d) => (v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? d : Number(v));
    const def = CABINET_DEFAULTS.bed;
    const W = n(cab.width, def.width);
    const L = n(cab.depth, def.depth);
    const top = n(cab.height, def.height);
    const clear = n(cab.bedClear, def.bedClear);
    const recess = n(cab.bedRecess, def.bedRecess);
    const play = n(cab.bedPlay, def.bedPlay);
    const inW = W + play;
    const inL = L + play;
    const sideH = top - clear;
    const slatY = top - recess; // the slatted base lies at this height
    const beam = W >= BED_BEAM_FROM;
    const bases = beam ? 2 : 1;
    return {
      inW, inL, outW: inW + tL + tR, outL: inL + 2 * tEnd, top, clear, sideH, slatY,
      head: n(cab.bedHead, def.bedHead), beam, beamY: slatY - BED_BEAM, bases, baseW: W / bases, baseL: L,
      strip: BED_STRIP, beamH: BED_BEAM,
      storage: bedStorage(cab.bedStorage, { inW, inL, clear, slatY, beam, bases, tBody }),
      stripFits: recess >= 0 && recess + BED_STRIP <= sideH, beamFits: !beam || slatY - BED_BEAM > 20,
    };
  }

  const BED_STORAGE = ["none", "drawers", "box"];

  /**
   * Storage under the bed, all sizes in mm.
   * "drawers": two rolling drawers on each long side, under the side boards
   * (bought casters, no runners). "box": one open box per slatted base, the
   * base is lifted on bought gas spring hardware. Anything else: no storage.
   */
  function bedStorage(kind, g) {
    const t = g.tBody;
    if (kind === "drawers") {
      const gap = 10; // to the floor, the side board, the ends and between the two drawers
      const caster = 40; // assumption: height of the bought casters
      const frontL = (g.inL - 3 * gap) / 2;
      const frontH = g.clear - 2 * gap;
      const boxL = frontL - 40;
      const boxH = g.clear - caster - gap - t; // the bottom is screwed under the walls
      const depth = Math.min(600, Math.floor(g.beam ? g.inW / 2 - t - 30 : (g.inW - 30) / 2));
      return { kind, gap, caster, count: 4, frontL, frontH, boxL, boxH, depth, fits: boxH >= 70 && depth >= 200 };
    }
    if (kind === "box") {
      const floorGap = 20;
      const height = g.slatY - floorGap - 10; // 10 mm below the slatted base
      const width = (g.inW - 4 * t - (g.beam ? 2 * t + 4 : 0)) / g.bases; // inside the slat supports, beside the beam
      const length = g.inL - 10;
      return { kind, floorGap, count: g.bases, height, width, length, fits: height >= 120 && width >= 200 };
    }
    return null;
  }

  const LEG_TYPES = ["panel", "metal", "wood", "frame"];
  const categoryOf = (type) => Object.keys(CATEGORIES).find((k) => CATEGORIES[k].includes(type)) || "other";

  /** Standard bar handle hole spacings (32 mm system multiples, plus 96). */
  const HANDLE_SPACINGS = [64, 96, 128, 160, 192, 224, 256, 320];
  /** Foot types: none, fixed legs, adjustable legs, adjustable legs behind a plinth panel. */
  const FOOT_TYPES = ["none", "fixed", "adjustable", "plinth"];
  /** Project defaults for handles and feet (used by cabinets with useDefault flags). */
  const HANDLE_DEFAULT = { handleType: "bar", handleSpacing: 128, handleOrient: "v", handleTop: 60, handleSide: 35 };
  const LEG_DEFAULT = { footType: "adjustable", legHeight: 120, legCount: 0, legMin: 100, legMax: 150, legLoad: 100, plinthHeight: 0 };

  /** Leg count: explicit legCount, otherwise 4 (6 above 800 mm width). */
  function legCountOf(cab, legs) {
    if (!(legs > 0)) return 0;
    const n = Math.round(Number(cab.legCount) || 0);
    return n > 0 ? n : (Number(cab.width) || 0) > 800 ? 6 : 4;
  }
  /** Plinth panel height: plinthHeight, or the leg height when 0. */
  const plinthHeightOf = (cab, legs) => (Number(cab.plinthHeight) > 0 ? Number(cab.plinthHeight) : legs);
  /** True when the adjustable leg range does not cover the leg height. */
  function legOutOfRange(cab) {
    if (cab.footType !== "adjustable" && cab.footType !== "plinth") return false;
    const h = Number(cab.legHeight) || 0, lo = Number(cab.legMin) || 0, hi = Number(cab.legMax) || 0;
    return h > 0 && hi > 0 && (h < lo || h > hi);
  }

  /**
   * Heights of one cabinet. heightMode "total" means the entered height
   * includes the legs (e.g. 1500 total, 120 legs, 1380 carcass).
   */
  function cabinetHeights(cab) {
    const legs = cab.footType === "none" ? 0 : Math.max(0, Number(cab.legHeight) || 0);
    const entered = Number(cab.height) || 0;
    const carcass = cab.heightMode === "total" ? entered - legs : entered;
    return { carcass, legs, total: carcass + legs };
  }

  /**
   * Where the doors and drawer fronts of one cabinet sit, mm from the top of the carcass.
   * Doors and drawers share the front: the drawers get a part of its own height
   * (drawerZone, or 200 mm per drawer) at the bottom or at the top (drawerPos), the
   * doors the rest, and a fixed shelf (divider) sits behind the line between them.
   * Only doors or only drawers: they cover the whole front.
   */
  function frontLayout(cab, settings) {
    const gap = Number(settings.frontGap) || 3;
    const H = cabinetHeights(cab).carcass;
    const doors = doorCount(cab);
    const drawers = Number(cab.drawers) || 0;
    const split = doors > 0 && drawers > 0 && cab.type !== "cornerL" && cab.type !== "cornerBlind";
    let zone = drawers > 0 ? H : 0;
    if (split) {
      // a drawer needs about 80 mm, the doors keep at least 200 mm
      const lo = Math.min(80 * drawers, H / 2);
      const hi = Math.max(lo, H - 200);
      const wanted = Number(cab.drawerZone) > 0 ? Number(cab.drawerZone) : Math.min(200 * drawers, H / 2);
      zone = Math.min(hi, Math.max(lo, wanted));
    }
    const onTop = split && (cab.drawerPos === "top" || (cab.drawerPos !== "bottom" && FLOOR_TYPES.includes(cab.type)));
    const doorZone = split ? H - zone : H;
    return {
      split, onTop, zone,
      divider: split ? (onTop ? zone : H - zone) : 0, // centre line of the divider
      doorTop: (split && onTop ? zone : 0) + gap / 2,
      doorH: doorZone - gap,
      doorZoneTop: split && onTop ? zone : 0,
      doorZoneBottom: split && !onTop ? H - zone : H,
      drawerTop: (split && !onTop ? H - zone : 0) + gap / 2,
      drawerH: drawers > 0 ? (zone - gap * drawers) / drawers : 0,
    };
  }

  /** Fixed shelves: tall and wardrobe units have one; the divider under or over the drawers is one too. */
  function fixedShelfCount(cab, split) {
    if (cab.type === "wardrobe") return split ? 2 : 1;
    return cab.type === "tall" || split ? 1 : 0;
  }

  /**
   * Hinge side of door i (0 = leftmost). Doors come in pairs; a single door at
   * the end of three or more hangs on the right side of the carcass.
   */
  function hingeLeft(i, doors) {
    if (doors > 2 && doors % 2 === 1 && i === doors - 1) return false;
    return i % 2 === 0;
  }

  /**
   * Compartments behind the doors. More than two doors need upright panels:
   * one behind every second door gap. Returns the left edge of each divider and
   * the inside x and width of each compartment, mm from the left of the carcass.
   */
  function compartments(cab, tLeft, tRight, tDivider) {
    const W = Number(cab.width) || 0;
    const doors = doorCount(cab);
    const plain = doors <= 2 || cab.type === "cornerL" || cab.type === "cornerBlind" || cab.type === "bed" || TABLE_TYPES.includes(cab.type);
    const dividers = [];
    if (doorKind(cab) === "sliding") {
      // one compartment behind each sliding door, the divider behind the middle of the overlap
      const { x, w, step } = slidingWidths(W, doors, tLeft, tRight);
      for (let k = 1; k < doors; k++) dividers.push(x + (k - 1) * step + w - SLIDING.overlap / 2 - tDivider / 2);
    } else if (!plain) for (let k = 2; k < doors; k += 2) dividers.push((k * W) / doors - tDivider / 2);
    const edges = [tLeft, ...dividers.flatMap((x) => [x, x + tDivider]), W - tRight];
    const bays = [];
    for (let i = 0; i < edges.length; i += 2) bays.push({ x: edges[i], w: edges[i + 1] - edges[i] });
    return { dividers, bays };
  }

  /** Doors hinged on a divider: they share its edge with the next door, so they need half overlay hinges. */
  function halfOverlayDoors(cab) {
    const doors = doorCount(cab);
    if (doorKind(cab) !== "overlay" || !compartments(cab, 0, 0, 0).dividers.length) return [];
    return Array.from({ length: doors }, (_, i) => i).filter((i) => (hingeLeft(i, doors) ? i > 0 : i < doors - 1));
  }

  /**
   * Height of the dividers, mm from the top of the carcass: between top and
   * bottom, and only the door part when drawers share the front.
   */
  function dividerSpan(fl, height, tTop, tBottom, tShelf) {
    const top = fl.doorZoneTop > 0 ? fl.doorZoneTop + tShelf / 2 : tTop;
    const bottom = fl.doorZoneBottom < height ? fl.doorZoneBottom - tShelf / 2 : height - tBottom;
    return { top, bottom };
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
  function drawerBoxParts(cab, innerWidth, settings, tBack = 3) {
    const out = { parts: [], nl: null, warnings: [] };
    const drawers = Number(cab.drawers) || 0;
    const sys = (settings.drawerSystems || DRAWER_SYSTEMS)[cab.drawerSystem];
    if (!drawers || !sys) return out;
    const nl = Number(cab.drawerNL) > 0 ? Number(cab.drawerNL) : pickNominalLength(backPanel(cab, settings, { back: tBack, sideL: 18, sideR: 18, top: 18, bottom: 18 }).usable, settings.drawerClearance ?? 10);
    out.nl = nl;
    if (!nl) { out.warnings.push("noNL"); return out; }
    const usable = backPanel(cab, settings, { back: tBack, sideL: 18, sideR: 18, top: 18, bottom: 18 }).usable;
    if (nl > usable - (settings.drawerClearance ?? 10)) out.warnings.push("nlTooDeep");
    const done = () => {
      const fits = out.parts.filter((p) => p.length > 0 && p.width > 0);
      if (fits.length < out.parts.length) out.warnings.push("boxTooSmall");
      out.parts = fits;
      return out;
    };
    const LW = innerWidth;
    if (sys.kind === "metal") {
      const backH = sys.backH && sys.backH[cab.drawerHeight];
      out.parts.push({ name: "Drawer bottom", length: LW - sys.bottomW, width: nl - sys.bottomL, qty: drawers });
      if (backH > 0) out.parts.push({ name: "Drawer back", length: LW - sys.backW, width: backH, qty: drawers });
      else out.warnings.push("noBackHeight");
      return done();
    }
    // wooden drawer box
    const frontH = frontLayout(cab, settings).drawerH;
    const boxH = Number(cab.drawerBoxHeight) > 0 ? Number(cab.drawerBoxHeight) : Math.max(60, Math.round(frontH - 40));
    const inside = LW - sys.insideW;
    const len = nl - (Number(sys.lengthDeduct) || 0);
    const t = Number(sys.sideT) || 16;
    out.parts.push({ name: "Drawer side", length: len, width: boxH, qty: 2 * drawers });
    out.parts.push({ name: "Drawer front/back", length: inside, width: boxH - sys.recess - t, qty: 2 * drawers });
    out.parts.push({ name: "Drawer bottom", length: inside, width: len - 2 * t, qty: drawers });
    return done();
  }

  function cabinetHardware(cab, settings, materials) {
    const { legs } = cabinetHeights(cab);
    const W = Number(cab.width) || 0;
    const doors = doorCount(cab);
    const drawers = Number(cab.drawers) || 0;
    const bed = cab.type === "bed" ? bedGeometry(cab, 18, 18, 18) : null;
    const store = bed && bed.storage && bed.storage.fits ? bed.storage : null;
    const fronts = doors + drawers;
    const legCount = legCountOf(cab, legs);
    const footType = legs > 0 ? cab.footType || "fixed" : "none";
    const adjustable = footType === "adjustable" || footType === "plinth";
    const handleType = handleTypeOf(cab);
    const holesPerHandle = handleType === "bar" ? 2 : handleType === "knob" ? 1 : 0;
    const handles = holesPerHandle ? fronts : 0;
    const t = Number(settings.carcassThickness) || 18;
    const { bays } = compartments(cab, t, t, t);
    const kind = doorKind(cab);
    const tr = roleThickness(cab, settings, materials);
    const hingedDoors = kind === "sliding" || kind === "lift" ? 0 : doors;
    const doorH = kind === "inset" ? doorFronts(cab, settings, tr)[0].h : frontLayout(cab, settings).doorH;
    const perDoor = hingesPerDoor(doorH);
    const push = pushToOpen(cab);
    const lift = kind === "lift" ? liftChoice(cab, settings, tr) : null;
    return {
      legs: legCount,
      legHeight: legs,
      footType,
      legMin: adjustable ? Number(cab.legMin) || 0 : 0,
      legMax: adjustable ? Number(cab.legMax) || 0 : 0,
      legLoad: legCount ? Number(cab.legLoad) || 0 : 0,
      plinthLength: footType === "plinth" ? W : 0,
      hinges: hingedDoors * perDoor,
      hingesInset: kind === "inset" ? hingedDoors * perDoor : 0,
      hingesUnsprung: push ? hingedDoors * perDoor : 0,
      tipOnShort: push && !tipOnLong(kind, doorH) ? doors : 0,
      tipOnLong: push && tipOnLong(kind, doorH) ? doors : 0,
      tipOnPlates: push && kind === "inset" ? doors : 0, // no board edge behind an inset door: adapter plate on the inside
      tipOnDrawers: push ? drawers : 0,
      slidingSets: kind === "sliding" ? 1 : 0,
      slidingDoors: kind === "sliding" ? doors : 0,
      slidingTrack: kind === "sliding" ? W : 0,
      lifts: lift ? 1 : 0,
      liftSet: lift ? lift.set : "",
      liftKg: lift ? Math.round(lift.kg * 10) / 10 : 0,
      liftFactor: lift ? lift.factor : 0,
      hingesHalf: halfOverlayDoors(cab).length * perDoor,
      handles,
      handleType,
      handleSpacing: handleType === "bar" ? Number(cab.handleSpacing) || 128 : 0,
      handleHoles: handles * holesPerHandle,
      runnerPairs: drawers,
      drawerSystem: drawers && cab.drawerSystem && cab.drawerSystem !== "none" ? cab.drawerSystem : "",
      drawerHeight: cab.drawerHeight || "",
      // every compartment has its own shelves
      shelfPins: TABLE_TYPES.includes(cab.type) ? 0 : 4 * (Number(cab.shelves) || 0) * bays.length,
      // screws or dowels of the carcass joints: one per hole in a board face
      connectors: JOINTS[settings.joint] ? drillPlan(cab, settings, materials || []).parts.reduce((s, p) => s + p.holes.filter((q) => q.kind === "joint").length, 0) : 0,
      connectorType: JOINTS[settings.joint] ? settings.joint : "",
      // wardrobe hanging rails (inner width − 2 mm), bought table legs / U-frames
      rails: cab.type === "wardrobe" ? Math.max(0, Number(cab.rails) || 0) : 0,
      // with dividers the rails go into the widest compartment
      railLength: cab.type === "wardrobe" ? Math.max(0, Math.max(...bays.map((b) => b.w)) - 2) : 0,
      tableLegs: TABLE_TYPES.includes(cab.type) && (cab.legType === "metal" || cab.legType === "wood") ? 4 : 0,
      // bed: one connector set per corner, bought feet under the centre beam, slatted bases
      bedFittings: bed ? 4 : 0,
      bedFeet: bed && bed.beam ? 2 : 0,
      bedFootHeight: bed && bed.beam ? bed.beamY : 0,
      casters: store && store.kind === "drawers" ? 4 * store.count : 0,
      bedLifts: store && store.kind === "box" ? store.count : 0,
      slatBases: bed ? bed.bases : 0,
      slatBaseW: bed ? bed.baseW : 0,
      slatBaseL: bed ? bed.baseL : 0,
      tableFrames: TABLE_TYPES.includes(cab.type) && cab.legType === "frame" ? 2 : 0,
      tableLegType: TABLE_TYPES.includes(cab.type) ? cab.legType || "panel" : "",
      tableLegHeight: TABLE_TYPES.includes(cab.type) ? Math.max(0, (Number(cab.height) || 0) - 18) : 0,
    };
  }

  /** Blum TIP-ON 956: short (10 x 50 mm) for overlay fronts up to 1300 mm, long (10 x 76 mm) above that and for all inset doors. */
  const tipOnLong = (kind, doorHeight) => kind === "inset" || doorHeight > 1300;

  // stable keys for translating generated part names in the UI
  const PART_KEYS = {
    Side: "side", "Left side": "sideL", "Right side": "sideR", Worktop: "worktop", Bottom: "bottom", "Top rail": "topRail", Top: "top", Divider: "divider",
    "Fixed shelf": "fixedShelf", Shelf: "shelf", Back: "back", Door: "door",
    "Drawer front": "drawerFront", "Drawer bottom": "drawerBottom", "Drawer back": "drawerBack",
    "Blind panel": "blindPanel", "Bottom (leg)": "bottomLeg", "Top rail (leg)": "topRailLeg", "Shelf (leg)": "shelfLeg", "Back (leg)": "backLeg",
    "Drawer side": "drawerSide", "Drawer front/back": "drawerInner",
    Tabletop: "tabletop", Leg: "leg", "Left leg": "legL", "Right leg": "legR", Rail: "rail", "Modesty panel": "modesty", "Lower shelf": "lowerShelf",
    Plinth: "plinth",
    Headboard: "bedHead", Footboard: "bedFoot", "Side board": "bedSide", "Left side board": "bedSideL", "Right side board": "bedSideR",
    "Slat support": "bedStrip", "Centre beam": "bedBeam",
    "Bed drawer front": "bedDrwFront", "Bed drawer side": "bedDrwSide", "Bed drawer end": "bedDrwEnd", "Bed drawer bottom": "bedDrwBottom",
    "Storage side": "bedBoxSide", "Storage end": "bedBoxEnd", "Storage bottom": "bedBoxBottom",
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
  const FLOOR_TYPES = ["base", "drawer", "sink", "cornerBlind", "cornerL"];

  /** Front edge of the shelves behind the front edge of the carcass, mm. */
  const shelfSetback = (cab, t) => 20 + (doorKind(cab) === "inset" ? t.front : 0);

  /** Board and edge band id per role, with fallbacks for cabinets saved before roles existed. */
  function cabinetRoles(cab) {
    const materials = { ...ROLE_DEFAULTS, ...(cab.materials || {}) };
    const edges = { ...EDGE_DEFAULTS, ...(cab.edges || {}) };
    // bottom and top were one role ("body") before: older cabinets keep following it
    for (const r of ["bottom", "top"]) {
      if (!(cab.materials || {})[r]) materials[r] = materials.body;
      if (!(cab.edges || {})[r]) edges[r] = edges.body;
    }
    return { materials, edges };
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

    if (TABLE_TYPES.includes(cab.type)) return tableParts();
    if (cab.type === "bed") return bedParts();
    if (mat.sideL === mat.sideR && eb.sideL === eb.sideR) {
      add("Side", H, D, 2, "sideL", BAND_FRONT, true);
    } else {
      add("Left side", H, D, 1, "sideL", BAND_FRONT, true);
      add("Right side", H, D, 1, "sideR", BAND_FRONT, true);
    }
    if (cab.type === "cornerL") return cornerLParts();
    add("Bottom", inner, D, 1, "bottom", BAND_FRONT, true);
    if (FLOOR_TYPES.includes(cab.type)) {
      // sink bases keep the rails, the sink cut-out is in the worktop only
      add("Top rail", inner, 100, 2, "top", BAND_FRONT, true);
    } else {
      add("Top", inner, D, 1, "top", BAND_FRONT, true);
    }
    const front = frontLayout(cab, settings);
    const t = roleThickness(cab, settings, materials);
    const back = backPanel(cab, settings, t);
    // shelves: 20 mm behind the front edge, or behind an inset door; they end at the back panel
    const shelfD = back.usable - shelfSetback(cab, t);
    const { dividers, bays } = compartments(cab, thick(mat.sideL), thick(mat.sideR), thick(mat.bottom));
    const span = dividerSpan(front, H, thick(mat.top), thick(mat.bottom), thick(mat.shelf));
    add("Divider", span.bottom - span.top, back.usable, dividers.length, "bottom", BAND_FRONT, true);
    // equal compartments share one line in the parts list
    const widths = [];
    for (const { w } of bays) {
      const last = widths[widths.length - 1];
      if (last && Math.abs(last.w - w) < 0.05) last.n += 1;
      else widths.push({ w, n: 1 });
    }
    // the shelf between doors and drawers spans the carcass, the others one compartment each
    let fixed = fixedShelfCount(cab, front.split);
    if (dividers.length) {
      if (front.split) { add("Fixed shelf", inner, shelfD, 1, "shelf", BAND_FRONT, true); fixed -= 1; }
      for (const { w, n } of widths) add("Fixed shelf", w, shelfD, fixed * n, "shelf", BAND_FRONT, true);
    } else add("Fixed shelf", inner, shelfD, fixed, "shelf", BAND_FRONT, true);
    // loose shelves: 2 mm play, set back 20 mm from the front edge
    for (const { w, n } of widths) add("Shelf", w - 2, shelfD, (Number(cab.shelves) || 0) * n, "shelf", BAND_FRONT, true);
    if (back.groove) add("Back", inner + 2 * back.depth - 2, H - t.top - t.bottom + 2 * back.depth - 2, 1, "back", BAND_NONE, false);
    else add("Back", W - 4, H - 4, 1, "back", BAND_NONE, false);

    const drawers = Number(cab.drawers) || 0;
    if (cab.type === "cornerBlind") {
      // one door at the open end; the blind part behind the next run gets a plain panel
      const blind = Number(cab.blind) || D + 40;
      add("Door", H - gap, W - blind - gap, 1, "front", BAND_ALL, true);
      add("Blind panel", H - gap, blind - gap, 1, "body", BAND_NONE, true);
    } else {
      // doors of one size share a line, in order from the left
      const sizes = [];
      for (const { w, h } of doorFronts(cab, settings, t)) {
        const last = sizes[sizes.length - 1];
        if (last && Math.abs(last.w - w) < 0.05) last.n += 1;
        else sizes.push({ w, h, n: 1 });
      }
      for (const { w, h, n } of sizes) add("Door", h, w, n, "front", BAND_ALL, true);
    }
    if (drawers > 0) {
      // length runs along the grain; cabinets saved before this setting existed keep the horizontal grain
      const fh = front.drawerH;
      if (cab.drawerGrain === "v") {
        add("Drawer front", fh, W - gap, drawers, "front", BAND_ALL, true);
        // continuous grain: the fronts of one cabinet are cut from one strip
        const last = parts[parts.length - 1];
        if (cab.drawerFlow && drawers > 1 && last && last.partKey === "drawerFront") last.flow = true;
      }
      else add("Drawer front", W - gap, fh, drawers, "front", BAND_ALL, true);
    }
    // drawer boxes (Blum) on the chosen drawer board
    const box = drawerBoxParts(cab, inner, settings, t.back);
    for (const bp of box.parts) {
      add(bp.name, bp.length, bp.width, bp.qty, "drawer", bp.name === "Drawer side" || bp.name === "Drawer front/back" ? BAND_FRONT : BAND_NONE, false);
    }
    // worktop per floor cabinet: cabinet width, 40 mm front overhang, front edge banded
    if (cab.worktop && FLOOR_TYPES.includes(cab.type) && !settings.worktopRun) {
      add("Worktop", W, D + 40, 1, "worktop", BAND_FRONT, true);
    }
    // plinth cover panel on the front legs (front board, long edge banded)
    const legs = cabinetHeights(cab).legs;
    if (cab.footType === "plinth" && legs > 0) add("Plinth", W, plinthHeightOf(cab, legs), 1, "front", BAND_FRONT, true);
    return parts;

    /**
     * L-corner (W × W, both legs W long, depth D): bottom, rails and shelves
     * as two rectangles each, two backs on the wall sides, two doors of
     * (W − D − gap) on the inner fronts (bi-fold).
     */
    function cornerLParts() {
      const tL = thick(mat.sideL);
      add("Bottom", W - tL, D, 1, "bottom", BAND_FRONT, true);
      add("Bottom (leg)", W - D - tL, D, 1, "bottom", BAND_FRONT, true);
      add("Top rail", W - tL, 100, 1, "top", BAND_FRONT, true);
      add("Top rail (leg)", W - D - tL, 100, 1, "top", BAND_FRONT, true);
      const sh = Number(cab.shelves) || 0;
      add("Shelf", W - tL - 2, D - 20, sh, "shelf", BAND_FRONT, true);
      add("Shelf (leg)", W - D - tL - 2, D - 20, sh, "shelf", BAND_FRONT, true);
      add("Back", W - 4, H - 4, 1, "back", BAND_NONE, false);
      add("Back (leg)", W - 7, H - 4, 1, "back", BAND_NONE, false);
      add("Door", H - gap, W - D - gap, 2, "front", BAND_ALL, true);
      if (cab.worktop && !settings.worktopRun) add("Worktop", W, D + 40, 2, "worktop", BAND_FRONT, true);
      return parts;
    }

    /** Bed frame, see bedGeometry. Ends on the "front" board, sides on their own, strips and beam on "body". */
    function bedParts() {
      const b = bedGeometry(cab, thick(mat.sideL), thick(mat.sideR), thick(mat.front), thick(mat.body));
      add("Headboard", b.outW, b.head, 1, "front", BAND_ALL, true);
      add("Footboard", b.outW, b.top, 1, "front", BAND_ALL, true);
      const long = { L1: true, L2: true, W1: false, W2: false };
      if (mat.sideL === mat.sideR && eb.sideL === eb.sideR) add("Side board", b.inL, b.sideH, 2, "sideL", long, true);
      else {
        add("Left side board", b.inL, b.sideH, 1, "sideL", long, true);
        add("Right side board", b.inL, b.sideH, 1, "sideR", long, true);
      }
      add("Slat support", b.inL, b.strip, 4, "body", BAND_NONE, true);
      if (b.beam) add("Centre beam", b.inL, b.beamH, 2, "body", BAND_NONE, true);
      const st = b.storage && b.storage.fits ? b.storage : null;
      const tb = thick(mat.body);
      if (st && st.kind === "drawers") {
        add("Bed drawer front", st.frontL, st.frontH, st.count, "front", BAND_ALL, true);
        add("Bed drawer side", st.depth, st.boxH, 2 * st.count, "body", BAND_FRONT, true);
        add("Bed drawer end", st.boxL - 2 * tb, st.boxH, 2 * st.count, "body", BAND_FRONT, true);
        add("Bed drawer bottom", st.boxL, st.depth, st.count, "body", BAND_NONE, false);
      }
      if (st && st.kind === "box") {
        add("Storage side", st.length, st.height - tb, 2 * st.count, "body", BAND_FRONT, true);
        add("Storage end", st.width - 2 * tb, st.height - tb, 2 * st.count, "body", BAND_FRONT, true);
        add("Storage bottom", st.length, st.width, st.count, "body", BAND_NONE, false);
      }
      return parts;
    }

    /**
     * Table: top on the "front" board (all edges banded). Panel legs: two
     * side panels inset 50 mm from the ends and 50 mm front/back, joined by
     * a rail (dining, 100 mm), a modesty panel (desk, 400 mm) or a lower
     * shelf (coffee table). Bought legs/frames: only the top is cut.
     */
    function tableParts() {
      const Ht = Number(cab.height) || 0; // total table height
      const tTop = thick(mat.front);
      add("Tabletop", W, D, 1, "front", BAND_ALL, true);
      if ((cab.legType || "panel") !== "panel") return parts;
      const legH = Ht - tTop;
      const legD = D - 100;
      if (mat.sideL === mat.sideR) add("Leg", legH, legD, 2, "sideL", BAND_ALL, true);
      else {
        add("Left leg", legH, legD, 1, "sideL", BAND_ALL, true);
        add("Right leg", legH, legD, 1, "sideR", BAND_ALL, true);
      }
      const span = W - 100 - thick(mat.sideL) - thick(mat.sideR);
      if (cab.type === "diningTable") add("Rail", span, 100, 1, "body", BAND_FRONT, true);
      else if (cab.type === "desk") add("Modesty panel", span, 400, 1, "body", BAND_FRONT, true);
      else add("Lower shelf", span, legD, 1, "body", BAND_FRONT, true);
      return parts;
    }
  }

  // ------------------------------------------------------------ drilling plan

  /**
   * Blum cabinet profile screw positions, mm from the front edge of the
   * cabinet side, per nominal length (read from the Blum planning PDFs:
   * TANDEMBOX antaro cme108331 p42 profile 578M, LEGRABOX cme172774 p74
   * profile 750). 19 mm may be replaced by a chipboard screw.
   */
  const RUNNER_SCREWS = {
    tandembox: [
      [270, [19, 37, 133]], [300, [19, 37, 133, 165]], [350, [19, 37, 133, 165]],
      [400, [19, 37, 165, 229]], [450, [19, 37, 165, 261]], [500, [19, 37, 261, 293]],
      [550, [19, 37, 261, 293]], [600, [19, 37, 261, 293]], [650, [19, 37, 261, 293]],
    ],
    legrabox: [
      [270, [19, 37, 69, 197]], [300, [19, 37, 69, 229, 261]], [350, [19, 37, 69, 229, 261]],
      [400, [19, 37, 69, 243, 261, 293]], [450, [19, 37, 69, 243, 261, 293]], [500, [19, 37, 69, 243, 261, 293]],
      [550, [19, 37, 69, 243, 261, 293, 357]], [600, [19, 37, 69, 243, 261, 293, 357]], [650, [19, 37, 69, 243, 261, 293, 357]],
    ],
  };

  function runnerScrews(system, nl) {
    const rows = RUNNER_SCREWS[system];
    if (!rows || !nl) return [];
    let best = null;
    for (const [n, xs] of rows) if (n <= nl) best = xs;
    return best || [];
  }

  /**
   * Carcass joints (settings.joint), a board edge against a board face.
   * confirmat 7 × 50: Ø7 through the face board, Ø5 pilot in the edge for the rest of the screw + 2 mm.
   * dowel 8 × 30: 12 mm in the face, 18 mm + 2 mm for glue in the edge.
   * minifix (Häfele Minifix 15, bolt with 11 mm thread for Ø5, B = 24 mm): Ø5 × 12 in the face,
   * Ø8 in the edge as far as the centre of the Ø15 housing, which sits on the inside face.
   * axis: middle of the edge hole from the inside face of the board.
   */
  const JOINTS = {
    confirmat: { face: () => ({ d: 7, through: true }), edge: (t) => ({ d: 5, depth: Math.round(50 - t + 2) }), axis: (t) => t / 2 },
    dowel: { face: () => ({ d: 8, depth: 12 }), edge: () => ({ d: 8, depth: 20 }), axis: (t) => t / 2 },
    minifix: { face: () => ({ d: 5, depth: 12 }), edge: () => ({ d: 8, depth: MINIFIX_B }), axis: (t) => minifixHousing(t).a, cam: (t) => ({ d: 15, depth: minifixHousing(t).depth }) },
  };
  const MINIFIX_B = 24;
  /** Minifix 15 housings: board thickness from, drilling depth, bolt axis A from the face of the housing (Häfele). */
  const MINIFIX = [[12, 9.5, 6], [13, 11, 6.5], [15, 12, 7.5], [16, 12.5, 8], [18, 13.5, 9], [19, 14, 9.5], [23, 16.5, 11.5], [26, 18, 13], [29, 19.5, 14.5]];
  function minifixHousing(t) {
    const [from, depth, a] = MINIFIX.filter(([min]) => min <= t).pop() || MINIFIX[0];
    return { from, depth, a };
  }

  /** Joint positions along a board edge: 37 mm from both ends, at most 240 mm apart; narrow rails 25 mm from the ends. */
  function jointPositions(len) {
    const inset = len >= 150 ? 37 : 25;
    const n = Math.max(1, Math.ceil((len - 2 * inset) / 240));
    return Array.from({ length: n + 1 }, (_, i) => Math.round((inset + ((len - 2 * inset) * i) / n) * 10) / 10);
  }

  /** Least centre distance of a shelf pin and a hinge plate hole (Ø5 both): 5 mm of board stays between them. */
  const PIN_PLATE_MIN = 10;

  /**
   * Hinge centre positions from the top of a door: offset from both ends, extra hinges evenly between.
   * grid: hinges a multiple of 32 mm apart (System 32). The offset becomes the nearest
   * one that is equal at both ends (at most 8 mm away), so the door stays reversible.
   */
  function hingePositions(doorHeight, count, offset, grid = false) {
    if (grid && count > 1) {
      const span = 32 * Math.round((doorHeight - 2 * (Number(offset) || 100)) / 32);
      if (span >= 64 * (count - 1)) {
        const first = (doorHeight - span) / 2;
        return Array.from({ length: count }, (_, i) => Math.round((first + 32 * Math.round((span * i) / (count - 1) / 32)) * 10) / 10);
      }
    }
    const off = Math.min(Number(offset) || 100, doorHeight / 2 - 20);
    if (count <= 1) return [off];
    const out = [];
    for (let i = 0; i < count; i++) out.push(Math.round((off + ((doorHeight - 2 * off) * i) / (count - 1)) * 10) / 10);
    return out;
  }

  /**
   * Handle holes on a door of w x h: `edge` from the opening edge, `along` from the top edge
   * (wall units: from the bottom edge). On a lift-up flap `edge` is x from the left.
   * The set position is kept while the holes stay at least 8 mm inside the far edges, else they
   * move in to 15 mm, or centre on a short door (moved). A bar longer than the door is turned
   * the other way (turned); when it fits neither way, or is wider than a flap, no hole is
   * drilled (fits = false).
   */
  function doorHandleHoles(c, w, h, set, flap) {
    const KEEP = 8;
    const given = (v) => v !== undefined && v !== null && v !== "" && Number.isFinite(Number(v));
    const type = c.handleType || "none";
    const none = { vertical: false, fits: true, moved: false, turned: false, holes: [] };
    if (type === "none") return none;
    const bar = type === "bar";
    const sp = bar ? Number(c.handleSpacing) || 128 : 0;
    const top = given(c.handleTop) ? Number(c.handleTop) : Number(set.handleFromTop) || 60;
    const side = given(c.handleSide) ? Number(c.handleSide) : Number(set.handleInset) || 35;
    let moved = false;
    // start of a span of `len` on a side of `size`
    const inside = (v, len, size) => {
      if (v <= size - KEEP - len + 0.05) return v;
      moved = true;
      return size - len - Math.min(15, (size - len) / 2);
    };
    if (flap) {
      // a flap is pulled in the middle of its lower edge
      if (bar && sp > w - 2 * KEEP) return { ...none, fits: false };
      let along = h - Math.max(15, top);
      if (along < KEEP) { along = Math.min(15, h / 2); moved = true; }
      const holes = (bar ? [-sp / 2, sp / 2] : [0]).map((d) => ({ edge: w / 2 + d, along }));
      return { ...none, moved, holes };
    }
    let vertical = (c.handleOrient || "v") === "v";
    let turned = false;
    if (bar && sp > (vertical ? h : w) - 2 * KEEP) {
      if (sp > (vertical ? w : h) - 2 * KEEP) return { ...none, fits: false };
      vertical = !vertical;
      turned = true;
    }
    const lenAlong = bar && vertical ? sp : 0;
    const lenEdge = bar && !vertical ? sp : 0;
    const along = inside(top, lenAlong, h);
    const edge = inside(side, lenEdge, w);
    const holes = [{ edge, along }];
    if (bar) holes.push({ edge: edge + lenEdge, along: along + lenAlong });
    return { vertical, fits: true, moved, turned, holes };
  }

  /**
   * Handle holes on a drawer front of w x h, seen from the front (x from the left, y from the top edge).
   * Own drawer settings, each falls back when empty:
   *   drawerHandleOrient "v" | "h"  -> handleOrient (none saved: horizontal)
   *   drawerHandleTop    mm         -> horizontal and knob 45, vertical handleTop
   *   drawerHandleAlign  "center" | "left" | "right" -> center
   *   drawerHandleSide   mm from that side to the nearest hole -> handleSide
   * Holes stay at least 15 mm inside the front (moved = true when a value had to change).
   * A vertical bar longer than the front (spacing > h - 30) becomes horizontal: fits = false.
   * A horizontal bar longer than the front (spacing > w - 30) is centred: wide = true.
   */
  function drawerHandleHoles(c, w, h, fromTop) {
    const M = 15;
    const given = (v) => v !== undefined && v !== null && v !== "" && Number.isFinite(Number(v));
    const type = c.handleType || "none";
    if (type === "none") return { vertical: false, fits: true, moved: false, wide: false, holes: [] };
    const bar = type === "bar";
    const sp = bar ? Number(c.handleSpacing) || 128 : 0;
    const wantV = bar && (c.drawerHandleOrient || c.handleOrient) === "v";
    const fits = !(wantV && sp > h - 2 * M);
    const vertical = wantV && fits;
    const lenX = vertical ? 0 : sp;
    const lenY = vertical ? sp : 0;
    let moved = false;
    const clamp = (v, max) => {
      const r = Math.max(M, Math.min(max, v));
      if (Math.abs(r - v) > 0.05) moved = true;
      return r;
    };
    let y;
    if (given(c.drawerHandleTop)) y = clamp(Number(c.drawerHandleTop), h - M - lenY);
    else if (vertical) {
      const top = given(c.handleTop) ? Number(c.handleTop) : fromTop;
      y = top + sp <= h - M ? top : (h - sp) / 2;
    } else y = Math.min(45, h / 2);
    const wide = lenX > w - 2 * M;
    const align = wide ? "center" : c.drawerHandleAlign || "center";
    let x = (w - lenX) / 2;
    if (align === "left" || align === "right") {
      const side = clamp(given(c.drawerHandleSide) ? Number(c.drawerHandleSide) : given(c.handleSide) ? Number(c.handleSide) : 35, w - M - lenX);
      x = align === "left" ? side : w - side - lenX;
    }
    const holes = bar ? [{ x, y }, { x: x + lenX, y: y + lenY }] : [{ x, y }];
    return { vertical, fits, moved, wide, holes };
  }

  /**
   * Drilling plan of one cabinet. Coordinates per part in mm, seen from the
   * inside face: sides x = from the front edge, y = from the top; fronts
   * x = from the left edge, y = from the top. Hole kinds: cup (Ø35 hinge
   * cup), plate (hinge mounting plate 37/32), pin (shelf pin), handle
   * (through), runner (Blum cabinet profile screw), front (Blum front
   * fixing), lift (AVENTOS HK top), tip (TIP-ON, drilled into the front edge),
   * cam (Minifix housing). Values marked check:true are app assumptions, not
   * Blum data. Parts may also have grooves: [{ x, y, w, h, depth }].
   */
  function drillPlan(cabinet, settings, materials) {
    const cab = { ...cabinet, handleType: handleTypeOf(cabinet) };
    const d = {
      hingeOffset: Number(settings.hingeOffset) || 100,
      hingeBoring: Number(settings.hingeBoring) || 5,
      handleInset: Number(settings.handleInset) || 35,
      handleFromTop: Number(settings.handleFromTop) || 60,
      runnerHoleHeight: Number(settings.runnerHoleHeight) || 33,
    };
    const byId = {};
    for (const m of materials || []) byId[m.id] = m;
    const { materials: mat } = cabinetRoles(cab);
    const fallback = Number(settings.carcassThickness) || 18;
    const thick = (id) => (byId[id] && Number(byId[id].thickness) > 0 ? Number(byId[id].thickness) : fallback);
    const gap = Number(settings.frontGap) || 3;
    const W = Number(cab.width) || 0;
    const D = Number(cab.depth) || 0;
    const H = cabinetHeights(cab).carcass;
    const tbBottom = thick(mat.bottom);
    const tbTop = thick(mat.top);
    const doors = doorCount(cab);
    const drawers = Number(cab.drawers) || 0;
    const parts = [];
    const sideL = { key: "sideL", name: "Left side", w: D, h: H, holes: [] };
    // mirror: seen from inside, the front edge of the right side is on the right (x stays measured from it)
    const sideR = { key: "sideR", name: "Right side", w: D, h: H, holes: [], mirror: true };

    // doors: Blum CLIP top cup Ø35 × 13 at boring distance from the hinge edge, plate 37/32 on the side
    const fl = frontLayout(cab, settings);
    const t = roleThickness(cab, settings, materials);
    const kind = doorKind(cab);
    const back = backPanel(cab, settings, t);
    const fronts = hingedFronts(cab, settings, t);
    const hinges = fronts.length > 0 && kind !== "sliding" && kind !== "lift";
    const doorH = fronts.length ? fronts[0].h : fl.doorH;
    const doorTop = fronts.length ? fronts[0].y : fl.doorTop;
    const hy = hinges ? hingePositions(doorH, hingesPerDoor(doorH), d.hingeOffset, Boolean(cab.hingeGrid)) : [];
    // one face of a side or divider per side of each compartment
    const { dividers, bays } = compartments(cab, thick(mat.sideL), thick(mat.sideR), thick(mat.bottom));
    const span = dividerSpan(fl, H, tbTop, tbBottom, thick(mat.shelf));
    const dividerFaces = dividers.map((_, i) => {
      const face = (key, name, mirror) => ({ key, copy: i + 1, name, w: back.usable, h: Math.round((span.bottom - span.top) * 10) / 10, holes: [], mirror });
      // seen from the compartment: its left face has the front edge on the right, like the right side
      return { left: face("dividerL", "Divider, left face", true), right: face("dividerR", "Divider, right face", false) };
    });
    const faces = bays.map((_, b) => ({
      left: b === 0 ? sideL : dividerFaces[b - 1].right,
      right: b === bays.length - 1 ? sideR : dividerFaces[b].left,
    }));
    const bayOf = (i) => (bays.length > 1 ? Math.floor(i / 2) : 0);
    const hinged = new Set();
    if (hinges) for (let i = 0; i < doors; i++) hinged.add(faces[bayOf(i)][hingeLeft(i, doors) ? "left" : "right"]);
    // y of a hole on a face, from the top of that board
    const yOn = (face, y) => (face === sideL || face === sideR ? y : Math.round((y - span.top) * 10) / 10);
    const plateYs = hy.flatMap((y) => [y + doorTop - 16, y + doorTop + 16]);
    // inset doors: the plates move back by the front thickness + 1.5 mm (Blum catalogue 2024/25 p. 77)
    const frontX = kind === "inset" ? Math.round((37 + t.front + 1.5) * 10) / 10 : 37;
    // boring distance: free with overlay doors, set by the gap with inset ones (gap = 7 - TB, 3 mm plate: 10 - TB)
    const boring = kind === "inset" ? Math.min(7, Math.max(3, Math.round((gap > 4 ? 10 : 7) - gap))) : d.hingeBoring;

    // shelf pins: System 32 rows, 37 mm from front and back, Ø5 × 13
    if ((Number(cab.shelves) || 0) > 0) {
      // doors over (or under) drawers: loose shelves only behind the doors
      const half = thick(mat.shelf) / 2;
      const from = fl.doorZoneTop > 0 ? fl.doorZoneTop + half + 64 : tbBottom + 64;
      const to = fl.doorZoneBottom < H ? fl.doorZoneBottom - half - 64 : H - tbTop - 64;
      // hinges on the grid: the pins share the row of the mounting plates
      const start = cab.hingeGrid && plateYs.length ? from + ((((plateYs[0] - from) % 32) + 32) % 32) : from;
      for (let y = start; y <= to + 0.01; y += 32) {
        // the lift mechanism needs 173 mm below the top panel: no shelf there
        if (kind === "lift" && y < tbTop + LIFT.minInnerH) continue;
        const near = Math.min(Infinity, ...plateYs.map((q) => Math.abs(q - y)));
        // too close to a plate hole: no shelf can sit at this height, so leave out all its pins on both sides
        if (near > 0.05 && near < PIN_PLATE_MIN) continue;
        for (const side of faces.flatMap((f) => [f.left, f.right])) {
          // shared hole: the plate brings it, do not drill it twice
          const plated = near <= 0.05 && hinged.has(side);
          if (!plated) side.holes.push({ kind: "pin", x: frontX, y: yOn(side, y), d: 5, depth: 13 });
          side.holes.push({ kind: "pin", x: Math.round((back.usable - 37) * 10) / 10, y: yOn(side, y), d: 5, depth: 13 });
        }
      }
    }
    for (let i = 0; i < fronts.length; i++) {
      const left = hingeLeft(i, doors);
      const doorW = fronts[i].w;
      const door = { key: "door", copy: i + 1, name: "Door", w: doorW, h: doorH, holes: [] };
      const cx = boring + 17.5;
      for (const y of hy) door.holes.push({ kind: "cup", x: left ? cx : doorW - cx, y, d: 35, depth: 13 });
      if (kind === "lift") {
        // front fixing brackets: 12.5 mm inside the carcass side, 62 mm below the underside of the top panel
        const y0 = tbTop - doorTop + LIFT.frontY;
        for (const x of [t.sideL - fronts[i].x + LIFT.frontX, doorW - (t.sideR - fronts[i].x + LIFT.frontX)]) for (let k = 0; k < 4; k++) {
          door.holes.push({ kind: "lift", x, y: y0 + 32 * k, d: 2.5, depth: 10, check: true }); // pilot for chipboard screws
        }
      }
      addHandle(door, cab, d, !left, true);
      // built as seen from the front; the plan shows the inside face, so mirror x
      for (const q of door.holes) q.x = Math.round((doorW - q.x) * 10) / 10;
      parts.push(door);
      const side = faces[bayOf(i)][left ? "left" : "right"];
      for (const y of hy) {
        side.holes.push({ kind: "plate", x: frontX, y: yOn(side, y + doorTop - 16), d: 5, depth: 13 });
        side.holes.push({ kind: "plate", x: frontX, y: yOn(side, y + doorTop + 16), d: 5, depth: 13 });
      }
    }
    if (kind === "lift") for (const side of [sideL, sideR]) for (const x of LIFT.sideX) side.holes.push({ kind: "lift", x, y: tbTop + LIFT.sideY, d: 5, depth: 11.5 });

    // drawers: handle on each front; Blum cabinet profile screws on both sides
    if (drawers > 0) {
      const fh = fl.drawerH;
      const box = drawerBoxParts(cab, W - thick(mat.sideL) - thick(mat.sideR), settings, t.back);
      const screws = runnerScrews(cab.drawerSystem, box.nl);
      for (let i = 0; i < drawers; i++) {
        const front = { key: "drawerFront", copy: i + 1, name: "Drawer front", w: W - gap, h: fh, holes: [] };
        addHandle(front, cab, d, false, false);
        parts.push(front);
        // drawer i counted from the top: lower edge of its opening, measured from the top
        const lower = fl.drawerTop + (i + 1) * (fh + gap) - gap;
        const y = Math.round((lower - d.runnerHoleHeight) * 10) / 10;
        for (const side of [sideL, sideR]) for (const x of screws) side.holes.push({ kind: "runner", x, y, d: 5, depth: 13, check: true });
      }
    }

    // holes that meet from both faces of a divider would collide: drill them once, through
    for (const { left, right } of dividerFaces) {
      right.holes = right.holes.filter((q) => {
        const twin = left.holes.find((p) => Math.abs(p.x - q.x) < 0.05 && Math.abs(p.y - q.y) < 0.05);
        if (!twin) return true;
        if (q.kind === "plate") twin.kind = "plate";
        twin.through = true;
        delete twin.depth;
        return false;
      });
    }
    const boards = carcassBoards();
    carcassJoints();
    if (back.groove) for (const b of [{ ...sideL, front: 0, part: sideL }, { ...sideR, front: 0, part: sideR }, ...boards.filter((q) => q.key !== "fixedShelf").map((q) => ({ ...q, part: q }))]) {
      if (b.front + b.w > back.usable + back.width) b.part.grooves = [{ x: Math.round((back.usable - b.front) * 10) / 10, y: 0, w: back.width, h: b.h, depth: back.depth }];
    }
    if (pushToOpen(cab) && kind !== "inset") tipOn();
    parts.unshift(sideL, sideR, ...dividerFaces.flatMap((f) => [f.left, f.right]), ...boards.map(({ front, y, ...b }) => b));
    return { parts: parts.filter((p) => p.holes.length || p.grooves), settings: d };

    /**
     * TIP-ON in the front edge of the carcass, in the middle of the board. A door that
     * closes on an outer side: in that side at half its height, at least 12 mm beside the
     * holes of the face. Otherwise in the bottom (doors over drawers: in the top), 40 mm
     * from the opening edge; a flap: in the middle of the bottom.
     */
    function tipOn() {
      const long = tipOnLong(kind, doorH);
      const hole = (tb) => ({ kind: "tip", d: 10, depth: long ? 76 : 50, z: tb / 2 });
      const board = fl.doorZoneBottom >= H ? boards.find((b) => b.key === "bottom") : boards.find((b) => b.key === "top" || b.key === "topRail");
      const tb = board.key === "bottom" ? tbBottom : tbTop;
      const across = (x) => board.holes.push({ ...hole(tb), x: 0, y: Math.round((x - t.sideL) * 10) / 10 });
      if (kind === "lift") { across(W / 2); return; }
      fronts.forEach((f, i) => {
        const left = hingeLeft(i, doors);
        const side = left && i === doors - 1 ? sideR : !left && i === 0 ? sideL : null;
        if (!side) { across(left ? f.x + f.w - Math.min(40, f.w / 4) : f.x + Math.min(40, f.w / 4)); return; }
        const mid = f.y + f.h / 2;
        const free = (y) => side.holes.every((q) => q.x > (long ? 76 : 50) + 10 || Math.abs(q.y - y) >= 12);
        let y = mid;
        for (let k = 1; !free(y) && k < 80; k++) y = mid + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 2;
        side.holes.push({ ...hole(side === sideL ? t.sideL : t.sideR), x: 0, y: Math.round(y * 10) / 10 });
      });
    }

    /** Boards between the sides: bottom, top (or rails) and the shelf between doors and drawers; front = front edge behind the carcass front. */
    function carcassBoards() {
      if (cab.type === "cornerL" || cab.type === "bed" || TABLE_TYPES.includes(cab.type)) return [];
      const inner = Math.round((W - thick(mat.sideL) - thick(mat.sideR)) * 10) / 10;
      const axis = (JOINTS[settings.joint] || JOINTS.dowel).axis;
      const ts = thick(mat.shelf);
      // y: height of the joint holes in the sides, measured from the inside face of the board
      const board = (key, copy, front, depth, y, mirror) => ({ key, copy, name: key, w: depth, h: inner, holes: [], mirror, front, y });
      const tops = FLOOR_TYPES.includes(cab.type)
        ? [board("topRail", 1, 0, 100, tbTop - axis(tbTop), true), board("topRail", 2, D - 100, 100, tbTop - axis(tbTop), true)]
        : [board("top", undefined, 0, D, tbTop - axis(tbTop), true)];
      const mid = fl.split ? [board("fixedShelf", 1, 20, back.usable - 20, fl.onTop ? fl.divider + ts / 2 - axis(ts) : fl.divider - ts / 2 + axis(ts), fl.onTop)] : [];
      return [board("bottom", undefined, 0, D, H - tbBottom + axis(tbBottom), false), ...tops, ...mid];
    }

    /**
     * Holes that hold the carcass together: bottom, top (or rails) and the shelf
     * between doors and drawers to the sides, dividers to the boards above and
     * below. Adds the holes to the boards and to the sides.
     * The other fixed shelves are not included: their height is free.
     */
    function carcassJoints() {
      const joint = JOINTS[settings.joint];
      if (!joint || !boards.length) return;
      const r = (v) => Math.round(v * 10) / 10;
      const thickOf = (b) => (b.key === "bottom" ? tbBottom : b.key === "fixedShelf" ? thick(mat.shelf) : tbTop);
      // a groove for the back panel: the joints stay in front of it
      const places = (b) => jointPositions(back.groove ? Math.min(b.w, back.usable - b.front) : b.w);
      /** Hole in the end of a board, with the housing on its inside face. */
      const end = (part, x, y, tb) => {
        part.holes.push({ kind: "edge", x, y, ...joint.edge(tb), z: joint.axis(tb) });
        if (joint.cam) part.holes.push({ kind: "cam", x, y: r(y > 0 ? y - MINIFIX_B : MINIFIX_B), ...joint.cam(tb) });
      };
      for (const b of boards) {
        for (const x of places(b)) {
          for (const [side, y, ts] of [[sideL, 0, thick(mat.sideL)], [sideR, b.h, thick(mat.sideR)]]) {
            side.holes.push({ kind: "joint", x: r(b.front + x), y: r(b.y), ...joint.face(ts) });
            end(b, x, y, thickOf(b));
          }
        }
      }
      // dividers stand between the shelf (or top) and the bottom (or shelf)
      const [bottom, ...rest] = boards;
      const mid = rest.filter((b) => b.key === "fixedShelf");
      const tops = rest.filter((b) => b.key !== "fixedShelf");
      const above = fl.split && fl.onTop ? mid : tops;
      const below = fl.split && !fl.onTop ? mid : [bottom];
      dividers.forEach((dx, i) => {
        const div = dividerFaces[i].left;
        const at = r(dx + joint.axis(tbBottom) - thick(mat.sideL));
        for (const [list, y] of [[above, 0], [below, div.h]]) for (const b of list) for (const x of places(b)) {
          b.holes.push({ kind: "joint", x, y: at, ...joint.face(thickOf(b)) });
          end(div, r(b.front + x), y, tbBottom);
        }
      });
    }

    function addHandle(part, c, set, onLeft, door) {
      const type = c.handleType || "none";
      if (type === "none") return;
      const push = (x, y) => part.holes.push({ kind: "handle", x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, d: 5, through: true });
      if (door) {
        const flap = doorKind(c) === "lift";
        for (const q of doorHandleHoles(c, part.w, part.h, set, flap).holes) {
          push(flap || onLeft ? q.edge : part.w - q.edge, !flap && c.type === "wall" ? part.h - q.along : q.along);
        }
      } else {
        const r = drawerHandleHoles(c, part.w, part.h, set.handleFromTop);
        // the plan shows the inside face: mirror x, keep the holes in reading order
        for (const q of r.holes.map((o) => ({ x: part.w - o.x, y: o.y })).sort((p, q2) => p.x - q2.x || p.y - q2.y)) push(q.x, q.y);
      }
    }
  }

  /** Plain ASCII for DXF R12 text: ő -> o, ț -> t; anything else unknown becomes "_". */
  const dxfText = (v) => String(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/[·–—]/g, "-").replace(/[^\x20-\x7e]/g, "_");

  /**
   * DXF (R12, 1 unit = 1 mm): every part as one closed outline, holes as circles on
   * one layer per hole type and depth. Holes in the board edge are lines along the drill
   * axis on EDGE_ layers: never mill them from the face. Grooves are closed outlines on
   * GROOVE_ layers. Parts stand in one row per cabinet; the row height follows the tallest part.
   * Layer names may not contain a dot in R12: 13.5 is written as 13P5.
   */
  function drillDxf(cabinets) {
    const dim = (v) => String(v).replace(".", "P");
    const layerOf = (h) => `${h.kind === "tip" ? "EDGE_TIP" : h.kind.toUpperCase()}_D${dim(h.d)}_${h.through ? "THROUGH" : dim(h.depth)}`;
    const COLOR = { OUTLINE: 7, LABEL: 8, CUP: 30, PLATE: 4, PIN: 3, HANDLE: 1, RUNNER: 6, JOINT: 2, EDGE: 5, LIFT: 6, CAM: 30, GROOVE: 140 };
    const layers = new Set(["OUTLINE", "LABEL"]);
    const E = [];
    const n = (v) => String(+Number(v).toFixed(2));
    let oy = 0;
    for (const { name, plan } of cabinets) {
      if (!plan.parts.length) continue;
      let ox = 0;
      const rowH = Math.max(...plan.parts.map((p) => p.h));
      oy -= rowH; // rows go down, parts stand on the row's lower line
      for (const p of plan.parts) {
        const outline = (layer, x0, y0, w, h) => {
          E.push("0", "POLYLINE", "8", layer, "66", "1", "10", "0", "20", "0", "30", "0", "70", "1");
          for (const [x, y] of [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]]) E.push("0", "VERTEX", "8", layer, "10", n(ox + x), "20", n(oy + y), "30", "0");
          E.push("0", "SEQEND", "8", layer);
        };
        outline("OUTLINE", 0, 0, p.w, p.h);
        for (const g of p.grooves || []) {
          const layer = `GROOVE_W${dim(g.w)}_${dim(g.depth)}`;
          layers.add(layer);
          outline(layer, p.mirror ? p.w - g.x - g.w : g.x, p.h - g.y - g.h, g.w, g.h);
        }
        const edge = p.key === "door" || p.key === "drawerFront" ? "" : p.mirror ? " (front edge right)" : " (front edge left)";
        const label = dxfText(`${name} - ${p.label || p.name}${edge} - mm`);
        // the text fits over its own part
        const size = Math.max(4, Math.min(18, (p.w + 80) / (label.length * 0.9)));
        E.push("0", "TEXT", "8", "LABEL", "10", n(ox), "20", n(oy + p.h + 20), "30", "0", "40", n(size), "1", label);
        for (const h of p.holes) {
          const layer = layerOf(h);
          layers.add(layer);
          const x = ox + (p.mirror ? p.w - h.x : h.x);
          const y = oy + p.h - h.y; // DXF y grows upwards: flip so the drawing reads like the screen
          if (h.kind === "edge") E.push("0", "LINE", "8", layer, "10", n(x), "20", n(y), "30", "0", "11", n(x), "21", n(h.y > p.h / 2 ? y + h.depth : y - h.depth), "31", "0");
          else if (h.kind === "tip") E.push("0", "LINE", "8", layer, "10", n(x), "20", n(y), "30", "0", "11", n(p.mirror ? x - h.depth : x + h.depth), "21", n(y), "31", "0");
          else E.push("0", "CIRCLE", "8", layer, "10", n(x), "20", n(y), "30", "0", "40", n(h.d / 2));
        }
        ox += p.w + 100;
      }
      oy -= 200;
    }
    const H = ["999", "cutlist drilling plan, units: millimetres", "0", "SECTION", "2", "HEADER", "9", "$ACADVER", "1", "AC1009", "0", "ENDSEC"];
    H.push("0", "SECTION", "2", "TABLES", "0", "TABLE", "2", "LTYPE", "70", "1", "0", "LTYPE", "2", "CONTINUOUS", "70", "0", "3", "Solid line", "72", "65", "73", "0", "40", "0", "0", "ENDTAB");
    H.push("0", "TABLE", "2", "LAYER", "70", String(layers.size));
    for (const l of layers) H.push("0", "LAYER", "2", l, "70", "0", "62", String(COLOR[l.split("_")[0]] || 7), "6", "CONTINUOUS");
    H.push("0", "ENDTAB", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES");
    return [...H, ...E, "0", "ENDSEC", "0", "EOF", ""].join("\r\n");
  }

  return {
    bedGeometry,
    BED_STORAGE,
    doorCount,
    DOOR_TYPES,
    BACK_MOUNTS,
    JOINT_TYPES: Object.keys(JOINTS),
    doorKind,
    doorFronts,
    doorChecks,
    pushToOpen,
    handleTypeOf,
    roleThickness,
    backPanel,
    shelfSetback,
    minifixHousing,
    frontLayout,
    fixedShelfCount,
    hingeLeft,
    compartments,
    halfOverlayDoors,
    dividerSpan,
    drawerHandleHoles,
    doorHandleHoles,
    drillPlan,
    drillDxf,
    jointPositions,
    hingePositions,
    runnerScrews,
    optimize,
    boardTrim,
    expandParts,
    splitCount,
    cutSize,
    edgeLength,
    cabinetParts,
    CATEGORIES,
    TABLE_TYPES,
    LEG_TYPES,
    categoryOf,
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
    FOOT_TYPES,
    HANDLE_DEFAULT,
    LEG_DEFAULT,
    legCountOf,
    legOutOfRange,
    CABINET_DEFAULTS,
  };
});
