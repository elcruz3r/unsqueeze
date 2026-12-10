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
  // At rest: a soft pill behind the selected label. Touched: a glass lens on top that shows a
  // magnified, vector-sharp copy of the scene under it (track, labels, panel), locked to the same
  // coordinates and scaled around the lens centre, so text never doubles and stays crisp on any
  // screen density. An SVG displacement filter then eases the magnification back to 1x at the rim,
  // so the view inside joins the labels outside seamlessly, with the compressed edge of real glass.
  const seg = $("#strength");
  // haptic tick: only for real finger touches after a user gesture (Android; iOS ignores vibrate)
  const buzz = (e, ms) => {
    if (!e || e.pointerType !== "touch" || !navigator.vibrate) return;
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    try { navigator.vibrate(ms); } catch (_) {}
  };
  const MAG = 1.22, EDGE = 3; // centre magnification; how quickly it eases out towards the rim
  let lensKey = "", lensSvg = null;
  if (seg) liquidSeg(seg);

  function liquidSeg(seg) {
    const btns = $$("button", seg);
    if (btns.length < 2) return;
    seg.classList.add("lq");
    seg.style.setProperty("--mag", MAG);
    const mk = (cls, parent) => { const el = document.createElement("span"); el.className = cls; if (parent) parent.appendChild(el); return el; };
    const thumb = mk("lq-thumb"); thumb.setAttribute("aria-hidden", "true");
    mk("lq-pill", thumb);
    const lens = mk("lq-lens", thumb), glass = mk("lq-glass", lens), scene = mk("lq-scene", glass), track = mk("lq-track", scene);
    const copies = btns.map((b) => { const c = mk("lq-label", scene); c.textContent = b.textContent; return c; });
    mk("lq-shine", lens);
    seg.insertBefore(thumb, seg.firstChild);
    // Safari is unreliable with feImage filters on HTML: it keeps the plain (still sharp) magnifier
    const ua = navigator.userAgent, canFilter = !reduce && (/Chrome|Chromium|Edg|Firefox/.test(ua) || !!navigator.userAgentData);
    if (canFilter) seg.classList.add("refract");

    let g = [], cur = 0, x = 0, dragging = false, moved = false, startX = 0, startThumb = 0, pid = null, n0 = 0, suppress = false;
    const geom = () => btns.map((b) => ({ x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight }));
    const activeIdx = () => Math.max(0, btns.findIndex((b) => b.getAttribute("aria-pressed") === "true"));
    const setTx = (px, instant) => { seg.classList.toggle("instant", !!instant); seg.style.setProperty("--tx", px + "px"); };
    const nearest = (px) => { let best = 0, d = Infinity; g.forEach((b, n) => { const dd = Math.abs(b.x - px); if (dd < d) { d = dd; best = n; } }); return best; };
    const indexAt = (clientX) => {
      const r = seg.getBoundingClientRect(), px = clientX - r.left - seg.clientLeft;
      const n = g.findIndex((b) => px >= b.x && px < b.x + b.w);
      return n < 0 ? nearest(px - g[0].w / 2) : n;
    };
    const hot = (n) => { btns.forEach((b, k) => b.classList.toggle("hot", k === n)); copies.forEach((c, k) => c.classList.toggle("hot", k === n)); };

    // copy the look of the real scene into the lens (colours, font, positions)
    function layout() {
      g = geom();
      const cs = getComputedStyle(seg), bcs = getComputedStyle(btns[0]);
      let el = seg.parentElement, bg = "";
      while (el && el !== document.documentElement) {
        const c = getComputedStyle(el).backgroundColor;
        if (c && c !== "rgba(0, 0, 0, 0)" && c !== "transparent") { bg = c; break; }
        el = el.parentElement;
      }
      if (!bg) bg = getComputedStyle(document.body).backgroundColor;
      seg.style.setProperty("--bl", seg.clientLeft + "px");
      seg.style.setProperty("--bt", seg.clientTop + "px");
      seg.style.setProperty("--tw", g[0].w + "px");
      seg.style.setProperty("--th", g[0].h + "px");
      seg.style.setProperty("--ty", g[0].y + "px");
      const lw = g[0].w + 20, lh = g[0].h + 14; // lens = thumb grown by inset -7px -10px
      const px = Math.ceil((MAG - 1) * lw / 2) + 3, py = Math.ceil((MAG - 1) * lh / 2) + 3;
      seg.style.setProperty("--px", px + "px"); seg.style.setProperty("--py", py + "px");
      if (canFilter) lensFilter(lw, lh, px, py);
      Object.assign(scene.style, { width: seg.offsetWidth + "px", height: seg.offsetHeight + "px", background: bg, boxShadow: "0 0 0 400px " + bg });
      Object.assign(track.style, {
        width: seg.offsetWidth + "px", height: seg.offsetHeight + "px",
        backgroundColor: cs.backgroundColor, backgroundImage: cs.backgroundImage,
        border: cs.borderTopWidth + " solid " + cs.borderTopColor, borderRadius: cs.borderTopLeftRadius, boxShadow: cs.boxShadow,
      });
      copies.forEach((c, k) => Object.assign(c.style, {
        left: seg.clientLeft + g[k].x + "px", top: seg.clientTop + g[k].y + "px", width: g[k].w + "px", height: g[k].h + "px",
        font: bcs.font, letterSpacing: bcs.letterSpacing,
      }));
    }
    const sync = (instant) => { layout(); cur = activeIdx(); x = g[cur].x; setTx(x, instant); hot(-1); };
    sync(true);
    requestAnimationFrame(() => requestAnimationFrame(() => seg.classList.remove("instant")));
    new ResizeObserver(() => { if (!dragging) sync(true); }).observe(seg);
    // follow the app (also when Pro gating refuses a choice)
    new MutationObserver(() => { if (!dragging) sync(false); }).observe(seg, { attributes: true, subtree: true, attributeFilter: ["aria-pressed"] });

    seg.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      layout();
      dragging = true; moved = false; pid = e.pointerId; startX = e.clientX;
      n0 = indexAt(e.clientX);
      // press on any option: the lens lifts right there (glides over if it is another option)
      x = g[n0].x; startThumb = x; setTx(x, false); hot(n0);
      seg.classList.add("drag");
      try { seg.setPointerCapture(pid); } catch (_) {}
      buzz(e, 6);
    });
    seg.addEventListener("pointermove", (e) => {
      if (!dragging || e.pointerId !== pid) return;
      const dx = e.clientX - startX;
      if (!moved && Math.abs(dx) < 5) return;
      moved = true;
      const min = g[0].x, max = g[g.length - 1].x;
      let px = startThumb + dx;
      if (px < min) px = min - Math.pow(min - px, 0.7); // rubber band
      if (px > max) px = max + Math.pow(px - max, 0.7);
      x = px; setTx(px, true);
      const n = nearest(px);
      if (n !== seg._hot) { seg._hot = n; hot(n); buzz(e, 4); }
    });
    const end = (e) => {
      if (!dragging || (e && e.pointerId !== undefined && e.pointerId !== pid)) return;
      dragging = false; seg._hot = -1;
      try { seg.releasePointerCapture(pid); } catch (_) {}
      const n = moved ? nearest(x) : n0;
      // we decide the choice ourselves; swallow the browser's own click that follows
      suppress = true; setTimeout(() => { suppress = false; }, 450);
      seg.classList.remove("drag");
      if (n !== activeIdx()) btns[n].click(); // app.js: Pro gating, settings, redraw
      sync(false);
    };
    seg.addEventListener("pointerup", end);
    seg.addEventListener("pointercancel", end);
    seg.addEventListener("lostpointercapture", end);
    seg.addEventListener("click", (e) => { if (suppress && e.isTrusted) { e.stopPropagation(); e.preventDefault(); } }, true);
    seg.addEventListener("contextmenu", (e) => e.preventDefault()); // long-press menu on touch
    seg.addEventListener("keydown", (e) => {
      const k = btns.indexOf(document.activeElement);
      if (k < 0 || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      e.preventDefault();
      const n = Math.min(btns.length - 1, Math.max(0, k + (e.key === "ArrowRight" ? 1 : -1)));
      btns[n].focus(); btns[n].click();
    });
  }

  // Lens profile: the glass layer is the lens plus a margin (px, py) of the magnified scene.
  // For a lens point at offset v from the centre (half size H), sample the scaled scene at
  // v + (MAG-1)*H*sign(v)*|v/H|^EDGE: no shift in the middle (pure MAG), and at the rim exactly the
  // spot that lines up with the unmagnified label outside. Built per lens size, cached.
  function lensFilter(lw, lh, px, py) {
    const key = [lw, lh, px, py].join("x");
    if (key === lensKey) return;
    lensKey = key;
    const gw = lw + px * 2, gh = lh + py * 2, cx = gw / 2, cy = gh / 2, hx = lw / 2, hy = lh / 2;
    const S = Math.ceil(Math.max(hx, hy) * (MAG - 1) * 2) + 4;
    const c = document.createElement("canvas");
    c.width = gw; c.height = gh;
    const ctx = c.getContext("2d"), img = ctx.createImageData(gw, gh);
    const prof = (v, h) => { const u = Math.max(-1, Math.min(1, v / h)); return (MAG - 1) * h * Math.sign(u) * Math.pow(Math.abs(u), EDGE); };
    for (let y = 0; y < gh; y++) {
      const dy = prof(y + 0.5 - cy, hy);
      for (let x = 0; x < gw; x++) {
        const dx = prof(x + 0.5 - cx, hx), i = (y * gw + x) * 4;
        img.data[i] = Math.round(128 + (dx / S) * 255);
        img.data[i + 1] = Math.round(128 + (dy / S) * 255);
        img.data[i + 2] = 128; img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    if (!lensSvg) {
      lensSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      lensSvg.setAttribute("aria-hidden", "true");
      lensSvg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
      document.body.appendChild(lensSvg);
    }
    lensSvg.innerHTML = '<filter id="lq-mag" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x="0" y="0" width="' + gw + '" height="' + gh + '" color-interpolation-filters="sRGB">' +
      '<feImage href="' + c.toDataURL() + '" x="0" y="0" width="' + gw + '" height="' + gh + '" preserveAspectRatio="none" result="map"/>' +
      '<feDisplacementMap in="SourceGraphic" in2="map" scale="' + S + '" xChannelSelector="R" yChannelSelector="G"/></filter>';
  }
})();
