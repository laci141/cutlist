# cutlist

Browser-based cut list optimizer for woodworking: plan panel cuts with minimal waste.

No install, no account, no server: everything runs in the browser and is saved in `localStorage`.

## Live

https://cutlist-44l.pages.dev/

## Features

- **Cutting plan**: guillotine (edge-to-edge) layouts that a panel saw or track saw can follow. The optimizer tries 32 strategies and keeps the layout with the fewest sheets and the biggest reusable offcut.
- **Board thickness**: pick from a list (3–38 mm) or type any value such as 21 mm; Add board dialog with presets (chipboard, 21 mm décor, MDF, plywood, HDF). The carcass board thickness drives the cabinet part sizes.
- **Oversize parts**: a piece longer than the board (e.g. a 5 m worktop) is cut into 2, 3… equal pieces to be joined, with a notice on the plan.
- **Edge trim per board**: each board can override the global trim (worktops default to 0 mm).
- **Saw kerf, edge trim, grain lock**: parts with a locked grain are never rotated on grained boards.
- **Furniture templates**: kitchen units plus dining table, desk, coffee table (panel legs, metal legs, wooden legs or U-frame), wardrobe with hanging rail, chest of drawers, bedside table, bookcase (sag warning), TV unit, shoe cabinet and a custom box; category filter in the Furniture view. See [docs/furniture.md](docs/furniture.md).
- **Kitchen cabinets**: base, drawer, sink, wall and tall units. All carcass, back and front parts are generated automatically (frameless / European construction).
- **Materials per cabinet**: left side, right side, bottom/top/rails, shelves, back, fronts and an optional worktop can each use their own board and edge band; the inner width follows the real side thicknesses. Save a choice as the project default for new cabinets.
- **Edge bands**: list of edge band types (thickness, price per metre); banding is totalled per type.
- **Blum drawers**: TANDEMBOX antaro, LEGRABOX (bottom + back) and MOVENTO/TANDEM wooden boxes; nominal length picked from the cabinet depth; constants taken from the Blum planning PDFs (page references in the doc), editable. See [docs/blum-drawers.md](docs/blum-drawers.md).
- **Legs & height**: leg height per cabinet; the height can be entered as carcass only or as total incl. legs (e.g. 1500 total − 120 legs = 1380 carcass).
- **Handles**: none, knob (1 hole) or bar handle (2 holes) with standard hole spacing (64–320 mm).
- **Hardware list**: legs, hinges (by door height), handles, drill holes, drawer runners, shelf pins: totals and per cabinet.
- **Save feedback**: a "Saved ✓" badge flashes in the top bar after every change.
- **Drilling plan**: per part drawings and hole lists for Blum hinge cups (Ø35) and 37/32 plates, System 32 shelf pin rows, handle holes and Blum runner screws; hinge distance 100 / 80 / custom; print with several small parts per A4 page; CNC export as DXF with one layer per hole type. See [docs/drilling.md](docs/drilling.md).
- **Kitchen layout**: straight, L, U, galley and island kitchens on a top-view plan with walls, windows and doors; blind and L-shaped corner units; drag units between walls; collision warnings; work triangle check; one-piece worktops per wall. See [docs/layout.md](docs/layout.md).
- **3D view**: the whole kitchen in 3D with real panel thicknesses and board colours (wood texture on grained boards): rotate, zoom, pan, open doors and drawers (animated), exploded view with the cut-plan number on every panel, x-ray, labels, front/side/top/3D cameras, auto-rotate, PNG screenshot and full screen. Click a cabinet to select and edit it. Built on three.js (MIT), loaded only when the view is opened.
- **Workshop marking**: every piece has a number (sheet-piece, e.g. 2-07) and the colour of its cabinet; a legend under each sheet lists number, cabinet, part, size and copy. Click a piece or tick its row to mark it as cut (progress per sheet and total), filter the plan by cabinet, hover to see all copies, and write who cuts each sheet. Marks and names are saved and exported to Excel.
- **Reusable offcuts**: offcuts above a minimum size are highlighted, so you can label and keep them.
- **Edge banding**: totals per board and per part, with an extra trimming allowance and an optional price.
- **Cost estimate**: price per sheet + edging price.
- **Excel export (.xlsx)**: one workbook with cut list, sheet layout and hardware. The file is read back after it is built and the row/column counts of every sheet are checked before download (no external library).
- **Import**: part list from Excel (.xlsx) or CSV, with column recognition (HU, EN, RO, DE), unit choice and preview (`src/import.js`, no external library).
- **Undo / redo**: `Ctrl+Z`, `Ctrl+Y` or the header buttons, last 50 changes.
- **Door types**: overlay, inset, sliding (Hettich TopLine L), lift-up (Blum AVENTOS HK top), push to open (Blum TIP-ON); back panel applied or in a groove. See [docs/furniture.md](docs/furniture.md).
- **Export**: cut list CSV and sheet layout CSV (Excel-friendly: `;` separator, UTF-8 BOM), printable cutting plan, printable part labels, project file (JSON).
- **3D export**: SketchUp (.skp, 2017 format, millimetres, named components) and STL. Changes made in SketchUp do not come back into the cut list.
- **Furniture links**: `#p=…` after the address holds the furniture itself (compressed, nothing is stored on a server); the MCP server writes such links.
- **Dividers**: more than two doors get an upright divider behind every second door gap, with shelves per compartment and half overlay hinges in the hardware list.
- **Carcass joints**: Confirmat screws or dowels in the drilling plan and the DXF (off by default).
- **Cut size without edge band**: optional, for edge banding without pre-milling.
- **Doors and drawers in one cabinet**: drawers below or above the doors, height of the drawer part adjustable.
- **Projects**: save several projects in the browser, open and delete them.
- **Languages**: Hungarian, English, Romanian, German (HU / EN / RO / DE switch top right; remembers your choice, first visit follows the browser language).
- **UI**: collapsible sidebar (`[`), drop-down modal windows, keyboard shortcuts (`N` part, `K` cabinet, `1`–`6` views, `?` help), glass-panel design for desktop and mobile.
- Handles and legs: chips with an expandable panel (hole positions, adjustable legs, plinth), project defaults plus per-cabinet override — see [docs/fittings.md](docs/fittings.md)

