// "New skills reuse old ones" in 04 / Gallery: seven skills that are plainly not atomic (no push or pull: those are), each with the clip of the
// result (the card's looping preview; a click opens it in the 3D viewer), one sentence on what it reuses, the names of
// what it reuses, and the few lines of its planner that call them (instantTrack's src/instanttrack/pickplace, the G1
// with Revo2 hands). The longer excerpt around those lines is folded away under them.
// The excerpts are the source's own lines, dedented; a line "…" stands for lines left out, " …" ends a line cut short,
// and the lines that start with "!" are the reusing calls: they are what is shown while the excerpt is folded.
(() => {
  const root = document.querySelector("#coded");
  if (!root) return;
  const EX = [
    {
      id: "sit", tab: "Sit on a chair", clip: "g1_10_chair_sit", file: "pickplace/chairsit.py", where: "SitPlanner",
      note: "One skill, called twice: <code>grip_drag</code> pulls the chair out, and the same call with the two places swapped pushes it back in.",
      reuses: ["grip_drag × 2", "RootTrack.walk", "RootTrack.move_to"],
      code: `rt.walk(np.stack([via, S0]), yaw_rate_deg=TURN_DEG)
rt.turn_to(0.0, rate_deg=TURN_DEG, min_s=0.3)
sq.sync("walk")
…
!self.grip_drag(sq, world, cp0, cR, cp1, srel, pose, a_grip, "1")
# ---- walk round the chair to the front of the seat, side-step in facing the table
rt.walk(round_path([B1, [B1[0], y_side], [x_in, y_side]], r=0.22), yaw_rate_deg=TURN_DEG)
rt.turn_to(0.0, rate_deg=TURN_DEG, min_s=0.5)
…
rt.move_to(sit_xy, speed=0.15, min_s=0.8)  # (a short step back: the calves to the seat's edge)
sq.sync("step_in")
# ---- sit down, sit, stand up (kinematic: the policy's motion faded out over the settle)
for i in range(n_sit):
    sq.add("sit_down", off=off_d[i], waist=(0, 0, wp_d[i]), arm_r=arms_d[0][i], arm_l=arms_d[1][i], …
for _ in range(int(HOLD_S * FPS)):
    sq.add("sit", off=final, arm_r=arm_r_seat, arm_l=arm_l_seat, seated=True, pol=0.0)
for i in range(n_up):
    sq.add("stand_up", off=off_u[i], waist=(0, 0, wp_u[i]), arm_r=arms_u[0][i], arm_l=arms_u[1][i], …
…
sq.sync("walk_back")
!self.grip_drag(sq, world1, cp1, cR, cp0, srel, pose, a_grip, "2")
# ---- step back, turn and leave
rt.move_to(back, speed=0.25, min_s=1.2)`,
    },
    {
      id: "stairs", tab: "Carry over stairs", clip: "g1_08_stairs_carry", file: "pickplace/terrain_carry.py", where: "plan_one_hand",
      note: "Pick-and-place and the stairs walk, joined: the hands are planned by pick-and-place's own planner at two tables, then laid onto a walk that climbs the stairs between them.",
      reuses: ["Planner (pick-and-place)", "table_route", "assemble_hands"],
      code: `pl = SmallCarry(obj, grasps, rng, verbose)
for attempt in range(20):  # (as plan.Planner.plan: another pair of tables where a path runs into one)
    ta_c, tb_c = pl.table(rng), pl.table(rng)
    try:
!        h = pl.hands(ta_c, tb_c)
        break
…
A, B, g = h["A"], h["B"], h["g"]
!lay = table_route(terrain, rng, pl, (ta_c, A["xy"], A["d"], h["seg_a"]["n"]), (tb_c, B["xy"], B["d"], h["seg_b"]["n"]),
!                  kin, speed)
tp, route, (ta, tb), (PA, PB), yaw_w = lay["walk"], lay["route"], lay["tables"], lay["stances"], lay["yaw"]
seg_a = moved_segment(h["seg_a"], A["xy"], 0.0, PA, yaw_w)
seg_b = moved_segment(h["seg_b"], B["xy"], 0.0, PB, yaw_w)
!hp = assemble_hands(pl, tp, route, seg_a, seg_b, g, [ta, tb], obj)
…
return CarryPlan(walk=tp, hands=hp, route=route, kind="one_hand", info=lay["info"])`,
    },
    {
      id: "under", tab: "Kneel under a table", clip: "g1_17_undertable", file: "pickplace/undertable.py", where: "plan_under_once",
      note: "The walk up to the table is the stairs skill's own route, on flat ground. The kneel and the reach under the table are planned from the pose in which that walk ends.",
      reuses: ["terrain_carry.build_route", "terrain_carry.plan_route", "terrain.compose"],
      code: `from . import terrain_carry as TC

terrain = flat_ground()
ev = work_events(scene)
n_w = ev["end"] + 1
!route = TC.build_route(terrain, scene.start, 0.0, [("walk", 0.0, 0.0), ("hold", n_w - 1, "work")],
!                       speed=scene.par.get("speed", 1.0), hold=(0.8, 0.0))
!walk = TC.plan_route(terrain, route, kin, hold_names={"work": "stand"})
!mo0, _ = T.compose(walk, kin)
a = walk.events["hold_work"]
start = (mo0["root_p"][a], mo0["root_quat"][a], mo0["q"][a])
work = plan_work(scene, grasp, kin, *start)
avoid = Avoider(scene.table)
rp, rq, q, winfo = solve_work(work, kin, *start, log=log, avoid=avoid)`,
    },
    {
      id: "spin", tab: "Spin a chair", clip: "g1_11_chair_spin", file: "pickplace/chairspin.py", where: "ChairSpinPlanner.timeline",
      note: "Pick-and-place's close, lift and put-down, with one full turn on the spot in between: through the turn the chair rides on the body, as any carried object does.",
      reuses: ["Planner.close_path", "via_path × 2", "Track.fill_body"],
      code: `# ---- close on the post (the wrist where it came in)
gp, gR = g.wrist_in_world(*obj_a)
!ps, Rs, ctrl, n_settle, _ = self.close_path(g, obj_a, gp, gR)
…
# ---- lift, and hold the chair out (carry) for the turn. …
up = par["lift"]
held_a = self.held_chair(rt.xy[-1], rt.yaw[-1], d, up)
!cs_, _, _ = via_path([obj_a[0], obj_a[0] + np.array([0.0, 0.0, up]), held_a[0]], speed=0.15, t0=0.8)
…
carry = self.to_heading(rt, tk.n - 1, cp, cR)
# ---- turn round once on the spot, the chair held out in front (riding on the body: Track.fill_body)
rt.hold(0.8)  # (standing with the chair up before the first step: the footstep planner looks 0.64 s ahead)
y0 = rt.yaw[-1]
for a in turn_profile():
    rt.xy.append(rt.xy[-1].copy())
    rt.yaw.append(y0 + sense * a)
rt.hold(0.6)
joints[tk.n] = np.tile(q_carry, (rt.n - tk.n, 1))
!tk.fill_body(carry, rt.n, grip, "turn")
# ---- draw it back in and put it down where it stood, the post going back to the grasp's place in the hand
obj_b = (obj_a[0].copy(), obj_a[1].copy())
held_b = self.held_chair(rt.xy[-1], rt.yaw[-1], d, up)
!cs_, _, _ = via_path([held_b[0], obj_b[0] + np.array([0.0, 0.0, up]), obj_b[0]], speed=0.15, t0=0.8)`,
    },
    {
      id: "yoga", tab: "Carry a yoga mat", clip: "g1_14_yogamat", file: "pickplace/yogacarry.py", where: "Sequencer.plan",
      note: "The put-down is the pick-up played backward, and the carry between the two is a plain walk.",
      reuses: ["Clip.reversed", "play × 2", "RootTrack.walk"],
      code: `!pick, put = self.best_clip(), self.best_clip().reversed()
…
rt = RootTrack((0.0, 0.0), 0.0)
…
frame("stand")
rt.hold(0.6)
rt.walk([np.zeros(2), A], speed=0.45)
yawA = rt.yaw[-1]
rt.hold(0.6)
cA, RA = to_world(A, yawA, pick.c[0], pick.R[0])
sync("walk", c=cA, R=RA)
!play(pick, A, yawA, "pick")
…
rt.hold(0.6)  # (standing still as the piece ends: a first step would move the pelvis under the hands)
!rt.walk([A, B], speed=0.42)
yawB = rt.yaw[-1]
rt.hold(0.6)
…
!play(put, B, yawB, "put")
cB, RB = to_world(B, yawB, put.c[-1], put.R[-1])
rt.hold(0.6)
rt.move_to(B - 0.45 * np.array([np.cos(yawB), np.sin(yawB)]), speed=0.22)`,
    },
    {
      id: "throw", tab: "Throw into a bin", clip: "g1_15_throw", file: "pickplace/throwcatch.py", where: "ThrowPlanner",
      note: "Walking to the table and picking the ball up are pick-and-place's own code (<code>reach_path</code>). What is written for this skill is the arm's throwing motion, from the wind-up to the release.",
      reuses: ["Planner.reach_path", "via_path", "RootTrack.walk"],
      code: `# ---- root: walk to the table, later step back and turn toward the bin
rt = RootTrack(np.zeros(2), 0.0)
rt.hold(1.0)
rt.walk(np.concatenate([plan_path(np.zeros(2), A["xy"] - fa * 0.45, [ta, b]), [A["xy"]]]))
rt.turn_to(ta.yaw, min_s=0.3)
…
# ---- reach: over the table edge, above the ball and straight down onto it
!pos, Rs, ctrl, k_over = self.reach_path(world, rt.xy[-1], rt.yaw[-1], ta, tk.W_p[-1], tk.W_R[-1], gp, gR,
!                                        g.retreat(gR), g.open_ctrl(), turn_in=False)
tk.add(pos, Rs, ctrl, "reach")
…
# ---- lift 10 cm, then to the carry pose
pos, _, _ = via_path([hp_, hp_ + up * 0.10, carry_p], speed=0.2, t0=0.6)
tk.add(pos, [hR_] * len(pos), grip, "lift")
# ---- step back, turn toward the bin (carrying, body-anchored)
rt.move_to(stance, speed=0.25)
rt.turn_to(psi, min_s=0.3)
rt.hold(0.6)
tk.fill_body((carry_rel, lR_rel), rt.n, grip, "turn")
# ---- the throw (the robot stands)
i0 = tk.n
!for a in range(d["n"]):
!    tk.add([to_w(d["wrist_p"][a])], [Rw.as_matrix() @ d["wrist_R"][a]], grip, d["phase"][a])`,
    },
    {
      id: "mop", tab: "Mop a room", clip: "g1_13_mop", file: "pickplace/mop.py", where: "MopPlanner",
      note: "Mopping a room is walking it: three root-track calls per leg of the route, with the mop's push-pull strokes laid over the walk.",
      reuses: ["RootTrack.turn_to", "RootTrack.move_to", "RootTrack.walk"],
      code: `for a_, b_leg in room["route"]:  # a leg: turn on the spot to its heading, side step into its lane, walk it
    a_, b_leg = np.asarray(a_, dtype=float), np.asarray(b_leg, dtype=float)
    f0 = rt.n
!    rt.turn_to(float(np.arctan2(*(b_leg - a_)[::-1])), rate_deg=Wd["turn"])
    f1 = rt.n
    if np.linalg.norm(a_ - rt.xy[-1]) > 0.02:
!        rt.move_to(a_, speed=0.22)
!    rt.walk(np.stack([rt.xy[-1], b_leg]), speed=Wd["speed"], accel_s=1.0, yaw_rate_deg=Wd["turn"])
    f2 = rt.n
    u_leg, ph = np.zeros(f2 - f0), ["turn"] * (f1 - f0) + ["walk_to_B"] * (f2 - f1)
    a = f1 + 10  # (the strokes start with the side step into the lane)
    for c in range(max(0, (f2 - 20 - a) // (2 * n_s))):  # whole push-pull cycles while the robot walks this leg
        k0 = a + c * 2 * n_s - f0
        e_ = ease(np.arange(1, n_s + 1) / n_s)
        u_leg[k0:k0 + n_s], u_leg[k0 + n_s:k0 + 2 * n_s] = e_, 1.0 - e_
        ph[k0:k0 + n_s], ph[k0 + n_s:k0 + 2 * n_s] = ["push"] * n_s, ["pull"] * n_s
        strokes.append([f0 + k0, f0 + k0 + n_s, f0 + k0 + 2 * n_s])
    us.extend(u_leg), phw.extend(ph)
rt.hold(1.0)`,
    },
  ];

  // ---- colours for the excerpt: comments, strings, numbers, keywords (a line at a time; no string spans lines here)
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const TOKEN = /(#.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\b(for|in|if|else|range|lambda|None|True|False|return|not|and|or)\b|\b(\d+(?:\.\d+)?)\b/g;
  const paint = (line) => {
    let out = "", at = 0;
    for (const m of line.matchAll(TOKEN)) {
      out += esc(line.slice(at, m.index));
      out += `<span class="${m[1] ? "c" : m[2] ? "s" : m[3] ? "k" : "n"}">${esc(m[0])}</span>`;
      at = m.index + m[0].length;
    }
    return out + esc(line.slice(at));
  };
  const row = (l, cls = "") => `<span class="cd-l${cls}">${paint(l) || " "}</span>`;
  const GAP = `<span class="cd-l cd-gap">⋯</span>`;
  const full = (code) => code.split("\n").map((l) => l === "…" ? GAP : l.startsWith("!") ? row(l.slice(1), " cd-mark") : row(l)).join("");
  // the reusing calls alone: the marked lines, each run of them dedented, with a gap where lines between runs are left out
  function calls(code) {
    const lines = code.split("\n"), runs = [];
    lines.forEach((l, i) => {
      if (!l.startsWith("!")) return;
      if (i && lines[i - 1].startsWith("!")) runs[runs.length - 1].push(l.slice(1)); else runs.push([l.slice(1)]);
    });
    return runs.map((r) => {
      const indent = Math.min(...r.map((l) => l.search(/\S/)));
      return r.map((l) => row(l.slice(indent))).join("");
    }).join(GAP);
  }

  const tabs = root.querySelector(".cd-tabs"), callsEl = root.querySelector("#cd-calls"), pre = root.querySelector("#cd-code");
  const fileEl = root.querySelector("#cd-file"), noteEl = root.querySelector("#cd-note"), useEl = root.querySelector("#cd-uses");
  const more = root.querySelector("#cd-more"), moreLabel = root.querySelector("#cd-morelabel");
  const clipBtn = root.querySelector("#cd-clip"), vid = clipBtn.querySelector("video"), img = clipBtn.querySelector("img");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let cur = null, inView = false;

  function play() {
    if (inView && !reduced && !document.querySelector("#viewer-dialog")?.open) vid.play().catch(() => {});
    else vid.pause();
  }
  function show(ex) {
    cur = ex;
    for (const b of tabs.children) b.setAttribute("aria-selected", String(b.dataset.ex === ex.id));
    fileEl.innerHTML = `<b>${ex.file}</b> · ${ex.where}`;
    noteEl.innerHTML = ex.note;
    useEl.innerHTML = ex.reuses.map((u) => `<li>${u}</li>`).join("");
    callsEl.innerHTML = calls(ex.code);
    callsEl.scrollTo(0, 0);
    pre.innerHTML = full(ex.code);
    more.open = false;   // (folded again for every skill)
    moreLabel.textContent = `the excerpt around these calls, ${ex.code.split("\n").length} lines`;
    img.src = `media/viewer/thumbs/${ex.clip}.jpg`;
    vid.src = `media/viewer/previews/${ex.clip}.mp4`;
    play();
  }
  for (const ex of EX) {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "tab");
    b.dataset.ex = ex.id;
    b.textContent = ex.tab;
    b.addEventListener("click", () => show(ex));
    tabs.append(b);
  }
  // the clip opens in the 3D viewer, on the G1's tab
  clipBtn.addEventListener("click", () => {
    document.querySelector('.tabs [data-set="g1"]')?.click();
    window.__resultsViewer?.open("g1", cur.clip);
  });
  if (reduced) {
    clipBtn.addEventListener("pointerenter", () => vid.play().catch(() => {}));
    clipBtn.addEventListener("pointerleave", () => vid.pause());
  }
  document.querySelector("#viewer-dialog")?.addEventListener("close", play);
  // nothing is fetched before the block is near the screen
  new IntersectionObserver((es) => {
    inView = es[0].isIntersecting;
    if (inView && !cur) show(EX[0]); else play();
  }, { rootMargin: "200px 0px" }).observe(root);
})();
