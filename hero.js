// The first screen: one synthetic demonstration, played in 3D like a video.
//
// It opens with the scene over the whole screen behind the title, the robot already at work. As the page scrolls
// through the sticky runway, the title rises and fades while the scene's frame smoothly scales and glides into its
// slot on the left of the docked layout (as on HALO's first screen), with the demonstration going on from where it is
// beside the stack (stack.js) on the same clock. The final stretch of the runway holds the docked layout steady before
// the page moves on; scrolling back to the top expands the scene back behind the title.
//
// What plays is a programme: its seconds map onto the story's p in [0, 1] (PROG), and p drives the rest: the
// motion's time, the camera, what is visible, which layer of the stack is open.
//   0.07   lead-in    the opening view (only when the page loads scrolled, docked from the start)
//   0.10   Part I     grasp candidates appear around the door's rim; filtering keeps the anchors in its pull recess;
//                     then the anchors on the plush toy, the detergent jug, its cap and the drawer show. The robot
//                     stands meanwhile
//   0.27   Part II    root and right wrist paths are drawn; the robot walks to the machine and pulls the door open
//   0.42   Combine    the long task: take the plush toy from the rack and drop it into the drum, fetch the jug,
//                     unscrew its cap, open the drawer, pour, close the drawer, close the door
//   0.985  the end    a moment on the last frame, the stack showing the whole task; then it starts over at Part I
// Behind the title only the motion plays (0.27 to 0.985, round and round), without what Parts I and II draw into
// the scene, and from a camera that begins on the opening view.
//
// The scene is exported by tools/export_hero.py into media/hero:
//   scene.glb   robot, washer, toy, jug and cap, one node per body, with the motion baked in two clips ("robot", "scene")
//   room.spz    the laundry room as Gaussian splats, cut down to the machine row, the floor in front of it and the
//               garment rack opposite
//   scene.json  the motion's phases and steps, the root and wrist paths, the grasp anchors on the objects, and for the
//               stack what each hand is anchored on and when a foot is in the air
// Its frame: x along the row of machines, y up from the floor, z from the machines into the room, in metres.
import * as THREE from "three";
import { makeStack, POINTS, FIG, bodyBasis } from "./stack.js";
import { hex } from "./palette.js";   // the page's colours, from site.css

const ASSETS = { glb: "media/hero/scene.glb", splat: "media/hero/room.spz", meta: "media/hero/scene.json" };
const CHAPTERS = [0, 0.10, 0.27, 0.42];           // where in p each chapter starts: the lead-in, Part I, Part II, Combine
const FLY_END = 0.78;                             // share of the sticky runway over which the scene scales into its slot
const FLY_SMOOTH = 18;                            // damping rate (1/s): tight to trackpads, fluid on notched wheels
const LEAD = 1.0, INTRO = 7.5, HOLD = 1.8;        // seconds of the programme that are not the motion's: see PROG
const CUT_IN = 120, CUT_OUT = 340;                // ms: where the programme jumps, the scene dips into the frame's sky

const section = document.querySelector(".scrolly"), sticky = section.querySelector(".sticky");
const canvas = document.querySelector("#hero-canvas"), slot = document.querySelector("#hero-slot"), screenEl = document.querySelector("#hero-screen");
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---- small helpers
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const seg = (x, a, b) => clamp01((x - a) / (b - a));
const smooth = (x) => x * x * (3 - 2 * x);
const ease = (x, a, b) => smooth(seg(x, a, b));
const mix = (a, b, t) => a + (b - a) * t;
const inOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---- the scene's frame. It is the whole sticky box behind the title and the slot of the docked layout after the
// fly, and in between a blend of the two; site.css places the frame, and the canvas in it, from the variables set
// here. The canvas itself always has the sticky box's size: the scene is drawn into the frame's part of it.
// `flyTarget` is where the scroll wants the frame (0..1), `fly` where it is (smoothed to follow scroll).
const box = { W: 0, H: 0, x: 0, y: 0, w: 0, h: 0, r: 0 };  // the sticky box's size; the slot in it and its corner radius
const frame = { x: 0, y: 0, w: 1, h: 1, e: 0, key: "" };   // where the frame is, in the sticky box; e: how far it is docked
let docked = false, fly = 0, flyTarget = 0;
function scrollTarget() {
  const span = Math.max(1, section.offsetHeight - innerHeight);
  return clamp01((scrollY - section.offsetTop) / Math.max(1, span * FLY_END));
}
function measure() {
  const a = sticky.getBoundingClientRect(), b = slot.getBoundingClientRect();
  Object.assign(box, { W: sticky.clientWidth, H: sticky.clientHeight, x: b.left - a.left, y: b.top - a.top, w: b.width, h: b.height,
    r: parseFloat(getComputedStyle(slot).borderTopLeftRadius) || 0 });
  sticky.style.setProperty("--fw", `${box.W}px`);
  sticky.style.setProperty("--fh", `${box.H}px`);
  frame.key = "";
}
function layout() {                                       // the title rises and fades first, then the frame scales into its slot
  const out = ease(fly, 0, 0.38), e = inOut(seg(fly, 0.16, 1));
  const x = Math.round(box.x * e), y = Math.round(box.y * e), w = Math.round(mix(box.W, box.w, e)), h = Math.round(mix(box.H, box.h, e));
  const key = `${x} ${y} ${w} ${h} ${out.toFixed(3)} ${e.toFixed(4)}`;
  if (key !== frame.key && w > 0 && h > 0) {
    Object.assign(frame, { x, y, w, h, e, key });
    const set = (name, value) => sticky.style.setProperty(name, value);
    set("--sx", `${x}px`); set("--sy", `${y}px`); set("--sw", `${w}px`); set("--sh", `${h}px`); set("--sr", `${(box.r * e).toFixed(1)}px`);
    set("--out", out.toFixed(3)); set("--dock", e.toFixed(4));
    section.classList.toggle("docked", e > 0.45);         // from here on the stack fades in and can be used, and the title is gone
  }
  return frame;
}
function advanceFly(dt) {                                 // true while the frame is catching up to the scroll
  if (fly === flyTarget) return false;
  if (reduced || Math.abs(flyTarget - fly) < 0.0008) { fly = flyTarget; return true; }
  fly += (flyTarget - fly) * (1 - Math.exp(-FLY_SMOOTH * dt));
  return true;
}

