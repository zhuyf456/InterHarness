// "More results" (#results): the clips of each tab as a grid of cards, from media/viewer/manifest.json. A card opens
// the 3D viewer in a dialog (#viewer-dialog), with the previous and next clips of the tab a key away. The viewer itself
// (three.js, the two stages, the robots and the clips) is viewer3d.js, imported on the first open: until then this
// section fetches the manifest and the pictures of the cards that come near the screen, nothing else. Once the viewer
// has been opened, a card that the pointer enters starts the download of its clip (motion and props, not a scanned
// room), to shorten the wait.
const MANIFEST_URL = "media/viewer/manifest.json";
// the cards' looping previews (tools/capture_viewer_previews.mjs): per clip a small silent video of the whole clip, which
// plays on the card while the card is on the screen, so that the grid shows the motions without a click. Without this
// file, or for a clip it does not list, a card is its picture.
const PREVIEWS_URL = "media/viewer/previews.json";
// the first tab, "Highlights": clips picked from the other tabs, across the three bodies (none of the long-horizon
// clips: they have their block under the grid)
const HIGHLIGHTS = ["g1_10_chair_sit", "g1_16_basketball", "g1_18_parkour", "h2_19_inhand_spin",
  "h2_13_mop", "g1_21_stairs_pick", "hum_17_undertable", "hum_14_yogamat"];
const BODY = { smplx: "SMPL-X", g1: "G1", h2: "H2" };
// the skill at work through each long-horizon clip, drawn as a bar under its card: [skill, from, to] in the clip's seconds.
// lh_delivery: read off the clip's own motion (media/viewer/clips/lh_delivery_motion.bin.gz): when the pelvis walks and
// when it stands, when the bag leaves the locker and comes to rest on the table, when the door's leaf turns, when the
// pelvis rises by the step's height and comes down again; to about a second. lh_mop: the route's own labels per frame
// (mop_g1_wall's mopping/demo/route.py, `act`), merged: lift and set_down count to the carry before or after, a short
// carry between two lanes of one room to that room's mopping; the lean and the walk away from where the mop comes to rest.
const SKILLS = {
  walk: ["Walk", "#8b93a5"], pick: ["Pick", "#6c9dff"], carry: ["Carry", "#22b2b8"], push: ["Push", "#b892f6"],
  step: ["Step", "#ff9a56"], place: ["Place", "#f0c23b"], mop: ["Mop", "#86cf4f"], lean: ["Lean", "#ef9183"],   // (one word each)
};
const SEGMENTS = {
  lh_delivery: [["walk", 0, 6.1], ["pick", 6.1, 8.6], ["carry", 8.6, 19.3], ["push", 19.3, 26.0], ["carry", 26.0, 33.6], ["step", 33.6, 35.6],
    ["carry", 35.6, 52.6], ["place", 52.6, 56.8], ["walk", 56.8, 75.7], ["step", 75.7, 77.7], ["walk", 77.7, 81.4]],
  lh_mop: [["walk", 0, 2.5], ["pick", 2.5, 7.8], ["carry", 7.8, 23.6], ["mop", 23.6, 75.3], ["carry", 75.3, 108.7], ["mop", 108.7, 122.2],
    ["carry", 122.2, 142.8], ["mop", 142.8, 163.0], ["carry", 163.0, 171.9], ["lean", 171.9, 175.6], ["walk", 175.6, 190.2]],
};
const SEG_NOTE = { lh_mop: ["balcony", "bathroom", "kitchen"] };   // (the rooms of the clip's "mop" segments, in order)
const $ = (s) => document.querySelector(s);
const grid = $("#viewer-cards"), longGrid = $("#long-cards"), note = $("#setnote"), dialog = $("#viewer-dialog");
const kindEl = $("#vd-kind"), titleEl = $("#vd-title"), countEl = $("#vd-count");
const loadingEl = $("#viewer-loading"), scrubEl = $("#v-scrub");
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

// (`shown` is the list of the grid's tab; `clips` the list the dialog steps through: that one, or the long-horizon block's)
let manifest = null, previews = {}, sets = {}, tab = null, shown = [], clips = [], at = 0, opener = null, viewer = null;

