# Handles and legs

Each cabinet has a **Handle** and a **Legs** section with chips. Picking a chip opens a green panel with a diagram and the fields.

## Project default + per cabinet

- *Materials → Handle and leg defaults* holds the project values.
- Cabinets with **Project default** ticked follow them. The fields are locked, and changing a default updates all such cabinets.
- Untick it in a cabinet to set its own values.
- *Apply to all cabinets* switches every cabinet to the defaults.
- New cabinets start on the defaults when the template has handles / legs.
- Older projects keep their own values; their legs become *Fixed leg*.

## Handle

| Field | Meaning |
|---|---|
| Direction | vertical or horizontal on the door |
| Hole spacing | bar handle centre distance (32 mm system list, free value allowed) |
| 1st hole from top | door top edge → first hole; **wall units: from the bottom edge** |
| 2nd hole | 1st + spacing; editing it changes the spacing |
| From side | opening edge → hole centre |

The drilling plan and the 3D view use these values. Drawer fronts keep the centred handle 45 mm from the top.

## Legs

| Type | Effect |
|---|---|
| None | no legs, carcass on the floor |
| Fixed leg | height only |
| Adjustable leg | min–max range; a warning appears when the base height is outside it |
| Plinth (cover) | adjustable legs + a plinth panel (cabinet width × plinth height, front board) in the cut list |

- Count: auto is 4 legs, or 6 when the cabinet is wider than 800 mm. It can also be set by hand.
- The load per leg is shown in the hardware list.
- Hardware text, for example: `Adjustable leg 100–150 mm × 4`.
- Wall units and tables have no feet section.