// ---- the chapter that plays: its layer's name in the stack is marked, and its words show under the frame. Until
// the scene plays (and without WebGL, where it never does), it is the first once the frame is docked
const lanes = [...document.querySelectorAll(".stage .lane")], caps = [...document.querySelectorAll(".dock-cap .cap")];
const stepLine = document.querySelector("#hero-step");
let chapter = -1;
function setChapter(c) {
  if (c === chapter) return;
  chapter = c;
  lanes.forEach((el, i) => el.setAttribute("aria-pressed", String(i + 1 === c)));   // chapter 1 is the first layer's, and so on
  caps.forEach((el, i) => el.classList.toggle("on", i + 1 === c));
}
let onDock = (d) => setChapter(d ? 1 : 0), onLane = (i) => setChapter(i);   // the scene takes both over when it plays
lanes.forEach((el, i) => el.addEventListener("click", () => onLane(i + 1)));

// ---- the scroll scrubs flyTarget smoothly from 0 to 1. Without the scene, a small loop of its own catches up
let lite = true, liteOn = false, liteLast = 0;
function liteLoop(ms) {
  const dt = liteLast ? Math.min(0.05, (ms - liteLast) / 1000) : 1 / 60;
  liteOn = lite && advanceFly(dt);
  liteLast = liteOn ? ms : 0;
  if (lite) layout();
  if (liteOn) requestAnimationFrame(liteLoop);
}
function followScroll() {
  flyTarget = scrollTarget();
  const d = docked ? flyTarget > 0.45 : flyTarget > 0.55;
  if (d !== docked) { docked = d; onDock(d); }
  if (lite && !liteOn && fly !== flyTarget) { liteOn = true; requestAnimationFrame(liteLoop); }
}
// A page down from the title (the space bar, too) would overshoot the runway and leave the docked layout cut off at
// the top: it goes to the runway's end instead, where the layout is whole and the next page down moves on
addEventListener("keydown", (ev) => {
  if (flyTarget >= 0.85 || ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey || !(ev.key === " " || ev.key === "PageDown")) return;
  if (ev.target.closest?.(ev.key === " " ? "button, input, textarea, select, summary, [contenteditable]" : "input, textarea, select, [contenteditable]")) return;
  ev.preventDefault();
  scrollTo({ top: section.offsetTop + section.offsetHeight - innerHeight, behavior: reduced ? "auto" : "smooth" });
});
let refit = () => { measure(); followScroll(); layout(); }; // until the 3D scene draws; then it sizes itself
new ResizeObserver(() => refit()).observe(sticky);
document.fonts?.ready.then(() => refit());                // the headings' font decides where the slot begins
addEventListener("load", () => refit());
measure();
followScroll();
fly = flyTarget;                                          // a page that loads scrolled starts right at its scroll position
layout();
addEventListener("scroll", followScroll, { passive: true });

// ---- the scene
let renderer;
try {
  // No multisampling: blending half a million splats once per sample costs most of the frame on a laptop's
  // built-in GPU (8 frames a second instead of 60, measured). The resolution below takes care of the edges.
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true });
} catch (e) {
  section.classList.add("nogl");  // the teaser image shows instead, and the paper's figure in the stack's place; the frame still flies
}
if (renderer) {
  start().catch((e) => {
    console.warn("hero: the 3D scene did not load; showing the teaser image", e);
    section.classList.remove("ready");
    section.classList.add("nogl");
  });
}

