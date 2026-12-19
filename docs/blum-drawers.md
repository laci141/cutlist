# Blum drawer systems in cutlist

cutlist generates the **wooden parts** of Blum drawer boxes. Metal sides,
runners and front fixings are bought from Blum. All values are deductions in
millimetres and can be corrected in the app under
**Materials & settings → Blum drawer systems**.

- **LW**: inside cabinet width (cabinet width − left side − right side).
- **NL**: nominal length. "Auto" picks the largest of 270, 300, 350, 400,
  450, 500, 550, 600, 650 mm that is ≤ cabinet depth − clearance
  (default 10 mm; the clearance is an app setting, not a Blum value).

All numbers below were read from the Blum PDFs listed under Sources.

## TANDEMBOX antaro (16 mm chipboard)

| Part | Formula | Source |
|---|---|---|
| Base (chipboard back) | (LW − 75) × (NL − 24) | cme108331 p5 |
| Base (steel back) | (LW − 75) × (NL − 22) | cme108331 p5 (not used by cutlist) |
| Back | (LW − 87) × height | cme108331 p5 |
| Back height N | 69 mm | p5 |
| Back height M | 84 mm | p7 |
| Back height K | 116 mm | p11 |
| Back height C | 167 mm | p15 |
| Back height D | 199 mm | p21 |

## LEGRABOX (16 mm chipboard)

| Part | Formula | Source |
|---|---|---|
| Base (chipboard back) | (LW − 35) × (NL − 10) | cme172774 p11 |
| Back | (LW − 38) × height | cme172774 p11 |
| Back height N | 39 mm | p11 |
| Back height M | 63 mm | p15 |
| Back height K | 101 mm | p23 |
| Back height C | 148 mm | p33 |
| Back height F | 212 mm | p63 |

## MOVENTO / TANDEM (wooden drawer box)

| Item | Rule | Source |
|---|---|---|
| Inside drawer width | LW − 42 | mov769r p2 |
| Outside width | LW − 10 with 16 mm sides (12 / 16 / 18 for 15 / 13 / 12 mm) | mov769r p2 |
| Drawer side thickness | 13–16 mm | mov769r p1 |
| Drawer length | = runner nominal length | mov769r p1 (610 cabinet → 533 drawer) |
| Bottom recess | 13 mm from the lower edge | mov769r p2 drawing |
| Rear notch | min. 50 wide, 13 high (TANDEM: 35 × 13) | mov769r p2 |
| Top clearance | min. 7 mm | mov769r p2 |

Generated wooden box parts per drawer: 2 sides (NL × box height),
inner front + back between the sides ((LW − 42) × (box height − 13 − 16)),
bottom ((LW − 42) × (NL − 32)). Box height defaults to front height − 40 mm.

## Sources

- Blum LEGRABOX ordering and planning information: https://d2.blum.com/services/BEC003/cme172774_ep_dok_bau_$sen_$aof_$v3.pdf
- Blum TANDEMBOX antaro ordering and planning information: https://d2.blum.com/services/BEC003/cme108331_ep_dok_bau_$sen_$aof_$v1.pdf
- Blum MOVENTO 769R specifications: https://d2.blum.com/services/BEC003/mov769r_ma_dok_bus_$sen-us_$aof_$v2.pdf

Blum may change these values; check the current catalogue or the Blum
Product Configurator for a new hardware generation.
