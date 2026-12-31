/* Cut planning and furniture building on top of the web app's library. No MCP code here. */
import Cutlist from "../../src/lib.js";
import { BOARDS, SETTINGS, type Board } from "./defaults";

/** Upper bound of pieces in one request, to keep the Worker's CPU time bounded. */
export const MAX_PIECES = 500;

export interface Part {
  name: string;
  length: number;
  width: number;
  qty: number;
  grain?: boolean;
  material?: string;
  [key: string]: unknown;
}

export interface Settings {
  kerf?: number;
  trim?: number;
  minOffcut?: number;
}

export interface Unit {
  type: string;
  name?: string;
  qty?: number;
  width?: number;
  height?: number;
  depth?: number;
  shelves?: number;
  doors?: number;
  drawers?: number;
  leg_height?: number;
  drawer_system?: string;
  leg_type?: string;
  bed_storage?: string;
  worktop?: boolean;
}

export const FURNITURE_TYPES: string[] = Object.keys(Cutlist.CABINET_DEFAULTS);

const round = (n: number, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;

/** Default boards with the caller's changes; unknown ids are added as new boards. */
export function mergeBoards(changes: Array<Partial<Board> & { id: string }> = []): Board[] {
  const boards = BOARDS.map((b) => ({ ...b }));
  for (const change of changes) {
    const found = boards.find((b) => b.id === change.id);
    if (found) Object.assign(found, change);
    else boards.push({ length: 2800, width: 2070, thickness: 18, grain: false, ...change });
  }
  return boards;
}

/** One cutting plan per board that has parts on it. */
export function planBoards(parts: Part[], boards: Board[], settings: Settings, includeLayout: boolean) {
  const merged = { ...SETTINGS, ...settings };
  const byId = new Map(boards.map((b) => [b.id, b]));
  let pieces = 0;
  for (const p of parts) {
    const board = byId.get(p.material ?? "carcass");
    if (!board) throw new Error(`Unknown board "${p.material}". Known boards: ${[...byId.keys()].join(", ")}. Add it in "boards".`);
    // an oversize part is split, so it counts as several pieces
    pieces += p.qty * Math.max(1, Math.ceil(Math.max(p.length, p.width) / Math.max(board.length, board.width)));
  }
  if (pieces > MAX_PIECES) throw new Error(`Too many pieces (${pieces}); the limit is ${MAX_PIECES}. Split the job into several calls.`);

  return boards.flatMap((board) => {
    const mine = parts
      .filter((p) => (p.material ?? "carcass") === board.id)
      .map((p, i) => ({ ...p, id: `${board.id}-${i}` }));
    if (!mine.length) return [];
    const r = Cutlist.optimize(mine, board, merged);
    return [{
      board: board.id,
      board_size: `${board.length} x ${board.width} x ${board.thickness}`,
      sheet_count: r.sheetCount,
      utilization_percent: round(r.utilization * 100),
      unplaced: r.unplaced.map((u: any) => ({ name: u.name, length: u.w, width: u.h })),
      split_to_join: r.split.map((s: any) => ({ name: s.name, pieces: s.pieces })),
      ...(includeLayout
        ? {
            sheets: r.sheets.map((sheet: any, n: number) => ({
              sheet: n + 1,
              pieces: sheet.placed.map((p: any) => ({
                name: p.name, x: round(p.x), y: round(p.y), length: round(p.w), width: round(p.h), rotated: p.rotated,
              })),
              offcuts: sheet.offcuts.map((o: any) => ({ x: round(o.x), y: round(o.y), length: round(o.w), width: round(o.h) })),
            })),
          }
        : {}),
    }];
  });
}

/** A new cabinet as the web app creates it (cabinetDialog + fitForType in src/app.js). */
function makeCabinet(unit: Unit, index: number) {
  const defaults = Cutlist.CABINET_DEFAULTS[unit.type];
  const bareFurniture = Cutlist.TABLE_TYPES.includes(unit.type) || unit.type === "bed";
  const hasHandles = !bareFurniture && defaults.handleType !== "none";
  const hasLegs = !bareFurniture && unit.type !== "wall" && (unit.leg_height ?? defaults.legHeight) > 0;
  const legs = hasLegs
    ? { ...Cutlist.LEG_DEFAULT, ...(unit.leg_height !== undefined ? { legHeight: unit.leg_height } : {}) }
    : { ...Cutlist.LEG_DEFAULT, footType: "none", legHeight: 0 };
  const overrides: Record<string, unknown> = {
    width: unit.width, height: unit.height, depth: unit.depth, shelves: unit.shelves, doors: unit.doors,
    drawers: unit.drawers, drawerSystem: unit.drawer_system, legType: unit.leg_type, bedStorage: unit.bed_storage, worktop: unit.worktop,
  };
  return {
    ...defaults,
    ...Cutlist.HANDLE_DEFAULT,
    ...(hasHandles ? {} : { handleType: "none" }),
    ...legs,
    drawerGrain: "v",
    hingeGrid: true,
    ...Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== undefined)),
    type: unit.type,
    id: `u${index}`,
    name: unit.name || unit.type,
  };
}