async function start() {
  const [{ GLTFLoader }, { MeshoptDecoder }, { RoomEnvironment }, { SparkRenderer, SplatMesh }] = await Promise.all([
    import("three/addons/loaders/GLTFLoader.js"), import("three/addons/libs/meshopt_decoder.module.js"),
    import("three/addons/environments/RoomEnvironment.js"), import("@sparkjsdev/spark")]);
  renderer.setClearColor(0x000000, 0);  // the frame's own light sky (--sky, --horizon) shows where the room has been cut away
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);
  let dirty = true;

  // the room: Gaussian splats, drawn by Spark, which sorts them in a worker and asks for a new frame when it is done
  const spark = new SparkRenderer({ renderer, onDirty: () => { dirty = true; } });
  scene.add(spark);
  // The splat's bytes are fetched here and handed over. Given a URL, Spark fetches from its worker, which cannot use
  // the download that index.html preloads, and the file would come down a second time.
  const splat = async () => {
    const r = await fetch(ASSETS.splat);
    if (!r.ok) throw new Error(`${ASSETS.splat}: ${r.status}`);
    const mesh = new SplatMesh({ fileBytes: new Uint8Array(await r.arrayBuffer()), fileName: ASSETS.splat.split("/").pop() });
    await mesh.initialized;
    return mesh;
  };
  const [gltf, meta, room] = await Promise.all([new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(ASSETS.glb), fetch(ASSETS.meta).then((r) => r.json()), splat()]);
  scene.add(room);

  // light for the robot and the washer: the room's ceiling lamp, soft light from all around, a shadow on the splat floor.
  // The light from all around is a texture that the renderer draws, so it is drawn again when a lost WebGL context
  // comes back: what was drawn into the lost one is gone, and a context can be lost this early (a browser whose
  // GPU process starts over while the page loads), which left the scene without that light for good
  const around = (r) => { const g = new THREE.PMREMGenerator(r), t = g.fromScene(new RoomEnvironment(), 0.04).texture; g.dispose(); return t; };
  scene.environment = around(renderer);
  scene.environmentIntensity = 0.55;
  canvas.addEventListener("webglcontextrestored", () => { scene.environment = around(renderer); dirty = true; });
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b3aa, 0.9));
  const sun = new THREE.DirectionalLight(0xfff6ea, 1.5);
  sun.target.position.set(0.4, 0, 1.4);
  sun.position.copy(sun.target.position).add(V(0.5, 5.4, 2.7));
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.2, near: 1, far: 12 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.01;
  sun.shadow.radius = 6;
  scene.add(sun, sun.target);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(5, 3.2).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.34, depthWrite: false }));
  shadow.position.set(0.5, 0.004, 2.4);  // the floor in front of the machines
  shadow.receiveShadow = true;
  shadow.renderOrder = 2;                // after the splats
  scene.add(shadow);

  // ---- the robot and the washer
  scene.add(gltf.scene);
  const robot = gltf.scene.getObjectByName("robot"), fixture = gltf.scene.getObjectByName("fixture");
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const glass = o.material.transparent;
    o.castShadow = !glass; o.receiveShadow = !glass;
    if (glass) { o.renderOrder = 3; o.material.depthWrite = false; }
  });
  const FPS = meta.fps;
  const clip = (name) => gltf.animations.find((c) => c.name === name);
  const player = (root, name) => { const m = new THREE.AnimationMixer(root); m.clipAction(clip(name)).play(); return m; };
  const DURATION = Math.min(meta.duration, clip("robot").duration, clip("scene").duration);
  const robotMixer = player(robot, "robot"), sceneMixer = player(fixture, "scene");
  const at = (mixer, t) => mixer.setTime(Math.max(0, Math.min(DURATION - 1e-3, t)));
  const pelvis = robot.getObjectByName("pelvis");
  const T = (frame) => frame / FPS, PH = meta.phases;

  // ---- the stack beside the scene. Its small figures need the robot's key points now and at other times of the
  // motion: the first are read from the robot that is drawn, the others from a copy of its nodes without the meshes,
  // which is set to the time asked for (once per time: the result is kept)
  const bones = robot.clone(true);
  const dropped = [];
  bones.traverse((o) => { if (o.name.endsWith("_geo")) dropped.push(o); });
  dropped.forEach((o) => o.removeFromParent());
  const bonesMixer = player(bones, "robot");
  const nodesOf = (root) => POINTS.map(([name]) => root.getObjectByName(name));
  const liveNodes = nodesOf(robot), boneNodes = nodesOf(bones), point = V();
  const read = (nodes, out) => {
    POINTS.forEach(([, offset = [0, 0, 0]], i) => { nodes[i].localToWorld(point.set(...offset)); out[3 * i] = point.x; out[3 * i + 1] = point.y; out[3 * i + 2] = point.z; });
    return out;
  };
  const poses = new Map(), live = new Float32Array(POINTS.length * 3);
  const pose = (t) => {
    const k = Math.round(t * 20);
    if (!poses.has(k)) { at(bonesMixer, k / 20); bones.updateMatrixWorld(true); poses.set(k, read(boneNodes, new Float32Array(POINTS.length * 3))); }
    return poses.get(k);
  };

  // ---- Part I: grasp candidates around the door's rim, in the door's own frame, so that they turn with the door.
  // That frame is MuJoCo's: x out of the machine, y towards the door's free edge, z up.
  const door = fixture.getObjectByName(meta.door.node);
  const GOLD = hex("--scene-gold"), RED = hex("--scene-red"), GREEN = hex("--root"), GREY = hex("--grey");   // for the scene's light ground
  const [, c1, c2] = meta.door.rim_centre, faceX = meta.door.face_x + 0.003;
  const onRim = (r, phi) => V(faceX, c1 + r * Math.cos(phi * Math.PI / 180), c2 + r * Math.sin(phi * Math.PI / 180));
  const anchors = meta.anchors.hook.map((a) => onRim(a.r, a.phi));
  const candidates = [...anchors];
  for (let phi = 52; phi < 372; phi += 13.5) candidates.push(onRim(0.262, phi));
  for (let phi = 20; phi < 380; phi += 40) candidates.push(onRim(0.2, phi + 9));
  const dot = new THREE.SphereGeometry(1, 16, 12);
  const marks = candidates.map((p, i) => {
    const kept = i < anchors.length;
    const m = new THREE.Mesh(dot, new THREE.MeshStandardMaterial({ color: kept ? GOLD : GREY, roughness: 0.4, emissive: kept ? GOLD : GREY, emissiveIntensity: kept ? 0.45 : 0.15 }));
    m.position.copy(p);
    door.add(m);
    return m;
  });
  // the pull recess, outlined: the stretch of the rim where the kept grasps hold the door
  const [phi0, phi1] = meta.door.recess_phi, arcPts = [];
  for (let i = 0; i <= 24; i++) arcPts.push(onRim(meta.door.rim_r + 0.012, mix(phi0, phi1, i / 24)));
  const arc = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arcPts), 48, 0.0045, 8), new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0 }));
  arc.renderOrder = 5;
  door.add(arc);
  // the anchors of the other objects of this task: on the toy, on the jug's handle, on its cap, on the drawer's front
  // (the toy's show first, while the camera looks at the rack; the others when it has turned to the machines)
  const held = meta.held.flatMap((h, k) => h.points.map((p) => {
    const m = new THREE.Mesh(dot, new THREE.MeshBasicMaterial({ color: GOLD, depthTest: false, transparent: true }));
    m.position.set(...p);
    m.renderOrder = 6;
    m.userData.from = k === 0 ? 0.214 : 0.244;
    fixture.getObjectByName(h.node).add(m);
    return m;
  }));

  // ---- Part II: the two sparse controls of the first step, the root (green) and the right wrist (red), as paths
  const every = meta.path_every, i0 = Math.floor(PH["open_door:walk_in"][0] / every), i1 = Math.ceil(PH["open_door:retract"][1] / every);
  const trails = [["root", GREEN, 0.012, i0, i1], ["right", RED, 0.01, i0, i1]].map(([key, color, r, a, b]) => {
    const pts = meta.paths[key].slice(a, b + 1).map((p) => V(...p));
    const beads = new THREE.InstancedMesh(dot, new THREE.MeshStandardMaterial({ color, roughness: 0.5, emissive: color, emissiveIntensity: 0.35, transparent: true }), pts.length);
    const m = new THREE.Matrix4();
    pts.forEach((p, i) => beads.setMatrixAt(i, m.makeScale(r, r, r).setPosition(p)));
    beads.instanceMatrix.needsUpdate = true;
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.8 }));
    beads.frustumCulled = line.frustumCulled = false;
    scene.add(beads, line);
    return { beads, line, n: pts.length };
  });

  // ---- the camera: positions and targets along p; `follow` pulls the target toward the robot. The keys in steps
  // 2-8 are at moments of the motion (the toy taken from the rack, the toss into the drum, the counter, the drawer,
  // the door) and were moved with them when its timing changed
  const DOOR = V(0.52, 0.68, 0.82), RECESS = V(0.63, 0.74, 0.8);
  const KEYS = [
    { p: 0.00, pos: V(3.35, 1.75, 2.3), tgt: V(0.3, 0.8, 1.45), follow: 0 },       // machines right, rack left
    { p: 0.095, pos: V(3.1, 1.7, 2.3), tgt: V(0.35, 0.8, 1.4), follow: 0 },
    { p: 0.14, pos: V(1.42, 0.98, 1.95), tgt: RECESS.clone().add(V(-0.06, -0.04, 0)), follow: 0 },
    { p: 0.205, pos: V(1.2, 1.0, 1.72), tgt: RECESS.clone().add(V(-0.04, -0.02, 0)), follow: 0 },
    { p: 0.228, pos: V(1.6, 1.2, 1.7), tgt: V(-0.05, 0.5, 2.69), follow: 0 },         // the toy on the rack
    { p: 0.238, pos: V(1.6, 1.2, 1.7), tgt: V(-0.05, 0.5, 2.69), follow: 0 },
    { p: 0.26, pos: V(1.75, 1.5, 2.3), tgt: V(0.72, 0.95, 0.7), follow: 0 },          // jug, cap and drawer
    { p: 0.268, pos: V(1.75, 1.5, 2.3), tgt: V(0.72, 0.95, 0.7), follow: 0 },
    { p: 0.305, pos: V(2.6, 2.6, 2.3), tgt: V(0.55, 0.5, 1.3), follow: 0 },           // the paths, from above
    { p: 0.36, pos: V(2.05, 1.4, 2.2), tgt: V(0.45, 0.72, 1.05), follow: 0.15 },
    { p: 0.42, pos: V(1.9, 1.45, 2.3), tgt: V(0.4, 0.7, 1.1), follow: 0.2 },          // the door is open
    { p: 0.459, pos: V(1.9, 1.5, 4.0), tgt: V(0.0, 0.8, 2.3), follow: 0.2 },          // from behind the rack: the toy
    { p: 0.484, pos: V(1.8, 1.5, 4.0), tgt: V(0.0, 0.8, 2.3), follow: 0.2 },
    { p: 0.531, pos: V(1.9, 1.4, 2.5), tgt: V(0.45, 0.65, 1.0), follow: 0.2 },        // into the drum
    { p: 0.547, pos: V(1.85, 1.4, 2.45), tgt: V(0.45, 0.65, 1.0), follow: 0.2 },
    { p: 0.589, pos: V(-1.0, 1.6, 2.3), tgt: V(0.95, 0.95, 0.95), follow: 0.35 },     // from the left: the counter
    { p: 0.685, pos: V(-0.95, 1.6, 2.25), tgt: V(0.9, 0.95, 1.0), follow: 0.35 },
    { p: 0.725, pos: V(-0.8, 1.5, 2.2), tgt: V(0.45, 0.88, 1.0), follow: 0.15 },      // the drawer
    { p: 0.80, pos: V(-0.75, 1.5, 2.15), tgt: V(0.42, 0.85, 1.05), follow: 0.15 },
    { p: 0.861, pos: V(2.5, 1.65, 2.3), tgt: V(0.4, 0.75, 1.1), follow: 0.25 },       // back to the right: the door
    { p: 1.00, pos: V(2.1, 1.5, 2.3), tgt: V(0.35, 0.74, 1.1), follow: 0.3 },
  ];
  // behind the title: the same path without Part I's close looks, so the motion begins on the opening view
  const HERO = [{ ...KEYS[0], p: 0.27 }, { ...KEYS[1], p: 0.30, follow: 0.1 }, ...KEYS.filter((k) => k.p >= 0.36)];
  const camPos = V(), camTgt = V(), heroPos = V(), heroTgt = V(), focus = V();
  let full = false, back = 1, projected = "";
  function aim(keys, p, pos, tgt) {
    let i = 0;
    while (i < keys.length - 2 && p > keys[i + 1].p) i++;
    const a = keys[i], b = keys[i + 1], t = ease(p, a.p, b.p);
    pos.lerpVectors(a.pos, b.pos, t);
    tgt.lerpVectors(a.tgt, b.tgt, t).lerp(focus, mix(a.follow, b.follow, t));
  }
  // The lens for a frame. Over the whole screen: on a wide screen the title sits on the left, so the scene's centre
  // moves right and the camera stands a little further back, which keeps the robot clear of the text; on a phone the
  // title sits at the bottom, so the centre moves up, the angle is wider and the camera stands further back still.
  // Docked, the scene is centred and the angle follows the frame's shape, so that a frame of any shape shows as
  // much to the sides as a wide screen does beside its title.
  function project(f) {
    const a = f.w / f.h, e = f.e;
    camera.aspect = a;
    camera.fov = mix(full ? 38 : 52, THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(0.46 / a)), 38, 58), e);
    camera.setViewOffset(f.w, f.h, full ? -f.w * 0.17 * (1 - e) : 0, full ? 0 : f.h * 0.21 * (1 - e), f.w, f.h);
    back = mix(full ? 1.1 : 1.22, 1, e);
    projected = f.key;
  }

  // ---- the programme: [p from, p to, seconds]. The lead-in and Part I take the seconds given at the top; the motion
  // plays in its own time; the end holds for a moment
  const tStand = T(40), tOpen = T(meta.steps[0].frames[1]), tClose = T(meta.steps[meta.steps.length - 1].frames[0]);
  const timeAt = (p) => (p < 0.10 ? tStand * seg(p, 0, 0.10) : p < 0.27 ? tStand : p < 0.42 ? mix(tStand, tOpen, seg(p, 0.27, 0.42)) : p < 0.80 ? mix(tOpen, tClose, seg(p, 0.42, 0.80)) : mix(tClose, DURATION, seg(p, 0.80, 0.985)));
  const storyAt = (t) => (t <= tStand ? 0.27 : t <= tOpen ? mix(0.27, 0.42, seg(t, tStand, tOpen)) : t <= tClose ? mix(0.42, 0.80, seg(t, tOpen, tClose)) : mix(0.80, 0.985, seg(t, tClose, DURATION)));
  const PROG = [[0.07, 0.10, LEAD], [0.10, 0.27, INTRO], [0.27, 0.42, tOpen - tStand], [0.42, 0.80, tClose - tOpen], [0.80, 0.985, DURATION - tClose], [0.985, 1, HOLD]];
  const AT = PROG.map((_, i) => PROG.slice(0, i).reduce((sum, g) => sum + g[2], 0)), LENGTH = AT[AT.length - 1] + HOLD;
  const pAt = (sec) => { let i = 0; while (i < PROG.length - 1 && sec >= AT[i + 1]) i++; return mix(PROG[i][0], PROG[i][1], clamp01((sec - AT[i]) / PROG[i][2])); };
  const progAt = (p) => { let i = 0; while (i < PROG.length - 1 && p >= PROG[i][1]) i++; return AT[i] + PROG[i][2] * seg(p, PROG[i][0], PROG[i][1]); };
  const LOOP = progAt(0.10), HERO_A = progAt(0.27), HERO_B = progAt(0.985);   // where it starts over; what plays behind the title
  // prog: the programme's second that shows. Behind the title it always runs; docked, the reader may pause it
  let prog = docked ? (reduced ? LOOP : 0) : HERO_A, paused = reduced, rate = 1, scrubbing = false, pending = null, curtain = 0;
  const seek = (sec) => { prog = Math.max(0, Math.min(LENGTH - 1e-3, sec)); dirty = true; };
  let grabbed = 0;                                        // where the programme was when the stack's axis was taken hold of
  // a jump of the programme: the scene dips into the frame's sky, jumps at the bottom of the dip, and comes up again
  const cut = (fn) => { if (reduced) fn(); else pending = { at: performance.now(), fn }; };

  // ---- the player: pause and speed under the stack, the programme as a bar along the frame's bottom edge
  const playBtn = document.querySelector("#hero-play"), rateBtns = [...document.querySelectorAll("#hero-rate button")], bigPlay = document.querySelector("#hero-bigplay");
  function sync() {
    section.classList.toggle("paused", paused);
    screenEl.classList.toggle("is-paused", paused);
    playBtn.setAttribute("aria-label", paused ? "Play the demonstration" : "Pause the demonstration");
    bigPlay.tabIndex = paused ? 0 : -1;
    rateBtns.forEach((el) => el.setAttribute("aria-pressed", String(+el.dataset.rate === rate)));
    dirty = true;
  }
  const setPaused = (v) => { paused = v; sync(); };
  playBtn.addEventListener("click", () => setPaused(!paused));
  rateBtns.forEach((el) => el.addEventListener("click", () => { rate = +el.dataset.rate; sync(); }));
  // a click anywhere else on the docked scene pauses it and plays it, as on a video
  screenEl.addEventListener("click", (ev) => { if (docked && !ev.target.closest(".stepbar")) setPaused(!paused); });
  // the bar's parts: Part I's anchors, then the eight steps, each as wide as it is long
  const bar = document.querySelector("#hero-bar"), count = meta.steps.length;
  const parts = [{ name: "Part I · Grasp anchors", a: LOOP, b: HERO_A, intro: true },
    ...meta.steps.map((s, k) => ({ name: `${k + 1}/${count} · ${s.name}`, a: k ? progAt(storyAt(T(s.frames[0]))) : HERO_A, b: progAt(storyAt(T(s.frames[1] + 1))) }))];
  const partEls = parts.map((part) => {
    const b = document.createElement("button");
    b.type = "button";
    if (part.intro) b.className = "intro";
    b.style.setProperty("--w", (part.b - part.a).toFixed(2));
    b.setAttribute("aria-label", `Go to ${part.name}`);
    b.append(Object.assign(document.createElement("span"), { textContent: part.name }));
    b.addEventListener("click", (ev) => { if (ev.detail === 0) seek(part.a + 0.02); });   // a key on the button; the pointer scrubs
    bar.append(b);
    return b;
  });
  const filled = partEls.map(() => "");
  const scrub = (ev) => {
    const r = bar.getBoundingClientRect();
    seek(mix(LOOP, HERO_B, clamp01((ev.clientX - r.left) / Math.max(1, r.width))));
  };
  bar.addEventListener("pointerdown", (ev) => { if (ev.button) return; scrubbing = true; bar.setPointerCapture(ev.pointerId); scrub(ev); });
  bar.addEventListener("pointermove", (ev) => { if (scrubbing) scrub(ev); });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) bar.addEventListener(type, () => { scrubbing = false; });
  // the scroll and the layers' heads, now that there is something to play
  // docked: the demonstration goes on from where it is, as HALO's video does (one clock, which the scroll never
  // resets; 2026-12-06, at the author's request). With reduced motion it waits, paused, at Part I's start, where
  // nothing will fly
  onDock = (d) => { if (d) { if (reduced) prog = LOOP; setPaused(reduced); dirty = true; } };
  onLane = (i) => { seek(progAt(CHAPTERS[i]) + 0.02); setPaused(false); };
  sync();

  // ---- pictures for the stack: the robot at one time or another, and the hand at its anchor. They are drawn where
  // they show, on a canvas of the stack's own (#stack-gl, between its two 2D canvases), by a second, small renderer
  // that shares the scene's meshes and materials (each renderer keeps its own copy of them on the GPU: the 1.4 MB
  // of scene.glb, unpacked). They were first taken with the scene's renderer and copied out of its canvas, which is
  // a read-back from the GPU wherever the browser does not composite on it, and then every frame waits for the
  // scene to be drawn. stack.js says where each picture goes, in pixels of its canvases from their top left.
  // Without a second WebGL context the stack goes without these pictures
  const glCanvas = document.querySelector("#stack-gl");
  let small = null;
  try {
    small = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: true, alpha: true });
    small.setClearColor(0x000000, 0);
  } catch (e) {
    console.warn("hero: no second WebGL context; the stack shows without its 3D pictures", e);
  }
  // light from all around, as the scene has it: a renderer cannot use what another has made
  let lightSmall = small ? around(small) : null, smallH = 1;
  const into = (x, y, w, h, render) => {
    small.setViewport(x, smallH - y - h, w, h);
    small.setScissor(x, smallH - y - h, w, h);
    small.setScissorTest(true);
    render();
  };
  // The robot at one time of the motion, by itself: a second copy in a scene of its own, seen as stack.js's
  // bodyBasis() says (from its own front right, so it always faces the same way). In its own materials, or all in
  // one grey for the times that are not now
  const fig = robot.clone(true), figScene = new THREE.Scene(), figCam = new THREE.OrthographicCamera(-FIG.w / 2, FIG.w / 2, FIG.h / 2, -FIG.h / 2, 0.1, 12);
  fig.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = false; });
  // lit to stand out against the page's dark ground: a strong key from the upper left, a rim from behind that draws
  // the dark joints' edges out of the ground, a little light from around
  figScene.environment = lightSmall;
  figScene.environmentIntensity = 0.3;
  const figKey = new THREE.DirectionalLight(0xffffff, 2.4), figRim = new THREE.DirectionalLight(0xdfe7ff, 2.2);
  figScene.add(fig, new THREE.HemisphereLight(0xffffff, 0xa3abbb, 0.7), figKey, figKey.target, figRim, figRim.target);
  const figMixer = player(fig, "robot"), figNodes = nodesOf(fig), figPts = new Float32Array(POINTS.length * 3);
  const clay = new THREE.MeshStandardMaterial({ color: hex("--fig-clay"), roughness: 0.72, metalness: 0 });
  const figure = (t, grey, x, y, w, h) => {
    if (!small) return;
    at(figMixer, t);
    fig.updateMatrixWorld(true);
    const b = bodyBasis(read(figNodes, figPts));
    figCam.position.set(b.c[0] + 5 * b.z[0], b.c[1] + 5 * b.z[1], b.c[2] + 5 * b.z[2]);
    figCam.lookAt(b.c[0], b.c[1], b.c[2]);
    figKey.target.position.set(b.c[0], b.c[1], b.c[2]);                    // light from the upper left of the picture
    figKey.position.set(b.c[0] + 2.2 * b.z[0] - 2 * b.r[0], b.c[1] + 3, b.c[2] + 2.2 * b.z[2] - 2 * b.r[2]);
    figRim.target.position.set(b.c[0], b.c[1], b.c[2]);                    // and from behind it, a little to the right and above
    figRim.position.set(b.c[0] - 3 * b.z[0] + 1.2 * b.r[0], b.c[1] + 2, b.c[2] - 3 * b.z[2] + 1.2 * b.r[2]);
    figScene.overrideMaterial = grey ? clay : null;
    into(x, y, w, h, () => small.render(figScene, figCam));
  };
  // The hand at its anchor, as the object sees it: one view for each time a hand is anchored (meta.stack.hands),
  // from a camera that rides on the object, so the object stands still in the picture and the hand comes to it.
  // The camera looks at the anchor from the side that the body is not on, a little from above
  const THING = { door: "washer_door", toy: "toy", jug: "bottle", cap: "bottle_cap", drawer: "washer_drawer" };
  const FAR = { door: 0.6, toy: 0.5, jug: 0.5, cap: 0.42, drawer: 0.5 };   // metres from the anchor
  const UP = V(0, 1, 0);
  const SHOTS = ["left", "right"].flatMap((side) => (meta.stack?.hands?.[side] ?? []).map(([thing, a, b]) => ({ side, thing, t0: T(a), t1: T(b + 1) })))
    .sort((a, b) => a.t0 - b.t0).map((sp) => {
      const node = fixture.getObjectByName(THING[sp.thing]), wrist = robot.getObjectByName(`${sp.side}_wrist_yaw_link`);
      const when = Math.min(sp.t0 + 0.3, (sp.t0 + sp.t1) / 2);
      at(robotMixer, when); at(sceneMixer, when);
      gltf.scene.updateMatrixWorld(true);
      const inv = node.matrixWorld.clone().invert(), local = (v) => v.applyMatrix4(inv);
      const palm = local(wrist.localToWorld(V(0.11, 0, 0))), body = local(pelvis.getWorldPosition(V()).add(V(0, 0.25, 0))), up = UP.clone().transformDirection(inv);
      // the anchor's own marks in the scene: on the door the kept grasps of Part I, on the rest the fingertips' places
      const own = sp.thing === "door" ? (sp.side === "right" ? marks.slice(0, anchors.length) : []) : held.filter((m) => m.parent === node && meta.held.some((h) => h.node === THING[sp.thing] && h.hand === sp.side));
      const c = own.length ? own.reduce((sum, m) => sum.add(m.position), V()).multiplyScalar(1 / own.length) : local(wrist.localToWorld(V(0.19, 0, 0)));
      const d = palm.clone().sub(c).normalize(), aside = d.clone().cross(up).normalize();
      if (aside.dot(body.clone().sub(c)) > 0) aside.negate();
      let dir = d.clone().multiplyScalar(0.5).addScaledVector(aside, 0.8).addScaledVector(up, 0.36).normalize();
      if (sp.thing === "door") {
        // The body stands in front of the door, so the door is looked at from above its rim: over the pull recess
        // for the right hand, which hooks into it; from the hinge's side for the left hand, which pushes the door
        // shut while the right holds the jug on the other side. (x is out of the machine, `out` along the rim's radius)
        const out = V(c.x - meta.door.rim_centre[0], c.y - meta.door.rim_centre[1], c.z - meta.door.rim_centre[2]).setX(0).normalize();
        const [kx, ko, ku] = sp.side === "right" ? [0.5, 0.6, 0.9] : [0.4, -1, 0.5];
        dir = V(kx, 0, 0).addScaledVector(out, ko).addScaledVector(up, ku).normalize();
      }
      return { ...sp, node, own, door: sp.thing === "door" && sp.side === "right", pos: c.clone().addScaledVector(dir, FAR[sp.thing]), tgt: c.clone().addScaledVector(d, sp.thing === "door" ? 0.02 : 0.05), up };
    });
  // a view comes up 2.5 s before its hand takes hold, but not before the anchor before it has been let go
  SHOTS.forEach((sh, k) => { const before = SHOTS[k - 1]; sh.from = k ? Math.max(sh.t0 - 2.5, before.t1 < sh.t0 ? Math.min(before.t1 + 0.3, sh.t0 - 0.4) : -Infinity) : -Infinity; });
  const anchorCam = new THREE.PerspectiveCamera(30, 1, 0.03, 20);
  const anchor = (k, x, y, w, h) => {
    const shot = SHOTS[k];
    if (!shot || !small) return;
    anchorCam.position.copy(shot.pos).applyMatrix4(shot.node.matrixWorld);
    anchorCam.up.copy(shot.up).transformDirection(shot.node.matrixWorld);
    anchorCam.lookAt(point.copy(shot.tgt).applyMatrix4(shot.node.matrixWorld));
    anchorCam.aspect = w / h;
    anchorCam.updateProjectionMatrix();
    // the meshes alone: no room, no shadow on the floor, no paths; and this anchor's marks (draw() sets them again)
    const hide = [room, spark, shadow, ...trails.flatMap((tr) => [tr.beads, tr.line]), ...marks, ...held, arc], was = hide.map((o) => o.visible);
    hide.forEach((o) => { o.visible = false; });
    shot.own.forEach((m) => { m.visible = true; m.scale.setScalar(shot.door ? 0.0085 : 0.0075); });
    if (shot.door) { arc.visible = true; arc.material.opacity = 1; }
    const light = scene.environment;
    scene.environment = lightSmall;                       // the small renderer's own, and a little less of it
    scene.environmentIntensity = 0.4;
    into(x, y, w, h, () => small.render(scene, anchorCam));
    scene.environment = light;
    scene.environmentIntensity = 0.55;
    hide.forEach((o, i) => { o.visible = was[i]; });
  };
  const gl = {
    canvas: glCanvas, figure, anchor,
    resize(w, h) { small?.setSize(w, h, false); smallH = h; },
    clear() { if (small) { small.setScissorTest(false); small.clear(); } },
    lost: () => !small || small.getContext().isContextLost(),   // then a picture comes out empty, and is not one to keep
  };
  // The small renderer's programs are made ahead, in the background where the browser can do that, and then one
  // picture of each kind is drawn, which sends it the meshes: the first docked frame would otherwise wait for both
  if (small) {
    const light = scene.environment;
    scene.environment = lightSmall;
    const made = [small.compileAsync(gltf.scene, anchorCam, scene), small.compileAsync(figScene, figCam)];
    scene.environment = light;
    Promise.all(made).then(() => {
      if (fly > 0) return;                                // docked meanwhile: the stack has drawn them itself
      figure(0, false, 0, 0, 2, 2); figure(0, true, 0, 0, 2, 2); anchor(0, 0, 0, 2, 2);
      gl.clear();
    }).catch(() => {});
  }
  // The root's path from above, for the stack's map: the path, every footprint, what stands on the floor (the
  // washer in its bay, the machine beside it under the counter, the rack) and where the anchored things begin
  at(robotMixer, 0); at(sceneMixer, 0);
  gltf.scene.updateMatrixWorld(true);
  const bay = new THREE.Box3().setFromObject(fixture.getObjectByName("bay")), where = (name) => fixture.getObjectByName(name).getWorldPosition(V());
  const jug0 = where("bottle"), toy0 = where("toy"), depth = 0.66;
  const map = {
    boxes: [{ x0: bay.min.x, x1: bay.max.x, z0: bay.max.z - depth, z1: bay.max.z }, { x0: bay.max.x + 0.03, x1: jug0.x + 0.5, z0: bay.max.z - depth, z1: bay.max.z, soft: true },
      { x0: toy0.x - 0.5, x1: toy0.x + 0.5, z0: toy0.z - 0.13, z1: toy0.z + 0.13, soft: true }],
    spots: [[DOOR.x, bay.max.z], [toy0.x, toy0.z], [jug0.x, jug0.z]], feet: [], path: new Float32Array(2 * (Math.floor(DURATION * 4) + 1)),
  };
  for (let i = 0; i < map.path.length / 2; i++) { const P = pose(i / 4); map.path[2 * i] = P[0]; map.path[2 * i + 1] = P[2]; }
  const print = (t, side) => { const P = pose(t), a = side ? 17 : 13; map.feet.push({ t, side, x: (P[3 * a] + P[3 * a + 3]) / 2, z: (P[3 * a + 2] + P[3 * a + 5]) / 2, dx: P[3 * a + 3] - P[3 * a], dz: P[3 * a + 5] - P[3 * a + 2] }); };
  ["left", "right"].forEach((name, side) => { print(0, side); for (const [, b] of meta.stack?.swing?.[name] ?? []) print(T(b + 1), side); });
  const xs = [...map.boxes.flatMap((f) => [f.x0, f.x1]), ...map.path.filter((_, i) => i % 2 === 0)], zs = [...map.boxes.flatMap((f) => [f.z0, f.z1]), ...map.path.filter((_, i) => i % 2 === 1)];
  map.feet.sort((a, b) => a.t - b.t);
  Object.assign(map, { x0: Math.min(...xs) - 0.1, x1: Math.max(...xs) + 0.1, z0: Math.min(...zs) - 0.04, z1: Math.max(...zs) + 0.1 });
  const stack = makeStack({ root: document.querySelector("#stack"), meta, clips: { robot: clip("robot"), scene: clip("scene") }, pose, duration: DURATION,
    gl, player: { grab: () => { scrubbing = true; grabbed = prog; }, drag: (sec) => seek(grabbed + sec), release: () => { scrubbing = false; } }, plan: { map, shots: SHOTS.map(({ side, thing, t0, t1, from }) => ({ side, thing, t0, t1, from })) }, onDirty: () => { dirty = true; } });
  // a lost context of the small renderer that comes back: its light from all around again, and the pictures anew
  glCanvas.addEventListener("webglcontextrestored", () => { if (small) figScene.environment = lightSmall = around(small); stack.forget(); dirty = true; });

  // ---- one frame of the programme at p
  let stepShown = "";
  function draw(p, time) {
    const f = layout(), show = f.e;                       // what Parts I and II draw into the scene shows docked only
    if (f.key !== projected) project(f);
    setChapter(docked && !pending?.fn ? CHAPTERS.findLastIndex((c) => p >= c) : 0);   // none is open until it has started over
    // the demonstration: stands while the anchors are picked, opens the door, then does the long task
    const t = timeAt(p);
    at(robotMixer, t); at(sceneMixer, t);
    // which step of the task this is, and how far the bar's parts are
    const at50 = t * FPS, k = meta.steps.findIndex((s) => at50 <= s.frames[1] + 0.5);
    const label = p > 0.275 && p < 0.99 && k >= 0 ? `${k + 1}/${count} · ${meta.steps[k].name}` : "";
    if (stepLine && label !== stepShown) {
      stepShown = label;
      if (label) stepLine.textContent = label;
      stepLine.classList.toggle("on", !!label);
    }
    partEls.forEach((el, i) => {
      const v = seg(prog, parts[i].a, parts[i].b).toFixed(3);
      if (v !== filled[i]) el.style.setProperty("--f", (filled[i] = v));
    });

    // Part I: candidates pop in one after another; filtering leaves the anchors in the pull recess
    const kept = ease(p, 0.17, 0.20), gone = ease(p, 0.268, 0.285);
    marks.forEach((m, i) => {
      const shown = show * ease(p, 0.115 + i * 0.0014, 0.13 + i * 0.0014) * (1 - gone);
      const s = 0.0095 * (i < anchors.length ? shown * mix(1, 1.3, kept) * (1 + 0.1 * kept * Math.sin(time * 3 + i)) : shown * (1 - kept));
      m.visible = s > 1e-4;
      m.scale.setScalar(Math.max(1e-4, s));
    });
    arc.material.opacity = show * kept * (1 - gone);
    arc.visible = arc.material.opacity > 0.01;
    held.forEach((m, i) => {
      const from = m.userData.from + (i % 6) * 0.0015;
      const s = 0.011 * show * ease(p, from, from + 0.012) * (1 - (from < 0.24 ? Math.max(gone, ease(p, 0.24, 0.25)) : gone)) * (1 + 0.1 * Math.sin(time * 3 + i));
      m.visible = s > 1e-4;
      m.scale.setScalar(Math.max(1e-4, s));
    });

    // Part II: the paths are drawn
    const drawn = ease(p, 0.272, 0.32), fade = show * (1 - ease(p, 0.335, 0.365));  // gone before the camera comes close
    for (const tr of trails) {
      const n = Math.round(tr.n * drawn);
      tr.beads.count = n; tr.line.geometry.setDrawRange(0, n);
      tr.beads.visible = tr.line.visible = n > 0 && fade > 0.01;
      tr.line.material.opacity = 0.8 * fade;
      tr.beads.material.opacity = fade;
    }

    scene.updateMatrixWorld();
    pelvis.getWorldPosition(focus);
    aim(KEYS, p, camPos, camTgt);
    if (f.e < 1) {                                        // on the way between the title and the slot, between the two paths
      aim(HERO, p, heroPos, heroTgt);
      camPos.lerp(heroPos, 1 - f.e); camTgt.lerp(heroTgt, 1 - f.e);
    }
    if (back !== 1) camPos.sub(camTgt).multiplyScalar(back).add(camTgt);
    camera.position.copy(camPos);
    camera.lookAt(camTgt);
    // the scene goes into the frame's part of the canvas; the rest of the canvas stays clear
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setViewport(f.x, box.H - f.y - f.h, f.w, f.h);
    renderer.setScissor(f.x, box.H - f.y - f.h, f.w, f.h);
    renderer.setScissorTest(true);
    renderer.render(scene, camera);

    // the stack: the same moment on its clock. It shows the whole task while the anchors are found and at the very
    // end, and a window around now while the motion plays; an object's bars light up as its anchors show in the scene
    if (f.e < 0.02) return;
    const found = (a, b) => (p >= 0.268 ? 1 : ease(p, a, b));
    stack.draw({
      t, time, playing: !paused && !scrubbing, live: read(liveNodes, live),
      step: p > 0.27 && k >= 0 ? k : -1, stepAt: k >= 0 ? seg(at50, meta.steps[k].frames[0], meta.steps[k].frames[1]) : 0,
      zoom: clamp01(1 - ease(p, 0.262, 0.30) + ease(p, 0.972, 0.998)),
      lit: { door: found(0.17, 0.20), toy: found(0.214, 0.228), jug: found(0.244, 0.256), cap: found(0.2455, 0.2575), drawer: found(0.247, 0.259) },
    });
  }

  // ---- resolution. The splats are bound by fill rate, so the drawing buffer follows what the GPU keeps up with:
  // it drops a step when frames come slower than about 40 a second, and tries the step above when they come easily.
  // A frame that stays on screen is drawn at the top step.
  const BASE = Math.min(devicePixelRatio, 2);
  const STEPS = [0.5, 0.64, 0.8, 1].map((k) => k * BASE).concat(BASE < 1.5 ? [1.5] : []);  // large pixels: oversampled
  const TOP = STEPS.length - 1, failed = STEPS.map(() => 0), spans = [];
  let step = STEPS.indexOf(BASE), ratio = 0, easy = 0;
  function setRatio(r) {
    if (r === ratio) return;
    ratio = r;
    renderer.setPixelRatio(r);
  }
  function adapt() {
    const mid = spans.sort((a, b) => a - b)[spans.length >> 1];
    spans.length = 0;
    if (mid > 24 && step > 0) { failed[step]++; step--; easy = 0; }
    else if (mid < 18 && step < TOP && failed[step + 1] < 2) { if (++easy >= 4) { step++; easy = 0; } }
    else easy = 0;
  }
  setRatio(STEPS[step]);

  // ---- size, visibility, the loop
  let visible = true, last = 0, lastLive = 0, sized = "", awake = Infinity, state = fly;
  function resize() {
    measure();
    followScroll();
    if (!box.W || !box.H) return;
    if (sized !== `${box.W} ${box.H}`) { renderer.setSize(box.W, box.H, false); sized = `${box.W} ${box.H}`; }
    full = box.W > 900;
    projected = "";                                       // the next frame sets the lens for the frame it finds
    dirty = true;
  }
  refit = resize;
  resize();
  lite = false;                                           // from here on this loop flies the frame
  // nothing plays, and nothing is drawn, while all but a sliver of the sticky box is off the screen
  new IntersectionObserver(([e]) => { visible = e.intersectionRatio > 0.1; }, { threshold: [0, 0.1, 0.2] }).observe(sticky);
  function loop(ms) {
    requestAnimationFrame(loop);
    if (!visible) { last = 0; return; }
    const dt = last ? Math.min(0.1, (ms - last) / 1000) : 1 / 60;
    const flying = advanceFly(dt);
    if (!flying && fly !== state) {                       // the frame has landed, on the whole screen or in its slot: a
      state = fly;                                        // frame of another size, so what was too slow before may not be now
      failed.fill(0); spans.length = 0; easy = 0;
      step = STEPS.indexOf(BASE);
    }
    const hero = !docked, run = hero ? !reduced : !paused && !scrubbing;
    if (run) {
      prog += dt * (hero ? 1 : rate);
      if (hero) {                                         // the motion alone, round and round
        if (!pending && (prog < HERO_A || prog >= HERO_B)) cut(() => { prog = HERO_A; });
        prog = Math.min(prog, HERO_B);
      } else if (prog >= LENGTH) {                        // the end: over again, from Part I
        prog = LENGTH - 1e-3;
        if (!pending) cut(() => { prog = LOOP; });
      }
    }
    let dip = 0;
    if (pending) {
      const since = ms - pending.at;
      if (pending.fn && since >= CUT_IN) { pending.fn(); pending.fn = null; }
      dip = since < CUT_IN ? clamp01(since / CUT_IN) : 1 - ease(since, CUT_IN, CUT_IN + CUT_OUT);
      if (since >= CUT_IN + CUT_OUT) pending = null;
    }
    if (dip !== curtain) sticky.style.setProperty("--cut", (curtain = dip).toFixed(3));
    // (the first frames are drawn whatever the state: the canvas fades in then, and the one frame that a still scene
    // would draw before it is seen never reaches the screen)
    if (run || flying || pending || ms < awake) {
      if (last && ms - last < 250 && spans.push(ms - last) >= 30) adapt();
      lastLive = ms;
      setRatio(STEPS[step]);
    } else {
      spans.length = 0;
      const settled = ms - lastLive > 200;
      if (settled && ratio !== STEPS[TOP]) dirty = true;
      if (!dirty) { last = ms; return; }
      if (settled) setRatio(STEPS[TOP]);                  // a frame that stays on screen is drawn at full resolution
    }
    last = ms;
    dirty = false;
    draw(hero && reduced ? 0.05 : pAt(prog), ms / 1000);
  }
  requestAnimationFrame((ms) => { awake = ms + 1500; loop(ms); });
  section.classList.add("ready");
  // for tools that take pictures of the page: seek to a second of the programme, to a p of the story, to a second of the motion
  window.__hero = { seek, seekStory: (p) => seek(progAt(p)), seekMotion: (t) => seek(progAt(storyAt(t))), pause: () => setPaused(true), play: () => setPaused(false), length: LENGTH, get time() { return prog; }, get p() { return pAt(prog); } };
}
