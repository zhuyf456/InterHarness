// The 3D viewer of "More results", in the dialog that a card of the grid opens (viewer.js builds the grid and the
// dialog, and imports this module on the first open, so that nothing of it loads before):
// shared robot GLBs (smplx / g1 / h2) + lightweight per-clip props GLB & gzipped motion track, drawn on one of two
// stages. The studio stage (grid floor, #viewer-canvas) shows the clips of the first three tabs. The scan stage
// (#viewer-canvas-scene) shows the long-horizon clips in their scanned rooms: Gaussian splats drawn by Spark, on a
// canvas of its own because splats are too slow with the studio's multisampling (see hero.js), with the camera path
// that was planned together with the motion ("Cinematic") and, when the visitor orbits instead, a tunnel cut through
// the splats between the camera and the robot so that no wall hides it.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { hex, css } from "./palette.js";   // the page's colours, from site.css

const canvas = document.querySelector("#viewer-canvas");
const scanCanvas = document.querySelector("#viewer-canvas-scene");
const canvases = [canvas, scanCanvas].filter(Boolean);
const badgeEl = document.querySelector("#viewer-badge");
const loadingEl = document.querySelector("#viewer-loading");
const playBtn = document.querySelector("#v-play");
const scrubEl = document.querySelector("#v-scrub");
const timeEl = document.querySelector("#v-time");
const speedBtns = [...document.querySelectorAll("[data-vspeed]")];
const camBtns = [...document.querySelectorAll("[data-vcam]")];
const pathBtn = camBtns.find((b) => b.dataset.vcam === "path");
const zoomInBtn = document.querySelector("#v-zin");
const zoomOutBtn = document.querySelector("#v-zout");
const resetBtn = document.querySelector("#v-reset");

