// The dataset map, the page's last section ("06 / Dataset map"): one point per synthesized rollout, placed by a t-SNE of
// contact-centred motion features and coloured by a label. The points, their places and their labels are
// media/datamap/points.json, written by tools/build_datamap.py (a re-run with a later dataset replaces it; nothing
// here knows how many points or which labels there are, beyond the colours of the labels it knows).
//
// One 2D canvas, no library. The points are drawn as discs, batched by colour (one path per colour), at the device's
// pixel ratio (at most 2), and only while something moves:
//   - a fly-in, once, when the section comes into view: the points start in a small disc at the middle and travel
//     to their places, class by class (in the legend's order) with a short stagger, eased;
//   - a very slight idle drift, so that the picture is alive: off while the map is off the screen or the page hidden;
//   - under the pointer (or a tap) the nearest point within a few pixels grows, one thin ring goes out from it and
//     fades (as the rings on the first screen's stack, stack.js), and a card says what it is;
//   - the legend: a class under the pointer (or the keyboard's focus) dims the others and pulses gently; a click
//     holds it (a second click lets it go);
//   - "Colour by" switches the label the colours tell: they cross-fade, the points stay where they are.
// With reduced motion: no fly-in, no drift, no ring or pulse, and the colours change at once.
//
// Its colours are the page's (palette.js reads them from site.css): the paper's blue, gold, orange and green, the
// robot's points' teal and red, the rose, and four of the map's own (--dm-*). COLOURS says which label wears which;
// a label it does not know (a later dataset) takes the first colour its field does not use yet.
import { rgb } from "./palette.js";

const COLOURS = {
  interaction: {
    "Tabletop pick-and-place": "--blue", "Shelf / cabinet pick-and-place": "--gold", "Floor pick-up": "--green",
    "Handover": "--dm-magenta", "Use / reorient": "--rwrist", "Two-hand carry": "--orange", "Hug": "--rose",
    "Furniture carry": "--dm-white", "Push / kick": "--lwrist", "Vacuum and mop": "--dm-purple", "Drag / pull": "--dm-mint",
  },
  category: {
    "Kitchen and food": "--gold", "Tools and household": "--rwrist", "Electronics": "--blue", "Toys and figures": "--dm-white",
    "Geometric shapes": "--dm-magenta", "Boxes and bags": "--orange", "Furniture": "--lwrist", "Sports gear": "--green",
  },
  size: { "Small objects": "--blue", "Large objects": "--gold", "Medium objects": "--green" },
  hands: { "Right hand": "--blue", "Both hands": "--gold", "Left hand": "--lwrist", "No hand (kicked)": "--orange" },
};
const SPARE = ["--blue", "--gold", "--orange", "--lwrist", "--rwrist", "--green", "--dm-purple", "--rose", "--dm-white", "--dm-magenta", "--dm-mint"];
const OTHER = "--grey";
const DATA = "media/datamap/points.json";
const TAU = Math.PI * 2;
const FLY = { stagger: 0.11, travel: 1.05, jitter: 0.28, disc: 0.07 };   // seconds; the disc's radius as a share of the plot
const FADE = 0.4, RING = 1.0, GROW = 0.16, PULSE = 1.6;                  // seconds
const DRIFT = 0.7;                                                        // CSS px
const PICK = 9, PICK_TOUCH = 18;                                          // how near the pointer a point is found, CSS px
const eo = (p) => 1 - (1 - p) ** 3;
const eio = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const now = () => performance.now() / 1000;

const root = document.getElementById("datamap");
if (root) init(root);

