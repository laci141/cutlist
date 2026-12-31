/* cutlist UI controller: state, views, modals, export. Depends on Cutlist (lib.js). */
(function () {
  "use strict";

  const STORE_CURRENT = "cutlist.current.v1";
  const STORE_PROJECTS = "cutlist.projects.v1";
  const STORE_SIDEBAR = "cutlist.sidebar.v1";
  const STORE_LANG = "cutlist.lang.v1";

  const t = I18n.t;
  const VIEWS = ["plan", "parts", "kitchen", "layout", "view3d", "drill", "hardware", "materials", "edging", "projects"];
  const viewTitle = (v) => t("nav." + v);
  const CAB_KEYS = Object.values(Cutlist.CATEGORIES).flat();
  const isTable = (type) => Cutlist.TABLE_TYPES.includes(type);
  const isBed = (type) => type === "bed";
  const noCarcass = (type) => isTable(type) || isBed(type); // no sides/doors/feet of a cabinet
  const isCorner = (type) => type === "cornerL" || type === "cornerBlind";
  const bedOf = (c) => { const m = Cutlist.cabinetRoles(c).materials; return Cutlist.bedGeometry(c, thickOf(m.sideL), thickOf(m.sideR), thickOf(m.front), thickOf(m.body)); };
  let furnFilter = "";
  const cabType = (k) => t("cab.type." + k);
  const DEFAULT_MATS = ["carcass", "front", "back", "plywood", "decor21", "mdf", "worktop", "drawer16"];

  /** Default edge band names follow the language unless the user renamed them. */
  function ebName(e) {
    if (!e) return t("cab.noEdge");
    for (const key of ["eb.white", "eb.decor"]) {
      if (I18n.LANGS.some((l) => I18n.STRINGS[l][key] === e.name)) return t(key);
    }
    return e.name;
  }

  /** Shows default board names in the current language unless the user renamed them. */
  function matName(m) {
    if (!m) return "";
    for (const id of DEFAULT_MATS) {
      const key = "mat." + id;
      // default names follow the language and the board's real thickness
      if (I18n.LANGS.some((l) => I18n.STRINGS[l][key] === m.name)) return t(key).replace(/^\d+(?:[.,]\d+)? mm/, `${fmtThick(m.thickness)} mm`);
    }
    return m.name;
  }

  const fmtThick = (v) => String(Math.round(num(v) * 10) / 10).replace(".", I18n.lang() === "en" ? "." : ",");

  /** Common board thicknesses (mm); stock is usually 18/19, others on request. */
  const THICKNESSES = [3, 6, 8, 10, 12, 16, 18, 19, 21, 22, 25, 28, 38];

  /** Board presets for the Add board dialog: name key, size, thickness, grain. */
  const BOARD_PRESETS = [
    { key: "carcass", length: 2800, width: 2070, thickness: 18, grain: false },
    { key: "front", length: 2800, width: 2070, thickness: 18, grain: true },
    { key: "decor21", length: 2800, width: 2070, thickness: 21, grain: true },
    { key: "mdf", length: 2800, width: 2070, thickness: 19, grain: false },
    { key: "plywood", length: 2500, width: 1250, thickness: 18, grain: true },
    { key: "back", length: 2800, width: 2070, thickness: 3, grain: false },
  ];

  /** Generated part names: "<cabinet> · <translated part>". */
  function partName(p) {
    if (!p.partKey) return p.name;
    const label = p.name.split(" · ")[0];
    return `${label} · ${t("pn." + p.partKey)}`;
  }

  /** Built-in project names (untitled, demo) follow the language; user names stay as typed. */
  function projectLabel(n) {
    for (const key of ["proj.untitled", "proj.demoName"]) {
      if (I18n.LANGS.some((l) => I18n.STRINGS[l][key] === n)) return t(key);
    }
    return n;
  }

  const uid = () => Math.random().toString(36).slice(2, 10);
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (v, d = 0) => {
    const n = Number(String(v).replace(",", "."));
    return Number.isFinite(n) ? n : d;
  };
  const fmt = (n, digits = 0) => Number(n).toLocaleString(I18n.locale(), { maximumFractionDigits: digits, minimumFractionDigits: digits });

  /** One decimal only when it is needed: 60, 98.5. */
  const fmtMm = (v) => fmt(v, Number.isInteger(Math.round(v * 10) / 10) ? 0 : 1);

  function defaultState() {
    return {
      name: t("proj.untitled"),
      settings: {
        kerf: 4,
        trim: 10,
        minOffcut: 150,
        drawerClearance: 10,
        carcassThickness: 18,
        frontGap: 3,
        edgeWaste: 10,
        edgePrice: 0,
        currency: "Ft",
      },
      materials: [
        { id: "carcass", name: t("mat.carcass"), length: 2800, width: 2070, thickness: 18, grain: false, price: 0 },
        { id: "front", name: t("mat.front"), length: 2800, width: 2070, thickness: 18, grain: true, price: 0 },
        { id: "back", name: t("mat.back"), length: 2800, width: 2070, thickness: 3, grain: false, price: 0 },
        defaultWorktop(),
        defaultDrawerBoard(),
      ],
      edgebands: defaultEdgebands(),
      cabDefaults: defaultCabRoles(),
      parts: [],
      cabinets: [],
      layout: Layout.normalize(),
    };
  }

  /** Worktop board: assumption 4100 × 600 × 38 mm, the common EU stock size. */
  /** Blum drawer bottoms/backs need 16 mm board. */
  const defaultDrawerBoard = () => ({ id: "drawer16", name: t("mat.drawer16"), length: 2800, width: 2070, thickness: 16, grain: false, price: 0 });
  const defaultWorktop = () => ({ id: "worktop", name: t("mat.worktop"), length: 4100, width: 600, thickness: 38, grain: true, price: 0, trim: 0 });
  const defaultEdgebands = () => [
    { id: "eb-white", name: t("eb.white"), thickness: 0.8, price: 0 },
    { id: "eb-decor", name: t("eb.decor"), thickness: 2, price: 0 },
  ];
  const defaultCabRoles = () => ({ materials: { ...Cutlist.ROLE_DEFAULTS }, edges: { ...Cutlist.EDGE_DEFAULTS }, worktop: false });
  const BOARD_ROLES = ["sideL", "sideR", "bottom", "top", "body", "shelf", "back", "front", "worktop", "drawer"];
  const EDGE_ROLES = ["sideL", "sideR", "bottom", "top", "body", "shelf", "front", "worktop", "drawer"];

  /** Editable copy of the Blum drawer constants (user corrections kept in settings). */
  const drawerSystems = () => {
    if (!state.settings.drawerSystems) state.settings.drawerSystems = structuredClone(Cutlist.DRAWER_SYSTEMS);
    return state.settings.drawerSystems;
  };

  function demoState() {
    const s = defaultState();
    s.name = t("proj.demoName");
    const D = Cutlist.CABINET_DEFAULTS;
    s.cabinets = [
      { type: "sink", size: 80 },
      { type: "drawer", size: 60 },
      { type: "base", width: 400, size: 40 },
      { type: "wall", width: 800, doors: 2, size: 80 },
      { type: "wall", size: 60 },
      { type: "tall", size: 60 },
    ].map(({ size, ...c }) => ({ id: uid(), ...D[c.type], hingeGrid: true, ...c, name: `${t("cab.short." + c.type)} ${size}` }));
    s.parts = [
      { id: uid(), name: t("pn.plinth"), length: 2400, width: 150, qty: 1, material: "carcass", grain: true, edges: { L1: true, L2: false, W1: false, W2: false } },
      { id: uid(), name: t("pn.endPanel"), length: 870, width: 600, qty: 1, material: "front", grain: true, edges: { L1: true, L2: true, W1: true, W2: false } },
    ];
    return s;
  }

  // ------------------------------------------------------------------ state

  let state = migrate(load(STORE_CURRENT)) || defaultState();

  /** Fills fields added in later versions (legs, handles, material roles, edge bands) into older projects. */
  /** Imported or stored text must never become markup: many templates put values straight into the page. */
  function clean(v) {
    if (typeof v === "string") return v.replace(/[<>"]/g, (c) => ({ "<": "‹", ">": "›", '"': "”" })[c]);
    if (Array.isArray(v)) return v.filter((x) => x !== null).map(clean);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)]));
    return v;
  }

  function migrate(st) {
    if (!st || typeof st !== "object" || Array.isArray(st)) return null;
    const base = defaultState();
    st = clean(st);
    st.settings = { ...base.settings, ...st.settings };
    for (const k of ["parts", "cabinets"]) if (!Array.isArray(st[k])) st[k] = [];
    if (!Array.isArray(st.materials)) st.materials = base.materials;
    if (!st.materials.some((m) => m.id === "worktop")) st.materials.push(defaultWorktop());
    if (!st.materials.some((m) => m.id === "drawer16")) st.materials.push(defaultDrawerBoard());
    if (st.settings && st.settings.drawerClearance === undefined) st.settings.drawerClearance = 10;
    st.layout = Layout.normalize(st.layout);
    // finished worktop edges need no trim
    st.materials.forEach((m) => { if (m.id === "worktop" && (m.trim === undefined || m.trim === "")) m.trim = 0; });
    if (!Array.isArray(st.edgebands) || !st.edgebands.length) st.edgebands = defaultEdgebands();
    if (!st.cabDefaults) st.cabDefaults = defaultCabRoles();
    st.cabinets = st.cabinets.map((c) => {
      const roles = Cutlist.cabinetRoles(c);
      // older cabinets: own fittings (no project default), legs were fixed
      const fit = c.footType ? {} : { footType: num(c.legHeight) > 0 ? "fixed" : "none", handleOrient: "v", handleTop: num(st.settings && st.settings.handleFromTop, 60), handleSide: num(st.settings && st.settings.handleInset, 35), useDefaultHandle: false, useDefaultLegs: false };
      return { ...Cutlist.CABINET_DEFAULTS[c.type], ...c, ...fit, heightMode: c.heightMode || "carcass", materials: roles.materials, edges: roles.edges, worktop: Boolean(c.worktop), drawerSystem: c.drawerSystem || "none" };
    });
    return st;
  }
  let view = (location.hash || "#plan").slice(1);
  if (!VIEWS.includes(view)) view = "plan";
  let planCache = { key: "", result: null };

  function load(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch {
        // keep the damaged text: the next save would overwrite it
        localStorage.setItem(`${key}.corrupt.${Date.now()}`, raw);
        return null;
      }
    } catch {
      return null;
    }
  }

  // ---- undo: the project before each change, for this browser tab only
  const VIEW_KEYS = ["furnSel", "hide3d", "pick3dOpen", "planRecalc"]; // what is shown, not what is built
  const UNDO_STEPS = 50;
  // drawerSystems() first: it fills the Blum values in, which is not a change to undo
  const snapshot = () => drawerSystems() && JSON.stringify({ ...state, ...Object.fromEntries(VIEW_KEYS.map((k) => [k, undefined])) });
  let lastState = snapshot();
  let undoStack = [];
  let redoStack = [];

  function track() {
    const now = snapshot();
    if (now === lastState) return;
    undoStack = [...undoStack, lastState].slice(-UNDO_STEPS);
    redoStack = [];
    lastState = now;
  }

  function undoButtons() {
    document.querySelectorAll('[data-action="undo"]').forEach((b) => { b.disabled = !undoStack.length; });
    document.querySelectorAll('[data-action="redo"]').forEach((b) => { b.disabled = !redoStack.length; });
  }

  /** Steps back (or forward again) through the changes, project switches included. */
  function undo(forward = false) {
    const [from, to] = forward ? [redoStack, undoStack] : [undoStack, redoStack];
    if (!from.length) { toast(t("undo.nothing")); return; }
    to.push(lastState);
    lastState = from.pop();
    state = { ...JSON.parse(lastState), ...pick(state, VIEW_KEYS) };
    persist();
    render();
    toast(t(forward ? "undo.redone" : "undo.undone"));
  }

  function save() {
    track();
    persist();
  }

  function persist() {
    undoButtons();
    try {
      localStorage.setItem(STORE_CURRENT, JSON.stringify(state));
      $("#saveState").textContent = t("foot.autosavedAt", { time: new Date().toLocaleTimeString(I18n.locale()) });
    } catch {
      $("#saveState").textContent = t("foot.saveFailed");
    }
  }

  function commit() {
    save();
    render();
    flashSaved();
  }

  /** Visible save confirmation in the top bar (aria-live, fades after 1.6 s). */
  function flashSaved() {
    const chip = $("#savedChip");
    if (!chip) return;
    chip.textContent = t("save.ok");
    chip.classList.add("show");
    clearTimeout(flashSaved.timer);
    flashSaved.timer = setTimeout(() => chip.classList.remove("show"), 1600);
  }

  /** Manual parts plus parts generated from every cabinet. */
  function allParts() {
    const fromCabinets = state.cabinets.flatMap((cab) =>
      Cutlist.cabinetParts(cab, partSettings(), state.materials).map((p, i) => ({ ...p, name: partName(p), id: `${cab.id}-${i}`, generated: true })),
    );
    const all = state.parts.concat(fromCabinets, worktopRunParts());
    // sheets, lists and labels show the size on the saw; the drilling plan keeps the finished size
    return state.settings.edgeDeduct ? all.map((p) => ({ ...p, ...Cutlist.cutSize(p, (bandOf(p) || {}).thickness) })) : all;
  }

  // ------------------------------------------------------------------ kitchen layout

  /** Kitchen cabinets in the shape the layout module expects. */
  function layoutCabinets() {
    return state.cabinets.filter((c) => Cutlist.categoryOf(c.type) === "kitchen").map((c) => {
      const h = Cutlist.cabinetHeights(c);
      return { id: c.id, name: c.name, type: c.type, width: num(c.width), depth: num(c.depth), height: h.carcass, legs: h.legs, wall: c.wall || "A", appliance: c.appliance || "" };
    });
  }

  const kitchenLayout = () => Layout.computeLayout(layoutCabinets(), state.layout);

  /** One-piece worktops per wall when the layout uses them (instead of one per cabinet). */
  function worktopRunParts() {
    if (!state.layout || !state.layout.worktopRun) return [];
    return kitchenLayout().runs.map((r) => ({
      id: "worktop-" + r.wall, name: `${t("pn.worktop")} ${r.wall}`, partKey: "worktop", length: Math.round(r.length), width: Math.round(r.depth), qty: 1,
      material: "worktop", edgeBand: "eb-decor", edges: { L1: true, L2: false, W1: false, W2: false }, grain: true, generated: true,
    }));
  }

  function materialById(id) {
    return state.materials.find((m) => m.id === id) || state.materials[0];
  }

  /** All furniture ids that own parts (cabinets + "own" for manual parts). */
  const allOwnerIds = () => [...(state.parts.length ? ["own"] : []), ...state.cabinets.map((c) => c.id)];

  function computePlan() {
    let parts = allParts();
    // "recalculate" mode: only the picked furniture goes onto the sheets
    if (state.planRecalc && Array.isArray(state.furnSel)) parts = parts.filter((p) => state.furnSel.includes(ownerIdOf(p)));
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

  const bandOf = (p) => (state.edgebands || []).find((e) => e.id === (p.edgeBand || "eb-white")) || (state.edgebands || [])[0];

  /** Edge banding per band type: net/buy metres and cost (band price, else the old global price). */
  function edgeByBand(parts) {
    return (state.edgebands || []).map((e) => {
      const ps = parts.filter((p) => bandOf(p) === e);
      const tot = edgeTotals(ps);
      const price = num(e.price) || num(state.settings.edgePrice);
      return { e, ...tot, cost: tot.meters * price };
    }).filter((x) => x.mm > 0);
  }

  const edgeCost = (parts) => edgeByBand(parts).reduce((s, x) => s + x.cost, 0);

  // ------------------------------------------------------------------ layout

  const app = $("#app");

  function setCollapsed(collapsed) {
    app.classList.toggle("collapsed", collapsed);
    const btn = $("#collapseBtn");
    btn.setAttribute("aria-expanded", String(!collapsed));
    btn.setAttribute("aria-label", t(collapsed ? "side.expand" : "side.collapse"));
    btn.title = t(collapsed ? "side.expand" : "side.collapse") + " ( [ )";
    try { localStorage.setItem(STORE_SIDEBAR, collapsed ? "1" : "0"); } catch { /* ignore */ }
  }

  function setDrawer(open) {
    app.classList.toggle("drawer-open", open);
    for (const id of ["#menuBtn", "#tabMenu"]) $(id).setAttribute("aria-expanded", String(open));
  }

  function isMobile() {
    return window.matchMedia("(max-width: 900px)").matches;
  }

  function go(next) {
    if (!VIEWS.includes(next)) return;
    view = next;
    if (location.hash !== "#" + next) history.replaceState(null, "", "#" + next);
    setDrawer(false);
    render();
    if (isMobile()) window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------------ modal

  let modalStack = [];

  /**
   * Opens a modal that drops down from the top.
   * body: HTML string; onSubmit(form) returns false to keep it open.
   */
  function openModal({ title, body, submitLabel = t("btn.save"), onSubmit, extraButtons = "", wide = false }) {
    const lastFocus = document.activeElement;
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    const titleId = "m-" + uid();
    backdrop.innerHTML = `
      <form class="modal glass-panel" role="dialog" aria-modal="true" aria-labelledby="${titleId}" ${wide ? 'style="width:min(900px,100%)"' : ""} novalidate>
        <header><h2 id="${titleId}">${esc(title)}</h2>
          <button class="icon-btn" type="button" data-close aria-label="${esc(t("btn.close"))}"><svg><use href="#i-close"/></svg></button>
        </header>
        <div class="modal-body">${body}</div>
        <footer>
          ${extraButtons}
          <button class="btn" type="button" data-close>${esc(t(onSubmit ? "btn.cancel" : "btn.close"))}</button>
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

  /** Version history from CHANGELOG.md, which is published with the site. */
  async function whatsNewDialog() {
    const { backdrop } = openModal({ title: t("ver.title"), body: `<p class="hint">${esc(t("ver.running", { v: AppVersion.VERSION }))}</p><div class="ver-list" tabindex="0"><p class="muted">${esc(t("ver.loading"))}</p></div>` });
    const box = $(".ver-list", backdrop);
    try {
      const res = await fetch("CHANGELOG.md", { cache: "no-cache" });
      const list = res.ok ? AppVersion.parseChangelog(await res.text()) : [];
      if (!list.length) throw new Error("no changelog");
      box.innerHTML = list.map((e) => `<h3>v${esc(e.version)}</h3>${e.groups.map((g) => `<h4>${esc(g.name)}</h4><ul>${g.items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`).join("")}`).join("");
    } catch {
      box.innerHTML = `<p class="warn-box">${esc(t("ver.failed"))}</p>`;
    }
  }

  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove("show"), 2600);
  }

  const materialOptions = (selected) =>
    state.materials.map((m) => `<option value="${esc(m.id)}" ${m.id === selected ? "selected" : ""}>${esc(matName(m))}</option>`).join("");

  const bandOptions = (selected) =>
    (state.edgebands || []).map((e) => `<option value="${esc(e.id)}" ${e.id === selected ? "selected" : ""}>${esc(ebName(e))}</option>`).join("");

  const edgeChecks = (edges = {}) => ["L1", "L2", "W1", "W2"].map((k) => `
    <label style="display:inline-flex;gap:6px;align-items:center;margin-right:12px">
      <input type="checkbox" name="edge_${k}" ${edges[k] ? "checked" : ""}> ${k}
    </label>`).join("");

  // ------------------------------------------------------------------ dialogs

  function partDialog(part) {
    const isNew = !part;
    const p = part || { name: "", length: 600, width: 400, qty: 1, material: "carcass", grain: false, edges: {} };
    openModal({
      title: t(isNew ? "part.addTitle" : "part.editTitle"),
      submitLabel: t(isNew ? "btn.addPart" : "btn.save"),
      body: `
        <div class="grid cols-2">
          <label class="field" style="grid-column:1/-1">${t("f.name")}<input name="name" value="${esc(p.name)}" placeholder="${esc(t("part.placeholder"))}" required></label>
          <label class="field">${t("f.lengthMm")}<input name="length" inputmode="decimal" value="${p.length}"></label>
          <label class="field">${t("f.widthMm")}<input name="width" inputmode="decimal" value="${p.width}"></label>
          <label class="field">${t("f.quantity")}<input name="qty" type="number" min="1" step="1" value="${p.qty}"></label>
          <label class="field">${t("f.material")}<select name="material">${materialOptions(p.material)}</select></label>
          <label class="field" style="grid-column:1/-1">${t("f.edgeBand")}<select name="edgeBand">${bandOptions(p.edgeBand || "eb-white")}</select></label>
        </div>
        <p class="hint">${t("part.edgeHint")}</p>
        <div>${edgeChecks(p.edges)}</div>
        <label style="display:flex;gap:8px;align-items:center;margin-top:12px">
          <input type="checkbox" name="grain" ${p.grain ? "checked" : ""}> ${t("part.grainLock")}
        </label>`,
      onSubmit(form) {
        const f = new FormData(form);
        const next = {
          id: p.id || uid(),
          name: String(f.get("name")).trim() || t("part.defaultName"),
          length: num(f.get("length")),
          width: num(f.get("width")),
          qty: Math.max(1, Math.round(num(f.get("qty"), 1))),
          material: String(f.get("material")),
          edgeBand: String(f.get("edgeBand") || "eb-white"),
          grain: f.get("grain") === "on",
          edges: { L1: f.get("edge_L1") === "on", L2: f.get("edge_L2") === "on", W1: f.get("edge_W1") === "on", W2: f.get("edge_W2") === "on" },
        };
        if (next.length <= 0 || next.width <= 0) {
          toast(t("part.sizeError"));
          return false;
        }
        if (isNew) state.parts.push(next);
        else state.parts = state.parts.map((x) => (x.id === next.id ? next : x));
        commit();
        toast(t(isNew ? "part.added" : "part.saved", { name: next.name }));
      },
    });
  }

  // ---- part list from Excel or CSV

  function importParts() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".xlsx,.csv,.txt,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    input.addEventListener("change", async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        importDialog(file.name, await PartImport.readFile(file.name, new Uint8Array(await file.arrayBuffer())));
      } catch (err) {
        toast(t("imp.failed", { error: err.code ? t("imp.e." + err.code) : err.message }));
      }
    });
    input.click();
  }

  /** Columns, unit and board of the list, with a preview of what will be added. */
  function importDialog(fileName, sheets) {
    const allNames = (item, prefix, ids, own) => [own(item), item.name, ...(ids.includes(item.id) ? I18n.LANGS.map((l) => I18n.STRINGS[l][prefix + item.id.replace("eb-", "")]).filter(Boolean) : [])];
    const materials = state.materials.map((m) => ({ id: m.id, grain: m.grain, names: allNames(m, "mat.", DEFAULT_MATS, matName) }));
    const bands = (state.edgebands || []).map((e) => ({ id: e.id, names: allNames(e, "eb.", ["eb-white", "eb-decor"], ebName) }));
    const first = Math.max(0, sheets.findIndex((s) => PartImport.guess(s.rows).header >= 0));
    let g = PartImport.guess(sheets[first].rows);
    const label = (f) => ({ name: t("f.name"), length: t("f.length"), width: t("f.width"), qty: t("f.quantity"), material: t("f.material"), grain: t("info.grainLock"), band: t("f.edgeBand") }[f] || f);
    const letter = (k) => (k > 25 ? String.fromCharCode(64 + Math.floor(k / 26)) : "") + String.fromCharCode(65 + (k % 26));
    const { form } = openModal({
      title: t("imp.title"),
      wide: true,
      submitLabel: t("imp.do"),
      body: `
        <p class="muted" style="margin-top:0">${esc(fileName)}</p>
        <div class="grid cols-2">
          <label class="field" ${sheets.length > 1 ? "" : "hidden"}>${t("imp.sheet")}<select name="sheet">${sheets.map((s, i) => `<option value="${i}" ${i === first ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
          <label class="field">${t("imp.unit")}<select name="unit"><option>mm</option><option>cm</option><option>m</option></select></label>
          <label class="field">${t("imp.board")}<select name="material">${materialOptions("carcass")}</select></label>
          <label class="field">${t("imp.mode")}<select name="mode"><option value="add">${t("imp.mode.add")}</option><option value="replace">${t("imp.mode.replace")}</option></select></label>
        </div>
        <details class="imp-cols"><summary>${t("imp.columns")}</summary><div class="grid cols-4" data-cols></div></details>
        <div data-preview></div>
        <p class="hint">${t("imp.hint")}</p>`,
      onSubmit() {
        const { parts } = result();
        if (!parts.length) { toast(t("imp.nothing")); return false; }
        const next = parts.map((p) => ({ id: uid(), ...p }));
        state.parts = form.mode.value === "replace" ? next : state.parts.concat(next);
        commit();
        toast(t("imp.done", { n: next.length }));
      },
    });
    const rows = () => sheets[Number(form.sheet.value)].rows;
    const result = () => PartImport.toParts(rows(), { ...g, unit: form.unit.value, material: form.material.value, materials, bands, defaultName: t("part.defaultName") });
    const drawColumns = () => {
      const count = Math.max(...rows().slice(0, 50).map((r) => r.length));
      const title = (k) => (g.header >= 0 && String(rows()[g.header][k] ?? "").trim() ? `${letter(k)}: ${rows()[g.header][k]}` : t("imp.column", { c: letter(k) }));
      $("[data-cols]", form).innerHTML = PartImport.FIELDS.map((f) => `<label class="field">${esc(label(f))}<select data-col="${f}"><option value="-1">${t("imp.none")}</option>${Array.from({ length: count }, (_, k) => `<option value="${k}" ${g.columns[f] === k ? "selected" : ""}>${esc(title(k))}</option>`).join("")}</select></label>`).join("");
      if (g.columns.length < 0 || g.columns.width < 0 || g.header < 0) $(".imp-cols", form).open = true;
    };
    const drawPreview = () => {
      const { parts, skipped, unknown } = result();
      const few = (list, n) => list.slice(0, n).join(", ") + (list.length > n ? " …" : "");
      $("[data-preview]", form).innerHTML = parts.length ? `
        <p><b>${esc(t("imp.preview", { n: parts.length, q: parts.reduce((s, p) => s + p.qty, 0) }))}</b></p>
        ${unknown.length ? `<p class="warn-box">${esc(t("imp.unknown", { list: few(unknown, 5) }))}</p>` : ""}
        ${skipped.length ? `<p class="warn-box">${esc(t("imp.skipped", { n: skipped.length, list: few(skipped.map((s) => t("imp.row", { r: s.row, why: t("imp.why." + s.code) })), 5) }))}</p>` : ""}
        <p class="hint">${esc(t("imp.first", { n: Math.min(8, parts.length) }))}</p>
        <div class="table-wrap"><table><thead><tr><th>${t("f.name")}</th><th class="num">${t("f.length")}</th><th class="num">${t("f.width")}</th><th class="num">${t("f.qty")}</th><th>${t("f.material")}</th><th>${t("f.grain")}</th><th>${t("f.edges")}</th></tr></thead>
        <tbody>${parts.slice(0, 8).map((p) => `<tr><td>${esc(p.name)}</td><td class="num">${fmt(p.length, 1)}</td><td class="num">${fmt(p.width, 1)}</td><td class="num">${p.qty}</td><td>${esc(matName(materialById(p.material)))}</td><td>${t(p.grain ? "info.yes" : "info.no")}</td><td>${edgeChipButtons(p, false)}</td></tr>`).join("")}</tbody></table></div>`
        : `<p class="warn-box">${t("imp.nothing")}</p>`;
    };
    form.addEventListener("change", (e) => {
      if (e.target.name === "sheet") { g = PartImport.guess(rows()); drawColumns(); }
      if (e.target.dataset.col) g.columns[e.target.dataset.col] = Number(e.target.value);
      drawPreview();
    });
    drawColumns();
    drawPreview();
  }

  // ---- handle and leg fittings: project defaults + per-cabinet override ----
  const HANDLE_KEYS = ["handleType", "handleSpacing", "handleOrient", "handleTop", "handleSide"];
  const LEG_KEYS = ["footType", "legHeight", "legCount", "legMin", "legMax", "legLoad", "plinthHeight"];
  const handleDef = () => ({ ...Cutlist.HANDLE_DEFAULT, handleTop: num(state.settings.handleFromTop, 60), handleSide: num(state.settings.handleInset, 35), ...(state.settings.handleDef || {}) });
  const legDef = () => ({ ...Cutlist.LEG_DEFAULT, ...(state.settings.legDef || {}) });
  /** Wall units hang and tables have their own legs: no feet there. */
  const legsAllowed = (type) => !noCarcass(type) && type !== "wall";
  const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));

  /** Copies the project defaults into every cabinet that follows them. */
  function applyFitDefaults() {
    const h = pick(handleDef(), HANDLE_KEYS);
    const l = pick(legDef(), LEG_KEYS);
    state.cabinets = state.cabinets.map((c) => ({ ...c, ...(c.useDefaultHandle ? h : {}), ...(c.useDefaultLegs && legsAllowed(c.type) ? l : {}) }));
  }

  /** Reads handle + leg values of a fitting form (defaults when a section follows them). */
  function readFit(f, useDefH, useDefL) {
    const h = useDefH ? pick(handleDef(), HANDLE_KEYS) : {
      handleType: ["none", "knob", "bar"].includes(f.get("handleType")) ? String(f.get("handleType")) : "none",
      handleSpacing: Math.max(16, num(f.get("handleSpacing"), 128)) || 128,
      handleOrient: f.get("handleOrient") === "h" ? "h" : "v",
      handleTop: Math.max(0, num(f.get("handleTop"), 60)),
      handleSide: Math.max(0, num(f.get("handleSide"), 35)),
    };
    const l = useDefL ? pick(legDef(), LEG_KEYS) : {
      footType: Cutlist.FOOT_TYPES.includes(f.get("footType")) ? String(f.get("footType")) : "none",
      legHeight: Math.max(0, num(f.get("legHeight"))),
      legCount: Math.max(0, Math.round(num(f.get("legCount")))),
      legMin: Math.max(0, num(f.get("legMin"))),
      legMax: Math.max(0, num(f.get("legMax"))),
      legLoad: Math.max(0, num(f.get("legLoad"))),
      plinthHeight: Math.max(0, num(f.get("plinthHeight"))),
    };
    return { ...h, ...l };
  }

  /** Handle + leg sections: chips, expandable panel with diagram and fields. */
  function fitFields(c, withDefault) {
    const chip = (name, v, label, cur) => `<button type="button" class="fit-chip ${String(v) === String(cur) ? "sel" : ""}" data-chip="${name}" data-v="${v}">${esc(label)}${String(v) === String(cur) && v !== "none" ? " ▾" : ""}</button>`;
    const inp = (name, value, extra = "") => `<input name="${name}" inputmode="decimal" value="${esc(String(value ?? ""))}" ${extra}>`;
    const sel = (name, list, cur) => `<select name="${name}">${list.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    const legend = (title, key) => `<legend><span>${title}</span>${withDefault ? `<label class="fit-def"><input type="checkbox" name="${key}" ${c[key] ? "checked" : ""}> ${t("fit.useDefault")}</label>` : ""}</legend>`;
    return `
      <div class="fit-wrap">
      <fieldset class="fit" data-fit="handle">
        ${legend(t("cab.handle"), "useDefaultHandle")}
        <input type="hidden" name="handleType" value="${c.handleType || "none"}">
        <div class="fit-chips">${["none", "knob", "bar"].map((k) => chip("handleType", k, t("cab.handle." + k), c.handleType || "none")).join("")}</div>
        <div class="fit-panel" data-panel="handle">
          <div class="fit-svg" data-svg="handle" data-dooronly></div>
          <div class="grid cols-2">
            <label class="field" data-dooronly>${t("fit.orient")}${sel("handleOrient", [["v", t("fit.orient.v")], ["h", t("fit.orient.h")]], c.handleOrient || "v")}</label>
            <label class="field" data-bar>${t("fit.spacing")}${inp("handleSpacing", c.handleSpacing ?? 128, 'list="fitSpacings"')}</label>
            <label class="field" data-dooronly>${t("fit.hole1")}${inp("handleTop", c.handleTop ?? 60)}</label>
            <label class="field" data-bar data-hole2><span data-orient="v">${t("fit.hole2")}</span><span data-orient="h">${t("fit.hole2side")}</span>${inp("handleHole2", "")}</label>
            <label class="field" data-dooronly>${t("fit.side")}${inp("handleSide", c.handleSide ?? 35)}</label>
            <p class="hint fit-wallnote">${t("fit.wallNote")}</p>
          </div>
          <datalist id="fitSpacings">${Cutlist.HANDLE_SPACINGS.map((v) => `<option value="${v}">`).join("")}</datalist>
          <p class="hint" data-dooronly>${t("fit.handleHint")}</p>
        </div>
      </fieldset>
      ${withDefault ? drawerHandleFields(c, inp, sel) : ""}
      <fieldset class="fit" data-fit="legs">
        ${legend(t("fit.legs"), "useDefaultLegs")}
        <input type="hidden" name="footType" value="${c.footType || "none"}">
        <div class="fit-chips">${Cutlist.FOOT_TYPES.map((k) => chip("footType", k, t("foot." + k), c.footType || "none")).join("")}</div>
        <div class="fit-panel" data-panel="legs">
          <div class="fit-svg" data-svg="legs"></div>
          <div class="grid cols-2">
            <label class="field">${t("fit.legHeight")}${inp("legHeight", c.legHeight ?? 120)}</label>
            <label class="field">${t("fit.legCount")}${sel("legCount", [[0, t("fit.auto")], ...[3, 4, 5, 6, 8].map((n) => [n, String(n)])], c.legCount || 0)}</label>
            <label class="field" data-adj>${t("fit.legMin")}${inp("legMin", c.legMin ?? 100)}</label>
            <label class="field" data-adj>${t("fit.legMax")}${inp("legMax", c.legMax ?? 150)}</label>
            <label class="field">${t("fit.legLoad")}${inp("legLoad", c.legLoad ?? 100)}</label>
            <label class="field" data-plinth>${t("fit.plinthH")}${inp("plinthHeight", c.plinthHeight || "", `placeholder="${esc(t("fit.plinthSame"))}"`)}</label>
          </div>
          <p class="warn-box" data-legwarn hidden></p>
          <p class="hint">${t("fit.legHint")}</p>
        </div>
      </fieldset>
      </div>`;
  }

  /** Handle on the drawer fronts of one cabinet: own direction and position, empty = default. */
  function drawerHandleFields(c, inp, sel) {
    return `<fieldset class="fit" data-fit="drawerHandle">
        <legend><span>${t("fit.drawerTitle")}</span></legend>
        <div class="fit-panel">
          <div class="fit-svg" data-svg="drawerHandle"></div>
          <div class="grid cols-2">
            <label class="field" data-dbar>${t("fit.orient")}${sel("drawerHandleOrient", [["", t("fit.default")], ["v", t("fit.orient.v")], ["h", t("fit.orient.h")]], c.drawerHandleOrient || "")}</label>
            <label class="field">${t("fit.hole1")}${inp("drawerHandleTop", c.drawerHandleTop ?? "")}</label>
            <label class="field">${t("fit.align")}${sel("drawerHandleAlign", [["center", t("fit.align.center")], ["left", t("fit.align.left")], ["right", t("fit.align.right")]], c.drawerHandleAlign || "center")}</label>
            <label class="field" data-dside>${t("fit.side")}${inp("drawerHandleSide", c.drawerHandleSide ?? "")}</label>
          </div>
          <p class="hint fit-warn" data-dwarn hidden></p>
          <p class="hint">${t("fit.drawerHint")}</p>
        </div>
      </fieldset>`;
  }

  /** Live update of the drawer handle section: placeholders, drawing, warnings. */
  function drawerHandleUpdate(form, cab) {
    const box = form.querySelector('[data-fit="drawerHandle"]');
    if (!box) return;
    const on = cab.drawers > 0 && !noCarcass(cab.type);
    const drawersOnly = on && !(cab.doors > 0);
    // cabinets without doors: the door position fields have no effect, hide them
    form.querySelectorAll("[data-dooronly]").forEach((l) => { l.hidden = drawersOnly; });
    if (drawersOnly) form.querySelector("[data-hole2]").hidden = true;
    box.hidden = !on || cab.handleType === "none";
    if (box.hidden) return;
    const gap = num(state.settings.frontGap, 3) || 3;
    const w = cab.width - gap;
    const h = Cutlist.frontLayout(cab, state.settings).drawerH;
    if (!(w > 0) || !(h > 0)) return;
    const fromTop = num(state.settings.handleFromTop, 60);
    const r = Cutlist.drawerHandleHoles(cab, w, h, fromTop);
    const def = Cutlist.drawerHandleHoles({ ...cab, drawerHandleTop: "" }, w, h, fromTop);
    const bar = cab.handleType === "bar";
    box.querySelector("[data-dbar]").hidden = !bar;
    box.querySelector("[data-dside]").hidden = cab.drawerHandleAlign === "center";
    form.drawerHandleOrient.options[0].textContent = `${t("fit.default")} (${t(cab.handleOrient === "h" ? "fit.orient.h" : "fit.orient.v").toLowerCase()})`;
    form.drawerHandleTop.placeholder = fmt(def.holes[0].y, 1);
    form.drawerHandleSide.placeholder = fmt(cab.handleSide, 1);
    const warn = box.querySelector("[data-dwarn]");
    const msg = !r.fits ? t("fit.drawerNoFit", { sp: fmt(cab.handleSpacing), h: fmt(h, 1), max: fmt(Math.floor(h - 30)) })
      : r.wide ? t("fit.drawerWide", { sp: fmt(cab.handleSpacing), w: fmt(w, 1), max: fmt(Math.floor(w - 30)) })
        : r.moved ? t("fit.drawerMoved") : "";
    warn.hidden = !msg;
    warn.textContent = msg;
    box.querySelector('[data-svg="drawerHandle"]').innerHTML = drawerHandleSvg(w, h, r, cab.drawerHandleAlign);
  }

  /** Drawer front seen from the front, true proportions, with the handle holes and measures. */
  function drawerHandleSvg(w, h, r, align) {
    const sc = Math.min(150 / w, 150 / h);
    const W = w * sc, H = h * sc, X0 = 8 + (150 - W) / 2, Y0 = 26;
    const ink = "#e6ebf5", numc = "#fff1b3";
    const pts = r.holes.map((q) => [X0 + q.x * sc, Y0 + q.y * sc]);
    const ln = (xa, ya, xb, yb) => `<line x1="${xa}" y1="${ya}" x2="${xb}" y2="${yb}" stroke="${ink}" stroke-width=".9"/>`;
    const txt = (x, y, s, a = "middle") => `<text x="${x}" y="${y}" fill="${numc}" font-size="12" font-weight="700" text-anchor="${a}">${esc(s)}</text>`;
    const xr = X0 + W;
    const dimV = (dx, y, s) => ln(dx, Y0, dx, y) + ln(dx - 4, Y0, dx + 4, Y0) + ln(dx - 4, y, dx + 4, y) + txt(dx + 6, (Y0 + y) / 2 + 4, s, "start");
    let out = `<rect x="${X0}" y="${Y0}" width="${W}" height="${H}" rx="3" fill="rgba(190,205,230,.28)" stroke="rgba(255,255,255,.9)" stroke-width="1.2"/>`;
    if (pts.length === 2) out += `<line x1="${pts[0][0]}" y1="${pts[0][1]}" x2="${pts[1][0]}" y2="${pts[1][1]}" stroke="#eef1f7" stroke-width="4" stroke-linecap="round"/>`;
    out += pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.5" fill="#ff6b6b" stroke="#fff"/>`).join("");
    out += dimV(xr + 9, pts[0][1], "①");
    if (r.vertical) out += dimV(xr + 34, pts[1][1], "②");
    // distance from the left (or right) edge to the nearest hole, below the front
    const right = align === "right" && !r.wide;
    const near = right ? pts[pts.length - 1][0] : pts[0][0];
    const [xa, xb] = right ? [near, xr] : [X0, near];
    const yb = Y0 + H + 12;
    out += ln(xa, yb, xb, yb) + ln(xa, yb - 4, xa, yb + 4) + ln(xb, yb - 4, xb, yb + 4) + txt((xa + xb) / 2, yb + 15, "③");
    const side = right ? w - r.holes[r.holes.length - 1].x : r.holes[0].x;
    const rows = [`① ${fmt(r.holes[0].y, 1)}${r.vertical ? `   ② ${fmt(r.holes[1].y, 1)}` : ""}`, `③ ${fmt(side, 1)}`];
    out += `<text x="${X0}" y="14" fill="#cbd5e6" font-size="10.5">${esc(t("fit.drawerView"))} · ${fmt(w, 1)} × ${fmt(h, 1)}</text>`;
    rows.forEach((s, k) => { out += txt(X0, yb + 36 + k * 17, s, "start"); });
    const hh = yb + 60;
    return `<svg viewBox="0 0 228 ${hh}" width="228" height="${hh}" role="img" aria-label="${esc(t("fit.drawerTitle"))}">${out}</svg>`;
  }

  /** Fills a fitting form with values (inputs + chips). */
  function setFit(form, v) {
    for (const k of [...HANDLE_KEYS, ...LEG_KEYS]) if (v[k] !== undefined && form[k]) form[k].value = k === "plinthHeight" && !v[k] ? "" : v[k];
  }

  /** Live update of a fitting form: chip state, panels, diagrams, hole 2, range warning. */
  function fitUpdate(form, type) {
    const f = new FormData(form);
    const defH = form.useDefaultHandle && form.useDefaultHandle.checked;
    const defL = form.useDefaultLegs && form.useDefaultLegs.checked;
    const v = readFit(f, defH, defL);
    const fsH = form.querySelector('[data-fit="handle"]');
    const fsL = form.querySelector('[data-fit="legs"]');
    if (form.useDefaultHandle) fsH.disabled = defH;
    if (form.useDefaultLegs) fsL.disabled = defL;
    if (defH || defL) setFit(form, { ...(defH ? pick(v, HANDLE_KEYS) : {}), ...(defL ? pick(v, LEG_KEYS) : {}) });
    form.querySelectorAll("[data-chip]").forEach((b) => {
      const on = b.dataset.v === String(v[b.dataset.chip]);
      b.classList.toggle("sel", on);
      b.textContent = b.textContent.replace(/ ▾$/, "") + (on && b.dataset.v !== "none" ? " ▾" : "");
    });
    const bar = v.handleType === "bar";
    const horiz = v.handleOrient === "h";
    form.querySelector('[data-panel="handle"]').hidden = v.handleType === "none";
    form.querySelectorAll("[data-bar]").forEach((l) => { l.hidden = !bar; });
    form.querySelectorAll("[data-orient]").forEach((s) => { s.hidden = s.dataset.orient !== (horiz ? "h" : "v"); });
    form.querySelector(".fit-wallnote").hidden = type !== undefined && type !== "wall";
    if (document.activeElement !== form.handleHole2) form.handleHole2.value = (horiz ? v.handleSide : v.handleTop) + v.handleSpacing;
    form.querySelector('[data-svg="handle"]').innerHTML = handleSvg(v, type === "wall");
    const adj = v.footType === "adjustable" || v.footType === "plinth";
    form.querySelector('[data-panel="legs"]').hidden = v.footType === "none";
    form.querySelectorAll("[data-adj]").forEach((l) => { l.hidden = !adj; });
    form.querySelectorAll("[data-plinth]").forEach((l) => { l.hidden = v.footType !== "plinth"; });
    const warn = form.querySelector("[data-legwarn]");
    warn.hidden = !Cutlist.legOutOfRange(v);
    warn.textContent = t("fit.rangeWarn", { h: fmt(v.legHeight), min: fmt(v.legMin), max: fmt(v.legMax) });
    form.querySelector('[data-svg="legs"]').innerHTML = legSvg(v);
    return v;
  }

  /** Door inside view (hinge left, opening right) with the handle holes and measures. Drawn at 228 × 325 px. */
  function handleSvg(v, wall) {
    const W = 90, H = 140, X0 = 6, Y0 = 8, sc = H / 720;
    const top = v.handleTop * sc, side = v.handleSide * sc, sp = v.handleSpacing * sc;
    const yOf = (y) => (wall ? Y0 + H - y : Y0 + y);
    const xr = X0 + W;
    const x1 = xr - side;
    const bar = v.handleType === "bar";
    const horiz = v.handleOrient === "h";
    const holes = v.handleType === "knob" ? [[x1, yOf(top)]] : horiz ? [[x1, yOf(top)], [x1 - sp, yOf(top)]] : [[x1, yOf(top)], [x1, yOf(top + sp)]];
    const vertical = bar && !horiz;
    const edgeY = wall ? Y0 + H : Y0;
    const ink = "#e6ebf5", numc = "#fff1b3";
    const ln = (xa, ya, xb, yb) => `<line x1="${xa}" y1="${ya}" x2="${xb}" y2="${yb}" stroke="${ink}" stroke-width=".7"/>`;
    // vertical measure line right of the door: from the door edge to a hole, numbered
    const dimV = (dx, yB, label) => ln(dx, edgeY, dx, yB) + ln(dx - 3, edgeY, dx + 3, edgeY) + ln(dx - 3, yB, dx + 3, yB)
      + `<text x="${dx + 5}" y="${(edgeY + yB) / 2 + 3}" fill="${numc}" font-size="8.4" font-weight="700">${label}</text>`;
    const yl = Math.max(...holes.map((h) => h[1])) + 11;
    const short = (k) => t(k).replace(/\s*\(mm\)/, "");
    const lines = [
      `① ${fmt(v.handleTop)}${vertical ? `   ② ${fmt(v.handleTop + v.handleSpacing)}` : ""}`,
      ...(bar ? [`${short("fit.spacing")} ${fmt(v.handleSpacing)}`] : []),
      `${short("fit.side")} ${fmt(v.handleSide)}`,
    ];
    return `<svg viewBox="0 0 140 200" width="228" height="325" role="img" aria-label="${esc(t("fit.door"))}">
      <rect x="${X0}" y="${Y0}" width="${W}" height="${H}" rx="2.5" fill="rgba(190,205,230,.28)" stroke="rgba(255,255,255,.9)" stroke-width="1"/>
      ${holes.length === 2 ? `<line x1="${holes[0][0]}" y1="${holes[0][1]}" x2="${holes[1][0]}" y2="${holes[1][1]}" stroke="#eef1f7" stroke-width="2.6" stroke-linecap="round"/>` : ""}
      ${holes.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.3" fill="#ff6b6b" stroke="#fff" stroke-width=".7"/>`).join("")}
      ${dimV(xr + 9, holes[0][1], "①")}
      ${vertical ? dimV(xr + 26, holes[1][1], "②") : ""}
      ${ln(x1, yl, xr, yl)}${ln(x1, yl - 3, x1, yl + 3)}${ln(xr, yl - 3, xr, yl + 3)}
      <text x="${(x1 + xr) / 2}" y="${yl + 10}" fill="${numc}" font-size="8.4" font-weight="700" text-anchor="middle">${fmt(v.handleSide)}</text>
      <text x="${X0 + W / 2}" y="${Y0 + H + 13}" fill="#cbd5e6" font-size="7" text-anchor="middle">${esc(t("fit.door"))}${wall ? " · " + esc(t("fit.fromBottom")) : ""}</text>
      ${lines.map((l, k) => `<text x="${X0}" y="${Y0 + H + 27 + k * 12}" fill="${numc}" font-size="8.4" font-weight="700">${esc(l)}</text>`).join("")}
    </svg>`;
  }

  /** Cabinet side view on legs (or plinth) with the height and adjustable range. */
  function legSvg(v) {
    const L = Math.max(30, Math.min(70, v.legHeight * 0.45));
    const y0 = 20, ch = 70, fl = y0 + ch + L;
    const adj = v.footType === "adjustable" || v.footType === "plinth";
    const legs = [36, 104].map((x) => `<rect x="${x}" y="${y0 + ch}" width="10" height="${L - 6}" fill="#94a3b8"/><rect x="${x - 3}" y="${fl - 6}" width="16" height="6" fill="#64748b"/>`).join("");
    const plinth = v.footType === "plinth" ? `<rect x="22" y="${y0 + ch + 2}" width="104" height="${L - 2}" fill="rgba(56,189,248,.35)" stroke="#38bdf8"/>` : "";
    return `<svg viewBox="0 0 150 ${fl + 14}" width="244" height="${Math.round((fl + 14) * 1.625)}" role="img" aria-label="${esc(t("fit.legs"))}">
      <rect x="20" y="${y0}" width="110" height="${ch}" fill="rgba(148,163,184,.25)" stroke="rgba(255,255,255,.7)"/>
      ${legs}${plinth}
      <line x1="10" y1="${fl}" x2="140" y2="${fl}" stroke="#cbd5e1"/>
      <line x1="72" y1="${y0 + ch}" x2="72" y2="${fl}" stroke="#e6ebf5" stroke-width=".8"/>
      <text x="76" y="${y0 + ch + L / 2}" fill="#fff1b3" font-size="9" font-weight="700">${fmt(v.legHeight)}</text>
      ${adj ? `<text x="76" y="${y0 + ch + L / 2 + 12}" fill="#fff1b3" font-size="8.2">(${fmt(v.legMin)}–${fmt(v.legMax)})</text>` : ""}
    </svg>`;
  }

  /** Binds chip clicks, default checkboxes and hole-2 editing of a fitting form. */
  function bindFit(form, onChange) {
    form.addEventListener("click", (e) => {
      const b = e.target.closest("[data-chip]");
      if (!b || b.closest("fieldset").disabled) return;
      form[b.dataset.chip].value = b.dataset.v;
      onChange();
    });
    form.handleHole2.addEventListener("input", () => {
      const base = num(form.handleOrient.value === "h" ? form.handleSide.value : form.handleTop.value);
      const sp = num(form.handleHole2.value) - base;
      if (sp > 0) form.handleSpacing.value = sp;
    });
  }

  const CAB_FIELDS = ["width", "height", "depth", "shelves", "doors", "drawers", "heightMode", "drawerPos", "drawerZone", "drawerSystem", "drawerHeight", "drawerNL", "drawerBoxHeight", "legType", "rails", "bedHead", "bedClear", "bedRecess", "bedPlay", "bedStorage"];

  /** Reads the cabinet form into a cabinet object (numbers parsed, defaults applied). */
  function readCabinetForm(form, id) {
    const f = new FormData(form);
    const type = String(f.get("type"));
    return {
      id,
      name: String(f.get("name")).trim() || `${t("cab.short." + type)} ${num(f.get("width")) / 10}`,
      type,
      width: num(f.get("width")),
      height: num(f.get("height")),
      depth: num(f.get("depth")),
      shelves: Math.max(0, Math.round(num(f.get("shelves")))),
      doors: Math.max(0, Math.round(num(f.get("doors")))),
      drawers: Math.max(0, Math.round(num(f.get("drawers")))),
      heightMode: f.get("heightMode") === "total" ? "total" : "carcass",
      ...fitOfForm(form, f, type),
      doorType: Cutlist.DOOR_TYPES.includes(f.get("doorType")) ? String(f.get("doorType")) : "overlay",
      opening: f.get("opening") === "push" ? "push" : "handle",
      backMount: f.get("backMount") === "groove" ? "groove" : "applied",
      drawerPos: ["top", "bottom"].includes(f.get("drawerPos")) ? String(f.get("drawerPos")) : "",
      drawerZone: Math.max(0, num(f.get("drawerZone"))),
      drawerGrain: f.get("drawerGrain") === "v" ? "v" : "h",
      drawerFlow: f.get("drawerFlow") === "on",
      hingeGrid: f.get("hingeGrid") === "grid",
      drawerHandleOrient: ["v", "h"].includes(f.get("drawerHandleOrient")) ? String(f.get("drawerHandleOrient")) : "",
      drawerHandleTop: String(f.get("drawerHandleTop") || "").trim() === "" ? "" : Math.max(0, num(f.get("drawerHandleTop"))),
      drawerHandleAlign: ["left", "right"].includes(f.get("drawerHandleAlign")) ? String(f.get("drawerHandleAlign")) : "center",
      drawerHandleSide: String(f.get("drawerHandleSide") || "").trim() === "" ? "" : Math.max(0, num(f.get("drawerHandleSide"))),
      materials: Object.fromEntries(BOARD_ROLES.map((r) => [r, String(f.get("mat_" + r) || Cutlist.ROLE_DEFAULTS[r])])),
      edges: Object.fromEntries(EDGE_ROLES.map((r) => [r, String(f.get("eb_" + r) || Cutlist.EDGE_DEFAULTS[r] || Cutlist.EDGE_DEFAULTS.body)])),
      worktop: f.get("worktop") === "on",
      drawerSystem: ["tandembox", "legrabox", "movento"].includes(f.get("drawerSystem")) ? String(f.get("drawerSystem")) : "none",
      drawerHeight: String(f.get("drawerHeight") || "M"),
      drawerNL: num(f.get("drawerNL")),
      drawerBoxHeight: num(f.get("drawerBoxHeight")),
      legType: Cutlist.LEG_TYPES.includes(f.get("legType")) ? String(f.get("legType")) : "panel",
      rails: Math.max(0, Math.round(num(f.get("rails"), 1))),
      ...(isBed(type) ? Object.fromEntries(["bedHead", "bedClear", "bedRecess", "bedPlay"].map((k) => [k, Math.max(0, num(f.get(k)))])) : {}),
      ...(isBed(type) ? { bedStorage: Cutlist.BED_STORAGE.includes(f.get("bedStorage")) ? String(f.get("bedStorage")) : "none" } : {}),
      wall: String(f.get("wall") || "A"),
      appliance: ["sink", "hob", "fridge"].includes(f.get("appliance")) ? String(f.get("appliance")) : "",
    };
  }

  /** Handle + leg values of the cabinet form; wall units and tables get no feet. */
  function fitOfForm(form, f, type) {
    const legsOk = legsAllowed(type);
    const useDefaultHandle = Boolean(form.useDefaultHandle && form.useDefaultHandle.checked) && !noCarcass(type);
    const useDefaultLegs = Boolean(form.useDefaultLegs && form.useDefaultLegs.checked) && legsOk;
    const v = readFit(f, useDefaultHandle, useDefaultLegs);
    if (!legsOk) Object.assign(v, { footType: "none", legHeight: 0 });
    if (noCarcass(type)) v.handleType = "none";
    return { ...v, useDefaultHandle, useDefaultLegs };
  }

  /** New-cabinet fittings: project defaults when the template has handles / legs. */
  function fitForType(type) {
    const d = Cutlist.CABINET_DEFAULTS[type] || {};
    const useDefaultHandle = !noCarcass(type) && d.handleType !== "none";
    const useDefaultLegs = legsAllowed(type) && d.legHeight > 0;
    return {
      ...(useDefaultHandle ? pick(handleDef(), HANDLE_KEYS) : { ...pick(handleDef(), HANDLE_KEYS), handleType: "none" }),
      ...(useDefaultLegs ? pick(legDef(), LEG_KEYS) : { ...pick(legDef(), LEG_KEYS), footType: "none", legHeight: 0 }),
      useDefaultHandle, useDefaultLegs,
    };
  }

  /** Which role groups currently share one board + edge band (sides, bottom/top/rails, shelves follow the sides). */
  const linkFlags = (roles) => {
    const same = (list) => list.every((r) => roles.materials[r] === roles.materials[list[0]] && roles.edges[r] === roles.edges[list[0]]);
    return { sides: same(["sideL", "sideR"]), ends: same(["bottom", "top", "body"]), shelf: same(["sideL", "shelf"]) };
  };

  /** Materials section of the cabinet dialog: board + edge band per role, grouped with a same / different switch. */
  function roleRows(c) {
    const roles = Cutlist.cabinetRoles(c);
    const fl = linkFlags(roles);
    const seg = (g) => `<span class="seg role-seg" data-seg="${g}"><button type="button" data-link="${g}" data-v="1">${t("link.same")}</button><button type="button" data-link="${g}" data-v="0">${t("link.diff")}</button></span>`;
    const row = (r, sub, extra = "") => `
      <div class="role-row" data-role="${r}">
        <div class="role-lbl">${r === "worktop" ? `<label><input type="checkbox" name="worktop" ${c.worktop ? "checked" : ""}> ${t("role.worktop")}</label>` : `<span class="role-name"></span>`}${sub ? `<small data-lbl="carcass">${t(sub)}</small>` : ""}${extra}</div>
        <select name="mat_${r}" aria-label="${esc(t("role." + r))}">${materialOptions(roles.materials[r])}</select>
        ${r === "back"
          ? `<select disabled aria-label="${esc(t("f.edgeBand"))}"><option>${esc(t("cab.noEdge"))}</option></select>`
          : `<select name="eb_${r}" aria-label="${esc(t("f.edgeBand"))}">${bandOptions(roles.edges[r])}</select>`}
      </div>`;
    const follow = `<label class="role-follow"><input type="checkbox" name="shelfSame" ${fl.shelf ? "checked" : ""}> ${t("role.shelfSame")}</label>`;
    return `
      <div class="role-head">${t("cab.materials")}</div>
      <div class="role-box" data-link-sides="${fl.sides ? 1 : 0}" data-link-ends="${fl.ends ? 1 : 0}">
      ${row("sideL", "", seg("sides"))}${row("sideR")}${row("bottom", "", seg("ends"))}${row("top")}${row("body")}${row("shelf", "", follow)}${row("back")}${row("front", "role.frontSub")}${row("worktop", "role.worktopSub")}${row("drawer", "role.drawerSub")}
      </div>
      <p class="hint" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <button class="btn" type="button" data-roles="same">${t("cab.sameAll")}</button>
        <button class="btn" type="button" data-roles="load">${t("cab.loadDefaults")}</button>
        <button class="btn" type="button" data-roles="save">${t("cab.saveDefaults")}</button>
      </p>`;
  }

  /** Bed drawing for the dialog: long section from the side, and the end view with the slat supports. */
  function bedSvg(b) {
    const ink = "#e6ebf5", numc = "#fff1b3", wood = "rgba(190,205,230,.28)", edge = "rgba(255,255,255,.9)";
    const sc = Math.min(300 / b.outL, 130 / Math.max(b.head, b.top));
    const fl = 158, x0 = 40;
    const X = (v) => x0 + v * sc, Y = (v) => fl - v * sc;
    const tEnd = (b.outL - b.inL) / 2;
    const R = (x, y, w, h, fill = wood, st = edge) => `<rect x="${X(x)}" y="${Y(y + h)}" width="${w * sc}" height="${h * sc}" fill="${fill}" stroke="${st}" stroke-width="1"/>`;
    const ln = (xa, ya, xb, yb) => `<line x1="${xa}" y1="${ya}" x2="${xb}" y2="${yb}" stroke="${ink}" stroke-width=".9"/>`;
    const tx = (x, y, s, a = "middle") => `<text x="${x}" y="${y}" fill="${numc}" font-size="12.5" font-weight="700" text-anchor="${a}">${s}</text>`;
    const dimV = (x, ya, yb, s, right) => ln(x, Y(ya), x, Y(yb)) + ln(x - 4, Y(ya), x + 4, Y(ya)) + ln(x - 4, Y(yb), x + 4, Y(yb)) + tx(x + (right ? 6 : -6), (Y(ya) + Y(yb)) / 2 + 4, s, right ? "start" : "end");
    const xe = X(b.outL);
    let out = ln(x0 - 10, fl, xe + 60, fl);
    out += R(0, 0, tEnd, b.head) + R(b.outL - tEnd, 0, tEnd, b.top) + R(tEnd, b.clear, b.inL, b.sideH);
    // slatted base on the strip
    out += R(tEnd, b.slatY - b.strip, b.inL, b.strip, "rgba(56,189,248,.35)", "#7dd3fc") + R(tEnd, b.slatY, b.inL, 20, "rgba(217,185,138,.8)", "#d9b98a");
    const st = b.storage;
    if (st && st.fits && st.kind === "drawers") for (let i = 0; i < 2; i++) out += R(tEnd + st.gap + i * (st.frontL + st.gap), st.gap, st.frontL, st.frontH, "rgba(217,160,90,.5)", "#ffd999");
    if (st && st.fits && st.kind === "box") out += `<rect x="${X(tEnd + 5)}" y="${Y(st.floorGap + st.height)}" width="${st.length * sc}" height="${st.height * sc}" fill="rgba(74,222,128,.22)" stroke="#86efac" stroke-dasharray="5 3"/>`;
    out += dimV(x0 - 12, 0, b.head, "①");
    out += dimV(xe + 12, 0, b.top, "②", true);
    const xm = X(b.outL * 0.3), xr = X(b.outL * 0.6);
    out += dimV(xm, 0, b.clear, "③", true) + dimV(xr, b.slatY, b.top, "④", true);
    out += ln(X(0), fl + 14, xe, fl + 14) + ln(X(0), fl + 10, X(0), fl + 18) + ln(xe, fl + 10, xe, fl + 18) + tx((X(0) + xe) / 2, fl + 30, fmt(b.outL, 1));
    const rows = [["①", "f.bedHead", b.head], ["②", "f.bedTop", b.top], ["③", "f.bedClear", b.clear], ["④", "f.bedRecess", b.top - b.slatY]];
    out += rows.map(([n, k, v], i) => `<text x="${8}" y="${fl + 56 + i * 22}" fill="${numc}" font-size="12.5" font-weight="700">${n} ${fmt(v, 1)} <tspan fill="#cbd5e6" font-weight="400">${esc(t(k).replace(/\s*\(mm\)/, ""))}</tspan></text>`).join("");
    const H = fl + 56 + 3 * 22 + 12;
    return `<svg viewBox="0 0 400 ${H}" role="img" aria-label="${esc(cabType("bed"))}"><text x="8" y="14" fill="#cbd5e6" font-size="11">${esc(t("fur.bedView"))}</text>${out}</svg>`;
  }

  /** Keeps linked roles equal, shows the right rows and names (cabinet or table) and the switch state. */
  function syncRoles(form) {
    const box = form.querySelector(".role-box");
    const bed = isBed(form.type.value);
    const table = noCarcass(form.type.value); // tables and beds: sides, body and front only
    const pre = bed ? "role.bed." : "role.table.";
    const linked = { sides: box.dataset.linkSides === "1", ends: box.dataset.linkEnds === "1" && !table };
    const shelfSame = Boolean(form.shelfSame && form.shelfSame.checked) && !table;
    const copy = (from, to) => {
      form["mat_" + to].value = form["mat_" + from].value;
      if (form["eb_" + from] && form["eb_" + to]) form["eb_" + to].value = form["eb_" + from].value;
    };
    if (linked.sides) copy("sideL", "sideR");
    if (linked.ends) { copy("bottom", "top"); copy("bottom", "body"); }
    if (shelfSame) copy("sideL", "shelf");
    const hideIf = { sideR: linked.sides, top: linked.ends, body: linked.ends };
    const name = (r) => {
      if (table) return r === "sideL" ? t(pre + (linked.sides ? "group.sides" : "sideL")) : t(pre + r);
      if (r === "sideL") return t(linked.sides ? "role.group.sides" : "role.sideL");
      if (r === "bottom") return t(linked.ends ? "role.body" : "role.bottom");
      if (r === "body") return t("role.rails");
      return t("role." + r);
    };
    box.querySelectorAll(".role-row").forEach((row) => {
      const r = row.dataset.role;
      row.hidden = (table ? !["sideL", "sideR", "body", "front"].includes(r) : false) || Boolean(hideIf[r]);
      row.classList.toggle("follow", r === "shelf" && shelfSame);
      const n = row.querySelector(".role-name");
      if (n) n.textContent = name(r);
    });
    box.querySelectorAll("[data-seg]").forEach((sg) => {
      const on = (sg.dataset.seg === "sides" ? box.dataset.linkSides : box.dataset.linkEnds) === "1";
      sg.hidden = sg.dataset.seg === "ends" && table;
      sg.querySelectorAll("button").forEach((b) => { b.classList.toggle("sel", (b.dataset.v === "1") === on); b.setAttribute("aria-pressed", String((b.dataset.v === "1") === on)); });
    });
    form.querySelector(".role-follow").hidden = table;
  }

  function cabinetDialog(cab, newType) {
    const isNew = !cab;
    const type = (cab && cab.type) || newType || "base";
    const d = state.cabDefaults || defaultCabRoles();
    const c = { id: uid(), name: "", type, ...Cutlist.CABINET_DEFAULTS[type], ...fitForType(type), ...(isNew ? { drawerGrain: "v", hingeGrid: true } : {}), materials: { ...d.materials }, edges: { ...d.edges }, worktop: d.worktop, ...(cab || {}) };
    const opt = (value, current, label) => `<option value="${value}" ${String(value) === String(current) ? "selected" : ""}>${esc(label)}</option>`;
    const { form } = openModal({
      title: t(isNew ? "cab.addTitle" : "cab.editTitle"),
      submitLabel: t(isNew ? "btn.addCabinet" : "btn.save"),
      body: `
        <div class="grid cols-2">
          <label class="field">${t("f.name")}<input name="name" value="${esc(c.name || (isNew ? cabType(type) : ""))}" placeholder="${esc(t("cab.placeholder"))}"></label>
          <label class="field">${t("f.type")}<select name="type">${Object.entries(Cutlist.CATEGORIES).map(([cat, keys]) => `<optgroup label="${esc(t("cat." + cat))}">${keys.map((k) => opt(k, c.type, cabType(k))).join("")}</optgroup>`).join("")}</select></label>
          <label class="field"><span data-lbl="carcass table">${t("f.cabWidth")}</span><span data-lbl="bed" hidden>${t("f.bedW")}</span><input name="width" list="bedWidths" inputmode="decimal" value="${c.width}"></label>
          <label class="field"><span data-lbl="carcass table">${t("f.cabDepth")}</span><span data-lbl="bed" hidden>${t("f.bedL")}</span><input name="depth" inputmode="decimal" value="${c.depth}"></label>
          <label class="field"><span data-lbl="carcass">${t("f.cabHeightAny")}</span><span data-lbl="table" hidden>${t("f.tableHeight")}</span><span data-lbl="bed" hidden>${t("f.bedTop")}</span><input name="height" inputmode="decimal" value="${c.height}"></label>
          ${["bedHead", "bedClear", "bedRecess", "bedPlay"].map((k) => `<label class="field" data-bedonly>${t("f." + k)}<input name="${k}" inputmode="decimal" value="${c[k] ?? Cutlist.CABINET_DEFAULTS.bed[k]}"></label>`).join("")}
          <label class="field" data-bedonly>${t("f.bedStorage")}<select name="bedStorage">${Cutlist.BED_STORAGE.map((k) => opt(k, c.bedStorage || "none", t("f.bedStorage." + k))).join("")}</select></label>
          <label class="field" data-kitchenonly>${t("lay.wall")}<select name="wall">${Layout.WALLS_OF[(state.layout || {}).shape || "straight"].map((w) => opt(w, c.wall || "A", t("lay.wallName", { w }))).join("")}</select></label>
          <label class="field" data-kitchenonly>${t("lay.appliance")}<select name="appliance">${["", "sink", "hob", "fridge"].map((k) => opt(k, c.appliance ?? (c.type === "sink" ? "sink" : ""), t("lay.app." + (k || "none")))).join("")}</select></label>
          <label class="field" data-tableonly>${t("f.legType")}<select name="legType">${Cutlist.LEG_TYPES.map((k) => opt(k, c.legType || "panel", t("leg." + k))).join("")}</select></label>
          <label class="field" data-wardrobe>${t("f.rails")}<input name="rails" type="number" min="0" step="1" value="${c.rails ?? 1}"></label>
          <label class="field" data-carcass>${t("cab.heightMode")}<select name="heightMode">${opt("carcass", c.heightMode, t("cab.mode.carcass"))}${opt("total", c.heightMode, t("cab.mode.total"))}</select></label>
          <label class="field" data-carcass>${t("f.shelves")}<input name="shelves" type="number" min="0" step="1" value="${c.shelves}"></label>
          <label class="field" data-carcass>${t("f.doors")}<input name="doors" type="number" min="0" step="1" value="${c.doors}"></label>
          <label class="field" data-carcass>${t("f.drawers")}<input name="drawers" type="number" min="0" step="1" value="${c.drawers}"></label>
          <label class="field" data-split>${t("f.drawerPos")}<select name="drawerPos">${opt("bottom", Cutlist.frontLayout({ ...c, doors: 1, drawers: 1 }, state.settings).onTop ? "top" : "bottom", t("f.drawerPos.bottom"))}${opt("top", Cutlist.frontLayout({ ...c, doors: 1, drawers: 1 }, state.settings).onTop ? "top" : "bottom", t("f.drawerPos.top"))}</select></label>
          <label class="field" data-split>${t("f.drawerZone")}<input name="drawerZone" inputmode="decimal" value="${c.drawerZone || ""}"></label>
          <label class="field" data-doortype>${t("f.doorType")}<select name="doorType">${Cutlist.DOOR_TYPES.map((k) => opt(k, c.doorType || "overlay", t("f.doorType." + k))).join("")}</select></label>
          <label class="field" data-opening>${t("f.opening")}<select name="opening">${["handle", "push"].map((k) => opt(k, c.opening || "handle", t("f.opening." + k))).join("")}</select></label>
          <label class="field" data-backmount>${t("f.backMount")}<select name="backMount">${Cutlist.BACK_MOUNTS.map((k) => opt(k, c.backMount || "applied", t("f.backMount." + k))).join("")}</select></label>
          <label class="field" data-hinges>${t("f.hingeGrid")}<select name="hingeGrid">${opt("grid", c.hingeGrid ? "grid" : "exact", t("f.hingeGrid.grid"))}${opt("exact", c.hingeGrid ? "grid" : "exact", t("f.hingeGrid.exact"))}</select></label>
          <label class="field" data-drawer>${t("f.drawerGrain")}<select name="drawerGrain">${opt("v", c.drawerGrain || "h", t("f.drawerGrain.v"))}${opt("h", c.drawerGrain || "h", t("f.drawerGrain.h"))}</select></label>
          <label class="field check" data-flow><span><input type="checkbox" name="drawerFlow" ${c.drawerFlow ? "checked" : ""}> ${t("f.drawerFlow")}</span><small class="muted">${t("f.drawerFlowHint")}</small></label>
          <label class="field" data-drawer>${t("dr.system")}<select name="drawerSystem">${opt("none", c.drawerSystem, t("dr.none"))}${["tandembox", "legrabox", "movento"].map((k) => opt(k, c.drawerSystem, Cutlist.DRAWER_SYSTEMS[k].label)).join("")}</select></label>
          <label class="field" data-drawer data-metal>${t("dr.height")}<select name="drawerHeight"></select></label>
          <label class="field" data-drawer>${t("dr.nl")}<select name="drawerNL">${opt(0, c.drawerNL || 0, t("dr.auto"))}${Cutlist.NOMINAL_LENGTHS.map((v) => opt(v, c.drawerNL, v + " mm")).join("")}</select></label>
          <label class="field" data-drawer data-wood>${t("dr.boxHeight")}<input name="drawerBoxHeight" inputmode="decimal" value="${c.drawerBoxHeight || ""}" placeholder="${esc(t("dr.auto"))}"></label>
        </div>
        <datalist id="bedWidths"></datalist>
        <div class="fit-panel" id="bedBox" hidden><div id="bedSvg" class="bed-svg"></div></div>
        <p class="warn-box" id="cabSag" hidden></p>
        <div data-fitbox>${fitFields(c, true)}</div>
        ${roleRows(c)}
        <p class="warn-box" id="cabHeights" style="margin:12px 0 0;color:var(--text);border-color:rgba(56,189,248,.45);background:rgba(56,189,248,.10)"></p>
        <p class="hint" data-carcass>${t("cab.hint")}</p>
        <p class="hint" data-bedonly>${t("fur.bedHint")}</p>
        <div id="cabPreview" style="margin-top:12px"></div>`,
      onSubmit(form) {
        const next = readCabinetForm(form, c.id);
        const thick = num(state.settings.carcassThickness, 18);
        const { carcass } = Cutlist.cabinetHeights(next);
        const bad = isBed(next.type) ? next.width < 500 || next.depth < 1000 || bedOf(next).sideH < 60 || next.bedHead <= 100 : isTable(next.type) ? next.width <= 100 || next.depth <= 100 || next.height <= 100 : innerWidth(next) <= 0 || carcass <= 2 * thick || next.depth <= 40;
        if (bad) {
          toast(t("cab.tooSmall"));
          return false;
        }
        if (isNew) state.cabinets.push(next);
        else state.cabinets = state.cabinets.map((x) => (x.id === next.id ? next : x));
        commit();
        toast(t(isNew ? "cab.added" : "cab.saved", { name: next.name }));
      },
    });

    let autoName = cabType(c.type);
    const preview = () => {
      syncRoles(form);
      const tmp = readCabinetForm(form, "preview");
      tmp.name = "";
      const h = Cutlist.cabinetHeights(tmp);
      const tl = thickOf(tmp.materials.sideL);
      const tr = thickOf(tmp.materials.sideR);
      $("#cabHeights", form).innerHTML = `${esc(t("cab.heightSummary", { c: fmt(h.carcass), l: fmt(h.legs), t: fmt(h.total) }))}<br>${esc(t("cab.innerWidth", { w: fmt(tmp.width), l: fmt(tl, 1), r: fmt(tr, 1), i: fmt(innerWidth(tmp), 1) }))}`;
      fitUpdate(form, tmp.type);
      drawerHandleUpdate(form, tmp);
      $("[data-fitbox]", form).hidden = noCarcass(tmp.type);
      form.querySelector('[data-fit="legs"]').hidden = !legsAllowed(tmp.type);
      const floor = Cutlist.FLOOR_TYPES.includes(tmp.type);
      form.worktop.disabled = !floor;
      form.mat_worktop.disabled = !floor || !form.worktop.checked;
      form.eb_worktop.disabled = form.mat_worktop.disabled;
      // tables: only size, height and leg type; wardrobe: hanging rails
      const table = isTable(tmp.type);
      const bed = isBed(tmp.type);
      form.querySelectorAll("[data-carcass]").forEach((l) => { l.hidden = table || bed; });
      form.querySelectorAll("[data-bedonly]").forEach((l) => { l.hidden = !bed; });
      // corner units have a fixed number of doors
      form.doors.readOnly = isCorner(tmp.type);
      if (isCorner(tmp.type)) form.doors.value = tmp.doors = Cutlist.doorCount(tmp);
      form.querySelectorAll("[data-tableonly]").forEach((l) => { l.hidden = !table; });
      form.querySelectorAll("[data-kitchenonly]").forEach((l) => { l.hidden = Cutlist.categoryOf(tmp.type) !== "kitchen"; });
      form.querySelectorAll("[data-wardrobe]").forEach((l) => { l.hidden = tmp.type !== "wardrobe"; });
      const kind = bed ? "bed" : table ? "table" : "carcass";
      form.querySelectorAll("[data-lbl]").forEach((l) => { l.hidden = !l.dataset.lbl.split(" ").includes(kind); });
      $("#bedWidths", form).innerHTML = bed ? [800, 900, 1000, 1200, 1400, 1600, 1800, 2000].map((v) => `<option value="${v}"></option>`).join("") : "";
      $("#bedBox", form).hidden = !bed;
      if (table) $("#cabHeights", form).textContent = t("fur.tableInfo", { h: fmt(tmp.height), leg: t("leg." + tmp.legType) });
      // shelves span one compartment
      const { bays } = Cutlist.compartments(tmp, tl, tr, thickOf(tmp.materials.bottom));
      const sagW = bays.length > 1 ? Math.max(...bays.map((b) => b.w)) : innerWidth(tmp);
      const warns = table || bed ? [] : [tmp.shelves > 0 && sagW > 800 ? t("fur.sag", { w: fmt(sagW) }) : "", Cutlist.halfOverlayDoors(tmp).length ? t("fur.divider") : "", ...Cutlist.doorChecks(tmp, state.settings, state.materials).map(({ code, ...v }) => t("door.w." + code, Object.fromEntries(Object.entries(v).map(([k, n]) => [k, fmtMm(n)]))))].filter(Boolean);
      $("#cabSag", form).hidden = !warns.length;
      $("#cabSag", form).textContent = warns.join(" ");
      if (bed) {
        const b = bedOf(tmp);
        $("#cabHeights", form).textContent = t("fur.bedInfo", { w: fmt(b.outW), l: fmt(b.outL), s: fmt(b.sideH), n: b.bases, bw: fmt(b.baseW), bl: fmt(b.baseL) });
        $("#bedSvg", form).innerHTML = b.sideH > 0 ? bedSvg(b) : "";
        const msg = !b.stripFits ? t("fur.bedStripWarn", { s: fmt(b.sideH), m: fmt(Math.max(0, b.sideH - b.strip)) }) : !b.beamFits ? t("fur.bedBeamWarn") : b.head < b.top ? t("fur.bedHeadWarn") : b.storage && !b.storage.fits ? t(b.storage.kind === "drawers" ? "fur.bedDrawerWarn" : "fur.bedBoxWarn") : "";
        const st = b.storage;
        if (st && st.fits) $("#cabHeights", form).textContent += " · " + (st.kind === "drawers" ? t("fur.bedDrawers", { w: fmt(st.frontL), h: fmt(st.frontH), d: fmt(st.depth) }) : t("fur.bedBoxInfo", { n: st.count, w: fmt(st.width), l: fmt(st.length), h: fmt(st.height) }));
        $("#cabSag", form).hidden = !msg;
        $("#cabSag", form).textContent = msg;
      }
      // doors and drawers in one cabinet: the drawers get their own part of the front
      const fr = Cutlist.frontLayout(tmp, state.settings);
      const split = fr.split && !table && !bed;
      form.querySelectorAll("[data-split]").forEach((l) => { l.hidden = !split; });
      if (split) {
        form.drawerZone.placeholder = `${t("dr.auto")} (${fmt(Cutlist.frontLayout({ ...tmp, drawerZone: 0 }, state.settings).zone)})`;
        $("#cabHeights", form).innerHTML += `<br>${esc(t("fur.split", { d: fmt(fr.doorH, 1), n: tmp.drawers, f: fmt(fr.drawerH, 1) }))}`;
      }
      const kindOfDoor = Cutlist.doorKind(tmp);
      const plain = !table && !bed && !isCorner(tmp.type);
      form.querySelector("[data-hinges]").hidden = !(tmp.doors > 0) || table || bed || kindOfDoor === "sliding" || kindOfDoor === "lift";
      form.querySelector("[data-doortype]").hidden = !(tmp.doors > 0) || !plain;
      form.querySelector("[data-opening]").hidden = !(tmp.doors > 0 || tmp.drawers > 0) || !plain || kindOfDoor === "sliding";
      form.querySelector("[data-backmount]").hidden = table || bed || tmp.type === "cornerL";
      const noHandles = plain && Cutlist.handleTypeOf({ ...tmp, handleType: "knob" }) === "none";
      form.querySelector('[data-fit="handle"]').hidden = noHandles;
      if (noHandles) form.querySelector('[data-fit="drawerHandle"]').hidden = true;
      if (!table && !bed) $("#cabHeights", form).innerHTML += doorInfo(tmp).map((x) => `<br>${esc(x)}`).join("");
      form.querySelector("[data-flow]").hidden = !(tmp.drawers > 1 && tmp.drawerGrain === "v" && !table && !bed);
      // drawer system fields: only with drawers; height codes depend on the system
      const sysKey = tmp.drawers > 0 ? tmp.drawerSystem : "none";
      const sys = drawerSystems()[sysKey];
      form.querySelectorAll("[data-drawer]").forEach((l) => { l.hidden = !(tmp.drawers > 0) || (l.matches("[data-metal]") && (!sys || sys.kind !== "metal")) || (l.matches("[data-wood]") && (!sys || sys.kind !== "wood")); });
      if (sys && sys.kind === "metal") {
        const codes = Object.keys(sys.backH || {});
        const cur = codes.includes(form.drawerHeight.value) ? form.drawerHeight.value : codes.includes(c.drawerHeight) && !form.drawerHeight.dataset.init ? c.drawerHeight : codes[0];
        form.drawerHeight.innerHTML = codes.map((k) => `<option value="${esc(k)}" ${k === cur ? "selected" : ""}>${esc(k)} · ${t("dr.backH", { h: sys.backH[k] })}${sys.verified[k] ? "" : " ⚠"}</option>`).join("");
        form.drawerHeight.dataset.init = "1";
      }
      form.mat_drawer.disabled = !sys;
      form.eb_drawer.disabled = !sys || sys.kind !== "wood";
      const parts = Cutlist.cabinetParts(tmp, partSettings(), state.materials);
      const hw = Cutlist.cabinetHardware(tmp, state.settings, state.materials);
      $("#cabPreview", form).innerHTML = `
        <div class="table-wrap"><table>
          <thead><tr><th>${t("f.part")}</th><th class="num">L</th><th class="num">W</th><th class="num">${t("f.qty")}</th><th>${t("f.material")}</th></tr></thead>
          <tbody>${parts.map((p) => `<tr><td>${esc(t("pn." + p.partKey))}</td><td class="num">${fmt(p.length, 1)}</td><td class="num">${fmt(p.width, 1)}</td><td class="num">${p.qty}</td><td>${esc(matName(materialById(p.material)))}</td></tr>`).join("")}</tbody>
        </table></div>
        ${drawerInfo(tmp)}
        <p class="hint">${hardwareSummary(hw)}</p>`;
    };
    form.type.addEventListener("change", () => {
      // the name follows the type until the person has typed their own name (text typed after the type name is kept)
      const nm = form.name.value.trim();
      const nextAuto = cabType(form.type.value);
      if (!nm) form.name.value = nextAuto;
      else if (nm === autoName || nm.startsWith(autoName + " ")) form.name.value = nextAuto + nm.slice(autoName.length);
      autoName = nextAuto;
      const d = Cutlist.CABINET_DEFAULTS[form.type.value];
      form.drawerZone.value = "";
      form.drawerPos.value = Cutlist.FLOOR_TYPES.includes(form.type.value) ? "top" : "bottom";
      for (const k of CAB_FIELDS) if (d[k] !== undefined && form[k]) form[k].value = d[k];
      const fit = fitForType(form.type.value);
      form.useDefaultHandle.checked = fit.useDefaultHandle;
      form.useDefaultLegs.checked = fit.useDefaultLegs;
      setFit(form, fit);
      preview();
    });
    const roleBox = form.querySelector(".role-box");
    form.addEventListener("click", (e) => {
      const lk = e.target.closest("[data-link]");
      if (lk) {
        roleBox.dataset[lk.dataset.link === "sides" ? "linkSides" : "linkEnds"] = lk.dataset.v;
        preview();
        return;
      }
      const b = e.target.closest("[data-roles]");
      if (!b) return;
      if (b.dataset.roles === "same") {
        for (const r of ["sideR", "bottom", "top", "body", "shelf"]) {
          form["mat_" + r].value = form.mat_sideL.value;
          form["eb_" + r].value = form.eb_sideL.value;
        }
        roleBox.dataset.linkSides = "1";
        roleBox.dataset.linkEnds = "1";
        form.shelfSame.checked = true;
      } else if (b.dataset.roles === "load") {
        const def = state.cabDefaults || defaultCabRoles();
        // defaults saved before bottom/top existed: both follow the old "body" board
        const dm = { bottom: (def.materials || {}).body, top: (def.materials || {}).body, ...def.materials };
        const de = { bottom: (def.edges || {}).body, top: (def.edges || {}).body, ...def.edges };
        for (const r of BOARD_ROLES) if (dm[r] && form["mat_" + r]) form["mat_" + r].value = dm[r];
        for (const r of EDGE_ROLES) if (de[r] && form["eb_" + r]) form["eb_" + r].value = de[r];
        form.worktop.checked = Boolean(def.worktop);
        const cur = readCabinetForm(form, "defaults");
        const fl = linkFlags({ materials: cur.materials, edges: cur.edges });
        roleBox.dataset.linkSides = fl.sides ? "1" : "0";
        roleBox.dataset.linkEnds = fl.ends ? "1" : "0";
        form.shelfSame.checked = fl.shelf;
      } else {
        const cur = readCabinetForm(form, "defaults");
        state.cabDefaults = { materials: cur.materials, edges: cur.edges, worktop: cur.worktop };
        save();
        flashSaved();
        toast(t("cab.defaultsSaved"));
      }
      preview();
    });
    bindFit(form, preview);
    form.addEventListener("input", preview);
    form.addEventListener("change", preview);
    preview();
  }

  const partSettings = () => ({ ...state.settings, drawerSystems: drawerSystems(), worktopRun: Boolean(state.layout && state.layout.worktopRun) });
  const thickOf = (id) => num((materialById(id) || {}).thickness, num(state.settings.carcassThickness, 18)) || num(state.settings.carcassThickness, 18);
  const innerWidth = (cab) => num(cab.width) - thickOf(Cutlist.cabinetRoles(cab).materials.sideL) - thickOf(Cutlist.cabinetRoles(cab).materials.sideR);

  /** Drawer box line in the cabinet dialog: system, NL and warnings. */
  function drawerInfo(cab) {
    const sys = drawerSystems()[cab.drawerSystem];
    if (!(cab.drawers > 0) || !sys) return "";
    const box = drawerBoxes(cab);
    const depth = Cutlist.backPanel(cab, state.settings, Cutlist.roleThickness(cab, state.settings, state.materials)).usable;
    const warn = [];
    if (box.warnings.includes("noNL")) warn.push(t("dr.warnNL"));
    if (box.warnings.includes("noBackHeight")) warn.push(t("dr.warnBack"));
    if (box.warnings.includes("nlTooDeep")) warn.push(t("dr.warnDeep"));
    if (box.warnings.includes("boxTooSmall")) warn.push(t("dr.warnSmall"));
    const unverified = sys.kind === "metal" ? !sys.verified[cab.drawerHeight] : !sys.verified.recess;
    const text = box.nl ? t("dr.info", { sys: sys.label, nl: box.nl, d: fmt(depth, 1), c: fmt(state.settings.drawerClearance ?? 10), lw: fmt(innerWidth(cab), 1) }) : "";
    return `<p class="hint">${esc(text)}${unverified ? ` <b style="color:#fcd34d">⚠ ${esc(t("dr.checkBlum"))}</b>` : ""}</p>${warn.length ? `<p class="warn-box">${warn.map(esc).join("<br>")}</p>` : ""}`;
  }

  /** Leg line text: "Adjustable leg 100–150 mm" or "Fixed leg 120 mm". */
  const legLabel = (hw) => (hw.legMax > 0 ? t("hw.legAdj", { min: fmt(hw.legMin), max: fmt(hw.legMax) }) : t("hw.legFixed", { h: fmt(hw.legHeight) }));

  /** Sizes of inset, sliding and lift-up doors and of the back panel groove, for the cabinet window. */
  function doorInfo(cab) {
    const out = [];
    const th = Cutlist.roleThickness(cab, state.settings, state.materials);
    const kind = Cutlist.doorKind(cab);
    const fronts = Cutlist.doorFronts(cab, state.settings, th);
    const size = fronts.length ? { n: fronts.length, h: fmtMm(fronts[0].h), w: [...new Set(fronts.map((f) => fmtMm(f.w)))].join(" / ") } : null;
    if (size && kind === "inset") {
      const plan = Cutlist.drillPlan(cab, partSettings(), state.materials).parts;
      const door = plan.find((p) => p.key === "door");
      const cup = door.holes.find((h) => h.kind === "cup").x;
      const plate = plan.flatMap((p) => p.holes).find((h) => h.kind === "plate").x;
      out.push(t("door.info.inset", { h: size.h, w: size.w, x: fmtMm(plate), b: fmtMm(Math.min(cup, door.w - cup) - 17.5), s: fmtMm(Cutlist.shelfSetback(cab, th)) }));
    }
    if (size && kind === "sliding") out.push(t("door.info.sliding", { ...size, o: 24, d: fmt(Math.max(...fronts.map((f) => f.z)) + th.front) }));
    if (size && kind === "lift") {
      const hw = Cutlist.cabinetHardware(cab, state.settings, state.materials);
      out.push(t("door.info.lift", { h: size.h, w: size.w, kg: fmtMm(hw.liftKg), f: fmt(hw.liftFactor), set: hw.liftSet || "–" }));
    }
    const back = Cutlist.backPanel(cab, state.settings, th);
    if (back.groove) out.push(t("door.info.groove", { w: fmtMm(back.width), d: fmtMm(back.depth), i: fmtMm(back.inset), u: fmtMm(back.usable) }));
    return out;
  }

  /** Drawer boxes of a cabinet, with the depth in front of its back panel. */
  const drawerBoxes = (cab) => Cutlist.drawerBoxParts(cab, innerWidth(cab), partSettings(), thickOf(Cutlist.cabinetRoles(cab).materials.back));

  /** One-line hardware summary for a cabinet (only non-zero items). */
  function hardwareSummary(hw) {
    const items = [
      [hw.legs, legLabel(hw)],
      [hw.hinges, t("hw.hinges")],
      [hw.hingesHalf, t("hw.hingesHalf")],
      [hw.hingesInset, t("hw.hingesInset")],
      [hw.slidingSets, t("hw.sliding")],
      [hw.lifts, `${t("hw.lifts")} ${hw.liftSet}`.trim()],
      [hw.tipOnShort, t("hw.tipOnShort")],
      [hw.tipOnLong, t("hw.tipOnLong")],
      [hw.tipOnPlates, t("hw.tipOnPlates")],
      [hw.tipOnDrawers, t("hw.tipOnDrawers")],
      [hw.handleType === "bar" ? hw.handles : 0, t("hw.handles") + ` (${t("hw.barNote", { s: hw.handleSpacing })})`],
      [hw.handleType === "knob" ? hw.handles : 0, t("hw.knobs")],
      [hw.handleHoles, t("hw.holes")],
      [hw.runnerPairs, t("hw.runners")],
      [hw.shelfPins, t("hw.pins")],
      [hw.connectors, t("dr.joint." + (hw.connectorType || "none"))],
      [hw.bedFittings, t("hw.bedFittings")],
      [hw.bedFeet, `${t("hw.bedFeet")} (${fmt(hw.bedFootHeight)} mm)`],
      [hw.casters, t("hw.casters")],
      [hw.bedLifts, t("hw.bedLift")],
      [hw.slatBases, `${t("hw.slatBase")} (${fmt(hw.slatBaseW)} × ${fmt(hw.slatBaseL)} mm)`],
    ].filter(([n]) => n > 0);
    return items.map(([n, label]) => `${n} × ${esc(label)}`).join(" · ");
  }

  function partInfoDialog(partId, copy, sheetNo, materialName) {
    const p = allParts().find((x) => x.id === partId);
    if (!p) return;
    const edges = ["L1", "L2", "W1", "W2"].filter((k) => p.edges && p.edges[k]).join(", ") || t("info.none");
    openModal({
      title: p.name,
      body: `
        <div class="grid cols-2">
          <div><div class="stat-label">${t("info.size")}</div><div class="stat-value" style="font-size:20px">${fmt(p.length, 1)} × ${fmt(p.width, 1)} mm</div></div>
          <div><div class="stat-label">${t("info.copy")}</div><div class="stat-value" style="font-size:20px">${copy} / ${p.qty}</div></div>
          <div><div class="stat-label">${t("f.material")}</div><div>${esc(materialName)}</div></div>
          <div><div class="stat-label">${t("info.sheet")}</div><div>#${sheetNo}</div></div>
          <div><div class="stat-label">${t("info.edgeBanding")}</div><div>${edges}</div></div>
          <div><div class="stat-label">${t("info.grainLock")}</div><div>${t(p.grain ? "info.yes" : "info.no")}</div></div>
        </div>
        ${p.generated ? `<p class="hint">${t("info.generated")}</p>` : ""}`,
      extraButtons: p.generated ? "" : `<button class="btn" type="button" data-edit>${t("btn.editPart")}</button>`,
    }).backdrop.querySelector("[data-edit]")?.addEventListener("click", (e) => {
      e.target.closest(".modal-backdrop").querySelector("[data-close]").click();
      partDialog(state.parts.find((x) => x.id === partId));
    });
  }

  function exportDialog() {
    const { backdrop } = openModal({
      title: t("exp.title"),
      body: `
        <div class="grid cols-2">
          <button class="btn primary" type="button" data-x="xlsx" style="grid-column:1/-1">${t("exp.xlsx")}</button>
          <button class="btn" type="button" data-x="print-plan">${t("exp.printPlan")}</button>
          <button class="btn" type="button" data-x="print-labels">${t("exp.printLabels")}</button>
          <button class="btn" type="button" data-x="skp">${t("exp.skp")}</button>
          <button class="btn" type="button" data-x="stl">${t("exp.stl")}</button>
          <button class="btn" type="button" data-x="json">${t("exp.json")}</button>
          <button class="btn" type="button" data-x="import">${t("exp.import")}</button>
        </div>
        <details style="margin-top:14px">
          <summary class="muted" style="cursor:pointer">${t("exp.csvMore")}</summary>
          <p class="hint">${t("exp.csvWarn")}</p>
          <div class="grid cols-2">
            <button class="btn" type="button" data-x="csv-parts">${t("exp.csvParts")}</button>
            <button class="btn" type="button" data-x="csv-layout">${t("exp.csvLayout")}</button>
          </div>
          <p class="hint">${t("exp.hint")}</p>
        </details>
        <input type="file" accept="application/json,.json" hidden data-file>`,
    });
    backdrop.addEventListener("click", (e) => {
      const b = e.target.closest("[data-x]");
      if (!b) return;
      const x = b.dataset.x;
      if (x === "xlsx") downloadXlsx();
      else if (x === "csv-parts") downloadCsvParts();
      else if (x === "csv-layout") downloadCsvLayout();
      else if (x === "print-plan") printMode("plan");
      else if (x === "print-labels") printMode("labels");
      else if (x === "skp" || x === "stl") download3d(x, b);
      else if (x === "json") download(`${slug(state.name)}.cutlist.json`, JSON.stringify(state, null, 2), "application/json");
      else if (x === "import") $("[data-file]", backdrop).click();
    });
    $("[data-file]", backdrop).addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        if (!Array.isArray(data.parts) || !Array.isArray(data.materials)) throw new Error(t("exp.notCutlist"));
        state = migrate({ ...defaultState(), ...data });
        commit();
        toast(t("exp.opened", { name: state.name }));
        backdrop.querySelector("[data-close]").click();
      } catch (err) {
        toast(t("exp.openFailed", { error: err.message }));
      }
    });
  }

  // ------------------------------------------------------------------ furniture from a link (MCP server)

  /** "#p=..." in the address: shows what is in it, keeps the open project under Projects, then opens it in 3D. */
  async function openShared() {
    const hash = location.hash;
    let shared;
    try {
      shared = await Share.fromHash(hash);
    } catch (err) {
      history.replaceState(null, "", "#" + view);
      toast(t("share.bad"));
      return;
    }
    const open = () => {
      const next = defaultState();
      next.name = shared.name || t("share.name");
      Object.assign(next.settings, shared.settings);
      for (const b of shared.boards) {
        const own = next.materials.find((m) => m.id === b.id);
        if (own) Object.assign(own, b);
        else next.materials.push({ name: b.id, length: 2800, width: 2070, thickness: 18, grain: false, price: 0, ...b });
        if (b.id === "carcass" && b.thickness) next.settings.carcassThickness = b.thickness;
      }
      next.cabinets = shared.cabinets.map((c) => ({
        ...c, id: uid(), name: c.name || cabType(c.type),
        // the link carries its own handles and legs, not the project defaults
        useDefaultHandle: false, useDefaultLegs: false,
      }));
      state = migrate(next);
      planCache = { key: "", result: null };
      save();
      view = "";
      go("view3d");
      toast(t("exp.opened", { name: state.name }));
    };
    history.replaceState(null, "", "#" + view);
    if (!state.cabinets.length && !state.parts.length) { open(); return; }
    openModal({
      title: t("share.title"),
      body: `<p>${t("share.body")}</p><ul>${shared.cabinets.map((c) => `<li>${esc(c.name || cabType(c.type))} · ${fmt(c.width)} × ${fmt(c.height)} × ${fmt(c.depth)} mm</li>`).join("")}</ul><p class="hint">${esc(t("share.keep", { name: projectLabel(state.name) }))}</p>`,
      submitLabel: t("btn.open"),
      onSubmit() {
        // the open project stays: under its own name, or a free one when that is taken by another project
        const projects = load(STORE_PROJECTS) || {};
        let name = state.name;
        for (let n = 2; projects[name] && JSON.stringify(projects[name]) !== JSON.stringify(state); n++) name = `${state.name} (${n})`;
        projects[name] = { ...state, name };
        try {
          localStorage.setItem(STORE_PROJECTS, JSON.stringify(projects));
        } catch {
          toast(t("foot.saveFailed"));
          return false;
        }
        open();
      },
    });
  }

  /** Furniture shown in 3D -> SketchUp or STL file. Built from a separate closed view, whatever the 3D page shows. */
  async function download3d(kind, button) {
    const model = kitchenModel();
    if (!model.cabinets.length) { toast(t("v3.empty")); return; }
    button.disabled = true;
    const holder = document.createElement("div");
    holder.style.cssText = "position:fixed;left:-9999px;top:0;width:64px;height:64px";
    document.body.appendChild(holder);
    let tmp = null;
    try {
      viewerModule = viewerModule || (await import("./view3d.js"));
      const { toSkp, toStl } = await import("./export3d.js");
      tmp = viewerModule.createViewer(holder, model, {});
      const solids = tmp.solids().map((s) => ({ ...s, name: I18n.STRINGS.en["pn." + s.name] ? t("pn." + s.name) : t("x3." + s.name) }));
      const bytes = kind === "skp" ? toSkp(solids, await import("./vendor/openskp-bundle.js")) : toStl(solids);
      download(`${slug(state.name)}.${kind}`, bytes, kind === "skp" ? "application/vnd.sketchup.skp" : "model/stl");
    } catch (err) {
      toast(t("exp.failed3d", { error: err.message }));
    } finally {
      if (tmp) tmp.dispose();
      holder.remove();
      button.disabled = false;
    }
  }

  const HELP_TABS = ["start", "table", "cabinet", "bed", "window", "door", "info"];

  /** Wall + opening drawing for the window / door guides: top view (along the wall) and front view (heights). */
  function helpPlanSvg(o, hl) {
    const wallLen = o.wall || 2800;
    const s = 250 / wallLen;
    const x0 = 24;
    const ox = x0 + o.from * s;
    const ow = o.width * s;
    const col = o.type === "door" ? "#f59e0b" : "#38bdf8";
    const on = (k) => hl.includes(k);
    const dim = (k) => (on(k) ? { c: "#fde68a", w: 2.4, f: 700 } : { c: "#8794aa", w: 1, f: 400 });
    const hLine = (k, xa, xb, y, txt) => { const d = dim(k); return `<line x1="${xa}" y1="${y}" x2="${xb}" y2="${y}" stroke="${d.c}" stroke-width="${d.w}"/><line x1="${xa}" y1="${y - 4}" x2="${xa}" y2="${y + 4}" stroke="${d.c}" stroke-width="${d.w}"/><line x1="${xb}" y1="${y - 4}" x2="${xb}" y2="${y + 4}" stroke="${d.c}" stroke-width="${d.w}"/><text x="${(xa + xb) / 2}" y="${y - 5}" fill="${d.c}" font-size="10.5" font-weight="${d.f}" text-anchor="middle">${txt}</text>`; };
    const vLine = (k, x, ya, yb, txt, right) => { const d = dim(k); return `<line x1="${x}" y1="${ya}" x2="${x}" y2="${yb}" stroke="${d.c}" stroke-width="${d.w}"/><line x1="${x - 4}" y1="${ya}" x2="${x + 4}" y2="${ya}" stroke="${d.c}" stroke-width="${d.w}"/><line x1="${x - 4}" y1="${yb}" x2="${x + 4}" y2="${yb}" stroke="${d.c}" stroke-width="${d.w}"/><text x="${x + (right ? 6 : -6)}" y="${(ya + yb) / 2 + 4}" fill="${d.c}" font-size="10.5" font-weight="${d.f}" text-anchor="${right ? "start" : "end"}">${txt}</text>`; };
    // top view
    let svg = `<text x="${x0}" y="12" fill="#9aa8bd" font-size="10">${esc(t("help.view.top"))}</text>`;
    svg += `<rect x="${x0}" y="20" width="250" height="10" fill="#334155" stroke="#94a3b8" stroke-width="1"/>`;
    svg += `<rect x="${ox}" y="20" width="${ow}" height="10" fill="${col}"/>`;
    svg += `<circle cx="${x0}" cy="25" r="3.5" fill="#fde68a"/><text x="${x0}" y="44" fill="#9aa8bd" font-size="9" text-anchor="middle">${esc(t("help.wallStart"))}</text>`;
    svg += hLine("from", x0, ox, 58, fmt(o.from));
    svg += hLine("width", ox, ox + ow, 58, fmt(o.width));
    // front view
    const floor = 196;
    const k = 110 / 2600;
    const yb = floor - (o.sill || 0) * k;
    const yt = yb - o.height * k;
    svg += `<text x="${x0}" y="80" fill="#9aa8bd" font-size="10">${esc(t("help.view.front"))}</text>`;
    svg += `<rect x="${x0}" y="${floor - 110}" width="250" height="110" fill="rgba(148,163,184,.12)" stroke="#94a3b8" stroke-width="1"/>`;
    svg += `<rect x="${ox}" y="${yt}" width="${ow}" height="${o.height * k}" fill="${col}" opacity=".85"/>`;
    svg += `<line x1="${x0 - 8}" y1="${floor}" x2="${x0 + 258}" y2="${floor}" stroke="#94a3b8" stroke-width="2"/><text x="${x0 + 254}" y="${floor + 12}" fill="#9aa8bd" font-size="9" text-anchor="end">${esc(t("help.floor"))}</text>`;
    svg += vLine("height", ox - 8, yt, yb, fmt(o.height), false);
    if (o.type !== "door") svg += vLine("sill", ox + ow + 8, yb, floor, fmt(o.sill), true);
    return `<svg viewBox="0 0 300 210" class="hg-plansvg" role="img" aria-label="${esc(t(o.type === "door" ? "lay.door" : "lay.window"))}">${svg}</svg>`;
  }

  /** The guides: each step is a caption key and a small mock-up scene with the element(s) to click. */
  function helpGuides() {
    const F = (l, v, extra = {}) => ({ l, v, ...extra });
    const cabForm = (vals) => ({
      kind: "form", title: t("btn.addCabinet"), submit: t("btn.addCabinet"),
      fields: [
        F(t("f.name"), vals.name), F(t("f.type"), vals.type, { sel: 1 }),
        F(t("f.cabWidth"), vals.w), F(t("f.cabDepth"), vals.d), F(vals.table ? t("f.tableHeight") : t("f.cabHeightAny"), vals.h),
        ...(vals.table
          ? [F(t("f.legType"), t("leg.panel"), { sel: 1 }), F(t("role.table.group.sides"), t("link.same"), { sel: 1 })]
          : [F(t("f.shelves"), "1"), F(t("f.doors"), "2"), F(t("f.drawers"), "0"), F(t("lay.wall"), t("lay.wallName", { w: "A" }), { sel: 1 }), F(t("role.group.sides"), `${t("link.same")} · ${t("role.shelfSame")}`, { sel: 1 }), F(t("cab.handle"), t("cab.handle.bar"), { sel: 1 })]),
      ],
    });
    const table = cabForm({ table: true, name: cabType("diningTable"), type: cabType("diningTable"), w: "1600", d: "800", h: "750" });
    const cab = cabForm({ name: cabType("base"), type: cabType("base"), w: "600", d: "560", h: "720" });
    const bed = { kind: "form", title: t("btn.addCabinet"), submit: t("btn.addCabinet"), fields: [F(t("f.name"), cabType("bed")), F(t("f.type"), cabType("bed"), { sel: 1 }), F(t("f.bedW"), "1600"), F(t("f.bedL"), "2000"), F(t("f.bedTop"), "380"), F(t("f.bedHead"), "1000"), F(t("f.bedClear"), "150"), F(t("f.bedRecess"), "100"), F(t("f.bedPlay"), "10"), F(t("f.bedStorage"), t("f.bedStorage.drawers"), { sel: 1 }), F(t("role.bed.group.sides"), t("link.same"), { sel: 1 }), F(t("role.bed.front"), "18 mm", { sel: 1 })] };
    const layForm = { kind: "form", title: t("nav.layout"), fields: [F(t("lay.shape"), t("lay.s.L"), { sel: 1 }), F(t("lay.wallLen", { w: "A" }), "3600"), F(t("lay.wallLen", { w: "B" }), "2800")], buttons: [`+ ${t("lay.window")}`, `+ ${t("lay.door")}`] };
    const opening = (o) => ({
      kind: "form", title: t(o.type === "door" ? "lay.door" : "lay.window"), plan: o,
      fields: [F(t("lay.wall"), o.wallId, { sel: 1 }), F(t("lay.from"), fmt(o.from)), F(t("lay.width"), fmt(o.width)), ...(o.type === "door" ? [] : [F(t("lay.sill"), fmt(o.sill))]), F(t("lay.height"), fmt(o.height))],
    });
    const win = opening({ type: "window", wallId: "B", wall: 2800, from: 600, width: 1200, sill: 1000, height: 1200 });
    const door = opening({ type: "door", wallId: "A", wall: 3600, from: 2400, width: 900, sill: 0, height: 2050 });
    const warn = (key, o) => ({ ...o, warn: t(key, { name: cabType("tall"), wall: o.fields[0].v }) });
    const S = (scene, hit, hl = []) => ({ scene, hit, hl });
    return {
      start: [S({ kind: "nav" }, ["materials"]), S({ kind: "top" }, ["cabinet"]), S(cab, [1, "submit"]), S({ kind: "nav" }, ["plan"]), S({ kind: "top" }, ["export"])],
      table: [S({ kind: "top" }, ["cabinet"]), S(table, [1, 0]), S(table, [2, 3]), S(table, [4]), S(table, [5]), S(table, [6]), S(table, ["submit"])],
      cabinet: [S({ kind: "top" }, ["cabinet"]), S(cab, [1, 0]), S(cab, [2, 3, 4]), S(cab, [5, 6, 7]), S(cab, [8]), S(cab, [9]), S(cab, [10]), S(cab, ["submit"]), S({ kind: "nav" }, ["view3d"])],
      bed: [S({ kind: "top" }, ["cabinet"]), S(bed, [1, 0]), S(bed, [2, 3]), S(bed, [4, 5]), S(bed, [6, 7]), S(bed, [8]), S(bed, [10, 11]), S(bed, [9]), S(bed, ["submit"]), S({ kind: "nav" }, ["view3d"])],
      window: [S({ kind: "nav" }, ["layout"]), S(layForm, [0]), S(layForm, [1, 2]), S(layForm, ["b0"]), S(win, [0]), S(win, [1], ["from"]), S(win, [2, 4], ["width", "height"]), S(win, [3], ["sill"]), S(warn("lay.w.window", win), ["warn"])],
      door: [S({ kind: "nav" }, ["layout"]), S(layForm, ["b1"]), S(door, [0]), S(door, [1], ["from"]), S(door, [2, 3], ["width", "height"]), S(warn("lay.w.door", door), ["warn"])],
    };
  }

  function helpScene(step) {
    const sc = step.scene;
    const hit = (k) => step.hit.includes(k);
    const cls = (k) => (hit(k) ? " hg-hit" : "");
    if (sc.kind === "top") {
      const items = [["part", "i-plus", t("top.part")], ["cabinet", "i-kitchen", t("top.cabinet")], ["export", "i-export", t("top.export")]];
      return `<div class="hg-page"><div class="hg-top">${items.map(([k, ic, l]) => `<span class="hg-btn${cls(k)}" data-k="${k}"><svg><use href="#${ic}"/></svg>${esc(l)}</span>`).join("")}<span class="hg-btn" data-k="help"><svg><use href="#i-help"/></svg></span></div><div class="hg-ghost"></div><div class="hg-ghost short"></div></div>`;
    }
    if (sc.kind === "nav") {
      const items = ["plan", "parts", "kitchen", "layout", "view3d", "drill", "materials"];
      return `<div class="hg-page nav"><div class="hg-nav">${items.map((k) => `<span class="hg-nav-i${cls(k)}" data-k="${k}">${esc(t("nav." + k))}</span>`).join("")}</div><div><div class="hg-ghost"></div><div class="hg-ghost short"></div><div class="hg-ghost"></div></div></div>`;
    }
    const fields = sc.fields.map((f, i) => `<div class="hg-f${cls(i)}" data-k="${i}"><span>${esc(f.l)}</span><b class="${f.sel ? "sel" : ""}${hit(i) ? " hg-v" : ""}">${esc(f.v)}</b></div>`).join("");
    const btns = (sc.buttons || []).map((b, i) => `<span class="hg-btn${cls("b" + i)}" data-k="b${i}">${esc(b)}</span>`).join("");
    const plan = sc.plan ? `<div class="hg-plan">${helpPlanSvg(sc.plan, step.hl)}</div>` : "";
    return `<div class="hg-page form${sc.plan ? " with-plan" : ""}"><div class="hg-form"><div class="hg-ftitle">${esc(sc.title)}</div><div class="hg-fields${sc.fields.length > 6 ? " three" : ""}">${fields}</div>
      ${btns ? `<div class="hg-btns">${btns}</div>` : ""}
      ${sc.warn ? `<div class="hg-warn${cls("warn")}" data-k="warn">⚠ ${esc(sc.warn)}</div>` : ""}
      ${sc.submit ? `<div class="hg-foot"><span class="hg-btn primary${cls("submit")}" data-k="submit">${esc(sc.submit)}</span></div>` : ""}</div>${plan}</div>`;
  }

  function helpInfo() {
    return `<ol style="margin:0;padding-left:20px;display:grid;gap:6px">
        ${["s1", "s2", "s3", "s4", "s5"].map((k) => `<li>${t("help." + k)}</li>`).join("")}
      </ol>
      <h3 style="margin:18px 0 6px;font-size:15px">${t("help.assumptions")}</h3>
      <ul style="margin:0;padding-left:20px;display:grid;gap:4px" class="muted">
        ${["a1", "a2", "a3", "a4"].map((k) => `<li>${t("help." + k)}</li>`).join("")}
      </ul>
      <h3 style="margin:18px 0 6px;font-size:15px">${t("help.keyboard")}</h3>
      <p class="muted" style="margin:0">${t("help.keys")}</p>`;
  }

  function helpDialog(startTab = "start") {
    const guides = helpGuides();
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const { backdrop } = openModal({
      title: t("help.title"),
      wide: true,
      body: `<div class="seg hg-tabs" role="tablist">${HELP_TABS.map((k) => `<button type="button" class="chip" role="tab" data-hg-tab="${k}">${esc(t("help.tab." + k))}</button>`).join("")}</div><div class="hg-body"></div>`,
    });
    const body = $(".hg-body", backdrop);
    let tab = startTab;
    let i = 0;
    let playing = false; // step by step with the arrows; Play runs it slowly on its own
    let timers = [];
    let cursorAt = null;
    const clear = () => { timers.forEach(clearTimeout); timers = []; };
    const later = (fn, ms) => timers.push(setTimeout(() => { if (document.body.contains(body)) fn(); else clear(); }, ms));

    function showStep() {
      clear();
      const steps = guides[tab];
      const step = steps[i];
      const stage = $(".hg-stage", body);
      stage.querySelector(".hg-scene").innerHTML = helpScene(step);
      $(".hg-say", body).innerHTML = `<span class="hg-num">${i + 1}</span><span>${t(`help.g.${tab}.${i + 1}`)}</span>`;
      $(".hg-count", body).textContent = t("help.stepOf", { i: i + 1, n: steps.length });
      body.querySelectorAll(".hg-list li").forEach((li, n) => li.classList.toggle("on", n === i));
      body.querySelectorAll(".hg-dot").forEach((d, n) => { d.classList.toggle("on", n === i); d.classList.toggle("done", n < i); d.setAttribute("aria-current", n === i ? "step" : "false"); });
      $("[data-hg=play]", body).textContent = playing ? "⏸ " + t("help.pause") : "▶ " + t("help.play");
      $("[data-hg=prev]", body).disabled = i === 0;
      $("[data-hg=next]", body).disabled = i === steps.length - 1;
      const cur = $(".hg-cursor", stage);
      const target = stage.querySelector(".hg-hit");
      const sr = stage.getBoundingClientRect();
      const pos = (el) => { const r = el.getBoundingClientRect(); return [r.left - sr.left + Math.min(r.width * 0.6, 60), r.top - sr.top + r.height * 0.6]; };
      const tap = () => stage.querySelectorAll(".hg-hit").forEach((el) => el.classList.add("hg-tap"));
      if (!target) { cur.style.opacity = "0"; return; }
      const to = pos(target);
      cur.style.opacity = "1";
      if (reduce || !cursorAt) {
        cur.style.transition = "none";
        cur.style.left = (reduce ? to[0] : sr.width * 0.5) + "px";
        cur.style.top = (reduce ? to[1] : sr.height + 10) + "px";
        void cur.offsetWidth;
      }
      cur.style.transition = "";
      if (reduce) tap();
      else {
        requestAnimationFrame(() => { cur.style.left = to[0] + "px"; cur.style.top = to[1] + "px"; });
        later(() => { cur.classList.remove("click"); void cur.offsetWidth; cur.classList.add("click"); tap(); }, 1500);
      }
      cursorAt = to;
      if (playing) later(() => { if (i < steps.length - 1) { i++; showStep(); } else { playing = false; $("[data-hg=play]", body).textContent = "▶ " + t("help.play"); } }, 8000);
    }

    function showTab(k) {
      clear();
      tab = k;
      i = 0;
      cursorAt = null;
      backdrop.querySelectorAll("[data-hg-tab]").forEach((b) => { b.classList.toggle("on", b.dataset.hgTab === k); b.setAttribute("aria-selected", b.dataset.hgTab === k ? "true" : "false"); });
      if (k === "info") { body.innerHTML = helpInfo(); return; }
      const n = guides[k].length;
      body.innerHTML = `
        <div class="hg-stage" aria-hidden="true"><div class="hg-scene"></div><svg class="hg-cursor" viewBox="0 0 24 24"><path d="M4 2l15 9.5-6.6 1.4 3.9 7.2-2.9 1.5-3.9-7.3L4.6 18z" fill="#fff" stroke="#0b1020" stroke-width="1.4" stroke-linejoin="round"/></svg></div>
        <div class="hg-dots" role="group" aria-label="${esc(t("help.steps"))}">${Array.from({ length: n }, (_, s) => `<button type="button" class="hg-dot" data-hg-dot="${s}" aria-label="${esc(t("help.stepOf", { i: s + 1, n }))}">${s + 1}</button>`).join("")}</div>
        <p class="hg-say" aria-live="polite"></p>
        <div class="hg-ctrl">
          <button type="button" class="btn hg-arrow" data-hg="prev" aria-label="${esc(t("help.prev"))}">◀ ${esc(t("help.prev"))}</button>
          <button type="button" class="btn primary hg-arrow" data-hg="next" aria-label="${esc(t("help.next"))}">${esc(t("help.next"))} ▶</button>
          <button type="button" class="btn" data-hg="play"></button>
          <span class="muted small hg-count"></span>
        </div>
        <p class="muted small" style="margin:6px 0 0">${t("help.keysHint")}</p>
        <ol class="hg-list">${Array.from({ length: n }, (_, s) => `<li data-hg-step="${s}">${t(`help.g.${k}.${s + 1}`)}</li>`).join("")}</ol>`;
      $("[data-hg=prev]", body).addEventListener("click", () => { playing = false; if (i > 0) { i--; showStep(); } });
      $("[data-hg=next]", body).addEventListener("click", () => { playing = false; if (i < n - 1) { i++; showStep(); } });
      $("[data-hg=play]", body).addEventListener("click", () => { playing = !playing; if (playing && i === n - 1) { i = 0; } showStep(); });
      body.querySelectorAll("[data-hg-step]").forEach((li) => li.addEventListener("click", () => { playing = false; i = Number(li.dataset.hgStep); showStep(); }));
      body.querySelectorAll("[data-hg-dot]").forEach((d) => d.addEventListener("click", () => { playing = false; i = Number(d.dataset.hgDot); showStep(); }));
      showStep();
    }

    backdrop.querySelectorAll("[data-hg-tab]").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.hgTab)));
    backdrop.addEventListener("keydown", (e) => {
      if (tab === "info" || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
      if (e.target.closest && e.target.closest("input, select, textarea")) return;
      e.preventDefault();
      const btn = $(`[data-hg=${e.key === "ArrowRight" ? "next" : "prev"}]`, body);
      if (btn && !btn.disabled) btn.click();
    });
    showTab(HELP_TABS.includes(tab) ? tab : "start");
  }

  // ------------------------------------------------------------------ export

  function slug(s) {
    return String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "cutlist";
  }

  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast(t("exp.downloaded", { name }));
  }

  const csvCell = (v) => {
    const s = String(v ?? "");
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csvNum = (n) => String(Math.round(n * 10) / 10).replace(".", ",");
  const toCsv = (rows) => "\uFEFF" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n");

  function partsRows(num0) {
    const rows = [[t("csv.part"), t("csv.material"), t("csv.length"), t("csv.width"), t("csv.qty"), t("csv.grain"), "L1", "L2", "W1", "W2", t("f.edgeBand")]];
    for (const p of allParts()) {
      const e = p.edges || {};
      rows.push([p.name, matName(materialById(p.material)), num0(p.length), num0(p.width), p.qty, t(p.grain ? "info.yes" : "info.no"), e.L1 ? 1 : 0, e.L2 ? 1 : 0, e.W1 ? 1 : 0, e.W2 ? 1 : 0, Cutlist.edgeLength(p) > 0 ? ebName(bandOf(p)) : ""]);
    }
    return rows;
  }

  function layoutRows(num0) {
    const rows = [[t("plan.label"), t("csv.material"), t("csv.sheet"), t("plan.cutter"), t("hw.cabinet"), t("csv.part"), t("csv.copy"), t("csv.ofQty"), t("csv.x"), t("csv.y"), t("csv.length"), t("csv.width"), t("csv.rotated"), t("plan.cut")]];
    const plan = computePlan();
    const partsById = Object.fromEntries(plan.parts.map((p) => [p.id, p]));
    const done = state.cutDone || {};
    const cutters = state.cutters || {};
    let no = 0;
    for (const g of plan.byMaterial) {
      if (!g.result) continue;
      for (const s of g.result.sheets) {
        no += 1;
        for (const p of numberSheet(s, no, partsById, g.material.id)) {
          rows.push([p.label, matName(g.material), no, cutters[`${g.material.id}|${no}`] || "", p.owner.name, p.short, p.copy, p.qty, num0(p.x), num0(p.y), num0(p.w), num0(p.h), t(p.rotated ? "info.yes" : "info.no"), done[p.key] ? "✓" : ""]);
        }
      }
    }
    return rows;
  }

  function hardwareRows() {
    const rows = [[t("hw.cabinet"), t("hw.legs"), t("cab.legHeight"), t("hw.hinges"), t("cab.handle"), t("cab.handleSpacing"), t("hw.holes"), t("hw.runners"), t("hw.pins")]];
    for (const c of state.cabinets) {
      const hw = Cutlist.cabinetHardware(c, state.settings, state.materials);
      rows.push([c.name, hw.legs, hw.legHeight, hw.hinges, t("cab.handle." + hw.handleType), hw.handleSpacing, hw.handleHoles, hw.runnerPairs, hw.shelfPins]);
    }
    return rows;
  }

  const round1 = (n) => Math.round(n * 10) / 10;

  function downloadCsvParts() {
    download(`${slug(state.name)}-cutlist.csv`, toCsv(partsRows(csvNum)), "text/csv");
  }

  function downloadCsvLayout() {
    download(`${slug(state.name)}-layout.csv`, toCsv(layoutRows(csvNum)), "text/csv");
  }

  /**
   * Excel workbook (cut list, layout, hardware). The file is read back and
   * every sheet's row and column count is compared before it is offered.
   */
  function downloadXlsx() {
    const sheets = [
      { name: t("nav.parts"), rows: partsRows(round1), left: [0, 1, 10] },
      { name: t("nav.plan"), rows: layoutRows(round1), left: [1, 3, 4, 5] },
      { name: t("nav.hardware"), rows: hardwareRows(), left: [0, 4] },
    ];
    let checked;
    let bytes;
    try {
      bytes = Xlsx.build(sheets);
      checked = Xlsx.inspect(bytes);
      sheets.forEach((s, i) => {
        const want = { rows: s.rows.length, cols: Math.max(...s.rows.map((r) => r.length)) };
        if (!checked[i] || checked[i].rows !== want.rows || checked[i].cols !== want.cols) throw new Error(`${s.name}: ${checked[i] ? checked[i].rows + "×" + checked[i].cols : "?"} ≠ ${want.rows}×${want.cols}`);
      });
    } catch (err) {
      toast(t("exp.xlsxFail", { error: err.message }));
      return;
    }
    const name = `${slug(state.name)}.xlsx`;
    const blob = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    const summary = checked.map((c) => t("exp.sheetCount", { name: c.name, rows: c.rows - 1, cols: c.cols })).join(" · ");
    openModal({
      title: t("exp.xlsxOkTitle"),
      body: `<p>${esc(name)}</p><ul>${checked.map((c) => `<li>${esc(t("exp.sheetCount", { name: c.name, rows: c.rows - 1, cols: c.cols }))}</li>`).join("")}</ul><p class="hint">${t("exp.xlsxOkHint")}</p>`,
    });
    toast(t("exp.xlsxOk", { summary }));
  }

  function printMode(mode) {
    if (mode === "labels") renderLabels();
    else if (mode === "drill") go("drill");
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

  /** Stable key of one cut piece (survives re-layout): board | part | copy | piece. */
  const pieceKey = (matId, p) => `${matId}|${p.partId}|${p.copy}|${p.piece || 1}`;
  /** Furniture picked in the cutting/drilling plan (null = all); "own" = manual parts. */
  const selOn = (id) => !Array.isArray(state.furnSel) || state.furnSel.includes(id);
  const ownerIdOf = (part) => (part && part.cabinetId) || "own";
  /** Round status: green ✓ done, red ✗ not yet (glyph centred in the circle). */
  const STAT_ICON = { ok: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>', no: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/></svg>' };
  const statBtn = (on, attrs = "") => `<button type="button" class="tick ${on ? "ok" : "no"}" ${attrs} aria-pressed="${on}">${STAT_ICON[on ? "ok" : "no"]}</button>`;

  /** Multi-select of furniture (shared by the cutting and drilling plans). */
  function furnPicker(owners) {
    return `<div class="furn-pick">${owners.map((o) => `<label class="${selOn(o.id) ? "on" : ""}"><input type="checkbox" data-fsel="${esc(o.id)}" ${selOn(o.id) ? "checked" : ""}>${o.thumb || `<i class="dot" style="background:hsl(${hue(o.id)},62%,56%)"></i>`}${esc(o.name)}</label>`).join("")}
      <button type="button" class="btn" data-fsel-all>${t("plan.all")}</button><button type="button" class="btn" data-fsel-none>${t("sel.none")}</button></div>`;
  }
  function bindFurnPicker(el, allIds) {
    el.querySelectorAll("[data-fsel]").forEach((cb) => cb.addEventListener("change", () => {
      const cur = Array.isArray(state.furnSel) ? state.furnSel.slice() : allIds.slice();
      const id = cb.dataset.fsel;
      state.furnSel = cb.checked ? [...new Set([...cur, id])] : cur.filter((x) => x !== id);
      if (state.furnSel.length === allIds.length) state.furnSel = null;
      commit();
    }));
    el.querySelector("[data-fsel-all]")?.addEventListener("click", () => { state.furnSel = null; commit(); });
    el.querySelector("[data-fsel-none]")?.addEventListener("click", () => { state.furnSel = []; commit(); });
  }
  const miniThumb = (c) => `<span class="mini-thumb">${cabinetSketch(c)}</span>`;

  /** Which cabinet a part belongs to ("" = own parts) and its display name. */
  function ownerOf(part) {
    if (part && part.cabinetId) {
      const cab = state.cabinets.find((c) => c.id === part.cabinetId);
      return { id: part.cabinetId, name: cab ? cab.name : "?" };
    }
    return { id: "own", name: t("parts.yours") };
  }

  /** Placed pieces in reading order (top to bottom, left to right) with a label like 2-07. */
  function numberSheet(sheet, globalNo, partsById, matId) {
    return sheet.placed
      .slice()
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((p, i) => {
        const part = partsById[p.partId] || {};
        const owner = ownerOf(part);
        const short = part.partKey ? t("pn." + part.partKey) : part.name || p.name;
        return { ...p, no: i + 1, label: `${globalNo}-${String(i + 1).padStart(2, "0")}`, owner, short: short + (p.pieces ? ` (${p.piece}/${p.pieces})` : ""), key: pieceKey(matId, p) };
      });
  }

  function sheetSvg(material, sheet, numbered, globalNo) {
    const L = material.length;
    const Wd = material.width;
    const stroke = Math.max(L, Wd) / 400;
    const done = state.cutDone || {};
    const offcuts = sheet.offcuts.map((r) => `
      <rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="url(#hatch)" stroke="rgba(34,197,94,.55)" stroke-width="${stroke}" stroke-dasharray="${stroke * 4}"><title>${esc(t("plan.offcutTitle", { w: fmt(r.w), h: fmt(r.h) }))}</title></rect>`).join("");
    const parts = numbered.map((p) => {
      const isDone = Boolean(done[p.key]);
      const dim = !selOn(p.owner.id);
      const fs = Math.max(18, Math.min(p.w / 9, p.h / 3.4, 60));
      const badge = Math.max(26, Math.min(p.w / 4.2, p.h / 2.6, 56));
      const lines = [];
      if (p.h > fs * 2.2 && p.w > fs * 4) lines.push([p.owner.name, fs, 700, "#fff"]);
      if (p.h > fs * 3.4 && p.w > fs * 4) lines.push([p.short, fs * 0.9, 600, "rgba(255,255,255,.92)"]);
      if (p.h > fs * 4.6 && p.w > fs * 4) lines.push([`${fmt(p.w)} × ${fmt(p.h)}${p.rotated ? " ↻" : ""}`, fs * 0.8, 400, "rgba(255,255,255,.8)"]);
      const maxChars = (txt, size) => (txt.length > p.w / (size * 0.56) ? txt.slice(0, Math.max(3, Math.floor(p.w / (size * 0.56)) - 1)) + "…" : txt);
      const totalH = lines.reduce((a, l) => a + l[1] * 1.15, 0);
      let y = p.y + p.h / 2 - totalH / 2;
      const text = lines.map(([txt, size, weight, fill]) => { y += size * 1.05; return `<text x="${p.x + p.w / 2}" y="${y}" font-size="${size}" text-anchor="middle" fill="${fill}" font-weight="${weight}">${esc(maxChars(txt, size))}</text>`; }).join("");
      return `
        <g class="part${isDone ? " done" : ""}${dim ? " dim" : ""}" data-key="${esc(p.key)}" data-part="${esc(p.partId)}" data-copy="${p.copy}" data-owner="${esc(p.owner.id)}" tabindex="0" role="button" aria-pressed="${isDone}" aria-label="${esc(p.label)} ${esc(p.owner.name)} ${esc(p.short)} ${fmt(p.w)} × ${fmt(p.h)} mm">
          <rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="hsla(${hue(p.owner.id)},62%,56%,.6)" stroke="rgba(255,255,255,.85)" stroke-width="${stroke}"/>
          ${text}
          <rect x="${p.x + stroke * 2}" y="${p.y + stroke * 2}" width="${badge * 1.9}" height="${badge}" rx="${badge / 4}" fill="rgba(11,16,32,.78)"/>
          <text x="${p.x + stroke * 2 + badge * 0.95}" y="${p.y + stroke * 2 + badge * 0.74}" font-size="${badge * 0.62}" text-anchor="middle" fill="#fff" font-weight="800">${p.label.split("-")[1]}</text>
          ${isDone ? `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="rgba(15,20,30,.45)"/>` : ""}
          <g class="pstat"><circle cx="${p.x + stroke * 2 + badge * 2.5}" cy="${p.y + stroke * 2 + badge / 2}" r="${badge * 0.52}" fill="${isDone ? "#16a34a" : "#dc2626"}" stroke="#0b1020" stroke-width="${badge * 0.1}"/>
          <text x="${p.x + stroke * 2 + badge * 2.5}" y="${p.y + stroke * 2 + badge / 2}" font-size="${badge * 0.62}" text-anchor="middle" dominant-baseline="central" fill="#fff" font-weight="900">${isDone ? "✓" : "✗"}</text></g>
          <title>${esc(p.label)} · ${esc(p.owner.name)} · ${esc(p.short)} (${p.copy}/${p.qty}) ${fmt(p.w)} × ${fmt(p.h)} mm${p.rotated ? ", " + t("plan.rotated") : ""}</title>
        </g>`;
    }).join("");
    return `
      <svg class="sheet-svg" viewBox="0 0 ${L} ${Wd}" role="img" aria-label="${esc(t("plan.sheetAria", { i: globalNo }))}">
        <defs><pattern id="hatch" width="40" height="40" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="40" height="40" fill="rgba(34,197,94,.08)"/><line x1="0" y1="0" x2="0" y2="40" stroke="rgba(34,197,94,.35)" stroke-width="8"/></pattern></defs>
        <rect width="${L}" height="${Wd}" fill="rgba(255,255,255,.06)" stroke="rgba(255,255,255,.35)" stroke-width="${stroke}"/>
        ${material.grain ? `<path d="M${L * 0.9} ${Wd * 0.04}h${L * 0.08}m-${L * 0.015} -${Wd * 0.012}l${L * 0.015} ${Wd * 0.012}l-${L * 0.015} ${Wd * 0.012}" stroke="rgba(255,255,255,.5)" stroke-width="${stroke * 1.5}" fill="none"/>` : ""}
        ${offcuts}${parts}
      </svg>`;
  }

  /** Legend under a sheet: label, cabinet, part, size, copy, cut tick. */
  function sheetLegend(numbered) {
    const done = state.cutDone || {};
    return `
      <div class="table-wrap legend"><table>
        <thead><tr><th>#</th><th>${t("hw.cabinet")}</th><th>${t("f.part")}</th><th class="num">${t("info.size")}</th><th class="num">${t("info.copy")}</th><th>${t("plan.cut")}</th></tr></thead>
        <tbody>${numbered.map((p) => `
          <tr data-key="${esc(p.key)}" data-owner="${esc(p.owner.id)}" class="${done[p.key] ? "done" : ""}${selOn(p.owner.id) ? "" : " dim"}">
            <td><span class="pill" style="background:hsla(${hue(p.owner.id)},62%,56%,.7)">${p.label.split("-")[1]}</span></td>
            <td>${esc(p.owner.name)}</td><td>${esc(p.short)}</td>
            <td class="num">${fmt(p.w)} × ${fmt(p.h)}</td><td class="num">${p.copy}/${p.qty}</td>
            <td>${statBtn(Boolean(done[p.key]), `data-tick aria-label="${esc(t("plan.cut"))} ${esc(p.label)}"`)}</td>
          </tr>`).join("")}</tbody>
      </table></div>`;
  }

  function renderPlan() {
    const el = $("#view-plan");
    const plan = computePlan();
    const groups = plan.byMaterial.filter((g) => g.result);
    if (!groups.length) {
      el.innerHTML = `
        <div class="glass-panel empty">
          <h2>${t("plan.emptyTitle")}</h2>
          <p>${t("plan.emptyText")}</p>
          <p style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
            <button class="btn primary" type="button" data-action="add-cabinet">${t("btn.addCabinet")}</button>
            <button class="btn" type="button" data-action="add-part">${t("btn.addPart")}</button>
            <button class="btn" type="button" data-action="demo">${t("btn.loadDemo")}</button>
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
    const cost = boardCost + edgeCost(plan.parts);
    const unplaced = groups.flatMap((g) => g.result.unplaced.map((u) => ({ ...u, material: g.material })));
    const splitParts = groups.flatMap((g) => g.result.split || []);
    const partsById = Object.fromEntries(plan.parts.map((p) => [p.id, p]));
    const done = state.cutDone || {};
    const cutters = state.cutters || {};
    let globalNo = 0;
    const sheetData = groups.map((g) => ({ g, sheets: g.result.sheets.map((s) => { globalNo += 1; return { s, no: globalNo, numbered: numberSheet(s, globalNo, partsById, g.material.id) }; }) }));
    const allNumbered = sheetData.flatMap((x) => x.sheets.flatMap((y) => y.numbered));
    const doneCount = allNumbered.filter((p) => done[p.key]).length;
    const owners = [];
    for (const p of allNumbered) if (!owners.some((o) => o.id === p.owner.id)) owners.push(p.owner);
    // picker lists every furniture (also those left out in recalculate mode)
    const pickOwners = allOwnerIds().map((id) => { const c = state.cabinets.find((x) => x.id === id); return c ? { id, name: c.name, thumb: miniThumb(c) } : { id: "own", name: t("parts.yours") }; });

    el.innerHTML = `
      <div class="print-only"><h1>${esc(t("plan.printTitle", { name: state.name }))}</h1><p>${t("plan.printMeta", { kerf: state.settings.kerf, trim: state.settings.trim, date: new Date().toLocaleDateString(I18n.locale()) })} · cutlist v${AppVersion.VERSION}</p></div>
      ${splitParts.length ? `<div class="warn-box" style="color:var(--text);border-color:rgba(56,189,248,.45);background:rgba(56,189,248,.10)">${t("plan.split", { list: splitParts.map((x) => `${esc(x.name)} → ${x.pieces}`).join(", ") })}</div>` : ""}
      ${state.settings.edgeDeduct ? `<p class="hint">${t("plan.edgeDeduct")}</p>` : ""}
      ${unplaced.length ? `<div class="warn-box">${t("plan.unplaced", { n: unplaced.length, names: unplaced.map((u) => esc(u.name)).join(", ") })}</div>` : ""}
      <div class="stats">
        <div class="glass-panel stat"><div class="stat-label">${t("plan.sheets")}</div><div class="stat-value">${sheets}</div><div class="stat-sub">${t("plan.materials", { n: groups.length })}</div></div>
        <div class="glass-panel stat"><div class="stat-label">${t("plan.yield")}</div><div class="stat-value">${fmt((used / total) * 100, 1)}%</div><div class="stat-sub">${t("plan.waste", { m2: fmt((total - used) / 1e6, 2) })}</div></div>
        <div class="glass-panel stat"><div class="stat-label">${t("plan.pieces")}</div><div class="stat-value">${doneCount} / ${pieces}</div><div class="stat-sub">${t("plan.cutProgress")}</div></div>
        <div class="glass-panel stat"><div class="stat-label">${t("plan.edge")}</div><div class="stat-value">${fmt(edges.meters, 1)} m</div><div class="stat-sub">${t("plan.edgeExtra", { p: fmt(state.settings.edgeWaste) })}</div></div>
        <div class="glass-panel stat"><div class="stat-label">${t("plan.cost")}</div><div class="stat-value">${cost > 0 ? fmt(cost) + " " + cur : "–"}</div><div class="stat-sub">${t(cost > 0 ? "plan.costSub" : "plan.costHint")}</div></div>
      </div>
      <div class="glass-panel no-print filter-bar">
        <span class="muted">${t("plan.showCabinet")}</span>
        ${furnPicker(pickOwners)}
        <label class="check" title="${esc(t("sel.recalcHint"))}"><input type="checkbox" data-recalc ${state.planRecalc ? "checked" : ""}> ${t("sel.recalc")}</label>
        <button type="button" class="btn" data-reset-cut style="margin-left:auto">${t("plan.resetCut")}</button>
      </div>
      ${sheetData.map(({ g, sheets: list }) => `
        <div class="glass-panel">
          <div class="material-head">
            <h2>${esc(matName(g.material))}</h2>
            <span class="muted">${t("plan.matMeta", { l: g.material.length, w: g.material.width, n: g.result.sheetCount, y: fmt(g.result.utilization * 100, 1) })}${g.material.grain ? " · " + t("plan.grain") : ""}</span>
          </div>
          <div class="sheets">
            ${list.map(({ s, no, numbered }) => {
              const ck = `${g.material.id}|${no}`;
              const sheetDone = numbered.filter((p) => done[p.key]).length;
              return `
              <div class="sheet-card${sheetDone === numbered.length ? " complete" : ""}">
                <header><b>${t("plan.sheetNo", { i: no })}</b><span>${t("plan.sheetMeta", { n: numbered.length, y: fmt(s.utilization * 100, 1) })} · ✓ ${sheetDone}/${numbered.length}</span></header>
                <label class="cutter">${t("plan.cutter")} <input data-cutter="${esc(ck)}" value="${esc(cutters[ck] || "")}" placeholder="${esc(t("plan.cutterPh"))}"></label>
                ${sheetSvg(g.material, s, numbered, no)}
                ${sheetLegend(numbered)}
              </div>`;
            }).join("")}
          </div>
        </div>`).join("")}
      <p class="hint no-print">${t("plan.clickHint2", { min: state.settings.minOffcut })}</p>`;

    const toggle = (key) => {
      state.cutDone = { ...(state.cutDone || {}) };
      if (state.cutDone[key]) delete state.cutDone[key];
      else state.cutDone[key] = true;
      commit();
    };
    el.querySelectorAll(".part").forEach((g) => {
      g.addEventListener("click", () => toggle(g.dataset.key));
      g.addEventListener("dblclick", () => partInfoDialog(g.dataset.part, g.dataset.copy, "", ""));
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(g.dataset.key); } });
      // hover: highlight every copy of the same part on all sheets
      g.addEventListener("mouseenter", () => el.querySelectorAll(`.part[data-part="${CSS.escape(g.dataset.part)}"]`).forEach((x) => x.classList.add("same")));
      g.addEventListener("mouseleave", () => el.querySelectorAll(".part.same").forEach((x) => x.classList.remove("same")));
    });
    el.querySelectorAll("[data-tick]").forEach((cb) => cb.addEventListener("click", () => toggle(cb.closest("tr").dataset.key)));
    bindFurnPicker(el, allOwnerIds());
    el.querySelector("[data-recalc]").addEventListener("change", (e) => { state.planRecalc = e.target.checked; commit(); });
    el.querySelectorAll("[data-cutter]").forEach((inp) => inp.addEventListener("change", () => {
      state.cutters = { ...(state.cutters || {}), [inp.dataset.cutter]: inp.value.trim() };
      commit();
    }));
    $("[data-reset-cut]", el).addEventListener("click", () => openModal({
      title: t("plan.resetCut"),
      body: `<p>${t("plan.resetBody")}</p>`,
      submitLabel: t("plan.resetCut"),
      onSubmit() { state.cutDone = {}; commit(); },
    }));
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
        <div class="material-head"><h2>${t("parts.yours")}</h2><span class="muted">${t("parts.rows", { n: state.parts.length })}</span>
          <span style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn" type="button" data-action="import-parts"><svg><use href="#i-import"/></svg>${t("imp.button")}</button>
            <button class="btn primary" type="button" data-action="add-part"><svg><use href="#i-plus"/></svg>${t("btn.addPart")}</button>
          </span></div>
        ${state.parts.length ? `
        <div class="table-wrap"><table class="parts-table">
          <thead><tr><th>${t("f.name")}</th><th class="num">${t("f.length")}</th><th class="num">${t("f.width")}</th><th class="num">${t("f.qty")}</th><th>${t("f.material")}</th><th>${t("f.grain")}</th><th>${t("f.edges")}</th><th></th></tr></thead>
          <tbody>${state.parts.map((p) => `
            <tr data-id="${esc(p.id)}">
              <td><input class="name" data-f="name" value="${esc(p.name)}" aria-label="${esc(t("f.name"))}"></td>
              <td data-label="${esc(t("f.length"))}"><input data-f="length" inputmode="decimal" value="${p.length}" aria-label="${esc(t("f.length"))}"></td>
              <td data-label="${esc(t("f.width"))}"><input data-f="width" inputmode="decimal" value="${p.width}" aria-label="${esc(t("f.width"))}"></td>
              <td data-label="${esc(t("f.qty"))}"><input data-f="qty" type="number" min="1" value="${p.qty}" aria-label="${esc(t("f.quantity"))}" style="min-width:60px"></td>
              <td data-label="${esc(t("f.material"))}"><select data-f="material" aria-label="${esc(t("f.material"))}">${materialOptions(p.material)}</select></td>
              <td data-label="${esc(t("f.grain"))}"><input type="checkbox" data-f="grain" ${p.grain ? "checked" : ""} aria-label="${esc(t("info.grainLock"))}"></td>
              <td data-label="${esc(t("f.edges"))}">${edgeChipButtons(p, true)}</td>
              <td><button class="icon-btn" type="button" data-del aria-label="${esc(t("btn.deleteNamed", { name: p.name }))}"><svg><use href="#i-close"/></svg></button></td>
            </tr>`).join("")}</tbody>
        </table></div>` : `<p class="empty">${t("parts.empty")}</p>`}
      </div>
      <div class="glass-panel">
        <div class="material-head"><h2>${t("parts.generated")}</h2><span class="muted">${t("parts.generatedRows", { n: generated.length })}</span></div>
        ${generated.length ? `
        <div class="table-wrap"><table class="parts-table">
          <thead><tr><th>${t("f.name")}</th><th class="num">${t("f.length")}</th><th class="num">${t("f.width")}</th><th class="num">${t("f.qty")}</th><th>${t("f.material")}</th><th>${t("f.edges")}</th></tr></thead>
          <tbody>${generated.map((p) => `<tr><td>${esc(p.name)}</td><td data-label="${esc(t("f.length"))}" class="num">${fmt(p.length, 1)}</td><td data-label="${esc(t("f.width"))}" class="num">${fmt(p.width, 1)}</td><td data-label="${esc(t("f.qty"))}" class="num">${p.qty}</td><td data-label="${esc(t("f.material"))}">${esc(matName(materialById(p.material)))}</td><td data-label="${esc(t("f.edges"))}">${edgeChipButtons(p, false)}</td></tr>`).join("")}</tbody>
        </table></div>` : `<p class="empty">${t("parts.noCabinets")}</p>`}
      </div>`;

    el.querySelectorAll("tr[data-id]").forEach((tr) => {
      const part = state.parts.find((p) => p.id === tr.dataset.id);
      tr.addEventListener("change", (e) => {
        const f = e.target.dataset.f;
        if (!f) return;
        if (f === "grain") part.grain = e.target.checked;
        else if (f === "name" || f === "material") part[f] = e.target.value;
        else if (f === "qty") part.qty = Math.max(1, Math.round(num(e.target.value, 1)));
        else if (num(e.target.value) > 0) part[f] = num(e.target.value);
        else {
          e.target.value = part[f];
          toast(t("part.badSize"));
          return;
        }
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
          toast(t("part.deleted", { name: part.name }));
        }
      });
    });
  }

  /** Front view: carcass, fronts, handles (dot = knob, bar = 2-point handle) and legs. */
  function cabinetSketch(c) {
    if (isBed(c.type)) {
      const b = bedOf(c);
      const sc = 100 / Math.max(b.outL, b.head, 1);
      const x0 = (110 - b.outL * sc) / 2;
      const fl = 52 + (b.head * sc) / 2;
      const r = (x, y, w, h, f) => `<rect x="${x0 + x * sc}" y="${fl - (y + h) * sc}" width="${Math.max(1.5, w * sc)}" height="${h * sc}" rx="1" fill="${f}" stroke="rgba(255,255,255,.7)" stroke-width=".8"/>`;
      return `<svg class="cab-svg" viewBox="0 0 110 105" aria-hidden="true">${r(20, b.slatY + 50, b.outL - 40, 200, "rgba(255,255,255,.22)")}${r(0, b.clear, b.outL, b.sideH, "rgba(56,189,248,.35)")}${r(0, 0, 40, b.head, "rgba(168,85,247,.5)")}${r(b.outL - 40, 0, 40, b.top, "rgba(168,85,247,.5)")}</svg>`;
    }
    if (isTable(c.type)) {
      const sc = 96 / Math.max(num(c.width), num(c.height), 1);
      const w = num(c.width) * sc;
      const h = num(c.height) * sc;
      const x0 = (110 - w) / 2;
      const y0 = (105 - h) / 2;
      const top = `<rect x="${x0}" y="${y0}" width="${w}" height="4" rx="1" fill="rgba(56,189,248,.45)" stroke="rgba(255,255,255,.7)"/>`;
      const lt = c.legType || "panel";
      let legs = "";
      if (lt === "panel") legs = `<rect x="${x0 + 5}" y="${y0 + 4}" width="4" height="${h - 4}" fill="rgba(255,255,255,.35)"/><rect x="${x0 + w - 9}" y="${y0 + 4}" width="4" height="${h - 4}" fill="rgba(255,255,255,.35)"/>${c.type === "desk" ? `<rect x="${x0 + 9}" y="${y0 + 4}" width="${w - 18}" height="${h * 0.45}" fill="rgba(255,255,255,.12)"/>` : c.type === "coffeeTable" ? `<rect x="${x0 + 9}" y="${y0 + h - 12}" width="${w - 18}" height="3" fill="rgba(255,255,255,.35)"/>` : `<rect x="${x0 + 9}" y="${y0 + 4}" width="${w - 18}" height="5" fill="rgba(255,255,255,.18)"/>`}`;
      else if (lt === "frame") legs = [x0 + 6, x0 + w - 12].map((x) => `<path d="M${x} ${y0 + h} V${y0 + 4} H${x + 6} V${y0 + h}" fill="none" stroke="#9aa1ab" stroke-width="2"/>`).join("");
      else legs = [x0 + 5, x0 + w - 8].map((x) => `<rect x="${x}" y="${y0 + 4}" width="3" height="${h - 4}" fill="${lt === "wood" ? "#c49a6c" : "#9aa1ab"}"/>`).join("");
      return `<svg class="cab-svg" viewBox="0 0 110 105" aria-hidden="true">${top}${legs}</svg>`;
    }
    const { carcass, legs } = Cutlist.cabinetHeights(c);
    const total = carcass + legs;
    const sc = 96 / Math.max(c.width, total, 1);
    const w = c.width * sc;
    const h = carcass * sc;
    const lh = legs * sc;
    const x0 = (110 - w) / 2;
    const y0 = (105 - h - lh) / 2;
    const ht = Cutlist.handleTypeOf(c);
    const bar = Math.max(4, Math.min(w * 0.4, (num(c.handleSpacing, 128) + 20) * sc));
    const handle = (cx, cy, vertical) => {
      if (ht === "knob") return `<circle cx="${cx}" cy="${cy}" r="1.8" fill="#fff"/>`;
      if (ht !== "bar") return "";
      return vertical
        ? `<line x1="${cx}" x2="${cx}" y1="${cy - bar / 2}" y2="${cy + bar / 2}" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>`
        : `<line x1="${cx - bar / 2}" x2="${cx + bar / 2}" y1="${cy}" y2="${cy}" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>`;
    };
    let fronts = "";
    const fl = Cutlist.frontLayout(c, state.settings);
    if (c.drawers > 0) {
      const dh = (fl.zone * sc) / c.drawers;
      const yd = y0 + (fl.split && !fl.onTop ? h - fl.zone * sc : 0);
      for (let i = 0; i < c.drawers; i++) {
        fronts += `<rect x="${x0 + 1}" y="${yd + i * dh + 1}" width="${w - 2}" height="${dh - 2}" rx="1.5" fill="rgba(168,85,247,.35)" stroke="rgba(255,255,255,.6)"/>`;
        const r = Cutlist.drawerHandleHoles(c, c.width, fl.zone / c.drawers, num(state.settings.handleFromTop, 60));
        if (r.holes.length) {
          const mid = (k) => (r.holes[0][k] + r.holes[r.holes.length - 1][k]) / 2;
          fronts += handle(x0 + mid("x") * sc, yd + i * dh + mid("y") * sc, r.vertical);
        }
      }
    }
    if (c.doors > 0 && (fl.split || !(c.drawers > 0))) {
      const yo = y0 + fl.doorZoneTop * sc;
      const ho = (fl.doorZoneBottom - fl.doorZoneTop) * sc;
      const kind = Cutlist.doorKind(c);
      const n = Cutlist.doorCount(c);
      const dw = w / n;
      const inset = kind === "inset" ? 3 : 1;
      for (let i = 0; i < n; i++) {
        const xd = x0 + i * dw;
        fronts += `<rect x="${xd + inset}" y="${yo + inset}" width="${dw - 2 * inset}" height="${ho - 2 * inset}" rx="1.5" fill="rgba(56,189,248,.3)" stroke="rgba(255,255,255,.6)"/>`;
        const [cx, cy] = [xd + dw / 2, yo + ho / 2];
        if (kind === "sliding") {
          const d = i % 2 ? -1 : 1;
          fronts += `<path d="M${cx - 7 * d} ${cy}H${cx + 7 * d}M${cx + 3 * d} ${cy - 4}L${cx + 7 * d} ${cy}L${cx + 3 * d} ${cy + 4}" fill="none" stroke="#fff" stroke-width="1.6"/>`;
          continue;
        }
        if (kind === "lift") {
          fronts += `<path d="M${xd + 2} ${yo + ho - 2}L${cx} ${yo + 2}L${xd + dw - 2} ${yo + ho - 2}" fill="none" stroke="rgba(255,255,255,.55)" stroke-dasharray="3 2"/>`;
          fronts += handle(cx, yo + ho - 5, false);
          continue;
        }
        const right = Cutlist.hingeLeft(i, n); // handle opposite the hinge
        const hx = xd + (right ? dw - 4 : 4);
        const hy = c.type === "wall" ? yo + ho - Math.min(10, ho / 4) : yo + Math.min(10, ho / 4);
        fronts += handle(hx, hy, true);
      }
    }
    const legCount = legs > 0 ? (c.width > 800 ? 3 : 2) : 0;
    let legSvg = "";
    for (let i = 0; i < legCount; i++) {
      const lx = legCount === 2 ? x0 + 4 + i * (w - 8) : x0 + 4 + i * ((w - 8) / 2);
      legSvg += `<rect x="${lx - 1.5}" y="${y0 + h}" width="3" height="${lh}" fill="rgba(255,255,255,.55)"/>`;
    }
    return `<svg class="cab-svg" viewBox="0 0 110 105" aria-hidden="true"><rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="rgba(255,255,255,.08)" stroke="rgba(255,255,255,.5)"/>${fronts}${legSvg}</svg>`;
  }

  function renderKitchen() {
    const el = $("#view-kitchen");
    const cats = Object.keys(Cutlist.CATEGORIES);
    const counts = Object.fromEntries(cats.map((k) => [k, state.cabinets.filter((c) => Cutlist.categoryOf(c.type) === k).length]));
    const list = state.cabinets.filter((c) => !furnFilter || Cutlist.categoryOf(c.type) === furnFilter);
    const kitchenCabs = state.cabinets.filter((c) => Cutlist.categoryOf(c.type) === "kitchen");
    const runLength = kitchenCabs.filter((c) => c.type !== "wall").reduce((s, c) => s + num(c.width), 0);
    const wallLength = state.cabinets.filter((c) => c.type === "wall").reduce((s, c) => s + num(c.width), 0);
    el.innerHTML = `
      <div class="glass-panel">
        <div class="material-head"><h2>${t("kit.title")}</h2>
          <span class="muted">${kitchenCabs.length ? t("kit.meta", { n: kitchenCabs.length, floor: fmt(runLength), wall: fmt(wallLength) }) : ""}</span>
          <span style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">
            ${state.cabinets.length ? "" : `<button class="btn" type="button" data-action="demo">${t("btn.loadDemo")}</button>`}
            ${state.cabinets.length ? `<button class="btn" type="button" data-view="view3d"><svg><use href="#i-cube"/></svg>${t("kit.open3d")}</button>` : ""}
            <button class="btn primary" type="button" data-add-furn><svg><use href="#i-plus"/></svg>${t("fur.add")}</button>
          </span></div>
        <div class="filter-bar" style="padding:0 0 10px">
          <button type="button" class="chip${furnFilter ? "" : " on"}" data-ffilter="">${t("plan.all")} · ${state.cabinets.length}</button>
          ${cats.map((k) => `<button type="button" class="chip${furnFilter === k ? " on" : ""}" data-ffilter="${k}">${t("cat." + k)}${counts[k] ? " · " + counts[k] : ""}</button>`).join("")}
        </div>
        ${!furnFilter || furnFilter === "kitchen" ? `<p class="hint" style="margin-top:0">${t("kit.hint", { t: state.settings.carcassThickness, g: state.settings.frontGap })}</p>` : ""}
      </div>
      ${list.length ? `<div class="cards">${list.map((c) => {
        const n = Cutlist.cabinetParts(c, partSettings(), state.materials).reduce((s, p) => s + p.qty, 0);
        return `
          <div class="glass-panel cab-card" data-id="${esc(c.id)}">
            ${cabinetSketch(c)}
            <h3>${esc(c.name)}</h3>
            <div class="muted" style="font-size:13px">${esc(cabType(c.type))} · ${c.width} × ${fmt(Cutlist.cabinetHeights(c).carcass)} × ${c.depth} mm</div>
            ${isBed(c.type) ? `<div class="muted" style="font-size:13px">${(() => { const b = bedOf(c); return t("fur.bedCard", { n, w: fmt(b.outW), l: fmt(b.outL), h: fmt(b.head) }); })()}</div>` : isTable(c.type) ? `<div class="muted" style="font-size:13px">${t("fur.tableCard", { n, leg: t("leg." + (c.legType || "panel")) })}</div>` : `
            <div class="muted" style="font-size:13px">${t("kit.pieces", { n, s: c.shelves, d: Cutlist.doorCount(c), dr: c.drawers })}</div>
            <div class="muted" style="font-size:13px">${(() => { const h = Cutlist.cabinetHeights(c); return t("kit.heights", { t: fmt(h.total), l: fmt(h.legs) }); })()} · ${esc(t("cab.handle." + Cutlist.handleTypeOf(c)))}${Cutlist.handleTypeOf(c) === "bar" ? " " + num(c.handleSpacing, 128) + " mm" : ""}</div>`}
            <div class="actions">
              <button class="btn" type="button" data-edit>${t("btn.edit")}</button>
              <button class="btn" type="button" data-dup>${t("btn.duplicate")}</button>
              <button class="icon-btn" type="button" data-del aria-label="${esc(t("btn.deleteNamed", { name: c.name }))}"><svg><use href="#i-close"/></svg></button>
            </div>
          </div>`;
      }).join("")}</div>` : `<div class="glass-panel empty">${t("kit.empty")}</div>`}`;

    el.querySelectorAll("[data-ffilter]").forEach((b) => b.addEventListener("click", () => { furnFilter = b.dataset.ffilter; render(); }));
    $("[data-add-furn]", el).addEventListener("click", () => cabinetDialog(null, furnFilter ? Cutlist.CATEGORIES[furnFilter][0] : "base"));
    el.querySelectorAll(".cab-card").forEach((card) => {
      const cab = state.cabinets.find((c) => c.id === card.dataset.id);
      card.addEventListener("click", (e) => {
        if (e.target.closest("[data-edit]")) cabinetDialog(cab);
        else if (e.target.closest("[data-dup]")) {
          state.cabinets.splice(state.cabinets.indexOf(cab) + 1, 0, { ...cab, id: uid(), name: cab.name + " " + t("cab.copySuffix") });
          commit();
          toast(t("cab.duplicated", { name: cab.name }));
        } else if (e.target.closest("[data-del]")) {
          state.cabinets = state.cabinets.filter((c) => c.id !== cab.id);
          commit();
          toast(t("cab.deleted", { name: cab.name }));
        }
      });
    });
  }

  function renderMaterials() {
    const el = $("#view-materials");
    const s = state.settings;
    el.innerHTML = `
      <div class="glass-panel">
        <div class="material-head"><h2>${t("mat.boards")}</h2><span class="muted">${t("mat.grainHint")}</span>
          <button class="btn" type="button" data-add-mat style="margin-left:auto"><svg><use href="#i-plus"/></svg>${t("btn.addBoard")}</button></div>
        <div class="table-wrap"><table>
          <thead><tr><th>${t("f.name")}</th><th class="num">${t("f.length")}</th><th class="num">${t("f.width")}</th><th class="num">${t("f.thickness")}</th><th>${t("f.grain")}</th><th class="num">${t("f.pricePerSheet")}</th><th class="num">${t("f.trim")}</th><th>${t("f.color")}</th><th></th></tr></thead>
          <tbody>${state.materials.map((m) => `
            <tr data-id="${esc(m.id)}">
              <td><input class="name" data-f="name" value="${esc(matName(m))}" aria-label="${esc(t("f.name"))}"></td>
              <td><input data-f="length" inputmode="decimal" value="${m.length}" aria-label="${esc(t("f.length"))}"></td>
              <td><input data-f="width" inputmode="decimal" value="${m.width}" aria-label="${esc(t("f.width"))}"></td>
              <td><input data-f="thickness" inputmode="decimal" list="thickList" value="${m.thickness}" aria-label="${esc(t("f.thickness"))}" style="min-width:70px"></td>
              <td><input type="checkbox" data-f="grain" ${m.grain ? "checked" : ""} aria-label="${esc(t("f.grain"))}"></td>
              <td><input data-f="price" inputmode="decimal" value="${m.price}" aria-label="${esc(t("f.pricePerSheet"))}"></td>
              <td><input data-f="trim" inputmode="decimal" value="${m.trim ?? ""}" placeholder="${esc(String(state.settings.trim))}" aria-label="${esc(t("f.trim"))}" style="min-width:64px"></td>
              <td><input type="color" data-f="color" value="${esc(boardColor(m))}" aria-label="${esc(t("f.color"))}" class="color-in"></td>
              <td>${["carcass", "front", "back"].includes(m.id) ? "" : `<button class="icon-btn" type="button" data-del aria-label="${esc(t("btn.deleteNamed", { name: matName(m) }))}"><svg><use href="#i-close"/></svg></button>`}</td>
            </tr>`).join("")}</tbody>
        </table></div>
        <p class="hint">${t("mat.hint")}</p>
      </div>
      <div class="glass-panel">
        <div class="material-head"><h2>${t("eb.title")}</h2>
          <button class="btn" type="button" data-add-eb style="margin-left:auto"><svg><use href="#i-plus"/></svg>${t("eb.add")}</button></div>
        <div class="table-wrap"><table>
          <thead><tr><th>${t("f.name")}</th><th class="num">${t("eb.thick")}</th><th class="num">${t("f.pricePerM")}</th><th></th></tr></thead>
          <tbody>${(state.edgebands || []).map((e) => `
            <tr data-eb="${esc(e.id)}">
              <td><input class="name" data-f="name" value="${esc(ebName(e))}" aria-label="${esc(t("f.name"))}"></td>
              <td><input data-f="thickness" inputmode="decimal" value="${e.thickness}" aria-label="${esc(t("eb.thick"))}"></td>
              <td><input data-f="price" inputmode="decimal" value="${e.price}" aria-label="${esc(t("f.pricePerM"))}"></td>
              <td>${["eb-white", "eb-decor"].includes(e.id) ? "" : `<button class="icon-btn" type="button" data-del aria-label="${esc(t("btn.deleteNamed", { name: ebName(e) }))}"><svg><use href="#i-close"/></svg></button>`}</td>
            </tr>`).join("")}</tbody>
        </table></div>
      </div>
      <div class="glass-panel">
        <h2>${t("set.title")}</h2>
        <form class="grid cols-4" id="settingsForm">
          <label class="field">${t("set.kerf")}<input name="kerf" inputmode="decimal" value="${s.kerf}"></label>
          <label class="field">${t("set.trim")}<input name="trim" inputmode="decimal" value="${s.trim}"></label>
          <label class="field">${t("set.minOffcut")}<input name="minOffcut" inputmode="decimal" value="${s.minOffcut}"></label>
          <label class="field">${t("set.carcass")}<input name="carcassThickness" inputmode="decimal" value="${s.carcassThickness}"></label>
          <label class="field">${t("set.frontGap")}<input name="frontGap" inputmode="decimal" value="${s.frontGap}"></label>
          <label class="field">${t("dr.clearance")}<input name="drawerClearance" inputmode="decimal" value="${s.drawerClearance ?? 10}"></label>
          <label class="field">${t("set.grooveInset")}<input name="grooveInset" inputmode="decimal" value="${s.grooveInset || 18}"></label>
          <label class="field">${t("set.grooveDepth")}<input name="grooveDepth" inputmode="decimal" value="${s.grooveDepth || 8}"></label>
          <label class="field">${t("set.edgeWaste")}<input name="edgeWaste" inputmode="decimal" value="${s.edgeWaste}"></label>
          <label class="field">${t("set.edgeDeduct")}<select name="edgeDeduct"><option value="0">${t("set.edgeDeduct.no")}</option><option value="1" ${s.edgeDeduct ? "selected" : ""}>${t("set.edgeDeduct.yes")}</option></select></label>
          <label class="field">${t("set.currency")}<input name="currency" value="${esc(s.currency)}" maxlength="5"></label>
        </form>
        <p class="hint">${t("set.hint")}</p>
        <p class="hint">${t("set.edgeDeductHint")}</p>
        <p class="hint">${t("set.grooveHint")}</p>
      </div>
      <div class="glass-panel">
        <h2>${t("fit.defaultsTitle")}</h2>
        <form id="fitDefForm">${fitFields({ ...handleDef(), ...legDef() }, false)}</form>
        <p class="hint" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">${t("fit.defaultsHint", { n: state.cabinets.filter((c) => c.useDefaultHandle || c.useDefaultLegs).length })}
          <button class="btn" type="button" data-fit-all>${t("fit.applyAll")}</button></p>
      </div>
      ${blumTable()}
      <datalist id="thickList">${THICKNESSES.map((v) => `<option value="${v}"></option>`).join("")}</datalist>`;

    el.querySelectorAll("tr[data-id]").forEach((tr) => {
      const m = state.materials.find((x) => x.id === tr.dataset.id);
      tr.addEventListener("change", (e) => {
        const f = e.target.dataset.f;
        if (f === "grain") m.grain = e.target.checked;
        else if (f === "name") m.name = e.target.value;
        else if (f === "color") m.color = e.target.value;
        else if (f === "trim") m.trim = e.target.value.trim() === "" ? undefined : Math.max(0, num(e.target.value));
        else if (f) m[f] = Math.max(0, num(e.target.value));
        // the carcass board drives the cabinet construction thickness
        if (f === "thickness" && m.id === "carcass" && m.thickness > 0) state.settings.carcassThickness = m.thickness;
        commit();
      });
      tr.querySelector("[data-del]")?.addEventListener("click", () => {
        state.materials = state.materials.filter((x) => x.id !== m.id);
        state.parts.forEach((p) => { if (p.material === m.id) p.material = "carcass"; });
        commit();
      });
    });
    $("[data-add-mat]", el).addEventListener("click", () => boardDialog());
    el.querySelectorAll("[data-blum]").forEach((inp) => inp.addEventListener("change", () => {
      const x = drawerSystems()[inp.dataset.blum];
      const [k, code] = inp.dataset.k.split(".");
      const v = Math.max(0, num(inp.value));
      if (code) x.backH[code] = v; else x[k] = v;
      commit();
    }));
    $("[data-blum-reset]", el).addEventListener("click", () => {
      state.settings.drawerSystems = structuredClone(Cutlist.DRAWER_SYSTEMS);
      commit();
      toast(t("dr.resetDone"));
    });
    el.querySelectorAll("tr[data-eb]").forEach((tr) => {
      const e = state.edgebands.find((x) => x.id === tr.dataset.eb);
      tr.addEventListener("change", (ev) => {
        const f = ev.target.dataset.f;
        if (f === "name") e.name = ev.target.value;
        else if (f) e[f] = Math.max(0, num(ev.target.value));
        commit();
      });
      tr.querySelector("[data-del]")?.addEventListener("click", () => {
        state.edgebands = state.edgebands.filter((x) => x.id !== e.id);
        const swap = (o) => { for (const k of Object.keys(o || {})) if (o[k] === e.id) o[k] = "eb-white"; };
        state.cabinets.forEach((c) => swap(c.edges));
        state.parts.forEach((p) => { if (p.edgeBand === e.id) p.edgeBand = "eb-white"; });
        swap(state.cabDefaults && state.cabDefaults.edges);
        commit();
      });
    });
    $("[data-add-eb]", el).addEventListener("click", () => {
      state.edgebands.push({ id: uid(), name: t("eb.newName"), thickness: 1, price: 0 });
      commit();
    });
    const fitForm = $("#fitDefForm", el);
    const saveFit = () => {
      const v = fitUpdate(fitForm);
      state.settings.handleDef = pick(v, HANDLE_KEYS);
      state.settings.legDef = pick(v, LEG_KEYS);
      applyFitDefaults();
      commit();
    };
    fitUpdate(fitForm);
    bindFit(fitForm, saveFit);
    fitForm.addEventListener("input", () => fitUpdate(fitForm));
    fitForm.addEventListener("change", saveFit);
    $("[data-fit-all]", el).addEventListener("click", () => {
      state.cabinets = state.cabinets.map((c) => ({ ...c, useDefaultHandle: !noCarcass(c.type), useDefaultLegs: legsAllowed(c.type) }));
      applyFitDefaults();
      commit();
      toast(t("fit.applied"));
    });
    $("#settingsForm", el).addEventListener("change", (e) => {
      const { name, value } = e.target;
      state.settings[name] = name === "edgeDeduct" ? value === "1" : name === "currency" ? value.trim() : Math.max(0, num(value));
      if (name === "carcassThickness") {
        const carcass = state.materials.find((x) => x.id === "carcass");
        if (carcass && state.settings.carcassThickness > 0) carcass.thickness = state.settings.carcassThickness;
      }
      commit();
    });
  }

  /** Editable Blum constants with verified / to-check markers. */
  function blumTable() {
    const sy = drawerSystems();
    const cell = (k, f, v, ok) => `<label class="blum-cell${ok ? "" : " unverified"}">${esc(f)}<input data-blum="${k}" data-k="${esc(f)}" inputmode="decimal" value="${v ?? ""}"></label>`;
    const metal = (k) => {
      const x = sy[k];
      return `<div class="blum-sys"><h3>${esc(x.label)}</h3><div class="blum-grid">
        ${cell(k, "bottomW", x.bottomW, x.verified.bottomW)}${cell(k, "bottomL", x.bottomL, x.verified.bottomL)}${cell(k, "backW", x.backW, x.verified.backW)}
        ${Object.keys(x.backH).map((code) => cell(k, "backH." + code, x.backH[code], x.verified[code])).join("")}</div>
        <p class="hint">${t("dr.metalHelp")}</p></div>`;
    };
    const w = sy.movento;
    return `
      <div class="glass-panel">
        <div class="material-head"><h2>${t("dr.title")}</h2><button class="btn" type="button" data-blum-reset style="margin-left:auto">${t("dr.reset")}</button></div>
        <p class="hint" style="margin-top:0">${t("dr.legend")}</p>
        ${metal("tandembox")}${metal("legrabox")}
        <div class="blum-sys"><h3>${esc(w.label)}</h3><div class="blum-grid">
          ${cell("movento", "insideW", w.insideW, w.verified.insideW)}${cell("movento", "sideT", w.sideT, w.verified.sideT)}${cell("movento", "recess", w.recess, w.verified.recess)}${cell("movento", "lengthDeduct", w.lengthDeduct, w.verified.lengthDeduct)}</div>
          <p class="hint">${t("dr.woodHelp", { nw: w.notchW, nh: w.notchH })}</p></div>
      </div>`;
  }

  /** Add board dialog: preset type, thickness from the list or typed, size, grain, price. */
  function boardDialog() {
    const first = BOARD_PRESETS[0];
    const presetName = (pr, thick) => t("mat." + pr.key).replace(/^\d+(?:[.,]\d+)? mm/, `${fmtThick(thick)} mm`);
    const { form } = openModal({
      title: t("board.addTitle"),
      submitLabel: t("btn.addBoard"),
      body: `
        <div class="grid cols-2">
          <label class="field" style="grid-column:1/-1">${t("board.preset")}<select name="preset">${BOARD_PRESETS.map((pr, i) => `<option value="${i}">${esc(t("mat." + pr.key))} · ${pr.length} × ${pr.width}</option>`).join("")}</select></label>
          <label class="field">${t("f.thicknessMm")}<input name="thickness" inputmode="decimal" list="thickListDlg" value="${first.thickness}"></label>
          <label class="field">${t("f.pricePerSheet")}<input name="price" inputmode="decimal" value="0"></label>
          <label class="field">${t("f.lengthMm")}<input name="length" inputmode="decimal" value="${first.length}"></label>
          <label class="field">${t("f.widthMm")}<input name="width" inputmode="decimal" value="${first.width}"></label>
          <label class="field" style="grid-column:1/-1">${t("f.name")}<input name="name" value="${esc(presetName(first, first.thickness))}"></label>
        </div>
        <datalist id="thickListDlg">${THICKNESSES.map((v) => `<option value="${v}"></option>`).join("")}</datalist>
        <label style="display:flex;gap:8px;align-items:center;margin-top:12px"><input type="checkbox" name="grain" ${first.grain ? "checked" : ""}> ${t("board.grain")}</label>
        <p class="hint">${t("board.hint")}</p>`,
      onSubmit(form) {
        const f = new FormData(form);
        const board = {
          id: uid(),
          name: String(f.get("name")).trim() || t("btn.addBoard"),
          length: num(f.get("length")),
          width: num(f.get("width")),
          thickness: num(f.get("thickness")),
          grain: f.get("grain") === "on",
          price: Math.max(0, num(f.get("price"))),
        };
        if (board.length <= 0 || board.width <= 0 || board.thickness <= 0) {
          toast(t("board.sizeError"));
          return false;
        }
        state.materials.push(board);
        commit();
        toast(t("board.added", { name: board.name }));
      },
    });
    let nameTouched = false;
    form.name.addEventListener("input", () => { nameTouched = true; });
    const pr = () => BOARD_PRESETS[Number(form.preset.value)];
    form.preset.addEventListener("change", () => {
      const p = pr();
      form.thickness.value = p.thickness;
      form.length.value = p.length;
      form.width.value = p.width;
      form.grain.checked = p.grain;
      if (!nameTouched) form.name.value = presetName(p, p.thickness);
    });
    form.thickness.addEventListener("input", () => {
      if (!nameTouched && num(form.thickness.value) > 0) form.name.value = presetName(pr(), form.thickness.value);
    });
  }

  function renderEdging() {
    const el = $("#view-edging");
    const parts = allParts().filter((p) => Cutlist.edgeLength(p) > 0);
    const totals = edgeTotals(parts);
    const byBand = edgeByBand(parts);
    const cost = byBand.reduce((s, x) => s + x.cost, 0);
    el.innerHTML = `
      <div class="stats">
        <div class="glass-panel stat"><div class="stat-label">${t("edge.net")}</div><div class="stat-value">${fmt(totals.rawMeters, 2)} m</div></div>
        <div class="glass-panel stat"><div class="stat-label">${t("edge.buy")}</div><div class="stat-value">${fmt(totals.meters, 1)} m</div><div class="stat-sub">${t("edge.trimExtra", { p: fmt(state.settings.edgeWaste) })}</div></div>
        <div class="glass-panel stat"><div class="stat-label">${t("edge.cost")}</div><div class="stat-value">${cost > 0 ? fmt(cost) + " " + esc(state.settings.currency) : "–"}</div></div>
      </div>
      <div class="glass-panel">
        <h2>${t("edge.byBand")}</h2>
        ${byBand.length ? `<div class="table-wrap"><table><thead><tr><th>${t("f.edgeBand")}</th><th class="num">${t("eb.thick")}</th><th class="num">${t("edge.netM")}</th><th class="num">${t("edge.buyM")}</th><th class="num">${t("edge.cost")}</th></tr></thead>
          <tbody>${byBand.map((x) => `<tr><td>${esc(ebName(x.e))}</td><td class="num">${fmt(x.e.thickness, 1)}</td><td class="num">${fmt(x.rawMeters, 2)}</td><td class="num">${fmt(x.meters, 1)}</td><td class="num">${x.cost > 0 ? fmt(x.cost) + " " + esc(state.settings.currency) : "–"}</td></tr>`).join("")}</tbody></table></div>` : `<p class="empty">${t("edge.none")}</p>`}
      </div>
      <div class="glass-panel">
        <h2>${t("edge.byPart")}</h2>
        ${parts.length ? `<div class="table-wrap"><table><thead><tr><th>${t("f.part")}</th><th>${t("f.edges")}</th><th class="num">${t("f.qty")}</th><th class="num">${t("f.total")}</th></tr></thead>
          <tbody>${parts.map((p) => `<tr><td>${esc(p.name)}</td><td>${edgeChipButtons(p, false)} <span class="muted">${esc(ebName(bandOf(p)))}</span></td><td class="num">${p.qty}</td><td class="num">${fmt(Cutlist.edgeLength(p))}</td></tr>`).join("")}</tbody></table></div>` : `<p class="empty">${t("edge.markHint")}</p>`}
        <p class="hint">${t("edge.thumb")}</p>
      </div>`;
  }

  function renderProjects() {
    const el = $("#view-projects");
    const projects = load(STORE_PROJECTS) || {};
    const names = Object.keys(projects).sort();
    el.innerHTML = `
      <div class="glass-panel">
        <h2>${t("proj.current")}</h2>
        <form class="grid cols-2" id="projForm">
          <label class="field">${t("f.projectName")}<input name="name" value="${esc(state.name)}"></label>
          <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">
            <button class="btn primary" type="submit">${t("btn.saveBrowser")}</button>
            <button class="btn" type="button" data-new>${t("btn.newProject")}</button>
            <button class="btn" type="button" data-action="demo">${t("btn.loadDemoShort")}</button>
          </div>
        </form>
        <p class="hint">${t("proj.hint")}</p>
      </div>
      <div class="glass-panel">
        <h2>${t("proj.saved")}</h2>
        ${names.length ? `<div class="table-wrap"><table><thead><tr><th>${t("f.name")}</th><th class="num">${t("f.cabinets")}</th><th class="num">${t("f.partsCount")}</th><th></th></tr></thead>
          <tbody>${names.map((n) => `<tr data-name="${esc(n)}"><td>${esc(n)}</td><td class="num">${(projects[n]?.cabinets || []).length}</td><td class="num">${(projects[n]?.parts || []).length}</td>
            <td style="display:flex;gap:6px;justify-content:flex-end"><button class="btn" type="button" data-open>${t("btn.open")}</button><button class="btn danger" type="button" data-del>${t("btn.delete")}</button></td></tr>`).join("")}</tbody></table></div>` : `<p class="empty">${t("proj.nothing")}</p>`}
      </div>`;

    $("#projForm", el).addEventListener("submit", (e) => {
      e.preventDefault();
      state.name = new FormData(e.target).get("name").trim() || t("proj.untitled");
      projects[state.name] = state;
      localStorage.setItem(STORE_PROJECTS, JSON.stringify(projects));
      commit();
      toast(t("proj.savedToast", { name: state.name }));
    });
    $("[data-new]", el).addEventListener("click", () => {
      openModal({
        title: t("proj.newTitle"),
        body: `<p>${t("proj.newBody")}</p>`,
        submitLabel: t("btn.startNew"),
        onSubmit() {
          state = defaultState();
          commit();
          toast(t("proj.newToast"));
        },
      });
    });
    el.querySelectorAll("tr[data-name]").forEach((tr) => {
      const n = tr.dataset.name;
      tr.querySelector("[data-open]").addEventListener("click", () => {
        state = migrate({ ...defaultState(), ...structuredClone(projects[n]) });
        commit();
        toast(t("exp.opened", { name: n }));
      });
      tr.querySelector("[data-del]").addEventListener("click", () => {
        openModal({
          title: t("proj.deleteTitle", { name: n }),
          body: `<p>${t("proj.deleteBody")}</p>`,
          submitLabel: t("btn.delete"),
          onSubmit() {
            delete projects[n];
            localStorage.setItem(STORE_PROJECTS, JSON.stringify(projects));
            render();
            toast(t("part.deleted", { name: n }));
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
          cards.push(`<div class="label-card"><strong>${esc(p.name)}</strong>${fmt(part.length, 1)} × ${fmt(part.width, 1)} mm · ${p.copy}/${p.qty}<br>${esc(matName(g.material))} · ${t("labels.sheet", { i: i + 1 })}<br>${t("labels.edges")}: ${edges}</div>`);
        }
      });
    }
    el.innerHTML = `<h1 class="print-only">${esc(t("labels.title", { name: state.name }))}</h1><div class="labels">${cards.join("")}</div>`;
  }

  /** Drawer runner pairs grouped by Blum system, height and nominal length. */
  function runnerGroups(rows) {
    const groups = {};
    for (const { c, hw } of rows) {
      if (!hw.runnerPairs) continue;
      const sys = drawerSystems()[hw.drawerSystem];
      const nl = sys ? drawerBoxes(c).nl : null;
      const note = sys ? `${sys.label}${sys.kind === "metal" ? " " + hw.drawerHeight : ""}${nl ? " · NL " + nl : ""}` : "";
      groups[note] = (groups[note] || 0) + hw.runnerPairs;
    }
    return Object.entries(groups).map(([note, n]) => [t("hw.runners"), n, note]);
  }

  // ------------------------------------------------------------------ 3D view

  /** Default display colour of a board (used until the user picks one). */
  function boardColor(m) {
    if (m.color) return m.color;
    const n = String(m.name || "").toLowerCase();
    if (/worktop|munkalap|blat|arbeitsplatte/.test(n)) return "#8a6a4a";
    if (/hdf/.test(n)) return "#d8d0c2";
    if (/mdf/.test(n)) return "#e6e1d8";
    return m.grain ? "#c49a6c" : "#f2f0eb";
  }

  /** Cut-plan labels per cabinet part: cabinetId -> partKey -> [label per copy]. */
  function cutLabels() {
    const plan = computePlan();
    const partsById = Object.fromEntries(plan.parts.map((p) => [p.id, p]));
    const map = {};
    // parts of one kind but different sizes stand on several lines: the copies are counted on
    const before = {};
    const count = {};
    for (const p of plan.parts) {
      if (!p.cabinetId) continue;
      const k = p.cabinetId + "|" + p.partKey;
      before[p.id] = count[k] || 0;
      count[k] = before[p.id] + p.qty;
    }
    let no = 0;
    for (const g of plan.byMaterial) {
      if (!g.result) continue;
      for (const s of g.result.sheets) {
        no += 1;
        for (const p of numberSheet(s, no, partsById, g.material.id)) {
          const part = partsById[p.partId];
          if (!part || !part.cabinetId || (p.piece && p.piece > 1)) continue;
          const byKey = (map[part.cabinetId] = map[part.cabinetId] || {});
          (byKey[part.partKey] = byKey[part.partKey] || [])[before[part.id] + p.copy - 1] = p.label;
        }
      }
    }
    return map;
  }

  /** Everything the 3D viewer needs, resolved from the project. */
  function kitchenModel() {
    const labels = cutLabels();
    const lay = kitchenLayout();
    const run = Boolean(state.layout && state.layout.worktopRun);
    const topBoard = materialById("worktop") || {};
    const floorTop = (wall) => Math.max(0, ...Object.values(lay.placements).filter((p) => p.wall === wall && p.layer === "floor" && p.cabinet.type !== "tall").map((p) => p.cabinet.legs + p.cabinet.height)) || 840;
    return {
      layout: {
        shape: lay.layout.shape, walls: lay.walls, openings: lay.openings, bounds: lay.bounds, galleyY: lay.galleyY, islandFront: lay.islandFront,
        wallHeight: num(lay.layout.wallHeight, 2600),
        runs: run ? lay.runs.map((r) => ({ ...r, top: floorTop(r.wall), thickness: thickOf("worktop") })) : [],
      },
      worktopBoard: { id: topBoard.id, name: topBoard.name, label: matName(topBoard), color: boardColor(topBoard), grain: Boolean(topBoard.grain) },
      cabinets: state.cabinets.filter((c) => !(state.hide3d || []).includes(c.id)).map((c) => {
        const roles = Cutlist.cabinetRoles(c);
        const boards = {};
        const thick = {};
        for (const r of BOARD_ROLES) {
          const m = materialById(roles.materials[r]) || {};
          boards[r] = { id: m.id, name: m.name, label: matName(m), color: boardColor(m), grain: Boolean(m.grain) };
          thick[r] = thickOf(roles.materials[r]);
        }
        const h = Cutlist.cabinetHeights(c);
        const box = drawerBoxes(c);
        const floor = Cutlist.FLOOR_TYPES.includes(c.type);
        return {
          id: c.id, name: c.name, type: c.type, category: Cutlist.categoryOf(c.type), legType: c.legType || "panel", rails: num(c.rails),
          ...(isBed(c.type) ? (() => { const bed = bedOf(c); return { width: bed.outW, depth: bed.outL, height: Math.max(bed.head, bed.top), legs: 0, bed }; })() : { width: num(c.width), depth: num(c.depth), height: h.carcass, legs: h.legs }),
          shelves: num(c.shelves), doors: num(c.doors), drawers: num(c.drawers), front: Cutlist.frontLayout(c, state.settings),
          doorType: Cutlist.doorKind(c), fronts: Cutlist.doorFronts(c, state.settings, thick), back: Cutlist.backPanel(c, state.settings, thick), shelfFront: Cutlist.shelfSetback(c, thick),
          handleType: Cutlist.handleTypeOf(c), handleSpacing: num(c.handleSpacing, 128),
          handleOrient: c.handleOrient || "v", handleTop: num(c.handleTop, num(state.settings.handleFromTop, 60)), handleSide: num(c.handleSide, num(state.settings.handleInset, 35)),
          drawerGrain: c.drawerGrain === "v" ? "v" : "h",
          drawerFlow: Boolean(c.drawerFlow),
          drawerHandleOrient: c.drawerHandleOrient || "", drawerHandleTop: c.drawerHandleTop ?? "", drawerHandleAlign: c.drawerHandleAlign || "center", drawerHandleSide: c.drawerHandleSide ?? "",
          handleFromTop: num(state.settings.handleFromTop, 60),
          legCount: Cutlist.legCountOf(c, h.legs), plinth: c.footType === "plinth" ? (num(c.plinthHeight) > 0 ? num(c.plinthHeight) : h.legs) : 0,
          worktop: Boolean(c.worktop) && floor && !run, floor, gap: num(state.settings.frontGap, 3), blind: num(c.blind, 600),
          place: lay.placements[c.id] ? { origin: lay.placements[c.id].origin, rot: lay.placements[c.id].rot, y: lay.placements[c.id].y } : null,
          nl: box.nl, boards, thick, labels: labels[c.id] || {},
          sameSides: roles.materials.sideL === roles.materials.sideR && roles.edges.sideL === roles.edges.sideR,
        };
      }),
    };
  }

  let viewer = null;
  let viewerKey = "";
  let viewerModule = null;

  function disposeViewer() {
    if (viewer) { viewer.dispose(); viewer = null; viewerKey = ""; }
  }

  const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;
  function toggleFullscreen(el) {
    // iPhone: no full screen for page elements, so the panel covers the page instead
    if (!el.requestFullscreen && !el.webkitRequestFullscreen) { el.classList.toggle("cover"); return; }
    if (fsElement()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
  }

  let v3More = false; // phones: the panel with the less used 3D buttons is open

  function renderView3d() {
    const el = $("#view-view3d");
    if (!state.cabinets.length) {
      disposeViewer();
      el.innerHTML = `<div class="glass-panel empty"><h2>${t("nav.view3d")}</h2><p>${t("v3.empty")}</p>
        <p style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><button class="btn primary" type="button" data-action="add-cabinet">${t("btn.addCabinet")}</button><button class="btn" type="button" data-action="demo">${t("btn.loadDemo")}</button></p></div>`;
      return;
    }
    const model = kitchenModel();
    const key = JSON.stringify(model) + I18n.lang();
    if (viewer && key === viewerKey && $("#viewer3d", el)) return;
    disposeViewer();
    const b = (act, label, icon = "") => `<button type="button" class="vbtn${icon ? " main" : ""}" data-v3="${act}">${icon ? `<svg aria-hidden="true"><use href="#i-${icon}"/></svg>` : ""}<span>${esc(label)}</span></button>`;
    const label = (act, key2) => { const s = el.querySelector(`[data-v3="${act}"] span`); if (s) s.textContent = t(key2); };
    el.innerHTML = `
      <div class="glass-panel viewer-wrap${v3More ? " more" : ""}" id="viewerWrap">
        <div class="viewer" id="viewer3d"></div>
        <div class="viewer-tools">
        <div class="viewer-bar">
          ${b("open", t("v3.open"), "door")}${b("explode", t("v3.explode"), "explode")}
          <div class="viewer-more" id="viewerMore">
            ${b("xray", t("v3.xray"))}${b("labels", t("v3.labels"))}${b("auto", t("v3.auto"))}${b("walls", t("v3.walls"))}
            <span class="vsep"></span>
            ${b("iso", t("v3.iso"))}${b("front", t("v3.front"))}${b("side", t("v3.side"))}${b("top", t("v3.top"))}
            <span class="vsep"></span>
            ${b("shot", t("v3.shot"))}${b("export", t("exp.title"))}
            <small class="viewer-tip">${t("v3.tip")}</small>
          </div>
          ${b("full", t("v3.full"), "full")}
          <button type="button" class="vbtn main vmore${v3More ? " on" : ""}" data-v3more aria-controls="viewerMore" aria-expanded="${v3More}"><svg aria-hidden="true"><use href="#i-more"/></svg><span>${t("v3.more")}</span></button>
        </div>
        <details class="viewer-pick glass-panel" ${state.pick3dOpen ? "open" : ""}><summary>${t("sel.show3d")} (${state.cabinets.length - (state.hide3d || []).filter((id) => state.cabinets.some((c) => c.id === id)).length}/${state.cabinets.length})</summary>
          ${Object.keys(Cutlist.CATEGORIES).filter((k) => state.cabinets.some((c) => Cutlist.categoryOf(c.type) === k)).map((k) => {
            const list = state.cabinets.filter((c) => Cutlist.categoryOf(c.type) === k);
            const allOn = list.every((c) => !(state.hide3d || []).includes(c.id));
            return `<label class="cat"><input type="checkbox" data-h3cat="${k}" ${allOn ? "checked" : ""}> ${t("cat." + k)}</label>${list.map((c) => `<label class="item"><input type="checkbox" data-h3="${esc(c.id)}" ${(state.hide3d || []).includes(c.id) ? "" : "checked"}> ${esc(c.name)}</label>`).join("")}`;
          }).join("")}
        </details>
        </div>
        <div class="viewer-info glass-panel" id="viewerInfo" hidden></div>
        <div class="viewer-hint">${t("v3.hint")}</div>
        <div class="viewer-loading" id="viewerLoading">${t("v3.loading")}</div>
      </div>`;
    const wrap = $("#viewerWrap", el);
    const pick = el.querySelector(".viewer-pick");
    pick.addEventListener("toggle", () => { state.pick3dOpen = pick.open; });
    pick.addEventListener("change", (e) => {
      const hide = new Set(state.hide3d || []);
      if (e.target.dataset.h3) { if (e.target.checked) hide.delete(e.target.dataset.h3); else hide.add(e.target.dataset.h3); }
      if (e.target.dataset.h3cat) for (const c of state.cabinets.filter((x) => Cutlist.categoryOf(x.type) === e.target.dataset.h3cat)) { if (e.target.checked) hide.delete(c.id); else hide.add(c.id); }
      state.hide3d = [...hide];
      commit();
    });
    const setMore = (on) => {
      v3More = on;
      wrap.classList.toggle("more", on);
      const mb = el.querySelector("[data-v3more]");
      mb.classList.toggle("on", on);
      mb.setAttribute("aria-expanded", String(on));
    };
    el.querySelector("[data-v3more]").addEventListener("click", () => setMore(!v3More));
    $("#viewer3d", el).addEventListener("pointerdown", () => { if (v3More) setMore(false); });
    const info = $("#viewerInfo", el);
    const start = async () => {
      try {
        viewerModule = viewerModule || (await import("./view3d.js"));
        if (view !== "view3d" || !$("#viewer3d", el)) return;
        viewer = viewerModule.createViewer($("#viewer3d", el), model, {
          onPick(cab) {
            if (!cab) { info.hidden = true; return; }
            info.hidden = false;
            info.innerHTML = `<b>${esc(cab.name)}</b><div class="muted">${esc(cabType(cab.type))} · ${fmt(cab.width)} × ${fmt(cab.height)} × ${fmt(cab.depth)} mm</div>
              <div style="display:flex;gap:6px;margin-top:8px"><button class="btn" type="button" data-v3edit>${t("v3.edit")}</button><button class="icon-btn" type="button" data-v3close aria-label="${esc(t("btn.close"))}"><svg><use href="#i-close"/></svg></button></div>`;
            info.querySelector("[data-v3close]").onclick = () => { info.hidden = true; viewer && viewer.clearPick(); };
            info.querySelector("[data-v3edit]").onclick = async () => {
              wrap.classList.remove("cover");
              onFs();
              if (fsElement()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
              const real = state.cabinets.find((x) => x.id === cab.id);
              if (real) cabinetDialog(real);
            };
          },
        });
        viewerKey = key;
        $("#viewerLoading", el).remove();
      } catch (err) {
        $("#viewerLoading", el).textContent = t("v3.noWebgl") + " (" + err.message + ")";
      }
    };
    start();
    el.querySelector(".viewer-bar").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-v3]");
      if (!btn) return;
      const a = btn.dataset.v3;
      if (a === "full") { toggleFullscreen(wrap); onFs(); return; }
      if (a === "export") { wrap.classList.remove("cover"); if (fsElement()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); onFs(); exportDialog(); return; }
      if (!viewer) return;
      if (a === "open") { const on = viewer.toggleOpen(); btn.classList.toggle("on", on); label("open", on ? "v3.close" : "v3.open"); el.querySelector('[data-v3="explode"]').classList.remove("on"); }
      else if (a === "explode") { const on = viewer.toggleExplode(); btn.classList.toggle("on", on); if (on) { const ob = el.querySelector('[data-v3="open"]'); ob.classList.remove("on"); label("open", "v3.open"); } }
      else if (a === "xray") btn.classList.toggle("on", viewer.toggleXray());
      else if (a === "labels") btn.classList.toggle("on", !viewer.toggleLabels());
      else if (a === "auto") btn.classList.toggle("on", viewer.toggleAuto());
      else if (a === "walls") btn.classList.toggle("on", !viewer.toggleWalls());
      else if (a === "shot") {
        const link = document.createElement("a");
        link.href = viewer.screenshot();
        link.download = `${slug(state.name)}-3d.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        toast(t("exp.downloaded", { name: link.download }));
      } else viewer.view(a);
    });
    const onFs = () => label("full", fsElement() || wrap.classList.contains("cover") ? "v3.exitFull" : "v3.full");
    document.onfullscreenchange = onFs;
    document.onwebkitfullscreenchange = onFs;
  }

  // ------------------------------------------------------------------ layout view

  let layLayer = "floor";
  let laySel = "";

  /** Puts the kitchen cabinets back into state.cabinets in a new order, other furniture keeps its slots. */
  function applyKitchenOrder(kitchen) {
    const byId = Object.fromEntries(state.cabinets.map((c) => [c.id, c]));
    const slots = state.cabinets.map((c, i) => (Cutlist.categoryOf(c.type) === "kitchen" ? i : -1)).filter((i) => i >= 0);
    const next = state.cabinets.slice();
    kitchen.forEach((k, n) => { next[slots[n]] = { ...byId[k.id], wall: k.wall }; });
    state.cabinets = next;
  }

  function layoutWarningText(w) {
    if (w.code === "overflow") return t("lay.w.overflow", { wall: w.wall, over: fmt(w.over), layer: t(w.layer === "wall" ? "lay.upper" : "lay.lower") });
    if (w.code === "deadCorner") return t("lay.w.deadCorner", { wall: w.wall });
    if (w.code === "cornerGap") return t("lay.w.cornerGap", { name: w.name, gap: fmt(w.gap) });
    if (w.code === "aisle") return t("lay.w.aisle", { aisle: fmt(w.aisle), min: fmt(w.min) });
    if (w.code === "window") return t("lay.w.window", { name: w.name, wall: w.wall });
    if (w.code === "door") return t("lay.w.door", { name: w.name, wall: w.wall });
    if (w.code === "openOut") return t("lay.w.openOut", { type: t(w.type === "door" ? "lay.door" : "lay.window"), wall: w.wall, over: fmt(w.over) });
    return w.code;
  }

  /** Splits a name into at most maxLines lines of maxCh characters (long words are cut, the last line gets an ellipsis). */
  function wrapLines(text, maxCh, maxLines) {
    const out = [];
    let cur = "";
    const push = () => { if (cur) out.push(cur); cur = ""; };
    for (let w of String(text).split(/\s+/).filter(Boolean)) {
      while (w.length > maxCh) { push(); out.push(w.slice(0, maxCh)); w = w.slice(maxCh); }
      if (!cur) cur = w;
      else if ((cur + " " + w).length <= maxCh) cur += " " + w;
      else { push(); cur = w; }
    }
    push();
    if (out.length > maxLines) { out.length = maxLines; out[maxLines - 1] = out[maxLines - 1].slice(0, Math.max(1, maxCh - 1)) + "…"; }
    return out.length ? out : [""];
  }

  function renderLayout() {
    const el = $("#view-layout");
    const L = (state.layout = Layout.normalize(state.layout));
    const cabs = layoutCabinets();
    if (!cabs.length) {
      el.innerHTML = `<div class="glass-panel empty"><h2>${t("nav.layout")}</h2><p>${t("lay.empty")}</p><p style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><button class="btn primary" type="button" data-action="demo">${t("btn.loadDemo")}</button></p></div>`;
      return;
    }
    const res = Layout.computeLayout(cabs, L);
    const walls = Layout.WALLS_OF[L.shape];
    const fs = Math.max(70, Math.min(130, res.bounds.w / 45));
    const pad = Math.max(450, res.openings.length ? Math.round(360 + 4.4 * fs) : 0);
    const vb = [-pad, -pad - 150, res.bounds.w + pad * 2, res.bounds.h + pad * 2 + 150];
    const sel = laySel && res.placements[laySel] ? laySel : "";
    let svg = `<defs><pattern id="wallHatch" width="60" height="60" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="60" height="60" fill="#1e293b"/><line x1="0" y1="0" x2="0" y2="60" stroke="#475569" stroke-width="22"/></pattern></defs>`;
    for (const w of res.walls) {
      const hz = w.y1 === w.y2;
      const r = hz ? [w.x1, w.y1 - (w.id === "A" ? 100 : 0), w.x2 - w.x1, 100] : [w.x1 - (w.id === "C" ? 100 : 0), w.y1, 100, w.y2 - w.y1];
      svg += `<rect x="${r[0]}" y="${r[1]}" width="${r[2]}" height="${r[3]}" fill="url(#wallHatch)" stroke="#94a3b8" stroke-width="6"/>`;
      const len = hz ? w.x2 - w.x1 : w.y2 - w.y1;
      svg += hz
        ? `<text x="${(w.x1 + w.x2) / 2}" y="${w.id === "A" ? w.y1 - 170 : w.y1 + 250}" fill="#e2e8f0" font-size="${fs * 1.2}" font-weight="600" text-anchor="middle">${esc(t("lay.wallName", { w: w.id }))} · ${fmt(len)} mm</text>`
        : `<text x="${w.id === "C" ? w.x1 - 170 : w.x1 + 170}" y="${(w.y1 + w.y2) / 2}" fill="#e2e8f0" font-size="${fs * 1.2}" font-weight="600" text-anchor="middle" transform="rotate(${w.id === "C" ? -90 : 90} ${w.id === "C" ? w.x1 - 170 : w.x1 + 170} ${(w.y1 + w.y2) / 2})">${esc(t("lay.wallName", { w: w.id }))} · ${fmt(len)} mm</text>`;
      for (const o of res.openings.filter((x) => x.wall === w.id)) {
        const out = num(o.from) < 0 || num(o.from) + num(o.width) > len + 0.5;
        const col = out ? "#f87171" : o.type === "door" ? "#f59e0b" : "#38bdf8";
        const orr = hz ? [w.x1 + num(o.from), r[1], num(o.width), 100] : [r[0], w.y1 + num(o.from), 100, num(o.width)];
        svg += `<rect x="${orr[0]}" y="${orr[1]}" width="${orr[2]}" height="${orr[3]}" fill="${col}" opacity=".85"/>`;
        // measures written outside the wall: type + size, then start and sill
        const along = (hz ? w.x1 : w.y1) + num(o.from) + num(o.width) / 2;
        const d1 = 300 + fs * 1.6;
        const d2 = d1 + fs * 1.45;
        const place = (dist, str, size, fill) => {
          if (w.id === "A") return `<text x="${along}" y="${-dist}" fill="${fill}" font-size="${size}" text-anchor="middle" font-weight="600">${esc(str)}</text>`;
          if (hz) return `<text x="${along}" y="${w.y1 + dist}" fill="${fill}" font-size="${size}" text-anchor="middle" font-weight="600">${esc(str)}</text>`;
          const px = w.id === "C" ? w.x1 - dist : w.x1 + dist;
          return `<text x="${px}" y="${along}" fill="${fill}" font-size="${size}" text-anchor="middle" font-weight="600" transform="rotate(${w.id === "C" ? -90 : 90} ${px} ${along})">${esc(str)}</text>`;
        };
        const l2 = o.type === "door" ? t("lay.o.start", { v: fmt(num(o.from)) }) : `${t("lay.o.start", { v: fmt(num(o.from)) })} · ${t("lay.o.sill", { v: fmt(num(o.sill)) })}`;
        const [first, second] = w.id === "A" ? [d2, d1] : [d1, d2]; // on wall A the text is above the wall, read top-down
        svg += place(first, `${t(o.type === "door" ? "lay.door" : "lay.window")} ${fmt(num(o.width))} × ${fmt(num(o.height))}`, fs * 1.15, o.type === "door" ? "#fcd34d" : "#7dd3fc");
        svg += place(second, l2, fs, "#e2e8f0");
      }
    }
    if (L.worktopRun) {
      for (const r of res.runs) {
        let rr;
        if (r.wall === "A") rr = [r.from, 0, r.length, r.depth];
        else if (r.wall === "B" && L.shape !== "galley") rr = [num(L.walls.A) - r.depth, r.from, r.depth, r.length];
        else if (r.wall === "C") rr = [0, r.from, r.depth, r.length];
        else if (r.wall === "B") rr = [r.from, res.galleyY - r.depth, r.length, r.depth];
        else rr = [r.from, res.islandFront - 40, r.length, r.depth];
        svg += `<rect x="${rr[0]}" y="${rr[1]}" width="${rr[2]}" height="${rr[3]}" fill="none" stroke="#fcd34d" stroke-width="10" stroke-dasharray="40 30" opacity=".7"/>`;
      }
    }
    const order = Object.values(res.placements).sort((a, b) => (a.layer === layLayer) - (b.layer === layLayer));
    for (const p of order) {
      const c = p.cabinet;
      const active = p.layer === layLayer;
      const [x, y, w, h] = p.rect;
      const hueV = hue(c.id);
      const extra = c.type === "cornerL" && p.rot === 0 ? `<rect x="${x + w - c.depth}" y="${y + h}" width="${c.depth}" height="${c.width - c.depth}" fill="hsla(${hueV},62%,56%,${active ? 0.55 : 0.12})" stroke="rgba(255,255,255,.7)" stroke-width="6"/>` : "";
      const fsz = Math.max(50, Math.min(115, Math.min(w, h) / 5.2));
      const vertical = h > w * 1.3;
      const cx = x + w / 2;
      const cy = y + h / 2;
      const avail = (vertical ? h : w) - 30;
      const cross = vertical ? w : h;
      const maxLines = Math.max(1, Math.min(3, Math.floor((cross - fsz * 1.4) / (fsz * 1.1))));
      const lines = wrapLines(c.name, Math.max(4, Math.floor(avail / (fsz * 0.56))), maxLines);
      const sub = `${fmt(c.width)}${c.appliance ? " · " + t("lay.app." + c.appliance) : ""}`;
      const blockH = lines.length * fsz * 1.1 + fsz * 0.9;
      const y0 = cy - blockH / 2 + fsz * 0.8;
      const txt = lines.map((ln, k) => `<text x="${cx}" y="${y0 + k * fsz * 1.1}" fill="#fff" font-size="${fsz}" font-weight="700" text-anchor="middle" stroke="rgba(8,12,24,.55)" stroke-width="${fsz * 0.14}" paint-order="stroke" stroke-linejoin="round">${esc(ln)}</text>`).join("")
        + `<text x="${cx}" y="${y0 + lines.length * fsz * 1.1}" fill="#fff" font-size="${fsz * 0.85}" font-weight="600" text-anchor="middle" stroke="rgba(8,12,24,.55)" stroke-width="${fsz * 0.12}" paint-order="stroke" stroke-linejoin="round">${esc(sub)}</text>`;
      const clipId = "lc" + order.indexOf(p);
      svg += `<g class="lay-cab${active ? " active" : ""}${c.id === sel ? " sel" : ""}" data-id="${esc(c.id)}">${extra}
        <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="hsla(${hueV},62%,56%,${active ? 0.6 : 0.1})" stroke="${c.id === sel ? "#fde68a" : "rgba(255,255,255,.8)"}" stroke-width="${c.id === sel ? 18 : 6}" ${active ? "" : 'stroke-dasharray="30 20"'}/>
        ${active ? `<clipPath id="${clipId}"><rect x="${x}" y="${y}" width="${w}" height="${h}"/></clipPath><g clip-path="url(#${clipId})"><g ${vertical ? `transform="rotate(-90 ${cx} ${cy})"` : ""}>${txt}</g></g>` : ""}
      </g>`;
    }
    const tri = res.triangle;
    if (tri) {
      const pts = tri.points.map((q) => q.at.join(",")).join(" ");
      svg += `<polygon points="${pts}" fill="rgba(34,197,94,.12)" stroke="${tri.totalOk && tri.legsOk ? "#22c55e" : "#f59e0b"}" stroke-width="14" stroke-dasharray="50 30" pointer-events="none"/>`;
      tri.points.forEach((q, i) => {
        const nx = tri.points[(i + 1) % 3];
        svg += `<circle cx="${q.at[0]}" cy="${q.at[1]}" r="45" fill="${q.key === "sink" ? "#38bdf8" : q.key === "hob" ? "#f43f5e" : "#e5e7eb"}" pointer-events="none"/>`;
        svg += `<text x="${(q.at[0] + nx.at[0]) / 2}" y="${(q.at[1] + nx.at[1]) / 2 - 30}" fill="#86efac" font-size="${fs}" text-anchor="middle" pointer-events="none">${fmt(tri.legs[i] / 1000, 2)} m</text>`;
      });
    }
    const selP = sel ? res.placements[sel] : null;
    const inp = (name, label, value, attrs = "") => `<label class="field">${label}<input name="${name}" inputmode="decimal" value="${value}" ${attrs}></label>`;
    el.innerHTML = `
      <div class="layout-grid">
        <div class="glass-panel layout-side">
          <h2 style="margin:0">${t("nav.layout")}</h2>
          <div class="muted small">${t("lay.shape")}</div>
          <div class="seg">${Layout.SHAPES.map((k) => `<button type="button" class="chip${L.shape === k ? " on" : ""}" data-shape="${k}">${t("lay.s." + k)}</button>`).join("")}</div>
          <form class="grid cols-2" id="layForm">
            ${inp("wall_A", t("lay.wallLen", { w: "A" }), num(L.walls.A))}
            ${L.shape === "L" || L.shape === "U" ? inp("wall_B", t("lay.wallLen", { w: "B" }), num(L.walls.B)) : ""}
            ${L.shape === "U" ? inp("wall_C", t("lay.wallLen", { w: "C" }), num(L.walls.C)) : ""}
            ${L.shape === "galley" || L.shape === "island" ? inp("aisle", t("lay.aisle"), num(L.aisle)) : ""}
            ${L.shape === "island" ? inp("islandOffset", t("lay.islandOffset"), num(L.islandOffset)) : ""}
            ${inp("wallUnitBottom", t("lay.wallUnitBottom"), num(L.wallUnitBottom))}
            ${inp("wallHeight", t("lay.wallHeight"), num(L.wallHeight))}
          </form>
          <label class="check"><input type="checkbox" id="layRun" ${L.worktopRun ? "checked" : ""}> ${t("lay.worktopRun")}</label>
          <div class="muted small">${t("lay.layer")}</div>
          <div class="seg"><button type="button" class="chip${layLayer === "floor" ? " on" : ""}" data-layer="floor">${t("lay.lower")}</button><button type="button" class="chip${layLayer === "wall" ? " on" : ""}" data-layer="wall">${t("lay.upper")}</button></div>
          <div class="muted small">${t("lay.openings")}</div>
          <div class="openings">${L.openings.map((o, i) => `
            <div class="opening" data-i="${i}">
              <div class="op-head">
                <select data-o="type" aria-label="${esc(t("lay.openings"))}"><option value="window" ${o.type !== "door" ? "selected" : ""}>${t("lay.window")}</option><option value="door" ${o.type === "door" ? "selected" : ""}>${t("lay.door")}</option></select>
                <label class="op-wall">${t("lay.wall")}<select data-o="wall">${walls.filter((w) => w !== "I").map((w) => `<option ${o.wall === w ? "selected" : ""}>${w}</option>`).join("")}</select></label>
                <button type="button" class="icon-btn" data-o-del aria-label="${esc(t("btn.delete"))}"><svg><use href="#i-close"/></svg></button>
              </div>
              <div class="op-grid">
                <label>${t("lay.from")}<input data-o="from" inputmode="decimal" value="${num(o.from)}"></label>
                <label>${t("lay.width")}<input data-o="width" inputmode="decimal" value="${num(o.width)}"></label>
                ${o.type === "door" ? "" : `<label>${t("lay.sill")}<input data-o="sill" inputmode="decimal" value="${num(o.sill)}"></label>`}
                <label>${t("lay.height")}<input data-o="height" inputmode="decimal" value="${num(o.height)}"></label>
              </div>
            </div>`).join("")}
            <p class="hint small" style="margin:0">${t("lay.openHint")}</p>
            <div class="seg"><button type="button" class="btn" data-add-open="window">+ ${t("lay.window")}</button><button type="button" class="btn" data-add-open="door">+ ${t("lay.door")}</button></div>
          </div>
          <div class="${tri ? (tri.totalOk && tri.legsOk ? "ok-box" : "warn-box") : "hint"}">${tri ? t("lay.triangle", { total: fmt(tri.total / 1000, 2), legs: tri.legs.map((v) => fmt(v / 1000, 2)).join(" / "), ok: tri.totalOk && tri.legsOk ? "✓" : "⚠" }) : t("lay.triangleHint")}</div>
          ${res.warnings.length ? `<div class="warn-box">${res.warnings.map((w) => "⚠ " + esc(layoutWarningText(w))).join("<br>")}</div>` : `<div class="ok-box">✓ ${t("lay.noWarnings")}</div>`}
        </div>
        <div class="glass-panel layout-main">
          ${selP ? `<div class="lay-selbar"><b>${esc(selP.cabinet.name)}</b>
            <button class="btn" type="button" data-mv="-1">◀</button><button class="btn" type="button" data-mv="1">▶</button>
            <select data-mv-wall>${walls.map((w) => `<option value="${w}" ${selP.wall === w ? "selected" : ""}>${esc(t("lay.wallName", { w }))}</option>`).join("")}</select>
            <button class="btn" type="button" data-mv-edit>${t("btn.edit")}</button></div>` : `<p class="hint" style="margin:0 0 8px">${t("lay.dragHint")}</p>`}
          <svg id="laySvg" viewBox="${vb.join(" ")}" class="lay-svg">${svg}</svg>
        </div>
      </div>`;

    const saveL = () => { commit(); };
    el.querySelectorAll("[data-shape]").forEach((b) => b.addEventListener("click", () => {
      L.shape = b.dataset.shape;
      // cabinets on walls the new shape does not have go back to A
      const ok = Layout.WALLS_OF[L.shape];
      state.cabinets = state.cabinets.map((c) => (Cutlist.categoryOf(c.type) === "kitchen" && !ok.includes(c.wall || "A") ? { ...c, wall: "A" } : c));
      saveL();
    }));
    $("#layForm", el).addEventListener("change", (e) => {
      const { name, value } = e.target;
      if (name.startsWith("wall_")) L.walls[name.slice(5)] = Math.max(300, num(value));
      else L[name] = Math.max(0, num(value));
      saveL();
    });
    $("#layRun", el).addEventListener("change", (e) => { L.worktopRun = e.target.checked; saveL(); });
    el.querySelectorAll("[data-layer]").forEach((b) => b.addEventListener("click", () => { layLayer = b.dataset.layer; render(); }));
    el.querySelectorAll("[data-add-open]").forEach((b) => b.addEventListener("click", () => {
      const door = b.dataset.addOpen === "door";
      L.openings.push({ id: uid(), wall: walls.includes("B") && !door ? "B" : "A", type: door ? "door" : "window", from: 600, width: door ? 900 : 1200, sill: door ? 0 : 1000, height: door ? 2050 : 1200 });
      saveL();
    }));
    el.querySelectorAll(".opening").forEach((row) => {
      const o = L.openings[Number(row.dataset.i)];
      row.addEventListener("change", (e) => {
        const k = e.target.dataset.o;
        if (!k) return;
        o[k] = k === "wall" || k === "type" ? e.target.value : Math.max(0, num(e.target.value));
        saveL();
      });
      row.querySelector("[data-o-del]").addEventListener("click", () => { L.openings.splice(Number(row.dataset.i), 1); saveL(); });
    });
    if (selP) {
      el.querySelectorAll("[data-mv]").forEach((b) => b.addEventListener("click", () => {
        const kitchen = layoutCabinets();
        const row = kitchen.filter((c) => { const p = res.placements[c.id]; return p.wall === selP.wall && p.layer === selP.layer; });
        const i = row.findIndex((c) => c.id === sel);
        const j = i + Number(b.dataset.mv);
        if (j < 0 || j >= row.length) return;
        const a = kitchen.indexOf(row[i]);
        const bIdx = kitchen.indexOf(row[j]);
        [kitchen[a], kitchen[bIdx]] = [kitchen[bIdx], kitchen[a]];
        applyKitchenOrder(kitchen);
        saveL();
      }));
      $("[data-mv-wall]", el).addEventListener("change", (e) => {
        const kitchen = Layout.moveCabinet(layoutCabinets(), sel, e.target.value, 1e9, L);
        applyKitchenOrder(kitchen);
        saveL();
      });
      $("[data-mv-edit]", el).addEventListener("click", () => cabinetDialog(state.cabinets.find((c) => c.id === sel)));
    }

    // drag & drop on the plan (active layer only)
    const svgEl = $("#laySvg", el);
    const toPlan = (e) => { const pt = svgEl.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; return pt.matrixTransform(svgEl.getScreenCTM().inverse()); };
    let drag = null;
    svgEl.addEventListener("pointerdown", (e) => {
      const g = e.target.closest(".lay-cab.active");
      if (!g) return;
      const p0 = toPlan(e);
      drag = { id: g.dataset.id, g, p0, moved: false };
      svgEl.setPointerCapture(e.pointerId);
    });
    svgEl.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const p = toPlan(e);
      const dx = p.x - drag.p0.x;
      const dy = p.y - drag.p0.y;
      if (Math.hypot(dx, dy) > 40) drag.moved = true;
      if (drag.moved) drag.g.setAttribute("transform", `translate(${dx} ${dy})`);
    });
    svgEl.addEventListener("pointerup", (e) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      if (!d.moved) { laySel = laySel === d.id ? "" : d.id; render(); return; }
      const p = toPlan(e);
      const A = num(L.walls.A);
      const cands = walls.map((w) => {
        if (w === "A") return { w, dist: Math.abs(p.y - 280), along: p.x };
        if (w === "B" && L.shape !== "galley") return { w, dist: Math.abs(p.x - (A - 280)), along: p.y };
        if (w === "C") return { w, dist: Math.abs(p.x - 280), along: p.y };
        if (w === "B") return { w, dist: Math.abs(p.y - (res.galleyY - 280)), along: p.x };
        return { w, dist: Math.abs(p.y - (res.islandFront + 280)), along: p.x };
      }).sort((a, b) => a.dist - b.dist)[0];
      applyKitchenOrder(Layout.moveCabinet(layoutCabinets(), d.id, cands.w, cands.along, L));
      laySel = d.id;
      saveL();
    });
  }

  // ------------------------------------------------------------------ drilling plan

  const DRILL_COLORS = { cup: "#f59e0b", plate: "#38bdf8", pin: "#22c55e", handle: "#f43f5e", runner: "#a855f7", joint: "#facc15", edge: "#94a3b8", cam: "#fb923c", lift: "#e879f9", tip: "#2dd4bf" };
  const GROOVE_COLOR = "#7dd3fc";
  let drillFilter = "";

  /** Drilling plan of every cabinet with cut-plan labels on the parts. */
  function drillPlans() {
    const labels = cutLabels();
    return state.cabinets.map((c) => {
      const plan = Cutlist.drillPlan(c, partSettings(), state.materials);
      const lab = labels[c.id] || {};
      for (const p of plan.parts) {
        if (p.key === "sideL") p.label = (lab.side || [])[0] || (lab.sideL || [])[0] || "";
        else if (p.key === "sideR") p.label = (lab.side || [])[1] || (lab.sideR || [])[0] || "";
        else p.label = (lab[p.key.startsWith("divider") ? "divider" : p.key] || [])[(p.copy || 1) - 1] || "";
      }
      return { cab: c, name: c.name, plan };
    });
  }

  const holeName = (h) => t("dr.h." + h.kind);
  const holeSize = (h) => (h.through ? `Ø${fmtMm(h.d)} ${t("dr.through")}` : `Ø${fmtMm(h.d)} × ${fmtMm(h.depth)}`);

  /** Rows for labels along one axis: a label goes into the first row where it does not touch the previous one. */
  function staggerRows(items, maxRows) {
    const ends = [];
    return items.map(({ pos, size }) => {
      let row = ends.findIndex((e) => pos - size / 2 > e + 3);
      if (row < 0) row = ends.length < maxRows ? ends.length : ends.indexOf(Math.min(...ends));
      ends[row] = pos + size / 2;
      return row;
    });
  }

  /** Hole mark for black and white paper: one shape per kind. */
  function printMark(kind, x, y, r) {
    const d = Math.max(r, 5);
    if (kind === "plate") return `<rect x="${x - d}" y="${y - d}" width="${2 * d}" height="${2 * d}" fill="#000"/>`;
    if (kind === "handle") return `<path d="M${x - d - 1} ${y}H${x + d + 1}M${x} ${y - d - 1}V${y + d + 1}" fill="none" stroke="#000" stroke-width="2"/>`;
    if (kind === "runner") return `<path d="M${x} ${y - d}L${x + d} ${y + d - 1}H${x - d}Z" fill="#000"/>`;
    if (kind === "joint") return `<path d="M${x} ${y - d - 1}L${x + d + 1} ${y}L${x} ${y + d + 1}L${x - d - 1} ${y}Z" fill="#fff" stroke="#000" stroke-width="1.6"/>`;
    if (kind === "edge") return `<path d="M${x} ${y - d - 1}V${y + d + 1}" stroke="#000" stroke-width="4"/>`;
    if (kind === "lift") return `<path d="M${x - d} ${y - d}L${x + d} ${y + d}M${x + d} ${y - d}L${x - d} ${y + d}" stroke="#000" stroke-width="2.4"/>`;
    if (kind === "tip") return `<path d="M${x - d} ${y - 2}H${x + d}V${y + 2}H${x - d}Z" fill="#000"/>`;
    if (kind === "cam") return `<circle cx="${x}" cy="${y}" r="${d}" fill="#fff" stroke="#000" stroke-width="2.6"/><circle cx="${x}" cy="${y}" r="1.4" fill="#000"/>`;
    return `<circle cx="${x}" cy="${y}" r="${d}" fill="${kind === "cup" ? "#ccc" : "#fff"}" stroke="#000" stroke-width="1.4"/>`;
  }
  const printIcon = (kind) => `<svg class="print-mark" viewBox="0 0 16 16" aria-hidden="true">${printMark(kind, 8, 8, 5)}</svg>`;

  /** Part drawing: outline, holes by colour, every x above and every y left of the part (close values stagger into rows). */
  function drillSvg(p, paper = false) {
    const FS = 13.5;
    const nY = new Set(p.holes.map((q) => Math.round(q.y * 10))).size;
    const HALF = (FS + 6) / 2; // y labels alternate between two columns, so neighbours need only half a line
    const sc = Math.min(340 / p.w, Math.max(paper ? 340 : 440, nY * HALF * 1.3) / p.h); // many holes: taller drawing
    const w = p.w * sc;
    const h = p.h * sc;
    const r1 = (v) => Math.round(v * 10) / 10;
    const uniq = (vals) => [...new Set(vals.map(r1))].sort((a, b) => a - b);
    const V = (x) => (p.mirror ? p.w - x : x); // right side: front edge on the right
    const grooves = p.grooves || [];
    const xs = uniq([...p.holes.map((q) => q.x), ...grooves.map((g) => g.x)]).sort((a, b) => V(a) - V(b));
    const ys = uniq(p.holes.map((q) => q.y));
    const tw = (v) => fmt(v, 1).length * FS * 0.56 + 8;
    const xRows = staggerRows(xs.map((x) => ({ pos: V(x) * sc, size: tw(x) })), 3);
    const yCol = ys.map((_, k) => k % 2); // even values in the column next to the part, odd ones one column further out
    const yColW = Math.max(...ys.map(tw), 40) + 34;
    const padT = 56 + Math.max(0, ...xRows) * 19;
    const padL = (paper ? 104 : 124) + (ys.length > 1 ? yColW : 0);
    const padR = 24;
    const padB = 58;
    const X = (v) => padL + V(v) * sc;
    const Y = (v) => padT + v * sc;
    const ink = "#c9d3e6", lab = "#fff1b3";
    const text = (x, y, txt, extra = "") => `<text class="dlab" x="${x}" y="${y}" fill="${lab}" font-size="${FS}" font-weight="600" ${extra}>${txt}</text>`;
    let out = `<rect x="${padL}" y="${padT}" width="${w}" height="${h}" fill="rgba(255,255,255,.07)" stroke="rgba(255,255,255,.8)" stroke-width="1.5"/>`;
    for (const g of grooves) out += `<rect class="groove" x="${Math.min(X(g.x), X(g.x + g.w))}" y="${Y(g.y)}" width="${Math.max(2.5, g.w * sc)}" height="${g.h * sc}" fill="${paper ? "#000" : GROOVE_COLOR}" fill-opacity="${paper ? 0.45 : 0.6}"><title>${esc(t("dr.h.groove"))} ${fmt(g.w, 1)} × ${fmt(g.depth, 1)}</title></rect>`;
    xs.forEach((x, k) => {
      const ly = padT - 14 - xRows[k] * 19;
      const yMax = Math.max(0, ...p.holes.filter((q) => r1(q.x) === x).map((q) => q.y));
      out += `<line x1="${X(x)}" y1="${padT}" x2="${X(x)}" y2="${Y(yMax)}" stroke="rgba(170,185,215,.4)" stroke-dasharray="2 4"/>`;
      out += `<line x1="${X(x)}" y1="${ly + 4}" x2="${X(x)}" y2="${padT}" stroke="${ink}" stroke-width=".8"/>`;
      out += text(X(x), ly, fmt(x, 1), 'text-anchor="middle"');
    });
    // label heights: in order, at least HALF apart (so FS + 6 within a column), kept inside the part height
    const ly = ys.map((y) => Y(y));
    for (let k = 1; k < ly.length; k++) ly[k] = Math.max(ly[k], ly[k - 1] + HALF);
    for (let k = ly.length - 1; k >= 0; k--) ly[k] = Math.min(ly[k], k === ly.length - 1 ? padT + h : ly[k + 1] - HALF);
    const bendX = padL - 18;
    ys.forEach((y, k) => {
      const lx = bendX - 6 - yCol[k] * yColW;
      const xEnd = Math.max(...p.holes.filter((q) => r1(q.y) === y).map((q) => X(q.x)));
      out += `<line x1="${padL}" y1="${Y(y)}" x2="${xEnd}" y2="${Y(y)}" stroke="rgba(170,185,215,.4)" stroke-dasharray="2 4"/>`;
      out += `<polyline class="dlead" points="${lx + 4},${ly[k]} ${bendX},${ly[k]} ${padL - 2},${Y(y)}" fill="none" stroke="${ink}" stroke-width=".8"/>`;
      out += text(lx, ly[k] + 4.5, fmt(y, 1), 'text-anchor="end"');
    });
    // sides: mark the front edge, x is measured from it
    if (p.key !== "door" && p.key !== "drawerFront") {
      const fx = p.mirror ? padL + w : padL;
      out += `<line x1="${fx}" y1="${padT}" x2="${fx}" y2="${padT + h}" stroke="${paper ? "#000" : "#38bdf8"}" stroke-width="${paper ? 8 : 4}"/>`;
      out += `<text class="dlab" x="${fx}" y="${padT + h + 15}" fill="#7dd3fc" font-size="12" font-weight="700" text-anchor="${p.mirror ? "end" : "start"}">${paper ? "◀ " : ""}${esc(paper ? t("dr.frontEdge").toLocaleUpperCase() : t("dr.frontEdge"))}${paper ? " ▶" : ""}</text>`;
    }
    // overall size: width below, height at the far left
    const by = padT + h + 24;
    out += `<line x1="${padL}" y1="${by}" x2="${padL + w}" y2="${by}" stroke="${ink}"/><line x1="${padL}" y1="${by - 4}" x2="${padL}" y2="${by + 4}" stroke="${ink}"/><line x1="${padL + w}" y1="${by - 4}" x2="${padL + w}" y2="${by + 4}" stroke="${ink}"/>`;
    out += `<text class="dlab" x="${padL + w / 2}" y="${by + 17}" fill="#e6ecf7" font-size="${FS}" text-anchor="middle">${fmt(p.w, 1)}</text>`;
    const hx = 16;
    out += `<line x1="${hx}" y1="${padT}" x2="${hx}" y2="${padT + h}" stroke="${ink}"/><line x1="${hx - 4}" y1="${padT}" x2="${hx + 4}" y2="${padT}" stroke="${ink}"/><line x1="${hx - 4}" y1="${padT + h}" x2="${hx + 4}" y2="${padT + h}" stroke="${ink}"/>`;
    out += `<text class="dlab" x="${hx - 6}" y="${padT + h / 2}" fill="#e6ecf7" font-size="${FS}" text-anchor="middle" transform="rotate(-90 ${hx - 6} ${padT + h / 2})">${fmt(p.h, 1)}</text>`;
    for (const hole of p.holes) {
      const r = Math.max(3.4, (hole.d / 2) * sc);
      if (hole.kind === "tip") {
        const [xa, xb] = [X(0), X(hole.depth)];
        out += `<rect x="${Math.min(xa, xb)}" y="${Y(hole.y) - r}" width="${Math.abs(xb - xa)}" height="${2 * r}" fill="${paper ? "#fff" : DRILL_COLORS.tip}" fill-opacity="${paper ? 1 : 0.55}" stroke="${paper ? "#000" : "#fff"}" stroke-dasharray="4 2"><title>${esc(holeName(hole))} ${esc(holeSize(hole))} · y ${fmt(hole.y, 1)}</title></rect>`;
        continue;
      }
      if (paper) out += printMark(hole.kind, X(hole.x), Y(hole.y), r);
      else out += `<circle cx="${X(hole.x)}" cy="${Y(hole.y)}" r="${r}" fill="${DRILL_COLORS[hole.kind]}" fill-opacity=".95" stroke="#fff" stroke-width=".9"><title>${esc(holeName(hole))} ${esc(holeSize(hole))} · x ${fmt(hole.x, 1)} · y ${fmt(hole.y, 1)}</title></circle>`;
    }
    const total = w + padL + padR;
    return `<svg class="drill-svg ${paper ? "paper" : "screen"}" viewBox="0 0 ${total} ${h + padT + padB}" style="--pw:${(total / 4.2).toFixed(1)}mm" role="img" aria-label="${esc(p.name)}">${out}</svg>`;
  }

  /** Hole table of a part: one row per kind with count and coordinates. */
  function drillTable(p) {
    const sort = (h) => `${h.kind}|${holeSize(h)}|${h.z ?? ""}`; // one row per kind and size
    const grooves = (p.grooves || []).map((g) => `<tr><td><i class="dot" style="background:${GROOVE_COLOR}"></i>${esc(t("dr.h.groove"))}</td><td>${fmt(g.w, 1)} × ${fmt(g.depth, 1)}</td><td class="num">1</td><td>x: ${fmt(g.x, 1)} – ${fmt(g.x + g.w, 1)}<br>y: ${fmt(g.y, 1)} – ${fmt(g.y + g.h, 1)}</td></tr>`).join("");
    const kinds = [...new Set(p.holes.map(sort))];
    return `<div class="table-wrap"><table class="drill-table"><thead><tr><th>${t("dr.hole")}</th><th>${t("info.size")}</th><th class="num">${t("f.qty")}</th><th>x / y (mm)</th></tr></thead><tbody>${kinds.map((k) => {
      const hs = p.holes.filter((h) => sort(h) === k);
      const kind = hs[0].kind;
      const xs = [...new Set(hs.map((h) => fmt(h.x, 1)))].join(" · ");
      const ys = [...new Set(hs.map((h) => fmt(h.y, 1)))];
      const yText = ys.length > 6 ? `${ys[0]} … ${ys[ys.length - 1]} (${ys.length})` : ys.join(" · ");
      return `<tr><td><i class="dot" style="background:${DRILL_COLORS[kind]}"></i>${printIcon(kind)}${esc(holeName(hs[0]))}${hs.some((h) => h.check) ? " ⚠" : ""}</td><td>${esc(holeSize(hs[0]))}</td><td class="num">${hs.length}</td><td>x: ${xs}<br>y: ${yText}${hs[0].z ? `<br>${esc(t("dr.axis", { z: fmt(hs[0].z, 1) }))}` : ""}</td></tr>`;
    }).join("")}${grooves}</tbody></table></div>`;
  }

  function renderDrill() {
    const el = $("#view-drill");
    if (!state.cabinets.length) {
      el.innerHTML = `<div class="glass-panel empty"><h2>${t("nav.drill")}</h2><p>${t("v3.empty")}</p></div>`;
      return;
    }
    const s = state.settings;
    const plans = drillPlans();
    const shown = plans.filter((x) => selOn(x.cab.id));
    const ddone = state.drillDone || {};
    const dkey = (x, p) => `${x.cab.id}|${p.key}|${p.copy || 1}`;
    const hingePreset = [100, 80].includes(num(s.hingeOffset, 100)) ? String(num(s.hingeOffset, 100)) : "custom";
    const anyHole = (kind) => shown.some((x) => x.plan.parts.some((p) => p.holes.some((h) => h.kind === kind)));
    const anyRunner = anyHole("runner");
    el.innerHTML = `
      <div class="glass-panel no-print">
        <div class="material-head"><h2>${t("nav.drill")}</h2>
          <span style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn" type="button" data-drill="print">${t("dr.print")}</button>
            <button class="btn primary" type="button" data-drill="dxf">${t("dr.dxf")}</button>
          </span></div>
        <div class="filter-bar" style="padding:0">
          ${furnPicker(plans.map((x) => ({ id: x.cab.id, name: x.name, thumb: miniThumb(x.cab) })))}
        </div>
        <form class="grid cols-4" id="drillForm" style="margin-top:14px">
          <label class="field">${t("dr.hingeOffset")}<select name="hingePreset"><option value="100" ${hingePreset === "100" ? "selected" : ""}>100 mm</option><option value="80" ${hingePreset === "80" ? "selected" : ""}>80 mm</option><option value="custom" ${hingePreset === "custom" ? "selected" : ""}>${t("dr.custom")}</option></select>${shown.some((x) => x.cab.hingeGrid && num(x.cab.doors) > 0) ? `<small class="muted">${t("dr.hingeGridHint")}</small>` : ""}</label>
          <label class="field" ${hingePreset === "custom" ? "" : "hidden"}>${t("dr.hingeOffsetMm")}<input name="hingeOffset" inputmode="decimal" value="${num(s.hingeOffset, 100)}"></label>
          <label class="field">${t("dr.boring")}<input name="hingeBoring" inputmode="decimal" value="${num(s.hingeBoring, 5)}"></label>
          <label class="field">${t("dr.joint")}<select name="joint">${["", ...Cutlist.JOINT_TYPES].map((v) => `<option value="${v}" ${(s.joint || "") === v ? "selected" : ""}>${t("dr.joint." + (v || "none"))}</option>`).join("")}</select></label>
          <label class="field">${t("dr.runnerHeight")} ⚠<input name="runnerHoleHeight" inputmode="decimal" value="${num(s.runnerHoleHeight, 33)}"></label>
        </form>
        <p class="legend-row">${Object.keys(DRILL_COLORS).map((k) => `<span><i class="dot" style="background:${DRILL_COLORS[k]}"></i>${esc(t("dr.h." + k))}</span>`).join("")}</p>
        <p class="hint">${t("dr.sources")}</p>
        ${s.joint ? `<p class="hint">${t(s.joint === "minifix" ? "dr.minifixHint" : "dr.jointHint")}</p>` : ""}
        ${anyHole("lift") ? `<p class="hint">${t("dr.liftHint")}</p>` : ""}
        ${shown.some((x) => Cutlist.pushToOpen(x.cab)) ? `<p class="hint">${t("dr.tipHint")}</p>` : ""}
        ${shown.some((x) => Cutlist.doorKind(x.cab) === "sliding") ? `<p class="hint">${t("dr.slideHint")}</p>` : ""}
        ${anyRunner ? `<p class="warn-box">${t("dr.runnerWarn")}</p>` : ""}
      </div>
      <div class="print-only"><h1>${esc(state.name)}: ${esc(t("nav.drill"))}</h1>
        <p>${new Date().toLocaleDateString(I18n.locale())} · cutlist v${AppVersion.VERSION}</p>
        <p class="legend-row">${Object.keys(DRILL_COLORS).map((k) => `<span>${printIcon(k)} ${esc(t("dr.h." + k))}</span>`).join("")}</p></div>
      ${shown.map((x) => `
        <div class="glass-panel drill-cab">
          <div class="cab-thumb">${cabinetSketch(x.cab)}</div>
          <h2>${(() => { const ps = x.plan.parts; const ok = ps.length > 0 && ps.every((p) => ddone[dkey(x, p)]); return statBtn(ok, `data-dall="${esc(x.cab.id)}"`) + ` <span class="muted small">${ps.filter((p) => ddone[dkey(x, p)]).length}/${ps.length}</span> `; })()}${esc(x.name)} <span class="muted" style="font-size:13px;font-weight:400">${esc(cabType(x.cab.type))} · ${fmt(x.cab.width)} × ${fmt(Cutlist.cabinetHeights(x.cab).carcass)} × ${fmt(x.cab.depth)} mm</span></h2>
          ${x.plan.parts.length ? `<div class="drill-grid">${x.plan.parts.map((p) => `
            <div class="drill-card">
              <header><b>${statBtn(Boolean(ddone[dkey(x, p)]), `data-dpart="${esc(dkey(x, p))}"`)} ${p.label ? `<span class="pill" style="background:#334155">${esc(p.label.split("-").join("-"))}</span> ` : ""}${esc(t("pn." + p.key))}${p.copy ? ` ${p.copy}` : ""}</b><span class="muted">${fmt(p.h, 1)} × ${fmt(p.w, 1)} · ${t("dr.inside")}</span></header>
              ${drillSvg(p)}
              ${drillSvg(p, true)}
              ${drillTable(p)}
            </div>`).join("")}</div>` : `<p class="muted">${t("dr.noHoles")}</p>`}
        </div>`).join("")}`;

    bindFurnPicker(el, plans.map((x) => x.cab.id));
    el.querySelectorAll("[data-dpart]").forEach((b) => b.addEventListener("click", () => {
      state.drillDone = { ...(state.drillDone || {}) };
      if (state.drillDone[b.dataset.dpart]) delete state.drillDone[b.dataset.dpart]; else state.drillDone[b.dataset.dpart] = true;
      commit();
    }));
    el.querySelectorAll("[data-dall]").forEach((b) => b.addEventListener("click", () => {
      const x = plans.find((q) => q.cab.id === b.dataset.dall);
      const keys = x.plan.parts.map((p) => dkey(x, p));
      const all = keys.every((k) => ddone[k]);
      state.drillDone = { ...(state.drillDone || {}) };
      for (const k of keys) { if (all) delete state.drillDone[k]; else state.drillDone[k] = true; }
      commit();
    }));
    $("#drillForm", el).addEventListener("change", (e) => {
      const { name, value } = e.target;
      if (name === "hingePreset") {
        // custom keeps a typed value; switching to custom from a preset starts at 90 mm
        const cur = num(state.settings.hingeOffset, 100);
        state.settings.hingeOffset = value === "custom" ? ([100, 80].includes(cur) ? 90 : cur) : Number(value);
      } else if (name === "joint") state.settings.joint = value;
      else state.settings[name] = Math.max(0, num(value));
      commit();
    });
    el.querySelector('[data-drill="print"]').addEventListener("click", () => printMode("drill"));
    el.querySelector('[data-drill="dxf"]').addEventListener("click", () => {
      const dxf = Cutlist.drillDxf(shown.map((x) => ({ name: x.name, plan: x.plan })));
      download(`${slug(state.name)}-drilling-mm.dxf`, dxf, "application/dxf");
    });
  }

  function renderHardware() {
    const el = $("#view-hardware");
    if (!state.cabinets.length) {
      el.innerHTML = `<div class="glass-panel empty">${t("hw.empty")}</div>`;
      return;
    }
    const rows = state.cabinets.map((c) => ({ c, hw: Cutlist.cabinetHardware(c, state.settings, state.materials) }));
    const sum = (f) => rows.reduce((s, r) => s + f(r.hw), 0);
    const legGroups = {};
    for (const { hw } of rows) if (hw.legs) {
      const k = legLabel(hw) + (hw.legLoad ? " · " + t("hw.loadNote", { kg: fmt(hw.legLoad) }) : "");
      legGroups[k] = (legGroups[k] || 0) + hw.legs;
    }
    const barGroups = {};
    for (const { hw } of rows) if (hw.handleType === "bar" && hw.handles) barGroups[hw.handleSpacing] = (barGroups[hw.handleSpacing] || 0) + hw.handles;
    const totals = [
      ...Object.entries(legGroups).map(([k, n]) => [t("hw.legs"), n, k]),
      ...rows.filter(({ hw }) => hw.plinthLength).map(({ c, hw }) => [t("pn.plinth"), 1, `${c.name} · ${fmt(hw.plinthLength)} mm`]),
      [t("hw.hinges"), sum((h) => h.hinges - h.hingesUnsprung), "Ø35 mm"],
      [t("hw.hinges"), sum((h) => h.hingesUnsprung), `Ø35 mm · ${t("hw.unsprung")}`],
      [t("hw.hingesHalf"), sum((h) => h.hingesHalf), t("hw.hingesHalfNote")],
      [t("hw.hingesInset"), sum((h) => h.hingesInset), t("hw.hingesInsetNote")],
      ...rows.filter(({ hw }) => hw.slidingSets).map(({ c, hw }) => [t("hw.sliding"), 1, `${c.name} · ${t("hw.slidingNote", { n: hw.slidingDoors, l: fmt(hw.slidingTrack) })}`]),
      ...rows.filter(({ hw }) => hw.lifts).map(({ c, hw }) => [t("hw.lifts"), 1, `${c.name} · ${t("hw.liftNote", { set: hw.liftSet || "⚠", kg: fmt(hw.liftKg, 1), f: fmt(hw.liftFactor) })}`]),
      [t("hw.tipOnShort"), sum((h) => h.tipOnShort), "Blum 956.1004 · Ø10 × 50 mm"],
      [t("hw.tipOnLong"), sum((h) => h.tipOnLong), "Blum 956A1004 · Ø10 × 76 mm"],
      [t("hw.tipOnPlates"), sum((h) => h.tipOnPlates), "Blum 956A1201 / 956A1501"],
      [t("hw.tipOnDrawers"), sum((h) => h.tipOnDrawers), t("hw.tipOnDrawersNote")],
      ...rows.filter(({ hw }) => hw.rails).map(({ c, hw }) => [t("hw.rails"), hw.rails, `${c.name} · ${t("hw.railNote", { l: fmt(hw.railLength) })}`]),
      ...rows.filter(({ hw }) => hw.tableLegs || hw.tableFrames).map(({ c, hw }) => [hw.tableFrames ? t("hw.frames") : t("hw.tableLegs"), hw.tableFrames || hw.tableLegs, `${c.name} · ${t("leg." + hw.tableLegType)} · ~${fmt(num(c.height) - thickOf(Cutlist.cabinetRoles(c).materials.front))} mm`]),
      ...rows.filter(({ hw }) => hw.bedFittings).flatMap(({ c, hw }) => [
        [t("hw.bedFittings"), hw.bedFittings, c.name],
        [t("hw.bedFeet"), hw.bedFeet, `${c.name} · ${fmt(hw.bedFootHeight)} mm`],
        [t("hw.casters"), hw.casters, c.name],
        [t("hw.bedLift"), hw.bedLifts, c.name],
        [t("hw.slatBase"), hw.slatBases, `${c.name} · ${fmt(hw.slatBaseW)} × ${fmt(hw.slatBaseL)} mm`],
      ]),
      ...Object.entries(barGroups).map(([sp, n]) => [t("hw.handles"), n, t("hw.barNote", { s: sp })]),
      [t("hw.knobs"), sum((h) => (h.handleType === "knob" ? h.handles : 0)), ""],
      [t("hw.holes"), sum((h) => h.handleHoles), "Ø5 mm"],
      ...runnerGroups(rows),
      [t("hw.pins"), sum((h) => h.shelfPins), "Ø5 mm"],
      [t("dr.joint." + (state.settings.joint || "none")), sum((h) => h.connectors), t("dr.joint")],
    ].filter((r) => r[1] > 0);
    el.innerHTML = `
      <div class="glass-panel">
        <h2>${t("hw.title")}</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>${t("hw.item")}</th><th class="num">${t("hw.count")}</th><th>${t("hw.notes")}</th></tr></thead>
          <tbody>${totals.map(([a, n, note]) => `<tr><td>${esc(a)}</td><td class="num">${n}</td><td class="muted">${esc(note)}</td></tr>`).join("")}</tbody>
        </table></div>
        <p class="hint">${t("hw.hingeHint")}</p>
        <p class="hint">${t("hw.legHint")}</p>
        <p class="hint">${t("hw.drillHint")}</p>
      </div>
      <div class="glass-panel">
        <h2>${t("hw.perCabinet")}</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>${t("hw.cabinet")}</th><th class="num">${t("hw.legs")}</th><th class="num">${t("hw.hinges")}</th><th>${t("cab.handle")}</th><th class="num">${t("hw.holes")}</th><th class="num">${t("hw.runners")}</th><th class="num">${t("hw.pins")}</th></tr></thead>
          <tbody>${rows.map(({ c, hw }) => `<tr><td>${esc(c.name)}</td><td class="num">${hw.legs}</td><td class="num">${hw.hinges}</td><td>${hw.handles ? hw.handles + " × " + esc(t("cab.handle." + hw.handleType)) + (hw.handleSpacing ? " " + hw.handleSpacing + " mm" : "") : "–"}</td><td class="num">${hw.handleHoles}</td><td class="num">${hw.runnerPairs}</td><td class="num">${hw.shelfPins}</td></tr>`).join("")}</tbody>
        </table></div>
      </div>`;
  }

  function render() {
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + view));
    $("#appVersion").textContent = `v${AppVersion.VERSION}`;
    document.body.dataset.page = view; // not data-view: that one marks navigation buttons
    undoButtons();
    const inTabs = Boolean(document.querySelector(`.tab-btn[data-view="${view}"]`));
    document.querySelectorAll(".nav-btn, .tab-btn").forEach((b) => {
      // a page without its own tab lights up "Menu"
      if (b.dataset.view === view || (b.id === "tabMenu" && !inTabs)) b.setAttribute("aria-current", b.dataset.view ? "page" : "true");
      else b.removeAttribute("aria-current");
    });
    $("#viewTitle").textContent = viewTitle(view);
    $("#projectName").textContent = projectLabel(state.name);
    document.title = `${viewTitle(view)} · ${$("#projectName").textContent} · cutlist`;

    const plan = computePlan();
    const sheets = plan.byMaterial.reduce((s, g) => s + (g.result ? g.result.sheetCount : 0), 0);
    $("#badge-plan").textContent = sheets ? t("plan.badgeSheets", { n: sheets }) : "";
    $("#badge-parts").textContent = plan.parts.length || "";
    $("#badge-kitchen").textContent = state.cabinets.length || "";
    const em = edgeTotals(plan.parts).meters;
    $("#badge-edging").textContent = em ? `${fmt(em)} m` : "";

    ({ plan: renderPlan, parts: renderParts, kitchen: renderKitchen, materials: renderMaterials, edging: renderEdging, projects: renderProjects, hardware: renderHardware, view3d: renderView3d, drill: renderDrill, layout: renderLayout })[view]();
    if (view !== "view3d") disposeViewer();
  }

  // ------------------------------------------------------------------ events

  document.addEventListener("click", (e) => {
    const nav = e.target.closest("[data-view]");
    if (nav) return go(nav.dataset.view);
    const act = e.target.closest("[data-action]");
    if (!act) return;
    const a = act.dataset.action;
    if (a === "undo" || a === "redo") undo(a === "redo");
    else if (a === "import-parts") importParts();
    else if (a === "add-part") partDialog();
    else if (a === "add-cabinet") cabinetDialog(null, furnFilter ? Cutlist.CATEGORIES[furnFilter][0] : "base");
    else if (a === "export") exportDialog();
    else if (a === "help") helpDialog();
    else if (a === "whatsnew") whatsNewDialog();
    else if (a === "demo") {
      const load = () => { state = demoState(); commit(); toast(t("demo.loaded")); };
      if (state.parts.length || state.cabinets.length) {
        openModal({ title: t("demo.replaceTitle"), body: `<p>${t("demo.replaceBody")}</p>`, submitLabel: t("btn.loadDemoShort"), onSubmit: load });
      } else load();
    }
  });

  $("#collapseBtn").addEventListener("click", () => setCollapsed(!app.classList.contains("collapsed")));
  for (const id of ["#menuBtn", "#tabMenu"]) $(id).addEventListener("click", () => setDrawer(!app.classList.contains("drawer-open")));
  $("#scrim").addEventListener("click", () => setDrawer(false));
  window.addEventListener("hashchange", () => (Share.isShared(location.hash) ? openShared() : go(location.hash.slice(1))));

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (modalStack.length) modalStack[modalStack.length - 1]();
      else setDrawer(false);
      return;
    }
    // in a text field Ctrl+Z belongs to the typing
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName) && !/^(checkbox|color|radio)$/.test(document.activeElement.type);
    if (!modalStack.length && !typing && (e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key)) {
      e.preventDefault();
      undo(e.key.toLowerCase() === "y" || e.shiftKey);
      return;
    }
    if (modalStack.length || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) return;
    const views = VIEWS;
    if (e.key === "n" || e.key === "N") { e.preventDefault(); partDialog(); }
    else if (e.key === "k" || e.key === "K") { e.preventDefault(); cabinetDialog(); }
    else if (e.key === "?") helpDialog();
    else if (e.key === "[") isMobile() ? setDrawer(!app.classList.contains("drawer-open")) : setCollapsed(!app.classList.contains("collapsed"));
    else if (/^[1-9]$/.test(e.key) && Number(e.key) <= views.length) go(views[Number(e.key) - 1]);
  });

  /** Static texts in index.html: data-i18n (text), data-i18n-title, data-i18n-aria. */
  function applyStatic() {
    document.documentElement.lang = I18n.lang();
    document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
    document.querySelectorAll("[data-i18n-title]").forEach((el) => { el.title = t(el.dataset.i18nTitle); });
    document.querySelectorAll("[data-i18n-aria]").forEach((el) => { el.setAttribute("aria-label", t(el.dataset.i18nAria)); });
    document.querySelectorAll("[data-lang]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === I18n.lang())));
    $("#saveState").textContent = t("foot.autosaved");
    setCollapsed(app.classList.contains("collapsed"));
  }

  function setLanguage(lang) {
    I18n.setLang(lang);
    try { localStorage.setItem(STORE_LANG, I18n.lang()); } catch { /* ignore */ }
    planCache = { key: "", result: null };
    applyStatic();
    render();
  }

  document.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => setLanguage(b.dataset.lang)));

  setCollapsed(localStorage.getItem(STORE_SIDEBAR) === "1");
  I18n.setLang(I18n.detect(localStorage.getItem(STORE_LANG), navigator.languages || [navigator.language]));
  applyStatic();
  const sharedHash = Share.isShared(location.hash) ? location.hash : "";
  render();
  if (sharedHash) { history.replaceState(null, "", sharedHash); openShared(); }
})();
