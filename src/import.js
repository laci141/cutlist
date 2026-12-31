/*
 * Part list import: CSV / text and Excel (.xlsx) -> rows -> parts. No dependencies.
 * readFile(name, bytes) -> [{ name, rows: [[cell, ...], ...] }], one entry per sheet
 * guess(rows)           -> { header, columns: { name, length, width, ... } } (column indexes, -1 = none)
 * toParts(rows, opts)   -> { parts, skipped, unknown }
 * Works as a browser global (window.PartImport) and as a CommonJS module (tests).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PartImport = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MAX_FILE = 5e6; // bytes
  const MAX_UNPACKED = 4e7; // bytes, so a tiny file cannot unpack into something huge
  const MAX_ROWS = 2000;
  const MAX_COLS = 60;
  const MAX_SIZE = 10000; // mm
  const MAX_QTY = 999;

  /** Error with a code the app translates. */
  const fail = (code) => Object.assign(new Error(code), { code });

  // ------------------------------------------------------------ text files

  /** UTF-8 or UTF-16 when it is valid, otherwise Windows-1250 (Excel's CSV in Hungarian, Romanian). */
  function decodeText(bytes) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return new TextDecoder("windows-1250").decode(bytes);
    }
  }

  /** Splits CSV text; quoted cells may hold separators, quotes ("") and line breaks. */
  function splitCsv(text, sep) {
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    const endRow = () => { row.push(cell); rows.push(row); row = []; cell = ""; };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c !== '"') cell += c;
        else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else if (c === '"' && cell.trim() === "") { quoted = true; cell = ""; }
      else if (c === sep) { row.push(cell); cell = ""; }
      else if (c === "\n") endRow();
      else if (c !== "\r") cell += c;
    }
    if (cell !== "" || row.length) endRow();
    return rows;
  }

  /** The separator that splits the first lines into the most columns, the same number in most lines. */
  function parseCsv(source) {
    let text = String(source).replace(/^\uFEFF/, "");
    const named = text.match(/^sep=(.)\r?\n/i); // Excel's own hint line
    if (named) text = text.slice(named[0].length);
    if (named) return clean(splitCsv(text, named[1]));
    let best = null;
    for (const sep of [";", "\t", ",", "|"]) {
      const rows = splitCsv(text.slice(0, 20000), sep).slice(0, 20).filter((r) => r.some((c) => c.trim()));
      const counts = {};
      for (const r of rows) counts[r.length] = (counts[r.length] || 0) + 1;
      const score = Math.max(0, ...Object.entries(counts).map(([n, k]) => (Number(n) > 1 ? k * 100 + Number(n) : 0)));
      if (!best || score > best.score) best = { sep, score };
    }
    return clean(splitCsv(text, best.sep));
  }

  const clean = (rows) => rows.map((r) => r.slice(0, MAX_COLS).map((c) => (typeof c === "string" ? c.trim() : c)))
    .filter((r) => r.some((c) => c !== "" && c !== undefined));

  // ------------------------------------------------------------ xlsx

  async function inflate(bytes, budget) {
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    const chunks = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      budget.left -= value.length;
      if (budget.left < 0) { await reader.cancel(); throw fail("big"); }
      chunks.push(value);
    }
    return new Uint8Array(await new Blob(chunks).arrayBuffer());
  }

  /** Zip entries by name, read from the central directory; unpacked only when asked for. */
  function openZip(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = bytes.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw fail("format");
    const entries = new Map();
    let p = v.getUint32(end + 16, true);
    for (let n = v.getUint16(end + 10, true); n > 0 && p + 46 <= bytes.length && v.getUint32(p, true) === 0x02014b50; n--) {
      const [nameLen, extra, comment] = [v.getUint16(p + 28, true), v.getUint16(p + 30, true), v.getUint16(p + 32, true)];
      const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
      entries.set(name.replace(/^\//, ""), { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) });
      p += 46 + nameLen + extra + comment;
    }
    const budget = { left: MAX_UNPACKED };
    return async (name) => {
      const e = entries.get(name);
      if (!e) return "";
      const start = e.at + 30 + v.getUint16(e.at + 26, true) + v.getUint16(e.at + 28, true);
      const data = bytes.subarray(start, start + e.size);
      if (e.method !== 0 && e.method !== 8) throw fail("format");
      return new TextDecoder().decode(e.method === 8 ? await inflate(data, budget) : data);
    };
  }

  const unescapeXml = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
    if (name) return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[name] ?? all;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
  /** All text runs of a cell or shared string, without the phonetic guides. */
  const textOf = (xml) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unescapeXml(m[1])).join("");
  const attr = (tag, name) => { const m = tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`)); return m ? unescapeXml(m[1]) : ""; };
  const colIndex = (ref) => [...ref.replace(/[^A-Z]/g, "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

  function sheetRows(xml, shared) {
    const rows = [];
    for (const r of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      if (rows.length > MAX_ROWS + 50) break;
      const row = [];
      for (const c of (r[1] || "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(c[1], "r");
        const at = ref ? colIndex(ref) : row.length;
        if (at < 0 || at >= MAX_COLS) continue;
        const type = attr(c[1], "t");
        const raw = ((c[2] || "").match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/) || [])[1];
        let value = "";
        if (type === "s") value = shared[Number(raw)] ?? "";
        else if (type === "inlineStr") value = textOf(c[2] || "");
        else if (type === "b") value = raw === "1" ? "1" : "0";
        else if (type === "e") value = "";
        else if (type === "str") value = unescapeXml(raw || "");
        else if (raw !== undefined && raw !== "") value = Number(raw);
        while (row.length < at) row.push("");
        row[at] = value;
      }
      rows.push(row);
    }
    return clean(rows);
  }

  async function readXlsx(bytes) {
    const read = openZip(bytes);
    // some programs write every tag with a prefix (<x:row>)
    const xml = async (name) => (await read(name)).replace(/<(\/?)[A-Za-z]\w*:(?=[A-Za-z])/g, "<$1");
    const book = await xml("xl/workbook.xml");
    if (!book) throw fail("format");
    const rels = {};
    for (const m of (await xml("xl/_rels/workbook.xml.rels")).matchAll(/<Relationship\b([^>]*)>/g)) rels[attr(m[1], "Id")] = attr(m[1], "Target");
    const shared = [...(await xml("xl/sharedStrings.xml")).matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => textOf(m[1] || ""));
    const sheets = [];
    for (const m of book.matchAll(/<sheet\b([^>]*)>/g)) {
      const target = rels[attr(m[1], "r:id") || attr(m[1], "\\w+:id")] || "";
      const rows = target ? sheetRows(await xml(target.startsWith("/") ? target.slice(1) : "xl/" + target), shared) : [];
      if (rows.length) sheets.push({ name: attr(m[1], "name"), rows });
    }
    return sheets;
  }

  async function readFile(name, bytes) {
    if (bytes.length > MAX_FILE) throw fail("big");
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw fail("xls"); // the binary format before 2007 (or a password)
    // pictures and other binary files hold zero bytes, text does only as UTF-16
    const utf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
    if (!utf16 && bytes[0] !== 0x50 && bytes.subarray(0, 2000).includes(0)) throw fail("format");
    const sheets = bytes[0] === 0x50 && bytes[1] === 0x4b ? await readXlsx(bytes) : [{ name, rows: parseCsv(decodeText(bytes)) }];
    if (!sheets.some((s) => s.rows.length)) throw fail("empty");
    return sheets;
  }

  // ------------------------------------------------------------ columns

  const FIELDS = ["name", "length", "width", "qty", "material", "grain", "L1", "L2", "W1", "W2", "band"];
  /** Column titles in Hungarian, English, Romanian and German, written as norm() leaves them. */
  const TITLES = {
    name: "part|part name|name|item|description|label|component|alkatresz|alkatresz neve|megnevezes|nev|elem|leiras|piesa|denumire|nume|reper|descriere|teil|teilename|bezeichnung|benennung|bauteil",
    length: "length|len|l|hossz|hosszusag|h|lungime|lung|lange|laenge",
    width: "width|w|szelesseg|szel|sz|latime|lat|breite|b",
    qty: "qty|quantity|count|pcs|pieces|amount|db|darab|darabszam|mennyiseg|buc|bucati|cantitate|nr buc|stk|stuck|stueck|anzahl|menge",
    material: "material|board|sheet material|anyag|lap|lapanyag|alapanyag|butorlap|placa|materiale|platte|werkstoff|plattenmaterial",
    grain: "grain|grain lock|grain direction|szalirany|szalirany rogzitve|szal|fibra|fibra blocata|directia fibrei|faser|faser gesperrt|faserrichtung|maserung",
    L1: "l1|edge l1|elzaras l1|h1|cant l1|kante l1", L2: "l2|edge l2|elzaras l2|h2|cant l2|kante l2",
    W1: "w1|edge w1|elzaras w1|sz1|cant w1|kante w1|b1", W2: "w2|edge w2|elzaras w2|sz2|cant w2|kante w2|b2",
    band: "edge band|edge banding|edging|elzaro|elzaras|elzaro anyag|cant|cant abs|kante|kantenband|umleimer",
  };
  const TITLE_OF = Object.fromEntries(Object.entries(TITLES).flatMap(([field, list]) => list.split("|").map((w) => [w, field])));

  /** Lower case, no accents, no unit in brackets, no punctuation. */
  const norm = (v) => String(v ?? "").toLowerCase().replace(/ß/g, "ss").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[([](?:mm|cm|m|db|pcs|buc|stk)?[)\]]/g, " ").replace(/\b(?:mm|cm)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();

  /** "2 070,5 mm", "1.200,5" or 600 -> number, NaN when it is none. A lone "1.200" means 1200 in a list in mm. */
  function toNumber(v, unit = "mm") {
    if (typeof v === "number") return v;
    let s = String(v ?? "").replace(/(?:mm|cm|m|db|pcs|buc\.?|stk\.?)\s*$/i, "").replace(/[\s\u00a0\u202f']/g, "");
    if (!/^\d*[\d.,]*\d$/.test(s)) return NaN;
    const last = Math.max(s.lastIndexOf(","), s.lastIndexOf("."));
    if (last >= 0) {
      const seps = s.replace(/\d/g, "");
      const thousands = /^\d{1,3}(?:[.,]\d{3})+$/.test(s) && new Set(seps).size === 1 && (seps.length > 1 || unit === "mm");
      s = thousands ? s.replace(/[.,]/g, "") : s.slice(0, last).replace(/[.,]/g, "") + "." + s.slice(last + 1);
    }
    return Number(s);
  }

  /** A mark in an edge or grain column: 1, x, yes or a band thickness mean yes; empty, 0, - and no mean no. */
  const isOn = (v) => !["", "0", "no", "n", "nem", "nu", "nein", "false", "none", "nincs"].includes(norm(v)) && norm(v) !== "";

  /** Finds the title row in the first 20 rows; without one the first text column and the first three number columns are taken. */
  function guess(rows) {
    const empty = () => Object.fromEntries(FIELDS.map((f) => [f, -1]));
    let best = null;
    rows.slice(0, 20).forEach((row, i) => {
      const columns = empty();
      row.forEach((c, k) => {
        const field = typeof c === "string" ? TITLE_OF[norm(c)] : undefined;
        if (field && columns[field] < 0) columns[field] = k;
      });
      const hits = FIELDS.filter((f) => columns[f] >= 0).length;
      if (columns.length >= 0 && columns.width >= 0 && (!best || hits > best.hits)) best = { header: i, columns, hits };
    });
    if (best) return { header: best.header, columns: best.columns };
    const columns = empty();
    const sample = rows.slice(0, 20);
    const width = Math.max(0, ...sample.map((r) => r.length));
    const numeric = [];
    for (let k = 0; k < width; k++) {
      const cells = sample.map((r) => r[k]).filter((c) => c !== undefined && c !== "");
      if (!cells.length) continue;
      if (cells.filter((c) => toNumber(c) > 0).length >= cells.length * 0.7) numeric.push(k);
      else if (columns.name < 0) columns.name = k;
    }
    [columns.length, columns.width, columns.qty] = [0, 1, 2].map((n) => numeric[n] ?? -1);
    return { header: -1, columns };
  }

  /**
   * Rows below the title -> parts. opts: { header, columns, unit: "mm"|"cm"|"m", materials,
   * bands ([{ id, names }]), material (board for unknown names), band, defaultName }.
   * skipped: [{ row (1-based), code }]; unknown: board names that are not in the project.
   */
  function toParts(rows, opts) {
    const { header, columns: c, unit = "mm", materials = [], bands = [] } = opts;
    const factor = { mm: 1, cm: 10, m: 1000 }[unit];
    const find = (list, v) => { const n = norm(v); return n && list.find((x) => x.names.some((q) => norm(q) === n)); };
    const parts = [];
    const skipped = [];
    const unknown = new Set();
    rows.forEach((row, i) => {
      if (i <= header) return;
      if (parts.length >= MAX_ROWS) { skipped.push({ row: i + 1, code: "many" }); return; }
      const at = (f) => (c[f] >= 0 ? row[c[f]] ?? "" : "");
      // a unit written in the cell ("60cm") wins over the unit chosen for the list
      const size = (f) => {
        const own = /\d\s*(mm|cm|m)\s*$/i.exec(String(at(f) ?? ""))?.[1].toLowerCase();
        return Math.round(toNumber(at(f), own || unit) * (own ? { mm: 1, cm: 10, m: 1000 }[own] : factor) * 10) / 10;
      };
      const [length, width] = [size("length"), size("width")];
      if (!(length > 0 && width > 0)) { skipped.push({ row: i + 1, code: "size" }); return; }
      if (length > MAX_SIZE || width > MAX_SIZE) { skipped.push({ row: i + 1, code: "large" }); return; }
      const qty = at("qty") === "" ? 1 : Math.round(toNumber(at("qty")));
      if (!(qty >= 1 && qty <= MAX_QTY)) { skipped.push({ row: i + 1, code: "qty" }); return; }
      const named = String(at("material")).trim();
      const board = find(materials, named);
      if (named && !board) unknown.add(named);
      const own = board || materials.find((m) => m.id === opts.material) || materials[0] || {};
      const band = find(bands, at("band"));
      parts.push({
        name: String(at("name")).trim().slice(0, 120) || `${opts.defaultName || "Part"} ${i + 1}`,
        length, width, qty,
        material: own.id,
        edgeBand: band ? band.id : opts.band || "eb-white",
        // no grain column: parts on a board with grain keep their direction
        grain: c.grain >= 0 ? isOn(at("grain")) : Boolean(own.grain),
        edges: Object.fromEntries(["L1", "L2", "W1", "W2"].map((k) => [k, c[k] >= 0 && isOn(at(k))])),
      });
    });
    return { parts, skipped, unknown: [...unknown] };
  }

  return { readFile, parseCsv, decodeText, guess, toParts, toNumber, isOn, norm, FIELDS, MAX_ROWS };
});
