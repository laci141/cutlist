"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const PartImport = require("../src/import.js");
const Xlsx = require("../src/xlsx.js");
const I18n = require("../src/i18n.js");

const materials = [{ id: "carcass", grain: false, names: ["18 mm laminated chipboard", "18 mm laminált forgácslap"] }, { id: "front", grain: true, names: ["18 mm front"] }];
const bands = [{ id: "eb-white", names: ["White"] }, { id: "eb-decor", names: ["Decor ABS"] }];
const run = (rows, o = {}) => PartImport.toParts(rows, { ...PartImport.guess(rows), materials, bands, material: "carcass", defaultName: "Part", ...o });
const bytes = (s) => new TextEncoder().encode(s);

test("CSV: separators, quotes, decimal comma, BOM and line ends", () => {
  const want = [["Name", "Length", "Width"], ['Shelf; "A"', "600,5", "300"]];
  assert.deepEqual(PartImport.parseCsv('\uFEFFName;Length;Width\r\n"Shelf; ""A""";600,5;300\r\n\r\n'), want);
  assert.deepEqual(PartImport.parseCsv('sep=,\nName,Length,Width\n"Shelf; ""A""","600,5",300'), want);
  assert.deepEqual(PartImport.parseCsv('Name\tLength\tWidth\n"Shelf; ""A"""\t600,5\t300'), want);
  assert.deepEqual(PartImport.parseCsv("a,b,c\n\"two\nlines\",1,2"), [["a", "b", "c"], ["two\nlines", "1", "2"]]);
});

test("CSV saved by a Hungarian Excel (Windows-1250) keeps ő and ű", async () => {
  const win1250 = Uint8Array.from([0x4e, 0xe9, 0x76, 0x3b, 0x48, 0x6f, 0x73, 0x73, 0x7a, 0x3b, 0x53, 0x7a, 0xe9, 0x6c, 0x65, 0x73, 0x73, 0xe9, 0x67, 0x0a, 0x54, 0x65, 0x74, 0xf5, 0x3b, 0x31, 0x30, 0x30, 0x3b, 0x35, 0x30]);
  const [sheet] = await PartImport.readFile("a.csv", win1250);
  const { parts } = run(sheet.rows);
  assert.deepEqual([parts[0].name, parts[0].length, parts[0].width], ["Tető", 100, 50]);
});

test("numbers as people write them", () => {
  for (const [s, n] of [["600", 600], ["600,5", 600.5], ["600.5", 600.5], ["2 070,5 mm", 2070.5], ["1.200,5", 1200.5], ["1,200.5", 1200.5], ["1.200", 1200], ["12.000", 12000], ["1.234.567", 1234567], [718.5, 718.5]]) assert.equal(PartImport.toNumber(s), n, String(s));
  assert.equal(PartImport.toNumber("1.200", "m"), 1.2);
  for (const s of ["", "abc", "12x5", "-5", undefined]) assert.ok(!(PartImport.toNumber(s) > 0), String(s));
});

test("Excel files from openpyxl and LibreOffice (packed, shared strings)", async () => {
  for (const f of ["parts-openpyxl.xlsx", "parts-libreoffice.xlsx"]) {
    const sheets = await PartImport.readFile(f, new Uint8Array(fs.readFileSync(path.join(__dirname, "fixtures", f))));
    assert.equal(sheets[0].name, "Lista", f);
    const { parts, skipped, unknown } = run(sheets[0].rows);
    assert.deepEqual(parts, [
      { name: "Oldallap ő&ű <1>", length: 720, width: 560.5, qty: 2, material: "carcass", edgeBand: "eb-white", grain: true, edges: { L1: true, L2: false, W1: false, W2: false } },
      { name: "Polc", length: 1200.5, width: 300, qty: 4, material: "carcass", edgeBand: "eb-white", grain: false, edges: { L1: true, L2: true, W1: false, W2: false } },
    ], f);
    assert.deepEqual([skipped.map((s) => s.code), unknown], [["size"], ["Ismeretlen lap"]], f);
  }
});

