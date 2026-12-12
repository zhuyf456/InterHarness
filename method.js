// The method section: one example per body, five layers on one 3D stage. Each step adds a layer on the output of the
// one before, and every layer is an intermediate result of the synthesis (tools/export_method_smplx.py,
// tools/export_method_g1.py; the numbers and labels come with the data, in scene.json):
//   1 Grasp anchors     the grasps tried in simulation, filtered down to the anchors kept
//   2 Interaction plan  furniture, stances, root path, wrist targets, object path
//   3 Body motion       the whole body from the sparse targets (a tracker, or footsteps and a policy)
//   4 Compose & check   the final demonstration: fingers, object, feet; the quality check, item by item
//   5 Scale             every anchor / grip x every destination / scene, in a grid
// The section is tall and its content sticks: the scroll position picks the step; each step plays on its own clock.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { hex as colour, css } from "./palette.js";

const BODIES = {
  smplx: { data: "media/method/smplx/", glb: "media/viewer/robots/smplx.glb" },
  g1: { data: "media/method/g1/", glb: "media/viewer/robots/g1.glb" },
  h2: { data: "media/method/h2/", glb: "media/viewer/robots/h2.glb" },
};
const N = 5;
const SPEED = 1.5;   // motion plays at 1.5x in steps 3-5
// the stage's colours, by what they are for: the page's CSS variables (site.css), read when the stage is built (C).
// The keys under the stage name them, and show the variable itself
const COLOURS = { gold: "--gold", goldPale: "--gold-pale", grey: "--grey", drop: "--drop", green: "--root", red: "--rwrist", rose: "--rose",
  path: "--path", blue: "--blue", ink: "--ink", wood: "--wood", shelf: "--shelf", clay: "--clay", obj: "--obj", card: "--grid-card",
  chair: "--chair", lamp: "--lamp", stage: "--stage" };
const C = {};

const TEXT = {
  smplx: {
    1: { title: "Grasp anchors on the object",
      text: "Grasps that hold the binoculars in simulation are filtered to a few diverse anchors, reused by every trajectory.",
      keys: [["Candidate grasp", "grey"], ["Anchor kept", "gold"]] },
    2: { title: "A plan of sparse targets",
      text: "The root is routed around the furniture, and the anchor turns the object's path into wrist targets.",
      keys: [["Root path", "green"], ["Wrist targets", "red"], ["Object path", "path", "dash"]] },
    3: { title: "Whole body from sparse controls",
      text: "A physics-based tracker follows only the root and the right wrist, and fills in the other 50 bodies.",
      keys: [["Tracked root", "green", "ring"], ["Tracked wrist", "red", "ring"], ["Tracker's body", "clay"]] },
    4: { title: "Composed, then checked",
      text: "The fingers close on the anchor, the object follows the hand, and the result must pass every check.",
      keys: [["Demonstration", "blue"], ["Footsteps", "ink"]] },
    5: { title: "One template, many demonstrations",
      text: "The same template runs for every anchor and every destination. Click a cell to go there.",
      keys: [] },
  },
  g1: {
    1: { title: "Grasp anchors on the object",
      text: "Two-hand grips on the chair are tried in simulation. The best of each kind becomes an anchor.",
      keys: [["Candidate grip", "grey"], ["Anchor kept", "gold"]] },
    2: { title: "A plan of sparse targets",
      text: "The root is routed to where the chair goes, and the anchor turns the chair's path into targets for both wrists.",
      keys: [["Root path", "green"], ["Wrist targets", "red"], ["Chair path", "path", "dash"]] },
    3: { title: "Whole body from sparse controls",
      text: "Footsteps are planned along the root path, and a physics-based policy tracks the resulting reference.",
      keys: [["Tracked root", "green", "ring"], ["Planned footsteps", "ink"], ["Policy's body", "clay"]] },
    4: { title: "Composed, then checked",
      text: "The arms are solved onto the wrist targets, the fingers close on the anchor, and the result must pass every check.",
      keys: [["Demonstration", "blue"], ["Footsteps", "ink"]] },
    5: { title: "One template, many demonstrations",
      text: "The same template runs for every grip and every scene. Click a cell to go there.",
      keys: [] },
  },
  h2: {
    1: { title: "Grasp anchors on the object",
      text: "Grasps along the lamp's pole are tried with the Sharpa Wave hands in simulation. The anchors shown, fists closed round the pole, were then made with Dexonomy and held through the same tests; the drag row's hook grasp is one of the candidates tried.",
      keys: [["Candidate grasp", "grey"], ["Anchor (Dexonomy)", "gold"]] },
    2: { title: "A plan of sparse targets",
      text: "The root is routed to where the lamp goes, and the anchor turns the lamp's path into targets for both wrists.",
      keys: [["Root path", "green"], ["Wrist targets", "red"], ["Lamp path", "path", "dash"]] },
    3: { title: "Whole body from sparse controls",
      text: "Footsteps are planned along the root path, and a physics-based policy tracks the resulting reference.",
      keys: [["Tracked root", "green", "ring"], ["Planned footsteps", "ink"], ["Policy's body", "clay"]] },
    4: { title: "Composed, then checked",
      text: "The arms are solved onto the wrist targets, the fingers close on the anchor, and the result must pass every check.",
      keys: [["Demonstration", "blue"], ["Footsteps", "ink"]] },
    5: { title: "One template, many demonstrations",
      text: "The same template runs for every grasp and every scene. Click a cell to go there.",
      keys: [] },
  },
};

// ---- helpers
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const seg = (x, a, b) => clamp01((x - a) / (b - a));
const smooth = (x) => x * x * (3 - 2 * x);
const ease = (x, a, b) => smooth(seg(x, a, b));
const mix = (a, b, t) => a + (b - a) * t;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = (s) => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

// ---- the section, the steps, the scroll
const sec = $("#synth"), canvas = $("#synth-canvas"), labelsEl = $("#synth-labels"), loadEl = $("#synth-loading");
const pipeItems = [...document.querySelectorAll(".pipe li")];
const titleEl = $("#synth-title"), textEl = $("#synth-text"), readEl = $("#synth-readout"), keysEl = $("#synth-keys");
const tl = $("#synth-timeline"), tlSegs = tl.querySelector(".segs"), tlHead = tl.querySelector(".head");
const bodyBtns = [...document.querySelectorAll(".bodies button[data-body]")];
const span = () => sec.offsetHeight - innerHeight;
const progress = () => clamp01((scrollY - sec.offsetTop) / Math.max(1, span()));
let step = 0, stepT0 = performance.now(), M = null, ro = {};   // M: the loaded example; ro: the readout's live parts
let body = new URLSearchParams(location.search).get("body") in BODIES ? new URLSearchParams(location.search).get("body") : "smplx";
pipeItems.forEach((li) => li.querySelector("button").addEventListener("click", () => {
  const n = +li.querySelector("button").dataset.step;
  scrollTo({ top: sec.offsetTop + span() * ((n - 1 + 0.12) / N), behavior: reduced ? "auto" : "smooth" });
}));

function setText(n) {
  const S = TEXT[body][n];
  titleEl.textContent = S.title; textEl.textContent = S.text;
  keysEl.replaceChildren(...S.keys.map(([name, c, kind]) => { const li = el("li", kind || "", name); li.style.setProperty("--c", `var(${COLOURS[c]})`); return li; }));
  requestAnimationFrame(() => keysEl.querySelectorAll("li").forEach((li, i) => setTimeout(() => li.classList.add("on"), 120 * i)));
}
function setStep(n, force = false) {
  if (n === step && !force) return;
  step = n;
  stepT0 = performance.now();
  sec.dataset.step = String(n);
  pipeItems.forEach((li, i) => { li.classList.toggle("on", i + 1 === n); li.classList.toggle("done", i + 1 < n); });
  sec.querySelector(".pipe").style.setProperty("--prog", String((n - 1) / (N - 1)));
  setText(n);
  buildReadout(n);
  if (scene3d) scene3d.enter(n);
}
const fromScroll = () => setStep(Math.min(N, 1 + Math.floor(progress() * N)));
addEventListener("scroll", fromScroll, { passive: true });