## MCP server

AI assistants can use the optimizer and the furniture templates through the MCP server in [mcp/](mcp/README.md).

## Cabinet assumptions

| Item | Default |
|---|---|
| Board | 2800 × 2070 mm, 18 mm carcass |
| Base unit | 720 mm carcass height, 560 mm deep, on 150 mm legs |
| Wall unit | 720 mm high, 320 mm deep |
| Base top | two 100 mm rails (worktop covers them) |
| Back | 3 mm HDF applied to the rear, W − 4 × H − 4 mm |
| Fronts | full overlay, 3 mm gap |

Drawer boxes are not generated. Always check sizes against your hardware (hinges, drawer runners) before cutting.

## Run locally

Open `index.html` in a browser. Nothing to build.

## Tests

```bash
node --test tests/*.test.js
```

## Deploy

Cloudflare Pages is connected to this GitHub repository (Git integration),
like the other projects: every push to `main` is deployed automatically.
No build step: framework preset *None*, build command empty, output directory
empty (repository root).

## Versions

CalVer `YYYY.MM.DD.N`. Every change adds a heading on top of `CHANGELOG.md`
(`## 2026-12-23`, the second one that day `## 2026-12-23 (2)`) and sets the
same version in `src/version.js` (`2026.12.23.1`, `2026.12.23.2`); a test fails
when they differ, and a pull request fails when the version is already released.
On `main`, GitHub Actions waits until the live site serves the version, then
creates the tag and the GitHub Release with that changelog entry as its notes.

## Third-party

`src/vendor/three-bundle.js`: [three.js](https://threejs.org) r187 with OrbitControls and RoomEnvironment, MIT License, © 2010–2026 three.js authors (licence header kept in the file).

`src/vendor/openskp-bundle.js`: the SketchUp writer of [OpenSKP](https://github.com/iamahsanmehmood/openskp) 1.11.0, MIT License, © 2024-2026 Ahsan Mehmood; loaded only for the SketchUp export.

## License

[MIT](LICENSE)