// ---- the bytes of a clip's files: fetched once, by a hover or by the viewer, and handed to the viewer once
const bytes = new Map();
function fetchBytes(url) {
  if (!bytes.has(url)) {
    const p = fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.arrayBuffer(); });
    p.catch(() => bytes.delete(url));
    bytes.set(url, p);
  }
  return bytes.get(url);
}
function takeBytes(url) {
  const p = fetchBytes(url);
  bytes.delete(url);   // (the viewer keeps what it made of them)
  return p;
}
const clipFiles = (c) => [`media/viewer/clips/${c.id}_motion.bin.gz`, ...(c.has_props ? [`media/viewer/clips/${c.id}_props.glb`] : [])];
const fetched = new Set();
function prefetch(c) {
  if (!viewer || fetched.has(c.id)) return;   // (not before the first open, nor without WebGL: no viewer to take it)
  fetched.add(c.id);
  for (const u of clipFiles(c)) fetchBytes(u).catch(() => fetched.delete(c.id));
}

// ---- the grid
function card(c, i, list, long = false) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "vcard";
  b.dataset.cid = c.id;
  const img = new Image(960, 540);
  img.alt = "";
  img.loading = "lazy";   // (before the source, so that nothing is fetched for a card far from the screen)
  img.decoding = "async";
  img.src = c.thumb;
  const cap = document.createElement("span");
  cap.className = "vcard-cap";
  const k = document.createElement("small"), t = document.createElement("strong");
  k.textContent = long ? `${BODY[c.robot] ?? c.robot} · ${c.kind} · ${Math.round(c.duration)} s in one rollout`
    : tab === "top" ? `${BODY[c.robot] ?? c.robot} · ${c.kind}` : c.kind;
  t.textContent = c.title;
  cap.append(k, t);
  const play = document.createElement("span");
  play.className = "vcard-play";
  play.setAttribute("aria-hidden", "true");
  play.innerHTML = `<svg viewBox="0 0 16 16"><path d="M5.5 3.5L12 8l-6.5 4.5z" fill="currentColor"/></svg>`;
  b.append(img, cap, play);
  const pv = previews[c.id];
  if (pv) {
    const v = document.createElement("video");
    v.className = "vcard-vid";
    v.muted = true; v.loop = true; v.playsInline = true;
    v.preload = "none";   // (its source is set when the card comes near the screen: watch)
    v.tabIndex = -1;
    v.setAttribute("aria-hidden", "true");
    v.dataset.src = pv.src;
    v.addEventListener("playing", () => b.classList.add("live"), { once: true });
    img.after(v);
    {   // every card says how fast its preview plays: 1× at the clip's own speed, one decimal under 3×
      const s = document.createElement("span"), x = pv.speed;
      s.className = "vcard-speed";
      s.textContent = `${x < 1.05 ? 1 : x < 3 ? +x.toFixed(1) : Math.round(x)}× speed`;
      b.append(s);
    }
    if (reduced) {   // no motion unasked: the preview plays while the pointer or the focus is on the card
      for (const [on, off] of [["pointerenter", "pointerleave"], ["focus", "blur"]]) {
        b.addEventListener(on, () => run(v, true));
        b.addEventListener(off, () => run(v, false));
      }
    } else watch.observe(b);
  }
  b.addEventListener("click", () => openAt(i, b, list));
  b.addEventListener("pointerenter", () => prefetch(c));
  return b;
}
// ---- a long-horizon clip's bar: one segment per skill at work, as wide as it lasts; under it the skills, and the one
// at work now lit, with a line on the bar that follows the card's preview. A segment, clicked, takes the preview there.
function skillBar(c, cardEl) {
  const segs = SEGMENTS[c.id];
  if (!segs) return null;
  const total = segs[segs.length - 1][2], video = cardEl.querySelector("video");
  const box = document.createElement("div");
  box.className = "lh-line";
  const bar = document.createElement("div"), head = document.createElement("i"), legend = document.createElement("ul");
  bar.className = "lh-bar";
  head.className = "lh-head";
  legend.className = "lh-skills";
  const rooms = [...(SEG_NOTE[c.id] ?? [])], chips = {}, count = {};
  segs.forEach(([k, a, b]) => {
    const [name, colour] = SKILLS[k], seg = document.createElement("button");
    seg.type = "button";
    seg.className = "lh-seg" + ((b - a) / total < 0.06 ? " tiny" : "");   // (too narrow for its name: the colour and the title say it)
    seg.style.flexGrow = String(b - a);
    seg.style.setProperty("--c", colour);
    // (the bar says the skill in its one word; the room is in the title, on hover)
    seg.title = `${name}${k === "mop" && rooms.length ? `, the ${rooms.shift()}` : ""} · ${Math.round(a)}–${Math.round(b)} s`;
    seg.setAttribute("aria-label", seg.title);
    seg.dataset.skill = k;
    seg.innerHTML = `<span>${name}</span>`;
    seg.addEventListener("click", () => { if (video?.duration) video.currentTime = (a + 0.05) / total * video.duration; });
    bar.append(seg);
    count[k] = (count[k] ?? 0) + 1;
  });
  bar.append(head);
  for (const k of Object.keys(count)) {
    const li = document.createElement("li");
    li.style.setProperty("--c", SKILLS[k][1]);
    li.textContent = SKILLS[k][0] + (count[k] > 1 ? ` × ${count[k]}` : "");
    chips[k] = li;
    legend.append(li);
  }
  const at = () => {
    if (!video?.duration) return;
    const t = video.currentTime / video.duration * total, now = (segs.find(([, a, b]) => t >= a && t < b) ?? segs[segs.length - 1])[0];
    head.style.left = `${(100 * t / total).toFixed(2)}%`;
    box.classList.add("on");
    for (const k in chips) chips[k].classList.toggle("now", k === now);
  };
  video?.addEventListener("timeupdate", at);
  video?.addEventListener("seeked", at);
  box.append(bar, legend);
  return box;
}

