/*
 * cutlist 3D viewer: builds the kitchen from cabinet data with real panel
 * thicknesses, soft studio lighting and shadows. Orbit / zoom / pan, door and
 * drawer opening animation, x-ray, dimension labels, camera presets,
 * auto-rotate, screenshot and fullscreen. Loaded on demand (three.js bundle).
 */
import * as THREE from "./vendor/three-bundle.js";

const MM = 0.001; // scene units are metres
const WALL_BOTTOM = 1450; // assumption: wall units hang 1450 mm above the floor
const DOOR_OPEN = THREE.MathUtils.degToRad(100);

/** Procedural wood grain texture (canvas), tinted per board. */
const TILE_W = 700; // mm across the grain covered by one texture tile
const TILE_L = 1800; // mm along the grain

/** Wood look, grain along v. Tiles without a seam: every line is periodic along the grain and wraps across. */
function floorTexture(base, line) {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  g.fillStyle = line;
  g.fillRect(0, 0, S, 3);
  g.fillRect(0, 0, 3, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function woodTexture(base) {
  const W = 1024;
  const H = 2048;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  let seed = 7; // fixed seed: the same board looks the same every time
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const TAU = Math.PI * 2;
  const stroke = (pts, color, lw) => {
    g.strokeStyle = color;
    g.lineWidth = lw;
    for (const dx of [-W, 0, W]) {
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x + dx, y) : g.moveTo(x + dx, y)));
      g.stroke();
    }
  };
  const along = (x0, amp, k, ph) => {
    const pts = [];
    for (let y = -16; y <= H + 16; y += 16) pts.push([x0 + Math.sin((y / H) * TAU * k + ph) * amp + Math.sin((y / H) * TAU * (k + 2) + ph * 2) * amp * 0.3, y]);
    return pts;
  };
  // soft light and dark bands
  for (let i = 0; i < 26; i++) stroke(along(rnd() * W, 14, 1, rnd() * TAU), i % 3 ? `rgba(110,65,25,${0.05 + rnd() * 0.07})` : "rgba(255,245,225,.10)", 14 + rnd() * 34);
  // clear growth lines
  for (let i = 0; i < 95; i++) stroke(along(rnd() * W, 5 + rnd() * 6, 1 + Math.floor(rnd() * 2), rnd() * TAU), `rgba(92,52,20,${0.2 + rnd() * 0.32})`, 1 + rnd() * 2.6);
  // cathedral arches: nested, pointing along the grain
  for (const [cx, cy] of [[W * 0.3, H * 0.34], [W * 0.78, H * 0.72]]) {
    for (let r = 0; r < 9; r++) {
      const hw = 12 + r * 13;
      const hl = 150 + r * 62;
      const pts = [];
      for (let u = -1; u <= 1.001; u += 0.05) pts.push([cx + u * hw, cy - hl * (1 - u * u) + hl * 0.45]);
      stroke(pts, `rgba(92,52,20,${0.46 - r * 0.025})`, 2.6);
    }
  }
  // short pores
  for (let i = 0; i < 900; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    stroke([[x, y], [x + rnd() * 2 - 1, y + 14 + rnd() * 34]], `rgba(70,38,14,${0.16 + rnd() * 0.2})`, 1.1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Texture coordinates in mm, so the grain has one scale on every panel; alongX: grain horizontal on the upright faces. */
function grainUv(geo, w, h, d, alongX, shift, lift = 0) {
  const uv = geo.attributes.uv;
  // BoxGeometry faces: +x -x (u = z, v = y), +y -y (u = x, v = z), +z -z (u = x, v = y)
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = dims[f];
    const lying = f === 2 || f === 3;
    const swap = lying ? d < 4 * w : alongX; // lying boards run along x, except long rails along z
    for (let k = f * 4; k < f * 4 + 4; k++) {
      const u = uv.getX(k) * su;
      const v = uv.getY(k) * sv + (lying ? 0 : lift);
      uv.setXY(k, (swap ? v : u) / TILE_W + shift, (swap ? u : v) / TILE_L + shift * 1.7);
    }
  }
}

/** Look of a board from its colour or name: white, wood décor, MDF, HDF, worktop. */
function boardLook(board) {
  const name = String((board && board.name) || "").toLowerCase();
  // an explicit colour wins; grained boards get the wood texture tinted with it
  if (board && board.color) return { color: board.color, wood: Boolean(board.grain) };
  if (/worktop|munkalap|blat|arbeitsplatte/.test(name)) return { color: "#8a6a4a", wood: true };
  if (/hdf/.test(name)) return { color: "#d8d0c2", wood: false };
  if (/mdf/.test(name)) return { color: "#e6e1d8", wood: false };
  if (/fa|wood|oak|tölgy|bükk|decor|dekor|holz|lemn|nyír|birch|plywood|placaj|multiplex/.test(name)) return { color: "#c49a6c", wood: true };
  return { color: "#f2f0eb", wood: false };
}

export function createViewer(container, kitchen, opts = {}) {
  const t = opts.t || ((k) => k);
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#0f1424");
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new THREE.RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 100);
  const controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.minDistance = 0.4;
  controls.maxDistance = 20;

  // lights: warm key with soft shadows, cool fill, rim
  const key = new THREE.DirectionalLight("#fff4e6", 2.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.radius = 4;
  scene.add(key);
  scene.add(new THREE.HemisphereLight("#cfe3ff", "#3a2f28", 0.55));
  const rim = new THREE.DirectionalLight("#9fc3ff", 0.6);
  scene.add(rim);

  // floor + subtle grid
  // the 0.5 m grid is part of the floor pattern: separate lines were drawn as dark bands by some graphics drivers
  const floorMap = floorTexture("#0d1120", "#151d31");
  floorMap.repeat.set(48, 48);
  floorMap.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const floor = new THREE.Mesh(new THREE.CircleGeometry(12, 64), new THREE.MeshStandardMaterial({ map: floorMap, roughness: 1, envMapIntensity: 0.25 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const root = new THREE.Group();
  scene.add(root);
  const animated = []; // { kind: "door"|"drawer", obj, target, open }
  const labels = new THREE.Group();
  scene.add(labels);
  const cabinetGroups = [];

  const matCache = new Map();
  function material(board, role) {
    const key = (board && board.id) + "|" + role;
    if (matCache.has(key)) return matCache.get(key);
    const look = boardLook(board);
    const m = new THREE.MeshStandardMaterial({
      color: look.wood ? "#ffffff" : look.color,
      map: look.wood ? woodTexture(look.color) : null,
      roughness: role.startsWith("front") ? 0.45 : 0.62,
      metalness: 0,
      transparent: true,
      opacity: 1,
    });
    // "-h": long side horizontal, the grain runs along the length as in the cutting plan
    m.userData.alongX = role.endsWith("-h");
    m.userData.look = { color: look.color, name: (board && (board.label || board.name)) || "" }; // for the 3D export
    matCache.set(key, m);
    return m;
  }
  const steel = new THREE.MeshStandardMaterial({ color: "#c9ced6", metalness: 1, roughness: 0.28 });
  const legMat = new THREE.MeshStandardMaterial({ color: "#2a2d33", metalness: 0.6, roughness: 0.45 });
  const drawerSteel = new THREE.MeshStandardMaterial({ color: "#9aa1ab", metalness: 0.8, roughness: 0.35, transparent: true });

  /** Box from a min corner and size in mm, added to a parent. */
  let panelNo = 0;
  const tagged = []; // panels that carry a cut-plan label (exploded view)
  function box(parent, x, y, z, w, h, d, mat, tag, flow) {
    if (w <= 0 || h <= 0 || d <= 0) return null;
    const geo = new THREE.BoxGeometry(w * MM, h * MM, d * MM);
    // every panel starts elsewhere in the pattern: panels are not cut as one matching strip
    // continuous grain: one shared place in the pattern, continued by the height of the panel
    if (mat.map) grainUv(geo, w, h, d, Boolean(mat.userData.alongX), flow ? flow.shift : ((panelNo++) * 0.381966) % 1, flow ? flow.lift : 0);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((x + w / 2) * MM, (y + h / 2) * MM, (z + d / 2) * MM);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    if (tag) { mesh.userData.tag = tag; tagged.push(mesh); }
    return mesh;
  }

  /** Door handle centre: distance along the door height and from the opening edge. */
  function handlePos(cab, doorH) {
    const sp = cab.handleType === "bar" ? cab.handleSpacing : 0;
    const top = Number.isFinite(cab.handleTop) ? cab.handleTop : 60;
    const side = Number.isFinite(cab.handleSide) ? cab.handleSide : 35;
    const vertical = cab.handleOrient !== "h";
    return { vertical, along: Math.min(doorH - 10, vertical ? top + sp / 2 : top), across: vertical ? side : side + sp / 2 };
  }

  /** Bar handle (2 posts) or knob, centred at (x, y) on a front of thickness tf. */
  function handle(parent, type, spacing, x, y, z, vertical) {
    if (type !== "knob" && type !== "bar") return;
    // one group per handle, so the 3D export has one part for it
    const hg = new THREE.Group();
    hg.position.set(x * MM, y * MM, z * MM);
    hg.userData.part = "handle";
    parent.add(hg);
    if (type === "knob") {
      const k = new THREE.Mesh(new THREE.SphereGeometry(0.014, 24, 16), steel);
      k.position.set(0, 0, 22 * MM);
      k.castShadow = true;
      hg.add(k);
      return;
    }
    const len = spacing + 30;
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, len * MM, 16), steel);
    if (!vertical) bar.rotation.z = Math.PI / 2;
    bar.position.set(0, 0, 30 * MM);
    bar.castShadow = true;
    hg.add(bar);
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.03, 12), steel);
      post.rotation.x = Math.PI / 2;
      const off = (s * spacing) / 2;
      post.position.set((vertical ? 0 : off) * MM, (vertical ? off : 0) * MM, 15 * MM);
      hg.add(post);
    }
  }

  function label(text, x, y, z, group = labels, scale = 0.07) {
    const c = document.createElement("canvas");
    const g = c.getContext("2d");
    g.font = "600 44px system-ui, sans-serif";
    const w = Math.ceil(g.measureText(text).width) + 36;
    c.width = w;
    c.height = 72;
    g.font = "600 44px system-ui, sans-serif";
    g.fillStyle = "rgba(11,16,32,.78)";
    g.beginPath();
    g.roundRect(0, 0, w, 72, 18);
    g.fill();
    g.fillStyle = "#e8eef7";
    g.textBaseline = "middle";
    g.fillText(text, 18, 38);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sp.scale.set((w / 72) * scale, scale, 1);
    sp.position.set(x * MM, y * MM, z * MM);
    sp.renderOrder = 10;
    group.add(sp);
    return sp;
  }

  /** One cabinet; origin = left-back-floor corner, front faces +z. */
  function buildCabinet(cab, x0, y0, z0 = 0, rotDeg = 0) {
    if (cab.category === "tables") return buildTable(cab, x0, z0);
    if (cab.type === "bed") return buildBed(cab, x0, z0);
    const g = new THREE.Group();
    g.position.set(x0 * MM, y0 * MM, z0 * MM);
    g.rotation.y = THREE.MathUtils.degToRad(rotDeg);
    g.updateMatrixWorld(true);
    g.userData.cabinet = cab;
    const { width: W, depth: D, height: H, legs: L } = cab;
    const th = cab.thick;
    const m = (role) => material(cab.boards[role.replace("-h", "")], role);
    const yb = L; // carcass bottom
    const sliding = cab.doorType === "sliding"; // its guide sits under the front 46 mm of the bottom
    // legs
    if (L > 0) {
      const perSide = Math.max(2, Math.ceil((cab.legCount || (W > 800 ? 6 : 4)) / 2));
      const xs = Array.from({ length: perSide }, (_, k) => 50 + ((W - 100) * k) / (perSide - 1));
      for (const lx of xs) for (const lz of [60, D - (sliding ? 90 : 60)]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.02, L * MM, 18), legMat);
        leg.position.set(lx * MM, (L / 2) * MM, (lz - D) * MM);
        leg.castShadow = true;
        leg.userData.part = "foot";
        g.add(leg);
      }
    }
    if (cab.plinth > 0 && L > 0) box(g, 0, 0, sliding ? -68 : -60, W, Math.min(cab.plinth, L), 16, m("front-h"), { key: "plinth", copy: 1, dir: [0, -0.6, 1], label: ((cab.labels || {}).plinth || [])[0] || "" });
    const zb = -D; // back face
    const lab = cab.labels || {};
    const tag = (key, copy, dir) => ({ key, copy, dir, label: (lab[key] || [])[copy - 1] || "" });
    const sameSides = cab.sameSides !== false;
    box(g, 0, yb, zb, th.sideL, H, D, m("sideL"), tag(sameSides ? "side" : "sideL", 1, [-1, 0, 0]));
    box(g, W - th.sideR, yb, zb, th.sideR, H, D, m("sideR"), tag(sameSides ? "side" : "sideR", sameSides ? 2 : 1, [1, 0, 0]));
    const iw = W - th.sideL - th.sideR;
    box(g, th.sideL, yb, zb, iw, th.bottom, D, m("bottom"), tag("bottom", 1, [0, -1, 0]));
    if (cab.floor) {
      box(g, th.sideL, yb + H - th.top, -100, iw, th.top, 100, m("top"), tag("topRail", 1, [0, 1, 0.6]));
      box(g, th.sideL, yb + H - th.top, zb, iw, th.top, 100, m("top"), tag("topRail", 2, [0, 1, -0.6]));
    } else {
      box(g, th.sideL, yb + H - th.top, zb, iw, th.top, D, m("top"), tag("top", 1, [0, 1, 0]));
    }
    const loose = cab.shelves;
    // shelves and dividers end at the back panel; shelves start behind the front edge (or an inset door)
    const zi = -cab.back.usable;
    const shelfD = cab.back.usable - cab.shelfFront;
    const fl = cab.front; // doors and drawers from the shared front layout
    const zLow = H - fl.doorZoneBottom; // door part of the carcass, from its bottom
    const zHigh = H - fl.doorZoneTop;
    // the divider between doors and drawers is the fixed shelf of a tall unit
    if (fl.split) box(g, th.sideL, yb + H - fl.divider - th.shelf / 2, zi, iw, th.shelf, shelfD, m("shelf"), tag("fixedShelf", 1, [0, 0, 1.2]));
    const { dividers, bays } = globalThis.Cutlist.compartments(cab, th.sideL, th.sideR, th.bottom);
    const span = globalThis.Cutlist.dividerSpan(fl, H, th.top, th.bottom, th.shelf);
    dividers.forEach((x, k) => box(g, x, yb + H - span.bottom, zi, th.bottom, span.bottom - span.top, cab.back.usable, m("bottom"), tag("divider", k + 1, [0, 0, 0.8])));
    const shelves = loose + ((cab.type === "tall" && !fl.split) || cab.type === "wardrobe" ? 1 : 0);
    let looseNo = 0;
    let fixedNo = fl.split ? 1 : 0;
    for (const bay of bays) for (let i = 1; i <= shelves; i++) {
      // wardrobe: hat shelf 350 mm below the top, loose shelves spread below it
      const ys = cab.type === "wardrobe" ? (i === shelves ? yb + zHigh - 350 : yb + zLow + ((zHigh - zLow - 350) * i) / shelves) : yb + zLow + ((zHigh - zLow) * i) / (shelves + 1);
      const fixed = (cab.type === "tall" && !fl.split && i === Math.ceil(shelves / 2)) || (cab.type === "wardrobe" && i === shelves);
      if (!fixed) looseNo += 1;
      if (fixed) fixedNo += 1;
      box(g, bay.x + 1, ys, zi, bay.w - 2, th.shelf, shelfD, m("shelf"), fixed ? tag("fixedShelf", fixedNo, [0, 0, 1.2]) : tag("shelf", looseNo, [0, 0, 1.2]));
    }
    const gr = cab.back;
    if (gr.groove) box(g, th.sideL - gr.depth + 1, yb + th.bottom - gr.depth + 1, zb + gr.inset, iw + 2 * gr.depth - 2, H - th.top - th.bottom + 2 * gr.depth - 2, th.back, m("back"), tag("back", 1, [0, 0, -1]));
    else box(g, 2, yb + 2, zb - th.back, W - 4, H - 4, th.back, m("back"), tag("back", 1, [0, 0, -1]));
    if (cab.type === "wardrobe" && cab.rails > 0) {
      const wide = bays.reduce((a, b) => (b.w > a.w ? b : a));
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.0125, (wide.w - 2) * MM, 20), steel);
      rod.rotation.z = Math.PI / 2;
      rod.position.set((wide.x + wide.w / 2) * MM, (yb + zHigh - 350 - 60) * MM, (-D / 2) * MM);
      rod.castShadow = true;
      rod.userData.part = "rod";
      g.add(rod);
    }

    const gap = cab.gap;
    const tf = th.front;
    // corner units: one door on the open part; blind corner gets a plain panel behind the next run
    const corner = cab.type === "cornerL" || cab.type === "cornerBlind";
    const blind = cab.type === "cornerBlind" ? cab.blind || D + 40 : cab.type === "cornerL" ? D : 0;
    if (cab.type === "cornerBlind") box(g, W - blind + gap / 2, yb + gap / 2, 1, blind - gap, H - gap, tf, m("body"));
    const fronts = corner ? [{ x: gap / 2, y: fl.doorTop, w: W - blind - gap, h: fl.doorH, z: 0 }] : cab.fronts;
    const nDoors = fronts.length;
    if (nDoors > 0) {
      for (let i = 0; i < nDoors; i++) {
        const { x: xd, w: dw, h: dh } = fronts[i];
        const doorTop = yb + H - fronts[i].y;
        const z = fronts[i].z || 1;
        const pivot = new THREE.Group();
        g.add(pivot);
        if (sliding) {
          box(pivot, xd, doorTop - dh, z, dw, dh, tf, m("front"), tag("door", i + 1, [0, 0, 1 + (fronts[i].front ? 0.5 : 0)]));
          // the front door slides over its left neighbour
          if (fronts[i].front) animated.push({ kind: "drawer", axis: "x", obj: pivot, target: (fronts[i - 1].x - xd) * MM, value: 0 });
          continue;
        }
        if (cab.doorType === "lift") {
          pivot.position.set(xd * MM, doorTop * MM, 0);
          box(pivot, 0, -dh, z, dw, dh, tf, m("front"), tag("door", i + 1, [0, 0, 1]));
          handle(pivot, cab.handleType, cab.handleSpacing, dw / 2, -dh + Math.max(15, cab.handleTop), z + tf, false);
          animated.push({ kind: "lift", obj: pivot, target: -DOOR_OPEN, value: 0 });
          continue;
        }
        const left = corner || globalThis.Cutlist.hingeLeft(i, nDoors);
        pivot.position.set((left ? xd : xd + dw) * MM, 0, 0);
        box(pivot, left ? 0 : -dw, doorTop - dh, z, dw, dh, tf, m("front"), tag("door", i + 1, [0, 0, 1]));
        // handle centre from the first hole (from top; wall units from bottom) and the side distance
        const hp = handlePos(cab, dh);
        const hy = cab.type === "wall" ? doorTop - dh + hp.along : doorTop - hp.along;
        const hx = hp.across;
        handle(pivot, cab.handleType, cab.handleSpacing, left ? dw - hx : -dw + hx, hy, z + tf, hp.vertical);
        animated.push({ kind: "door", obj: pivot, target: left ? -DOOR_OPEN : DOOR_OPEN, value: 0 });
      }
    }
    if (cab.drawers > 0) {
      const fh = fl.drawerH;
      const nl = Math.min(cab.nl || D - 10, cab.back.usable - 10);
      const flowShift = cab.drawerFlow && cab.drawerGrain === "v" && cab.drawers > 1 ? ((panelNo++) * 0.381966) % 1 : null;
      for (let i = 0; i < cab.drawers; i++) {
        const dg = new THREE.Group();
        g.add(dg);
        const yf = yb + H - fl.drawerTop - fh - i * (fh + gap);
        box(dg, gap / 2, yf, 1, W - gap, fh, tf, m(cab.drawerGrain === "v" ? "front" : "front-h"), tag("drawerFront", cab.drawers - i, [0, 0, 1]), flowShift === null ? null : { shift: flowShift, lift: yf });
        // same holes as the drilling plan (y from the top edge of the front)
        const dh = globalThis.Cutlist && globalThis.Cutlist.drawerHandleHoles
          ? globalThis.Cutlist.drawerHandleHoles(cab, W - gap, fh, cab.handleFromTop ?? 60)
          : { vertical: false, holes: [{ x: (W - gap) / 2, y: 45 }] };
        if (dh.holes.length) {
          const mx = dh.holes.reduce((a, q) => a + q.x, 0) / dh.holes.length;
          const my = dh.holes.reduce((a, q) => a + q.y, 0) / dh.holes.length;
          handle(dg, cab.handleType, cab.handleSpacing, gap / 2 + mx, yf + fh - my, 1 + tf, dh.vertical);
        }
        // drawer box: steel sides + board bottom/back
        const bh = Math.max(60, Math.min(fh - 40, 200));
        for (const xs of [th.sideL + 6, W - th.sideR - 22]) {
          const ds = box(dg, xs, yf + 15, -nl, 16, bh, nl, drawerSteel);
          if (ds) ds.userData.part = "drawerSide";
        }
        box(dg, th.sideL + 22, yf + 15, -nl, iw - 44, 16, nl, m("drawer"), tag("drawerBottom", cab.drawers - i, [0, -0.4, 0.8]));
        box(dg, th.sideL + 22, yf + 15, -nl, iw - 44, bh - 10, 16, m("drawer"), tag("drawerBack", cab.drawers - i, [0, 0.4, -0.8]));
        animated.push({ kind: "drawer", obj: dg, target: nl * 0.85 * MM, value: 0, delay: i * 0.08 });
      }
    }
    if (cab.worktop) box(g, 0, yb + H, zb, W, th.worktop, D + 40, m("worktop"), tag("worktop", 1, [0, 1.6, 0]));
    root.add(g);
    cabinetGroups.push(g);
    // label above the cabinet centre, in world space (the group may be rotated)
    const lp = g.localToWorld(new THREE.Vector3((W / 2) * MM, (L + H + (cab.worktop ? th.worktop : 0) + 90) * MM, 0.04));
    label(`${cab.name} · ${Math.round(W)}`, lp.x / MM, lp.y / MM, lp.z / MM);
    if (cab.type === "cornerL") cornerLeg(g, cab);
  }

  /** Second leg of an L-corner unit: carcass box and door on the inner face of wall B. */
  function cornerLeg(g, cab) {
    const W = cab.width;
    const D = cab.depth;
    const H = cab.height;
    const L = cab.legs;
    const th = cab.thick;
    const m = (role) => material(cab.boards[role.replace("-h", "")], role);
    const legLen = W - D; // leg along wall B, in front of the A part
    box(g, W - D, L, 0, D, th.bottom, legLen, m("bottom"));
    box(g, W - D, L, legLen - th.sideR, D, H, th.sideR, m("sideR"));
    box(g, W - D, L + H - th.top, 0, D, th.top, 100, m("top"));
    box(g, W, L + 2, -D, th.back, H - 4, W, m("back"));
    const pivot = new THREE.Group();
    pivot.position.set((W - D) * MM, 0, (legLen - cab.gap / 2) * MM);
    g.add(pivot);
    box(pivot, -1 - th.front, L + cab.gap / 2, -(legLen - cab.gap), th.front, H - cab.gap, legLen - cab.gap, m("front"));
    handle(pivot, cab.handleType, cab.handleSpacing, -1 - th.front - 30, L + H - 70, -(legLen - cab.gap) + 35, true);
    animated.push({ kind: "door", obj: pivot, target: -DOOR_OPEN, value: 0 });
  }

  /** Table: top + panel legs with rail / modesty panel / lower shelf, or bought legs / U-frames. */
  function buildTable(cab, x0, z0) {
    const g = new THREE.Group();
    g.position.set(x0 * MM, 0, z0 * MM);
    g.userData.cabinet = cab;
    const W = cab.width;
    const D = cab.depth;
    const Ht = cab.height;
    const th = cab.thick;
    const m = (role) => material(cab.boards[role.replace("-h", "")], role);
    const lab = cab.labels || {};
    const tag = (key, copy, dir) => ({ key, copy, dir, label: (lab[key] || [])[copy - 1] || "" });
    const tTop = th.front;
    const legH = Ht - tTop;
    box(g, 0, legH, -D, W, tTop, D, m("front-h"), tag("tabletop", 1, [0, 1.4, 0]));
    const lt = cab.legType || "panel";
    if (lt === "panel") {
      box(g, 50, 0, -D + 50, th.sideL, legH, D - 100, m("sideL"), tag(cab.sameSides !== false ? "leg" : "legL", 1, [-1, 0, 0]));
      box(g, W - 50 - th.sideR, 0, -D + 50, th.sideR, legH, D - 100, m("sideR"), tag(cab.sameSides !== false ? "leg" : "legR", cab.sameSides !== false ? 2 : 1, [1, 0, 0]));
      const span = W - 100 - th.sideL - th.sideR;
      const xs = 50 + th.sideL;
      if (cab.type === "diningTable") box(g, xs, legH - 100, -D / 2 - th.body / 2, span, 100, th.body, m("body"), tag("rail", 1, [0, -0.6, 0]));
      else if (cab.type === "desk") box(g, xs, legH - 400, -D + 60, span, 400, th.body, m("body"), tag("modesty", 1, [0, 0, -1]));
      else box(g, xs, 120, -D + 50, span, th.body, D - 100, m("body"), tag("lowerShelf", 1, [0, -0.8, 0]));
    } else if (lt === "frame") {
      for (const x of [60, W - 60 - 40]) {
        for (const z of [-D + 60, -60 - 40]) box(g, x, 0, z, 40, legH, 40, legMat);
        box(g, x, legH - 40, -D + 60, 40, 40, D - 120, legMat);
        box(g, x, 0, -D + 60, 40, 20, D - 120, legMat);
      }
    } else {
      const mat = lt === "wood" ? material({ id: "woodleg", name: "oak", color: "#b58a5a", grain: true }, "leg") : legMat;
      for (const x of [60, W - 60 - 50]) for (const z of [-D + 60, -60 - 50]) box(g, x, 0, z, 50, legH, 50, mat);
    }
    root.add(g);
    cabinetGroups.push(g);
    label(`${cab.name} · ${Math.round(W)}`, x0 + W / 2, Ht + 90, z0 - D / 2);
  }

  /** Bed frame: footboard at the front, headboard at the back, slats shown without the mattress. */
  function buildBed(cab, x0, z0) {
    const g = new THREE.Group();
    g.position.set(x0 * MM, 0, z0 * MM);
    g.userData.cabinet = cab;
    const th = cab.thick;
    const b = cab.bed;
    const m = (role) => material(cab.boards[role], role + "-h");
    const lab = cab.labels || {};
    const tag = (key, copy, dir) => ({ key, copy, dir, label: (lab[key] || [])[copy - 1] || "" });
    const same = cab.sameSides !== false;
    const zIn = -b.outL + th.front; // inner face of the headboard
    box(g, 0, 0, -b.outL, b.outW, b.head, th.front, m("front"), tag("bedHead", 1, [0, 0, -1]));
    box(g, 0, 0, -th.front, b.outW, b.top, th.front, m("front"), tag("bedFoot", 1, [0, 0, 1]));
    box(g, 0, b.clear, zIn, th.sideL, b.sideH, b.inL, m("sideL"), tag(same ? "bedSide" : "bedSideL", 1, [-1, 0, 0]));
    box(g, b.outW - th.sideR, b.clear, zIn, th.sideR, b.sideH, b.inL, m("sideR"), tag(same ? "bedSide" : "bedSideR", same ? 2 : 1, [1, 0, 0]));
    const t = th.body;
    [th.sideL, th.sideL + t, b.outW - th.sideR - t, b.outW - th.sideR - 2 * t].forEach((x, i) => {
      box(g, x, b.slatY - b.strip, zIn, t, b.strip, b.inL, m("body"), tag("bedStrip", i + 1, [i < 2 ? -0.5 : 0.5, -0.4, 0]));
    });
    if (b.beam) {
      const xc = th.sideL + b.inW / 2;
      box(g, xc - t, b.beamY, zIn, t, b.beamH, b.inL, m("body"), tag("bedBeam", 1, [-0.1, -0.6, 0]));
      box(g, xc, b.beamY, zIn, t, b.beamH, b.inL, m("body"), tag("bedBeam", 2, [0.1, -0.6, 0]));
      for (const f of [1 / 3, 2 / 3]) box(g, xc - 20, 0, zIn + b.inL * f - 20, 40, b.beamY, 40, legMat);
    }
    const st = b.storage && b.storage.fits ? b.storage : null;
    if (st && st.kind === "drawers") {
      const tb = th.body;
      let n = 0;
      for (const side of [-1, 1]) {
        for (let i = 0; i < 2; i++) {
          n++;
          const dg = new THREE.Group();
          g.add(dg);
          const z = zIn + st.gap + i * (st.frontL + st.gap);
          const xf = side < 0 ? 0 : b.outW - th.front;
          const xb = side < 0 ? th.front : b.outW - th.front - st.depth;
          box(dg, xf, st.gap, z, th.front, st.frontH, st.frontL, m("front"), tag("bedDrwFront", n, [side, 0, 0]));
          const zb = z + 20;
          const yw = st.caster + tb; // the bottom is screwed under the walls
          box(dg, xb, yw, zb, st.depth, st.boxH, tb, m("body"), tag("bedDrwSide", 2 * n - 1, [side, 0.3, -0.3]));
          box(dg, xb, yw, zb + st.boxL - tb, st.depth, st.boxH, tb, m("body"), tag("bedDrwSide", 2 * n, [side, 0.3, 0.3]));
          box(dg, xb, yw, zb + tb, tb, st.boxH, st.boxL - 2 * tb, m("body"), tag("bedDrwEnd", 2 * n - 1, [side, 0.5, 0]));
          box(dg, xb + st.depth - tb, yw, zb + tb, tb, st.boxH, st.boxL - 2 * tb, m("body"), tag("bedDrwEnd", 2 * n, [side, 0.6, 0]));
          box(dg, xb, st.caster, zb, st.depth, tb, st.boxL, m("body"), tag("bedDrwBottom", n, [side, -0.3, 0]));
          animated.push({ kind: "drawer", axis: "x", obj: dg, target: side * st.depth * 0.85 * MM, value: 0, delay: (n - 1) * 0.08 });
        }
      }
    }
    if (st && st.kind === "box") {
      const tb = th.body;
      for (let i = 0; i < st.count; i++) {
        const x = th.sideL + 2 * t + i * (st.width + (b.beam ? 2 * t + 4 : 0));
        const z = zIn + 5;
        const hh = st.height - tb;
        box(g, x, st.floorGap, z, st.width, tb, st.length, m("body"), tag("bedBoxBottom", i + 1, [0, -0.5, 0]));
        box(g, x, st.floorGap + tb, z, tb, hh, st.length, m("body"), tag("bedBoxSide", 2 * i + 1, [-0.4, 0.3, 0]));
        box(g, x + st.width - tb, st.floorGap + tb, z, tb, hh, st.length, m("body"), tag("bedBoxSide", 2 * i + 2, [0.4, 0.3, 0]));
        box(g, x + tb, st.floorGap + tb, z, st.width - 2 * tb, hh, tb, m("body"), tag("bedBoxEnd", 2 * i + 1, [0, 0.3, -0.5]));
        box(g, x + tb, st.floorGap + tb, z + st.length - tb, st.width - 2 * tb, hh, tb, m("body"), tag("bedBoxEnd", 2 * i + 2, [0, 0.3, 0.5]));
      }
    }
    const slat = material({ id: "slat", name: "beech", color: "#d9b98a", grain: true }, "leg");
    const n = Math.max(2, Math.round(b.inL / 130));
    for (let i = 0; i < n; i++) box(g, th.sideL + 8, b.slatY, zIn + 30 + (i * (b.inL - 60 - 70)) / (n - 1), b.inW - 16, 20, 70, slat).userData.part = "slat";
    root.add(g);
    cabinetGroups.push(g);
    label(`${cab.name} · ${Math.round(b.baseW * b.bases)} × ${Math.round(b.baseL)}`, x0 + b.outW / 2, b.head + 90, z0 - b.outL);
  }

  // layout: kitchen units at their planned place (origin, rotation), walls,
  // openings and one-piece worktops from the layout; other furniture in a row in front
  const lay = kitchen.layout || null;
  let maxH = 0;
  let xo = 0;
  let rowDepth = 900; // deepest piece in the front row (a bed is over 2 m)
  const FRONT_ROW = (lay && lay.bounds ? lay.bounds.h : 600) + 1500;
  let xf = 0;
  let xw = 0;
  for (const cab of kitchen.cabinets) {
    if (cab.category && cab.category !== "kitchen") {
      buildCabinet(cab, xo, 0, FRONT_ROW + cab.depth);
      xo += cab.width + 300;
      rowDepth = Math.max(rowDepth, cab.depth);
      maxH = Math.max(maxH, (cab.legs || 0) + cab.height + 40);
      continue;
    }
    const pl = cab.place;
    if (pl) buildCabinet(cab, pl.origin[0], pl.y, pl.origin[1], pl.rot);
    else if (cab.type === "wall") { buildCabinet(cab, xw, WALL_BOTTOM); xw += cab.width; }
    else { buildCabinet(cab, xf, 0); xf += cab.width; }
    maxH = Math.max(maxH, cab.type === "wall" ? (pl ? pl.y : WALL_BOTTOM) + cab.height : cab.legs + cab.height + 40);
  }
  const wallGroup = new THREE.Group();
  scene.add(wallGroup);
  if (lay) {
    const wallMat = new THREE.MeshStandardMaterial({ color: "#3a4566", roughness: 0.95, transparent: true, opacity: 0.38, depthWrite: false });
    const glass = new THREE.MeshStandardMaterial({ color: "#7dd3fc", roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.35, depthWrite: false });
    const WH = lay.wallHeight || 2600;
    const T = 100;
    for (const w of lay.walls) {
      const horizontal = w.y1 === w.y2;
      const len = horizontal ? w.x2 - w.x1 : w.y2 - w.y1;
      const outward = w.id === "A" ? -T : w.id === "C" ? -T : 0; // A and C: behind the line; B: beyond the line
      const ops = (lay.openings || []).filter((o) => o.wall === w.id).sort((a, b) => a.from - b.from);
      // wall pieces between and around the openings
      const seg = (from, to, y0, y1) => {
        if (to - from <= 0 || y1 - y0 <= 0) return;
        if (horizontal) box(wallGroup, w.x1 + from, y0, w.y1 + (w.id === "A" ? -T : 0), to - from, y1 - y0, T, wallMat);
        else box(wallGroup, w.x1 + (w.id === "C" ? -T : 0), y0, w.y1 + from, T, y1 - y0, to - from, wallMat);
      };
      let cur = 0;
      for (const o of ops) {
        const f = Math.max(0, o.from);
        const t2 = Math.min(len, o.from + o.width);
        seg(cur, f, 0, WH);
        const bottom = o.type === "door" ? 0 : o.sill;
        const top = Math.min(WH, bottom + o.height);
        seg(f, t2, 0, bottom);
        seg(f, t2, top, WH);
        if (o.type !== "door") {
          if (horizontal) box(wallGroup, w.x1 + f, bottom, w.y1 + (w.id === "A" ? -T / 2 : T / 2), t2 - f, top - bottom, 8, glass);
          else box(wallGroup, w.x1 + (w.id === "C" ? -T / 2 : T / 2), bottom, w.y1 + f, 8, top - bottom, t2 - f, glass);
        }
        cur = t2;
      }
      seg(cur, len, 0, WH);
      void outward;
    }
    // one-piece worktops
    const topMat = material(kitchen.worktopBoard || { id: "wt", name: "worktop" }, "worktop");
    for (const r of lay.runs || []) {
      const y = r.top || 840;
      const t = r.thickness || 38;
      if (r.wall === "A") box(root, r.from, y, 0, r.length, t, r.depth, topMat);
      else if (r.wall === "B" && lay.shape !== "galley") box(root, lay.walls.find((w) => w.id === "B").x1 - r.depth, y, r.from, r.depth, t, r.length, topMat);
      else if (r.wall === "C") box(root, 0, y, r.from, r.depth, t, r.length, topMat);
      else if (r.wall === "B") box(root, r.from, y, lay.galleyY - r.depth, r.length, t, r.depth, topMat);
      else box(root, r.from, y, lay.islandFront - 40, r.length, t, r.depth, topMat);
    }
    maxH = Math.max(maxH, lay.walls.length ? WH : 0);
    xf = Math.max(xf, lay.bounds.w);
  }
  // exploded view: every tagged panel moves along its direction, cabinets spread apart
  const explodeLabels = new THREE.Group();
  explodeLabels.visible = false;
  scene.add(explodeLabels);
  cabinetGroups.forEach((cg, idx) => {
    cg.userData.home = cg.position.clone();
    cg.userData.spread = (idx - (cabinetGroups.length - 1) / 2) * 0.25;
    cg.userData.axis = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), cg.rotation.y);
  });
  for (const mesh of tagged) {
    mesh.userData.home = mesh.position.clone();
    const [dx, dy, dz] = mesh.userData.tag.dir;
    mesh.userData.dirV = new THREE.Vector3(dx, dy, dz).multiplyScalar(0.18);
    const text = mesh.userData.tag.label;
    if (text) {
      const sp = label(text, 0, 0, 0, explodeLabels, 0.1);
      sp.userData.mesh = mesh;
    }
  }
  let explodeT = 0;
  let exploded = false;
  let hoverMesh = null; // exploded view: only the panel under the pointer shows its code

  const run = Math.max(xf, xw, xo - 300, 600);
  const kitchenDepth = lay && lay.bounds ? lay.bounds.h : 600;
  const depthSpan = xo > 0 ? FRONT_ROW + rowDepth : kitchenDepth;
  const center = new THREE.Vector3((run / 2) * MM, (Math.min(maxH, 2400) / 2) * MM, (depthSpan / 2) * MM * (xo > 0 || kitchenDepth > 700 ? 1 : 0) - (xo > 0 || kitchenDepth > 700 ? 0 : 0.28));
  let size = Math.max(run, maxH, depthSpan) * MM;
  let zBase = xo > 0 ? Math.max(0, rowDepth - 900) * MM : 0; // step back for deep pieces in the front row
  // only free-standing furniture, no kitchen units: look at the furniture, not at the empty room
  if (cabinetGroups.length && kitchen.cabinets.every((c) => c.category && c.category !== "kitchen")) {
    const bb = new THREE.Box3();
    for (const g of cabinetGroups) bb.expandByObject(g);
    const d = bb.getSize(new THREE.Vector3());
    bb.getCenter(center);
    size = Math.max(d.x, d.y, d.z, 0.6);
    zBase = center.z;
  }
  key.position.set(center.x - size * 0.6, size * 1.6 + 1, zBase + size * 1.4 + 1.2);
  key.target.position.copy(center);
  scene.add(key.target);
  const sc = key.shadow.camera;
  sc.left = -size * 1.2; sc.right = size * 1.2; sc.top = size * 1.2; sc.bottom = -size * 1.2; sc.near = 0.1; sc.far = size * 6 + 6;
  rim.position.set(center.x + size, size, zBase - size);

  const presets = {
    iso: () => [center.x + size * 0.75, center.y + size * 0.55, zBase + size * 1.25 + 0.6],
    front: () => [center.x, center.y, zBase + size * 1.35 + 0.8],
    side: () => [center.x + size * 1.4 + 0.8, center.y, center.z],
    top: () => [center.x, center.y + size * 1.6 + 1, center.z + 0.01],
  };
  let camAnim = null;
  /** Camera place of a preset; a narrow (portrait) picture steps back so the furniture is not cut off. */
  function place(name) {
    const narrow = camera.aspect < 1.2;
    const back = narrow ? Math.min(2.2, 1.2 / camera.aspect) * (exploded ? 1.25 : 1) : 1;
    return new THREE.Vector3(...presets[name]()).sub(center).multiplyScalar(back).add(center);
  }
  let focused = null; // the cabinet the camera is close to
  function fly(to, target) { camAnim = { from: camera.position.clone(), to, aim: controls.target.clone(), target: target.clone(), t: 0 }; }
  function view(name) {
    focused = null;
    fly(place(name), center);
  }
  /** Moves close to one cabinet from the present direction, so that all of it fits in the picture. */
  function focus(group) {
    const bb = new THREE.Box3().setFromObject(group);
    const mid = bb.getCenter(new THREE.Vector3());
    const r = bb.getSize(new THREE.Vector3()).length() / 2;
    const v = THREE.MathUtils.degToRad(camera.fov) / 2;
    const h = Math.atan(Math.tan(v) * camera.aspect);
    const dist = THREE.MathUtils.clamp((r / Math.sin(Math.min(v, h))) * 1.15, controls.minDistance, controls.maxDistance);
    const dir = camera.position.clone().sub(controls.target).normalize();
    focused = group;
    fly(mid.clone().addScaledVector(dir, dist), mid);
  }
  controls.addEventListener("start", () => { camAnim = null; }); // the hand wins over a running camera move
  camera.position.set(...presets.iso());
  controls.target.copy(center);

  let open = false;
  let xray = false;
  let showLabels = true;
  let auto = false;
  let raf = 0;
  let last = performance.now();
  let openT = 0;

  function resize() {
    const w = container.clientWidth || 800;
    const h = container.clientHeight || 500;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();
  camera.position.copy(place("iso"));

  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    openT = THREE.MathUtils.clamp(openT + (open ? dt : -dt) / 0.9, 0, 1);
    explodeT = THREE.MathUtils.clamp(explodeT + (exploded ? dt : -dt) / 0.9, 0, 1);
    const ek = ease(explodeT);
    for (const cg of cabinetGroups) cg.position.copy(cg.userData.home).addScaledVector(cg.userData.axis, cg.userData.spread * ek);
    for (const mesh of tagged) mesh.position.copy(mesh.userData.home).addScaledVector(mesh.userData.dirV, ek);
    explodeLabels.visible = ek > 0.6;
    if (explodeLabels.visible) {
      for (const sp of explodeLabels.children) {
        sp.userData.mesh.getWorldPosition(sp.position);
        sp.visible = sp.userData.mesh === hoverMesh;
      }
    }
    labels.visible = showLabels && ek < 0.3;
    for (const a of animated) {
      const k = ease(THREE.MathUtils.clamp((openT - (a.delay || 0)) / (1 - (a.delay || 0)), 0, 1));
      if (a.kind === "door") a.obj.rotation.y = a.target * k;
      else if (a.kind === "lift") a.obj.rotation.x = a.target * k;
      else a.obj.position[a.axis || "z"] = a.target * k;
    }
    if (camAnim) {
      camAnim.t = Math.min(1, camAnim.t + dt / 0.8);
      camera.position.lerpVectors(camAnim.from, camAnim.to, ease(camAnim.t));
      controls.target.lerpVectors(camAnim.aim, camAnim.target, ease(camAnim.t));
      if (camAnim.t >= 1) camAnim = null;
    }
    controls.autoRotate = auto;
    controls.autoRotateSpeed = 1.2;
    controls.update();
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  // click a cabinet: callback with its data
  const ray = new THREE.Raycaster();
  const ptr = new THREE.Vector2();
  let downAt = null;
  let lastTap = null; // { t, x, y } of the previous short tap
  function hoverAt(e) {
    let next = null;
    if (explodeLabels.visible) {
      const r = renderer.domElement.getBoundingClientRect();
      ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ptr, camera);
      const hit = ray.intersectObjects(tagged.filter((m) => m.userData.tag.label), false)[0];
      next = hit ? hit.object : null;
    }
    hoverMesh = next;
  }
  renderer.domElement.addEventListener("pointermove", hoverAt);
  renderer.domElement.addEventListener("pointerleave", () => { hoverMesh = null; });
  renderer.domElement.addEventListener("pointerdown", (e) => { downAt = [e.clientX, e.clientY]; hoverAt(e); });
  renderer.domElement.addEventListener("pointerup", (e) => {
    // a finger is less steady than a mouse
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > (e.pointerType === "touch" ? 10 : 5)) { lastTap = null; return; }
    const r = renderer.domElement.getBoundingClientRect();
    ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ptr, camera);
    const hit = ray.intersectObjects(root.children, true)[0];
    let o = hit && hit.object;
    while (o && !o.userData.cabinet) o = o.parent;
    const now = e.timeStamp; // time of the tap itself, a slow phone may handle it later
    const double = lastTap && now - lastTap.t < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30;
    lastTap = double ? null : { t: now, x: e.clientX, y: e.clientY };
    if (double) {
      // double tap: close to the cabinet; again, or beside the furniture: back to the whole picture
      if (o && o !== focused) focus(o); else view("iso");
      highlight(null);
      if (opts.onPick) opts.onPick(null);
      return;
    }
    highlight(o || null);
    if (opts.onPick) opts.onPick(o ? o.userData.cabinet : null);
  });

  let picked = null;
  const glow = new THREE.Color("#38bdf8");
  /** Outline-like highlight: tint the picked cabinet's panels. */
  function highlight(group) {
    if (picked) picked.traverse((m) => { if (m.isMesh && m.userData.origMat) { m.material = m.userData.origMat; delete m.userData.origMat; } });
    picked = group;
    if (!group) return;
    group.traverse((m) => {
      if (!m.isMesh) return;
      m.userData.origMat = m.material;
      const c = m.material.clone();
      c.emissive = glow;
      c.emissiveIntensity = 0.28;
      m.material = c;
    });
  }

  /**
   * Every part for the 3D export, as built (closed, not exploded): { group, groupName, name,
   * flat, color, material, matrix, faces }. faces: convex polygons in metres in the part's own
   * axes, corners counter-clockwise seen from outside.
   */
  function solids() {
    root.updateMatrixWorld(true);
    const out = [];
    const facesOf = (geo) => {
      const p = geo.parameters;
      if (geo.type === "BoxGeometry") {
        const [x, y, z] = [p.width / 2, p.height / 2, p.depth / 2];
        return [
          [[x, -y, -z], [x, y, -z], [x, y, z], [x, -y, z]], [[-x, -y, -z], [-x, -y, z], [-x, y, z], [-x, y, -z]],
          [[-x, y, -z], [-x, y, z], [x, y, z], [x, y, -z]], [[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z]],
          [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]], [[-x, -y, -z], [-x, y, -z], [x, y, -z], [x, -y, -z]],
        ];
      }
      // rings from the top down, joined by flat four-sided faces; a ring of radius 0 is a point
      const N = 16;
      const rings = geo.type === "CylinderGeometry"
        ? [[p.radiusTop, p.height / 2], [p.radiusBottom, -p.height / 2]]
        : Array.from({ length: 9 }, (_, i) => [i % 8 ? p.radius * Math.sin((Math.PI * i) / 8) : 0, p.radius * Math.cos((Math.PI * i) / 8)]);
      const pt = ([rad, y], k) => [rad * Math.sin((2 * Math.PI * (k % N)) / N), y, rad * Math.cos((2 * Math.PI * (k % N)) / N)];
      const faces = [];
      for (let i = 0; i < rings.length - 1; i++) {
        const [a, b] = [rings[i], rings[i + 1]];
        for (let k = 0; k < N; k++) {
          const f = [];
          if (a[0]) f.push(pt(a, k + 1), pt(a, k)); else f.push([0, a[1], 0]);
          if (b[0]) f.push(pt(b, k), pt(b, k + 1)); else f.push([0, b[1], 0]);
          faces.push(f);
        }
      }
      if (rings[0][0]) faces.push(Array.from({ length: N }, (_, k) => pt(rings[0], k)));
      const last = rings[rings.length - 1];
      if (last[0]) faces.push(Array.from({ length: N }, (_, k) => pt(last, N - k)));
      return faces;
    };
    const look = (mesh) => mesh.material.userData.look || { color: "#" + mesh.material.color.getHexString(), name: "" };
    const v = new THREE.Vector3();
    const walk = (o, cabGroup) => {
      const cab = o.userData.cabinet ? o : cabGroup;
      const meshes = o.isMesh ? [o] : o.userData.part ? o.children : null;
      if (!meshes) { for (const c of o.children) walk(c, cab); return; }
      const faces = meshes.flatMap((mesh) => {
        const fs = facesOf(mesh.geometry);
        if (mesh === o) return fs;
        mesh.updateMatrix();
        return fs.map((f) => f.map((q) => v.set(...q).applyMatrix4(mesh.matrix).toArray()));
      });
      const l = look(meshes[0]);
      out.push({
        group: cab ? cab.id : 0, groupName: cab ? cab.userData.cabinet.name : "",
        name: o.userData.part || (o.userData.tag && o.userData.tag.key) || (cab ? "part" : "worktop"),
        flat: o.isMesh && o.geometry.type === "BoxGeometry", color: l.color, material: l.name,
        matrix: o.matrixWorld.toArray(), faces,
      });
    };
    walk(root, null);
    return out;
  }

  return {
    solids,
    toggleExplode() { exploded = !exploded; if (exploded) open = false; if (camera.aspect < 1.2) view("iso"); return exploded; },
    clearPick() { highlight(null); },
    toggleOpen() { open = !open; return open; },
    setOpen(v) { open = Boolean(v); },
    toggleXray() {
      xray = !xray;
      for (const m of matCache.values()) { m.opacity = xray ? 0.28 : 1; m.depthWrite = !xray; }
      drawerSteel.opacity = xray ? 0.4 : 1;
      return xray;
    },
    toggleWalls() { wallGroup.visible = !wallGroup.visible; return wallGroup.visible; },
    toggleLabels() { showLabels = !showLabels; labels.visible = showLabels; return showLabels; },
    toggleAuto() { auto = !auto; return auto; },
    view,
    screenshot() { renderer.render(scene, camera); return renderer.domElement.toDataURL("image/png"); },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      pmrem.dispose();
      renderer.domElement.remove();
    },
    _t: t,
  };
}
