/*
 * Minimal dependency-free .xlsx writer (and a reader for self-checks).
 * build(sheets) -> Uint8Array of a valid Office Open XML workbook,
 * stored (uncompressed) zip. sheets: [{ name, rows: [[cell, ...], ...] }]
 * where cell is a string or a finite number. Optional s.left lists the
 * column indexes of descriptive text (left aligned); all others are centred.
 * inspect(bytes) -> [{ name, rows, cols }] read back from the file,
 * used to verify an export before telling the user it is complete.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Xlsx = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const enc = new TextEncoder();
  const dec = new TextDecoder();

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  const xmlEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]))
    // strip control characters that are invalid in XML 1.0
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

  function colName(i) {
    let s = "";
    for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
  }

  /*
   * Soft pastel palette with a "blue light filtered" warm tint:
   * [header fill, column tint]. Columns cycle through it.
   */
  const PALETTE = [
    ["F6C9A8", "FDF1E7"], // peach
    ["F3E2A0", "FCF8E5"], // butter
    ["CFE3B8", "F3F8EC"], // sage
    ["B9E0D2", "ECF6F2"], // mint
    ["C4D9E4", "EEF4F7"], // misty blue
    ["D8C8E8", "F6F1FA"], // lavender
    ["EFC3CC", "FBEFF2"], // rose
    ["F2D3B4", "FCF4EC"], // apricot
    ["DCE6B0", "F8FAEC"], // pistachio
    ["D6D0E2", "F5F3F8"], // lilac grey
  ];
  const TEXT = "3A3530";

  // style ids: 0 default, then per palette entry: header, body centred, body left
  const headerStyle = (c) => 1 + 3 * (c % PALETTE.length);
  const bodyStyle = (c, left) => (left ? 3 : 2) + 3 * (c % PALETTE.length);

  function stylesXml() {
    const fills = PALETTE.flatMap(([h, b]) => [h, b]).map((rgb) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`).join("");
    const align = (h) => `<alignment horizontal="${h}" vertical="center" wrapText="1"${h === "left" ? ' indent="1"' : ""}/>`;
    const xfs = PALETTE.map((_, i) => [
      `<xf numFmtId="0" fontId="1" fillId="${2 + 2 * i}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align("center")}</xf>`,
      `<xf numFmtId="0" fontId="2" fillId="${3 + 2 * i}" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align("center")}</xf>`,
      `<xf numFmtId="0" fontId="2" fillId="${3 + 2 * i}" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align("left")}</xf>`,
    ].join("")).join("");
    const box = (outer, bottom) => ["left", "right", "top", "bottom"].map((side) => {
      const style = side === "bottom" ? bottom : outer;
      return `<${side} style="${style}"><color rgb="FFA89F96"/></${side}>`;
    }).join("") + "<diagonal/>";
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF${TEXT}"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF${TEXT}"/><name val="Calibri"/></font></fonts><fills count="${2 + PALETTE.length * 2}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fills}</fills><borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border>${box("thin", "medium")}</border><border>${box("thin", "thin")}</border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${1 + PALETTE.length * 3}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${xfs}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }

  /** Column width in Excel character units, so text never runs into the next column. */
  function textWidth(v) {
    const s = String(v ?? "");
    return Math.ceil(s.length * 1.15) + 3;
  }

  function sheetXml(rows, leftCols) {
    const left = new Set(leftCols || []);
    const widths = [];
    rows.forEach((r) => r.forEach((v, c) => { widths[c] = Math.max(widths[c] || 8, Math.min(70, textWidth(v))); }));
    const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "";
    const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
      const ref = colName(ci) + (ri + 1);
      const style = ` s="${ri === 0 ? headerStyle(ci) : bodyStyle(ci, left.has(ci))}"`;
      if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}"${style}><v>${v}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xmlEsc(v ?? "")}</t></is></c>`;
    }).join("")}</row>`).join("");
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18" customHeight="1"/>${cols}<sheetData>${body}</sheetData>${rows.length ? `<autoFilter ref="A1:${colName(Math.max(0, widths.length - 1))}${rows.length}"/>` : ""}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
  }

  function safeSheetName(name, used) {
    let n = String(name || "Sheet").replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim() || "Sheet";
    let i = 2;
    while (used.has(n)) n = `${n.slice(0, 28)} ${i++}`;
    used.add(n);
    return n;
  }

  function files(sheets) {
    const used = new Set();
    const names = sheets.map((s) => safeSheetName(s.name, used));
    const out = [
      ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`],
      ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xmlEsc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
      ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ["xl/styles.xml", stylesXml()],
    ];
    sheets.forEach((s, i) => out.push([`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.rows, s.left)]));
    return out;
  }

  /** Stored zip (no compression): valid for Excel, LibreOffice and Google Sheets. */
  function zip(entries) {
    const chunks = [];
    const central = [];
    let offset = 0;
    for (const [name, text] of entries) {
      const nameB = enc.encode(name);
      const data = enc.encode(text);
      const crc = crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true); // UTF-8 names
      local.setUint16(8, 0, true); // stored
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, nameB.length, true);
      chunks.push(new Uint8Array(local.buffer), nameB, data);
      const cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true);
      cd.setUint16(4, 20, true);
      cd.setUint16(6, 20, true);
      cd.setUint16(8, 0x0800, true);
      cd.setUint32(16, crc, true);
      cd.setUint32(20, data.length, true);
      cd.setUint32(24, data.length, true);
      cd.setUint16(28, nameB.length, true);
      cd.setUint32(42, offset, true);
      central.push(new Uint8Array(cd.buffer), nameB);
      offset += 30 + nameB.length + data.length;
    }
    const cdSize = central.reduce((s, c) => s + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, cdSize, true);
    end.setUint32(16, offset, true);
    const all = [...chunks, ...central, new Uint8Array(end.buffer)];
    const outB = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
    let p = 0;
    for (const c of all) { outB.set(c, p); p += c.length; }
    return outB;
  }

  function build(sheets) {
    return zip(files(sheets));
  }

  /** Reads back a stored zip written by build(): sheet names with row and column counts. */
  function inspect(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const entries = {};
    let p = 0;
    while (p + 30 <= bytes.length && view.getUint32(p, true) === 0x04034b50) {
      const crc = view.getUint32(p + 14, true);
      const size = view.getUint32(p + 18, true);
      const nameLen = view.getUint16(p + 26, true);
      const extra = view.getUint16(p + 28, true);
      const name = dec.decode(bytes.subarray(p + 30, p + 30 + nameLen));
      const data = bytes.subarray(p + 30 + nameLen + extra, p + 30 + nameLen + extra + size);
      if (crc32(data) !== crc) throw new Error(`CRC mismatch in ${name}`);
      entries[name] = dec.decode(data);
      p += 30 + nameLen + extra + size;
    }
    const wb = entries["xl/workbook.xml"];
    if (!wb) throw new Error("workbook.xml missing");
    const names = [...wb.matchAll(/<sheet name="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"'));
    return names.map((name, i) => {
      const xml = entries[`xl/worksheets/sheet${i + 1}.xml`] || "";
      const rows = xml.match(/<row /g) || [];
      const cols = Math.max(0, ...(xml.match(/<row [^>]*>.*?<\/row>/g) || []).map((r) => (r.match(/<c /g) || []).length));
      return { name, rows: rows.length, cols };
    });
  }

  return { build, inspect, crc32, PALETTE };
});
