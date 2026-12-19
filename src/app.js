/* cutlist UI controller: state, views, modals, export. Depends on Cutlist (lib.js). */
(function () {
  "use strict";

  const STORE_CURRENT = "cutlist.current.v1";
  const STORE_PROJECTS = "cutlist.projects.v1";
  const STORE_SIDEBAR = "cutlist.sidebar.v1";

  const VIEW_TITLES = {
    plan: "Cutting plan",
    parts: "Parts",
    kitchen: "Kitchen cabinets",
    materials: "Materials & settings",
    edging: "Edge banding",
    projects: "Projects",
  };

  const CAB_TYPES = {
    base: "Base unit (doors)",
    drawer: "Drawer base",
    sink: "Sink base",
    wall: "Wall unit",
    tall: "Tall unit",
  };

  const uid = () => Math.random().toString(36).slice(2, 10);
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (v, d = 0) => {
    const n = Number(String(v).replace(",", "."));
    return Number.isFinite(n) ? n : d;
  };
  const fmt = (n, digits = 0) => Number(n).toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });

  function defaultState() {
    return {
      name: "Untitled project",
      settings: {
        kerf: 4,
        trim: 10,
        minOffcut: 150,
        carcassThickness: 18,
        frontGap: 3,
        edgeWaste: 10,
        edgePrice: 0,
        currency: "Ft",
      },
      materials: [
        { id: "carcass", name: "18 mm white melamine chipboard", length: 2800, width: 2070, thickness: 18, grain: false, price: 0 },
        { id: "front", name: "18 mm wood-décor chipboard (fronts)", length: 2800, width: 2070, thickness: 18, grain: true, price: 0 },
        { id: "back", name: "3 mm HDF (backs)", length: 2800, width: 2070, thickness: 3, grain: false, price: 0 },
      ],
      parts: [],
      cabinets: [],
    };
  }

  function demoState() {
    const s = defaultState();
    s.name = "Demo kitchen (6 units)";
    const D = Cutlist.CABINET_DEFAULTS;
    s.cabinets = [
      { name: "Sink 80", type: "sink" },
      { name: "Drawers 60", type: "drawer" },
      { name: "Base 40", type: "base", width: 400 },
      { name: "Wall 80", type: "wall", width: 800, doors: 2 },
      { name: "Wall 60", type: "wall" },
      { name: "Tall 60", type: "tall" },
    ].map((c) => ({ id: uid(), ...D[c.type], ...c }));
    s.parts = [
      { id: uid(), name: "Plinth", length: 2400, width: 150, qty: 1, material: "carcass", grain: true, edges: { L1: true, L2: false, W1: false, W2: false } },
      { id: uid(), name: "End panel", length: 870, width: 600, qty: 1, material: "front", grain: true, edges: { L1: true, L2: true, W1: true, W2: false } },
    ];
    return s;
  }

  // ------------------------------------------------------------------ state

  let state = load(STORE_CURRENT) || defaultState();
  let view = (location.hash || "#plan").slice(1);
  if (!VIEW_TITLES[view]) view = "plan";
  let planCache = { key: "", result: null };

  function load(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function save() {
    try {
      localStorage.setItem(STORE_CURRENT, JSON.stringify(state));
      $("#saveState").textContent = "Autosaved " + new Date().toLocaleTimeString();
    } catch {
      $("#saveState").textContent = "Autosave failed (storage full or blocked)";
    }
  }

  function commit() {
    save();
    render();
  }

  /** Manual parts plus parts generated from every cabinet. */
  function allParts() {
    const fromCabinets = state.cabinets.flatMap((cab) =>
      Cutlist.cabinetParts(cab, state.settings).map((p, i) => ({ ...p, id: `${cab.id}-${i}`, generated: true })),
    );
    return state.parts.concat(fromCabinets);
  }

  function materialById(id) {
    return state.materials.find((m) => m.id === id) || state.materials[0];
  }

  function computePlan() {
    const parts = allParts();
    const key = JSON.stringify([parts, state.materials, state.settings]);
    if (planCache.key === key) return planCache.result;
    const byMaterial = state.materials.map((m) => {
      const mParts = parts.filter((p) => (materialById(p.material) || {}).id === m.id);
      const result = mParts.length ? Cutlist.optimize(mParts, m, state.settings) : null;
      return { material: m, parts: mParts, result };
    });
    planCache = { key, result: { parts, byMaterial } };
    return planCache.result;
  }

  function edgeTotals(parts) {
    const mm = parts.reduce((s, p) => s + Cutlist.edgeLength(p), 0);
    const withWaste = mm * (1 + num(state.settings.edgeWaste) / 100);
    return { mm, meters: withWaste / 1000, rawMeters: mm / 1000 };
  }

  // ------------------------------------------------------------------ layout

  const app = $("#app");

  function setCollapsed(collapsed) {
    app.classList.toggle("collapsed", collapsed);
    const btn = $("#collapseBtn");
    btn.setAttribute("aria-expanded", String(!collapsed));
    btn.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
    try { localStorage.setItem(STORE_SIDEBAR, collapsed ? "1" : "0"); } catch { /* ignore */ }
  }

  function setDrawer(open) {
    app.classList.toggle("drawer-open", open);
    $("#menuBtn").setAttribute("aria-expanded", String(open));
  }

  function isMobile() {
    return window.matchMedia("(max-width: 900px)").matches;
  }

  function go(next) {
    if (!VIEW_TITLES[next]) return;
    view = next;
    if (location.hash !== "#" + next) history.replaceState(null, "", "#" + next);
    setDrawer(false);
    render();
  }

  // ------------------------------------------------------------------ modal

  let modalStack = [];

  /**
   * Opens a modal that drops down from the top.
   * body: HTML string; onSubmit(form) returns false to keep it open.
   */
  function openModal({ title, body, submitLabel = "Save", onSubmit, extraButtons = "", wide = false }) {
    const lastFocus = document.activeElement;
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    const titleId = "m-" + uid();
    backdrop.innerHTML = `
      <form class="modal glass-panel" role="dialog" aria-modal="true" aria-labelledby="${titleId}" ${wide ? 'style="width:min(900px,100%)"' : ""} novalidate>
        <header><h2 id="${titleId}">${esc(title)}</h2>
          <button class="icon-btn" type="button" data-close aria-label="Close"><svg><use href="#i-close"/></svg></button>
        </header>
        <div class="modal-body">${body}</div>
        <footer>
          ${extraButtons}
          <button class="btn" type="button" data-close>${onSubmit ? "Cancel" : "Close"}</button>
          ${onSubmit ? `<button class="btn primary" type="submit">${esc(submitLabel)}</button>` : ""}
        </footer>
      </form>`;
    document.body.appendChild(backdrop);
    const form = $("form", backdrop);

    const close = () => {
      backdrop.classList.remove("open");
      modalStack = modalStack.filter((m) => m !== close);
      setTimeout(() => backdrop.remove(), 320);
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    };
    modalStack.push(close);

    backdrop.addEventListener("mousedown", (e) => { if (e.target === backdrop) close(); });
    backdrop.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", close));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!onSubmit || onSubmit(form, close) !== false) close();
    });
    form.addEventListener("keydown", (e) => {
      if (e.key !== "Tab") return;
      const f = [...form.querySelectorAll("button, input, select, a[href]")].filter((el) => !el.disabled);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    });

    requestAnimationFrame(() => {
      backdrop.classList.add("open");
      const first = form.querySelector(".modal-body input, .modal-body select, footer .btn");
      if (first) first.focus();
    });
    return { form, close, backdrop };
  }

  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove("show"), 2600);
  }

  const materialOptions = (selected) =>
    state.materials.map((m) => `<option value="${esc(m.id)}" ${m.id === selected ? "selected" : ""}>${esc(m.name)}</option>`).join("");

  const edgeChecks = (edges = {}) => ["L1", "L2", "W1", "W2"].map((k) => `
    <label style="display:inline-flex;gap:6px;align-items:center;margin-right:12px">
      <input type="checkbox" name="edge_${k}" ${edges[k] ? "checked" : ""}> ${k}
    </label>`).join("");

  // ------------------------------------------------------------------ dialogs

  function partDialog(part) {
    const isNew = !part;
    const p = part || { name: "", length: 600, width: 400, qty: 1, material: "carcass", grain: false, edges: {} };
    openModal({
      title: isNew ? "Add part" : "Edit part",
      submitLabel: isNew ? "Add part" : "Save",
      body: `
        <div class="grid cols-2">
          <label class="field" style="grid-column:1/-1">Name<input name="name" value="${esc(p.name)}" placeholder="e.g. Shelf" required></label>
          <label class="field">Length (mm, along grain)<input name="length" inputmode="decimal" value="${p.length}"></label>
          <label class="field">Width (mm)<input name="width" inputmode="decimal" value="${p.width}"></label>
          <label class="field">Quantity<input name="qty" type="number" min="1" step="1" value="${p.qty}"></label>
          <label class="field">Material<select name="material">${materialOptions(p.material)}</select></label>
        </div>
        <p class="hint">Edge banding: L1/L2 are the two long edges, W1/W2 the two short edges.</p>
        <div>${edgeChecks(p.edges)}</div>
        <label style="display:flex;gap:8px;align-items:center;margin-top:12px">
          <input type="checkbox" name="grain" ${p.grain ? "checked" : ""}> Lock grain (never rotate on grained boards)
        </label>`,
      onSubmit(form) {
        const f = new FormData(form);
        const next = {
          id: p.id || uid(),
          name: String(f.get("name")).trim() || "Part",
          length: num(f.get("length")),
          width: num(f.get("width")),
          qty: Math.max(1, Math.round(num(f.get("qty"), 1))),
          material: String(f.get("material")),
          grain: f.get("grain") === "on",
          edges: { L1: f.get("edge_L1") === "on", L2: f.get("edge_L2") === "on", W1: f.get("edge_W1") === "on", W2: f.get("edge_W2") === "on" },
        };
        if (next.length <= 0 || next.width <= 0) {
          toast("Length and width must be greater than 0.");
          return false;
        }
        if (isNew) state.parts.push(next);
        else state.parts = state.parts.map((x) => (x.id === next.id ? next : x));
        commit();
        toast(isNew ? `Added “${next.name}”` : `Saved “${next.name}”`);
      },
    });
  }

  function cabinetDialog(cab) {
    const isNew = !cab;
    const c = cab || { id: uid(), name: "", type: "base", ...Cutlist.CABINET_DEFAULTS.base };
    const { form } = openModal({
      title: isNew ? "Add kitchen cabinet" : "Edit cabinet",
      submitLabel: isNew ? "Add cabinet" : "Save",
      body: `
        <div class="grid cols-2">
          <label class="field">Name<input name="name" value="${esc(c.name)}" placeholder="e.g. Sink 80"></label>
          <label class="field">Type<select name="type">${Object.entries(CAB_TYPES).map(([k, v]) => `<option value="${k}" ${k === c.type ? "selected" : ""}>${v}</option>`).join("")}</select></label>
          <label class="field">Width (mm)<input name="width" inputmode="decimal" value="${c.width}"></label>
          <label class="field">Carcass height (mm)<input name="height" inputmode="decimal" value="${c.height}"></label>
          <label class="field">Depth (mm)<input name="depth" inputmode="decimal" value="${c.depth}"></label>
          <label class="field">Loose shelves<input name="shelves" type="number" min="0" step="1" value="${c.shelves}"></label>
          <label class="field">Doors<input name="doors" type="number" min="0" step="1" value="${c.doors}"></label>
          <label class="field">Drawers<input name="drawers" type="number" min="0" step="1" value="${c.drawers}"></label>
        </div>
        <p class="hint">Typical EU sizes: base 720 × 560 mm on 150 mm legs, wall 720 × 320 mm, widths in 100 mm steps (300–1000). Changing the type fills in its defaults.</p>
        <div id="cabPreview" style="margin-top:12px"></div>`,
      onSubmit(form) {
        const f = new FormData(form);
        const next = {
          id: c.id,
          name: String(f.get("name")).trim() || `${CAB_TYPES[f.get("type")].split(" ")[0]} ${num(f.get("width")) / 10}`,
          type: String(f.get("type")),
          width: num(f.get("width")),
          height: num(f.get("height")),
          depth: num(f.get("depth")),
          shelves: Math.max(0, Math.round(num(f.get("shelves")))),
          doors: Math.max(0, Math.round(num(f.get("doors")))),
          drawers: Math.max(0, Math.round(num(f.get("drawers")))),
        };
        const t = num(state.settings.carcassThickness, 18);
        if (next.width <= 2 * t || next.height <= 2 * t || next.depth <= 40) {
          toast("Cabinet is too small for the board thickness.");
          return false;
        }
        if (isNew) state.cabinets.push(next);
        else state.cabinets = state.cabinets.map((x) => (x.id === next.id ? next : x));
        commit();
        toast(isNew ? `Added cabinet “${next.name}”` : `Saved “${next.name}”`);
      },
    });

    const preview = () => {
      const f = new FormData(form);
      const tmp = { id: "preview", name: "", type: f.get("type"), width: num(f.get("width")), height: num(f.get("height")), depth: num(f.get("depth")), shelves: num(f.get("shelves")), doors: num(f.get("doors")), drawers: num(f.get("drawers")) };
      const parts = Cutlist.cabinetParts(tmp, state.settings);
      $("#cabPreview", form).innerHTML = `
        <div class="table-wrap"><table>
          <thead><tr><th>Part</th><th class="num">L</th><th class="num">W</th><th class="num">Qty</th><th>Material</th></tr></thead>
          <tbody>${parts.map((p) => `<tr><td>${esc(p.name.split(" · ").slice(1).join(" · "))}</td><td class="num">${fmt(p.length, 1)}</td><td class="num">${fmt(p.width, 1)}</td><td class="num">${p.qty}</td><td>${esc(materialById(p.material).name)}</td></tr>`).join("")}</tbody>
        </table></div>`;
    };
    form.type.addEventListener("change", () => {
      const d = Cutlist.CABINET_DEFAULTS[form.type.value];
      for (const k of ["width", "height", "depth", "shelves", "doors", "drawers"]) form[k].value = d[k];
      preview();
    });
    form.addEventListener("input", preview);
    preview();
  }

  function partInfoDialog(partId, copy, sheetNo, materialName) {
    const p = allParts().find((x) => x.id === partId);
    if (!p) return;
    const edges = ["L1", "L2", "W1", "W2"].filter((k) => p.edges && p.edges[k]).join(", ") || "none";
    openModal({
      title: p.name,
      body: `
        <div class="grid cols-2">
          <div><div class="stat-label">Size</div><div class="stat-value" style="font-size:20px">${fmt(p.length, 1)} × ${fmt(p.width, 1)} mm</div></div>
          <div><div class="stat-label">Copy</div><div class="stat-value" style="font-size:20px">${copy} / ${p.qty}</div></div>
          <div><div class="stat-label">Material</div><div>${esc(materialName)}</div></div>
          <div><div class="stat-label">Sheet</div><div>#${sheetNo}</div></div>
          <div><div class="stat-label">Edge banding</div><div>${edges}</div></div>
          <div><div class="stat-label">Grain lock</div><div>${p.grain ? "yes" : "no"}</div></div>
        </div>
        ${p.generated ? '<p class="hint">Generated from a kitchen cabinet: edit the cabinet to change it.</p>' : ""}`,
      extraButtons: p.generated ? "" : '<button class="btn" type="button" data-edit>Edit part</button>',
    }).backdrop.querySelector("[data-edit]")?.addEventListener("click", (e) => {
      e.target.closest(".modal-backdrop").querySelector("[data-close]").click();
      partDialog(state.parts.find((x) => x.id === partId));
    });
  }

  function exportDialog() {
    const { backdrop } = openModal({
      title: "Export & print",
      body: `
        <div class="grid cols-2">
          <button class="btn" type="button" data-x="csv-parts">Cut list (CSV)</button>
          <button class="btn" type="button" data-x="csv-layout">Sheet layout (CSV)</button>
          <button class="btn" type="button" data-x="print-plan">Print cutting plan</button>
          <button class="btn" type="button" data-x="print-labels">Print part labels</button>
          <button class="btn" type="button" data-x="json">Save project file (JSON)</button>
          <button class="btn" type="button" data-x="import">Open project file…</button>
        </div>
        <p class="hint">CSV uses a semicolon separator and a UTF-8 BOM, so Excel opens it correctly with European number formats.</p>
        <input type="file" accept="application/json,.json" hidden data-file>`,
    });
    backdrop.addEventListener("click", (e) => {
      const b = e.target.closest("[data-x]");
      if (!b) return;
      const x = b.dataset.x;
      if (x === "csv-parts") downloadCsvParts();
      else if (x === "csv-layout") downloadCsvLayout();
      else if (x === "print-plan") printMode("plan");
      else if (x === "print-labels") printMode("labels");
      else if (x === "json") download(`${slug(state.name)}.cutlist.json`, JSON.stringify(state, null, 2), "application/json");
      else if (x === "import") $("[data-file]", backdrop).click();
    });
    $("[data-file]", backdrop).addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!Array.isArray(data.parts) || !Array.isArray(data.materials)) throw new Error("not a cutlist file");
        state = { ...defaultState(), ...data };
        commit();
        toast(`Opened “${state.name}”`);
        backdrop.querySelector("[data-close]").click();
      } catch (err) {
        toast("Could not open file: " + err.message);
      }
    });
  }

  function helpDialog() {
    openModal({
      title: "How cutlist works",
      wide: true,
      body: `
        <ol style="margin:0;padding-left:20px;display:grid;gap:6px">
          <li><b>Materials &amp; settings:</b> set your board size (default 2800 × 2070 mm), saw kerf and edge trim.</li>
          <li><b>Kitchen cabinets:</b> add units; all carcass, back and front parts are generated for you.</li>
          <li><b>Parts:</b> add any extra pieces (plinth, end panels, shelves). Length always runs along the grain.</li>
          <li><b>Cutting plan:</b> the optimizer tries 32 strategies and keeps the layout with the fewest sheets and the biggest reusable offcut.</li>
          <li><b>Export:</b> print the plan and part labels for the workshop, or send the CSV to a panel-cutting service.</li>
        </ol>
        <h3 style="margin:18px 0 6px;font-size:15px">Assumptions (check before cutting)</h3>
        <ul style="margin:0;padding-left:20px;display:grid;gap:4px" class="muted">
          <li>Frameless (European) carcasses: sides full height, bottom/top between the sides, base units have two 100 mm top rails.</li>
          <li>Back panel is applied to the rear (W − 4 × H − 4 mm). If you use a groove, adjust the size by hand.</li>
          <li>Full-overlay fronts with a uniform gap (default 3 mm). Drawer boxes are not generated.</li>
          <li>All cuts are guillotine cuts (edge to edge), so they work on a panel saw or track saw.</li>
        </ul>
        <h3 style="margin:18px 0 6px;font-size:15px">Keyboard</h3>
        <p class="muted" style="margin:0"><kbd>N</kbd> new part · <kbd>K</kbd> new cabinet · <kbd>[</kbd> toggle sidebar · <kbd>1</kbd>–<kbd>6</kbd> switch view · <kbd>Esc</kbd> close window</p>`,
    });
  }

  // ------------------------------------------------------------------ export

  function slug(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "cutlist";
  }

  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast("Downloaded " + name);
  }

  const csvCell = (v) => {
    const s = String(v ?? "");
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csvNum = (n) => String(Math.round(n * 10) / 10).replace(".", ",");
  const toCsv = (rows) => "\uFEFF" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n");

  function downloadCsvParts() {
    const rows = [["Part", "Material", "Length (mm)", "Width (mm)", "Qty", "Grain lock", "L1", "L2", "W1", "W2"]];
    for (const p of allParts()) {
      const e = p.edges || {};
      rows.push([p.name, materialById(p.material).name, csvNum(p.length), csvNum(p.width), p.qty, p.grain ? "yes" : "no", e.L1 ? 1 : 0, e.L2 ? 1 : 0, e.W1 ? 1 : 0, e.W2 ? 1 : 0]);
    }
    download(`${slug(state.name)}-cutlist.csv`, toCsv(rows), "text/csv");
  }

  function downloadCsvLayout() {
    const rows = [["Material", "Sheet", "Part", "Copy", "X (mm)", "Y (mm)", "Length (mm)", "Width (mm)", "Rotated"]];
    for (const g of computePlan().byMaterial) {
      if (!g.result) continue;
      g.result.sheets.forEach((s, i) => {
        for (const p of s.placed) rows.push([g.material.name, i + 1, p.name, `${p.copy}/${p.qty}`, csvNum(p.x), csvNum(p.y), csvNum(p.w), csvNum(p.h), p.rotated ? "yes" : "no"]);
      });
    }
    download(`${slug(state.name)}-layout.csv`, toCsv(rows), "text/csv");
  }

  function printMode(mode) {
    if (mode === "labels") renderLabels();
    else go("plan");
    document.body.classList.add("print-" + mode);
    const done = () => {
      document.body.classList.remove("print-" + mode);
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    setTimeout(() => window.print(), 50);
  }

  // ------------------------------------------------------------------ rendering

  function hue(str) {
    let h = 0;
    for (const ch of String(str)) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return h;
  }

  function sheetSvg(material, sheet, index) {
    const L = material.length;
    const Wd = material.width;
    const stroke = Math.max(L, Wd) / 400;
    const offcuts = sheet.offcuts.map((r) => `
      <rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="url(#hatch)" stroke="rgba(34,197,94,.55)" stroke-width="${stroke}" stroke-dasharray="${stroke * 4}"><title>Offcut ${fmt(r.w)} × ${fmt(r.h)} mm</title></rect>`).join("");
    const parts = sheet.placed.map((p) => {
      const fs = Math.max(18, Math.min(p.w / 9, p.h / 3.2, 64));
      const showText = p.w > fs * 4 && p.h > fs * 1.6;
      const showDims = showText && p.h > fs * 3;
      const name = p.name.length > p.w / (fs * 0.55) ? p.name.slice(0, Math.max(3, Math.floor(p.w / (fs * 0.55)) - 1)) + "…" : p.name;
      return `
        <g class="part" data-part="${esc(p.partId)}" data-copy="${p.copy}" data-sheet="${index + 1}" tabindex="0" role="button" aria-label="${esc(p.name)} ${fmt(p.w)} by ${fmt(p.h)} millimetres">
          <rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="hsla(${hue(p.partId)},70%,58%,.55)" stroke="rgba(255,255,255,.85)" stroke-width="${stroke}"/>
          ${showText ? `<text x="${p.x + p.w / 2}" y="${p.y + p.h / 2 - (showDims ? fs * 0.35 : -fs * 0.35)}" font-size="${fs}" text-anchor="middle" fill="#fff" font-weight="600">${esc(name)}</text>` : ""}
          ${showDims ? `<text x="${p.x + p.w / 2}" y="${p.y + p.h / 2 + fs * 0.95}" font-size="${fs * 0.85}" text-anchor="middle" fill="rgba(255,255,255,.85)">${fmt(p.w)} × ${fmt(p.h)}${p.rotated ? " ↻" : ""}</text>` : ""}
          <title>${esc(p.name)} (${p.copy}/${p.qty}) ${fmt(p.w)} × ${fmt(p.h)} mm${p.rotated ? ", rotated" : ""}</title>
        </g>`;
    }).join("");
    return `
      <svg class="sheet-svg" viewBox="0 0 ${L} ${Wd}" role="img" aria-label="Sheet ${index + 1} layout">
        <defs><pattern id="hatch" width="40" height="40" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="40" height="40" fill="rgba(34,197,94,.08)"/><line x1="0" y1="0" x2="0" y2="40" stroke="rgba(34,197,94,.35)" stroke-width="8"/></pattern></defs>
        <rect width="${L}" height="${Wd}" fill="rgba(255,255,255,.06)" stroke="rgba(255,255,255,.35)" stroke-width="${stroke}"/>
        ${material.grain ? `<path d="M${L * 0.02} ${Wd * 0.04}h${L * 0.08}m-${L * 0.015} -${Wd * 0.012}l${L * 0.015} ${Wd * 0.012}l-${L * 0.015} ${Wd * 0.012}" stroke="rgba(255,255,255,.5)" stroke-width="${stroke * 1.5}" fill="none"/>` : ""}
        ${offcuts}${parts}
      </svg>`;
  }

  function renderPlan() {
    const el = $("#view-plan");
    const plan = computePlan();
    const groups = plan.byMaterial.filter((g) => g.result);
    if (!groups.length) {
      el.innerHTML = `
        <div class="glass-panel empty">
          <h2>No parts yet</h2>
          <p>Add kitchen cabinets or single parts, and the cutting plan appears here.</p>
          <p style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
            <button class="btn primary" type="button" data-action="add-cabinet">Add cabinet</button>
            <button class="btn" type="button" data-action="add-part">Add part</button>
            <button class="btn" type="button" data-action="demo">Load demo kitchen</button>
          </p>
        </div>`;
      return;
    }
    const sheets = groups.reduce((s, g) => s + g.result.sheetCount, 0);
    const used = groups.reduce((s, g) => s + g.result.usedArea, 0);
    const total = groups.reduce((s, g) => s + g.result.totalArea, 0);
    const pieces = groups.reduce((s, g) => s + g.result.partCount, 0);
    const edges = edgeTotals(plan.parts);
    const cur = esc(state.settings.currency);
    const boardCost = groups.reduce((s, g) => s + g.result.sheetCount * num(g.material.price), 0);
    const cost = boardCost + edges.meters * num(state.settings.edgePrice);
    const unplaced = groups.flatMap((g) => g.result.unplaced.map((u) => ({ ...u, material: g.material })));
    const offcutCount = groups.reduce((s, g) => s + g.result.sheets.reduce((a, sh) => a + sh.offcuts.length, 0), 0);

    el.innerHTML = `
      <div class="print-only"><h1>${esc(state.name)}: cutting plan</h1><p>Kerf ${state.settings.kerf} mm · trim ${state.settings.trim} mm · ${new Date().toLocaleDateString()}</p></div>
      ${unplaced.length ? `<div class="warn-box">⚠ ${unplaced.length} piece(s) do not fit on their sheet: ${unplaced.map((u) => esc(u.name)).join(", ")}. Check sizes or use a bigger board.</div>` : ""}
      <div class="stats">
        <div class="glass-panel stat"><div class="stat-label">Sheets</div><div class="stat-value">${sheets}</div><div class="stat-sub">${groups.length} material(s)</div></div>
        <div class="glass-panel stat"><div class="stat-label">Yield</div><div class="stat-value">${fmt((used / total) * 100, 1)}%</div><div class="stat-sub">waste ${fmt((total - used) / 1e6, 2)} m²</div></div>
        <div class="glass-panel stat"><div class="stat-label">Pieces</div><div class="stat-value">${pieces}</div><div class="stat-sub">${offcutCount} reusable offcut(s)</div></div>
        <div class="glass-panel stat"><div class="stat-label">Edge banding</div><div class="stat-value">${fmt(edges.meters, 1)} m</div><div class="stat-sub">incl. ${fmt(state.settings.edgeWaste)}% extra</div></div>
        <div class="glass-panel stat"><div class="stat-label">Est. cost</div><div class="stat-value">${cost > 0 ? fmt(cost) + " " + cur : "–"}</div><div class="stat-sub">${cost > 0 ? "boards + edging" : "set prices in Materials"}</div></div>
      </div>
      ${groups.map((g) => `
        <div class="glass-panel">
          <div class="material-head">
            <h2>${esc(g.material.name)}</h2>
            <span class="muted">${g.material.length} × ${g.material.width} mm · ${g.result.sheetCount} sheet(s) · yield ${fmt(g.result.utilization * 100, 1)}%${g.material.grain ? " · grain →" : ""}</span>
          </div>
          <div class="sheets">
            ${g.result.sheets.map((s, i) => `
              <div class="sheet-card">
                <header><span>Sheet ${i + 1} / ${g.result.sheetCount}</span><span>${s.placed.length} pcs · ${fmt(s.utilization * 100, 1)}%</span></header>
                ${sheetSvg(g.material, s, i)}
              </div>`).join("")}
          </div>
        </div>`).join("")}
      <p class="hint no-print">Click a piece for details. Hatched green areas are offcuts of at least ${state.settings.minOffcut} mm on the short side: label and keep them.</p>`;

    el.querySelectorAll(".part").forEach((g) => {
      const openInfo = () => {
        const mat = groups.find((x) => x.parts.some((p) => p.id === g.dataset.part));
        partInfoDialog(g.dataset.part, g.dataset.copy, g.dataset.sheet, mat ? mat.material.name : "");
      };
      g.addEventListener("click", openInfo);
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openInfo(); } });
    });
  }

  function edgeChipButtons(p, editable) {
    return `<span class="edges">${["L1", "L2", "W1", "W2"].map((k) => editable
      ? `<button type="button" class="edge-chip ${p.edges && p.edges[k] ? "on" : ""}" data-edge="${k}" aria-pressed="${Boolean(p.edges && p.edges[k])}">${k}</button>`
      : `<span class="edge-chip ${p.edges && p.edges[k] ? "on" : ""}">${k}</span>`).join("")}</span>`;
  }

  function renderParts() {
    const el = $("#view-parts");
    const generated = allParts().filter((p) => p.generated);
    el.innerHTML = `
      <div class="glass-panel">
        <div class="material-head"><h2>Your parts</h2><span class="muted">${state.parts.length} row(s) · edits save automatically</span>
          <button class="btn primary" type="button" data-action="add-part" style="margin-left:auto"><svg><use href="#i-plus"/></svg>Add part</button></div>
        ${state.parts.length ? `
        <div class="table-wrap"><table>
          <thead><tr><th>Name</th><th class="num">Length</th><th class="num">Width</th><th class="num">Qty</th><th>Material</th><th>Grain</th><th>Edges</th><th></th></tr></thead>
          <tbody>${state.parts.map((p) => `
            <tr data-id="${esc(p.id)}">
              <td><input class="name" data-f="name" value="${esc(p.name)}" aria-label="Name"></td>
              <td><input data-f="length" inputmode="decimal" value="${p.length}" aria-label="Length"></td>
              <td><input data-f="width" inputmode="decimal" value="${p.width}" aria-label="Width"></td>
              <td><input data-f="qty" type="number" min="1" value="${p.qty}" aria-label="Quantity" style="min-width:60px"></td>
              <td><select data-f="material" aria-label="Material">${materialOptions(p.material)}</select></td>
              <td><input type="checkbox" data-f="grain" ${p.grain ? "checked" : ""} aria-label="Grain lock"></td>
              <td>${edgeChipButtons(p, true)}</td>
              <td><button class="icon-btn" type="button" data-del aria-label="Delete ${esc(p.name)}"><svg><use href="#i-close"/></svg></button></td>
            </tr>`).join("")}</tbody>
        </table></div>` : '<p class="empty">No manual parts. Use “Add part” for shelves, plinths, end panels…</p>'}
      </div>
      <div class="glass-panel">
        <div class="material-head"><h2>Generated from cabinets</h2><span class="muted">${generated.length} row(s) · edit them in Kitchen cabinets</span></div>
        ${generated.length ? `
        <div class="table-wrap"><table>
          <thead><tr><th>Name</th><th class="num">Length</th><th class="num">Width</th><th class="num">Qty</th><th>Material</th><th>Edges</th></tr></thead>
          <tbody>${generated.map((p) => `<tr><td>${esc(p.name)}</td><td class="num">${fmt(p.length, 1)}</td><td class="num">${fmt(p.width, 1)}</td><td class="num">${p.qty}</td><td>${esc(materialById(p.material).name)}</td><td>${edgeChipButtons(p, false)}</td></tr>`).join("")}</tbody>
        </table></div>` : '<p class="empty">No cabinets yet.</p>'}
      </div>`;

    el.querySelectorAll("tr[data-id]").forEach((tr) => {
      const part = state.parts.find((p) => p.id === tr.dataset.id);
      tr.addEventListener("change", (e) => {
        const f = e.target.dataset.f;
        if (!f) return;
        if (f === "grain") part.grain = e.target.checked;
        else if (f === "name" || f === "material") part[f] = e.target.value;
        else if (f === "qty") part.qty = Math.max(1, Math.round(num(e.target.value, 1)));
        else part[f] = Math.max(0, num(e.target.value));
        commit();
      });
      tr.addEventListener("click", (e) => {
        const chip = e.target.closest("[data-edge]");
        if (chip) {
          part.edges = { ...part.edges, [chip.dataset.edge]: !(part.edges || {})[chip.dataset.edge] };
          commit();
        } else if (e.target.closest("[data-del]")) {
          state.parts = state.parts.filter((p) => p.id !== part.id);
          commit();
          toast(`Deleted “${part.name}”`);
        }
      });
    });
  }

  function cabinetSketch(c) {
    const s = 100 / Math.max(c.width, c.height);
    const w = c.width * s;
    const h = c.height * s;
    const x0 = (110 - w) / 2;
    const y0 = (105 - h) / 2;
    let fronts = "";
    if (c.drawers > 0) {
      const dh = h / c.drawers;
      for (let i = 0; i < c.drawers; i++) fronts += `<rect x="${x0 + 1}" y="${y0 + i * dh + 1}" width="${w - 2}" height="${dh - 2}" rx="1.5" fill="rgba(168,85,247,.35)" stroke="rgba(255,255,255,.6)"/><line x1="${x0 + w / 2 - 6}" x2="${x0 + w / 2 + 6}" y1="${y0 + i * dh + 5}" y2="${y0 + i * dh + 5}" stroke="#fff" stroke-width="1.5"/>`;
    } else if (c.doors > 0) {
      const dw = w / c.doors;
      for (let i = 0; i < c.doors; i++) fronts += `<rect x="${x0 + i * dw + 1}" y="${y0 + 1}" width="${dw - 2}" height="${h - 2}" rx="1.5" fill="rgba(56,189,248,.3)" stroke="rgba(255,255,255,.6)"/>`;
    }
    return `<svg class="cab-svg" viewBox="0 0 110 105" aria-hidden="true"><rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="rgba(255,255,255,.08)" stroke="rgba(255,255,255,.5)"/>${fronts}</svg>`;
  }

  function renderKitchen() {
    const el = $("#view-kitchen");
    const runLength = state.cabinets.filter((c) => c.type !== "wall").reduce((s, c) => s + num(c.width), 0);
    const wallLength = state.cabinets.filter((c) => c.type === "wall").reduce((s, c) => s + num(c.width), 0);
    el.innerHTML = `
      <div class="glass-panel">
        <div class="material-head"><h2>Cabinets</h2>
          <span class="muted">${state.cabinets.length} unit(s) · floor run ${fmt(runLength)} mm · wall run ${fmt(wallLength)} mm</span>
          <span style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">
            ${state.cabinets.length ? "" : '<button class="btn" type="button" data-action="demo">Load demo kitchen</button>'}
            <button class="btn primary" type="button" data-action="add-cabinet"><svg><use href="#i-plus"/></svg>Add cabinet</button>
          </span></div>
        <p class="hint" style="margin-top:0">Board ${state.settings.carcassThickness} mm · front gap ${state.settings.frontGap} mm. Worktop length needed ≈ floor run + overhangs (usually +20 mm per open end).</p>
      </div>
      ${state.cabinets.length ? `<div class="cards">${state.cabinets.map((c) => {
        const n = Cutlist.cabinetParts(c, state.settings).reduce((s, p) => s + p.qty, 0);
        return `
          <div class="glass-panel cab-card" data-id="${esc(c.id)}">
            ${cabinetSketch(c)}
            <h3>${esc(c.name)}</h3>
            <div class="muted" style="font-size:13px">${CAB_TYPES[c.type]} · ${c.width} × ${c.height} × ${c.depth} mm</div>
            <div class="muted" style="font-size:13px">${n} pieces · ${c.shelves} shelf · ${c.doors} door · ${c.drawers} drawer</div>
            <div class="actions">
              <button class="btn" type="button" data-edit>Edit</button>
              <button class="btn" type="button" data-dup>Duplicate</button>
              <button class="icon-btn" type="button" data-del aria-label="Delete ${esc(c.name)}"><svg><use href="#i-close"/></svg></button>
            </div>
          </div>`;
      }).join("")}</div>` : '<div class="glass-panel empty">No cabinets yet. Start with “Add cabinet” or load the demo kitchen.</div>'}`;

    el.querySelectorAll(".cab-card").forEach((card) => {
      const cab = state.cabinets.find((c) => c.id === card.dataset.id);
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-edit]")) cabinetDialog(cab);
        else if (e.target.closest("[data-dup]")) {
          state.cabinets.splice(state.cabinets.indexOf(cab) + 1, 0, { ...cab, id: uid(), name: cab.name + " copy" });
          commit();
          toast(`Duplicated “${cab.name}”`);
        } else if (e.target.closest("[data-del]")) {
          state.cabinets = state.cabinets.filter((c) => c.id !== cab.id);
          commit();
          toast(`Deleted “${cab.name}”`);
        }
      });
    });
  }

  function renderMaterials() {
    const el = $("#view-materials");
    const s = state.settings;
    el.innerHTML = `
      <div class="glass-panel">
        <div class="material-head"><h2>Boards</h2><span class="muted">Length runs along the grain</span>
          <button class="btn" type="button" data-add-mat style="margin-left:auto"><svg><use href="#i-plus"/></svg>Add board</button></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Name</th><th class="num">Length</th><th class="num">Width</th><th class="num">Thick.</th><th>Grain</th><th class="num">Price / sheet</th><th></th></tr></thead>
          <tbody>${state.materials.map((m) => `
            <tr data-id="${esc(m.id)}">
              <td><input class="name" data-f="name" value="${esc(m.name)}" aria-label="Name"></td>
              <td><input data-f="length" inputmode="decimal" value="${m.length}" aria-label="Length"></td>
              <td><input data-f="width" inputmode="decimal" value="${m.width}" aria-label="Width"></td>
              <td><input data-f="thickness" inputmode="decimal" value="${m.thickness}" aria-label="Thickness" style="min-width:56px"></td>
              <td><input type="checkbox" data-f="grain" ${m.grain ? "checked" : ""} aria-label="Has grain"></td>
              <td><input data-f="price" inputmode="decimal" value="${m.price}" aria-label="Price per sheet"></td>
              <td>${["carcass", "front", "back"].includes(m.id) ? "" : `<button class="icon-btn" type="button" data-del aria-label="Delete ${esc(m.name)}"><svg><use href="#i-close"/></svg></button>`}</td>
            </tr>`).join("")}</tbody>
        </table></div>
        <p class="hint">Common EU chipboard: 2800 × 2070 mm. Plywood is often 2500 × 1250 mm. Cabinets use “carcass”, “front” and “back”.</p>
      </div>
      <div class="glass-panel">
        <h2>Cutting &amp; cabinet settings</h2>
        <form class="grid cols-4" id="settingsForm">
          <label class="field">Saw kerf (mm)<input name="kerf" inputmode="decimal" value="${s.kerf}"></label>
          <label class="field">Edge trim per side (mm)<input name="trim" inputmode="decimal" value="${s.trim}"></label>
          <label class="field">Min. offcut short side (mm)<input name="minOffcut" inputmode="decimal" value="${s.minOffcut}"></label>
          <label class="field">Carcass board (mm)<input name="carcassThickness" inputmode="decimal" value="${s.carcassThickness}"></label>
          <label class="field">Front gap (mm)<input name="frontGap" inputmode="decimal" value="${s.frontGap}"></label>
          <label class="field">Edge banding extra (%)<input name="edgeWaste" inputmode="decimal" value="${s.edgeWaste}"></label>
          <label class="field">Edge banding price / m<input name="edgePrice" inputmode="decimal" value="${s.edgePrice}"></label>
          <label class="field">Currency<input name="currency" value="${esc(s.currency)}" maxlength="5"></label>
        </form>
        <p class="hint">Panel saws usually cut 3.2–4.4 mm. Factory board edges are often chipped: 10 mm trim per side is a safe default.</p>
      </div>`;

    el.querySelectorAll("tr[data-id]").forEach((tr) => {
      const m = state.materials.find((x) => x.id === tr.dataset.id);
      tr.addEventListener("change", (e) => {
        const f = e.target.dataset.f;
        if (f === "grain") m.grain = e.target.checked;
        else if (f === "name") m.name = e.target.value;
        else if (f) m[f] = Math.max(0, num(e.target.value));
        commit();
      });
      tr.querySelector("[data-del]")?.addEventListener("click", () => {
        state.materials = state.materials.filter((x) => x.id !== m.id);
        state.parts.forEach((p) => { if (p.material === m.id) p.material = "carcass"; });
        commit();
      });
    });
    $("[data-add-mat]", el).addEventListener("click", () => {
      state.materials.push({ id: uid(), name: "18 mm birch plywood", length: 2500, width: 1250, thickness: 18, grain: true, price: 0 });
      commit();
    });
    $("#settingsForm", el).addEventListener("change", (e) => {
      const { name, value } = e.target;
      state.settings[name] = name === "currency" ? value.trim() : Math.max(0, num(value));
      commit();
    });
  }

  function renderEdging() {
    const el = $("#view-edging");
    const parts = allParts().filter((p) => Cutlist.edgeLength(p) > 0);
    const totals = edgeTotals(parts);
    const byMat = state.materials.map((m) => {
      const ps = parts.filter((p) => materialById(p.material).id === m.id);
      return { m, ...edgeTotals(ps) };
    }).filter((x) => x.mm > 0);
    el.innerHTML = `
      <div class="stats">
        <div class="glass-panel stat"><div class="stat-label">Net length</div><div class="stat-value">${fmt(totals.rawMeters, 2)} m</div></div>
        <div class="glass-panel stat"><div class="stat-label">To buy</div><div class="stat-value">${fmt(totals.meters, 1)} m</div><div class="stat-sub">+${fmt(state.settings.edgeWaste)}% for trimming</div></div>
        <div class="glass-panel stat"><div class="stat-label">Cost</div><div class="stat-value">${num(state.settings.edgePrice) > 0 ? fmt(totals.meters * num(state.settings.edgePrice)) + " " + esc(state.settings.currency) : "–"}</div></div>
      </div>
      <div class="glass-panel">
        <h2>By board</h2>
        ${byMat.length ? `<div class="table-wrap"><table><thead><tr><th>Board</th><th class="num">Net (m)</th><th class="num">To buy (m)</th></tr></thead>
          <tbody>${byMat.map((x) => `<tr><td>${esc(x.m.name)}</td><td class="num">${fmt(x.rawMeters, 2)}</td><td class="num">${fmt(x.meters, 1)}</td></tr>`).join("")}</tbody></table></div>` : '<p class="empty">No banded edges yet.</p>'}
      </div>
      <div class="glass-panel">
        <h2>By part</h2>
        ${parts.length ? `<div class="table-wrap"><table><thead><tr><th>Part</th><th>Edges</th><th class="num">Qty</th><th class="num">Total (mm)</th></tr></thead>
          <tbody>${parts.map((p) => `<tr><td>${esc(p.name)}</td><td>${edgeChipButtons(p, false)}</td><td class="num">${p.qty}</td><td class="num">${fmt(Cutlist.edgeLength(p))}</td></tr>`).join("")}</tbody></table></div>` : '<p class="empty">Mark edges on the Parts page.</p>'}
        <p class="hint">Rule of thumb: 0.4–0.8 mm PVC/ABS on carcass edges, 1–2 mm on fronts and door edges that get knocked.</p>
      </div>`;
  }

  function renderProjects() {
    const el = $("#view-projects");
    const projects = load(STORE_PROJECTS) || {};
    const names = Object.keys(projects).sort();
    el.innerHTML = `
      <div class="glass-panel">
        <h2>Current project</h2>
        <form class="grid cols-2" id="projForm">
          <label class="field">Project name<input name="name" value="${esc(state.name)}"></label>
          <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">
            <button class="btn primary" type="submit">Save to browser</button>
            <button class="btn" type="button" data-new>New project</button>
            <button class="btn" type="button" data-action="demo">Load demo</button>
          </div>
        </form>
        <p class="hint">Projects are stored only in this browser (localStorage). Use Export → project file to back up or move to another device.</p>
      </div>
      <div class="glass-panel">
        <h2>Saved projects</h2>
        ${names.length ? `<div class="table-wrap"><table><thead><tr><th>Name</th><th class="num">Cabinets</th><th class="num">Parts</th><th></th></tr></thead>
          <tbody>${names.map((n) => `<tr data-name="${esc(n)}"><td>${esc(n)}</td><td class="num">${projects[n].cabinets.length}</td><td class="num">${projects[n].parts.length}</td>
            <td style="display:flex;gap:6px;justify-content:flex-end"><button class="btn" type="button" data-open>Open</button><button class="btn danger" type="button" data-del>Delete</button></td></tr>`).join("")}</tbody></table></div>` : '<p class="empty">Nothing saved yet.</p>'}
      </div>`;

    $("#projForm", el).addEventListener("submit", (e) => {
      e.preventDefault();
      state.name = new FormData(e.target).get("name").trim() || "Untitled project";
      projects[state.name] = state;
      localStorage.setItem(STORE_PROJECTS, JSON.stringify(projects));
      commit();
      toast(`Saved “${state.name}”`);
    });
    $("[data-new]", el).addEventListener("click", () => {
      openModal({
        title: "Start a new project?",
        body: "<p>The current project stays in “Saved projects” only if you saved it. Unsaved changes will be replaced.</p>",
        submitLabel: "Start new",
        onSubmit() {
          state = defaultState();
          commit();
          toast("New project");
        },
      });
    });
    el.querySelectorAll("tr[data-name]").forEach((tr) => {
      const n = tr.dataset.name;
      tr.querySelector("[data-open]").addEventListener("click", () => {
        state = { ...defaultState(), ...structuredClone(projects[n]) };
        commit();
        toast(`Opened “${n}”`);
      });
      tr.querySelector("[data-del]").addEventListener("click", () => {
        openModal({
          title: `Delete “${n}”?`,
          body: "<p>This removes the saved copy from this browser. It cannot be undone.</p>",
          submitLabel: "Delete",
          onSubmit() {
            delete projects[n];
            localStorage.setItem(STORE_PROJECTS, JSON.stringify(projects));
            render();
            toast(`Deleted “${n}”`);
          },
        });
      });
    });
  }

  function renderLabels() {
    const plan = computePlan();
    const el = $("#view-labels");
    const cards = [];
    for (const g of plan.byMaterial) {
      if (!g.result) continue;
      g.result.sheets.forEach((s, i) => {
        for (const p of s.placed) {
          const part = plan.parts.find((x) => x.id === p.partId) || {};
          const edges = ["L1", "L2", "W1", "W2"].filter((k) => part.edges && part.edges[k]).join(" ") || "–";
          cards.push(`<div class="label-card"><strong>${esc(p.name)}</strong>${fmt(part.length, 1)} × ${fmt(part.width, 1)} mm · ${p.copy}/${p.qty}<br>${esc(g.material.name)} · sheet ${i + 1}<br>Edges: ${edges}</div>`);
        }
      });
    }
    el.innerHTML = `<h1 class="print-only">${esc(state.name)}: part labels</h1><div class="labels">${cards.join("")}</div>`;
  }

  function render() {
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + view));
    document.querySelectorAll(".nav-btn").forEach((b) => {
      if (b.dataset.view === view) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    $("#viewTitle").textContent = VIEW_TITLES[view];
    $("#projectName").textContent = state.name;
    document.title = `${VIEW_TITLES[view]} · ${state.name} · cutlist`;

    const plan = computePlan();
    const sheets = plan.byMaterial.reduce((s, g) => s + (g.result ? g.result.sheetCount : 0), 0);
    $("#badge-plan").textContent = sheets ? `${sheets} sh` : "";
    $("#badge-parts").textContent = plan.parts.length || "";
    $("#badge-kitchen").textContent = state.cabinets.length || "";
    const em = edgeTotals(plan.parts).meters;
    $("#badge-edging").textContent = em ? `${fmt(em)} m` : "";

    ({ plan: renderPlan, parts: renderParts, kitchen: renderKitchen, materials: renderMaterials, edging: renderEdging, projects: renderProjects })[view]();
  }

  // ------------------------------------------------------------------ events

  document.addEventListener("click", (e) => {
    const nav = e.target.closest("[data-view]");
    if (nav) return go(nav.dataset.view);
    const act = e.target.closest("[data-action]");
    if (!act) return;
    const a = act.dataset.action;
    if (a === "add-part") partDialog();
    else if (a === "add-cabinet") cabinetDialog();
    else if (a === "export") exportDialog();
    else if (a === "help") helpDialog();
    else if (a === "demo") {
      const load = () => { state = demoState(); commit(); toast("Demo kitchen loaded"); };
      if (state.parts.length || state.cabinets.length) {
        openModal({ title: "Replace current project?", body: "<p>The demo kitchen replaces what is on screen now.</p>", submitLabel: "Load demo", onSubmit: load });
      } else load();
    }
  });

  $("#collapseBtn").addEventListener("click", () => setCollapsed(!app.classList.contains("collapsed")));
  $("#menuBtn").addEventListener("click", () => setDrawer(!app.classList.contains("drawer-open")));
  $("#scrim").addEventListener("click", () => setDrawer(false));
  window.addEventListener("hashchange", () => go(location.hash.slice(1)));

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (modalStack.length) modalStack[modalStack.length - 1]();
      else setDrawer(false);
      return;
    }
    if (modalStack.length || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) return;
    const views = Object.keys(VIEW_TITLES);
    if (e.key === "n" || e.key === "N") { e.preventDefault(); partDialog(); }
    else if (e.key === "k" || e.key === "K") { e.preventDefault(); cabinetDialog(); }
    else if (e.key === "?") helpDialog();
    else if (e.key === "[") isMobile() ? setDrawer(!app.classList.contains("drawer-open")) : setCollapsed(!app.classList.contains("collapsed"));
    else if (/^[1-6]$/.test(e.key)) go(views[Number(e.key) - 1]);
  });

  setCollapsed(localStorage.getItem(STORE_SIDEBAR) === "1");
  render();
})();