// ---- the readout of each step (numbers from scene.json); `ro` keeps what changes as the step plays
const row = (mk, text, em = "", cls = "") => el("div", `row ${cls}`, `<span class="mk">${mk}</span><span>${text}</span><em>${em}</em>`);
const filtersShown = (m) => m.candidates.filters.filter((f) => f.n > 0);
// the anchors: the candidates kept, and those made elsewhere (candidates.anchors_from, e.g. {dexonomy: 4}), one row each
const anchorsFrom = (m) => Object.entries(m.candidates.anchors_from || {});
const anchorCount = (m) => m.candidates.kept + anchorsFrom(m).reduce((n, [, k]) => n + k, 0);
function buildReadout(n) {
  ro = {};
  readEl.replaceChildren();
  if (!M) return;
  const m = M.meta, U = m.ui;
  readEl.classList.toggle("dense", n === 1 && filtersShown(m).length > 7);   // (many filter rows: closer together)
  if (n === 1) {
    const big = el("div", "big", `<b>0</b><span>${U.s1.big}</span>`);
    ro.count = big.querySelector("b"); ro.countText = big.querySelector("span");
    ro.rows = [...filtersShown(m).map((f) => row("−", f.label, `−${f.n}`, "minus")),
      ...(m.candidates.kept || !anchorsFrom(m).length ? [row("✓", U.s1.kept_label, `${m.candidates.kept}`)] : []),
      ...anchorsFrom(m).map(([src, k]) => row("✓", U.s1.from_label?.[src] ?? src, `${k}`))];
    readEl.append(big, ...ro.rows);
  } else if (n === 2) {
    ro.rows = U.s2.rows.map(([t, v]) => row("✓", t, v));
    readEl.append(...ro.rows);
  } else if (n === 3) {
    const big = el("div", "big", `<b>${U.s3.big[0]}</b><span>${U.s3.big[1]}</span>`);
    ro.count = big.querySelector("b"); ro.now = big.querySelector("i");
    ro.rows = U.s3.rows.map(([mk, t, v]) => row(mk, t, v));
    const parts = [big, ...ro.rows];
    if (U.s3.live?.err) { ro.err = row("↔", U.s3.live.err, "–", "on"); ro.err.querySelector("em").classList.add("live"); parts.push(ro.err); }
    readEl.append(...parts);
  } else if (n === 4) {
    const E = m.events, last = m.frames - 1;
    ro.checks = U.s4.rows.map(([t, v, at]) => [at === "end" ? last : E[at] ?? last, row("✓", t, v === "✓" ? "" : v)]);
    ro.passed = new Set();
    readEl.append(...ro.checks.map(([, r]) => r));
  } else {
    const s = m.scale, G = m.grid;
    const big = el("div", "big", `<b>1</b><span>${U.s5.big}<br><i class="live">${(U.s5.now || ["this one"])[0]}</i></span>`);
    ro.count = big.querySelector("b"); ro.now = big.querySelector("i");
    ro.pass = row("✓", "Pass every check", `${s.passed} / ${s.total}`);
    const mx = el("div", "matrix");
    mx.style.setProperty("--cols", String(G.cols.length));
    if (G.cols.length <= 6) mx.style.setProperty("--cell-ar", "1.8");   // (fewer, wider columns: flatter cells, so more rows fit)
    mx.append(el("span"), ...G.cols.map((c) => el("span", "ch", `<i>${c}</i>`)));
    ro.cells = [];
    G.rows.forEach((rl, r) => {
      mx.append(el("span", "rh", G.row_short?.[r] ?? rl));
      G.cols.forEach((cl, c) => {
        const b = el("button");
        b.type = "button";
        const v = m.variants.find((v) => v.r === r && v.c === c);
        b.title = v?.name ?? `${rl} → ${cl}`;   // (a cell of a row made of two has its own name: the column head is another row's)
        b.setAttribute("aria-label", b.title);
        b.setAttribute("aria-pressed", "false");
        b.dataset.r = r; b.dataset.c = c;
        b.disabled = !v;
        b.addEventListener("pointerenter", () => scene3d?.hover(r, c));
        b.addEventListener("pointerleave", () => scene3d?.hover(-1, -1));
        b.addEventListener("click", () => scene3d?.focus(r, c));
        ro.cells.push(b);
        mx.append(b);
      });
    });
    readEl.append(big, mx, ro.pass);   // (the grid before its total: the grid's slanted column heads rise into the free right of the big number's line, not into a row)
  }
}

// ---- the timeline under the stage (steps 2-4): the phases of the motion ("walk" in the data, "Walk" here), a playhead
function buildTimeline() {
  tlSegs.replaceChildren(...M.meta.phases.map(([name, a, b]) => {
    const s = el("div", "seg", name.charAt(0).toUpperCase() + name.slice(1));
    s.style.setProperty("--n", String(Math.max(1, b - a)));
    return s;
  }));
}
function setPlayhead(k) {
  let x = 0;
  [...tlSegs.children].forEach((s, i) => {
    const [, a, b] = M.meta.phases[i], last = i === M.meta.phases.length - 1;
    s.classList.toggle("past", k >= b && !last);
    s.classList.toggle("now", k >= a && (k < b || last));
    if (k >= a) x = s.offsetLeft + s.offsetWidth * clamp01((k - a) / Math.max(1, b - a));
  });
  tlHead.style.left = `${(x - 1).toFixed(1)}px`;
}

// ---- data
async function gunzip(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}
// motion files (tools/export_method_*.py): "MTH1" int16 positions then quaternions; "MTH2" the same, each value as its
// change from the frame before (wrapping), stored as low bytes then high bytes
async function loadMotion(url) {
  const buf = await gunzip(url), dv = new DataView(buf), magic = dv.getUint32(0, true);
  if (magic !== 0x3148544D && magic !== 0x3248544D) throw new Error(`${url}: not a motion file`);
  const F = dv.getUint32(4, true), n = dv.getUint32(8, true), fps = dv.getFloat32(12, true), unit = dv.getFloat32(16, true);
  let pos, quat;
  if (magic === 0x3148544D) { pos = new Int16Array(buf, 20, F * n * 3); quat = new Int16Array(buf, 20 + F * n * 6, F * n * 4); }
  else {
    const NN = F * n * 7, b = new Uint8Array(buf, 20, 2 * NN), all = new Int16Array(NN);
    for (let i = 0; i < NN; i++) all[i] = b[i] | (b[NN + i] << 8);
    pos = all.subarray(0, F * n * 3); quat = all.subarray(F * n * 3);
    for (const [a, st] of [[pos, n * 3], [quat, n * 4]]) for (let i = st; i < a.length; i++) a[i] += a[i - st];
  }
  return { F, n, fps, unit, dur: (F - 1) / fps, pos, quat };
}
// node j of motion m at fractional key f (keys base..base+count-1 of a pack), interpolated: a cubic through the keys
// either side, continuous in speed (linear between the keys, a foot drawn from 12.5 keys/s changed speed by up to
// 0.9 m/s at every key). hermite(): one component between y1 and y2 with Catmull-Rom tangents, limited (Fritsch-
// Carlson) so that it never passes a key it turns or rests at: a planted foot stays planted, nothing dips under the
// floor. At a whole key it is the key itself.
function hermite(y0, y1, y2, y3, a) {
  const d0 = y1 - y0, d1 = y2 - y1, d2 = y3 - y2;
  let m1 = d0 * d1 <= 0 ? 0 : 0.5 * (d0 + d1), m2 = d1 * d2 <= 0 ? 0 : 0.5 * (d1 + d2);
  if (m1 !== 0) { const l = 3 * Math.min(Math.abs(d0), Math.abs(d1)); if (Math.abs(m1) > l) m1 = Math.sign(m1) * l; }
  if (m2 !== 0) { const l = 3 * Math.min(Math.abs(d1), Math.abs(d2)); if (Math.abs(m2) > l) m2 = Math.sign(m2) * l; }
  return y1 + a * (m1 + a * (3 * d1 - 2 * m1 - m2 + a * (m1 + m2 - 2 * d1)));
}
function sample(m, f, j, p, q, base = 0, count = m.F) {
  f = Math.max(0, Math.min(count - 1, f));
  const i1 = Math.floor(f), i2 = Math.min(count - 1, i1 + 1), i0 = Math.max(0, i1 - 1), i3 = Math.min(count - 1, i2 + 1);
  const a = f - i1, u = m.unit, P = m.pos, Q = m.quat, n = m.n;
  let o0 = ((base + i0) * n + j) * 3, o1 = ((base + i1) * n + j) * 3, o2 = ((base + i2) * n + j) * 3, o3 = ((base + i3) * n + j) * 3;
  if (a === 0) p.set(P[o1] * u, P[o1 + 1] * u, P[o1 + 2] * u);
  else p.set(hermite(P[o0], P[o1], P[o2], P[o3], a) * u, hermite(P[o0 + 1], P[o1 + 1], P[o2 + 1], P[o3 + 1], a) * u,
    hermite(P[o0 + 2], P[o1 + 2], P[o2 + 2], P[o3 + 2], a) * u);
  if (!q) return;
  o0 = ((base + i0) * n + j) * 4; o1 = ((base + i1) * n + j) * 4; o2 = ((base + i2) * n + j) * 4; o3 = ((base + i3) * n + j) * 4;
  if (a === 0) { q.set(Q[o1], Q[o1 + 1], Q[o1 + 2], Q[o1 + 3]).normalize(); return; }
  // rotations: the same cubic on the quaternions' components, each key on the hemisphere of the one before, normalised
  const s0 = Q[o0] * Q[o1] + Q[o0 + 1] * Q[o1 + 1] + Q[o0 + 2] * Q[o1 + 2] + Q[o0 + 3] * Q[o1 + 3] < 0 ? -1 : 1;
  const s2 = Q[o2] * Q[o1] + Q[o2 + 1] * Q[o1 + 1] + Q[o2 + 2] * Q[o1 + 2] + Q[o2 + 3] * Q[o1 + 3] < 0 ? -1 : 1;
  const s3 = (Q[o3] * Q[o2] + Q[o3 + 1] * Q[o2 + 1] + Q[o3 + 2] * Q[o2 + 2] + Q[o3 + 3] * Q[o2 + 3] < 0 ? -1 : 1) * s2;
  q.set(hermite(s0 * Q[o0], Q[o1], s2 * Q[o2], s3 * Q[o3], a), hermite(s0 * Q[o0 + 1], Q[o1 + 1], s2 * Q[o2 + 1], s3 * Q[o3 + 1], a),
    hermite(s0 * Q[o0 + 2], Q[o1 + 2], s2 * Q[o2 + 2], s3 * Q[o3 + 2], a), hermite(s0 * Q[o0 + 3], Q[o1 + 3], s2 * Q[o2 + 3], s3 * Q[o3 + 3], a)).normalize();
}