/** Parts, hardware, edge banding and cutting plan for a list of furniture units. */
export function buildFurniture(units: Unit[], boards: Board[], settings: Settings, includeLayout: boolean) {
  const merged = { ...SETTINGS, ...settings };
  const parts: Part[] = [];
  const hardware: Array<Record<string, unknown>> = [];
  const warnings: string[] = [];

  units.forEach((unit, index) => {
    const cab = makeCabinet(unit, index);
    const qty = unit.qty ?? 1;
    const own: Part[] = Cutlist.cabinetParts(cab, merged, boards);
    for (const p of own) parts.push({ ...p, qty: p.qty * qty });
    // only the non-zero entries, per single unit
    const hw = Object.fromEntries(Object.entries(Cutlist.cabinetHardware(cab, merged)).filter(([, v]) => v !== 0 && v !== "" && v !== "none"));
    hardware.push({ unit: cab.name, qty, per_unit: hw });

    if (cab.drawers > 0 && cab.drawerSystem !== "none") {
      const t = (id: string) => boards.find((b) => b.id === id)?.thickness ?? merged.carcassThickness;
      const roles = Cutlist.cabinetRoles(cab).materials;
      const box = Cutlist.drawerBoxParts(cab, cab.width - t(roles.sideL) - t(roles.sideR), merged);
      if (box.warnings.includes("noNL")) warnings.push(`${cab.name}: too shallow for any drawer runner length, no drawer boxes generated.`);
      if (box.warnings.includes("noBackHeight")) warnings.push(`${cab.name}: unknown drawer back height, no drawer backs generated.`);
    }
    if (Cutlist.legOutOfRange(cab)) warnings.push(`${cab.name}: leg height is outside the adjustable leg range.`);
    if (cab.type === "bed" && cab.bedStorage !== "none") {
      const t = (id: string) => boards.find((b) => b.id === id)?.thickness ?? merged.carcassThickness;
      const m = Cutlist.cabinetRoles(cab).materials;
      const bed = Cutlist.bedGeometry(cab, t(m.sideL), t(m.sideR), t(m.front), t(m.body));
      if (bed.storage && !bed.storage.fits) warnings.push(`${cab.name}: the bed is too low or narrow for this storage, it was left out.`);
    }
  });

  if (!parts.length) throw new Error("No parts were generated. Check the unit sizes.");

  const banding = new Map<string, number>();
  for (const p of parts) {
    const mm = Cutlist.edgeLength(p);
    const band = String(p.edgeBand ?? "");
    if (mm > 0 && band) banding.set(band, (banding.get(band) ?? 0) + mm);
  }

  return {
    parts: parts.map((p) => ({
      name: p.name, length: p.length, width: p.width, qty: p.qty, board: p.material, grain: p.grain,
      edge_band: p.edgeBand || null,
      banded_edges: Object.entries((p.edges ?? {}) as Record<string, boolean>).filter(([, on]) => on).map(([k]) => k),
    })),
    hardware,
    edge_banding_metres: [...banding].map(([edge_band, mm]) => ({
      edge_band, net: round(mm / 1000, 2), with_waste: round((mm * (1 + merged.edgeWaste / 100)) / 1000, 2),
    })),
    plans: planBoards(parts, boards, settings, includeLayout),
    warnings,
  };
}
