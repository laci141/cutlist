/*
 * Project defaults of the web app (defaultState and fitForType in src/app.js),
 * which cannot be imported because app.js needs a DOM.
 * tests/mcp.test.js fails when the two differ.
 */
export const SETTINGS = {
  kerf: 4,
  trim: 10,
  minOffcut: 150,
  drawerClearance: 10,
  carcassThickness: 18,
  frontGap: 3,
  edgeWaste: 10,
};

export interface Board {
  id: string;
  length: number;
  width: number;
  thickness: number;
  grain: boolean;
  trim?: number;
}

export const BOARDS: Board[] = [
  { id: "carcass", length: 2800, width: 2070, thickness: 18, grain: false },
  { id: "front", length: 2800, width: 2070, thickness: 18, grain: true },
  { id: "back", length: 2800, width: 2070, thickness: 3, grain: false },
  { id: "worktop", length: 4100, width: 600, thickness: 38, grain: true, trim: 0 },
  { id: "drawer16", length: 2800, width: 2070, thickness: 16, grain: false },
];
