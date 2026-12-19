"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Xlsx = require("../src/xlsx.js");

test("crc32 matches the standard check value", () => {
  assert.equal(Xlsx.crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});

test("build then inspect returns the same sheets, rows and columns", () => {
  const bytes = Xlsx.build([
    { name: "Cut list", rows: [["Part", "Length", "Qty"], ["Side <A&B>", 720, 2], ["Bottom", 564.5, 1]] },
    { name: "Layout", rows: [["Sheet", "X"], [1, 10]] },
  ]);
  assert.deepEqual(Xlsx.inspect(bytes), [
    { name: "Cut list", rows: 3, cols: 3 },
    { name: "Layout", rows: 2, cols: 2 },
  ]);
});

test("a corrupted byte is detected by the CRC check", () => {
  const bytes = Xlsx.build([{ name: "S", rows: [["a"]] }]);
  const i = new TextDecoder().decode(bytes).indexOf("<sheetData>");
  bytes[i + 2] ^= 0xff;
  assert.throws(() => Xlsx.inspect(bytes), /CRC mismatch/);
});