// ---- the previews: a card's video plays while the card is on the screen and the dialog is closed
const onScreen = new Set();
function run(v, on) {
  if (on && !dialog.open) {
    if (!v.src) v.src = v.dataset.src;
    v.play().catch(() => {});   // (refused, as in a battery saver: the picture stays)
  } else v.pause();
}
const watch = new IntersectionObserver((es) => {
  for (const e of es) {
    const v = e.target.querySelector("video");
    if (!v) continue;
    if (e.isIntersecting) onScreen.add(v); else onScreen.delete(v);
    run(v, e.isIntersecting);
  }
}, { rootMargin: "120px 0px" });
const runAll = (on) => { for (const v of onScreen) run(v, on); };

function showTab(id) {
  if (!sets[id]) return;
  tab = id;
  const clips = shown = sets[id];
  for (const b of grid.children) {   // (the cards that go; the long-horizon block's stay watched)
    watch.unobserve(b);
    onScreen.delete(b.querySelector("video"));
  }
  const moving = !reduced && clips.some((c) => previews[c.id]);
  note.textContent = id === "top"
    ? `${clips.length} of ${manifest.count} clips, playing as previews · select one to open it in 3D`
    : `${clips.length} clips${moving ? ", playing as previews" : ""} · select one to open it in 3D`;
  grid.classList.toggle("few", clips.length <= 3);
  grid.replaceChildren(...clips.map((c, i) => card(c, i, clips)));
}