// ---- the 3D stage
let scene3d = null;
new IntersectionObserver(([e], obs) => {
  if (!e.isIntersecting) return;
  obs.disconnect();
  start().catch((err) => { console.error("method: the 3D stage did not load", err); loadEl.textContent = "The 3D stage needs WebGL 2 and a recent browser."; });
}, { rootMargin: "600px 0px" }).observe(sec);
bodyBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.body === body)));
setText(Math.max(1, step || 1));
fromScroll();

async function start() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  for (const k in COLOURS) C[k] = colour(COLOURS[k]);
  const world = new THREE.Scene();
  const BG = new THREE.Color(C.stage);   // the stage's panel; the floor fades into it
  world.background = BG;
  world.fog = new THREE.Fog(BG, 10, 32);
  const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.03, 200);
  const pmrem = new THREE.PMREMGenerator(renderer);
  world.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  world.environmentIntensity = 0.6;
  pmrem.dispose();
  world.add(new THREE.HemisphereLight(0xffffff, 0xc7d2e4, 0.8));
  const sun = new THREE.DirectionalLight(0xfff8ee, 1.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.012; sun.shadow.radius = 4;
  world.add(sun, sun.target);
  const rim = new THREE.DirectionalLight(0xdce8ff, 0.45);
  rim.position.set(-4, 5, -5);
  world.add(rim);

  // the floor: a studio grid, as in the results viewer, a shade lighter than the stage, into which the fog takes it
  const gc = document.createElement("canvas"); gc.width = gc.height = 256;
  const g2 = gc.getContext("2d");
  g2.fillStyle = css("--floor"); g2.fillRect(0, 0, 256, 256);
  g2.strokeStyle = css("--floor-line"); g2.lineWidth = 1.5;
  g2.beginPath(); g2.moveTo(128, 0); g2.lineTo(128, 256); g2.moveTo(0, 128); g2.lineTo(256, 128); g2.stroke();
  g2.strokeStyle = css("--floor-major"); g2.lineWidth = 3; g2.strokeRect(0, 0, 256, 256);
  const gtex = new THREE.CanvasTexture(gc);
  gtex.wrapS = gtex.wrapT = THREE.RepeatWrapping; gtex.repeat.set(160, 160); gtex.anisotropy = 8; gtex.colorSpace = THREE.SRGBColorSpace;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(160, 160).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: gtex, roughness: 0.92 }));
  floor.receiveShadow = true;
  world.add(floor);

  // ---- the camera: a target, an azimuth, an elevation and a distance, eased toward what the stage wants; a drag turns it
  const cam = { tgt: V(0, 0.6, 0), az: -2.1, el: 0.5, r: 6, want: { tgt: V(0, 0.6, 0), az: -2.1, el: 0.5, r: 6 } };
  const user = { az: 0, el: 0 };
  let snap = true;
  let drag = null;
  canvas.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    user.az -= (e.clientX - drag.x) * 0.006; user.el = Math.max(-0.35, Math.min(0.6, user.el + (e.clientY - drag.y) * 0.004));
    drag.x = e.clientX; drag.y = e.clientY;
  });
  const endDrag = () => { drag = null; };
  canvas.addEventListener("pointerup", endDrag); canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("dblclick", () => { user.az = user.el = 0; });

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w / h < 1.4 ? 46 : 38;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();
  let inView = true;
  new IntersectionObserver(([e]) => { if (e.isIntersecting && !inView) stepT0 = performance.now(); inView = e.isIntersecting; }).observe(sec);

  // ---- the stage of one body; switching bodies builds another
  const ctx = { world, camera, cam, user };
  const cache = {};
  let stage = null, loading = null;
  async function show(key) {
    loadEl.classList.remove("done"); loadEl.textContent = "Loading the example…";
    const my = (loading = key);
    const st = await (cache[key] ||= buildStage(key, ctx));
    if (loading !== my) return;
    if (stage) stage.detach();
    stage = st; body = key;
    stage.attach();
    M = stage.M;
    scene3d = stage.API;
    $("#synth-example").textContent = M.meta.ui.example;
    canvas.setAttribute("aria-label", `The example in 3D: ${M.meta.ui.example}`);
    bodyBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.body === key)));
    buildTimeline();
    snap = true;
    setStep(Math.max(1, step || 1), true);
    loadEl.classList.add("done");
    stepT0 = performance.now();
  }
  bodyBtns.forEach((b) => b.addEventListener("click", () => {
    if (b.disabled || b.dataset.body === body && stage) return;
    show(b.dataset.body).catch((err) => console.error("method: stage", err));
  }));

  // ---- one frame
  const proj = V();
  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    if (!inView || !stage) { last = now; return; }
    const dt = Math.min(0.08, (now - last) / 1000); last = now;
    const n = step || 1, s = reduced ? 99 : (now - stepT0) / 1000;
    const sh = stage.update(n, s, dt);
    // light and shadow follow the scene's scale
    const sc = sh.big ? 26 : sh.extent, ctr = sh.center;
    if (sun.shadow.camera.right !== sc) { Object.assign(sun.shadow.camera, { left: -sc, right: sc, top: sc, bottom: -sc, near: 0.5, far: sh.big ? 90 : 20 }); sun.shadow.camera.updateProjectionMatrix(); }
    sun.target.position.set(ctr.x, 0, ctr.z);
    sun.position.set(ctr.x + (sh.big ? 18 : 3.2), sh.big ? 40 : 7.5, ctr.z + (sh.big ? 22 : 3.8));
    world.fog.near = sh.big ? 200 : 10; world.fog.far = sh.big ? 400 : 32;
    // the camera
    stage.aim(n, s);
    const k = snap ? 1 : Math.min(1, dt * 3.2);
    snap = false;
    cam.tgt.lerp(cam.want.tgt, k);
    let dAz = cam.want.az + user.az - cam.az; dAz = Math.atan2(Math.sin(dAz), Math.cos(dAz));
    cam.az += dAz * k; cam.el += (Math.max(0.05, Math.min(1.45, cam.want.el + user.el)) - cam.el) * k;
    cam.r *= Math.exp((Math.log(cam.want.r) - Math.log(cam.r)) * k);
    const ce = Math.cos(cam.el);
    camera.position.set(cam.tgt.x + cam.r * ce * Math.cos(cam.az), cam.tgt.y + cam.r * Math.sin(cam.el), cam.tgt.z + cam.r * ce * Math.sin(cam.az));
    camera.lookAt(cam.tgt);
    renderer.render(world, camera);
    // labels
    const W2 = canvas.clientWidth, H2 = canvas.clientHeight;
    for (const L of stage.labels) {
      const o = stage.labelOpacity(L, n, s);
      proj.copy(L.at).project(camera);
      const vis = o > 0.5 && proj.z < 1 && Math.abs(proj.x) < 1.05 && Math.abs(proj.y) < 1.05;
      L.e.classList.toggle("on", vis);
      if (vis) L.e.style.transform = `translate(${((proj.x + 1) / 2 * W2).toFixed(1)}px, ${((1 - proj.y) / 2 * H2).toFixed(1)}px) translate(${L.anchor})`;
    }
  }
  await show(body);
  requestAnimationFrame(frame);
}