// ---- procedural studio grid floor texture: a shade lighter than the stage, which the fog takes it into
function makeGridTexture() {
  const size = 512;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  ctx.fillStyle = css("--floor");
  ctx.fillRect(0, 0, size, size);
  // subtle sub-grid (0.5m)
  ctx.strokeStyle = css("--floor-line");
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(size / 2, 0); ctx.lineTo(size / 2, size);
  ctx.moveTo(0, size / 2); ctx.lineTo(size, size / 2);
  ctx.stroke();
  // primary 1m grid lines
  ctx.strokeStyle = css("--floor-major");
  ctx.lineWidth = 4;
  ctx.strokeRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(40, 40);
  tex.anisotropy = 16;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---- decompress a gzipped binary motion track (its bytes: `bytes`, fetched by viewer.js, maybe while a card was hovered)
async function loadMotionBin(url, bytes) {
  const raw = await bytes;
  let buf;
  if (typeof DecompressionStream !== "undefined") {
    const ds = new DecompressionStream("gzip");
    buf = await new Response(new Blob([raw]).stream().pipeThrough(ds)).arrayBuffer();
  } else {
    buf = raw;
  }
  const dv = new DataView(buf);
  const magic = dv.getUint32(0, true);
  if (magic !== 0x314D544D) throw new Error(`Bad motion header in ${url}`);
  const nFrames = dv.getUint32(4, true);
  const nNodes = dv.getUint32(8, true);
  const fps = dv.getFloat32(12, true);
  let off = 16;
  const posLen = nFrames * nNodes * 3;
  const pos = new Float32Array(buf, off, posLen);
  off += posLen * 4;
  const quatLen = nFrames * nNodes * 4;
  const quats = new Int16Array(buf, off, quatLen);
  off += quatLen * 2;
  const focusLen = nFrames * 3;
  const rootFocus = new Float32Array(buf, off, focusLen);
  off += focusLen * 4;
  const handFocus = new Float32Array(buf, off, focusLen);
  off += focusLen * 4;
  // tools/export_viewer_scenes.py appends the planned camera: where it stands and what it looks at, per frame
  const hasCam = buf.byteLength >= off + focusLen * 8;
  const camEye = hasCam ? new Float32Array(buf, off, focusLen) : null;
  const camTarget = hasCam ? new Float32Array(buf, off + focusLen * 4, focusLen) : null;
  return { nFrames, nNodes, fps, duration: (nFrames - 1) / fps, pos, quats, rootFocus, handFocus, camEye, camTarget };
}

// `takeBytes(url)`: the promise of a file's bytes, from viewer.js (which may have started the download already)
export function createViewer({ manifest, takeBytes }) {
  const captureMode = new URLSearchParams(location.search).has("capture");
  let renderers = 0;  // WebGL contexts made: one per stage, at most two
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 80);
  const STUDIO_FOV = 40;

  function sunLight(color, intensity, radius) {
    const sun = new THREE.DirectionalLight(color, intensity);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -4.2, right: 4.2, top: 4.2, bottom: -4.2, near: 0.5, far: 18 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.014;
    sun.shadow.radius = radius;
    return sun;
  }
  function roomLight(renderer, scene, intensity) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = intensity;
    pmrem.dispose();
  }

  // ---- the studio stage: Three.js renderer, studio lighting, tiled floor
  function makeStudio() {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: captureMode });
    renderers++;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;

    const scene = new THREE.Scene();
    const BG = new THREE.Color(hex("--stage"));
    scene.background = BG;
    scene.fog = new THREE.Fog(BG, 9, 28);
    roomLight(renderer, scene, 0.62);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xc7d2e4, 0.85));
    const sun = sunLight(0xfff9f0, 1.55, 4);
    scene.add(sun, sun.target);
    const rim = new THREE.DirectionalLight(0xdce8ff, 0.45);
    rim.position.set(-4, 5, -5);
    scene.add(rim);

    const floorGeo = new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({ map: makeGridTexture(), roughness: 0.9, metalness: 0.0 });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const group = new THREE.Group();
    scene.add(group);
    return {
      kind: "studio", canvas, renderer, scene, group,
      // Keep floor tiles and shadow frustum centered under the robot
      follow(rf) {
        floorMesh.position.set(Math.round(rf.x), 0, Math.round(rf.z));
        sun.target.position.set(rf.x, 0, rf.z);
        sun.position.set(rf.x + 3.2, 7.5, rf.z + 3.8);
      },
      frame() {},
    };
  }

  // ---- the scan stage: the room as Gaussian splats (Spark), lit like the first screen's room (hero.js)
  async function makeScan() {
    const { SparkRenderer, SplatMesh, SplatEdit, SplatEditSdf } = await import("@sparkjsdev/spark");
    // No multisampling: blending the splats once per sample costs most of the frame on a laptop's built-in GPU
    const renderer = new THREE.WebGLRenderer({ canvas: scanCanvas, antialias: false, powerPreference: "high-performance", preserveDrawingBuffer: captureMode });
    renderers++;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(hex("--scan-sky"));   // where there is no splat: a light ground, as the first screen's sky
    scene.add(new SparkRenderer({ renderer }));
    roomLight(renderer, scene, 0.55);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b3aa, 0.9));
    const sun = sunLight(0xfff6ea, 1.5, 6);
    scene.add(sun, sun.target);
    const group = new THREE.Group(), room = new THREE.Group(), shadows = new THREE.Group();
    scene.add(room, shadows, group);

    // The cut-away: splats inside a capsule that reaches from the camera to just before what it looks at are hidden
    const cut = new SplatEdit({ rgbaBlendMode: "multiply", softEdge: 0.3 });
    const tunnel = new SplatEditSdf({ type: "capsule", opacity: 0, radius: 0.7 });
    cut.add(tunnel);
    cut.visible = false;
    const UP = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
    // The ceiling is part of the scan. Once the camera is above it (Overview, or an orbit dragged up), everything
    // from the scene's `ceiling` height up is hidden instead, so that the room can be looked into: a plane whose
    // far side is cut, lowered onto that height.
    const lid = new SplatEdit({ rgbaBlendMode: "multiply", softEdge: 0.1 });
    const above = new SplatEditSdf({ type: "plane", opacity: 0 });
    above.rotation.x = Math.PI / 2;   // the plane's hidden side (its local -z) is up
    lid.add(above);
    lid.visible = false;
    let ceiling = Infinity, open = 0;
    const edits = new THREE.Group();  // child of the splats, which sit at the room's middle; moved back to the world's origin
    edits.add(cut, lid);

    // The drawing buffer follows what the GPU keeps up with, as on the first screen, but gives up sharpness later
    // (the robot moves slowly; a soft room is the worse fault): a step down when frames come slower than about 28 a
    // second, a step up again when they come easily. A paused clip is drawn at full resolution.
    const BASE = Math.min(window.devicePixelRatio || 1, 2);
    const STEPS = [0.5, 0.64, 0.8, 1].map((k) => k * BASE), failed = STEPS.map(() => 0), spans = [];
    const TOP = STEPS.length - 1;
    let step = TOP, easy = 0, last = 0, ratio = STEPS[TOP];
    renderer.setPixelRatio(ratio);
    function setRatio(r) {
      if (r === ratio) return;
      ratio = r;
      renderer.setPixelRatio(r);
      resize();
    }
    function adapt(ms, live) {
      if (!live) {
        spans.length = 0;
        setRatio(STEPS[TOP]);
      } else if (last && ms - last < 250 && spans.push(ms - last) >= 30) {
        const mid = spans.sort((a, b) => a - b)[spans.length >> 1];
        spans.length = 0;
        if (mid > 36 && step > 0) { failed[step]++; step--; easy = 0; }
        else if (mid < 22 && step < TOP && failed[step + 1] < 2) { if (++easy >= 4) { step++; easy = 0; } }
        else easy = 0;
        setRatio(STEPS[step]);
      } else if (ratio !== STEPS[step] && spans.length === 0) {
        setRatio(STEPS[step]);  // playing again
      }
      last = ms;
    }

    const splats = new Map();
    return {
      kind: "scan", canvas: scanCanvas, renderer, scene, group,
      // The splat's bytes are fetched here and handed over (given a URL, Spark fetches from its worker)
      loadSplat({ splat: url }) {
        if (!splats.has(url)) {
          splats.set(url, fetch(url).then(async (r) => {
            if (!r.ok) throw new Error(`${url}: ${r.status}`);
            const mesh = new SplatMesh({ fileBytes: new Uint8Array(await r.arrayBuffer()), fileName: url.split("/").pop() });
            await mesh.initialized;
            return mesh;
          }).catch((err) => { splats.delete(url); throw err; }));
        }
        return splats.get(url);
      },
      // one scan at a time: its splats, and see-through planes on its floors that take the robot's shadow
      show(meta, splat) {
        room.clear();
        room.add(splat);
        // the file's positions are relative to the room's middle: Spark keeps them as half floats, finer near zero
        splat.position.fromArray(meta.scene.origin || [0, 0, 0]);
        splat.add(edits);
        edits.position.copy(splat.position).negate();
        ceiling = meta.scene.ceiling ?? Infinity;
        open = 0;
        scene.background.set(meta.scene.background || css("--scan-sky"));   // each scan's own, from the manifest
        for (const m of shadows.children) m.geometry.dispose();
        shadows.clear();
        for (const [x0, x1, z0, z1, y] of meta.scene.shadow || []) {
          const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.32, depthWrite: false }));
          m.position.set((x0 + x1) / 2, y + 0.004, (z0 + z1) / 2);
          m.receiveShadow = true;
          m.renderOrder = 2;  // after the splats
          shadows.add(m);
        }
      },
      follow(rf) {
        sun.target.position.set(rf.x, 0, rf.z);
        sun.position.set(rf.x + 2.2, 7.5, rf.z + 2.8);
      },
      // `clear`: the camera orbits the robot and may stand behind a wall, so the way to `target` is cut free
      frame(ms, target, clear, live) {
        // the lid comes off within a third of a second, from 2 m above the ceiling's height down to it
        const want = camera.position.y > ceiling - 0.15 ? 1 : 0;
        open += Math.sign(want - open) * Math.min(Math.abs(want - open), last ? (ms - last) / 300 : 1);
        lid.visible = open > 0.001;
        if (lid.visible) above.position.set(0, ceiling + 2 * (1 - open) * (1 - open), 0);
        dir.copy(camera.position).sub(target);
        const len = dir.length();
        cut.visible = clear && len > 1.2;
        if (cut.visible) {
          dir.divideScalar(len);
          tunnel.quaternion.setFromUnitVectors(UP, dir);
          tunnel.scale.set(1, len - 0.6 + 2, 1);                             // from 0.6 m before the target to past the camera
          tunnel.position.copy(target).addScaledVector(dir, 0.6 + (len - 0.6 + 2) / 2);
        }
        adapt(ms, live);
      },
    };
  }

  const stages = {};
  const getStage = (kind) => (stages[kind] ??= (kind === "scan" ? makeScan() : Promise.resolve(makeStudio()))
    .catch((err) => { delete stages[kind]; throw err; }));  // tried again on the next click
  let stage = null;  // the one on screen

  // ---- asset caches
  const gltfLoader = new GLTFLoader();
  const robotCache = new Map();
  const clipCache = new Map();

  // meshes cast and take shadows; see-through ones (a glass door) do neither and are drawn after the splats
  function prepare(root) {
    root.traverse((o) => {
      if (!o.isMesh) return;
      const glass = o.material?.transparent;
      o.castShadow = !glass;
      o.receiveShadow = !glass;
      o.frustumCulled = false;
      if (o.material) o.material.side = THREE.DoubleSide;
      if (glass) { o.renderOrder = 3; o.material.depthWrite = false; }
    });
  }

  async function getRobot(kind, name) {
    const key = `${kind}:${name}`;  // each stage has its own copy
    if (robotCache.has(key)) return robotCache.get(key);
    const p = gltfLoader.loadAsync(manifest.robots[name]).then((gltf) => {
      const root = gltf.scene;
      const nodes = [];
      prepare(root);
      for (let i = 0; i < 200; i++) {
        const n = root.getObjectByName(`r${String(i).padStart(2, "0")}`);
        if (!n) break;
        nodes.push(n);
      }
      return { root, nodes };
    });
    robotCache.set(key, p);
    return p;
  }

  async function getClipAssets(meta) {
    if (clipCache.has(meta.id)) return clipCache.get(meta.id);
    const propsUrl = `media/viewer/clips/${meta.id}_props.glb`;
    const motUrl = `media/viewer/clips/${meta.id}_motion.bin.gz`;
    const p = Promise.all([
      meta.has_props ? takeBytes(propsUrl).then((buf) => gltfLoader.parseAsync(buf, "media/viewer/clips/")) : Promise.resolve(null),
      loadMotionBin(motUrl, takeBytes(motUrl)),
      meta.scene ? getStage("scan").then((st) => st.loadSplat(meta.scene)) : null,
    ]).then(([propsGltf, motion, splat]) => {
      let propsRoot = null;
      const objNodes = [];
      if (propsGltf) {
        propsRoot = propsGltf.scene;
        prepare(propsRoot);
        for (let i = 0; i < meta.n_obj; i++) {
          const n = propsRoot.getObjectByName(`o${String(i).padStart(2, "0")}`);
          if (n) objNodes.push(n);
        }
      }
      return { propsRoot, objNodes, motion, splat };
    });
    p.catch(() => clipCache.delete(meta.id));  // a failed download is tried again on the next click
    clipCache.set(meta.id, p);
    return p;
  }

  // ---- active scene state
  let activeMeta = null;
  let activeRobot = null;
  let activeClip = null;
  let loadSeq = 0;

  let playing = true;
  let speed = 1.0;
  let simTime = 0.0;
  let camMode = "follow"; // "follow" | "hand" | "overview" | "path" (the clip's planned camera, where it has one)

  // ---- damped spherical orbit camera (works smoothly on top of Follow / Hand / Overview!)
  const camState = {
    az: -0.9, el: 0.34, radius: 3.4,
    tAz: -0.9, tEl: 0.34, tRadius: 3.4,
    pan: new THREE.Vector3(), tPan: new THREE.Vector3(),
    anchor: new THREE.Vector3(0, 0.9, 0),
    tAnchor: new THREE.Vector3(0, 0.9, 0),
    snap: true,
  };

  function defaultCamFor(meta, mode) {
    const azRad = ((meta.azimuth ?? -50) * Math.PI) / 180;
    const [bmin, bmax] = meta.bounds;
    const cx = 0.5 * (bmin[0] + bmax[0]);
    const cy = 0.5 * (bmin[1] + bmax[1]);
    const cz = 0.5 * (bmin[2] + bmax[2]);
    const dx = bmax[0] - bmin[0], dy = bmax[1] - bmin[1], dz = bmax[2] - bmin[2];
    const span = Math.hypot(dx, dy, dz);

    if (mode === "hand") {
      return {
        az: azRad,
        el: meta.scene ? 0.5 : 0.36,
        radius: meta.robot === "smplx" ? 1.05 : 1.35,
        anchor: null,
      };
    }
    // a scanned room is looked into from further up (its ceiling is left out), at the distances its manifest entry gives;
    // a studio clip may give its own as well (`camera`: the basketball shot, close enough to see the jump)
    const own = (meta.scene ?? meta.camera)?.[mode === "overview" ? "overview" : "follow"];
    if (mode === "overview") {
      return {
        az: azRad,
        el: own?.elevation ?? 0.42,
        radius: own?.radius ?? Math.max(2.6, Math.min(9.5, span * 1.10)),
        anchor: new THREE.Vector3(cx, Math.max(0.65, Math.min(1.6, cy)), cz),
      };
    }
    // follow
    const tallH = dy > 2.2 ? dy * 1.65 : (meta.robot === "h2" ? 3.9 : 3.2);
    return {
      az: azRad,
      el: own?.elevation ?? 0.34,
      radius: own?.radius ?? Math.max(2.6, tallH),
      anchor: null,
    };
  }

  const hasPath = () => Boolean(activeClip?.motion.camEye);
  function setCamMode(mode) {
    camMode = mode;
    for (const b of camBtns) b.setAttribute("aria-pressed", String(b.dataset.vcam === mode));
  }
  function applyCamPreset(mode, snap = false) {
    if (mode === "path" && !hasPath()) mode = "follow";
    setCamMode(mode);
    if (!activeMeta) return;
    if (mode === "path") { camState.snap = true; return; }
    const p = defaultCamFor(activeMeta, mode);
    camState.tAz = p.az;
    camState.tEl = p.el;
    camState.tRadius = p.radius;
    camState.tPan.set(0, 0, 0);
    if (p.anchor) camState.tAnchor.copy(p.anchor);
    if (snap) camState.snap = true;
  }

  // The visitor takes over from the planned camera: the orbit starts where that camera stands, round what it looks
  // at, and from there follows the robot. Nothing jumps.
  const _eye = new THREE.Vector3(), _look = new THREE.Vector3(), _off = new THREE.Vector3();
  function takeOver() {
    if (camMode !== "path") return;
    _off.copy(_eye).sub(_look);
    const r = Math.max(0.6, _off.length());
    camState.radius = camState.tRadius = Math.min(20, r);
    camState.el = camState.tEl = Math.max(0.04, Math.min(1.48, Math.asin(Math.max(-1, Math.min(1, _off.y / r)))));
    camState.az = camState.tAz = Math.atan2(_off.z, _off.x);
    camState.pan.set(0, 0, 0);
    camState.tPan.set(0, 0, 0);
    camState.anchor.copy(_look);
    setCamMode("follow");
  }

  // ---- pointer & wheel controls
  let dragMode = 0; // 0 none, 1 orbit, 2 pan
  let lastX = 0, lastY = 0;
  const activePointers = new Map();
  let lastPinchDist = 0;

  for (const canvas of canvases) {
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointers.size === 1) {
        dragMode = (e.button === 2 || e.shiftKey) ? 2 : 1;
        lastX = e.clientX; lastY = e.clientY;
      } else if (activePointers.size === 2) {
        dragMode = 0;
        const pts = [...activePointers.values()];
        lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      takeOver();
      if (activePointers.size === 2) {
        const pts = [...activePointers.values()];
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (lastPinchDist > 0) {
          camState.tRadius = Math.max(0.45, Math.min(20, camState.tRadius * (lastPinchDist / Math.max(1, d))));
        }
        lastPinchDist = d;
        return;
      }
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
      if (dragMode === 1) {
        camState.tAz -= dx * 0.007;
        camState.tEl = Math.max(0.04, Math.min(1.48, camState.tEl + dy * 0.006));
      } else if (dragMode === 2) {
        const scale = camState.tRadius * 0.0016;
        const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
        const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
        camState.tPan.addScaledVector(right, -dx * scale).addScaledVector(up, dy * scale);
      }
    });
    const endPtr = (e) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size === 0) { dragMode = 0; lastPinchDist = 0; }
    };
    canvas.addEventListener("pointerup", endPtr);
    canvas.addEventListener("pointercancel", endPtr);
    canvas.addEventListener("dblclick", () => applyCamPreset(camMode, false));
    canvas.addEventListener("wheel", (e) => {   // (the dialog is modal: the page behind has no scroll to take)
      e.preventDefault();
      takeOver();
      const factor = Math.exp(e.deltaY * 0.0012);
      camState.tRadius = Math.max(0.45, Math.min(20, camState.tRadius * factor));
    }, { passive: false });
  }

  // ---- playback & toolbar controls
  function updatePlayUI() {
    if (!playBtn) return;
    playBtn.setAttribute("aria-label", playing ? "Pause" : "Play");
    playBtn.innerHTML = playing
      ? `<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="2.5" width="3.2" height="11" rx="0.8" fill="currentColor"/><rect x="9.3" y="2.5" width="3.2" height="11" rx="0.8" fill="currentColor"/></svg>`
      : `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5L13 8l-9 5.5z" fill="currentColor"/></svg>`;
  }
  playBtn?.addEventListener("click", () => { playing = !playing; updatePlayUI(); });
  scrubEl?.addEventListener("input", () => {
    if (!activeClip) return;
    simTime = parseFloat(scrubEl.value) * activeClip.motion.duration;
  });
  for (const b of speedBtns) {
    b.addEventListener("click", () => {
      speed = parseFloat(b.dataset.vspeed);
      for (const x of speedBtns) x.setAttribute("aria-pressed", String(x === b));
    });
  }
  for (const b of camBtns) {
    b.addEventListener("click", () => applyCamPreset(b.dataset.vcam, false));
  }
  zoomInBtn?.addEventListener("click", () => { takeOver(); camState.tRadius = Math.max(0.45, camState.tRadius * 0.78); });
  zoomOutBtn?.addEventListener("click", () => { takeOver(); camState.tRadius = Math.min(20, camState.tRadius * 1.28); });
  resetBtn?.addEventListener("click", () => applyCamPreset(camMode, false));

  // ---- apply motion frame at time `t` with smooth linear pos + quaternion slerp
  const _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion();
  const _rf = new THREE.Vector3(), _hf = new THREE.Vector3();

  function applyFrame(t) {
    if (!activeClip || !activeRobot) return;
    const m = activeClip.motion;
    const fExact = Math.max(0, Math.min(m.nFrames - 1, t * m.fps));
    const i0 = Math.floor(fExact);
    const i1 = Math.min(m.nFrames - 1, i0 + 1);
    const alpha = fExact - i0;
    const nNodes = m.nNodes;
    const rNodes = activeRobot.nodes;
    const oNodes = activeClip.objNodes;
    const nRob = rNodes.length;
    const INV = 1 / 32767;

    const pOff0 = i0 * nNodes * 3, pOff1 = i1 * nNodes * 3;
    const qOff0 = i0 * nNodes * 4, qOff1 = i1 * nNodes * 4;

    for (let j = 0; j < nNodes; j++) {
      const node = j < nRob ? rNodes[j] : oNodes[j - nRob];
      if (!node) continue;
      const p0 = pOff0 + j * 3, p1 = pOff1 + j * 3;
      node.position.set(
        m.pos[p0] + (m.pos[p1] - m.pos[p0]) * alpha,
        m.pos[p0 + 1] + (m.pos[p1 + 1] - m.pos[p0 + 1]) * alpha,
        m.pos[p0 + 2] + (m.pos[p1 + 2] - m.pos[p0 + 2]) * alpha
      );
      const q0 = qOff0 + j * 4, q1 = qOff1 + j * 4;
      _q0.set(m.quats[q0] * INV, m.quats[q0 + 1] * INV, m.quats[q0 + 2] * INV, m.quats[q0 + 3] * INV).normalize();
      _q1.set(m.quats[q1] * INV, m.quats[q1 + 1] * INV, m.quats[q1 + 2] * INV, m.quats[q1 + 3] * INV).normalize();
      node.quaternion.copy(_q0).slerp(_q1, alpha);
    }

    // Focus targets for camera & shadow frustum
    const f0 = i0 * 3, f1 = i1 * 3;
    _rf.set(
      m.rootFocus[f0] + (m.rootFocus[f1] - m.rootFocus[f0]) * alpha,
      m.rootFocus[f0 + 1] + (m.rootFocus[f1 + 1] - m.rootFocus[f0 + 1]) * alpha,
      m.rootFocus[f0 + 2] + (m.rootFocus[f1 + 2] - m.rootFocus[f0 + 2]) * alpha
    );
    _hf.set(
      m.handFocus[f0] + (m.handFocus[f1] - m.handFocus[f0]) * alpha,
      m.handFocus[f0 + 1] + (m.handFocus[f1 + 1] - m.handFocus[f0 + 1]) * alpha,
      m.handFocus[f0 + 2] + (m.handFocus[f1 + 2] - m.handFocus[f0 + 2]) * alpha
    );

    stage.follow(_rf);

    if (camMode === "path" && m.camEye) {
      // the planned camera cuts now and then (onto the balcony, to the bathroom's door): a cut is not interpolated
      const e = m.camEye, g = m.camTarget;
      const a = Math.hypot(e[f1] - e[f0], e[f1 + 1] - e[f0 + 1], e[f1 + 2] - e[f0 + 2]) > 0.8 ? 0 : alpha;
      _eye.set(e[f0] + (e[f1] - e[f0]) * a, e[f0 + 1] + (e[f1 + 1] - e[f0 + 1]) * a, e[f0 + 2] + (e[f1 + 2] - e[f0 + 2]) * a);
      _look.set(g[f0] + (g[f1] - g[f0]) * a, g[f0 + 1] + (g[f1 + 1] - g[f0 + 1]) * a, g[f0 + 2] + (g[f1 + 2] - g[f0 + 2]) * a);
    } else if (camMode === "follow") {
      camState.tAnchor.copy(_rf);
    } else if (camMode === "hand") {
      camState.tAnchor.copy(_hf);
    }
  }

  // ---- clip selection (the dialog's bar carries the clip's kind and title; the stage's badge names the body)
  async function selectClip(meta) {
    const seq = ++loadSeq;
    activeMeta = meta;
    if (badgeEl) badgeEl.innerHTML = `<b>${meta.robot === "smplx" ? "SMPL-X" : meta.robot === "g1" ? "G1 + Revo2" : "H2 + Sharpa Wave"}</b>`;
    if (loadingEl) {
      loadingEl.hidden = false;
      loadingEl.textContent = meta.scene ? `Loading the scanned scene…` : `Loading 3D scene…`;
    }

    const kind = meta.scene ? "scan" : "studio";
    let next, robot, clip;
    try {
      [next, robot, clip] = await Promise.all([getStage(kind), getRobot(kind, meta.robot), getClipAssets(meta)]);
    } catch (err) {
      console.error("viewer: clip failed to load", meta.id, err);
      if (seq === loadSeq && loadingEl) loadingEl.textContent = "This clip could not be loaded.";
      return;
    }
    if (seq !== loadSeq) return; // superseded by another click

    stage = next;
    for (const c of canvases) c.hidden = c !== stage.canvas;
    stage.group.clear();
    stage.group.add(robot.root);
    if (clip.propsRoot) stage.group.add(clip.propsRoot);
    if (meta.scene) stage.show(meta, clip.splat);
    camera.fov = meta.scene?.vfov ?? STUDIO_FOV;
    resize();

    activeRobot = robot;
    activeClip = clip;
    if (pathBtn) pathBtn.hidden = !hasPath();
    simTime = 0.0;
    playing = true;
    updatePlayUI();
    applyCamPreset(meta.default_cam || "follow", true);
    applyFrame(0.0);
    if (loadingEl) loadingEl.hidden = true;
  }

  // a still for the thumbnails (tools/capture_viewer_thumbs.mjs): the clip at `frac` of its length, paused
  async function capture(meta, frac = 0.45) {
    await selectClip(meta);
    if (activeMeta !== meta || !activeClip) throw new Error(`Clip ${meta.id} did not load`);
    playing = false;
    updatePlayUI();
    simTime = Math.max(0, Math.min(activeClip.motion.duration, frac * activeClip.motion.duration));
    camState.snap = true;
    applyFrame(simTime);
    // splats are sorted for the new view in a worker: give that a moment before the picture is taken
    if (meta.scene) await new Promise((r) => setTimeout(r, 2500));
    // Force one synchronous render with snapped camera
    camState.snap = true;
    draw(performance.now(), 0);
    return stage.canvas.toDataURL("image/jpeg", 0.92);
  }

  // frames for the cards' looping previews (tools/capture_viewer_previews.mjs): the clip is loaded once and the
  // animation loop stopped (previewStart, which returns the clip's length), then each frame is drawn at its own time
  // (previewFrame; `dt` is the clip's time since the frame before, for the camera's damping) and handed back as a
  // JPEG of w x h, cut to that shape from the middle of the stage
  let previewCanvas = null;
  async function previewStart(meta) {
    await selectClip(meta);
    if (activeMeta !== meta || !activeClip) throw new Error(`Clip ${meta.id} did not load`);
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    playing = false;
    updatePlayUI();
    return activeClip.motion.duration;
  }
  async function previewFrame(t, dt, first, w = 640, h = 360) {
    simTime = Math.max(0, Math.min(activeClip.motion.duration, t));
    if (first) camState.snap = true;
    applyFrame(simTime);
    // splats are sorted for the new view in a worker: give that a moment before the picture is taken
    if (activeMeta.scene) {
      draw(performance.now(), 0);
      await new Promise((r) => setTimeout(r, first ? 2500 : 140));
    }
    if (first) camState.snap = true;
    draw(performance.now(), first ? 0 : dt);
    const src = stage.canvas, ar = w / h;
    let sw = src.width, sh = src.height, sx = 0, sy = 0;
    if (sw / sh > ar) { const cw = sh * ar; sx = (sw - cw) / 2; sw = cw; } else { const ch = sw / ar; sy = (sh - ch) / 2; sh = ch; }
    previewCanvas ??= document.createElement("canvas");
    previewCanvas.width = w; previewCanvas.height = h;
    const ctx = previewCanvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
    return previewCanvas.toDataURL("image/jpeg", 0.95);
  }

  // ---- size: the canvases have none while the dialog is closed; they are sized when it opens (the observer), when the
  // window changes, and when a clip moves to the other stage
  function resize() {
    if (!stage) return;
    const w = stage.canvas.clientWidth, h = stage.canvas.clientHeight;
    if (!w || !h) return;
    stage.renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const sized = new ResizeObserver(resize);
  for (const c of canvases) sized.observe(c);

  // ---- the animation loop: it runs only while the dialog is open (start, stop)
  let prevMs = 0, raf = 0, drawn = 0;
  const _tgt = new THREE.Vector3();

  // The camera: on its planned path, or orbiting (damped) round what the mode follows
  function draw(ms, dt) {
    const damp = camState.snap ? 1.0 : Math.min(1.0, dt * 8.0);
    camState.az += (camState.tAz - camState.az) * damp;
    camState.el += (camState.tEl - camState.el) * damp;
    camState.radius += (camState.tRadius - camState.radius) * damp;
    camState.pan.lerp(camState.tPan, damp);
    camState.anchor.lerp(camState.tAnchor, camState.snap ? 1.0 : Math.min(1.0, dt * 5.0));
    camState.snap = false;

    const planned = camMode === "path" && hasPath();
    if (planned) {
      _tgt.copy(_look);
      camera.position.copy(_eye);
    } else {
      _tgt.copy(camState.anchor).add(camState.pan);
      const cosEl = Math.cos(camState.el);
      camera.position.set(
        _tgt.x + camState.radius * cosEl * Math.cos(camState.az),
        _tgt.y + camState.radius * Math.sin(camState.el),
        _tgt.z + camState.radius * cosEl * Math.sin(camState.az)
      );
    }
    camera.lookAt(_tgt);
    stage.frame(ms, _tgt, !planned && camMode !== "overview", playing);
    stage.renderer.render(stage.scene, camera);
    drawn++;
  }

  function tick(ms) {
    raf = requestAnimationFrame(tick);
    if (!stage) { prevMs = 0; return; }
    const dt = prevMs ? Math.min(0.08, (ms - prevMs) / 1000) : 0;
    prevMs = ms;

    if (activeClip) {
      const dur = Math.max(0.01, activeClip.motion.duration);
      if (playing) {
        simTime = (simTime + dt * speed) % dur;
      }
      applyFrame(simTime);
      if (scrubEl && document.activeElement !== scrubEl) {
        scrubEl.value = String(simTime / dur);
      }
      if (timeEl) {
        timeEl.textContent = `${simTime.toFixed(1)}s / ${dur.toFixed(1)}s`;
      }
    }
    draw(ms, dt);
  }

  return {
    // the dialog opened on a clip, or went on to another: load it, play it from the start
    open(meta) {
      if (!raf) { prevMs = 0; raf = requestAnimationFrame(tick); }
      return selectClip(meta);
    },
    // the dialog closed: no more frames, and a clip still loading does not take the stage
    stop() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      loadSeq++;
      activePointers.clear();
      dragMode = 0;
    },
    capture, previewStart, previewFrame,
    stats: () => ({ drawn, running: raf !== 0, renderers }),
  };
}
