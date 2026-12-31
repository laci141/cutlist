# Changelog

## 2026-12-31 (6)

### Fixed
- A trim larger than half a board no longer freezes the page.
- Parts without a real size are reported instead of disappearing; the parts table rejects 0.
- Imported and stored projects can no longer inject markup; damaged saves are kept aside.
- A unit written in an imported cell (60cm) is honoured.
- Drawer boxes that do not fit give a warning; tall units split the worktop.
- Links: whole door and drawer counts, no zero sizes. MCP: the piece limit counts real splits.

## 2026-12-31 (5)

### Fixed
- Handle holes no longer fall off a low or narrow door: the handle moves in, is turned when the bar is longer than the door, or is left out with a warning when it fits neither way.

## 2026-12-31 (4)

### Added
- Import a part list from Excel (.xlsx) or CSV on the Parts page: columns are recognised in Hungarian, English, Romanian and German and can be changed, with a preview before anything is added.
- Undo and redo: buttons in the header, Ctrl+Z and Ctrl+Y. The last 50 changes, until the page is closed.
- Door types: inset doors, sliding doors (Hettich TopLine L) and a lift-up flap (Blum AVENTOS HK top), in the cutting plan, drilling plan, hardware list, 3D view and SketchUp/STL export. The furniture window warns when a cabinet is outside the limits of the fitting.
- Push to open (Blum TIP-ON): no handles, unsprung hinges, holes in the front edge of the carcass.
- Back panel in a groove: the panel, shelves, dividers and drawer runners follow the smaller depth; the DXF has GROOVE layers.
- Minifix 15 cam joints in the drilling plan and hardware list.

### Changed
- DXF layer names have no dot any more: a depth of 13.5 is written as 13P5.
- The drilling table shows how far the holes in a board edge are from the inside face.

### Fixed
- 3D view: shelves stand 20 mm behind the front edge, as in the cutting and drilling plans.
- Cut labels in the drilling plan and 3D view: parts of one kind but different sizes no longer share a label.

## 2026-12-31 (3)

### Added
- More than two doors: the cabinet gets upright dividers for the hinges, in the cutting plan, drilling plan, 3D view and SketchUp/STL export. Shelves are cut per compartment, and the hardware list counts the half overlay hinges.
- Carcass joints in the drilling plan: Confirmat screws 7 × 50 or dowels 8 × 30, off by default. The hardware list counts them.
- Cut sizes without the edge band, for shops that glue the band on without pre-milling. Off by default.

### Changed
- With three or five doors the last door hangs on the right side. Open such saved cabinets and check them before cutting.

### Fixed
- DXF: tall parts no longer lie over the row above, every part is one closed outline, the layers are listed in the file, and accented names are written without accents. The file name ends in "-mm" because this DXF version has no field for units.
- Drilling plan: the plates of a third door were on the left side of the cabinet.

## 2026-12-31 (2)

### Added
- Doors and drawers in one cabinet: the drawers get their own part of the front, below or above the doors, with a height you can set. Cutting plan, drilling plan, hardware and 3D view follow it, and a fixed shelf separates the two parts.
- SketchUp export (.skp, opens in SketchUp 2017 and newer, millimetres): one component per furniture piece with every part named inside it; equal parts share one component.
- STL export (millimetres), and an export button in the 3D view.
- Furniture links: the MCP server returns a link that opens its furniture in the app in 3D, ready to edit. The project open before stays under Projects.
- MCP server: leg range, drawer position and height, handle type, handles at half height, headboard height, total height with legs.
- Notice in the furniture window: with more than two doors the inner doors need an upright panel for their hinges.

### Fixed
- Cabinets with doors and drawers: the doors and the drawer fronts were both made for the full height and covered each other. Open such saved cabinets and check the new sizes before cutting.

## 2026-12-31

### Added
- MCP server (`mcp/`): AI assistants can plan cuts and build furniture with the same library as the app.

## 2026-12-25

### Fixed
- Empty cutting plan and 3D view: "furniture" instead of "furnitures".
- Parts page points to the "Furniture" page, which is what the menu calls it (all four languages).
- Furniture cards: shelf, door and drawer counts read correctly for any number (EN, RO, DE).
- Phones: each part is shown as a card, so material, grain and edges are visible without sideways scrolling.

## 2026-12-23 (4)

### Added
- Version number under the menu (year.month.day.number); click it to read what changed in each version.
- Printed cutting and drilling plans show the date and the app version that made them.
- Every version gets a git tag and a GitHub Release by itself, after the live site serves it.

## 2026-12-23 (3)

### Added
- Phones: tab bar at the bottom (Furniture, Cutting, 3D, Drilling, Menu) instead of the menu button in the header.
- 3D view: double tap or double click a cabinet to move closer, again to go back to the whole picture.

### Changed
- 3D view on phones: one-row header, so the picture is larger. Language, export and "Add part" are on the other pages.

### Fixed
- Materials page no longer runs out of the picture on very narrow phones.

## 2026-12-23 (2)

### Changed
- 3D view on phones: four large buttons at the bottom, all others and the furniture list in a "More" panel, so nothing covers the furniture. The camera steps back on narrow screens.
- Drilling plan: the print button says "Print (A4)".

### Fixed
- 3D view: the furniture list no longer lies over the buttons.
- 3D view: the floor grid is part of the floor pattern; it could show as dark bands before.
- Phones: the page no longer jumps when "Saved" appears, and the empty message bubble no longer peeks in at the bottom.
- 3D view: "Full screen" also works on an iPhone (the view covers the page).

