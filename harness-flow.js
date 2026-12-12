// The pipeline figure in motion: shots 4-7 of the promo video, one deterministic timeline.
// Everything on the stage is a function of t (seconds): render(t) sets every animated property from t alone, so
// the same t always gives the same frame, in any order. ?t=<s> renders that instant for recording;
// without it the page plays, with a scrubber. window.setTime(t), window.DURATION, window.READY (a promise).
"use strict";
// (Adapted from the promo video's flow/flow.js.) Everything in the diagram is a function of t: render(t) sets every
// animated property from t alone. t in [0, 45] is the build-up, shot by shot; after 45 s a steady state continues
// from the same function (packets generated from t, never from history), so setTime(t) works for any t.
// HarnessFlow: { ready (promise), setTime(t), time(), chapter(t), CHAPTERS }.
(() => {
  const DURATION = 45;
  const SHOTS = [{ a: 0, b: 8 }, { a: 8, b: 23 }, { a: 23, b: 35 }, { a: 35, b: Infinity }];
  const RGB = { purple: [184, 146, 246], blue: [108, 157, 255], green: [134, 207, 79], gold: [240, 194, 59],
    orange: [255, 154, 86], steel: [160, 190, 226], red: [244, 104, 92], ink: [241, 242, 244], line: [201, 206, 214] };
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${+a.toFixed(3)})`;
  const mixc = (c1, c2, k) => c1.map((v, i) => Math.round(v + (c2[i] - v) * k));

  // ---------- time helpers ----------
  const chapter = (t) => SHOTS.findIndex((s) => t >= s.a && t < s.b);
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const ease = (x) => { x = clamp(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
  const ramp = (t, a, d) => ease((t - a) / d);
  // a light that comes on at a, holds to b, and fades out after b
  const glow = (t, a, b, up = 0.15, down = 0.45) => (t < a ? 0 : t < a + up ? ease((t - a) / up) : t < b ? 1 : 1 - ease((t - b) / down));

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = $("#hf"), stage = $("#stage"), scaler = $("#hf-scaler"), hfFrame = $("#hf-frame");
  const back = $("#back");
  const movers = $("#movers");
  const SVGNS = "http://www.w3.org/2000/svg";

  // ---------- geometry, measured once in stage pixels ----------
  let G = {};
  function rectOf(el) {
    const s = stage.getBoundingClientRect(), r = el.getBoundingClientRect();
    const x = r.left - s.left, y = r.top - s.top;
    return { x, y, w: r.width, h: r.height, r: x + r.width, b: y + r.height, cx: x + r.width / 2, cy: y + r.height / 2 };
  }

  // a polyline with rounded corners, sampled; returns {pts, len, cum}
  function poly(points, radius = 14) {
    const out = [points[0]];
    for (let i = 1; i < points.length - 1; i++) {
      const [p0, p1, p2] = [points[i - 1], points[i], points[i + 1]];
      const d1 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), d2 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const r = Math.min(radius, d1 / 2, d2 / 2);
      if (r < 1) { out.push(p1); continue; }
      const a = [p1[0] + (p0[0] - p1[0]) * r / d1, p1[1] + (p0[1] - p1[1]) * r / d1];
      const b = [p1[0] + (p2[0] - p1[0]) * r / d2, p1[1] + (p2[1] - p1[1]) * r / d2];
      for (let k = 0; k <= 8; k++) {
        const u = k / 8, v = 1 - u;
        out.push([v * v * a[0] + 2 * u * v * p1[0] + u * u * b[0], v * v * a[1] + 2 * u * v * p1[1] + u * u * b[1]]);
      }
    }
    out.push(points[points.length - 1]);
    const cum = [0];
    for (let i = 1; i < out.length; i++) cum.push(cum[i - 1] + Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]));
    return { pts: out, cum, len: cum[cum.length - 1] };
  }
  function at(pl, s) {
    s = clamp(s, 0, pl.len);
    let i = 1;
    while (i < pl.cum.length - 1 && pl.cum[i] < s) i++;
    const s0 = pl.cum[i - 1], s1 = pl.cum[i], k = s1 > s0 ? (s - s0) / (s1 - s0) : 0;
    const p = pl.pts[i - 1], q = pl.pts[i];
    return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
  }
  const dstr = (pl) => "M" + pl.pts.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" L");
  // the time within a leg of duration d at which the eased position reaches fraction u
  function invEase(u) { let lo = 0, hi = 1; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (ease(m) < u) lo = m; else hi = m; } return (lo + hi) / 2; }

  function measure() {
    const R = (s) => rectOf(typeof s === "string" ? $(s) : s);
    G.agent = R("#agent"); G.task = R("#task"); G.critic = R("#critic"); G.harness = { x: 378, y: 96, w: 1514, h: 780, r: 1892, b: 876 };
    G.hhead = R("#hhead");
    G.t1 = R("#t1"); G.t2 = R("#t2"); G.t3 = R("#t3"); G.j1 = R("#j1"); G.j2 = R("#j2");
    G.laneY = (G.hhead.b + G.t1.y) / 2;
    G.hdrY = G.t1.y + 24;
    G.tags = {}; for (const el of $$(".skt")) G.tags[el.dataset.tag] = R(el);
    G.cks = {}; for (const el of $$(".ck")) G.cks[el.dataset.ck] = R(el);
    G.chips = {}; for (const id of ["t1", "t2", "t3"]) G.chips[id] = $$(`#${id} .stp`).map((c) => R(c));
    G.heads = {}; for (const id of ["t1", "t2", "t3"]) G.heads[id] = R($(`#${id} .t-head .hpill`).parentElement);
    G.cells = $$("#grid .cell").map((c) => R(c));
    G.yW = 420;                                    // the "writes" arrow
    G.yBack = 530;                                 // where "check fails" comes back into the agent
    G.yFail = 896; G.yCrit = 956;                  // the two paths along the bottom
    G.xFailIn = 306;                               // the fail path's way up to the agent
    G.xMid = (G.cells[1].r + G.cells[2].x) / 2;    // the fail path's way down through the grid (its middle gap)
    G.xCritOut = (G.cells[2].r + G.cells[3].x) / 2; // the rollout's way down (the grid's right gap)
    G.xCritic = 96;                                // the rollout's way up into the critic
    G.counter = R(".counter");
  }

  // ---------- the svg under the boxes ----------
  const draws = [];   // {el, len, a, d} lines drawn on between a and a+d
  function svgEl(tag, attrs, parent = back) { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent.append(e); return e; }
  function head(x, y, dir, color) {   // a filled arrowhead with its tip at (x,y)
    const s = 9, w = 6.5;
    const pts = { r: [[x, y], [x - s, y - w], [x - s, y + w]], l: [[x, y], [x + s, y - w], [x + s, y + w]], u: [[x, y], [x - w, y + s], [x + w, y + s]], d: [[x, y], [x - w, y - s], [x + w, y - s]] }[dir];
    return svgEl("path", { d: "M" + pts.map((p) => p.join(" ")).join(" L") + " Z", fill: color, opacity: 0 });
  }
  let failLine, failHead, critLine, critHead, critArrow, critArrowHead, lane, frame, writesLine, writesHead, taskLine, taskHead;
  function buildSvg() {
    const lineC = rgba(RGB.line, 0.9);
    frame = svgEl("rect", { x: 379, y: 97, width: 1512, height: 778, rx: 18, fill: rgba(RGB.green, 0.035), stroke: rgba(RGB.green, 0.8), "stroke-width": 2, pathLength: 1, "stroke-dasharray": "1 1" });
    lane = svgEl("path", { d: `M379 ${G.laneY} L1880 ${G.laneY}`, stroke: rgba(RGB.green, 0.45), "stroke-width": 2, fill: "none", "stroke-dasharray": "3 9", "stroke-linecap": "round", opacity: 0 });
    const x0 = G.agent.cx;
    taskLine = svgEl("path", { d: `M${x0} ${G.task.b} L${x0} ${G.agent.y - 2}`, stroke: lineC, "stroke-width": 2.5, fill: "none", pathLength: 1, "stroke-dasharray": "1 1" });
    taskHead = head(x0, G.agent.y - 1, "d", lineC);
    writesLine = svgEl("path", { d: `M${G.agent.r} ${G.yW} L${G.harness.x - 2} ${G.yW}`, stroke: lineC, "stroke-width": 2.5, fill: "none", pathLength: 1, "stroke-dasharray": "1 1" });
    writesHead = head(G.harness.x - 1, G.yW, "r", lineC);
    // check fails: from the bottom of Combine, along the bottom, up and into the agent
    const fpl = poly([[G.xMid, G.t3.b], [G.xMid, G.yFail], [G.xFailIn, G.yFail], [G.xFailIn, G.yBack], [G.agent.r + 2, G.yBack]], 12);
    failLine = svgEl("path", { d: dstr(fpl), stroke: lineC, "stroke-width": 2.5, fill: "none", "stroke-dasharray": `${fpl.len} ${fpl.len}`, "stroke-dashoffset": fpl.len });
    failLine._len = fpl.len;
    failHead = head(G.agent.r + 1, G.yBack, "l", lineC);
    // rendered rollouts: from the bottom of Combine to the critic
    const cpl = poly([[G.xCritOut, G.t3.b], [G.xCritOut, G.yCrit], [G.xCritic, G.yCrit], [G.xCritic, G.critic.b + 2]], 12);
    critLine = svgEl("path", { d: dstr(cpl), stroke: rgba(RGB.purple, 0.95), "stroke-width": 2.5, fill: "none", "stroke-dasharray": `${cpl.len} ${cpl.len}`, "stroke-dashoffset": cpl.len });
    critLine._len = cpl.len;
    critHead = head(G.xCritic, G.critic.b + 1, "u", rgba(RGB.purple, 0.95));
    critArrow = svgEl("path", { d: `M${x0} ${G.critic.y} L${x0} ${G.agent.b + 2}`, stroke: rgba(RGB.purple, 0.95), "stroke-width": 2.5, fill: "none", pathLength: 1, "stroke-dasharray": "1 1" });
    critArrowHead = head(x0, G.agent.b + 1, "u", rgba(RGB.purple, 0.95));
    G.failPl = fpl; G.critPl = cpl;
  }

  // ---------- the schedule: every packet and its legs ----------
  const TAGS0 = ["walk", "squat", "grasp", "place"];
  const T_WRIST = 41.55;        // "+ wrist" joins the checks
  const T_CLIMB = 42.15, T_MOP = 42.6;   // the new skills join the library
  const packets = [];
  const CELL_IMGS = ["01", "05", "10", "00", "21", "13", "26", "07", "23", "11", "25", "18", "03", "24", "15", "02", "27", "19", "06", "22"];
  const INCS = [36, 24, 36, 48, 30, 36, 36, 24, 42, 36, 30, 48, 36, 24, 36, 30, 36, 42, 24, 36];

  function stdLegs(p) {
    const f = p.f;
    const maxTag = Math.max(...p.skills.map((s) => G.tags[s].cx));
    const dropX = clamp(maxTag + 34, 1000, G.t1.r - 30);
    p.dropX = dropX;
    const legs = [];
    legs.push({ k: "move", d: 2.4 * f, pl: poly([[G.agent.r - 22, G.yW], [G.harness.x, G.yW], [G.harness.x, G.laneY], [dropX, G.laneY], [dropX, G.t1.y + 4]], 14), fin: 0.08, fout: 0.05, lane: true });
    legs.push({ k: "hide", d: 1.1 * f, box: "t1" });
    legs.push({ k: "move", d: 0.6 * f, pl: poly([[G.t1.r - 22, G.hdrY], [G.t2.x + 22, G.hdrY]]), fin: 0.2, fout: 0.2, join: "j1" });
    legs.push({ k: "hide", d: 1.0 * f, box: "t2" });
    legs.push({ k: "move", d: 0.5 * f, pl: poly([[G.t2.r - 26, G.hdrY], [G.t3.x + 2, G.hdrY]]), fin: 0.2, fout: 0.25, join: "j2" });
    if (p.kind === "fail") {
      const ch = G.chips.t3[1];
      legs.push({ k: "hide", d: 0.8 * f, box: "t3", n: 2, of: 3 });          // Compose, Check
      legs.push({ k: "hide", d: 0.8, box: "t3hold" });                         // the checks are read
      legs.push({ k: "move", d: 2.45, pl: poly([[ch.cx, ch.b - 4], [G.xMid, G.counter.cy], [G.xMid, G.yFail], [G.xFailIn, G.yFail], [G.xFailIn, G.yBack], [G.agent.r - 26, G.yBack]], 14), fin: 0.05, fout: 0.04, red: true, fail: true });
    } else {
      legs.push({ k: "hide", d: 1.2 * f, box: "t3" });
      const sc = G.chips.t3[2], c = G.cells[p.cell];
      legs.push({ k: "move", d: 0.6 * f, pl: poly([[sc.cx, sc.b - 6], [c.cx, c.cy]]), fin: 0.15, fout: 0.12, land: true });
    }
    return legs;
  }
  function placeLegs(p) {
    // the agent writes a check or a skill: along the writes arrow and the lane, then up into its slot
    const tgt = p.target;
    return [{ k: "move", d: p.d, pl: poly([[G.agent.r - 22, G.yW], [G.harness.x, G.yW], [G.harness.x, G.laneY], [tgt.cx, G.laneY], [tgt.cx, tgt.cy + 4]], 14), fin: 0.08, fout: 0.1 }];
  }
  function timeLegs(p) {
    let t = p.t0;
    for (const L of p.legs) { L.a = t; L.b = t + L.d; t = L.b; }
    p.end = t;
    // when it lands, when it passes each tag, when each tool's chips light
    for (const L of p.legs) {
      if (L.land) p.land = L.b;
      if (L.lane && p.kind !== "check" && p.kind !== "skill") {
        p.tagT = {};
        for (const s of p.skills) {
          // the arc length at which the packet is under the tag (on the lane) -> eased time
          const tx = Math.min(G.tags[s].cx, p.dropX - 1);
          const laneStart = L.pl.cum[0] + (G.yW - G.laneY) + (G.harness.x - (G.agent.r - 22));
          const sTag = laneStart + (tx - G.harness.x);
          p.tagT[s] = L.a + L.d * invEase(clamp(sTag / L.pl.len));
        }
      }
      if (L.join) { const s = L.pl.len / 2; p[L.join] = L.a + L.d * invEase(0.5); }
    }
  }
  function addProg(o) {
    const p = Object.assign({ kind: "prog", skills: ["walk", "grasp"], f: 0.75 }, o);
    if (p.cell != null) { p.img = p.img || CELL_IMGS[p.cell]; p.inc = p.inc || INCS[p.cell]; }
    p.legs = stdLegs(p); timeLegs(p); packets.push(p); return p;
  }
  function addPlace(o) {
    const p = Object.assign({}, o); p.legs = placeLegs(p); timeLegs(p); packets.push(p); return p;
  }
  let FAIL, REV, CHECKP, SKILLP;
  function schedule() {
    // shot 5: the first program, slow enough to follow, then the flow
    addProg({ t0: 10.4, f: 1.0, skills: ["walk", "squat", "grasp"], cell: 0 });
    const mix = [["walk", "grasp", "place"], ["squat", "grasp"], ["walk", "grasp"], ["walk", "squat", "grasp", "place"], ["grasp", "place"]];
    for (let k = 0; k < 5; k++) addProg({ t0: 13.2 + 0.85 * k, f: 0.75, skills: mix[k], cell: k + 1 });
    // shot 6: one program fails a check, goes back, and its revision passes
    FAIL = addProg({ kind: "fail", t0: 23.3, f: 0.55, skills: ["walk", "squat", "grasp"] });
    REV = addProg({ t0: 30.8, f: 0.5, skills: ["walk", "squat", "grasp"], cell: 6 });
    FAIL.revT0 = REV.t0;
    // shot 7: the flow keeps going while the critic adds a check and the agent adds skills
    const mix7 = [["walk", "grasp"], ["squat", "grasp", "place"], ["walk", "grasp", "place"], ["grasp", "place"], ["walk", "squat", "grasp"]];
    for (let k = 0; k < 5; k++) addProg({ t0: 35.0 + 0.9 * k, f: 0.65, skills: mix7[k], cell: 7 + k });
    CHECKP = addPlace({ kind: "check", t0: 39.75, d: 1.8, target: G.cks.wrist });
    SKILLP = [addPlace({ kind: "skill", t0: 40.45, d: 1.7, target: G.tags.climb }), addPlace({ kind: "skill", t0: 40.95, d: 1.65, target: G.tags.mop })];
    addProg({ t0: 42.3, f: 0.65, skills: ["walk", "climb", "grasp"], cell: 12 });
    addProg({ t0: 43.15, f: 0.65, skills: ["walk", "grasp", "mop"], cell: 13 });
    for (const p of packets) {
      const el = document.createElement("div");
      el.className = "pk " + (p.kind === "fail" ? "prog" : p.kind);
      movers.append(el); p.el = el;
    }
  }

  // ---------- the steady state: after the build-up, programs keep flowing, a few fail and come back revised ----------
  // Packet n starts at S0 + n * SLOT. Of every ten, slot 2 fails its check (back to the agent) and slot 9 is its
  // revision. The landing programs fill the grid cell after cell, 14, 15, ... 19, 0, 1 ... so the oldest give way.
  const S0 = 45.4, SLOT = 1.1, PERIOD = 10, NPOOL = 23;
  const POOL = ["00", "01", "02", "03", "05", "06", "07", "08", "10", "11", "12", "13", "15", "18", "19", "21", "22", "23", "24", "25", "26", "27", "28"];
  const MIXES = [["walk", "grasp"], ["squat", "grasp", "place"], ["walk", "climb", "grasp"], ["grasp", "place", "mop"], ["walk", "squat", "grasp"], ["walk", "grasp", "mop"], ["climb", "grasp", "place"], ["walk", "grasp", "place"], ["squat", "grasp", "mop"]];
  const steady = [], steadyByLand = [];
  const landIndex = (n) => { const c = Math.floor(n / PERIOD), s = n % PERIOD; return 9 * c + (s < 2 ? s : s - 1); };
  function steadyPacket(n) {
    if (steady[n]) return steady[n];
    const s = n % PERIOD, c = Math.floor(n / PERIOD), mix = MIXES[(n * 5 + c) % MIXES.length];
    const o = { t0: S0 + n * SLOT, skills: mix, f: 0.65, steady: n };
    if (s === 2) { o.kind = "fail"; o.f = 0.55; o.skills = ["walk", "squat", "grasp"]; o.revT0 = S0 + (n + 7) * SLOT; }
    else {
      const L = landIndex(n);
      o.cell = (14 + L) % 20; o.L = L; o.img = POOL[(L * 7 + 5) % NPOOL];
      if (s === 9) { o.f = 0.5; o.skills = ["walk", "squat", "grasp"]; }
    }
    const p = Object.assign({ kind: "prog" }, o);
    p.legs = stdLegs(p); timeLegs(p);
    steady[n] = p; if (p.L != null) steadyByLand[p.L] = p;
    return p;
  }
  // ---------- task prompts & continuous critic cycles ----------
  const TASKS = [
    "“put the binoculars on the top shelf”",
    "“move the wood chair beside the table”",
    "“carry the floor lamp across the room”",
    "“load the washer and pour detergent”",
    "“climb the stairs and mop the room”",
  ];
  const TASK_DROPS = [
    { a: 8.35, idx: 0 },
    { a: 15.6, idx: 1 },
    { a: 22.0, idx: 2 },
    { a: 34.4, idx: 3 },
    { a: 41.2, idx: 4 },
  ];
  const TASK_S0 = 46.2, TASK_PERIOD = 9.5;
  const TASK_LIFT = 0.45, TASK_FALL = 1.15;
  function taskDropAt(k) {
    if (k < TASK_DROPS.length) return TASK_DROPS[k];
    const j = k - TASK_DROPS.length;
    return { a: TASK_S0 + j * TASK_PERIOD, idx: (TASK_DROPS.length + j) % TASKS.length };
  }
  function activeTaskState(t) {
    // find the latest drop whose quote swap (a - 0.7) has started; drop 0 is shown from t = 0
    let k = 0;
    if (t >= TASK_S0 - 0.7) k = TASK_DROPS.length + Math.floor((t - (TASK_S0 - 0.7)) / TASK_PERIOD);
    else for (let i = 1; i < TASK_DROPS.length; i++) if (t >= TASK_DROPS[i].a - 0.7) k = i;
    const ev = taskDropAt(k);
    const prev = k > 0 ? taskDropAt(k - 1) : ev;
    return { k, ev, prev };
  }

  const CRITIQUES = [
    { remark: "“wrist bends<br>at the grasp”", kind: "check", ck: "wrist" },
    { remark: "“hand clips<br>the shelf rim”", kind: "check", ck: "contact" },
    { remark: "“pivot wider<br>with the chair”", kind: "skill", tag: "walk" },
    { remark: "“foot slips on<br>the top step”", kind: "check", ck: "feet" },
    { remark: "“lift higher<br>before placing”", kind: "skill", tag: "place" },
    { remark: "“widen stance<br>on the stairs”", kind: "skill", tag: "climb" },
    { remark: "“wrist drifts<br>while pouring”", kind: "check", ck: "wrist" },
    { remark: "“sweep wider<br>with the mop”", kind: "skill", tag: "mop" },
  ];
  const CRIT_S0 = 47.5, CRIT_PERIOD = 11.0;
  function criticCycle(k) {
    if (k === 0) {
      return { k: 0, tRoll: 35.7, dRoll: 2.5, tRem: 38.35, tDot: 39.0, dDot: 0.7, tDispatch: 39.75,
        cell: REV.cell, img: CELL_IMGS[REV.cell], crit: CRITIQUES[0] };
    }
    const tRoll = CRIT_S0 + (k - 1) * CRIT_PERIOD, dRoll = 2.4;
    const tRem = tRoll + dRoll + 0.15, tDot = tRem + 0.65, dDot = 0.7;
    return { k, tRoll, dRoll, tRem, tDot, dDot, tDispatch: tDot + dDot + 0.15,
      cell: (6 + k * 3) % 20, img: POOL[(k * 5 + 3) % NPOOL], crit: CRITIQUES[k % CRITIQUES.length] };
  }
  const steadyCrit = [];
  function steadyCritPacket(k) {
    if (steadyCrit[k]) return steadyCrit[k];
    const cyc = criticCycle(k), c = cyc.crit;
    const target = c.kind === "check" ? G.cks[c.ck] : G.tags[c.tag];
    const p = { kind: c.kind, t0: cyc.tDispatch, d: 1.75, target, ck: c.ck, tag: c.tag, steady: "c" + k };
    p.legs = placeLegs(p); timeLegs(p);
    steadyCrit[k] = p;
    return p;
  }
  function steadyCritRange(t) {
    if (t < CRIT_S0) return [];
    const k1 = Math.floor((t - CRIT_S0) / CRIT_PERIOD) + 1, out = [];
    for (let k = Math.max(1, k1 - 1); k <= k1 + 1; k++) out.push(steadyCritPacket(k));
    return out;
  }

  function steadyRange(t, back = 14) {   // the steady packets that may still show something at t
    const n1 = Math.floor((t - S0) / SLOT) + 1, out = [];
    for (let n = Math.max(0, n1 - back); n <= n1; n++) if (n >= 0) out.push(steadyPacket(n));
    return out;
  }
  const near = (t) => (t < S0 - 2 ? packets : packets.concat(steadyRange(t), steadyCritRange(t)));
  const freeEls = [], live = new Set();
  function elFor(p) {
    if (p.el) return p.el;
    const el = freeEls.pop() || (() => { const e = document.createElement("div"); movers.append(e); return e; })();
    el.className = "pk " + (p.kind === "fail" ? "prog" : p.kind); el.style.background = ""; el.style.boxShadow = "";
    p.el = el; live.add(p); return el;
  }
  function releaseEls(active) {
    for (const p of live) if (!active.has(p)) { p.el.style.opacity = "0"; freeEls.push(p.el); p.el = null; live.delete(p); }
  }

  // ---------- movers that are not packets ----------
  let taskCard, rollCard, rollCardImg, remarkDot;
  function buildMovers() {
    taskCard = document.createElement("div"); taskCard.className = "card taskcard"; taskCard.textContent = TASKS[0]; movers.append(taskCard);
    rollCard = document.createElement("div"); rollCard.className = "card rollout"; rollCardImg = document.createElement("img"); rollCardImg.alt = ""; rollCard.append(rollCardImg); movers.append(rollCard);
    remarkDot = document.createElement("div"); remarkDot.className = "pk remark"; movers.append(remarkDot);
  }

  // ---------- reveals ----------
  let reveals = [];
  function buildReveals() {
    reveals = $$("[data-in]").map((el) => ({ el, a: +el.dataset.in, d: +(el.dataset.d || 0.6), fx: el.dataset.fx || "fade" }));
  }
  function applyReveal(r, t) {
    const e = ramp(t, r.a, r.d);
    r.el.style.opacity = e.toFixed(3);
    if (r.fx === "up") r.el.style.translate = `0 ${((1 - e) * 14).toFixed(2)}px`;
    else if (r.fx === "scale") r.el.style.scale = (0.6 + 0.4 * e).toFixed(3);
    else if (r.fx === "wipe") { r.el.style.opacity = Math.min(1, e * 3).toFixed(3); r.el.style.clipPath = e >= 1 ? "none" : `inset(-20px ${((1 - e) * 100).toFixed(2)}% -20px -20px round 16px)`; }
  }

  // ---------- state of the packets at t ----------
  function packetState(p, t) {
    if (t < p.t0 || t > p.end + 0.05) return null;
    for (const L of p.legs) {
      if (t > L.b) continue;
      const u = clamp((t - L.a) / L.d);
      if (L.k === "hide") return { hidden: true, leg: L, u };
      const e = ease(u);
      const [x, y] = at(L.pl, e * L.pl.len);
      let a = 1;
      if (L.fin) a = Math.min(a, clamp(u / L.fin));
      if (L.fout) a = Math.min(a, clamp((1 - u) / L.fout));
      return { x, y, a, leg: L, u, red: !!L.red };
    }
    return null;
  }
  // the light on each tool's chips: chip i of n lights during its share of the tool's hide leg
  function chipLight(id, i, t) {
    let g = 0;
    for (const p of NEAR) {
      for (const L of p.legs) {
        if (L.k !== "hide" || L.box !== id) continue;
        const n = L.of || G.chips[id].length, m = L.n || n;
        const span = L.d / m;
        if (i >= m) continue;
        const a = L.a + i * span;
        let b = a + span;
        if (p.kind === "fail" && id === "t3" && i === 1) b = a + span + 0.8;   // the check that fails stays lit
        g = Math.max(g, glow(t, a, b, 0.12, 0.5));
      }
    }
    return g;
  }
  function boxLight(id, t) {
    let g = 0;
    for (const p of NEAR) for (const L of p.legs) {
      if (L.k === "hide" && (L.box === id || (id === "t3" && L.box === "t3hold"))) g = Math.max(g, glow(t, L.a, L.b, 0.2, 0.5));
    }
    return g;
  }

  const invLand = (L) => { const r = L % 9; return 10 * Math.floor(L / 9) + (r < 2 ? r : r + 1); };
  const imgUrl = (id) => `media/flow/cell_${id}.webp`;
  function setImg(img, id) { if (img.dataset.id !== id) { img.dataset.id = id; img.src = imgUrl(id); } }

  // ---------- render ----------
  const els = {};
  let NEAR = [];
  function cacheEls() {
    els.tags = $$(".skt"); els.cks = $$(".ck"); els.chips = { t1: $$("#t1 .stp"), t2: $$("#t2 .stp"), t3: $$("#t3 .stp") };
    els.tools = { t1: $("#t1"), t2: $("#t2"), t3: $("#t3") };
    els.pills = { t1: $("#t1 .t-head .hpill"), t2: $("#t2 .t-head .hpill"), t3: $("#t3 .t-head .hpill") };
    els.cells = $$("#grid .cell");
    
    els.agent = $("#agent"); els.critic = $("#critic"); els.task = $("#task");
    els.quote = $("#task .quote");
    els.cursor = $("#cursor"); els.cl = [$("#cl1"), $("#cl2"), $("#cl3")];
    els.who = $("#critic-who"); els.remark = $("#critic-remark");
    els.sim = $("#sim-globe"); els.j1 = $("#j1"); els.j2 = $("#j2");
    els.failLabel = $("#fails-label");
    els.climb = $("#tag-climb"); els.mop = $("#tag-mop"); els.wrist = $("#ck-wrist");
    els.climbW = G.tags.climb.w; els.mopW = G.tags.mop.w;
  }

  const TOOLC = { t1: RGB.gold, t2: RGB.orange, t3: RGB.steel };
  function render(t) {
    t = Math.max(0, t);
    NEAR = near(t);
    for (const r of reveals) applyReveal(r, t);

    // lines of the skeleton
    const dr = (el, a, d) => { const e = ramp(t, a, d); el.setAttribute("stroke-dashoffset", (1 - e).toFixed(4)); return e; };
    taskHead.setAttribute("opacity", dr(taskLine, 0.9, 0.45) > 0.97 ? 1 : 0);
    writesHead.setAttribute("opacity", dr(writesLine, 1.75, 0.5) > 0.97 ? 1 : 0);
    dr(frame, 2.35, 1.1);
    frame.setAttribute("fill-opacity", ramp(t, 2.6, 0.8).toFixed(3));
    lane.setAttribute("opacity", (0.9 * ramp(t, 8.0, 0.9)).toFixed(3));
    lane.setAttribute("stroke-dashoffset", (-t * 24).toFixed(2));          // the lane's dots drift with the flow

    // the fail path draws itself just ahead of the red packet; the critic's loop at the start of shot 7
    let failDrawn = 0;
    const fl = FAIL.legs[FAIL.legs.length - 1];
    if (t >= fl.a) {
      const u = ease(clamp((t - fl.a) / fl.d));
      const sAlong = u * fl.pl.len;
      const sStart = Math.hypot(G.chips.t3[1].cx - G.xMid, (G.chips.t3[1].b - 4) - G.counter.cy) + (G.t3.b - G.counter.cy);
      failDrawn = clamp(sAlong - sStart + 90, 0, failLine._len);
    }
    failLine.setAttribute("stroke-dashoffset", (failLine._len - failDrawn).toFixed(2));
    failHead.setAttribute("opacity", failDrawn >= failLine._len - 1 ? 1 : 0);
    const labelX = 960;
    const labelOn = failDrawn > 0 ? clamp((failDrawn - (G.t3.b < 0 ? 0 : (G.yFail - G.t3.b) + (G.xMid - (labelX + 330)))) / 300) : 0;
    const flash = glow(t, fl.a + 0.3, fl.b, 0.3, 0.8);
    els.failLabel.style.opacity = ease(labelOn).toFixed(3);
    els.failLabel.querySelector("b").style.color = `rgb(${mixc(RGB.ink, RGB.red, flash).join(",")})`;

    const cd = ramp(t, 35.0, 0.9);
    critLine.setAttribute("stroke-dashoffset", (critLine._len * (1 - cd)).toFixed(2));
    critHead.setAttribute("opacity", cd > 0.97 ? 1 : 0);
    const ca = ramp(t, 35.3, 0.45);
    critArrow.setAttribute("stroke-dashoffset", (1 - ca).toFixed(4));
    critArrowHead.setAttribute("opacity", ca > 0.97 ? 1 : 0);

    // ---- task prompts cycle smoothly and drop into the agent ----
    const taskState = activeTaskState(t);
    {
      const { k, ev, prev } = taskState;
      const swapAt = ev.a - 0.7, swapMid = swapAt + 0.22;
      const showIdx = k > 0 && t < swapMid ? prev.idx : ev.idx;
      const txt = TASKS[showIdx];
      if (els.quote.dataset.txt !== txt) { els.quote.dataset.txt = txt; els.quote.textContent = txt; }
      const cardTxt = TASKS[ev.idx];
      if (taskCard.dataset.txt !== cardTxt) { taskCard.dataset.txt = cardTxt; taskCard.textContent = cardTxt; }
      const swapDip = k > 0 ? 1 - glow(t, swapAt, swapMid, 0.2, 0.25) : 1;
      const a = ev.a, lift = TASK_LIFT, fall = TASK_FALL;
      const e1 = ramp(t, a, lift), e2 = ramp(t, a + lift, fall);
      const x = G.task.cx, y0 = G.task.y + 106, y1 = G.agent.y + 92;
      const y = y0 + (y1 - y0) * e2 - 6 * e1 * (1 - e2);
      const s = 1 - 0.62 * e2;
      const op = t < a ? 0 : t < a + lift + fall ? 1 : 1 - ramp(t, a + lift + fall - 0.05, 0.3);
      taskCard.style.opacity = op.toFixed(3);
      taskCard.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${s.toFixed(3)})`;
      // the quote leaves the task box with the card, and comes back once the card is in the agent
      const q = (1 - 0.85 * ramp(t, a, 0.3) + 0.85 * ramp(t, a + lift + fall + 0.2, 0.6)) * swapDip;
      els.quote.style.opacity = q.toFixed(3);
    }

    // active critic cycle (cycle 0 in the build-up, then continuous periodic cycles throughout Grow)
    const critK = t < CRIT_S0 ? 0 : 1 + Math.floor((t - CRIT_S0) / CRIT_PERIOD);
    const cyc = criticCycle(critK);

    // ---- packets ----
    let agentRed = 0, agentPurple = 0, agentPulse = 0;
    const active = new Set();
    for (const p of NEAR) {
      const st = packetState(p, t);
      if (p.steady != null) { if (!st || st.hidden) continue; active.add(p); }
      const el = p.steady != null ? elFor(p) : p.el;
      if (!st || st.hidden) { el.style.opacity = "0"; continue; }
      const sc = st.leg === p.legs[0] ? 0.5 + 0.5 * clamp(st.u / 0.12) : 1;
      el.style.opacity = st.a.toFixed(3);
      el.style.transform = `translate(${st.x.toFixed(2)}px, ${st.y.toFixed(2)}px) scale(${sc.toFixed(3)})`;
      if (p.kind === "fail") {
        const red = st.red ? 1 : 0;
        el.style.background = red ? rgba(RGB.red, 1) : "";
        el.style.boxShadow = red ? `0 0 0 3px ${rgba(RGB.red, 0.25)}, 0 0 18px ${rgba(RGB.red, 0.85)}` : "";
      }
    }
    releaseEls(active);
    // the agent: lights when it emits or receives a task; red on failed checks; purple when a critique arrives
    for (const p of NEAR) agentPulse = Math.max(agentPulse, glow(t, p.t0 - 0.1, p.t0 + 0.35, 0.15, 0.4));
    const taskLand = taskState.ev.a + TASK_LIFT + TASK_FALL - 0.15;
    agentPulse = Math.max(agentPulse, glow(t, taskLand, taskLand + 0.6, 0.2, 0.4));
    for (const p of NEAR) if (p.kind === "fail") agentRed = Math.max(agentRed, glow(t, p.end - 0.1, p.end + 0.55, 0.15, 0.4));
    const remarkIn = cyc.tDot + cyc.dDot;
    agentPurple = Math.max(agentPurple, glow(t, remarkIn - 0.1, remarkIn + 0.65, 0.15, 0.45));
    agentPulse = Math.max(agentPulse, agentPurple);
    {
      let c = mixc(RGB.blue, RGB.purple, agentPurple);
      c = mixc(c, RGB.red, agentRed);
      const g = Math.max(agentPulse, agentRed);
      els.agent.style.borderColor = rgba(c, 0.75 + 0.25 * g);
      els.agent.style.background = rgba(c, 0.08 + 0.1 * g);
      els.agent.style.boxShadow = g > 0.001 ? `0 0 ${(26 * g).toFixed(1)}px ${rgba(c, 0.5 * g)}` : "none";
    }
    // the agent's terminal: a cursor that blinks, and lines of code while it writes
    els.cursor.style.opacity = ((t * 2.2) % 1) < 0.55 ? 1 : 0;
    const writing = [[taskLand, taskLand + 0.7], [remarkIn, cyc.k === 0 ? 41.0 : cyc.tDispatch + 0.45]];
    for (const p of NEAR) if (p.kind === "fail") writing.push([p.end + 0.1, p.revT0 - 0.05]);
    let wmax = 0, wfade = 1;
    for (const [a, b] of writing) {
      if (t >= a && t <= b + 0.6) { wmax = clamp((t - a) / (b - a)); wfade = 1 - ramp(t, b + 0.1, 0.5); }
    }
    const lens = [44, 30, 38];
    els.cl.forEach((c, i) => { const w = lens[i] * clamp(wmax * 3 - i); c.style.width = w.toFixed(1) + "px"; c.style.opacity = (0.9 * wfade).toFixed(3); });

    // ---- skill tags: light as a program passes under them or a critic-driven skill update arrives ----
    for (const el of els.tags) {
      const name = el.dataset.tag;
      let g = 0;
      for (const p of NEAR) {
        if (p.tagT && p.tagT[name] != null) g = Math.max(g, glow(t, p.tagT[name] - 0.08, p.tagT[name] + 0.5, 0.15, 0.6));
        if (p.kind === "skill" && p.tag === name) g = Math.max(g, glow(t, p.end - 0.06, p.end + 0.65, 0.15, 0.7));
      }
      el.style.background = rgba(RGB.green, 0.9 * g);
      el.style.color = g > 0.5 ? "#0a0b0d" : "";
      // a new tag arrives with a flash
      const fa = name === "climb" ? T_CLIMB : name === "mop" ? T_MOP : null;
      const h = Math.max(g, fa != null ? glow(t, fa, fa + 0.5, 0.2, 0.8) : 0);
      el.style.boxShadow = h > 0.001 ? `0 0 ${(16 * h).toFixed(1)}px ${rgba(RGB.green, 0.75 * h)}` : "none";
    }
    const grow = (el, w, a) => {
      const e = ramp(t, a, 0.5);
      el.style.width = (w * e).toFixed(2) + "px";
      el.style.paddingLeft = el.style.paddingRight = (12 * e).toFixed(2) + "px";
      el.style.borderWidth = e > 0.02 ? "1.5px" : "0px";
      el.style.marginLeft = (-7 * (1 - e)).toFixed(2) + "px";
      el.style.opacity = clamp(e * 1.6 - 0.3).toFixed(3);
      return e;
    };
    grow(els.climb, els.climbW, T_CLIMB);
    grow(els.mop, els.mopW, T_MOP);

    // ---- checks: pass (green), fail (red), or refined by a critic check update (purple) ----
    const wristOn = ramp(t, T_WRIST, 0.5);
    els.wrist.style.opacity = wristOn.toFixed(3);
    els.wrist.style.scale = (0.7 + 0.3 * wristOn).toFixed(3);
    const order = ["contact", "feet", "wrist"];
    for (const el of els.cks) {
      const name = el.dataset.ck, k = order.indexOf(name);
      let pass = 0, fail = 0, critUp = 0;
      for (const p of NEAR) {
        if (p.kind === "check" && p.ck === name) {
          critUp = Math.max(critUp, glow(t, p.end - 0.06, p.end + 0.7, 0.15, 0.65));
          continue;
        }
        if (p.kind !== "prog" && p.kind !== "fail") continue;
        const L = p.legs.find((l) => l.k === "hide" && l.box === "t3");
        const tc = L.a + L.d / (L.n || 3) + 0.1;                  // when Check lights
        const ts = tc + 0.18 * k;
        if (name === "wrist" && ts < T_WRIST + 0.4) continue;
        if (p.kind === "fail") {
          const back = p.end;
          if (name === "feet") fail = Math.max(fail, glow(t, ts + 0.25, back, 0.2, 0.6));
          else pass = Math.max(pass, glow(t, ts, back - 1.2, 0.2, 0.6));
        } else pass = Math.max(pass, glow(t, ts, ts + 0.75, 0.18, 0.45));
      }
      const base = name === "wrist" ? RGB.purple : RGB.steel;
      let c = mixc(base, RGB.green, pass); c = mixc(c, RGB.purple, critUp); c = mixc(c, RGB.red, fail);
      const g = Math.max(pass, fail, critUp);
      el.style.borderColor = rgba(c, 0.7 + 0.3 * g);
      el.style.background = rgba(c, 0.22 * g);
      el.style.boxShadow = g > 0.001 ? `0 0 ${(14 * g).toFixed(1)}px ${rgba(c, 0.6 * g)}` : "none";
      el.querySelector(".ck-t").style.color = g > 0.3 && name !== "wrist" ? "#f1f2f4" : "";
      const ok = el.querySelector(".hmk.ok"), no = el.querySelector(".hmk.no");
      ok.style.opacity = pass.toFixed(3); ok.style.scale = (0.5 + 0.5 * pass).toFixed(3);
      no.style.opacity = fail.toFixed(3); no.style.scale = (0.5 + 0.5 * fail).toFixed(3);
    }

    // ---- tools: the box glows while a program is inside, its steps light in order ----
    let simG = 0;
    for (const id of ["t1", "t2", "t3"]) {
      const g = boxLight(id, t), c = TOOLC[id];
      const tool = els.tools[id];
      tool.style.borderColor = rgba(c, 0.75 + 0.25 * g);
      tool.style.boxShadow = g > 0.001 ? `0 0 ${(30 * g).toFixed(1)}px ${rgba(c, 0.28 * g)}, inset 0 0 ${(24 * g).toFixed(1)}px ${rgba(c, 0.1 * g)}` : "none";
      els.pills[id].style.boxShadow = g > 0.001 ? `0 0 ${(18 * g).toFixed(1)}px ${rgba(c, 0.8 * g)}` : "none";
      els.chips[id].forEach((chip, i) => {
        let cg = chipLight(id, i, t), cc = c;
        if (id === "t3" && i === 1) {
          // Check turns red for the program that fails
          let red = 0;
          for (const p of NEAR) if (p.kind === "fail") { const L = p.legs.find((l) => l.box === "t3"); red = Math.max(red, glow(t, L.a + L.d / 2 + 0.6, p.end - 1.6, 0.2, 0.5)); }
          cc = mixc(c, RGB.red, red);
        }
        chip.style.borderColor = rgba(cc, 0.7 + 0.3 * cg);
        chip.style.background = cg > 0.001 ? rgba(cc, 0.3 * cg) : "";
        chip.style.boxShadow = cg > 0.001 ? `0 0 ${(16 * cg).toFixed(1)}px ${rgba(cc, 0.7 * cg)}` : "none";
        if (chip.classList.contains("sim-step")) simG = Math.max(simG, cg);
      });
    }
    els.sim.style.filter = simG > 0.001 ? `drop-shadow(0 0 ${(10 * simG).toFixed(1)}px ${rgba(RGB.blue, 0.9 * simG)}) brightness(${(1 + 0.5 * simG).toFixed(3)})` : "none";
    // joins pulse as a program crosses them
    for (const [id, el, c] of [["j1", els.j1, RGB.gold], ["j2", els.j2, RGB.orange]]) {
      let g = 0;
      for (const p of NEAR) if (p[id] != null) g = Math.max(g, glow(t, p[id] - 0.12, p[id] + 0.1, 0.12, 0.4));
      el.style.boxShadow = "0 0 0 4px var(--bg)" + (g > 0.001 ? `, 0 0 ${(18 * g).toFixed(1)}px ${rgba(c, 0.9 * g)}` : "");
      el.style.filter = g > 0.001 ? `brightness(${(1 + 0.25 * g).toFixed(3)})` : "none";
    }

    // ---- verified data: cells fill; after the build-up the oldest cells give way to new programs ----
    const bp = new Map();
    for (const p of packets) if (p.land != null) bp.set(p.cell, p);
    let Lmax = -1;
    if (t >= S0) for (const p of NEAR) if (p.L != null && p.land - 0.08 <= t) Lmax = Math.max(Lmax, p.L);
    els.cells.forEach((cell, i) => {
      let p = bp.get(i), pr = null;
      const r = (i - 14 + 20) % 20;
      if (Lmax >= r) {
        let L = r + 20 * Math.floor((Lmax - r) / 20), q = steadyPacket(invLand(L));
        while (L >= 0 && q.land - 0.08 > t) { L -= 20; q = L >= 0 ? steadyPacket(invLand(L)) : null; }
        if (q) { pr = L >= 20 ? steadyPacket(invLand(L - 20)) : p || null; p = q; }
      }
      const shown = ramp(t, 6.9 + i * 0.025, 0.4);
      const [ia, ib] = els.cellImgs[i];
      if (!p) { cell.style.opacity = shown.toFixed(3); cell.style.borderColor = ""; cell.style.background = ""; cell.style.boxShadow = "none"; ia.style.opacity = 0; ib.style.opacity = 0; return; }
      const w = glow(t, p.land - 0.08, p.land + 0.35, 0.12, 0.5);
      const f = ramp(t, p.land + 0.05, 0.5);
      cell.style.opacity = shown.toFixed(3);
      cell.style.borderStyle = f > 0.02 || pr ? "solid" : "dashed";
      cell.style.borderColor = rgba(RGB.steel, 0.3 + 0.25 * f + 0.45 * w);
      cell.style.background = rgba(RGB.steel, 0.02 + 0.06 * f + 0.22 * w);
      cell.style.boxShadow = w > 0.001 ? `0 0 ${(16 * w).toFixed(1)}px ${rgba(RGB.steel, 0.7 * w)}` : "none";
      setImg(ia, p.img); ia.style.opacity = f.toFixed(3);
      if (pr) { setImg(ib, pr.img); ib.style.opacity = (1 - f).toFixed(3); } else ib.style.opacity = 0;
    });

    // ---- Grow: rendered rollouts continuously go to the critic, the critic remarks, and the agent updates checks & skills ----
    {
      const c = G.cells[cyc.cell];
      G.rollPls = G.rollPls || {};
      const pl = G.rollPls[cyc.cell] || (G.rollPls[cyc.cell] = poly([[c.cx, c.cy], [G.xCritOut, c.cy], [G.xCritOut, G.yCrit], [G.xCritic, G.yCrit], [G.xCritic, G.critic.b - 10]], 16));
      setImg(rollCardImg, cyc.img);
      const u = clamp((t - cyc.tRoll) / cyc.dRoll);
      const [x, y] = at(pl, ease(u) * pl.len);
      const op = t < cyc.tRoll || u >= 1 ? 0 : Math.min(clamp(u / 0.06), clamp((1 - u) / 0.07));
      // small along the bottom, so it passes under the "check fails" label; full size on the way down and up
      const s = (0.75 + 0.25 * clamp(u / 0.1)) * (1 - 0.45 * clamp((y - G.t3.b) / (G.yCrit - G.t3.b))) * (1 - 0.4 * clamp((u - 0.92) / 0.08));
      rollCard.style.opacity = op.toFixed(3);
      rollCard.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${s.toFixed(3)})`;
      if (els.remark.dataset.html !== cyc.crit.remark) { els.remark.dataset.html = cyc.crit.remark; els.remark.innerHTML = cyc.crit.remark; }
      const cg = glow(t, cyc.tRoll + cyc.dRoll - 0.15, cyc.tDot + cyc.dDot + 0.35, 0.2, 0.5);
      els.critic.style.boxShadow = cg > 0.001 ? `0 0 ${(26 * cg).toFixed(1)}px ${rgba(RGB.purple, 0.55 * cg)}` : "none";
      els.critic.style.background = rgba(RGB.purple, 0.08 + 0.1 * cg);
      const rm = glow(t, cyc.tRem, cyc.tDot + cyc.dDot + 0.5, 0.35, 0.45);
      els.remark.style.opacity = clamp(rm * 2 - 1).toFixed(3);          // one after the other, never both
      els.who.style.opacity = (1 - clamp(rm * 2)).toFixed(3);
      const ud = clamp((t - cyc.tDot) / cyc.dDot);
      const y0 = G.critic.y + 8, y1 = G.agent.b - 14;
      remarkDot.style.opacity = (t < cyc.tDot || ud >= 1 ? 0 : Math.min(clamp(ud / 0.15), clamp((1 - ud) / 0.15))).toFixed(3);
      remarkDot.style.transform = `translate(${G.agent.cx}px, ${(y0 + (y1 - y0) * ease(ud)).toFixed(2)}px)`;
    }

    return chapter(t);
  }

  // ---------- start ----------
  function buildGrid() {
    const grid = $("#grid");
    els.cellImgs = [];
    for (let i = 0; i < 20; i++) {
      const c = document.createElement("div"); c.className = "cell";
      const col = i % 4, row = Math.floor(i / 4);
      c.style.left = col * 70 + "px"; c.style.top = row * 110 + "px";
      const ia = document.createElement("img"), ib = document.createElement("img"); ia.alt = ib.alt = "";
      c.append(ia, ib); grid.append(c); els.cellImgs.push([ia, ib]);
    }
  }

  let current = 0;
  function setTime(t) { current = Math.max(0, +t || 0); return render(current); }
  const FX = 12, FY = 84, FW = 1896;   // the diagram's own box in the 1920 x 1080 design: x 12 to 1908, y 84 to 980

  // loads the pictures (only when the section is near), measures the diagram once at scale 1, fits it to its frame
  let initP = null;
  function init() {
    if (initP) return initP;
    initP = (async () => {
      for (const im of $$("img[data-src]", stage)) im.src = im.dataset.src;
      const cellImgs = [...new Set([...CELL_IMGS, ...POOL])].map((id) => { const im = new Image(); im.src = imgUrl(id); return im; });
      buildGrid();
      buildMovers();
      await document.fonts.ready;
      await Promise.all([...document.fonts].map((f) => f.load().catch(() => {})));
      await Promise.all([...$$("img[src]", stage), ...cellImgs].map((im) => (im.complete && im.naturalWidth ? Promise.resolve() : new Promise((r) => { im.onload = im.onerror = r; }))));
      measure();
      buildSvg();
      schedule();
      buildReveals();
      cacheEls();
      const fit = () => { const k = hfFrame.clientWidth / FW; scaler.style.transform = `scale(${k})`; scaler.style.left = `${(-FX * k).toFixed(2)}px`; scaler.style.top = `${(-FY * k).toFixed(2)}px`; };
      fit(); new ResizeObserver(fit).observe(hfFrame);
      render(current);
      root.classList.add("ready");
      return true;
    })();
    return initP;
  }

  // ---------- the section: starts in view, pauses out of view and in a hidden tab, chapter buttons, still fallbacks ----------
  function section() {
    if (!root) return;
    const btns = $$(".hf-chapters button", root), play = $("#hf-play"), replay = $("#hf-replay");
    const reduce = matchMedia("(prefers-reduced-motion: reduce)"), narrow = matchMedia("(max-width: 759px)");
    const STILLS = [7.9, 22.9, 34.9, 58];   // reduced motion: the state at the end of each chapter, the last one grown
    let userPaused = false, inView = false, ready = false, raf = 0, last = null, shown = -1;
    const mark = () => {
      const k = reduce.matches ? shown : chapter(current);
      if (k === shown && !reduce.matches) return;
      shown = k; btns.forEach((b, i) => b.setAttribute("aria-pressed", String(i === k)));
    };
    const running = () => ready && inView && !userPaused && !reduce.matches && !document.hidden;
    const frame = (now) => {
      raf = 0;
      if (!running()) { last = null; return; }
      if (last != null) current += Math.min(0.25, (now - last) / 1000);
      last = now; render(current); mark();
      raf = requestAnimationFrame(frame);
    };
    const sync = () => { play.textContent = userPaused ? "Play" : "Pause"; if (running() && !raf) raf = requestAnimationFrame(frame); else if (!running()) { cancelAnimationFrame(raf); raf = 0; last = null; } };
    const goStill = (i) => { shown = i; current = STILLS[i]; root.classList.add("still"); render(current); btns.forEach((b, j) => b.setAttribute("aria-pressed", String(j === i))); };
    btns.forEach((b, i) => b.addEventListener("click", () => {
      if (!ready) return;
      if (reduce.matches) { goStill(i); return; }
      current = SHOTS[i].a; render(current); mark(); sync();
    }));
    play.addEventListener("click", () => { userPaused = !userPaused; sync(); });
    replay.addEventListener("click", () => { if (!ready) return; current = 0; userPaused = false; render(0); mark(); sync(); });
    const loadStill = () => { const im = $(".hf-still img", root); if (im && !im.src) im.src = im.dataset.src; };
    const setup = () => {
      root.classList.toggle("reduced", reduce.matches);
      if (reduce.matches) { goStill(3); play.hidden = replay.hidden = true; } else { root.classList.remove("still"); play.hidden = replay.hidden = false; }
      sync();
    };
    new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      if (narrow.matches) { loadStill(); return; }
      init().then(() => { ready = true; setup(); });
    }, { rootMargin: "700px 0px" }).observe(root);
    new IntersectionObserver(([e]) => { inView = e.isIntersecting; sync(); }, { threshold: 0.25 }).observe(hfFrame);
    document.addEventListener("visibilitychange", sync);
    reduce.addEventListener("change", () => { if (ready) setup(); });
    narrow.addEventListener("change", () => { if (narrow.matches) { sync(); loadStill(); } });
    mark();
  }
  section();

  window.HarnessFlow = { init, steadyFails: (cycles = 3) => Array.from({ length: cycles }, (_, c) => { const p = steadyPacket(10 * c + 2); return { t0: p.t0, end: p.end, revT0: p.revT0, check: p.legs.find((l) => l.box === "t3").a }; }), setTime, time: () => current, chapter, CHAPTERS: SHOTS.map((s) => s.a), DURATION };
})();
