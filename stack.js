// The stack beside the first screen's scene: what goes into the demonstration that plays there, as one figure on
// the demonstration's clock. hero.js owns the clock and calls draw() with every frame it draws.
//
// On the left, what the synthesis is given: the step that plays (a chip), the hand at its anchor as the object sees
// it (a small live view from a camera that rides on the object), and the root's path from above. Wires lead from
// them into three layers, which share a time axis: "now" stands still at a quarter of it and the task flows past,
// from right to left. What is left of now has happened and is drawn in full; what is right of it is still to come
// and is pale or dashed.
//   I     Grasp anchors   a rail per hand, with a bar while the hand is anchored on an object
//   II    Body motion     the robot as it stands every second or so, with the three points that steer it (root and
//                         wrists) drawn through the row as lines; under the row, an arc for every step of a foot
//   I+II  Synthetic HOI   a row per object, a gold line under it while a hand holds it, and a row per part of the
//                         robot (arms, waist, legs) with a line per joint: how fast each moves, all on the one
//                         clock (the brighter, the faster)
// While Part I's anchors are found (and the motion's time stands still) the axis shows the whole task; then it
// zooms in to some seconds around now, and out again at the very end.
//
// Nothing here is extra data. The robots in the middle layer and the hand's view are the scene's own meshes, drawn
// by hero.js at the times and places asked for (gl.figure, gl.anchor); the lines, the speeds and the map are read
// from the animation that the scene plays, the contacts and the steps from scene.json (tools/export_hero.py).
//
// Three canvases lie on one another. #stack-cv, 2D: the figure. #stack-gl, WebGL, hero.js's: the robot as it is
// now and the hand's view, drawn where they show, every frame. #stack-top, 2D: what lies over those two. The robots
// at other times are drawn once each on the WebGL canvas, copied out and kept (`shots`); a frame that needs new ones
// takes them first and then clears that canvas for what it shows.
//
// It is drawn in light lines on the page's dark ground. Its colours are the page's, read from site.css when the stack
// is made (palette.js): INK the text's, MUTED the secondary text's, PAPER the ground's (what knocks a mark out of
// what lies under it), ACCENT the page's accent (the dial that is now), the paper's gold, orange and blue, and the
// three points that steer the robot; VIEW the ground of the hand's view, MAP that of the map.
//
// What it writes is in the page's text face (SANS, site.css's --display, read with the colours), in sentence case:
// the rows' names (TAG), the objects' names in layer I. The seconds on the axis, numbers with their units, are in the
// monospace (MONO, --mono).
import { rgb } from "./palette.js";
let INK, MUTED, PAPER, ACCENT, GOLD, ORANGE, BLUE, ROOT, LEFT, RIGHT, VIEW, MAP;
let SANS = '"Manrope", "Helvetica Neue", Arial, sans-serif', MONO = '"JetBrains Mono", ui-monospace, Menlo, monospace', TAG = "";
const TAU = Math.PI * 2;
const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);   // "door" -> "Door"
const rgba = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), clamp01 = (x) => clamp(x, 0, 1);
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };

// The robot's key points: a node of the robot, and an offset in that node's frame (x forward, y left, z up).
// hero.js reads them from the robot it draws and from a copy that it sets to other times of the motion.
export const POINTS = [
  ["pelvis"], ["torso_link", [0, 0, 0.25]], ["torso_link", [0.01, 0, 0.43]],                                                       // 0 root, 1 neck, 2 head
  ["left_shoulder_roll_link"], ["left_elbow_link"], ["left_wrist_yaw_link"], ["left_wrist_yaw_link", [0.17, 0, 0]],               // 3-6 left arm
  ["right_shoulder_roll_link"], ["right_elbow_link"], ["right_wrist_yaw_link"], ["right_wrist_yaw_link", [0.17, 0, 0]],           // 7-10 right arm
  ["left_hip_roll_link"], ["left_knee_link"], ["left_ankle_roll_link"], ["left_ankle_roll_link", [0.13, 0, -0.03]],               // 11-14 left leg
  ["right_hip_roll_link"], ["right_knee_link"], ["right_ankle_roll_link"], ["right_ankle_roll_link", [0.13, 0, -0.03]],           // 15-18 right leg
];
const ROOT_I = 0, LW = 5, RW = 9, LHIP = 11, RHIP = 15;

// How the robot is looked at for its pictures in layer II: from its own front right and a little above, so that it
// always faces the same way (to the right, into the time to come) whatever way it faces in the room. FIG is the
// part of space a picture shows, in metres, around a point at the pelvis's place and FIG.y above the floor: from
// 5 cm under the floor to 1.43 m above it, which leaves the G1 (1.32 m tall) a little air over its head. FOOT is
// where the floor lies in a picture, from its top, as a share of its height
export const FIG = { w: 1.5, h: 1.48, y: 0.69 };
const FOOT = (FIG.y + FIG.h / 2) / FIG.h;
const AZ = (55 * Math.PI) / 180, EL = (9 * Math.PI) / 180;
// From the key points P: the picture's centre c, the camera's right r and up u, and z, which points at the camera;
// f is the robot's forward on the floor.
export function bodyBasis(P) {
  let lx = P[3 * LHIP] - P[3 * RHIP], lz = P[3 * LHIP + 2] - P[3 * RHIP + 2];   // to the robot's left, on the floor
  const n = Math.hypot(lx, lz) || 1;
  lx /= n; lz /= n;
  const fx = -lz, fz = lx;
  const hx = fx * Math.cos(AZ) - lx * Math.sin(AZ), hz = fz * Math.cos(AZ) - lz * Math.sin(AZ);   // towards the camera, on the floor
  return {
    c: [P[0], FIG.y, P[2]], f: [fx, 0, fz],
    r: [lx * Math.cos(AZ) + fx * Math.sin(AZ), 0, lz * Math.cos(AZ) + fz * Math.sin(AZ)],
    u: [-hx * Math.sin(EL), Math.cos(EL), -hz * Math.sin(EL)],
    z: [hx * Math.cos(EL), Math.sin(EL), hz * Math.cos(EL)],
  };
}
const across = (b, P, i) => (P[3 * i] - b.c[0]) * b.r[0] + (P[3 * i + 2] - b.c[2]) * b.r[2];
const upward = (b, P, i) => (P[3 * i] - b.c[0]) * b.u[0] + (P[3 * i + 1] - b.c[1]) * b.u[1] + (P[3 * i + 2] - b.c[2]) * b.u[2];

// the rows of layer I+II: the objects (by the names the contacts in scene.json give them, and their nodes), then the
// robot in three parts: the arms and the legs each a row (the left's joints over the right's), the waist between.
// The cap is a body of its own that rides on the jug until it is unscrewed
const THINGS = { door: "washer_door", toy: "toy", jug: "bottle", cap: "bottle_cap", drawer: "washer_drawer" };
const LEG = ["hip_pitch", "hip_roll", "hip_yaw", "knee", "ankle_pitch", "ankle_roll"], ARM = ["shoulder_pitch", "shoulder_roll", "shoulder_yaw", "elbow", "wrist_roll", "wrist_pitch", "wrist_yaw"];
const RATE = 25;                                          // columns per second of those rows; the clips' own rate
const NROWS = Object.keys(THINGS).length + 3;
// the layer's height: its name (HEAD), then the rows; it takes PITCH a row, and GAP between objects and robot, where
// there is room for that (arrange()). A row is named where it gets SPELL or more, so that the names (11 px) keep
// clear of each other; else the rows go thin and only the two groups are named. Below LAMP a row there is a lamp
// for each group instead of each row (a lamp is 5 px across)
const HEAD = 22, PITCH = 14, GAP = 4, SPELL = 12, LAMP = 7;
// the names that stand left of the clock: the rows' (or, where the rows go thin, the groups'), and the hands' rails
const NAMES = { rows: [...Object.keys(THINGS).map(sentence), "Arms", "Waist", "Legs"], groups: ["Objects", "Robot"], hands: ["L hand", "R hand"] };
// a row is "active" now while its level there (objects) or its joints' mean level (robot), over 0.4 s, is above this
const BUSY = { objects: 0.12, robot: 0.3 };