## 2026-12-23

### Added
- Hinge position per cabinet: on the 32 mm row, shared with the shelf pins (new cabinets), or exact distance from the door ends (saved cabinets keep this).

### Fixed
- Drilling plan and DXF: shelf pin holes no longer run into hinge plate holes. Every cabinet with doors and shelves was affected, so export older DXF files again.

## 2026-12-22 (6)

### Fixed
- Help on phones: the top buttons wrap instead of running out of the picture.
- Printed drilling plan: guide lines and part numbers are dark enough for a laser printer, the right card border is no longer cut off, hole coordinates have their own line.

## 2026-12-22 (5)

### Added
- Bed: storage under the bed. Two rolling drawers on each side (bought casters, handles are not drilled) or a bedding box under a lifting slatted base (bought gas spring hardware); cutting plan, drawing, 3D model and hardware list. Saved beds stay without storage.
- Drawer fronts: "continuous grain" per cabinet cuts the fronts of one cabinet from one strip, so the pattern runs through. Off by default; only with vertical grain on a board with grain.

### Changed
- Printed drilling plan: small parts share a page, numbers are about 3 mm high, the hole table sits beside the drawing, every hole type has its own black and white mark and the front edge is a thick black line.

## 2026-12-22 (4)

### Added
- Drawer fronts: grain direction per cabinet, vertical like the doors (default for new cabinets) or horizontal. Saved cabinets keep the horizontal grain, so their cutting plan does not change.

### Fixed
- 3D view shows the grain of drawer fronts, plinths and tabletops the way the cutting plan cuts them; before, it was always drawn vertical.
- 3D view: the wood pattern has the same scale on every panel, without seams on tall doors or squeezed drawer fronts.

### Changed
- 3D view: stronger wood grain with growth lines and arches, so its direction is easy to see.

## 2026-12-22 (3)

### Added
- Bed: new furniture type under Bedroom. Type the mattress size; headboard, footboard, side boards, slat supports and (from 1400 mm) a centre beam are worked out, with a live drawing, warnings, cutting plan, 3D model and hardware list.
- Help: the Bed guide uses the new type.

### Fixed
- Corner units keep their fixed number of doors (blind corner 1, L-corner 2) in the drilling plan and hardware list; a typed door number made them differ from the cutting plan.
- 3D view: projects with only free-standing furniture are framed properly, deep pieces are no longer cut off.

### Changed
- The dialog and its button say "Add furniture" instead of "Add cabinet".

## 2026-12-22 (2)

### Fixed
- Drilling plan and DXF: doors are drawn from the inside face as labelled; before, hinge cups and handle holes were on the opposite side (a single door would have been hinged on the wrong side).
- Drilling plan and DXF: the right side is the mirror image of the left side; before, both came out as left sides.

### Added
- Drilling plan: a blue line marks the front edge of the sides, x is measured from it; the DXF label says where the front edge is.

### Changed
- The door handle drawing in the cabinet dialog is labelled "door from the front", as it was always drawn.

## 2026-12-22

### Added
- Cabinet dialog: "Handle on drawers" box with its own direction, height from the top and position across (centred, from the left, from the right), with a live front-view drawing; empty fields keep the default.
- Warnings when a handle does not fit on the drawer front or had to be moved to stay 15 mm inside the edge.

### Fixed
- Drawer handles follow the vertical / horizontal setting in the 3D view, the drilling plan and the furniture card; before, they were always horizontal.

### Changed
- Cabinets with drawers only no longer show the door handle position fields, which had no effect on drawers.

## 2026-12-21 (3)

### Changed
- Drilling plan: y values alternate between two columns (even next to the part, odd one column further out) with a wider gap; close values move down with a bent leader line, and parts with many holes get a taller drawing, so no label overlaps another label or line.
- Help: steps go one at a time with the arrow buttons or the ← → keys, numbered step dots let you jump to any step, the pointer moves slower, and Play runs slowly only when you press it.

## 2026-12-21 (2)

### Added
- Help window with animated step-by-step guides (getting started, table, cabinet, bed from parts, window, door); a pointer shows where to click, steps can be played, paused or picked from the list.
- Sidebar "Help" button replaces the "press ? for help" text.
- Kitchen layout: a window or door that sticks out of its wall turns red and gives a warning.

### Changed
- 3D exploded view: only the panel under the pointer (or tap) shows its code, and the code is bigger.
- Kitchen layout: window and door boxes have a label on every field; size, start and sill are written next to the wall.
- Kitchen layout drawing: bigger, lighter labels; long cabinet names wrap inside the box instead of running into the next one.

## 2026-12-21

### Added
- New cabinet dialog: the name is filled in from the chosen type and follows it until you type your own text.
- Materials: left and right side (legs for tables) and bottom, top and rails each get a Same / Different switch; shelves can follow the sides.
- Bottom and top are now separate material roles (old projects keep following the old "bottom, top, rails" board).

### Changed
- Handle drawing is 228 x 325 px with numbered measures (1, 2) and a clear text summary; the leg drawing is bigger and lighter too.
- Drilling plan drawings: bigger and lighter labels, every x above and every y beside the part, close values stagger into rows, wider hole table with spaced values.
- Shelf pin rows start above the bottom board and end below the top board thickness separately.
