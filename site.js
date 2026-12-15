// The project page's chrome and below-the-fold controls: the top navigation bar (mobile drawer and active section),
// the overview's tabs and its click-to-load video, the result tabs, the visual data's tabs and tiles, and the
// citation's Copy button.
// (The first screen's 3D scene is hero.js, the method section method.js, the results' 3D viewer viewer.js.)
(() => {
  const $ = (root, sel) => root.querySelector(sel);

  // ---- top navigation: mobile drawer and active section highlight
  const header = $(document, ".site-header");
  const menuBtn = $(document, ".menu-toggle");
  const mobileNav = $(document, "#mobile-nav");
  if (menuBtn && mobileNav) {
    const setOpen = (open) => {
      menuBtn.setAttribute("aria-expanded", String(open));
      menuBtn.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
      mobileNav.hidden = !open;
    };
    menuBtn.addEventListener("click", () => setOpen(menuBtn.getAttribute("aria-expanded") !== "true"));
    for (const a of mobileNav.querySelectorAll("a")) a.addEventListener("click", () => setOpen(false));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !mobileNav.hidden) { setOpen(false); menuBtn.focus(); }
    });
    document.addEventListener("click", (e) => {
      if (!mobileNav.hidden && !mobileNav.contains(e.target) && !header?.contains(e.target)) setOpen(false);
    });
    matchMedia("(min-width: 901px)").addEventListener("change", (e) => { if (e.matches) setOpen(false); });
  }

  const hero = $(document, "#top");
  const navLinks = [...document.querySelectorAll(".desktop-nav a[href^='#'], .mobile-nav a[href^='#']")];
  // #stack lives inside the sticky hero runway; jump to the runway's end where the docked layout is whole
  for (const a of navLinks) {
    if (a.hash !== "#stack" || !hero) continue;
    a.addEventListener("click", (e) => {
      e.preventDefault();
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      scrollTo({ top: hero.offsetTop + hero.offsetHeight - innerHeight, behavior: reduced ? "auto" : "smooth" });
    });
  }

  const navIds = [...new Set(navLinks.map((a) => a.hash.slice(1)).filter((id) => id && id !== "stack"))];
  const navSections = navIds.map((id) => document.getElementById(id)).filter(Boolean);
  if (navSections.length) {
    let raf = 0;
    const syncNav = () => {
      raf = 0;
      const navH = header ? header.getBoundingClientRect().height : 0;
      const probe = navH + Math.min(220, innerHeight * 0.28);
      const heroSpan = hero ? Math.max(1, hero.offsetHeight - innerHeight) : 1;
      let active = hero && (hero.classList.contains("docked") || (scrollY - hero.offsetTop) / heroSpan > 0.45) ? "stack" : "";
      if (scrollY + innerHeight >= document.documentElement.scrollHeight - 4) {
        active = navSections[navSections.length - 1].id;
      } else {
        for (const sec of navSections) {
          if (sec.getBoundingClientRect().top <= probe) active = sec.id;
        }
      }
      for (const a of navLinks) {
        if (active && a.hash === `#${active}`) a.setAttribute("aria-current", "location");
        else a.removeAttribute("aria-current");
      }
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(syncNav); };
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", onScroll, { passive: true });
    syncNav();
  }

  // ---- more results: every tab is a grid of clips (viewer.js, media/viewer/manifest.json). Until the list of clips has
  // loaded, viewer.js reads the selected tab from here when it has.
  const tabs = [...document.querySelectorAll(".tabs [data-set]")];
  function showSet(id) {
    for (const t of tabs) t.setAttribute("aria-selected", String(t.dataset.set === id));
    if (window.__resultsViewer?.hasTab(id)) window.__resultsViewer.showTab(id);
  }
  for (const t of tabs) t.addEventListener("click", () => showSet(t.dataset.set));
  showSet("top");

  // ---- visual data: two tabs (room groups), in each rows of five tiles (tools/build_ego_clips.py writes them). As in
  // HALO's Gallery a tile plays and grows where it is while the pointer rests on it or it has the keyboard focus; on a
  // touch screen a tap opens it and the next tap, on it or elsewhere, closes it. Only the open tile plays, and a video
  // is fetched when its tile first plays. Nothing pauses the open tile: it plays until it closes. With reduced motion
  // (or Data Saver) a tile still grows, but plays only on a click, a tap, Enter or Space. A tab switch, Escape, the tile
  // leaving the screen or the page being hidden close it.
  const ego = $(document, "#ego");
  if (ego) {
    // the scale of an open tile, and the least it shrinks to where the screen has less room; its distance from the
    // screen's edges; the pointer's pause (ms) before a tile opens
    const ZOOM = 2.6, LEAST = 2, EDGE = 10, INTENT = 80;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const lite = !!navigator.connection?.saveData;
    const egoTabs = [...ego.querySelectorAll(".ego-tabs [data-ego]")];
    const sets = [...ego.querySelectorAll(".ego-set")];
    const tiles = [...ego.querySelectorAll(".ego-gal > li")];
    const vid = (li) => li.querySelector("video");
    const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
    const shut = new WeakMap();
    let open = null, intent = 0, width = innerWidth, tapped = false;   // tapped: the last press was a finger's

    // how much it grows and from where. Its top stays below the first row's top (the tabs and the first row's label
    // stay clear) and all of it on the screen; it grows ZOOM times where that leaves room, else as much as fits there
    // but at least LEAST times (and then over the labels if it must), and never wider than its row. It keeps inside
    // its row's sides (the first column grows to the right, the last to the left) and grows toward the inside of its
    // tab's rows (the first row down, the last up)
    const place = (li) => {
      const r = li.getBoundingClientRect(), g = li.parentElement.getBoundingClientRect();
      const rows = [...li.closest(".ego-set").querySelectorAll(".ego-gal > li")].map((t) => t.getBoundingClientRect()).filter((b) => b.height);
      const top = Math.min(...rows.map((b) => b.top)), bottom = Math.max(...rows.map((b) => b.bottom));
      const viewTop = (header ? header.getBoundingClientRect().bottom : 0) + EDGE, viewBottom = innerHeight - EDGE;
      const room = (viewBottom - Math.max(top, viewTop)) / r.height;
      const z = Math.max(1, Math.min(ZOOM, g.width / r.width, Math.max(LEAST, room), (viewBottom - viewTop) / r.height));
      const dw = r.width * (z - 1), dh = r.height * (z - 1);
      let ox = 0.5, oy = 0;
      if (dw > 0.5) ox = clamp(0.5, (r.right + dw - g.right) / dw, (r.left - g.left) / dw);
      if (dh > 0.5) {
        const span = bottom - top - r.height, want = span > 1 ? (r.top - top) / span : 0;
        const lo = (r.bottom + dh - viewBottom) / dh;            // its bottom on the screen
        let hi = (r.top - Math.max(top, viewTop)) / dh;          // its top on the screen and not above the first row
        if (hi < lo) hi = (r.top - viewTop) / dh;                // not both: the screen
        oy = hi < lo ? hi : clamp(want, lo, hi);
        // it covers the tile; where the tile is partly off the screen, only the part on the screen
        oy = clamp(oy, Math.min(0, (r.top - viewTop) / dh), 1 + Math.max(0, (r.bottom - viewBottom) / dh));
      }
      li.style.setProperty("--z", z.toFixed(3));
      li.style.setProperty("--ox", `${(clamp(ox, 0, 1) * 100).toFixed(2)}%`);
      li.style.setProperty("--oy", `${(oy * 100).toFixed(2)}%`);
    };
    const busy = (li, on) => li.classList.toggle("is-loading", on);
    const play = (li) => {
      const v = vid(li);
      if (!v.getAttribute("src")) v.src = v.dataset.src;
      li.classList.remove("is-held");
      if (v.readyState < 3) busy(li, true);
      v.play().catch(() => { busy(li, false); if (open === li) li.classList.add("is-held"); });
    };
    const show = (li, start) => {
      clearTimeout(intent);
      if (open === li) return;
      if (open) hide(open);
      open = li;
      place(li);
      clearTimeout(shut.get(li));
      li.classList.remove("is-closing");
      li.classList.add("is-open");
      if (start) play(li); else li.classList.add("is-held");
    };
    const hide = (li) => {
      if (!li || open !== li) return;
      open = null;
      vid(li).pause();
      li.classList.remove("is-open", "is-held", "is-loading");
      li.classList.add("is-closing");
      shut.set(li, setTimeout(() => li.classList.remove("is-closing"), 500));
    };
    const auto = () => !reduced.matches && !lite;
    const toggle = (li) => { if (open !== li) show(li, true); else if (vid(li).paused) play(li); };   // it never pauses a playing tile

    for (const li of tiles) {
      const v = vid(li);
      v.addEventListener("playing", () => { li.classList.add("has-frame"); busy(li, false); });
      v.addEventListener("waiting", () => { if (!v.paused) busy(li, true); });
      for (const ev of ["pause", "error"]) v.addEventListener(ev, () => busy(li, false));
      li.addEventListener("pointerenter", (e) => {
        if (e.pointerType === "touch") return;
        clearTimeout(intent);
        intent = setTimeout(() => show(li, auto()), INTENT);
      });
      li.addEventListener("pointerleave", (e) => {
        if (e.pointerType === "touch") return;
        clearTimeout(intent);
        if (!li.matches(":focus-visible")) hide(li);
      });
      li.addEventListener("focus", () => { if (li.matches(":focus-visible")) show(li, auto()); });
      li.addEventListener("blur", () => { if (!li.matches(":hover")) hide(li); });
      // a tap, or a click before the pointer's pause has opened it: open and play. On the open tile a click starts it
      // if it is not playing, and a tap closes it (open, it covers its neighbours on a phone)
      li.addEventListener("click", () => { if (open === li && tapped) hide(li); else toggle(li); });
      li.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(li); }
        else if (e.key === "Escape" && open === li) hide(li);
      });
    }
    // a tap (or a click) anywhere else closes the open tile
    document.addEventListener("pointerdown", (e) => {
      tapped = e.pointerType === "touch";
      if (open && !open.contains(e.target)) hide(open);
    });
    document.addEventListener("visibilitychange", () => { if (document.hidden) hide(open); });
    const seen = new IntersectionObserver((es) => { for (const e of es) if (!e.isIntersecting && e.target === open) hide(open); });
    for (const li of tiles) seen.observe(li);
    // (a phone's bar coming and going changes the height, not the width: the open tile stays where it is then)
    addEventListener("resize", () => { if (innerWidth !== width) { width = innerWidth; if (open) place(open); } }, { passive: true });
    for (const t of egoTabs) t.addEventListener("click", () => {
      hide(open);
      for (const b of egoTabs) b.setAttribute("aria-pressed", String(b === t));
      for (const s of sets) s.hidden = s.dataset.ego !== t.dataset.ego;
    });
  }

  // ---- the overview's two tabs, Video (first) and Abstract: a click, or the arrow keys, Home and End on the focused
  // tab, show its panel and hide the other. A link to #video or #abstract (the header's Video, the title's Video
  // button, an address) opens its tab before the page jumps there. Leaving Video pauses the player, if it plays: the
  // embed takes commands by postMessage (enablejsapi=1), so it keeps its place for when the visitor comes back
  const ovTabs = [...document.querySelectorAll(".ov-tabs [role=tab]")];
  const showOv = (tab, focus) => {
    for (const t of ovTabs) {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(t.getAttribute("aria-controls"));
      if (!on && !panel.hidden) panel.querySelector(".ytv-frame")?.contentWindow?.postMessage(
        JSON.stringify({ event: "command", func: "pauseVideo", args: [] }), "https://www.youtube-nocookie.com");
      panel.hidden = !on;
    }
    if (focus) tab.focus();
  };
  const ovTabFor = (hash) => ovTabs.find((t) => `#${t.getAttribute("aria-controls")}` === hash);
  if (ovTabs.length) {
    showOv(ovTabFor(location.hash) || ovTabs[0]);
    for (const t of ovTabs) {
      t.addEventListener("click", () => showOv(t));
      t.addEventListener("keydown", (e) => {
        const i = ovTabs.indexOf(t), n = ovTabs.length;
        const j = { ArrowRight: i + 1, ArrowLeft: i - 1 + n, Home: 0, End: n - 1 }[e.key];
        if (j === undefined) return;
        e.preventDefault();
        showOv(ovTabs[j % n], true);
      });
    }
    for (const a of document.querySelectorAll("a[href='#video'], a[href='#abstract']")) a.addEventListener("click", () => showOv(ovTabFor(a.hash)));
    addEventListener("hashchange", () => { const t = ovTabFor(location.hash); if (t) showOv(t); });
  }

  // ---- the Video tab: the still is a link to YouTube; a click puts YouTube's player in its place, so nothing is
  // fetched from YouTube before. A click with a modifier key (a new tab, a new window) still follows the link
  const face = $(document, ".ytv-face");
  if (face) face.addEventListener("click", (e) => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const f = document.createElement("iframe");
    f.className = "ytv-frame";
    f.src = face.dataset.embed;
    f.title = "InterHarness — overview video";
    f.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
    f.allowFullscreen = true;
    f.referrerPolicy = "strict-origin-when-cross-origin";
    face.replaceWith(f);
    f.focus();   // the keyboard stays where it was
  });

  // ---- the citation's Copy button
  const copy = $(document, ".cite .copy");
  if (copy) copy.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText($(document, "#bibtex").textContent); copy.textContent = "Copied"; }
    catch (e) { copy.textContent = "Select and copy"; }
    setTimeout(() => { copy.textContent = "Copy"; }, 1800);
  });
})();