export function makeStack({ root, meta, clips, pose, gl, plan, player, duration, onDirty }) {
  [INK, MUTED, PAPER, ACCENT, GOLD, ORANGE, BLUE, ROOT, LEFT, RIGHT, MAP] = ["--ink", "--muted", "--bg", "--accent", "--gold", "--orange", "--blue", "--root", "--lwrist", "--rwrist", "--stage"].map(rgb);
  VIEW = [rgb("--view-top"), rgb("--view-bottom")];
  const face = (name, or) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || or;
  SANS = face("--display", SANS); MONO = face("--mono", MONO); TAG = `600 11px ${SANS}`;
  const FPS = meta.fps, D = duration, N = Math.floor(D * RATE) + 1;
  const hands = meta.stack?.hands ?? { left: [], right: [] }, swing = meta.stack?.swing ?? { left: [], right: [] };
  const steps = meta.steps.map((s) => ({ name: s.name, a: s.frames[0] / FPS, b: (s.frames[1] + 1) / FPS }));
  const holds = [hands.left, hands.right].map((list) => list.map(([, a, b]) => [a / FPS, (b + 1) / FPS]));   // [left, right]: from, to in seconds
  const holding = (side, t) => holds[side].some(([a, b]) => t >= a && t < b);
  // the moments that send out ripples (see ripple()), in seconds and in order: per hand when it takes hold and when it
  // lets go; per foot when it lands. The motion's end is no letting go
  const ends = (list) => list.filter((b) => b < D - 0.1), order = (list) => list.sort((a, b) => a - b);
  const GRIP = holds.map((list) => ({ on: order(list.map(([a]) => a)), off: order(ends(list.map(([, b]) => b))) }));
  const LAND = [swing.left, swing.right].map((list) => order(list.map(([, fb]) => (fb + 1) / FPS)));
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let lastT = NaN;
  const stage = root.querySelector(".stage"), cv = root.querySelector("#stack-cv"), lid = root.querySelector("#stack-top");
  const chip = root.querySelector("#stack-chip"), chipText = chip.querySelector(".chip-text");
  const tileA = root.querySelector("#stack-tile-a"), tileB = root.querySelector("#stack-tile-b");
  const tileAName = tileA.querySelector("b"), tileAState = tileA.querySelector("span");
  const names = [...root.querySelectorAll(".stage .lane")];

  // ---- where everything is, in CSS pixels of the stage. `wide` has the column of what the synthesis is given
  const L = { W: 0, H: 0 };
  function arrange(W, H) {
    const wide = W >= 600;
    Object.assign(L, { W, H, wide, dpr: Math.min(devicePixelRatio || 1, 2) });
    L.col = wide ? Math.round(clamp(W * 0.215, 128, 172)) : 0;
    L.x0 = wide ? L.col + 32 : 0;                         // the layers' left edge: their names begin here
    L.axis = 24;
    // the three layers share the height. The first takes what its name and two rails need (on a narrow stage, which
    // has room to spare, a little more than a fifth). The third takes what its rows need at PITCH, as long as that
    // leaves the second 40 % of what the two share (half, on a narrow stage); else less, down to SPELL a row. Below
    // that the rows go thin and without their names, and the two share 65 : 35
    const room = H - L.axis - 2, first = wide ? 54 : Math.max(48, room * 0.23), rest = room - first;
    let third = Math.min(HEAD + NROWS * PITCH + GAP, rest * (wide ? 0.6 : 0.5));
    L.named = (third - HEAD - GAP) / NROWS >= SPELL;
    if (!L.named) third = rest * 0.35;
    let y = L.axis;
    L.band = [first, rest - third, third].map((h) => { const b = { y: Math.round(y), h: Math.round(h) }; y += h; return b; });
    // the clock runs between px0 and px1; left of it, the names, right-aligned, as wide as the widest needs
    const pen = cv.getContext("2d");
    pen.font = TAG;
    const widest = Math.max(...[...(L.named ? NAMES.rows : NAMES.groups), ...NAMES.hands].map((t) => pen.measureText(t).width));
    L.px0 = L.x0 + Math.max(48, Math.ceil(widest) + 14); L.px1 = W - (wide ? 10 : 2);
    stage.classList.toggle("narrow", !wide);
    stage.closest(".scrolly")?.classList.toggle("chipless", !wide);   // then the frame names the step itself
    const put = (el, r) => Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: r.w ? `${r.w}px` : "", height: r.h ? `${r.h}px` : "" });
    if (wide) {
      const top = 40, gap = 9, th = Math.floor((H - top - gap) / 2);
      L.tileA = { x: 0, y: top, w: L.col, h: th }; L.tileB = { x: 0, y: top + th + gap, w: L.col, h: H - top - th - gap };
      put(chip, { x: 0, y: 0 }); chip.style.maxWidth = `${L.x0 + 150}px`;
      put(tileA, L.tileA); put(tileB, L.tileB);
    }
    names.forEach((el, i) => put(el, { x: L.x0, y: L.band[i].y + 3 }));
    stage.classList.remove("tight");                      // a name too long for the stage: the third's key goes without "speed"
    if (names.some((el) => L.x0 + el.offsetWidth > W - 12)) stage.classList.add("tight");
    L.name = names.map((el) => el.offsetWidth); L.nameH = names.map((el) => el.offsetHeight);
    const pw = Math.round(W * L.dpr), ph = Math.round(H * L.dpr);
    if (cv.width !== pw || cv.height !== ph) { cv.width = lid.width = pw; cv.height = lid.height = ph; gl.resize(pw, ph); }
    // the WebGL canvas shows in the hand's view, with that view's round corners, and right of the column
    const r = L.tileA, k = 12, side = wide ? `h${r.w - 2 * k}a${k} ${k} 0 0 1 ${k} ${k}v${r.h - 2 * k}a${k} ${k} 0 0 1 ${-k} ${k}h${2 * k - r.w}a${k} ${k} 0 0 1 ${-k} ${-k}v${2 * k - r.h}a${k} ${k} 0 0 1 ${k} ${-k}z` : "";
    gl.canvas.style.clipPath = wide ? `path("M${r.x + k} ${r.y}${side}M${L.col + 4} 0H${Math.ceil(W)}V${Math.ceil(H)}H${L.col + 4}z")` : "";
    onDirty();
  }
  new ResizeObserver(([e]) => { if (e.contentRect.width > 40 && e.contentRect.height > 40) arrange(e.contentRect.width, e.contentRect.height); }).observe(stage);
  document.fonts?.ready.then(() => { if (L.W) arrange(L.W, L.H); });   // the names' widths, and the labels the canvas draws

  // ---- what the clips say: per column, how fast a node moves
  const track = (node, prop) => [clips.robot, clips.scene].flatMap((k) => k.tracks).find((k) => k.name === `${node}.${prop}`);
  function speed(node, arm) {                             // m/s of the node against its parent, plus `arm` metres per radian
    const out = new Float32Array(N);
    for (const [prop, stride] of [["position", 3], ["quaternion", 4]]) {
      const k = track(node, prop);
      if (!k) continue;
      const t = k.times, v = k.values;
      for (let j = 0, i = 0; j < N; j++) {
        const tau = j / RATE;
        while (i < t.length - 2 && t[i + 1] <= tau) i++;
        const a = i * stride, b = a + stride, dt = Math.max(1e-6, t[i + 1] - t[i]);
        if (stride === 3) out[j] += Math.hypot(v[b] - v[a], v[b + 1] - v[a + 1], v[b + 2] - v[a + 2]) / dt;
        else out[j] += arm * 2 * Math.acos(Math.min(1, Math.abs(v[a] * v[b] + v[a + 1] * v[b + 1] + v[a + 2] * v[b + 2] + v[a + 3] * v[b + 3]))) / dt;
      }
    }
    return out;
  }
  function level(row) {                                   // 0 to 1: against the row's own fastest moments, low speeds lifted
    const sorted = Float32Array.from(row).sort(), top = Math.max(sorted[Math.floor(0.985 * (N - 1))], 1e-4);
    return row.map((x) => (x / top < 0.02 ? 0 : Math.pow(Math.min(1, x / top), 0.6)));
  }
  const held = (thing) => {                               // per column, 1 while either hand is anchored on the thing
    const out = new Float32Array(N);
    for (const side of ["left", "right"]) for (const [name, a, b] of hands[side]) if (name === thing) for (let j = Math.ceil(a / FPS * RATE); j <= Math.min(N - 1, b / FPS * RATE); j++) out[j] = 1;
    return out;
  };
  // the cap's motion of its own: it rides on the jug until it is unscrewed, and that ride is the jug's motion, not the
  // cap's. So per column the smaller of its speed in the room and its speed in the jug's frame. While it rides, the
  // motion keeps it on the jug only to some millimetres a frame (up to 0.09 m/s in the jug's frame, against 0.2 to
  // 0.7 while a hand turns it): less than `still` counts as none
  function capSpeed(node, on, arm, still = 0.12) {
    const at = (name, prop, n) => {                       // the track sampled at every column, linearly
      const k = track(name, prop), out = new Float32Array(N * n);
      for (let j = 0, i = 0; j < N; j++) {
        const tau = j / RATE, t = k.times, v = k.values;
        while (i < t.length - 2 && t[i + 1] <= tau) i++;
        const w = clamp01((tau - t[i]) / Math.max(1e-6, t[i + 1] - t[i]));
        let len = 0;
        for (let e = 0; e < n; e++) { out[j * n + e] = v[i * n + e] * (1 - w) + v[(i + 1) * n + e] * w; len += out[j * n + e] ** 2; }
        if (n === 4) for (let e = 0; e < 4; e++) out[j * 4 + e] /= Math.sqrt(len) || 1;
      }
      return out;
    };
    const p = at(node, "position", 3), q = at(node, "quaternion", 4), P = at(on, "position", 3), Q = at(on, "quaternion", 4);
    const rel = new Float32Array(N * 7);                  // per column the cap in the jug's frame: position, quaternion
    for (let j = 0; j < N; j++) {
      const [x, y, z, w] = Q.subarray(4 * j, 4 * j + 4), d = [p[3 * j] - P[3 * j], p[3 * j + 1] - P[3 * j + 1], p[3 * j + 2] - P[3 * j + 2]];
      // d turned by the jug's inverse rotation: v + 2w(u x v) + 2u x (u x v), with u = -(x, y, z)
      const tx = 2 * (-y * d[2] + z * d[1]), ty = 2 * (-z * d[0] + x * d[2]), tz = 2 * (-x * d[1] + y * d[0]);
      rel.set([d[0] + w * tx - y * tz + z * ty, d[1] + w * ty - z * tx + x * tz, d[2] + w * tz - x * ty + y * tx], 7 * j);
      const [a, b, c, e] = q.subarray(4 * j, 4 * j + 4);  // conj(Q) * q
      rel.set([w * a - x * e - y * c + z * b, w * b - y * e - z * a + x * c, w * c - z * e - x * b + y * a, w * e + x * a + y * b + z * c], 7 * j + 3);
    }
    const out = speed(node, arm);
    for (let j = 0; j < N; j++) {
      const a = 7 * Math.min(j, N - 2), b = a + 7;
      const dot = Math.abs(rel[a + 3] * rel[b + 3] + rel[a + 4] * rel[b + 4] + rel[a + 5] * rel[b + 5] + rel[a + 6] * rel[b + 6]);
      const own = (Math.hypot(rel[b] - rel[a], rel[b + 1] - rel[a + 1], rel[b + 2] - rel[a + 2]) + arm * 2 * Math.acos(Math.min(1, dot))) * RATE;
      out[j] = own < still ? 0 : Math.min(out[j], own);
    }
    return out;
  }
  // over 0.4 s around each column, the mean of some rows' levels: how busy a row is, for its lamp
  function busy(lines) {
    const out = new Float32Array(N), r = 5;
    for (let j = 0; j < N; j++) {
      let sum = 0, n = 0;
      for (let k = Math.max(0, j - r); k <= Math.min(N - 1, j + r); k++) for (const line of lines) { sum += line[k]; n++; }
      out[j] = sum / n;
    }
    return out;
  }
  // the rows from the top down: the objects in the order the hands first take hold of them, then the robot. Each row
  // has its lines (one for an object, one per joint for the robot), the column's level in each; an object's also when
  // it is held. `busy` says when its lamp is lit
  const first = (thing) => Math.min(...[...hands.left, ...hands.right].filter(([name]) => name === thing).map(([, a]) => a));
  const joints = (side, list) => list.map((j) => level(speed(`${side}_${j}_link`, 1)));
  const grip = (thing) => {                               // when a hand takes hold of the thing, and when the last lets go
    const spans = [...hands.left, ...hands.right].filter(([name]) => name === thing).map(([, a, b]) => [a / FPS, (b + 1) / FPS]).sort((p, q) => p[0] - q[0]);
    const on = [], off = [];
    for (const [a, b] of spans) if (off.length && a <= off[off.length - 1]) off[off.length - 1] = Math.max(off[off.length - 1], b); else { on.push(a); off.push(b); }
    return { on, off: ends(off) };
  };
  const ROWS = [
    ...Object.keys(THINGS).sort((a, b) => first(a) - first(b)).map((thing) => {
      const node = THINGS[thing], line = level(thing === "cap" ? capSpeed(node, THINGS.jug, 0.25) : speed(node, 0.25));
      return { name: sentence(thing), group: "objects", colour: BLUE, lines: [line], held: held(thing), grip: grip(thing) };
    }),
    { name: "Arms", lines: [...joints("left", ARM), ...joints("right", ARM)] },
    { name: "Waist", lines: ["waist_yaw_link", "waist_roll_link", "torso_link"].map((node) => level(speed(node, 1))) },
    { name: "Legs", lines: [...joints("left", LEG), ...joints("right", LEG)] },
  ].map((row) => ({ group: "robot", colour: INK, ...row, busy: busy(row.lines) }));
  const GROUPS = ["objects", "robot"].map((name) => ROWS.filter((row) => row.group === name));
  // the rows as an image, a column per 1/RATE s, and as tall as the rows are on the screen in device pixels: it is
  // drawn stretched along the time axis only, so that every row keeps its edges. paint() lays the rows out on whole
  // device pixels (L.rows) and makes the image, and copies of it each half as wide as the one before (`mips`): the
  // browser's own smoothing, where an image is drawn much smaller, would blur it up and down as well
  let mips = [], painted = "";
  function paint(top, h) {
    const dpr = L.dpr, Y0 = Math.round(top * dpr), Hd = Math.round((top + h) * dpr) - Y0;
    const gap = Math.round(Math.min(GAP, h * 0.06) * dpr), pitch = Math.floor((Hd - gap) / NROWS);
    const sep = pitch >= 6 ? Math.round(dpr) : pitch >= 3 ? 1 : 0, body = pitch - sep;   // a row: its body, then a thin gap
    const at = (i) => i * pitch + (ROWS[i].group === "robot" ? gap : 0);   // a row's first pixel
    L.rows = { y: Y0 / dpr, pitch: pitch / dpr, at: ROWS.map((row, i) => (Y0 + at(i) + body / 2) / dpr) };   // and its middle, in CSS pixels
    const key = `${Y0} ${Hd} ${dpr}`;
    if (key === painted) return;
    painted = key;
    let img = new ImageData(N, Hd);
    const px = img.data;
    const fill = (y, colour, a) => {                      // one line of pixels, its strength per column
      for (let j = 0, o = 4 * y * N; j < N; j++, o += 4) { px[o] = colour[0]; px[o + 1] = colour[1]; px[o + 2] = colour[2]; px[o + 3] = a(j); }
    };
    ROWS.forEach((row, i) => {
      const y0 = at(i);
      const strong = (line) => (j) => 255 * (0.06 + 0.94 * line[j]);
      if (row.held) {                                     // an object: its motion over a gold line while it is held
        const gold = Math.min(Math.round(2 * dpr), Math.floor(body / 3));
        for (let y = y0; y < y0 + body - gold; y++) fill(y, row.colour, strong(row.lines[0]));
        for (let y = y0 + body - gold; y < y0 + body; y++) fill(y, GOLD, (j) => 255 * row.held[j]);
        return;
      }
      const k = row.lines.length;
      if (body >= k) {                                    // a line per joint, on whole pixels; apart, where they are thick
        for (let e = 0; e < k; e++) {
          const a = Math.floor(e * body / k), b = Math.floor((e + 1) * body / k);
          for (let y = a; y < b - (b - a >= 3 ? 1 : 0); y++) fill(y0 + y, row.colour, strong(row.lines[e]));
        }
      } else for (let y = 0; y < body; y++) {             // fewer pixels than joints: a pixel shows the fastest of its own
        const lines = row.lines.slice(Math.floor(y * k / body), Math.floor((y + 1) * k / body));
        fill(y0 + y, row.colour, (j) => 255 * (0.06 + 0.94 * Math.max(...lines.map((line) => line[j]))));
      }
    });
    mips = [];
    for (let k = 0; ; k++) {
      const pic = document.createElement("canvas");
      pic.width = img.width; pic.height = Hd;
      pic.getContext("2d").putImageData(img, 0, 0);
      mips.push(pic);
      if (k === 4) break;                                 // down to a sixteenth
      const w = img.width, half = new ImageData(Math.ceil(w / 2), Hd), a = img.data, b = half.data;   // a pixel: the mean of two
      for (let y = 0; y < Hd; y++) for (let x = 0; x < half.width; x++) {
        const o = 4 * (y * half.width + x), i = 4 * (y * w + 2 * x), n = 2 * x + 1 < w ? 4 : 0;
        for (let e = 0; e < 4; e++) b[o + e] = (a[i + e] + a[i + n + e]) / 2;
      }
      img = half;
    }
  }

  // ---- the three points that steer the body, where they are in a picture of the robot taken at time tau:
  // [root, left wrist, right wrist] x [across, upward], in metres from the picture's centre. Kept once worked out
  const steer = new Map();
  const steerOf = (P) => { const b = bodyBasis(P); return [ROOT_I, LW, RW].flatMap((i) => [across(b, P, i), upward(b, P, i)]); };
  function steerAt(tau) {
    const k = Math.round(clamp(tau, 0, D) * 10);
    if (!steer.has(k)) steer.set(k, steerOf(pose(k / 10)));
    return steer.get(k);
  }
  // they are worked out ahead, a few at a time while the browser has nothing else to do: the first frame that shows
  // the whole task would otherwise wait for all of them
  let ahead = 0;
  const idle = window.requestIdleCallback ? (fn) => requestIdleCallback(fn, { timeout: 400 }) : (fn) => setTimeout(fn, 60);
  (function warm(deadline) {
    for (let n = 0; ahead <= D * 10 && (deadline?.timeRemaining ? deadline.timeRemaining() > 3 || deadline.didTimeout && n < 12 : n < 24); n++) steerAt(ahead++ / 10);
    if (ahead <= D * 10) idle(warm);
  })();
  // the robot's pictures that have been taken, by time (in eighths of a second), at the size they are drawn
  const shots = new Map();
  let shotSize = "", missed = false, frame = 0;
  const NEW = 2;                                          // how many new ones a frame may take

  // ---- the layers can be taken hold of and pulled, like a tape: to the left for later. (Up and down is still the
  // page's to scroll.) hero.js moves the programme by as many seconds as the pull is long on the axis
  let pull = null, perSecond = 50;
  lid.addEventListener("pointerdown", (ev) => {
    if (ev.button || ev.offsetX < L.px0 - 4) return;
    pull = { x: ev.clientX, pps: perSecond };
    lid.setPointerCapture(ev.pointerId);
    stage.classList.add("is-pulled");
    player.grab();
  });
  lid.addEventListener("pointermove", (ev) => { if (pull) player.drag((pull.x - ev.clientX) / pull.pps); else lid.classList.toggle("off-axis", ev.offsetX < L.px0 - 4); });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) lid.addEventListener(type, () => { if (pull) { pull = null; stage.classList.remove("is-pulled"); player.release(); } });

  // ---- time across the layers. `zoom` goes from 0, a window of some seconds around now, to 1, the whole task,
  // which ends `end` pixels short of the right edge: room for the robot that stands at its last second
  function view(s, end) {
    const pw = L.px1 - L.px0, near = Math.log(pw / clamp(pw / 50, 6, 10.5)), all = Math.log((pw - end) / D);
    const pps = Math.exp(near + (all - near) * s.zoom), now = L.px0 + 0.27 * pw + (s.t / D * (pw - end) - 0.27 * pw) * s.zoom;
    return { pps, now, x: (tau) => now + (tau - s.t) * pps, t: (x) => s.t + (x - now) / pps };
  }
  const box = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2))); };
  const dot = (c, x, y, r, fill, ring) => { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = fill; c.fill(); if (ring) { c.strokeStyle = ring; c.lineWidth = 1.2; c.stroke(); } };
  function plot(c, fn) {                                  // what is on the clock is clipped to the clock's stretch
    c.save(); c.beginPath(); c.rect(L.px0, 0, L.W - L.px0, L.H); c.clip();
    fn();
    c.restore();
  }
  function tag(c, text, y, on = false) {                  // a row's name, left of the clock; bright while the row is busy.
    // Its first letter, a capital, stands centred on y; the baseline on a whole device pixel, so the name stays sharp
    c.font = TAG; c.fillStyle = on ? rgba(INK) : rgba(MUTED, 0.95); c.textBaseline = "alphabetic"; c.textAlign = "right";
    c.fillText(text, L.px0 - 8, Math.round((y + c.measureText("H").actualBoundingBoxAscent / 2) * L.dpr) / L.dpr);
  }
  // ---- ripples: as something happens on "now" (a hand takes hold or lets go, a foot lands), thin rings go out from
  // its mark there and fade, as on HALO's stack. A ring's age is the motion's (s.t less the moment): it is as far out
  // at a moment of the motion however that is reached, faster at 2x as everything is. s.wave (draw()) weighs them:
  // none while paused, with reduced motion, while the motion's time stands still (Part I's anchors, the end) or while
  // the axis shows the whole task. For every moment of `times` less than `life` old, a ring from r0 to r0 + grow,
  // its alpha from a to 0; `flat` squashes it into an ellipse, a ring on the floor. They are drawn in waves(), on the
  // clock and not under the layers' names, which reach over now
  const eo = (p) => 1 - (1 - p) ** 3;
  function waves(c, fn) {
    c.save(); c.beginPath(); c.rect(L.px0, 0, L.W - L.px0, L.H);
    L.band.forEach((b, i) => { const x = Math.max(L.px0, L.x0 - 3), w = L.x0 + L.name[i] + 3 - x; if (w > 0) c.rect(x, b.y + 2, w, L.nameH[i] + 2); });
    c.clip("evenodd");
    fn();
    c.restore();
  }
  function ripple(c, times, t, life, x, y, r0, grow, colour, a, flat = 1) {
    for (const at of times) {
      const age = t - at;
      if (age < 0) break;
      if (age >= life) continue;
      const p = age / life, r = r0 + grow * eo(p);
      c.beginPath(); c.ellipse(x, y, r, r * flat, 0, 0, TAU);
      c.strokeStyle = rgba(colour, a * (1 - p)); c.lineWidth = 1; c.stroke();
    }
  }
  function flash(c, times, t, x, y, r, colour, a) {       // a mark's rim, bright for a moment after the latest of `times`
    for (const at of times) {
      const f = 1 - (t - at) / 0.28;
      if (f > 1) break;
      if (f > 0) { c.beginPath(); c.arc(x, y, r, 0, TAU); c.strokeStyle = rgba(colour, a * f * f); c.lineWidth = 1.5; c.stroke(); }
    }
  }

  // ---- the axis: seconds from now, and the dial that is now. Its ring fills as the step that plays goes on
  function drawAxis(c, v, s) {
    let every = 1;
    for (const e of [1, 2, 5, 10, 20, 30, 60]) { every = e; if (e * v.pps >= 50) break; }
    const minor = every >= 10 ? every / 2 : every >= 2 ? 1 : 0.5;
    plot(c, () => {
      c.font = `500 10px ${MONO}`; c.textBaseline = "middle"; c.textAlign = "center";
      for (let i = Math.ceil((L.px0 - v.now) / (minor * v.pps)); v.now + i * minor * v.pps <= L.px1; i++) {
        const x = Math.round(v.now + i * minor * v.pps), sec = i * minor, main = Math.abs(sec / every - Math.round(sec / every)) < 1e-6;
        if (Math.abs(x - v.now) < 16) continue;
        c.fillStyle = rgba(INK, main ? 0.07 : 0.035); c.fillRect(x, L.axis - 2, 1, L.H - L.axis);       // the grid, down through the layers
        if (!main) continue;
        const text = `${sec > 0 ? "+" : "−"}${Math.abs(sec)} s`, tw = c.measureText(text).width;
        if (x - tw / 2 < L.px0 + 2 || x + tw / 2 > L.W) continue;
        c.fillStyle = rgba(MUTED, 0.9); c.fillText(text, x, 11);
      }
    });
    // now: a soft band and a line down through the layers, in the accent
    const x = Math.round(v.now) + 0.5, g = c.createLinearGradient(x - 16, 0, x + 16, 0);
    g.addColorStop(0, rgba(ACCENT, 0)); g.addColorStop(0.5, rgba(ACCENT, 0.08)); g.addColorStop(1, rgba(ACCENT, 0));
    c.fillStyle = g; c.fillRect(x - 16, 20, 32, L.H - 20);
    c.fillStyle = rgba(ACCENT, 0.6); c.fillRect(x - 0.5, 20, 1, L.H - 20);
    // the dial
    const y = 11, beat = s.playing ? (s.time * 0.9) % 1 : 0;
    if (s.playing && !calm.matches) { c.beginPath(); c.arc(x, y, 9 + 7 * beat, 0, TAU); c.strokeStyle = rgba(ACCENT, 0.3 * (1 - beat)); c.lineWidth = 1; c.stroke(); }
    dot(c, x, y, 9.5, rgba(PAPER));
    c.beginPath(); c.arc(x, y, 8.5, 0, TAU); c.strokeStyle = rgba(INK, 0.16); c.lineWidth = 2; c.stroke();
    if (s.stepAt > 0) { c.beginPath(); c.arc(x, y, 8.5, -Math.PI / 2, -Math.PI / 2 + TAU * clamp01(s.stepAt)); c.strokeStyle = rgba(ACCENT); c.lineWidth = 2; c.stroke(); }
    dot(c, x, y, 2.6, rgba(ACCENT));
  }

  // ---- the wires from what is given into the layers, the hairlines along the layers' names, and on the right the
  // line that takes layers I and II into the third
  function drawWires(c) {
    c.lineWidth = 1;
    const head = (i) => L.band[i].y + 12;
    names.forEach((el, i) => { c.fillStyle = rgba(INK, 0.09); c.fillRect(L.x0 + L.name[i] + 10, head(i), Math.max(0, L.W - 1 - L.x0 - L.name[i] - 10), 1); });
    c.strokeStyle = rgba(INK, 0.16);
    c.beginPath(); c.moveTo(L.W - 0.5, head(0)); c.lineTo(L.W - 0.5, head(2)); c.stroke();   // I and II go into I+II
    for (const i of [0, 1]) dot(c, L.W - 0.5, head(i), 2, rgba(INK, 0.35));
    dot(c, L.W - 0.5, head(2), 2.6, rgba(BLUE));
    if (!L.wide) return;
    const elbow = (x0, y0, x1, y1, xm) => {               // out of a view's side, along, and into a layer's name
      const d = Math.sign(y1 - y0) * Math.min(5, Math.abs(y1 - y0) / 2);
      c.beginPath(); c.moveTo(x0, y0); c.lineTo(xm - 5, y0); c.quadraticCurveTo(xm, y0, xm, y0 + d);
      c.lineTo(xm, y1 - d); c.quadraticCurveTo(xm, y1, xm + 5, y1); c.lineTo(x1, y1); c.stroke();
    };
    const xm = L.col + 15, into = L.x0 - 6;
    c.strokeStyle = rgba(INK, 0.18);
    elbow(L.col + 4, 15, into, head(0), xm);                                   // the step -> which hand takes what
    elbow(L.col + 1, L.tileA.y + L.tileA.h * 0.5, into, head(1), xm);          // the anchor -> the wrists' targets
    elbow(L.col + 1, L.tileB.y + L.tileB.h * 0.5, into, head(1), xm);          // the root's path
    for (const i of [0, 1]) dot(c, into, head(i), 1.8, rgba(INK, 0.4));
  }

  // ---- I: a rail per hand; a bar while the hand is anchored. Bars that are over have a tick; on the rail under
  // "now" a ring, filled while that hand holds on, that widens for a moment as it takes hold
  function drawAnchors(c, v, s, b) {
    // the two rails under the layer's name, in the middle of the room it leaves, their bars up to 14 px high and 3 apart
    const ph = clamp(Math.floor((b.h - 26) / 2), 10, 14), top = b.y + 22 + Math.max(0, (b.h - 23 - 2 * ph - 3) / 2);
    const rail = [top + ph / 2, top + 1.5 * ph + 3];
    [["left", NAMES.hands[0]], ["right", NAMES.hands[1]]].forEach(([side, name], r) => {
      const y = Math.round(rail[r]), list = hands[side];
      tag(c, name, y);
      plot(c, () => {
        c.fillStyle = rgba(INK, 0.1); c.fillRect(L.px0, y, L.px1 - L.px0, 1);
        if (s.wave > 0) waves(c, () => {                  // under the bars: as the hand takes hold two rings, as it lets go one
          ripple(c, GRIP[r].on, s.t, 1.3, v.now, y + 0.5, 6.6, 22, GOLD, 0.5 * s.wave);
          ripple(c, GRIP[r].on, s.t, 0.9, v.now, y + 0.5, 6.6, 9, GOLD, 0.3 * s.wave);
          ripple(c, GRIP[r].off, s.t, 0.8, v.now, y + 0.5, 4.6, 11, GOLD, 0.38 * s.wave);
        });
        list.forEach(([thing, fa, fb], i) => {
          const ta = fa / FPS, tb = (fb + 1) / FPS, xa = v.x(ta), xb = Math.max(v.x(tb), xa + 4);
          if (xb < L.px0 - 60 || xa > L.W + 60) return;
          const lit = s.lit[thing] ?? 1, over = s.t >= tb, on = s.t >= ta && !over;
          box(c, xa, y - ph / 2, xb - xa, ph, ph / 2);
          c.fillStyle = rgba(PAPER); c.fill();
          c.fillStyle = rgba(GOLD, 0.1 + 0.16 * lit); c.fill();
          if (v.now > xa) { c.save(); c.beginPath(); c.rect(xa - 1, y - ph, Math.min(xb, v.now) - xa + 1, 2 * ph); c.clip(); box(c, xa, y - ph / 2, xb - xa, ph, ph / 2); c.fillStyle = rgba(GOLD); c.fill(); c.restore(); }
          box(c, xa + 0.5, y - ph / 2 + 0.5, xb - xa - 1, ph - 1, ph / 2);
          c.strokeStyle = rgba(GOLD, 0.45 + 0.55 * lit); c.lineWidth = 1; c.setLineDash(s.t < ta ? [3, 2.5] : []); c.stroke(); c.setLineDash([]);
          // its name: in the bar where it fits (beside the ring that is now while the hand holds on, else at the
          // bar's start, kept in sight while that is off the clock); or after the bar
          c.font = `600 10.5px ${SANS}`; c.textBaseline = "alphabetic"; c.textAlign = "left";
          const label = sentence(thing), tw = c.measureText(label).width, base = Math.round((y + 0.5 + c.measureText("H").actualBoundingBoxAscent / 2) * L.dpr) / L.dpr;
          let from = Math.max(xa, L.px0) + 7;
          if (on && xb - v.now - 10 >= tw + 8) from = v.now + 10;
          else if (on && v.now - from < tw + 8) from = Infinity;
          if (xb - from >= tw + 8) {
            const done = from + tw / 2 < v.now;
            c.fillStyle = done ? rgba(PAPER) : rgba(GOLD, 0.5 + 0.5 * lit); c.fillText(label, from, base);
            if (over && xb - 9 > from + tw + 4) { c.beginPath(); c.moveTo(xb - 12, y); c.lineTo(xb - 9.6, y + 2.4); c.lineTo(xb - 5.6, y - 2.6); c.strokeStyle = rgba(PAPER); c.lineWidth = 1.4; c.stroke(); }
          } else if (xa >= L.px0) {
            const next = list[i + 1] ? v.x(list[i + 1][1] / FPS) : Infinity;
            if (next - xb >= tw + 12 && Math.abs(v.now - xb - 5 - tw / 2) > tw / 2 + 8) { c.fillStyle = rgba(GOLD, 0.5 + 0.5 * lit); c.fillText(label, xb + 5, base); }   // (not under the ring that is now)
          }
        });
      });
      const held = list.some(([, fa, fb]) => s.t >= fa / FPS && s.t < (fb + 1) / FPS);
      dot(c, v.now, y + 0.5, 4.6, held ? rgba(GOLD) : rgba(PAPER), held ? rgba(PAPER) : rgba(INK, 0.55));
      if (held) { c.beginPath(); c.arc(v.now, y + 0.5, 6.6, 0, TAU); c.strokeStyle = rgba(GOLD, 0.45); c.lineWidth = 1; c.stroke(); }
      if (s.wave > 0) flash(c, GRIP[r].on, s.t, v.now, y + 0.5, 6.6, GOLD, 0.95 * s.wave);
    });
  }

  // ---- II: the robot every so often, as it stands at that time (pictures, from `shots`); now, as it is in the
  // scene (on the WebGL canvas). Through the row run the three points that steer it; under the row, an arc for
  // every step of a foot
  function bodyBox(b) {                                   // a picture's place and size in the layer; pixels per metre
    const top = b.y + 21, ground = b.y + b.h - 9, sh = (ground - top) / FOOT, sw = sh * FIG.w / FIG.h;
    return { top, ground, sh, sw, per: sh / FIG.h, cy: top + sh / 2, pw: Math.round(sw * L.dpr), ph: Math.round(sh * L.dpr) };
  }
  function bodyTimes(v, s, g) {                           // the pictures in view: [time, x, how strong]
    // they stand on a grid of times that halves as the view zooms in; the new ones fade in between the old
    const room = g.sw * 0.6, out = [];
    let every = 0.625;
    while (every * v.pps < room) every *= 2;
    const fine = smooth((every / 2 * v.pps / room - 0.62) / 0.36), half = every / 2;
    const ta = Math.max(0, v.t(L.px0 - g.sw)), tb = Math.min(D, v.t(L.W + g.sw));
    for (let i = Math.ceil(ta / half); i * half <= tb; i++) {
      const tau = i * half, x = v.x(tau);
      const a = (i % 2 ? fine : 1) * smooth(Math.abs(x - v.now) / (0.7 * room) - 0.28) * (tau < s.t ? 0.26 : 0.6);
      if (a >= 0.02) out.push([tau, x, a]);
    }
    return out;
  }
  function drawBody(c, v, s, g, times) {
    const { top, ground, sh, sw, per, cy } = g, colours = [ROOT, LEFT, RIGHT];
    plot(c, () => {
      // the ground, and the feet: an arc while a foot steps
      c.fillStyle = rgba(INK, 0.1); c.fillRect(L.px0, Math.round(ground), L.px1 - L.px0, 1);
      // as a foot lands (its arc's end passes now), one small ring on the floor, as strong as that foot's arcs
      if (s.wave > 0) for (const f of [0, 1]) ripple(c, LAND[f], s.t, 0.7, v.now, ground + 0.5, 3, 15, ORANGE, (f ? 0.32 : 0.5) * s.wave, 0.3);
      for (const [side, a] of [["left", 0.62], ["right", 0.32]]) for (const [fa, fb] of swing[side]) {
        const xa = v.x(fa / FPS), xb = v.x((fb + 1) / FPS);
        if (xb < L.px0 || xa > L.W) continue;
        c.beginPath(); c.moveTo(xa, ground + 0.5); c.quadraticCurveTo((xa + xb) / 2, ground + 0.5 + Math.min(11, (xb - xa) * 0.8), xb, ground + 0.5);
        c.strokeStyle = rgba(INK, (xb < v.now ? 1 : 0.42) * a); c.lineWidth = 1.2; c.stroke();
      }
      for (const [tau, x, a] of times) {
        const it = shots.get(Math.round(tau * 8));
        if (!it) continue;
        it.at = frame;
        c.globalAlpha = a; c.drawImage(it.pic, x - sw / 2, top, sw, sh); c.globalAlpha = 1;
      }
      // the three points: where each has been, and where it is to go (fainter while the whole task shows, where
      // they would only be a tangle)
      const step = Math.max(0.1, 2 / v.pps), from = Math.max(0, v.t(L.px0 - 20)), to = Math.min(D, v.t(L.W + 20)), faint = 1 - 0.62 * s.zoom;
      const trace = (k, t0, t1) => {                      // the line of point k from t0 to t1
        c.beginPath();
        for (let tau = t0, first = true; ; tau = Math.min(t1, tau + step), first = false) {
          const q = tau === s.t ? s.steer : steerAt(tau), x = v.x(tau) + per * q[2 * k], y = cy - per * q[2 * k + 1];
          if (first) c.moveTo(x, y); else c.lineTo(x, y);
          if (tau >= t1) break;
        }
      };
      // a wrist's line lies on gold while its hand is anchored: that stretch is the anchor's, carried by the object
      for (const side of [0, 1]) for (const [a, b] of holds[side]) {
        const t0 = Math.max(a, from), t1 = Math.min(b, to);
        if (t1 <= t0) continue;
        trace(side + 1, t0, t1);
        c.strokeStyle = rgba(GOLD, 0.34 * faint); c.lineWidth = 6; c.stroke();
      }
      colours.forEach((colour, k) => {
        for (const [t0, t1, done] of [[from, Math.min(to, s.t), true], [Math.max(from, s.t), to, false]]) {
          if (t1 <= t0) continue;
          trace(k, t0, t1);
          c.strokeStyle = rgba(colour, (done ? 0.95 : 0.7) * faint); c.lineWidth = done ? 1.6 : 1.2; c.setLineDash(done ? [] : [3.5, 3]); c.stroke(); c.setLineDash([]);
        }
      });
    });
    // now: a soft ground of the layer's colour for the robot as it is, which the WebGL canvas shows
    const x = v.now, glow = c.createRadialGradient(x, cy + sh * 0.1, 0, x, cy + sh * 0.1, sh * 0.62);
    glow.addColorStop(0, rgba(ORANGE, 0.16)); glow.addColorStop(1, rgba(ORANGE, 0));
    c.fillStyle = glow; c.fillRect(x - sh, top - 6, 2 * sh, sh + 12);
    c.beginPath(); c.ellipse(x, ground + 0.5, sw * 0.26, 3.2, 0, 0, TAU); c.fillStyle = rgba(INK, 0.12); c.fill();   // where it stands
  }
  function drawSteer(c, v, s, g) {                        // on top of that robot, its three points
    [ROOT, LEFT, RIGHT].forEach((colour, k) => {
      const px = v.now + g.per * s.steer[2 * k], py = g.cy - g.per * s.steer[2 * k + 1];
      if (k && holding(k - 1, s.t)) dot(c, px, py, 6.2, rgba(GOLD, 0.9));          // an anchored hand: its point wears the anchor's gold
      dot(c, px, py, 3.4, rgba(colour), rgba(PAPER));
    });
  }

  // ---- I+II: a row for every object and for four parts of the robot, on one clock: how fast each moves, and under an
  // object a gold line while a hand holds it. What is still to come is pale. On "now", a lamp per row, lit while the
  // row moves; the lamp of an object that is held has a gold outline
  function drawRows(c, v, s, b) {
    paint(b.y + HEAD, b.h - HEAD);
    const R = L.rows, j = clamp(Math.round(s.t * RATE), 0, N - 1);
    plot(c, () => {                                       // in device pixels: the copy with a column or more to each
      const ta = Math.max(0, v.t(L.px0)), tb = Math.min(D, v.t(L.px1)), dpr = L.dpr;
      const k = clamp(Math.floor(Math.log2(RATE / (v.pps * dpr))), 0, mips.length - 1), per = RATE / 2 ** k, pic = mips[k];
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.imageSmoothingQuality = "low";
      for (const [t0, t1, a] of [[ta, Math.min(tb, s.t), 1], [Math.max(ta, s.t), tb, 0.42]]) {
        if (t1 <= t0) continue;
        c.globalAlpha = a;
        c.drawImage(pic, t0 * per, 0, (t1 - t0) * per, pic.height, v.x(t0) * dpr, Math.round(R.y * dpr), (t1 - t0) * v.pps * dpr, pic.height);
      }
      c.globalAlpha = 1;
      c.imageSmoothingQuality = "high";
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      // an object's lamp: a ring as a hand takes hold of it and a smaller one as the last lets go (where the rows are
      // too thin for a lamp each, from the objects' lamp)
      if (s.wave > 0) waves(c, () => GROUPS[0].forEach((row, i) => {
        const y = R.pitch >= LAMP ? R.at[i] : (R.at[0] + R.at[GROUPS[0].length - 1]) / 2;
        ripple(c, row.grip.on, s.t, 1, v.now, y, 3.5, 11, BLUE, 0.5 * s.wave);
        ripple(c, row.grip.off, s.t, 0.75, v.now, y, 3.5, 7, BLUE, 0.36 * s.wave);
      }));
    });
    const on = (row) => row.busy[j] > BUSY[row.group], hold = (row) => row.held?.[j] > 0;
    const lamp = (y, colour, lit, gold) => {              // a held object's lamp has a gold outline of its own
      c.beginPath(); c.arc(v.now, y, gold ? 2.6 : 2.4, 0, TAU);
      c.fillStyle = lit ? rgba(colour) : rgba(PAPER); c.fill();
      if (gold) { c.strokeStyle = rgba(GOLD); c.lineWidth = 1.5; c.stroke(); } else if (!lit) { c.strokeStyle = rgba(INK, 0.55); c.lineWidth = 0.9; c.stroke(); }
    };
    if (L.named) ROWS.forEach((row, i) => tag(c, row.name, R.at[i], on(row)));
    else {                                                // the groups' names instead, where they fit
      c.font = TAG;
      GROUPS.forEach((rows, g) => {
        const a = R.at[ROWS.indexOf(rows[0])], z = R.at[ROWS.indexOf(rows.at(-1))], name = NAMES.groups[g];
        if (z - a + R.pitch >= 12 && c.measureText(name).width <= L.px0 - 8 - L.x0) tag(c, name, (a + z) / 2, rows.some(on));
      });
    }
    if (R.pitch >= LAMP) ROWS.forEach((row, i) => lamp(R.at[i], row.colour, on(row), hold(row)));
    else GROUPS.forEach((rows) => lamp((R.at[ROWS.indexOf(rows[0])] + R.at[ROWS.indexOf(rows.at(-1))]) / 2, rows[0].colour, rows.some(on), rows.some(hold)));
  }

  // ---- the two small views. The hand at its anchor: the anchor that is held, or the one that is next, from a
  // camera that rides on the object (on the WebGL canvas; here its ground, and over it a veil of that ground, out
  // of which a new view comes). The root's path from above, with every footprint
  let focus = -1, focusSince = 0;
  const focusAt = (t) => { let k = 0; plan.shots.forEach((sh, i) => { if (t >= sh.from) k = i; }); return k; };
  const clip = (c, r, fn) => { c.save(); box(c, r.x, r.y, r.w, r.h, 12); c.clip(); fn(); c.restore(); };
  function sky(c, r, a = 1) {                             // the hand's view's ground: lighter than the page, so a dark hand or jug shows
    const g = c.createLinearGradient(0, r.y, 0, r.y + r.h);
    g.addColorStop(0, rgba(VIEW[0], a)); g.addColorStop(1, rgba(VIEW[1], a));
    c.fillStyle = g; c.fillRect(r.x, r.y, r.w, r.h);
  }
  function drawVeil(c, s) {
    const a = s.playing ? 1 - smooth((s.time - focusSince) / 0.35) : 0;
    if (a > 0.004) clip(c, L.tileA, () => sky(c, L.tileA, a));
  }
  function drawViews(c, s, k) {
    clip(c, L.tileA, () => {
      sky(c, L.tileA);
      if (k !== focus) { focus = k; focusSince = s.time; }
      const sh = plan.shots[k];
      const name = `${sentence(sh.thing)} · ${sh.side === "left" ? "L" : "R"} hand`, [state, mark] = s.t < sh.t0 ? [`In ${(sh.t0 - s.t).toFixed(1)} s`, "next"] : s.t < sh.t1 ? ["Anchored", "on"] : ["Let go", "off"];
      if (tileAName.textContent !== name) tileAName.textContent = name;
      if (tileAState.textContent !== state) tileAState.textContent = state;
      if (tileAState.dataset.s !== mark) tileAState.dataset.s = mark;
    });
    clip(c, L.tileB, () => {
      // from above, lying as the opening view sees the room: the machines on the right, the rack on the left
      const r = L.tileB, m = plan.map, pad = 10, k = Math.min((r.w - 2 * pad) / (m.z1 - m.z0), (r.h - 2 * pad - 16) / (m.x1 - m.x0));
      const X = (z) => r.x + r.w / 2 - (z - (m.z0 + m.z1) / 2) * k, Y = (x) => r.y + (r.h - 16) / 2 + (x - (m.x0 + m.x1) / 2) * k;
      c.fillStyle = rgba(MAP); c.fillRect(r.x, r.y, r.w, r.h);
      for (const f of m.boxes) {
        box(c, X(f.z1), Y(f.x0), (f.z1 - f.z0) * k, (f.x1 - f.x0) * k, 3);
        c.fillStyle = rgba(INK, f.soft ? 0.035 : 0.1); c.fill();
        if (f.soft) { c.strokeStyle = rgba(INK, 0.2); c.lineWidth = 1; c.setLineDash([2, 2]); c.stroke(); c.setLineDash([]); }
      }
      for (const [x, z] of m.spots) dot(c, X(z), Y(x), 2.6, rgba(GOLD), rgba(MAP));   // where the anchored things begin
      const n = m.path.length / 2, at = clamp(s.t / D, 0, 1) * (n - 1);
      for (const [i0, i1, done] of [[at, n - 1, false], [0, at, true]]) {
        c.beginPath();
        for (let i = Math.floor(i0); i <= Math.ceil(i1); i++) { const x = X(m.path[2 * i + 1]), y = Y(m.path[2 * i]); if (i === Math.floor(i0)) c.moveTo(x, y); else c.lineTo(x, y); }
        c.strokeStyle = rgba(ROOT, done ? 0.95 : 0.5); c.lineWidth = done ? 1.6 : 1; c.setLineDash(done ? [] : [2.5, 2.5]); c.stroke(); c.setLineDash([]);
      }
      // the footprints of the last steps, fading as they get old, and the next two as outlines
      let ahead = 0;
      for (const p of m.feet) {
        const age = s.t - p.t;
        if (age > 9 || (age < 0 && ++ahead > 2)) continue;
        c.save(); c.translate(X(p.z), Y(p.x)); c.rotate(Math.atan2(p.dx, -p.dz));
        box(c, -3.4, -1.5, 6.8, 3, 1.5);
        if (age >= 0) { c.fillStyle = rgba(INK, (p.side ? 0.5 : 0.8) * (1 - smooth(age / 9))); c.fill(); } else { c.strokeStyle = rgba(INK, 0.3); c.lineWidth = 0.8; c.stroke(); }
        c.restore();
      }
      const b = bodyBasis(s.live), x = X(s.live[2]), y = Y(s.live[0]), fx = -b.f[2], fy = b.f[0];
      c.beginPath(); c.moveTo(x + fx * 11, y + fy * 11); c.lineTo(x - fy * 4.4, y + fx * 4.4); c.lineTo(x + fy * 4.4, y - fx * 4.4); c.closePath();
      c.fillStyle = rgba(ROOT, 0.55); c.fill();
      dot(c, x, y, 4.2, rgba(ROOT), rgba(MAP));
    });
  }

  // ---- the chip: the step that plays, typed in as it begins; its ring fills as the step goes on
  let said = "", saidAt = 0, shown = null;
  function drawChip(s) {
    const text = s.step < 0 ? "Laundry · eight steps" : `${s.step + 1}/${steps.length} · ${steps[s.step].name}`;
    if (text !== said) { said = text; saidAt = s.time; }
    const typed = s.playing ? Math.min(text.length, Math.floor((s.time - saidAt) / 0.02)) : text.length, now = text.slice(0, typed);
    if (now !== shown) chipText.textContent = shown = now;
    chip.classList.toggle("is-typing", typed < text.length);
    chip.classList.toggle("is-new", s.playing && s.time - saidAt < 1.4);
    chip.style.setProperty("--p", clamp01(s.step < 0 ? 0 : s.stepAt).toFixed(3));
  }

  return {
    forget() { shots.clear(); },                          // the robot's pictures are to be taken anew
    // s: t the motion's time; time the wall clock, in seconds, and playing whether it runs; live the robot's key
    // points now; step the step that plays (-1 before the first) and stepAt how far it is, 0 to 1; lit how far each
    // object's anchors have been found, 0 to 1; zoom 0 for the window around now to 1 for the whole task
    draw(s) {
      if (L.W < 40 || !cv.width) return;
      frame++; missed = false;
      const c = cv.getContext("2d"), g = bodyBox(L.band[1]), v = view(s, 0.4 * g.sw), times = bodyTimes(v, s, g), px = (x) => Math.round(x * L.dpr);
      perSecond = v.pps;
      s.steer = steerOf(s.live);
      s.wave = s.playing && !calm.matches && s.t !== lastT ? 1 - s.zoom : 0;   // how strong the ripples are (ripple())
      lastT = s.t;
      // the robot at times it has not been taken at yet: side by side on the WebGL canvas, and copied out of it
      if (`${g.pw}x${g.ph}` !== shotSize) { shots.clear(); shotSize = `${g.pw}x${g.ph}`; }
      const fresh = [], lost = gl.lost();
      for (const [tau] of times) {
        const key = Math.round(tau * 8);
        if (shots.has(key) || lost) continue;
        if (fresh.length < NEW && (fresh.length + 1) * g.pw <= cv.width) fresh.push(key); else missed = true;
      }
      if (fresh.length) {
        gl.clear();
        fresh.forEach((key, i) => gl.figure(key / 8, true, i * g.pw, 0, g.pw, g.ph));
        fresh.forEach((key, i) => {
          const pic = document.createElement("canvas");
          pic.width = g.pw; pic.height = g.ph;
          pic.getContext("2d").drawImage(gl.canvas, i * g.pw, 0, g.pw, g.ph, 0, 0, g.pw, g.ph);
          shots.set(key, { pic, at: frame });
        });
      }
      while (shots.size > 120) { let old = null; for (const e of shots) if (!old || e[1].at < old[1].at) old = e; shots.delete(old[0]); }
      // what the WebGL canvas shows: the robot now, in its place in layer II, and the hand at its anchor
      const k = focusAt(s.t);
      gl.clear();
      gl.figure(s.t, false, px(v.now - g.sw / 2), px(g.top), g.pw, g.ph);
      if (L.wide) gl.anchor(k, px(L.tileA.x), px(L.tileA.y), px(L.tileA.w), px(L.tileA.h));
      c.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
      c.clearRect(0, 0, L.W, L.H);
      c.lineCap = c.lineJoin = "round";
      c.imageSmoothingEnabled = true; c.imageSmoothingQuality = "high";
      drawWires(c);
      drawAxis(c, v, s);
      drawRows(c, v, s, L.band[2]);
      drawAnchors(c, v, s, L.band[0]);
      drawBody(c, v, s, g, times);
      if (L.wide) { drawViews(c, s, k); drawChip(s); }
      const over = lid.getContext("2d");
      over.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
      over.clearRect(0, 0, L.W, L.H);
      drawSteer(over, v, s, g);
      if (L.wide) drawVeil(over, s);
      if (missed) onDirty();                              // more new pictures than a frame may take: the next one goes on
    },
  };
}