test("the app's own export comes back, in every language", async () => {
  for (const lang of I18n.LANGS) {
    const t = (k) => I18n.STRINGS[lang][k];
    const head = [t("csv.part"), t("csv.material"), t("csv.length"), t("csv.width"), t("csv.qty"), t("csv.grain"), "L1", "L2", "W1", "W2", t("f.edgeBand")];
    const row = ["Door 1", "18 mm front", 717, 397.5, 2, t("info.yes"), 1, 1, 0, 1, "Decor ABS"];
    const [sheet] = await PartImport.readFile("a.xlsx", Xlsx.build([{ name: "x", rows: [head, row] }]));
    assert.deepEqual(PartImport.guess(sheet.rows).columns, { name: 0, material: 1, length: 2, width: 3, qty: 4, grain: 5, L1: 6, L2: 7, W1: 8, W2: 9, band: 10 }, lang);
    assert.deepEqual(run(sheet.rows).parts, [{ name: "Door 1", length: 717, width: 397.5, qty: 2, material: "front", edgeBand: "eb-decor", grain: true, edges: { L1: true, L2: true, W1: false, W2: true } }], lang);
    assert.equal(PartImport.isOn(t("info.no")), false, lang);
  }
});

test("a list without titles: name, length, width, quantity in that order", () => {
  const { parts } = run([["Side", "720", "560", "2"], ["Shelf", "564", "540", "1"]]);
  assert.deepEqual(parts.map((p) => [p.name, p.length, p.width, p.qty]), [["Side", 720, 560, 2], ["Shelf", 564, 540, 1]]);
});

test("bad rows are left out with a reason, units and grain follow the choice", () => {
  const rows = [["Name", "Length", "Width", "Qty", "Material"], ["a", 60, 30, 1, "18 mm front"], ["", 60, 30, "", ""], ["c", 0, 30, 1, ""], ["d", 99999, 30, 1, ""], ["e", 60, 30, "x", ""]];
  const r = run(rows, { unit: "cm" });
  assert.deepEqual(r.parts.map((p) => [p.name, p.length, p.qty, p.material, p.grain]), [["a", 600, 1, "front", true], ["Part 3", 600, 1, "carcass", false]]);
  assert.deepEqual(r.skipped, [{ row: 4, code: "size" }, { row: 5, code: "large" }, { row: 6, code: "qty" }]);
});

test("wrong files give a reason, not a crash", async () => {
  const code = (b) => PartImport.readFile("x", b).then(() => "ok", (e) => e.code || e.message);
  assert.equal(await code(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0])), "xls");
  assert.equal(await code(bytes("PK\u0003\u0004 not a zip")), "format");
  assert.equal(await code(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 13])), "format");
  assert.equal(await code(bytes("  \n ")), "empty");
  assert.equal(await code(new Uint8Array(6e6)), "big");
});

/** Packed zip from { name: text }, as Excel writes it. */
function zip(files) {
  const local = [], central = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), data = require("node:zlib").deflateRawSync(raw), n = Buffer.from(name);
    const head = Buffer.alloc(30), dir = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(8, 8); head.writeUInt16LE(n.length, 26);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(8, 10); dir.writeUInt32LE(data.length, 20); dir.writeUInt32LE(raw.length, 24); dir.writeUInt16LE(n.length, 28); dir.writeUInt32LE(at, 42);
    local.push(head, n, data);
    central.push(dir, n);
    at += 30 + n.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...local, ...central, end]));
}
const book = (shared, sheet) => zip({
  "xl/workbook.xml": '<x:workbook><x:sheets><x:sheet name="A" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>',
  "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="/xl/worksheets/s.xml"/></Relationships>',
  "xl/sharedStrings.xml": shared, "xl/worksheets/s.xml": sheet,
});

test("Excel: tag prefixes, rich text, phonetic guides and gaps between cells", async () => {
  const shared = "<x:sst><x:si><x:r><x:t>Si</x:t></x:r><x:r><x:t>de</x:t></x:r><x:rPh sb=\"0\" eb=\"1\"><x:t>XX</x:t></x:rPh></x:si></x:sst>";
  const [s] = await PartImport.readFile("a.xlsx", book(shared, '<x:worksheet><x:sheetData><x:row r="1"/><x:row r="3"><x:c r="A3" t="s"><x:v>0</x:v></x:c><x:c r="D3" s="1"/><x:c r="E3"><x:v>5.5</x:v></x:c></x:row></x:sheetData></x:worksheet>'));
  assert.deepEqual(s.rows, [["Side", "", "", "", 5.5]]);
});

test("Excel: a small file that unpacks into something huge is refused", async () => {
  const bomb = book("<sst/>", " ".repeat(4.5e7));
  assert.ok(bomb.length < 1e5);
  await assert.rejects(PartImport.readFile("a.xlsx", bomb), { code: "big" });
});
