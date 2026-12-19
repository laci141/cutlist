# Blum drawer systems in cutlist

cutlist generates the **wooden parts** of Blum drawer boxes. Metal sides,
runners and fronts fixings are bought from Blum. All values are deductions in
millimetres and can be corrected in the app under
**Materials & settings → Blum drawer systems** (yellow ⚠ = not confirmed).

- **LW**: inside cabinet width (cabinet width − left side − right side).
- **NL**: nominal length. "Auto" picks the largest of 270, 300, 350, 400,
  450, 500, 550, 600, 650 mm that is ≤ cabinet depth − clearance (default 10 mm).

## TANDEMBOX antaro (16 mm board, chipboard back)

| Part | Formula | Status |
|---|---|---|
| Bottom | (LW − 75) × (NL − 24) | confirmed (Blum catalogue extract; kit listing) |
| Back | (LW − 87) × back height | width confirmed |
| Back height M | 84 mm | confirmed |
| Back height C | 167 mm | confirmed (Blum connect sheet) |
| Back height D | 199 mm | confirmed (Blum catalogue) |

## LEGRABOX (16 mm board)

| Part | Formula | Status |
|---|---|---|
| Bottom | (LW − 35) × (NL − 10) | confirmed (Blum LEGRABOX documents; length given from the cabinet profile length) |
| Back | (LW − 38) × back height | width confirmed |
| Back height M | 63 mm | confirmed |
| Back height C | 148 mm | confirmed |
| Back height K | 101 mm | ⚠ estimate (SPACE TWIN brochure lists 63 / 101 / 148) |
| Back height F | 212 mm | ⚠ estimate (one catalogue listing, product unclear) |

## MOVENTO / TANDEM (wooden drawer box, 16 mm sides)

| Item | Rule | Status |
|---|---|---|
| Inside drawer width | LW − 42 | confirmed (Blum MOVENTO instructions; same for TANDEM) |
| Outside width | LW − 10 with 16 mm sides | follows from the rule |
| Side length | NL − 0 | ⚠ assumption |
| Bottom recess from lower edge | 13 mm | ⚠ assumption |
| Rear notch | 50 × 13 mm (MOVENTO), 35 × 13 mm (TANDEM) | confirmed |
| Box height | front height − 40 mm unless set | app default |

Generated wooden box parts per drawer: 2 sides (NL × box height),
inner front + back between the sides ((LW − 42) × (box height − recess − 16)),
bottom ((LW − 42) × (NL − 32)).

## Sources

- Blum LEGRABOX ordering and planning information (d2.blum.com, cme172774)
- Blum TANDEMBOX antaro ordering and planning information (d2.blum.com, cme108331)
- Blum catalogue and technical manual 2024–2025: https://publications.blum.com/2024/catalogue/en/315/
- Blum MOVENTO installation (d2.blum.com, mov769r)
- Popular Woodworking, sizing parts for drawers on Blum TANDEM slides

The Blum PDFs could not be downloaded from the build environment, so the
numbers come from search extracts of those documents. Check the values marked
⚠ against the current Blum catalogue or the Blum Product Configurator before
cutting.
