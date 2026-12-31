"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Cutlist = require("../src/lib.js");
const Share = require("../src/share.js");

const cab = (o) => ({ ...Cutlist.CABINET_DEFAULTS.tall, ...Cutlist.HANDLE_DEFAULT, ...Cutlist.LEG_DEFAULT, type: "tall", name: "Szekrény 3 ajtós", ...o });

test("furniture survives the way into a link and back", async () => {
  const mine = cab({ width: 812.5, height: 2000, doors: 3, drawers: 2, drawerPos: "bottom", drawerZone: 420, handleType: "knob", handleTop: 700, legMin: 80, legMax: 120, legHeight: 100, hingeGrid: true });
  const hash = await Share.toHash({ name: "Ő projektje", settings: { kerf: 3 }, boards: [{ id: "carcass", thickness: 21 }], cabinets: [mine] });
  assert.match(hash, /^p=[A-Za-z0-9_-]+$/);
  assert.ok(Share.isShared("#" + hash) && !Share.isShared("#plan"));
  const back = await Share.fromHash("#" + hash);
  assert.equal(back.name, "Ő projektje");
  assert.deepEqual(back.settings, { kerf: 3 });
  assert.deepEqual(back.boards, [{ id: "carcass", thickness: 21 }]);
  assert.deepEqual(back.cabinets[0], mine);
});

test("every furniture type gives the same parts after the link", async () => {
  const S = { kerf: 4, trim: 10, drawerClearance: 10, carcassThickness: 18, frontGap: 3 };
  for (const type of Object.keys(Cutlist.CABINET_DEFAULTS)) {
    const mine = { ...cab({}), ...Cutlist.CABINET_DEFAULTS[type], type, name: "A" };
    const back = (await Share.fromHash(await Share.toHash({ cabinets: [mine], boards: [], settings: {} }))).cabinets[0];
    assert.deepEqual(Cutlist.cabinetParts(back, S, []), Cutlist.cabinetParts(mine, S, []), type);
  }
});

test("a hostile link keeps only known, sane values", () => {
  const p = Share.readProject({
    v: 1, name: "x".repeat(500), settings: { kerf: 1e9, trim: "1", evil: 1 },
    boards: [{ id: '"><img src=x>', thickness: 5 }, { id: "__proto__", thickness: 5 }, { id: "front", thickness: -3, color: "red;}", name: "<b>" }],
    cabinets: [
      { type: "tall", name: "a\u0000b", id: "<script>", width: "800", height: 1e9, doors: -1, handleType: "<img>", worktop: "yes", materials: { sideL: "<img>" } },
      { type: "constructor" }, { type: "nope" }, null, 5,
    ],
  });
  assert.equal(p.name.length, 60);
  assert.deepEqual(p.settings, {});
  assert.deepEqual(p.boards, [{ id: "front" }]);
  assert.equal(p.cabinets.length, 1);
  const c = p.cabinets[0];
  assert.deepEqual([c.name, c.id, c.materials, c.width, c.height, c.doors, c.handleType, c.worktop], ["a b", undefined, undefined, 600, 2100, 2, "bar", undefined]);
});

test("broken, empty and oversized links are refused", async () => {
  await assert.rejects(Share.fromHash("#p=%%%"));
  await assert.rejects(Share.fromHash("#p=AAAA"));
  assert.throws(() => Share.readProject({ v: 2, cabinets: [] }));
  assert.throws(() => Share.readProject({ v: 1, cabinets: [] }));
  const big = await Share.toHash({ name: "0".repeat(5e6), settings: {}, boards: [], cabinets: [cab({})] });
  assert.ok(big.length < 10000);
  await assert.rejects(Share.fromHash("#" + big), /too much/);
});
