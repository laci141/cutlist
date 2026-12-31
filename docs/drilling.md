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
| Joint positions | 37 mm from the front and back, at most 240 mm apart; top rails 25 mm from their edges | System 32 / app rule |

DXF: R12, 1 unit = 1 mm. `OUTLINE` holds one closed polyline per part, every
hole type and depth has its own layer. `EDGE_…` layers show holes in the board
edge as lines: they are not drilled from the face. The middle or hat shelf of
tall units and wardrobes gets no joint holes, because its height is free.

⚠ The height of the runner screws in the side ("runner holes above opening
bottom", default 33 mm) is an app assumption: check it with the Blum drilling
template. Drawer front fixing holes are not generated: use the Blum template
(TANDEMBOX p5, LEGRABOX p10). MOVENTO/TANDEM runner holes are not generated.
