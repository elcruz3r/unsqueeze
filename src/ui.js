// Unsqueeze UI layer: micro-interactions on top of app.js. App logic stays in app.js;
// this file only adds motion and the liquid-glass strength slider. Everything degrades
// gracefully: no GSAP/Lenis -> CSS only; prefers-reduced-motion -> no smooth scroll, no reveals.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const G = window.gsap, ST = window.ScrollTrigger;
  const motion = !!G && !reduce;
  if (G && ST) G.registerPlugin(ST);
  document.documentElement.classList.add("ui-js");
  if (motion) document.documentElement.classList.add("ui-motion");

  /* ---------- smooth scroll (Lenis) ---------- */
  let lenis = null;
  if (!reduce && window.Lenis) {
    lenis = new Lenis({ lerp: 0.11, wheelMultiplier: 1, smoothWheel: true });
    if (G) { G.ticker.add((t) => lenis.raf(t * 1000)); G.ticker.lagSmoothing(0); if (ST) lenis.on("scroll", ST.update); }
    else { const loop = (t) => { lenis.raf(t); requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
    // app.js scrolls to results with scrollIntoView({behavior:"smooth"}); route it through Lenis
    const native = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (o) {
      if (lenis && o && typeof o === "object" && o.behavior === "smooth") return lenis.scrollTo(this, { offset: -96, duration: 1.1 });
      return native.call(this, o);
    };
    // modal: freeze page scroll while open
    const modal = $("#modal");
    if (modal) new MutationObserver(() => (modal.hidden ? lenis.start() : lenis.stop())).observe(modal, { attributes: true, attributeFilter: ["hidden"] });
  }
  // anchor links: smooth scroll, and open the settings panel when it is the target
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute("href").slice(1), el = id ? document.getElementById(id) : document.body;
    if (!el) return;
    e.preventDefault();
    if (el.tagName === "DETAILS" && !el.open) openAdv(true);
    if (lenis) lenis.scrollTo(id === "top" ? 0 : el, { offset: -96, duration: 1.2 });
    else (id === "top" ? window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" }) : el.scrollIntoView({ behavior: reduce ? "auto" : "smooth" }));
  });

  /* ---------- nav + scroll progress ---------- */
  const navbar = $(".navbar"), bar = document.createElement("div");
  bar.className = "progress"; bar.setAttribute("aria-hidden", "true"); document.body.appendChild(bar);
  const onScroll = () => {
    const y = window.scrollY, max = document.documentElement.scrollHeight - innerHeight;
    if (navbar) navbar.classList.toggle("scrolled", y > 12);
    bar.style.transform = "scaleX(" + (max > 0 ? Math.min(1, y / max) : 0).toFixed(4) + ")";
  };
  if (lenis) lenis.on("scroll", onScroll); else addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* ---------- reveal on scroll ---------- */
  if (motion && ST) {
    const els = $$(".sec .sh, .steps > li, .privacy, .advsec .adv, .faq > article, .foot .wrap > *");
    G.set(els, { autoAlpha: 0, y: 28 });
    ST.batch(els, {
      start: "top 90%",
      once: true,
      onEnter: (b) => G.to(b, { autoAlpha: 1, y: 0, duration: 0.8, ease: "power3.out", stagger: 0.08, overwrite: true }),
    });
    // hero: copy blocks + drop card (CSS entrance is switched off under .ui-motion)
    G.from(".hcopy > *", { opacity: 0, y: 26, filter: "blur(8px)", duration: 1, ease: "expo.out", stagger: 0.08, delay: 0.05, clearProps: "filter,transform,opacity" });
    G.from(".trust li", { opacity: 0, x: -10, duration: 0.6, ease: "power2.out", stagger: 0.07, delay: 0.35 });
  }

  /* ---------- drop zone: spotlight, tilt, drop burst ---------- */
  const drop = $("#drop"), dropwrap = $(".dropwrap");
  if (drop) {
    drop.addEventListener("pointermove", (e) => {
      const r = drop.getBoundingClientRect();
      drop.style.setProperty("--mx", ((e.clientX - r.left) / r.width) * 100 + "%");
      drop.style.setProperty("--my", ((e.clientY - r.top) / r.height) * 100 + "%");
    });
    if (motion && fine && dropwrap) {
      const rx = G.quickTo(dropwrap, "rotationX", { duration: 0.6, ease: "power3.out" });
      const ry = G.quickTo(dropwrap, "rotationY", { duration: 0.6, ease: "power3.out" });
      G.set(dropwrap, { transformPerspective: 1100 });
      drop.addEventListener("pointermove", (e) => {
        const r = drop.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
        rx(-y * 5); ry(x * 6);
      });
      drop.addEventListener("pointerleave", () => { rx(0); ry(0); });
    }
    const burst = (x, y) => {
      const r = drop.getBoundingClientRect(), b = document.createElement("span");
      b.className = "burst"; b.style.left = x - r.left + "px"; b.style.top = y - r.top + "px";
      drop.appendChild(b); b.addEventListener("animationend", () => b.remove());
      const ico = $(".ico", drop);
      if (motion && ico) G.fromTo(ico, { scale: 0.82, rotate: -8 }, { scale: 1, rotate: 0, duration: 0.9, ease: "elastic.out(1, 0.45)" });
    };
    document.addEventListener("drop", (e) => { const r = drop.getBoundingClientRect(); burst(e.clientX || r.left + r.width / 2, e.clientY || r.top + r.height / 2); });
    $("#pick") && $("#pick").addEventListener("change", () => { const r = drop.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2); });
  }

  /* ---------- magnetic buttons (fine pointers only) ---------- */
  if (motion && fine) {
    $$(".chip, #install, .links a, .brand").forEach((el) => {
      const qx = G.quickTo(el, "x", { duration: 0.5, ease: "power3.out" }), qy = G.quickTo(el, "y", { duration: 0.5, ease: "power3.out" });
      el.addEventListener("pointermove", (e) => { const r = el.getBoundingClientRect(); qx((e.clientX - r.left - r.width / 2) * 0.22); qy((e.clientY - r.top - r.height / 2) * 0.3); });
      el.addEventListener("pointerleave", () => { G.to(el, { x: 0, y: 0, duration: 0.8, ease: "elastic.out(1, 0.4)" }); });
    });
  }

  /* ---------- card spotlight (cursor-follow glow) ---------- */
  if (fine) document.addEventListener("pointermove", (e) => {
    const c = e.target.closest && e.target.closest(".steps > li, .faq > article, .panel, #list > li, .read > div");
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty("--mx", e.clientX - r.left + "px");
    c.style.setProperty("--my", e.clientY - r.top + "px");
  }, { passive: true });

  /* ---------- advanced panel: animated open / close ---------- */
  const adv = $("#adv"), body = adv && $(".grid2", adv);
  function openAdv(open) {
    if (!adv || !body) return;
    if (!motion) { adv.open = open; return; }
    if (open) {
      adv.open = true;
      G.fromTo(body, { height: 0, opacity: 0 }, { height: "auto", opacity: 1, duration: 0.6, ease: "expo.out", clearProps: "height,opacity" });
      G.from($$(".panel", body), { y: 18, opacity: 0, duration: 0.6, ease: "power3.out", stagger: 0.07, clearProps: "transform,opacity" });
    } else {
      G.to(body, { height: 0, opacity: 0, duration: 0.4, ease: "power3.inOut", onComplete: () => { adv.open = false; G.set(body, { clearProps: "height,opacity" }); } });
    }
  }
  if (adv) $("summary", adv).addEventListener("click", (e) => { if (!motion) return; e.preventDefault(); openAdv(!adv.open); });
  // pulse the mode hint whenever settings change
  const hint = $("#advHint");
  if (hint && motion) new MutationObserver(() => G.fromTo(hint, { scale: 0.92 }, { scale: 1, duration: 0.6, ease: "elastic.out(1, 0.5)" })).observe(hint, { childList: true, characterData: true, subtree: true });

  /* ---------- results section appears ---------- */
  const results = $("#results");
  if (results && motion) new MutationObserver(() => { if (!results.hidden) G.fromTo(".rbox", { y: 24, opacity: 0, scale: 0.98 }, { y: 0, opacity: 1, scale: 1, duration: 0.7, ease: "expo.out", clearProps: "all" }); })
    .observe(results, { attributes: true, attributeFilter: ["hidden"] });

  /* ---------- modal spring ---------- */
  const modal = $("#modal");
  if (modal && motion) new MutationObserver(() => {
    if (modal.hidden) return;
    G.fromTo(modal, { backgroundColor: "rgba(26,15,6,0)" }, { backgroundColor: "rgba(26,15,6,.45)", duration: 0.35, ease: "power1.out", clearProps: "backgroundColor" });
    G.fromTo($(".card", modal), { y: 30, scale: 0.94, opacity: 0 }, { y: 0, scale: 1, opacity: 1, duration: 0.7, ease: "back.out(1.6)", clearProps: "all" });
  }).observe(modal, { attributes: true, attributeFilter: ["hidden"] });

  /* ---------- liquid-glass strength slider ---------- */
  const seg = $("#strength");
  if (seg) liquidSeg(seg);

  // haptic tick: only for real finger touches after a user gesture (Android; iOS ignores vibrate)
  const buzz = (e, ms) => {
    if (e.pointerType !== "touch" || !navigator.vibrate) return;
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    try { navigator.vibrate(ms); } catch (_) {}
  };
  function liquidSeg(seg) {
    const btns = $$("button", seg);
    if (btns.length < 2) return;
    seg.classList.add("lq");
    const thumb = document.createElement("span"), lens = document.createElement("span");
    thumb.className = "lq-thumb"; lens.className = "lq-lens"; thumb.setAttribute("aria-hidden", "true");
    thumb.appendChild(lens); seg.insertBefore(thumb, seg.firstChild);
    // Chromium can refract the backdrop through an SVG displacement map
    const chromium = !!(navigator.userAgentData && navigator.userAgentData.brands.some((b) => /Chromium/.test(b.brand)));
    const refract = chromium && !reduce;
    if (refract) seg.classList.add("refract");

    const geom = () => btns.map((b) => ({ x: b.offsetLeft, w: b.offsetWidth }));
    const activeIdx = () => Math.max(0, btns.findIndex((b) => b.getAttribute("aria-pressed") === "true"));
    let g = geom(), cur = activeIdx(), x = g[cur].x, dragging = false, startX = 0, startThumb = 0, moved = false, lastX = 0, lastT = 0, vel = 0, suppress = false, pid = null;

    const place = (px, w, instant) => {
      seg.classList.toggle("instant", !!instant);
      thumb.style.setProperty("--tx", px + "px");
      thumb.style.setProperty("--tw", w + "px");
    };
    const nearest = (px) => { let best = 0, d = Infinity; g.forEach((b, n) => { const dd = Math.abs(b.x - px); if (dd < d) { d = dd; best = n; } }); return best; };
    const hot = (n) => btns.forEach((b, k) => b.classList.toggle("hot", k === n));
    const sync = (instant) => { g = geom(); cur = activeIdx(); x = g[cur].x; place(x, g[cur].w, instant); hot(-1); };
    sync(true);
    requestAnimationFrame(() => seg.classList.remove("instant"));
    new ResizeObserver(() => sync(true)).observe(seg);
    // the app updates aria-pressed (also when Pro gating refuses) -> follow it
    new MutationObserver(() => { if (!dragging) sync(false); }).observe(seg, { attributes: true, subtree: true, attributeFilter: ["aria-pressed"] });

    seg.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      g = geom(); dragging = true; moved = false; pid = e.pointerId;
      startX = e.clientX; lastX = e.clientX; lastT = performance.now(); vel = 0;
      // grabbing anywhere: thumb jumps under the finger like iOS, but only once the finger moves
      startThumb = x;
      try { seg.setPointerCapture(pid); } catch (_) {}
      seg.classList.add("drag");
      if (refract) lensFilter(thumb.offsetWidth + LENS_X * 2, thumb.offsetHeight + LENS_Y * 2);
      buzz(e, 6);
    });
    seg.addEventListener("pointermove", (e) => {
      if (!dragging || e.pointerId !== pid) return;
      const dx = e.clientX - startX;
      if (!moved && Math.abs(dx) < 4) return;
      if (!moved) {
        moved = true;
        // if the press started on another segment, centre the thumb under the finger first
        const r = seg.getBoundingClientRect();
        startThumb = Math.min(Math.max(e.clientX - r.left - g[cur].w / 2, g[0].x), g[g.length - 1].x) - dx;
      }
      const min = g[0].x, max = g[g.length - 1].x;
      let px = startThumb + dx;
      // rubber band past the ends
      if (px < min) px = min - Math.pow(min - px, 0.7);
      if (px > max) px = max + Math.pow(px - max, 0.7);
      const now = performance.now();
      vel = (e.clientX - lastX) / Math.max(1, now - lastT); lastX = e.clientX; lastT = now;
      x = px;
      const n = nearest(px);
      place(px, g[n].w, true);
      if (n !== seg._hot) { seg._hot = n; hot(n); buzz(e, 4); }
    });
    const end = (e) => {
      if (!dragging || (e && e.pointerId !== pid)) return;
      dragging = false; seg._hot = -1;
      seg.classList.remove("drag", "instant");
      try { seg.releasePointerCapture(pid); } catch (_) {}
      if (moved) {
        const n = nearest(x);
        suppress = true; // swallow the native click that follows this drag
        setTimeout(() => { suppress = false; }, 400);
        if (n !== cur) btns[n].click(); // app.js handles it (Pro gating, settings, redraw)
        sync(false);
      } else {
        // a tap: the native click on the button does the work; thumb follows via MutationObserver
        setTimeout(() => sync(false), 0);
      }
    };
    seg.addEventListener("pointerup", end);
    seg.addEventListener("pointercancel", end);
    seg.addEventListener("lostpointercapture", end);
    seg.addEventListener("click", (e) => { if (suppress && e.isTrusted) { e.stopPropagation(); e.preventDefault(); suppress = false; } }, true);
    // keyboard: arrows move between segments
    seg.addEventListener("keydown", (e) => {
      const k = btns.indexOf(document.activeElement);
      if (k < 0 || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      e.preventDefault();
      const n = Math.min(btns.length - 1, Math.max(0, k + (e.key === "ArrowRight" ? 1 : -1)));
      btns[n].focus(); btns[n].click();
    });
  }

  // Real magnifier: an SVG displacement map applied to the lens backdrop (Chromium only).
  // Centre: uniform magnification around the lens centre (content stays anchored, only enlarged).
  // Rim: extra inward sampling, so the edge bends the content like the curved side of a glass pill.
  const LENS_X = 10, LENS_Y = 7, MAG = 1.2, RIM = 10, RIM_PULL = 8;
  let lensKey = "", lensSvg = null;
  function lensFilter(w, h) {
    w = Math.round(w); h = Math.round(h);
    const key = w + "x" + h;
    if (key === lensKey) return;
    lensKey = key;
    const cx = w / 2, cy = h / 2, r = h / 2;
    const maxOff = Math.max(cx, cy) * (1 - 1 / MAG) + RIM_PULL;
    const S = Math.ceil(maxOff * 2 + 2); // displacement scale (px) covering +-maxOff
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d"), img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const px = x + 0.5, py = y + 0.5;
      // magnification: sample closer to the centre
      let dx = -(px - cx) * (1 - 1 / MAG), dy = -(py - cy) * (1 - 1 / MAG);
      // distance to the pill outline and its outward normal
      const qx = Math.min(Math.max(px, r), w - r), vx = px - qx, vy = py - cy, dist = Math.hypot(vx, vy);
      const inside = r - dist; // 0 at the rim, r on the centre line
      if (inside > 0 && inside < RIM && dist > 0) {
        const k = Math.pow(1 - inside / RIM, 2);
        dx -= (vx / dist) * RIM_PULL * k; dy -= (vy / dist) * RIM_PULL * k;
      }
      const i = (y * w + x) * 4;
      img.data[i] = Math.round(Math.min(255, Math.max(0, 128 + (dx / S) * 255)));
      img.data[i + 1] = Math.round(Math.min(255, Math.max(0, 128 + (dy / S) * 255)));
      img.data[i + 2] = 128; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    if (!lensSvg) {
      lensSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      lensSvg.setAttribute("width", "0"); lensSvg.setAttribute("height", "0"); lensSvg.setAttribute("aria-hidden", "true");
      lensSvg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
      document.body.appendChild(lensSvg);
    }
    lensSvg.innerHTML = '<filter id="lq-refract" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x="0" y="0" width="' + w + '" height="' + h + '" color-interpolation-filters="sRGB">' +
      '<feImage href="' + c.toDataURL() + '" x="0" y="0" width="' + w + '" height="' + h + '" preserveAspectRatio="none" result="map"/>' +
      '<feDisplacementMap in="SourceGraphic" in2="map" scale="' + S + '" xChannelSelector="R" yChannelSelector="G"/></filter>';
  }
})();
