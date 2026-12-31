/* Cut planning and furniture building on top of the web app's library. No MCP code here. */
import Cutlist from "../../src/lib.js";
import Share from "../../src/share.js";
import { BOARDS, SETTINGS, type Board } from "./defaults";

/** The web app that opens the furniture links. */
const APP_URL = "https://cutlist-44l.pages.dev/";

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
  leg_min?: number;
  leg_max?: number;
  height_includes_legs?: boolean;
  drawer_position?: string;
  drawer_part_height?: number;
  handle_type?: string;
  handle_position?: string;
  headboard_height?: number;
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
    pieces += p.qty * Cutlist.splitCount({ w: p.length, h: p.width, grain: p.grain }, board, merged);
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
function makeCabinet(unit: Unit, index: number, settings: Settings) {
  const defaults = Cutlist.CABINET_DEFAULTS[unit.type];
  const bareFurniture = Cutlist.TABLE_TYPES.includes(unit.type) || unit.type === "bed";
  const hasHandles = !bareFurniture && defaults.handleType !== "none";
  const hasLegs = !bareFurniture && unit.type !== "wall" && (unit.leg_height ?? unit.leg_max ?? defaults.legHeight) > 0;
  const legs = hasLegs
    ? { ...Cutlist.LEG_DEFAULT, ...pickLegs(unit) }
    : { ...Cutlist.LEG_DEFAULT, footType: "none", legHeight: 0 };
  const overrides: Record<string, unknown> = {
    width: unit.width, height: unit.height, depth: unit.depth, shelves: unit.shelves, doors: unit.doors,
    drawers: unit.drawers, drawerSystem: unit.drawer_system, legType: unit.leg_type, bedStorage: unit.bed_storage, worktop: unit.worktop,
    drawerPos: unit.drawer_position, drawerZone: unit.drawer_part_height, handleType: hasHandles ? unit.handle_type : undefined,
    bedHead: unit.headboard_height, heightMode: unit.height_includes_legs === undefined ? undefined : unit.height_includes_legs ? "total" : "carcass",
  };
  const cab: Record<string, any> = {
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
  // handles in the middle: of the door height, and of the height of each drawer front
  if (unit.handle_position === "middle" && cab.handleType !== "none") {
    const f = Cutlist.frontLayout(cab, settings);
    const spacing = cab.handleType === "bar" ? cab.handleSpacing : 0;
    if (f.doorH > 0) cab.handleTop = round((f.doorH - spacing) / 2);
    cab.drawerHandleOrient = "h";
    if (f.drawerH > 0) cab.drawerHandleTop = round(f.drawerH / 2);
  }
  return cab;
}

/** Leg height and range. A height outside the given (or default) range is reported as a warning. */
function pickLegs(unit: Unit) {
  const out: Record<string, number> = {};
  if (unit.leg_min !== undefined) out.legMin = unit.leg_min;
  if (unit.leg_max !== undefined) out.legMax = unit.leg_max;
  // a range without a height: draw the legs at the middle of the range
  if (unit.leg_height !== undefined) out.legHeight = unit.leg_height;
  else if (unit.leg_min !== undefined && unit.leg_max !== undefined) out.legHeight = round((unit.leg_min + unit.leg_max) / 2);
  return out;
}

/** Parts, hardware, edge banding and cutting plan for a list of furniture units. */
export async function buildFurniture(units: Unit[], boards: Board[], settings: Settings, includeLayout: boolean) {
  const merged = { ...SETTINGS, ...settings };
  const parts: Part[] = [];
  const hardware: Array<Record<string, unknown>> = [];
  const warnings: string[] = [];
  const cabinets: Array<Record<string, any>> = [];

  units.forEach((unit, index) => {
    const cab = makeCabinet(unit, index, merged);
    const qty = unit.qty ?? 1;
    const own: Part[] = Cutlist.cabinetParts(cab, merged, boards);
    for (const p of own) parts.push({ ...p, qty: p.qty * qty });
    for (let n = 1; n <= qty; n++) cabinets.push(qty > 1 ? { ...cab, name: `${cab.name} ${n}` } : cab);
    // only the non-zero entries, per single unit
    const hw = Object.fromEntries(Object.entries(Cutlist.cabinetHardware(cab as any, merged)).filter(([, v]) => v !== 0 && v !== "" && v !== "none"));
    hardware.push({ unit: cab.name, qty, per_unit: hw });

    if (cab.drawers > 0 && cab.drawerSystem !== "none") {
      const t = (id: string) => boards.find((b) => b.id === id)?.thickness ?? merged.carcassThickness;
      const roles = Cutlist.cabinetRoles(cab).materials;
      const box = Cutlist.drawerBoxParts(cab, cab.width - t(roles.sideL) - t(roles.sideR), merged);
      if (box.warnings.includes("noNL")) warnings.push(`${cab.name}: too shallow for any drawer runner length, no drawer boxes generated.`);
      if (box.warnings.includes("noBackHeight")) warnings.push(`${cab.name}: unknown drawer back height, no drawer backs generated.`);
      if (box.warnings.includes("nlTooDeep")) warnings.push(`${cab.name}: the drawer runner is too long for the cabinet depth.`);
      if (box.warnings.includes("boxTooSmall")) warnings.push(`${cab.name}: too small, some drawer box pieces were left out.`);
    }
    if (Cutlist.halfOverlayDoors(cab).length) {
      warnings.push(`${cab.name}: an upright divider is included in the parts list. The doors hinged on it need half overlay hinges (hingesHalf).`);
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

  // boards that differ from the app's defaults travel with the link
  const changed = boards.filter((b) => JSON.stringify(b) !== JSON.stringify(BOARDS.find((d) => d.id === b.id)));
  const link = APP_URL + "#" + (await Share.toHash({ name: units.length === 1 ? cabinets[0].name : "", settings, boards: changed, cabinets }));

  return {
    open_in_app: link,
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
