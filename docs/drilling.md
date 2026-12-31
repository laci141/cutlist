# Drilling plan

Generated per cabinet in the **Drilling plan** view. Drawings show the inside
face of each part: x from the front edge (sides) or left edge (fronts),
y from the top edge. Print = small parts share an A4 page; DXF = one layer per
hole type for CNC.

| Hole | Rule | Source |
|---|---|---|
| Hinge cup | Ø35 × 13 mm, centre = boring distance + 17.5 mm from the hinge edge (boring distance 3–7 mm, default 5) | Blum CLIP top, bro021 p21 |
| Hinge positions | 100 mm (or 80 / custom) from top and bottom, extra hinges evenly between; count by door height (≤900: 2, ≤1600: 3, ≤2000: 4, more: 5) | app setting / rule of thumb |
| Mounting plate | 37/32 system: 2 holes Ø5 × 13 at 37 mm from the front edge, ±16 mm around the hinge height | Blum 37/32 plates |
| Hinges on the 32 mm row (new cabinets) | hinges a multiple of 32 mm apart, equal distance at both ends: the end hinges move at most 8 mm from the set distance, middle hinges to the nearest row hole; plates and shelf pins share one row | System 32, Blum Process 32 |
| Shelf pins | rows of Ø5 × 13, 37 mm from front and back, 32 mm pitch; a hole shared with a mounting plate is drilled once | System 32 |
| Shelf pins beside exact hinges (older cabinets) | a height closer than 10 mm (centre to centre) to a plate hole is left out on both sides, front and back | app rule: 5 mm of board stays between the holes |
| Handles | Ø5 through; bar handles at the chosen hole spacing, knobs one hole; door handles at "handle from door edge" / "from top" | app settings |
| Runner screws (TANDEMBOX antaro 578M) | from the front edge, by NL: 270: 19, 37, 133 · 300–350: 19, 37, 133, 165 · 400: 19, 37, 165, 229 · 450: 19, 37, 165, 261 · 500–650: 19, 37, 261, 293 | Blum cme108331 p42 |
| Runner screws (LEGRABOX 750) | 270: 19, 37, 69, 197 · 300–350: 19, 37, 69, 229, 261 · 400–500: 19, 37, 69, 243, 261, 293 · 550–650: + 357 | Blum cme172774 p74 |
| Dividers (more than two doors) | behind every second door gap; pin and plate holes that meet from both faces are drilled once, through | app rule |
| Confirmat 7 × 50 (optional) | Ø7 through the face board, Ø5 in the edge, depth 52 mm minus the face board | core 5 mm, shank 7 mm (screw data) |
| Dowel 8 × 30 (optional) | 12 mm in the face, 20 mm in the edge (2 mm for glue) | common dowel practice |
| Minifix 15 (optional) | Ø5 × 12 in the face (bolt with 11 mm thread), Ø8 × 24 in the edge, housing Ø15 on the inside face, 24 mm from the end (B 24). Housing by board thickness from 12 / 13 / 15 / 16 / 18 / 19 / 23 / 26 / 29 mm: depth 9.5 / 11 / 12 / 12.5 / 13.5 / 14 / 16.5 / 18 / 19.5 mm, bolt axis A 6 / 6.5 / 7.5 / 8 / 9 / 9.5 / 11.5 / 13 / 14.5 mm from the inside face | Häfele Minifix 15 housing data (262.26); the 12 mm depth is an app rule |
| Inset doors | mounting plate at 37 + front thickness + 1.5 mm; boring distance = 7 − gap (gap up to 4 mm, plate 0 mm) or 10 − gap (plate 3 mm); the front shelf pins share that row | Blum catalogue 2024/25 p. 77 (110° hinge, inset) |
| AVENTOS HK top, side | 4 × Ø5 × 11.5, 37 / 69 / 133 / 165 mm from the front edge, 36 mm below the top panel; no shelf pins in the upper 173 mm | Blum catalogue 2024/25 p. 48 |
| AVENTOS HK top, flap | 4 screws per side, 12.5 mm inside the carcass side, the first one 62 mm below the top panel, 32 mm pitch; the Ø2.5 × 10 pilot holes are an app suggestion | Blum catalogue 2024/25 p. 48 |
| TIP-ON 956 | Ø10 × 50, doors over 1300 mm Ø10 × 76, into the front edge in the middle of the board. Door closing on an outer side: half its height, moved so that 12 mm stay to other holes; otherwise in the bottom (doors over drawers: in the top), 40 mm from the opening edge. Inset doors: adapter plate, not drilled | Blum catalogue 2024/25 p. 192; the place along the edge is an app rule |
| Back panel groove | 18 mm from the rear edge, 8 mm deep (at most half the board), 0.5 mm wider than the panel, over the whole length; panel with 1 mm play per side | app settings; Hettich SAH hangers need 16–20 mm behind the panel |
| Joint positions | 37 mm from the front and back, at most 240 mm apart; top rails 25 mm from their edges | System 32 / app rule |

DXF: R12, 1 unit = 1 mm. `OUTLINE` holds one closed polyline per part, every
hole type and depth has its own layer. `EDGE_…` layers show holes in the board
edge as lines: they are not drilled from the face (`EDGE_TIP_…`: front edge).
`GROOVE_W3P5_8` = groove 3.5 mm wide, 8 mm deep, as a closed outline. Layer names
may not contain a dot in R12, so 13.5 is written 13P5. The middle or hat shelf of
tall units and wardrobes gets no joint holes, because its height is free.

⚠ The height of the runner screws in the side ("runner holes above opening
bottom", default 33 mm) is an app assumption: check it with the Blum drilling
template. Drawer front fixing holes are not generated: use the Blum template
(TANDEMBOX p5, LEGRABOX p10). MOVENTO/TANDEM runner holes are not generated.