// ---- the five layers of one body's example
async function buildStage(key, ctx) {
  const { world, camera, cam } = ctx;
  const DATA = BODIES[key].data;
  const scene = new THREE.Group();   // everything of this stage: attached to the world while it is shown
  const loader = new GLTFLoader();
  const [meta, robotGltf, objGltf, cand, track, fin] = await Promise.all([
    fetch(DATA + "scene.json").then((r) => r.json()), loader.loadAsync(BODIES[key].glb), loader.loadAsync(DATA + "object.glb"),
    gunzip(DATA + "cand.bin.gz"), loadMotion(DATA + "track.bin.gz"), loadMotion(DATA + "final.bin.gz")]);
  const NN = meta.n_nodes || 52, OBJ = NN;   // robot nodes; the object follows them in the motion files
  const objGeo = (() => { let g; objGltf.scene.traverse((o) => { if (o.isMesh && !g) g = o.geometry; }); return g; })();
  objGeo.deleteAttribute("color");
  if (!objGeo.attributes.normal) objGeo.computeVertexNormals();
  const VIEW = meta.view || {};

  // materials; every layer fades, so each has its own
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0, transparent: true, ...o });
  const robotMat = (() => { let m; robotGltf.scene.traverse((o) => { if (o.isMesh && !m) m = o.material; }); return m; })();
  const objColor = { g1: C.chair, h2: C.lamp }[key] ?? C.obj;
  const mats = {
    final: key !== "smplx" ? std(C.blue, { roughness: 0.42, metalness: 0.1 }) : Object.assign(robotMat.clone(), { transparent: true }),
    clay: std(C.clay, { roughness: 0.85 }),
    gold: std(C.gold, { roughness: 0.35, metalness: 0.25, emissive: new THREE.Color(C.gold).multiplyScalar(0.38), emissiveIntensity: 0.35 }),
    goldPale: std(C.goldPale, { roughness: 0.6, metalness: 0.05 }),
    objCopy: std(objColor, { roughness: 0.45 }),
    obj: std(objColor, { roughness: 0.45, emissive: 0x000000 }),
    objWire: std(objColor, { opacity: 0.3, depthWrite: false }),
    place: std(objColor, { opacity: 0.25, depthWrite: false }),
    wood: std(C.wood, { roughness: 0.7 }), shelf: std(C.shelf, { roughness: 0.75 }),
  };
  const robot = (mat) => {
    const root = robotGltf.scene.clone(true), nodes = [];
    for (let i = 0; i < NN; i++) nodes.push(root.getObjectByName(`r${String(i).padStart(2, "0")}`));
    root.traverse((o) => { if (o.isMesh) { o.material = mat; o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
    return { root, nodes };
  };
  const pose = (bot, m, k) => { for (let j = 0; j < NN; j++) sample(m, k, j, bot.nodes[j].position, bot.nodes[j].quaternion); };
  const boxMesh = (b, mat) => {
    const me = new THREE.Mesh(new THREE.BoxGeometry(...b.s), mat);
    me.position.set(...b.c); me.rotation.y = b.yaw; me.castShadow = me.receiveShadow = true;
    return me;
  };
  const group = (...ch) => { const g = new THREE.Group(); ch.forEach((c) => g.add(c)); scene.add(g); return g; };

  // ---- layer objects
  const O = meta.object_pose, objPos = V(...O.p), objQuat = new THREE.Quaternion(...O.q);
  // the object at rest, in its own frame: candidates and anchors hang off it
  const objFrame = group();
  objFrame.position.copy(objPos); objFrame.quaternion.copy(objQuat);
  const objRest = new THREE.Mesh(objGeo, mats.obj); objRest.castShadow = true;
  objFrame.add(objRest);

  // 1: candidates, nk keypoints each (both hands for two-hand grips), drawn as hand skeletons
  const cdv = new DataView(cand), nc = cdv.getUint32(0, true), nk = cdv.getUint32(4, true);
  const kps = new Int16Array(cand, 8, nc * nk * 3), why = new Uint8Array(cand, 8 + nc * nk * 6, nc);
  const BONES = meta.candidates.bones || (() => { const b = []; for (let f = 0; f < 5; f++) { b.push([0, 1 + 4 * f]); for (let k = 0; k < 3; k++) b.push([1 + 4 * f + k, 2 + 4 * f + k]); } return b; })();
  const lp = new Float32Array(nc * BONES.length * 6), lc = new Float32Array(nc * BONES.length * 8);
  for (let i = 0, o = 0; i < nc; i++) for (const [a, b] of BONES) for (const v of [a, b]) {
    const s = (i * nk + v) * 3; lp[o++] = kps[s] / 1000; lp[o++] = kps[s + 1] / 1000; lp[o++] = kps[s + 2] / 1000;
  }
  const candGeo = new THREE.BufferGeometry();
  candGeo.setAttribute("position", new THREE.BufferAttribute(lp, 3));
  const candCol = new THREE.BufferAttribute(lc, 4); candCol.setUsage(THREE.DynamicDrawUsage);
  candGeo.setAttribute("color", candCol);
  const candLines = new THREE.LineSegments(candGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
  candLines.frustumCulled = false; candLines.renderOrder = 3;
  objFrame.add(candLines);
  const order = Array.from({ length: nc }, (_, i) => i).sort((a, b) => Math.sin(a * 12.9898) * 43758.5453 % 1 - Math.sin(b * 12.9898) * 43758.5453 % 1);
  const appearAt = new Float32Array(nc); order.forEach((i, r) => { appearAt[i] = 0.2 + 1.8 * (r / nc); });
  // when each filter removes its candidates (s into step 1), then the anchors are kept and turn into hands
  const FIL = filtersShown(meta), DT1 = meta.ui.s1.step_dt || 1.3;
  const DROP_T = Object.fromEntries(FIL.map((f, i) => [f.code, 3.0 + DT1 * i]));
  const KEEP_T = 3.0 + DT1 * FIL.length - 0.1, HANDS_T = KEEP_T + 0.6;
  const cGrey = new THREE.Color(C.grey), cDrop = new THREE.Color(C.drop), cGold = new THREE.Color(C.gold), _c = new THREE.Color();
  // how strongly a filter's candidates light up as they are dropped: fully for a small group, less for a large one
  // (1301 of the chair's grips dropped at once would cover the whole object in the drop colour)
  const FLASH = Object.fromEntries(FIL.map((f) => [f.code, Math.min(0.7, 0.7 * 150 / Math.max(f.n, 1))]));
  const remaining = (s) => nc - FIL.reduce((n, f) => n + (s >= DROP_T[f.code] + 0.4 ? f.n : 0), 0);
  const lineAlpha = meta.ui.s1.line_alpha || 0.26;

  // 1-2: the anchors, each as the robot's own hand(s) posed in the object's frame. Once kept they line up, each on its
  // own copy of the object (anchor.cell: column, row): this example's in gold where the object is, the others pale
  const A = meta.anchors.find((a) => a.pick) || meta.anchors[0];
  const anchorHand = (a, mat, parent) => {
    const h = robot(mat);
    h.nodes.forEach((nd, j) => { nd.visible = a.nodes.includes(j); });
    a.nodes.forEach((j, k) => { h.nodes[j].position.set(...a.p[k]); h.nodes[j].quaternion.set(...a.q[k]); });
    parent.add(h.root);
    return h.root;
  };
  const hand = anchorHand(A, mats.gold, objFrame);
  const AZ1 = VIEW.s1?.az ?? -2.45, AZ_G = AZ1 + 0.04 * HANDS_T, GAL = meta.gallery || { x: 0.34, y: 0.3 };
  const galRight = V(Math.sin(AZ_G), 0, -Math.cos(AZ_G));
  const [c0, r0] = A.cell;
  const nCols = Math.max(...meta.anchors.map((a) => a.cell[0])) + 1, nRows = Math.max(...meta.anchors.map((a) => a.cell[1])) + 1;
  const galOff = (a, k) => { const [c, r] = a.cell; return V().addScaledVector(galRight, (c - c0) * GAL.x * k).add(V(0, -(r - r0) * GAL.y * k, 0)); };
  const galMid = (k) => V().addScaledVector(galRight, ((nCols - 1) / 2 - c0) * GAL.x * k).add(V(0, -((nRows - 1) / 2 - r0) * GAL.y * k, 0));
  const gallery = meta.anchors.filter((a) => a !== A).map((a) => {
    const g = new THREE.Group(); g.quaternion.copy(objQuat); scene.add(g);
    const o = new THREE.Mesh(objGeo, mats.objCopy); o.castShadow = true; g.add(o);
    anchorHand(a, mats.goldPale, g);
    return { g, a };
  });

  // 2: furniture, destination, stances, paths
  const tableG = group(...(meta.table || []).map((b) => boxMesh(b, mats.wood)));
  const destBoxes = meta.dests ? meta.dests[meta.dest].furniture : [];
  const destG = group(...destBoxes.map((b) => boxMesh(b, mats.shelf)));
  const placeGhost = meta.place_pose ? new THREE.Mesh(objGeo, mats.place) : null;
  if (placeGhost) { placeGhost.position.set(...meta.place_pose.p); placeGhost.quaternion.set(...meta.place_pose.q); destG.add(placeGhost); }
  const footGeo = (() => { const s = new THREE.Shape(); const w = 0.05, l = 0.12, r = 0.045;
    s.moveTo(-l + r, -w); s.lineTo(l - r, -w); s.quadraticCurveTo(l, -w, l, -w + r); s.lineTo(l, w - r); s.quadraticCurveTo(l, w, l - r, w);
    s.lineTo(-l + r, w); s.quadraticCurveTo(-l, w, -l, w - r); s.lineTo(-l, -w + r); s.quadraticCurveTo(-l, -w, -l + r, -w);
    return new THREE.ShapeGeometry(s, 6).rotateX(-Math.PI / 2); })();
  const footMat = new THREE.MeshBasicMaterial({ color: C.ink, transparent: true, opacity: 0.0, depthWrite: false });
  const stance = (st) => {
    const g = new THREE.Group(), fwd = V(Math.cos(st.yaw), 0, -Math.sin(st.yaw)), side = V(fwd.z, 0, -fwd.x);
    for (const s of [-1, 1]) { const f = new THREE.Mesh(footGeo, footMat); f.position.copy(side).multiplyScalar(0.11 * s).addScaledVector(fwd, 0.02); f.position.y = 0.004; f.rotation.y = st.yaw; g.add(f); }
    g.position.set(st.p[0], 0, st.p[2]);
    scene.add(g);
    return g;
  };
  const stances = [stance(meta.stances.start), stance(meta.stances.a), stance(meta.stances.dest)];
  const beadGeo = new THREE.SphereGeometry(1, 14, 10);
  const trail = (pts, color, r, every) => {
    const P = pts.map((p) => V(...p)), idx = P.map((_, i) => i).filter((i) => i % every === 0);
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.45, emissive: color, emissiveIntensity: 0.35, transparent: true });
    const beads = new THREE.InstancedMesh(beadGeo, mat, Math.max(1, idx.length)), mx = new THREE.Matrix4();
    idx.forEach((i, k) => beads.setMatrixAt(k, mx.makeScale(r, r, r).setPosition(P[i])));
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(P), new THREE.LineBasicMaterial({ color, transparent: true }));
    beads.frustumCulled = line.frustumCulled = false;
    scene.add(beads, line);
    return { beads, line, P, idx, mat, lmat: line.material };
  };
  const rootTrail = trail(meta.paths.root.map((p) => [p[0], 0.012, p[2]]), C.green, 0.016, 3);
  const wristTrail = trail(meta.paths.wrist, C.red, 0.011, 2);
  const wristTrail2 = meta.paths.wrist2 ? trail(meta.paths.wrist2, C.rose, 0.011, 2) : null;
  const objLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(meta.paths.object.map((p) => V(...p))),
    new THREE.LineDashedMaterial({ color: C.path, dashSize: 0.05, gapSize: 0.035, transparent: true }));
  objLine.computeLineDistances(); objLine.frustumCulled = false;
  scene.add(objLine);

  // 3: the body from the sparse targets, its tracked root (and wrist), the object where it will be
  const trk = robot(mats.clay); scene.add(trk.root);
  const W = meta.hand_nodes?.[0];   // the grasping wrist (a tracked wrist: SMPL-X)
  const ringMat = (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, depthTest: false });
  const rootRing = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.011, 8, 48).rotateX(Math.PI / 2), ringMat(C.green));
  const wristRing = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.007, 8, 32), ringMat(C.red));
  const targetBead = new THREE.Mesh(beadGeo, new THREE.MeshBasicMaterial({ color: C.red, transparent: true }));
  targetBead.scale.setScalar(0.022);
  const tether = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(), V()]), new THREE.LineBasicMaterial({ color: C.red, transparent: true, depthTest: false }));
  [rootRing, wristRing, tether].forEach((m) => { m.renderOrder = 6; m.frustumCulled = false; });
  scene.add(rootRing, wristRing, targetBead, tether);
  const objGhost = new THREE.Mesh(objGeo, mats.objWire); scene.add(objGhost);

  // footsteps: planned ones (meta.footsteps: each where and when a foot comes down), or found in the final motion
  const footprint = (s) => {
    const m = new THREE.Mesh(footGeo, new THREE.MeshBasicMaterial({ color: C.ink, transparent: true, opacity: 0, depthWrite: false }));
    m.position.set(s.x, 0.005, s.z); m.rotation.y = s.yaw; m.scale.set(0.95, 1, 0.8);
    scene.add(m);
    return { ...s, m };
  };
  const planned = meta.footsteps ? meta.footsteps.map((f) => ({ k: f.k, foot: f.side, x: f.p[0], z: f.p[2], yaw: f.yaw })) : null;
  const steps3 = planned ? planned.map(footprint) : [];
  const steps4 = (planned || (() => {   // each time a foot of the final motion comes to rest on the floor
    const out = [], p = V(), pt = V(), prev = V();
    for (const [ankle, toe] of [[3, 4], [7, 8]]) {
      let down = false, minY = Infinity;
      for (let k = 0; k < fin.F; k++) { sample(fin, k, toe, pt); minY = Math.min(minY, pt.y); }
      for (let k = 1; k < fin.F; k++) {
        sample(fin, k, ankle, p); sample(fin, k - 1, ankle, prev); sample(fin, k, toe, pt);
        const v = Math.hypot(p.x - prev.x, p.z - prev.z) * fin.fps, on = pt.y < minY + 0.03 && v < 0.2;
        const x = (p.x + pt.x) / 2, z = (p.z + pt.z) / 2, lastF = out.findLast((o) => o.foot === ankle);
        if (on && !down && (!lastF || Math.hypot(x - lastF.x, z - lastF.z) > 0.12)) out.push({ k, foot: ankle, x, z, yaw: Math.atan2(-(pt.z - p.z), pt.x - p.x) });
        down = on;
      }
    }
    return out.sort((a, b) => a.k - b.k);
  })()).map(footprint);

  // 4: the final demonstration, the object in the hand(s)
  const fbot = robot(mats.final); scene.add(fbot.root);
  const objMat4 = mats.obj.clone(), glow = new THREE.Color(C.gold).multiplyScalar(0.25), NONE = new THREE.Color(0);   // (it glows gold while held)
  const objFinal = new THREE.Mesh(objGeo, objMat4); objFinal.castShadow = true; scene.add(objFinal);

  // ---- labels over the stage, placed by projecting a point
  const labels = [];
  const label = (html, at, layer, cls = "") => {
    const e = el("span", `lab ${cls}`, html);
    const L = { e, at, layer, anchor: cls.includes("side") ? "-100%, -50%" : "-50%, -100%" }; labels.push(L); return L;
  };
  (meta.ui.s2.labels || []).forEach((l) => label(l.html, V(...l.at), l.layer));
  const galLabels = meta.anchors.map((a, i) => ({ a, L: label(a.label || `anchor ${i + 1}`, V(), "gallery", a === A ? "pick" : "") }));

  // ---- step 5: every row x column, one tile each, instanced; loaded on the way
  let grid = null;
  const GR = meta.grid;
  // the grid's chairs: object.glb, then any other geometry (meta.objects; a variant's obj_geo picks one)
  const geoOf = (gltf) => { let g; gltf.scene.traverse((o) => { if (o.isMesh && !g) g = o.geometry; }); g.deleteAttribute("color"); if (!g.attributes.normal) g.computeVertexNormals(); return g; };
  const gridReady = Promise.all([loadMotion(DATA + "grid.bin.gz"), ...(meta.objects || []).slice(1).map((f) => loader.loadAsync(DATA + f).then(geoOf))])
    .then(([gm, ...geos]) => { grid = buildGrid(gm, [objGeo, ...geos]); }).catch((e) => console.warn("method: grid", e));
  function buildGrid(gm, objGeos) {
    // one cell per row and column. Each demonstration sits centred in its cell, so a cell is as big as the largest
    // demonstration. Seen from -z, columns run along -x and rows along -z; the cell of this example stays where the
    // example is.
    const V5 = meta.variants, nr = GR.rows.length, ncol = GR.cols.length;
    const bc = (v) => V((v.bounds[0][0] + v.bounds[1][0]) / 2, 0, (v.bounds[0][2] + v.bounds[1][2]) / 2);
    const ext = V5.reduce((e, v) => [Math.max(e[0], v.bounds[1][0] - v.bounds[0][0]), Math.max(e[1], v.bounds[1][2] - v.bounds[0][2])], [0, 0]);
    const px = ext[0] + 0.9, pz = ext[1] + 0.9;
    const cell = (r, c) => V(-c * px, 0, -r * pz);
    const ref = V5.find((v) => v.r === GR.r0 && v.c === GR.c0), o0 = cell(GR.r0, GR.c0).sub(bc(ref));
    const tiles = V5.map((v) => ({ v, r: v.r, c: v.c, off: cell(v.r, v.c).sub(bc(v)).sub(o0), mid: cell(v.r, v.c).sub(o0), base: v.grid[0], count: v.grid[1] }));
    const nodes = meta.grid_nodes, nt = tiles.length;
    // its own materials: the layers of steps 1-4 fade theirs out while this one fades in
    const gmat = { body: mats.final.clone(), obj: mats.obj.clone(), wood: mats.wood.clone(), shelf: mats.shelf.clone(), card: std(C.card, { roughness: 0.95 }) };
    const parts = nodes.map((j) => {
      let geo; robotGltf.scene.getObjectByName(`r${String(j).padStart(2, "0")}`).traverse((o) => { if (o.isMesh && !geo) geo = o.geometry; });
      const im = new THREE.InstancedMesh(geo, gmat.body, nt);
      im.castShadow = im.receiveShadow = true; im.frustumCulled = false;
      scene.add(im);
      return im;
    });
    const objIms = objGeos.map((geo) => { const im = new THREE.InstancedMesh(geo, gmat.obj, nt); im.castShadow = true; im.frustumCulled = false; scene.add(im); return im; });
    const cards = new THREE.InstancedMesh(new THREE.BoxGeometry(px - 0.35, 0.01, pz - 0.35), gmat.card, nt);
    cards.receiveShadow = true; cards.frustumCulled = false; scene.add(cards);
    const boxes = [];
    tiles.forEach((t) => { t.boxes = []; t.v.table.forEach((b) => boxes.push([b, t, "wood"])); t.v.furniture.forEach((b) => boxes.push([b, t, t.v.kind === "shelf" ? "shelf" : "wood"])); });
    const boxIm = {};
    for (const kind of ["wood", "shelf"]) {
      const list = boxes.filter((b) => b[2] === kind);
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), gmat[kind], Math.max(1, list.length));
      im.count = list.length;
      im.castShadow = im.receiveShadow = true; im.frustumCulled = false;
      list.forEach(([b, t], i) => { t.boxes.push([kind, i, b]); });
      scene.add(im);
      boxIm[kind] = im;
    }
    // headers: the columns over the grid, the rows along it
    GR.cols.forEach((t, c) => label(t[0].toUpperCase() + t.slice(1), cell(0, c).sub(o0).add(V(0, 0.02, pz * 0.5)), "gridHead", "head"));
    GR.rows.forEach((t, r) => label(t, cell(r, 0).sub(o0).add(V(px * 0.5 + 0.2, 0.02, 0)), "gridHead", "head side"));
    // a row made of two (drag, then pull): a lighter head over each part
    (GR.groups || []).forEach((g) => label(g.text, cell(g.r, (g.c[0] + g.c[1] - 1) / 2).sub(o0).add(V(0, 0.02, pz * 0.5)), "gridHead", "head sub"));
    const center = cell((nr - 1) / 2, (ncol - 1) / 2).sub(o0), rowC = cell(GR.r0, (ncol - 1) / 2).sub(o0);
    attachLabels();
    return { tiles, parts, objIms, cards, boxIm, gmat, nodes, gm, px, pz, center, rowC, r0: GR.r0, c0: GR.c0, ncol, hover: [-1, -1], focus: null, focusP: V() };
  }
  // (a tile that is not the one hovered or clicked dims: toward the dark stage)
  const _p = V(), _q = new THREE.Quaternion(), _s = V(), _m = new THREE.Matrix4(), _cA = new THREE.Color(1, 1, 1), _cD = new THREE.Color(0.32, 0.32, 0.32);
  const dim0 = (G, t) => (G.hover[0] >= 0 && (G.hover[0] !== t.r || G.hover[1] !== t.c)) || (G.focus && (G.focus[0] !== t.r || G.focus[1] !== t.c));
  function drawGrid(tsec, s, show) {
    const G = grid;
    G.parts.forEach((im) => { im.visible = show > 0.01; });
    G.objIms.forEach((im) => { im.visible = show > 0.01; });
    G.cards.visible = show > 0.01;
    G.boxIm.wood.visible = G.boxIm.shelf.visible = show > 0.01;
    if (show <= 0.01) return new Set();
    Object.values(G.gmat).forEach((mt) => fadeMat(mt, show));
    const shown = new Set();
    G.tiles.forEach((t, i) => {
      // the chosen tile first, then its row, then every tile
      const at = t.r === G.r0 && t.c === G.c0 ? 0 : t.r === G.r0 ? 1.0 + 0.12 * Math.abs(t.c - G.c0) : 2.6 + 0.08 * (Math.abs(t.r - G.r0) + Math.abs(t.c - G.c0));
      const sc = reduced ? 1 : ease(s, at, at + 0.5);
      G.cards.setMatrixAt(i, _m.compose(_p.copy(t.mid).setY(0.004), _q.identity(), _s.set(1, 1, 1).multiplyScalar(Math.max(1e-4, sc))));
      G.cards.setColorAt(i, dim0(G, t) ? _cD : _cA);
      if (sc > 0.5) shown.add(`${t.r},${t.c}`);
      const f = ((tsec * G.gm.fps) % (t.count + 8));
      const dim = dim0(G, t);
      const focused = G.focus && G.focus[0] === t.r && G.focus[1] === t.c;
      G.nodes.forEach((j, k) => {
        sample(G.gm, f, k, _p, _q, t.base, t.count);
        _p.add(t.off);
        if (focused && k === 0) G.focusP.copy(_p);   // (the camera follows its pelvis)
        G.parts[k].setMatrixAt(i, _m.compose(_p, _q, _s.setScalar(Math.max(1e-4, sc))));
        G.parts[k].setColorAt(i, dim ? _cD : _cA);
      });
      sample(G.gm, f, G.nodes.length, _p, _q, t.base, t.count);
      _p.add(t.off);
      G.objIms.forEach((im, k) => {   // (its own chair; the others' instance of this tile is hidden)
        im.setMatrixAt(i, _m.compose(_p, _q, _s.setScalar(k === (t.v.obj_geo || 0) ? Math.max(1e-4, sc) * (t.v.obj_scale || 1) : 0)));
        im.setColorAt(i, dim ? _cD : _cA);
      });
      for (const [kind, j, b] of t.boxes) {
        _q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, b.yaw);
        _p.set(...b.c).add(t.off);
        _s.set(b.s[0], b.s[1], b.s[2]).multiplyScalar(Math.max(1e-4, sc));
        _p.y = b.c[1] * sc;
        G.boxIm[kind].setMatrixAt(j, _m.compose(_p, _q, _s));
        G.boxIm[kind].setColorAt(j, dim ? _cD : _cA);
      }
    });
    for (const im of [...G.parts, ...G.objIms, G.cards, G.boxIm.wood, G.boxIm.shelf]) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
    return shown;
  }

  // ---- what each step shows: a target opacity per layer and step; the shown opacity eases toward it
  const SHOW = {
    cand: [1, 0, 0, 0, 0], hands: [1, 0, 0, 0, 0], anchor: [1, 0.85, 0, 0, 0], objRest: [1, 1, 0, 0, 0], objGhost: [0, 0, 1, 0, 0],
    objFinal: [0, 0, 0, 1, 0], table: [0, 1, 1, 1, 0], dest: [0, 1, 1, 1, 0], stances: [0, 1, 0.3, 0.2, 0], root: [0, 1, 0.55, 0.12, 0],
    wrist: [0, 1, 0.9, 0.15, 0], objPath: [0, 1, 0.45, 0.12, 0], track: [0, 0, 1, 0, 0], marks: [0, 0, 1, 0, 0], final: [0, 0, 0, 1, 0],
    feet3: [0, 0, 1, 0, 0], feet: [0, 0, 0, 1, 0], grid: [0, 0, 0, 0, 1], gridHead: [0, 0, 0, 0, 1], planLab: [0, 1, 0, 0, 0],
  };
  if (placeGhost) SHOW.dest = [0, 1, 0.5, 0, 0];   // (the place the chair goes: a ghost, gone once it is carried there)
  const op = Object.fromEntries(Object.keys(SHOW).map((k) => [k, 0]));
  const fadeMat = (mat, o, base = 1) => { mat.opacity = o * base; mat.depthWrite = o > 0.6 && base >= 1; mat.transparent = o < 0.999 || base < 1; };

  // ---- the camera this stage wants
  const planC = V(...meta.stances.a.p).add(V(...meta.stances.dest.p)).add(V(...meta.stances.start.p)).multiplyScalar(1 / 3).setY(0.55);
  const pelvis = V();
  const v1 = VIEW.s1 || { r: 0.62, el: 0.38, r_gal: 1.15, el_gal: 0.22 }, v2 = VIEW.s2 || { r: 6.4, el: 0.92 }, v34 = VIEW.s34 || { r: 4.4, el: 0.4, y: 0.8 };
  function aim(n, s) {
    const w = cam.want;
    if (n === 1) {   // around the object, then back to see the anchors lined up
      const g = reduced ? 1 : ease(s, HANDS_T + 0.3, HANDS_T + 1.5);
      const fit = (wd) => (wd / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.max(1, camera.aspect) * 1.15;
      w.tgt.copy(objPos).add(V(0, 0.03 + (v1.tgt_y || 0), 0)).add(galMid(g));
      w.r = mix(v1.r, Math.max(fit(nCols * GAL.x + 0.2), v1.r_gal), g); w.el = mix(v1.el, v1.el_gal, g);
      w.az = AZ1 + (reduced ? 0.3 : 0.04 * Math.min(s, HANDS_T));
    }
    else if (n === 2) { w.tgt.copy(planC); w.r = v2.r; w.el = v2.el; w.az = v2.az ?? -2.05; }
    else if (n === 3 || n === 4) { w.tgt.copy(pelvis).lerp(planC, 0.35).setY(v34.y); w.r = v34.r; w.el = v34.el; w.az = v34.az ?? -2.15; }
    else if (grid) {
      const G = grid, k = ease(s, 0.1, 1.6), k2 = ease(s, 2.0, 3.3);
      if (G.focus) {   // close to the demonstration clicked, following it: the hands and the object can be seen
        w.tgt.copy(G.tiles.find((t) => t.r === G.focus[0] && t.c === G.focus[1]).mid).lerp(G.focusP, 0.75).setY(0.75);
        w.r = 3.4; w.el = 0.42; w.az = -1.9;
      }
      else {
        const fit = (wd) => (wd / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / Math.max(1, camera.aspect) * 1.08;
        const wd = G.ncol * G.px + 3.5;
        // (the grid's left edge, seen from -z, is +x: room there for the row headers)
        w.tgt.copy(planC).lerp(G.rowC, k).lerp(G.center, k2).setY(0).add(V(2.4 * k, 0, 0));
        w.r = mix(mix(7, fit(wd), k), fit(wd) * 1.1, k2); w.el = mix(0.8, 1.08, k); w.az = -Math.PI / 2;
      }
    }
  }

  // ---- entering a step; the grid's hover and focus
  const API = {
    enter(n) {
      ctx.user.az = ctx.user.el = 0;
      if (n !== 4) steps4.forEach((f) => { f.shown = false; });
      if (n !== 3) steps3.forEach((f) => { f.shown = false; });
      if (grid) { grid.focus = null; grid.hover = [-1, -1]; }
    },
    hover(r, c) { if (grid) grid.hover = [r, c]; },
    focus(r, c) {
      if (!grid) return;
      grid.focus = grid.focus && grid.focus[0] === r && grid.focus[1] === c ? null : [r, c];
      ro.cells?.forEach((b) => b.setAttribute("aria-pressed", String(!!grid.focus && +b.dataset.r === grid.focus[0] && +b.dataset.c === grid.focus[1])));
    },
  };
  function attachLabels() { if (scene.parent) labels.forEach((L) => { if (!L.e.parentNode) labelsEl.append(L.e); }); }

  // ---- one frame of this stage
  const q = new THREE.Quaternion(), wp = V();
  let lastShown = -1;
  function update(n, s, dt) {
    for (const k in SHOW) op[k] += (SHOW[k][n - 1] - op[k]) * Math.min(1, dt * 5);
    const motionT = reduced ? fin.dur * 0.45 : (s * SPEED) % (fin.dur + 1.2);
    const key = Math.min(fin.F - 1, motionT * fin.fps);

    // 1: candidates appear, filters drop them, the anchors stay and turn into hands
    candLines.visible = op.cand > 0.01;
    if (candLines.visible) {
      const s1 = n === 1 ? s : 99, keepK = ease(s1, KEEP_T, KEEP_T + 0.5), handsK = ease(s1, HANDS_T, HANDS_T + 0.8);
      for (let i = 0; i < nc; i++) {
        const w = why[i];
        let a = ease(s1, appearAt[i], appearAt[i] + 0.35) * lineAlpha;
        _c.copy(cGrey);
        if (w > 0) {
          const t0 = DROP_T[w] ?? 2.6, d = seg(s1, t0, t0 + 0.25), gone = ease(s1, t0 + 0.2, t0 + 0.75);
          _c.lerp(cDrop, d * (1 - gone)); a *= 1 - gone; if (d > 0) a = Math.max(a, Math.max(FLASH[w] ?? 0.7, lineAlpha) * d * (1 - gone));
        } else { _c.lerp(cGold, keepK); a = mix(a, 1, keepK) * (1 - handsK); }   // (the anchors' lines give way to their hands)
        a *= op.cand;
        for (let b = 0, o = i * BONES.length * 8; b < BONES.length * 2; b++, o += 4) { lc[o] = _c.r; lc[o + 1] = _c.g; lc[o + 2] = _c.b; lc[o + 3] = a; }
      }
      candCol.needsUpdate = true;
      if (n === 1 && ro.count) {
        const left = s1 < 2.2 ? Math.round(nc * ease(s1, 0.1, 2.1)) : remaining(s1);
        ro.count.textContent = String(s1 >= KEEP_T + 0.3 ? anchorCount(meta) : left);
        ro.rows.forEach((r, i) => r.classList.toggle("on", s1 >= (i < FIL.length ? DROP_T[FIL[i].code] : KEEP_T) + 0.3));
        if (s1 >= KEEP_T + 0.3) ro.countText.innerHTML = meta.ui.s1.kept_big;
      }
    }
    const handsK = n === 1 ? ease(s, HANDS_T, HANDS_T + 0.8) : 1;
    const galK = n === 1 ? ease(s, HANDS_T + 0.3, HANDS_T + 1.5) : 1;
    galLab = n === 1 ? ease(s, HANDS_T + 1.3, HANDS_T + 1.9) : 0;
    const oh = op.anchor * handsK, os = op.hands * handsK;
    hand.visible = oh > 0.01; fadeMat(mats.gold, oh);
    fadeMat(mats.goldPale, os); fadeMat(mats.objCopy, os);
    gallery.forEach(({ g, a }) => { g.visible = os > 0.01; g.position.copy(objPos).add(galOff(a, galK)); });
    galLabels.forEach(({ a, L }) => { L.at.copy(objPos).add(galOff(a, galK)).add(V(0, meta.ui.s1.label_dy ?? 0.15, 0)); });
    objRest.visible = op.objRest > 0.01; fadeMat(mats.obj, op.objRest);

    // 2: the table rises, the destination appears, stances, then the paths in time order
    const s2 = n === 2 ? s : 99;
    const grow = (g, k) => { g.visible = k > 0.01; g.scale.y = Math.max(1e-3, k); g.position.y = 0; };
    grow(tableG, op.table * (n === 2 ? ease(s2, 0.1, 0.9) : 1)); fadeMat(mats.wood, op.table);
    grow(destG, op.dest * (n === 2 ? ease(s2, 0.5, 1.3) : 1)); fadeMat(mats.shelf, op.dest); fadeMat(mats.place, op.dest, 0.3);
    footMat.opacity = 0.55 * op.stances * (n === 2 ? ease(s2, 1.1, 1.8) : 1);
    stances.forEach((g) => { g.visible = footMat.opacity > 0.01; });
    const drawK = n === 2 ? ease(s2, 2.0, 7.5) : 1, drawKey = drawK * (meta.frames - 1);
    const shade = (tr, o, from = 0) => {
      const cnt = tr.idx.filter((i) => i + from <= drawKey).length;
      tr.beads.count = cnt; tr.line.geometry.setDrawRange(0, Math.max(0, Math.min(tr.P.length, Math.floor(drawKey - from) + 1)));
      tr.mat.opacity = o; tr.lmat.opacity = 0.75 * o;
      tr.beads.visible = tr.line.visible = o > 0.01 && cnt > 0;
    };
    shade(rootTrail, op.root);
    shade(wristTrail, op.wrist, meta.paths.wrist_from);
    if (wristTrail2) shade(wristTrail2, op.wrist, meta.paths.wrist2_from);
    objLine.geometry.setDrawRange(0, Math.max(0, Math.floor(drawKey - meta.paths.object_from) + 1));
    objLine.material.opacity = op.objPath; objLine.visible = op.objPath > 0.01 && drawKey >= meta.paths.object_from;
    if (n === 2) {
      setPlayhead(drawKey);
      ro.rows?.forEach((r, i) => r.classList.toggle("on", s2 >= [0.9, 1.6, 1.8, 3.0, 4.2, 5.5][i] ?? 0.9 + 0.9 * i));
    }

    // 3: the body from the sparse targets
    trk.root.visible = op.track > 0.01; fadeMat(mats.clay, op.track);
    if (trk.root.visible) pose(trk, track, Math.min(key, track.F - 1));
    sample(track, Math.min(key, track.F - 1), 0, pelvis);
    const live = meta.ui.s3.live;
    const wk = Math.round(key) - meta.paths.wrist_from, hasT = !!live && wk >= 0 && wk < meta.paths.wrist.length;
    if (op.marks > 0.01) {
      rootRing.position.set(pelvis.x, 0.02, pelvis.z);
      if (live) {
        sample(track, key, W, wp, q);
        wristRing.position.copy(wp); wristRing.quaternion.copy(camera.quaternion);
        if (hasT) targetBead.position.set(...meta.paths.wrist[wk]);
        tether.geometry.attributes.position.setXYZ(0, wp.x, wp.y, wp.z);
        tether.geometry.attributes.position.setXYZ(1, targetBead.position.x, targetBead.position.y, targetBead.position.z);
        tether.geometry.attributes.position.needsUpdate = true;
      }
    }
    rootRing.visible = op.marks > 0.01; rootRing.material.opacity = op.marks;
    wristRing.visible = targetBead.visible = tether.visible = op.marks > 0.01 && hasT;
    wristRing.material.opacity = targetBead.material.opacity = op.marks; tether.material.opacity = 0.8 * op.marks;
    objGhost.visible = op.objGhost > 0.01; mats.objWire.opacity = 0.3 * op.objGhost;
    if (objGhost.visible) { sample(fin, key, OBJ, objGhost.position, objGhost.quaternion); }
    steps3.forEach((f) => {
      if (n === 3 && key >= f.k) f.shown = true;
      if (n === 3 && key < 2 && f.k > 0) f.shown = false;
      f.m.material.opacity = (f.shown ? 0.22 : 0) * op.feet3; f.m.visible = f.m.material.opacity > 0.005;
    });
    if (n === 3) {
      setPlayhead(key);
      if (live) {
        const E = meta.events, ph = key < meta.phases[1][1] ? 0 : key < E.touch ? 1 : 2;
        ro.rows?.forEach((r, i) => r.classList.toggle("on", i === ph));
        if (ro.count) { ro.count.textContent = String(live.count[ph]); ro.now.textContent = live.now[ph]; }
        const e = meta.wrist_err_cm[Math.round(key)];
        if (ro.err) ro.err.querySelector("em").textContent = e == null ? "–" : `${e.toFixed(1)} cm`;
      } else ro.rows?.forEach((r, i) => r.classList.toggle("on", s >= 0.6 + 0.8 * i));
    }

    // 4: the final demonstration, footsteps, the checks
    fbot.root.visible = op.final > 0.01; fadeMat(mats.final, op.final);
    if (fbot.root.visible) pose(fbot, fin, key);
    objFinal.visible = op.objFinal > 0.01; fadeMat(objMat4, op.objFinal);
    if (objFinal.visible) {
      sample(fin, key, OBJ, objFinal.position, objFinal.quaternion);
      const inHand = meta.contacts[Math.round(key)] === 1;
      objMat4.emissive.copy(inHand ? glow : NONE);
    }
    steps4.forEach((f) => {
      if (n === 4 && key >= f.k) f.shown = true;
      if (n === 4 && key < 2 && f.k > 0) f.shown = false;
      f.m.material.opacity = (f.shown ? 0.13 : 0) * op.feet; f.m.visible = f.m.material.opacity > 0.005;
    });
    if (n === 4) {
      setPlayhead(key);
      ro.checks?.forEach(([k, r], i) => { if (key >= Math.min(k, fin.F - 2) - 0.5) ro.passed.add(i); r.classList.toggle("on", ro.passed.has(i)); });
    }

    // 5: the grid
    if (grid) {
      const shown = drawGrid(n === 5 ? s * SPEED : 0, n === 5 ? s : 0, op.grid);
      if (n === 5 && ro.count && shown.size !== lastShown) {
        lastShown = shown.size;
        const now = meta.ui.s5.now || ["this one", "one row, every column", "every row, every column"];
        ro.count.textContent = String(shown.size);
        ro.now.textContent = shown.size <= 1 ? now[0] : shown.size <= GR.cols.length ? now[1] : now[2];
        ro.cells?.forEach((b) => b.classList.toggle("on", shown.has(`${b.dataset.r},${b.dataset.c}`)));
        ro.pass.classList.toggle("on", shown.size >= meta.variants.length);
      }
    }
    if (n !== 5) lastShown = -1;
    const big = op.grid > 0.5 && !!grid;
    return { big, extent: VIEW.shadow || 4.5, center: big ? grid.center : (n >= 3 ? pelvis : planC) };
  }
  let galLab = 0;
  function labelOpacity(L, n, s) {
    return L.layer === "gridHead" ? op.gridHead * (grid && !grid.focus ? ease(n === 5 ? s : 0, 2.6, 3.4) : 0)
      : L.layer === "gallery" ? op.hands * galLab : op[L.layer] ?? 0;
  }
  objGhost.quaternion.copy(objQuat);
  return {
    M: { meta }, API, labels, update, aim, labelOpacity,
    attach() { world.add(scene); attachLabels(); for (const k in op) op[k] = 0; },
    detach() { world.remove(scene); labels.forEach((L) => L.e.remove()); },
    gridReady,
  };
}
