/*
 * Furniture in a link: https://cutlist-44l.pages.dev/#p=<data>
 * The MCP server writes the link, the app opens it. The data is compressed JSON in
 * the part after "#", which browsers do not send to the server.
 * Anyone can write such a link, so readProject() keeps only known fields with safe values.
 * Works as a browser global (window.Share) and as a CommonJS module.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./lib.js"));
  else root.Share = factory(root.Cutlist);
})(typeof self !== "undefined" ? self : this, function (Cutlist) {
  "use strict";

  const PREFIX = "p=";
  const MAX_CABINETS = 60;
  const MAX_JSON = 200000; // characters after unpacking

  /** Cabinet number fields with their largest value (mm or pieces). */
  const NUMBERS = {
    width: 5000, height: 3000, depth: 2500, shelves: 12, doors: 4, drawers: 8, rails: 5, blind: 3000,
    drawerZone: 3000, drawerNL: 650, drawerBoxHeight: 1000,
    handleSpacing: 1000, handleTop: 3000, handleSide: 1000, drawerHandleTop: 3000, drawerHandleSide: 1000,
    legHeight: 300, legCount: 12, legMin: 300, legMax: 300, legLoad: 1000, plinthHeight: 300,
    bedHead: 2000, bedClear: 1000, bedRecess: 500, bedPlay: 100,
  };
  const CHOICES = {
    heightMode: ["carcass", "total"], drawerPos: ["top", "bottom"], drawerGrain: ["v", "h"],
    drawerSystem: ["none", ...Object.keys(Cutlist.DRAWER_SYSTEMS)], drawerHeight: ["N", "M", "K", "C", "D", "F"],
    handleType: ["none", "knob", "bar"], handleOrient: ["v", "h"], drawerHandleOrient: ["v", "h"], drawerHandleAlign: ["center", "left", "right"],
    doorType: Cutlist.DOOR_TYPES, opening: ["handle", "push"], backMount: Cutlist.BACK_MOUNTS,
    footType: Cutlist.FOOT_TYPES, legType: Cutlist.LEG_TYPES, bedStorage: Cutlist.BED_STORAGE,
  };
  const FLAGS = ["worktop", "drawerFlow", "hingeGrid"];
  const BOARD_ID = /^[A-Za-z0-9_-]{1,40}$/;

  const text = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
  const between = (v, lo, hi) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

  /** The cabinet fields that differ from the template, so the link stays short. */
  function packCabinet(cab) {
    const base = { ...Cutlist.CABINET_DEFAULTS[cab.type], ...Cutlist.HANDLE_DEFAULT, ...Cutlist.LEG_DEFAULT };
    const out = { type: cab.type, name: cab.name === cab.type ? "" : cab.name };
    for (const k of [...Object.keys(NUMBERS), ...Object.keys(CHOICES), ...FLAGS]) {
      if (cab[k] !== undefined && cab[k] !== "" && cab[k] !== base[k]) out[k] = cab[k];
    }
    return out;
  }

  /** Unknown data -> { name, settings, boards, cabinets } with checked values only. Throws when nothing usable is left. */
  function readProject(data) {
    if (!data || data.v !== 1 || !Array.isArray(data.cabinets)) throw new Error("not a furniture link");
    const cabinets = data.cabinets.slice(0, MAX_CABINETS).flatMap((c) => {
      if (!c || !Object.prototype.hasOwnProperty.call(Cutlist.CABINET_DEFAULTS, c.type)) return [];
      const out = { ...Cutlist.CABINET_DEFAULTS[c.type], ...Cutlist.HANDLE_DEFAULT, ...Cutlist.LEG_DEFAULT, type: c.type, name: text(c.name, 60) };
      for (const [k, max] of Object.entries(NUMBERS)) if (between(c[k], ["width", "height", "depth"].includes(k) ? 50 : 0, max)) out[k] = ["shelves", "doors", "drawers", "rails", "legCount"].includes(k) ? Math.round(c[k]) : c[k];
      for (const [k, list] of Object.entries(CHOICES)) if (list.includes(c[k])) out[k] = c[k];
      for (const k of FLAGS) if (typeof c[k] === "boolean") out[k] = c[k];
      return [out];
    });
    if (!cabinets.length) throw new Error("no furniture in the link");
    const boards = (Array.isArray(data.boards) ? data.boards : []).slice(0, 25).flatMap((b) => {
      if (!b || !BOARD_ID.test(String(b.id)) || b.id === "__proto__") return [];
      const out = { id: String(b.id) };
      if (between(b.length, 200, 10000)) out.length = b.length;
      if (between(b.width, 200, 10000)) out.width = b.width;
      if (between(b.thickness, 0.1, 100)) out.thickness = b.thickness;
      if (between(b.trim, 0, 50)) out.trim = b.trim;
      if (typeof b.grain === "boolean") out.grain = b.grain;
      return [out];
    });
    const settings = {};
    for (const [k, max] of [["kerf", 20], ["trim", 50]]) if (data.settings && between(data.settings[k], 0, max)) settings[k] = data.settings[k];
    return { name: text(data.name, 60), settings, boards, cabinets };
  }

  const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

  /** { name, settings, boards, cabinets } -> "p=..." for the end of the app address. */
  async function toHash({ name, settings, boards, cabinets }) {
    const json = JSON.stringify({ v: 1, name, settings, boards, cabinets: cabinets.map(packCabinet) });
    const bytes = await pipe(new TextEncoder().encode(json), new CompressionStream("deflate-raw"));
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    return PREFIX + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  const isShared = (hash) => String(hash).replace(/^#/, "").startsWith(PREFIX);

  /** Reads at most MAX_JSON bytes, so a tiny link cannot unpack into something huge. */
  async function unpack(bytes) {
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    const dec = new TextDecoder();
    let out = "";
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return out + dec.decode();
      size += value.length;
      if (size > MAX_JSON) { await reader.cancel(); throw new Error("too much data"); }
      out += dec.decode(value, { stream: true });
    }
  }

  async function fromHash(hash) {
    const b64 = String(hash).replace(/^#/, "").slice(PREFIX.length).replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return readProject(JSON.parse(await unpack(bytes)));
  }

  return { toHash, fromHash, isShared, readProject };
});