// ---- the dialog
function hasWebGL2() {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(gl);
  } catch { return false; }
}
// the viewer, made on the first open; null if this browser cannot draw it (the dialog then says so)
let viewerP = null;
function getViewer() {
  if (!viewerP) {
    if (!hasWebGL2()) {
      viewerP = Promise.resolve(null);
      loadingEl.hidden = false;
      loadingEl.textContent = "This 3D viewer needs WebGL 2, which this browser does not offer.";
      dialog.classList.add("no-gl");
    } else {
      loadingEl.hidden = false;
      loadingEl.textContent = "Loading the 3D viewer…";
      viewerP = import("./viewer3d.js").then((m) => (viewer = m.createViewer({ manifest, takeBytes }))).catch((err) => {
        console.error("viewer: the 3D viewer did not load", err);
        loadingEl.textContent = "The 3D viewer could not be loaded.";
        viewerP = null;   // (tried again on the next open)
        return null;
      });
    }
  }
  return viewerP;
}
function fill(c) {
  kindEl.textContent = c.kind;
  titleEl.textContent = c.title;
  countEl.textContent = `${at + 1} / ${clips.length}`;
}
async function openAt(i, from, list) {
  if (list) clips = list;
  at = (i + clips.length) % clips.length;
  const c = clips[at];
  if (from) opener = from;
  fill(c);
  if (!dialog.open) {
    document.documentElement.classList.add("vd-open");   // the page behind does not scroll
    runAll(false);   // (and its previews stand still: the viewer has the GPU)
    dialog.classList.toggle("fade", !reduced);
    dialog.showModal();
    dialog.focus({ preventScroll: true });   // (the dialog itself, not its first button: no ring on "previous" after a click)
  }
  const v = await getViewer();
  if (!v || !dialog.open || clips[at] !== c) return;
  return v.open(c);
}
const step = (d) => { if (dialog.open && clips.length) openAt(at + d); };
$("#vd-prev").addEventListener("click", () => step(-1));
$("#vd-next").addEventListener("click", () => step(1));
$("#vd-close").addEventListener("click", () => dialog.close());
dialog.addEventListener("close", () => {
  viewer?.stop();
  document.documentElement.classList.remove("vd-open");
  runAll(true);
  opener?.focus({ preventScroll: true });   // back to the card that opened the dialog
});
// the left and right keys step through the tab's clips (not while the timeline has the focus: they move it)
dialog.addEventListener("keydown", (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  if (e.target === scrubEl || e.target.closest?.("input, textarea, select")) return;
  e.preventDefault();
  step(e.key === "ArrowLeft" ? -1 : 1);
});
// a click on the backdrop closes the dialog (one that both starts and ends there: not a drag out of the stage)
const outside = (e) => { const r = dialog.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
let downOutside = false;
dialog.addEventListener("pointerdown", (e) => { downOutside = e.target === dialog && outside(e); });
dialog.addEventListener("click", (e) => { if (downOutside && e.target === dialog && outside(e)) dialog.close(); downOutside = false; });

// ---- for site.js (the tabs), the tests and tools/capture_viewer_thumbs.mjs
window.__resultsViewer = {
  get manifest() { return manifest; },
  hasTab: (id) => Boolean(sets[id]),
  showTab,
  open: (id, clipId) => {
    const own = id === "long" && longGrid;   // (the long-horizon clips have a block of their own, not a tab)
    if (!own && tab !== id) showTab(id);
    const list = sets[id] ?? [], i = list.findIndex((c) => c.id === clipId);
    if (i < 0) throw new Error(`Unknown clip ${id}/${clipId}`);
    return openAt(i, (own ? longGrid : grid).querySelectorAll(".vcard")[i], list);
  },
  close: () => dialog.close(),
  stats: () => ({ open: dialog.open, at, tab, ...(viewer?.stats() ?? { drawn: 0, running: false, renderers: 0 }) }),
  captureClip: async (id, clipId, frac = 0.45) => {
    await window.__resultsViewer.open(id, clipId);
    const v = await getViewer();
    if (!v) throw new Error("no 3D viewer");
    return v.capture(clips[at], frac);
  },
  // the cards' looping previews (tools/capture_viewer_previews.mjs): see previewStart and previewFrame in viewer3d.js
  previewStart: async (id, clipId) => {
    await window.__resultsViewer.open(id, clipId);
    const v = await getViewer();
    if (!v) throw new Error("no 3D viewer");
    return v.previewStart(clips[at]);
  },
  previewFrame: (...a) => viewer.previewFrame(...a),
};

Promise.all([
  fetch(MANIFEST_URL).then((r) => { if (!r.ok) throw new Error(`manifest: ${r.status}`); return r.json(); }),
  fetch(PREVIEWS_URL).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
]).then(([m, p]) => {
  manifest = m;
  previews = p;
  const all = Object.values(m.tabs).flatMap((t) => t.clips);
  manifest.count = all.length;
  sets = { top: HIGHLIGHTS.map((id) => all.find((c) => c.id === id)).filter(Boolean) };
  for (const [id, t] of Object.entries(m.tabs)) sets[id] = t.clips;
  // the long-horizon clips: two large cards in a block of their own under the reuse panel, not a tab of the grid
  if (longGrid && sets.long) longGrid.replaceChildren(...sets.long.map((c, i) => {
    const item = document.createElement("div"), b = card(c, i, sets.long, true), line = skillBar(c, b);
    item.className = "lh-item";
    item.append(b, ...(line ? [line] : []));
    return item;
  }));
  showTab(document.querySelector(".tabs [aria-selected='true']")?.dataset.set || "human");
}).catch((err) => {
  console.error("viewer: the list of clips did not load", err);
  note.textContent = "The clips could not be loaded.";
});
