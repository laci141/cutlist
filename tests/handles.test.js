"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Cutlist = require("../src/lib.js");

const S = { kerf: 4, trim: 10, carcassThickness: 18, frontGap: 3, hingeBoring: 5 };
const unit = (type, o) => ({ ...Cutlist.CABINET_DEFAULTS[type], ...o, type, id: "x", name: "T" });
const doors = (cab) => Cutlist.drillPlan(cab, S, []).parts.filter((p) => p.key === "door");
const handle = (part) => part.holes.filter((h) => h.kind === "handle").map((h) => [h.x, h.y]);
const codes = (cab) => Cutlist.doorChecks(cab, S, []).map((c) => c.code).filter((c) => c.startsWith("handle"));
const at = (c, w, h, flap) => Cutlist.doorHandleHoles(c, w, h, S, flap);

test("no handle hole falls off a door, at any height, width, spacing or direction", () => {
  for (const type of ["base", "wall", "tall", "cornerBlind", "cornerL", "wardrobe"])
    for (const handleOrient of ["v", "h"]) for (const handleSpacing of Cutlist.HANDLE_SPACINGS)
      for (const handleType of ["bar", "knob"]) for (const width of [type.startsWith("corner") ? 900 : 250, 600, 1000])
        for (let height = 150; height <= 700; height += 1) {
          for (const door of doors(unit(type, { handleOrient, handleSpacing, handleType, width, height, legHeight: 0 }))) {
            if (door.w < 40) continue;
            for (const [x, y] of handle(door)) assert.ok(x >= 8 - 0.05 && y >= 8 - 0.05 && x <= door.w - 8 + 0.05 && y <= door.h - 8 + 0.05, `${type} ${width}x${height} ${handleOrient} ${handleSpacing}: ${x},${y} on ${door.w}x${door.h}`);
          }
        }
});

test("a handle that fits stays where it was set", () => {
  const h = at({ handleType: "bar", handleSpacing: 128, handleTop: 60, handleSide: 35 }, 597, 717);
  assert.deepEqual(h.holes, [{ edge: 35, along: 60 }, { edge: 35, along: 188 }]);
  assert.equal(h.moved || h.turned, false);
  // 9 mm from the far edge was drillable before and does not move
  assert.deepEqual(at({ handleType: "bar", handleSpacing: 128 }, 797, 197).holes.map((q) => q.along), [60, 188]);
  // a value set close to the near edge is the user's choice
  assert.equal(at({ handleType: "knob", handleTop: 10, handleSide: 8 }, 597, 717).holes[0].edge, 8);
});

test("a low door: the bar moves up, then lies down", () => {
  const bar = { handleType: "bar", handleSpacing: 192, handleTop: 60, handleSide: 35 };
  const moved = at(bar, 597, 237);
  assert.deepEqual(moved.holes.map((q) => q.along), [30, 222]);
  assert.equal(moved.moved, true);
  const turned = at(bar, 597, 197);
  assert.deepEqual(turned.holes, [{ edge: 35, along: 60 }, { edge: 227, along: 60 }]);
  assert.equal(turned.turned, true);
  assert.deepEqual(codes(unit("base", { height: 200, legHeight: 0, handleSpacing: 192 })), ["handleLevel"]);
});

test("a bar that fits neither way is left out, with a warning and no crash", () => {
  const cab = unit("base", { width: 200, height: 200, legHeight: 0, handleSpacing: 320 });
  assert.deepEqual(handle(doors(cab)[0]), []);
  assert.deepEqual(codes(cab), ["handleNone"]);
  assert.equal(at({ handleType: "bar", handleSpacing: 320 }, 300, 300, true).fits, false);
});

test("a very low flap still has its holes on the flap", () => {
  const h = at({ handleType: "knob", handleTop: 60 }, 300, 64, true);
  assert.deepEqual(h.holes, [{ edge: 150, along: 15 }]);
  assert.equal(h.moved, true);
});

test("no handle warning without a handle", () => {
  assert.deepEqual(codes(unit("base", { height: 180, opening: "push" })), []);
  assert.deepEqual(codes(unit("base", { height: 180, handleType: "none" })), []);
});