function init(root) {
  const plot = root.querySelector(".dmap-plot"), cv = plot.querySelector("canvas"), c = cv.getContext("2d");
  const card = root.querySelector(".dmap-card"), legend = root.querySelector(".dmap-legend"), legendHead = root.querySelector(".dmap-legend-h");
  const modeButtons = [...root.querySelectorAll("[data-dmap-mode]")];
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let D = null, N = 0;                       // the data, the number of points
  let PX, PY, SX, SY, PH1, PH2, W1, W2, DELAY;   // per point: place on the screen, start of the fly-in, drift phases and speeds, delay
  const L = { W: 0, H: 0, dpr: 1, r: 2 };
  let grid = new Map(), cell = 12;
  let mode = "interaction", from = null, fadeAt = -1;     // the field coloured by; the one faded from, and since when
  const colourOf = {};                                     // field -> [[r, g, b] per label]
  let focus = -1, held = -1, focusAt = 0;                  // the legend's class shown (-1 none), the one held by a click
  let hover = -1, hoverAt = 0, pinned = false;             // the point under the pointer (pinned: by a tap)
  let flyAt = -1, flown = false, inView = false, seen = false, loop = 0, lastDraw = 0, dirty = false;

  // ---- the data: fetched when the section comes near, drawn when it is in view
  let loading = null;
  const load = () => (loading ??= fetch(DATA).then((r) => { if (!r.ok) throw new Error(`${DATA}: ${r.status}`); return r.json(); }).then(ready)
    .catch((e) => { console.warn("datamap:", e); root.classList.add("dmap-failed"); }));
  new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) load(); }, { rootMargin: "800px 0px" }).observe(root);

  function ready(data) {
    D = data; N = data.n;
    for (const [field, f] of Object.entries(D.fields)) {
      const known = COLOURS[field] ?? {}, used = new Set(f.labels.map((l) => known[l]).filter(Boolean));
      const spare = SPARE.filter((v) => !used.has(v));
      colourOf[field] = f.labels.map((l) => rgb(known[l] ?? (l === "Other" ? OTHER : spare.shift() ?? OTHER)));
    }
    PX = new Float32Array(N); PY = new Float32Array(N); SX = new Float32Array(N); SY = new Float32Array(N);
    PH1 = new Float32Array(N); PH2 = new Float32Array(N); W1 = new Float32Array(N); W2 = new Float32Array(N); DELAY = new Float32Array(N);
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;    // the same picture on every visit
    const cls = D.fields.interaction.of;
    for (let i = 0; i < N; i++) {
      const a = rand() * TAU, r = Math.sqrt(rand());
      SX[i] = Math.cos(a) * r; SY[i] = Math.sin(a) * r;
      PH1[i] = rand() * TAU; PH2[i] = rand() * TAU; W1[i] = TAU / (6 + 5 * rand()); W2[i] = TAU / (6 + 5 * rand());
      DELAY[i] = cls[i] * FLY.stagger + rand() * FLY.jitter;
    }
    for (const el of root.querySelectorAll("[data-dmap]")) {
      const k = el.dataset.dmap, m = D.method ?? {};
      const v = { n: N.toLocaleString("en-US"), purity: Math.round(100 * (m.purity?.map ?? 0)), shuffled: Math.round(100 * (m.purity?.shuffled ?? 0)),
        perplexity: m.tsne?.perplexity, pca: m.pca, k: m.purity?.k, made: D.made }[k];
      if (v != null) el.textContent = String(v);
    }
    cv.setAttribute("aria-label", describe());
    for (const b of modeButtons) b.hidden = !D.fields[b.dataset.dmapMode];
    buildLegend();
    resize();
    if (calm.matches) flown = true;                         // no fly-in: the points are where they belong at once
    kick();
  }

  // ---- where everything is
  function resize() {
    const r = plot.getBoundingClientRect();
    L.W = r.width; L.H = r.height; L.dpr = Math.min(devicePixelRatio || 1, 2);
    cv.width = Math.round(L.W * L.dpr); cv.height = Math.round(L.H * L.dpr);
    L.r = Math.max(1.5, Math.min(2.6, Math.min(L.W, L.H * 1.6) / 470));
    if (!D) return;
    const pad = Math.max(14, Math.min(L.W, L.H) * 0.05), a = D.aspect || 1;
    const s = Math.min(L.W - 2 * pad, (L.H - 2 * pad) * a), ox = (L.W - s) / 2, oy = (L.H - s / a) / 2;
    for (let i = 0; i < N; i++) { PX[i] = ox + (D.x[i] / 1000) * s; PY[i] = oy + (D.y[i] / 1000) * s; }
    L.cx = L.W / 2; L.cy = L.H / 2; L.disc = FLY.disc * Math.min(L.W, L.H);
    cell = Math.max(PICK_TOUCH, 12);
    grid = new Map();
    for (let i = 0; i < N; i++) {
      const k = Math.floor(PX[i] / cell) * 4096 + Math.floor(PY[i] / cell);
      let list = grid.get(k);
      if (!list) grid.set(k, (list = []));
      list.push(i);
    }
    draw(now());
  }
  new ResizeObserver(() => resize()).observe(plot);

  function nearest(x, y, within) {
    let best = -1, bd = within * within;
    const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
    for (let a = gx - 1; a <= gx + 1; a++) for (let b = gy - 1; b <= gy + 1; b++) {
      for (const i of grid.get(a * 4096 + b) ?? []) {
        const d = (PX[i] - x) ** 2 + (PY[i] - y) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
    }
    return best;
  }

  // ---- drawing
  const css = (rgbv, a = 1) => `rgba(${rgbv[0]},${rgbv[1]},${rgbv[2]},${a})`;
  const mix = (p, q, k) => [0, 1, 2].map((j) => Math.round(p[j] + (q[j] - p[j]) * k));
  function colourNow(i, t) {
    const to = colourOf[mode][D.fields[mode].of[i]];
    if (!from || fadeAt < 0) return to;
    const k = eio(clamp01((t - fadeAt) / FADE));
    return k >= 1 ? to : mix(colourOf[from][D.fields[from].of[i]], to, k);
  }
  function where(i, t) {                                    // [x, y] of point i at time t (fly-in, drift)
    let x = PX[i], y = PY[i];
    if (!flown && flyAt >= 0) {
      const p = eo(clamp01((t - flyAt - DELAY[i]) / FLY.travel));
      const x0 = L.cx + SX[i] * L.disc, y0 = L.cy + SY[i] * L.disc;
      x = x0 + (x - x0) * p; y = y0 + (y - y0) * p;
    }
    if (drifting()) { x += DRIFT * Math.sin(t * W1[i] + PH1[i]); y += DRIFT * Math.cos(t * W2[i] + PH2[i]); }
    return [x, y];
  }
  const drifting = () => !calm.matches && inView && !document.hidden && (flown || flyAt >= 0);
  const flying = (t) => !flown && flyAt >= 0 && t - flyAt < FLY.travel + FLY.jitter + FLY.stagger * 12;
  const fading = (t) => from && fadeAt >= 0 && t - fadeAt < FADE;

  function draw(t) {
    lastDraw = t; dirty = false;
    c.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
    c.clearRect(0, 0, L.W, L.H);
    if (!D || (!flown && flyAt < 0)) return;               // before the fly-in: an empty plot
    if (flown === false && flyAt >= 0 && !flying(t)) flown = true;
    const f = D.fields[mode], lab = f.of, r = L.r;
    // batches: by colour key. While the colours cross-fade a key is the pair (from, to), else the label
    const fade = fading(t), k = fade ? eio(clamp01((t - fadeAt) / FADE)) : 1;
    // during the fly-in the points still waiting in the disc are one batch of their own, in the muted grey, drawn
    // first: they take their colours as they set out
    const wait = !flown && flyAt >= 0 ? t - flyAt : Infinity, WAIT = -1;
    const batches = new Map();
    for (let i = 0; i < N; i++) {
      const key = wait <= DELAY[i] ? WAIT : fade ? D.fields[from].of[i] * 64 + lab[i] : lab[i];
      let list = batches.get(key);
      if (!list) batches.set(key, (list = []));
      list.push(i);
    }
    const colourOfKey = (key) => (key === WAIT ? MUTED : fade ? mix(colourOf[from][Math.floor(key / 64)], colourOf[mode][key % 64], k) : colourOf[mode][key]);
    const labelOfKey = (key) => (key === WAIT ? WAIT : fade ? key % 64 : key);
    const shown = focus;
    const pulse = shown >= 0 && !calm.matches ? 1 + 0.32 * (0.5 - 0.5 * Math.cos(TAU * (t - focusAt) / PULSE)) : 1;
    const order = [...batches.keys()].sort((a, b) => (b === WAIT) - (a === WAIT) || (labelOfKey(a) === shown) - (labelOfKey(b) === shown)
      || batches.get(b).length - batches.get(a).length);
    for (const key of order) {
      const on = shown < 0 || labelOfKey(key) === shown;
      const rr = on && shown >= 0 ? r * pulse : r;
      c.globalAlpha = key === WAIT ? 0.3 : on ? (shown >= 0 ? 1 : 0.88) : 0.13;
      c.fillStyle = css(colourOfKey(key));
      c.beginPath();
      for (const i of batches.get(key)) {
        if (i === hover) continue;
        const [x, y] = where(i, t);
        c.moveTo(x + rr, y); c.arc(x, y, rr, 0, TAU);
      }
      c.fill();
    }
    c.globalAlpha = 1;
    if (hover >= 0) {                                       // the point under the pointer: larger, ringed in the ground's colour
      const [x, y] = where(hover, t), col = colourNow(hover, t);
      const g = calm.matches ? 1 : eo(clamp01((t - hoverAt) / GROW));
      const rh = r * (1 + 1.5 * g);
      c.beginPath(); c.arc(x, y, rh + 1.5, 0, TAU); c.fillStyle = css(BG); c.fill();
      c.beginPath(); c.arc(x, y, rh, 0, TAU); c.fillStyle = css(col); c.fill();
      const age = t - hoverAt;                              // one ring, out and fading
      if (!calm.matches && age < RING) {
        const p = age / RING;
        c.beginPath(); c.arc(x, y, rh + 2 + 22 * eo(p), 0, TAU);
        c.strokeStyle = css(col, 0.75 * (1 - p)); c.lineWidth = 1; c.stroke();
      }
    }
  }
  const BG = rgb("--bg"), MUTED = rgb("--muted");

  // ---- the loop: runs while something moves, else draws once and stops
  function busy(t) {
    return flying(t) || fading(t) || (hover >= 0 && !calm.matches && t - hoverAt < RING) || (focus >= 0 && !calm.matches) || drifting();
  }
  function frame() {
    loop = 0;
    const t = now();
    const only = !flying(t) && !fading(t) && !(hover >= 0 && t - hoverAt < RING) && !(focus >= 0 && !calm.matches);
    if (dirty || !only || t - lastDraw >= 1 / 30 - 0.004) draw(t);   // the drift alone: 30 frames a second are plenty
    if (busy(now()) && inView && !document.hidden) loop = requestAnimationFrame(frame);
  }
  function kick() {                                         // something changed: draw it on the next frame
    if (!D) return;
    dirty = true;
    if (!flown && flyAt < 0 && seen) flyAt = now();
    if (!loop && inView && !document.hidden) loop = requestAnimationFrame(frame);
    else if (!inView) draw(now());
  }
  new IntersectionObserver((es) => {
    for (const e of es) {
      inView = e.isIntersecting;
      if (e.intersectionRatio >= 0.3) seen = true;
    }
    kick();
  }, { threshold: [0, 0.3, 0.6] }).observe(plot);
  document.addEventListener("visibilitychange", () => kick());
  calm.addEventListener?.("change", () => { if (calm.matches) flown = true; kick(); });

  // ---- the pointer: hover (mouse, pen) or tap (touch)
  function setHover(i, pin = false) {
    pinned = pin && i >= 0;
    if (i === hover) return;
    hover = i; hoverAt = now();
    showCard(i);
    kick();
    draw(now());
  }
  const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener("pointermove", (e) => {
    if (!D || e.pointerType === "touch" || pinned) return;
    const [x, y] = local(e);
    setHover(nearest(x, y, PICK));
  });
  cv.addEventListener("pointerleave", (e) => { if (e.pointerType !== "touch" && !pinned) setHover(-1); });
  cv.addEventListener("pointerup", (e) => {
    if (!D) return;
    const [x, y] = local(e);
    const i = nearest(x, y, e.pointerType === "touch" ? PICK_TOUCH : PICK);
    if (e.pointerType === "touch") setHover(i === hover ? -1 : i, true);
    else if (i < 0) setHover(-1);
  });
  document.addEventListener("pointerdown", (e) => { if (pinned && !plot.contains(e.target)) setHover(-1); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && hover >= 0) setHover(-1); });

  // ---- the card
  const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  function showCard(i) {
    if (i < 0) { card.hidden = true; return; }
    const g = (name) => D.fields[name] ? D.fields[name].labels[D.fields[name].of[i]] : "";
    const cls = g("interaction"), detail = D.detail.labels[D.detail.of[i]], clip = D.clips?.[String(i)];
    const hands = g("hands").toLowerCase().replace("no hand (kicked)", "kicked, no hand");
    const size = g("size").replace(/objects$/, "object");
    const col = colourOf.interaction[D.fields.interaction.of[i]];
    card.replaceChildren();
    if (clip) {
      const img = new Image(); img.alt = ""; img.width = 176; img.height = 132; img.decoding = "async";
      img.src = `media/ego/${clip}.webp`;
      img.addEventListener("load", () => place(i));
      card.append(img);
    }
    const name = document.createElement("b"); name.textContent = D.object.labels[D.object.of[i]];
    const kind = document.createElement("span"); kind.className = "dmap-card-k"; kind.style.setProperty("--c", css(col)); kind.textContent = cls;
    const what = document.createElement("span"); what.className = "dmap-card-d"; what.textContent = sentence(detail);
    const facts = document.createElement("span"); facts.className = "dmap-card-m";
    facts.textContent = `${(D.length[i] / 10).toFixed(1)} s · ${D.extent[i]} cm · ${size.toLowerCase()} · ${hands}`;
    card.append(name, kind, what, facts);
    if (clip) { const tag = document.createElement("span"); tag.className = "dmap-card-clip"; tag.textContent = "Rendered in 05 / Visual data"; card.append(tag); }
    card.hidden = false;
    place(i);
  }
  function place(i) {
    if (card.hidden || i !== hover) return;
    const w = card.offsetWidth, h = card.offsetHeight, gap = 14;
    let x = PX[i] + gap, y = PY[i] - h - gap;
    if (x + w > L.W - 6) x = PX[i] - w - gap;
    if (x < 6) x = Math.max(6, Math.min(L.W - w - 6, PX[i] - w / 2));
    if (y < 6) y = PY[i] + gap;
    if (y + h > L.H - 6) y = Math.max(6, L.H - h - 6);
    card.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  // ---- the legend and the switch
  function buildLegend() {
    const f = D.fields[mode], counts = f.labels.map(() => 0);
    for (const v of f.of) counts[v]++;
    legendHead.textContent = f.name;
    legend.setAttribute("aria-label", `${f.name}: hover or focus a class to pick it out, click to hold it`);
    legend.replaceChildren(...f.labels.map((label, i) => {
      const li = document.createElement("li"), b = document.createElement("button");
      b.type = "button"; b.dataset.i = i; b.setAttribute("aria-pressed", "false");
      b.innerHTML = `<i class="dmap-sw" aria-hidden="true"></i><span class="dmap-nm"></span><span class="dmap-ct"></span>`;
      b.querySelector(".dmap-sw").style.setProperty("--c", css(colourOf[mode][i]));
      b.querySelector(".dmap-nm").textContent = label;
      b.querySelector(".dmap-ct").textContent = counts[i].toLocaleString("en-US");
      b.addEventListener("pointerenter", () => setFocus(i));
      b.addEventListener("pointerleave", () => setFocus(held));
      b.addEventListener("focus", () => setFocus(i));
      b.addEventListener("blur", () => setFocus(held));
      b.addEventListener("click", () => { held = held === i ? -1 : i; syncLegend(); setFocus(held >= 0 ? held : i); });
      li.append(b);
      return li;
    }));
    syncLegend();
  }
  function syncLegend() {
    for (const b of legend.querySelectorAll("button")) {
      const i = +b.dataset.i;
      b.setAttribute("aria-pressed", String(i === held));
      b.classList.toggle("is-on", i === focus);
    }
    legend.classList.toggle("is-dim", focus >= 0);
  }
  function setFocus(i) {
    if (i === focus) return;
    focus = i; focusAt = now();
    syncLegend();
    kick();
    draw(now());
  }
  function setMode(m) {
    if (!D || m === mode || !D.fields[m]) return;
    const t = now();
    from = calm.matches ? null : mode; fadeAt = calm.matches ? -1 : t;
    mode = m; focus = -1; held = -1;
    for (const b of modeButtons) b.setAttribute("aria-pressed", String(b.dataset.dmapMode === m));
    buildLegend();
    cv.setAttribute("aria-label", describe());
    kick();
    draw(t);
  }
  for (const b of modeButtons) b.addEventListener("click", () => setMode(b.dataset.dmapMode));

  function describe() {
    const f = D.fields[mode], counts = f.labels.map(() => 0);
    for (const v of f.of) counts[v]++;
    const parts = f.labels.map((l, i) => `${l} ${counts[i]}`).join(", ");
    return `Dataset map: ${N.toLocaleString("en-US")} synthesized rollouts as points, placed by a t-SNE of their motion and coloured by ${f.name.toLowerCase()} (${parts}).`;
  }
}
