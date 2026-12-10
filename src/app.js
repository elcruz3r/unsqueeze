{
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const fmtSize = (b) => b >= 1073741824 ? (b / 1073741824).toFixed(2) + " GB" : b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB";
  const fmtDur = (s) => Math.floor(s / 60) + ":" + String(Math.round(s % 60)).padStart(2, "0");
  const CODEC = { avc1: "H.264", avc3: "H.264", hvc1: "HEVC", hev1: "HEVC", vp09: "VP9", av01: "AV1" };
  const MODES = [
    { id: "auto", name: "Otomatis", desc: "Disarankan. Cara terbaik dipilih untuk tiap video.", feat: null },
    { id: "tail", name: "Standar", desc: "Frame, durasi dan fps tidak berubah sama sekali. Video harus punya suara.", feat: null },
    { id: "classic", name: "Cadangan", desc: "Untuk video tanpa suara. Menambah sampel bayangan, jadi Windows akan menampilkan fps sangat tinggi; itu normal.", feat: "mode_alt" },
    { id: "fps", name: "120 FPS", desc: "Untuk video 120 fps yang patah-patah setelah diupload. Masih uji coba.", feat: "mode_fps" },
  ];
  const DEF = { mode: "auto", mult: 10, auto: true, compat: true, keepMeta: true, v: 4 };
  let S = { ...DEF }, items = [], sel = -1, dl = null, dlChecked = false, busy = false;
  try { const v = JSON.parse(localStorage.getItem("ttp_settings") || "null"); if (v && v.v === 4) S = { ...DEF, ...v }; else if (v && v.v === 3) S = { ...DEF, ...v, keepMeta: true, v: 4 }; } catch (e) {}
  const persist = () => { try { localStorage.setItem("ttp_settings", JSON.stringify(S)); } catch (e) {} };
  const sample = { name: "contoh_video.mp4", info: { codec: "avc1", w: 1080, h: 1920, fps: 60, secs: 15, mbps: 20, hdr: "SDR", size: 37748736, frames: 900, vfr: false, audio: "mp4a" } };

  function tips(i) {
    const t = [];
    if (i.hdr !== "SDR") t.push("Video ini " + i.hdr + ". Warnanya bisa pudar di TikTok; export ulang dalam SDR.");
    if (i.vfr) t.push("Frame rate berubah-ubah (khas rekaman HP). Export ulang dengan frame rate konstan supaya lebih mulus.");
    if (!CODEC[i.codec]) t.push("Format " + i.codec + " jarang didukung TikTok. Export ulang ke H.264.");
    if (S.mode === "fps") t.push("Mode 120 FPS: file ini hanya tampil benar setelah diupload ke TikTok; di pemutar PC bisa terlihat lambat.");
    if (i.size > 104857600) t.push("File besar (" + fmtSize(i.size) + "). Kalau patah-patah setelah diposting, export ulang dengan bitrate lebih rendah.");
    return t;
  }

  // ---- results list ----
  function render() {
    $("#results").hidden = !items.length;
    $("#list").innerHTML = items.map((it, k) => {
      const dot = it.state === "done" || it.state === "saved" ? "ok" : it.state === "error" ? "bad" : it.state === "work" ? "work" : "";
      const st = it.state === "read" ? "Membaca…" : it.state === "work" ? "Menyiapkan…" : it.state === "error" ? it.err : it.state === "saved" ? "Tersimpan sebagai " + it.out : it.state === "done" ? "Siap disimpan" : "";
      const meta = it.info ? " · " + (CODEC[it.info.codec] || it.info.codec) + " " + it.info.w + "×" + it.info.h + " " + Math.round(it.info.fps) + " fps" : "";
      const note = it.engine === "classic" && it.state !== "error" ? ["Dipakai cara cadangan (video tanpa suara AAC). Di Windows, fps akan tampil sangat tinggi; itu normal."] : [];
      const tp = (it.info ? tips(it.info) : []).concat(note);
      const btn = it.blob ? '<button class="go" data-save="' + k + '">' + (it.state === "saved" ? "Simpan lagi" : "Simpan") + "</button>" : "";
      const cls = (it._seen ? "" : "new") + (it._st !== undefined && it._st !== dot ? " chg" : "");
      it._seen = true; it._st = dot;
      return '<li data-k="' + k + '"' + (cls.trim() ? ' class="' + cls.trim() + '"' : "") + '><span class="dot ' + dot + '"></span><div><div class="rn">' + esc(it.name) + '</div><div class="rs ' + (dot === "ok" ? "ok" : dot === "bad" ? "bad" : "") + '">' + esc(st) + '<span style="color:var(--mute)">' + esc(meta) + "</span></div></div>" +
        '<div class="rb">' + btn + '<button class="x" data-del="' + k + '" aria-label="Hapus">✕</button></div>' +
        (tp.length ? '<ul class="tips">' + tp.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul>" : "") + "</li>";
    }).join("");
    showSel();
  }

  // ---- engine choice ----
  function plan(it) {
    const i = it.info;
    if (S.mode !== "auto") return [S.mode];
    const order = i.audio === "mp4a" ? ["tail", "classic"] : ["classic"];
    return order.filter((e) => Billing.engineOk(e));
  }

  async function processItem(it) {
    it.state = "work"; render();
    let lastErr = null;
    for (const engine of plan(it)) {
      const m = MODES.find((x) => x.id === engine);
      if (m.feat && !Billing.can(m.feat)) { lastErr = new Error("Mode " + m.name + " khusus Pro"); continue; }
      const mult = engine === "classic" && !Billing.can("strength_strong") && S.mult > 10 ? 10 : S.mult;
      try {
        const r = await TTP.patch(it.src, { engine, mult, tag: "Unsqueeze", ghost: S.compat ? "tick" : "avg", keepMeta: engine === "tail" && S.keepMeta, ...Billing.engineParams(engine) });
        await TTP.verify(r.blob, it.src, engine, mult);
        it.blob = r.blob; it.engine = engine; it.meta = engine === "tail" && S.keepMeta; it.note = r.note; it.state = "done"; it.err = null;
        Billing.track("patch", { engine, mb: Math.round(it.info.size / 1048576) });
        return true;
      } catch (e) { lastErr = e; }
    }
    it.state = "error"; it.err = "Tidak bisa disiapkan: " + ((lastErr && lastErr.message) || "format tidak didukung");
    return false;
  }

  async function getDl() {
    if (!dlChecked) { dlChecked = true; try { dl = window.claude && window.claude.use ? await window.claude.use("downloads") : null; } catch (e) { dl = null; } }
    return dl;
  }
  async function save(it) {
    const name = it.name.replace(/\.[^.]+$/, "") + (it.engine === "tail" && !it.meta ? "_unsqueezed_clean.mp4" : "_unsqueezed.mp4");
    const d = await getDl();
    if (d) {
      try { await d.save({ filename: name, data: it.blob }); it.state = "saved"; it.out = name; }
      catch (e) {
        const c = e && e.code;
        if (c === "host_unavailable") it.err2 = "Aplikasi ini tidak bisa menyimpan file. Buka halaman ini di Chrome atau di komputer.";
        else if (c === "rate_limited") { await new Promise((r) => setTimeout(r, 1500)); return save(it); }
      }
    } else if (window.claude && window.claude.use) {
      it.state = "error"; it.err = "Penyimpanan tidak tersedia di tampilan ini. Buka halaman ini langsung di browser.";
    } else {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(it.blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      it.state = "saved"; it.out = name;
    }
    render();
  }

  async function pump() {
    if (busy) return;
    busy = true;
    for (const it of items) {
      if (it.state === "read") {
        try { it.src = await TTP.load(it.file); it.info = it.src.info; it.state = "queued"; }
        catch (e) { it.state = "error"; it.err = e.message || String(e); render(); continue; }
      }
      if (it.state === "queued") {
        sel = items.indexOf(it);
        if ((await processItem(it)) && S.auto) { render(); await save(it); }
        render();
      }
    }
    busy = false;
    if (items.some((x) => x.state === "read" || x.state === "queued")) pump();
  }
  function add(files) {
    const vids = [...files].filter((f) => /\.(mp4|mov|m4v)$/i.test(f.name) || /^video\//.test(f.type));
    if (!vids.length) return;
    const limit = Billing.limit("batch");
    for (const f of vids.slice(0, limit)) items.push({ name: f.name, file: f, state: "read" });
    if (vids.length > limit) Billing.prompt("Memproses banyak video sekaligus adalah fitur Pro.");
    render(); pump();
    $("#results").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---- advanced panel ----
  function renderModes() {
    const mb = $("#modes");
    if (mb.children.length === MODES.length) MODES.forEach((m, n) => mb.children[n].setAttribute("aria-pressed", String(S.mode === m.id)));
    else $("#modes").innerHTML = MODES.map((m) => '<button class="opt" data-mode="' + m.id + '" aria-pressed="' + (S.mode === m.id) + '"><span class="r"></span><b>' + esc(m.name) + (m.feat ? ' <span class="pro">Pro</span>' : "") + "</b><span>" + esc(m.desc) + "</span></button>").join("");
    document.querySelectorAll("#strength button").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.m) === S.mult)));
    $("#auto").setAttribute("aria-checked", String(S.auto));
    $("#compat").setAttribute("aria-checked", String(S.compat));
    $("#keepMeta").setAttribute("aria-checked", String(S.keepMeta));
    $("#metaRow").hidden = S.mode !== "tail" && S.mode !== "auto";
    const m = MODES.find((x) => x.id === S.mode);
    $("#advHint").textContent = "Mode: " + m.name + (S.mode === "classic" ? " · " + { 5: "Ringan", 10: "Normal", 20: "Kuat" }[S.mult] : "") + (!S.keepMeta && (S.mode === "tail" || S.mode === "auto") ? " · metadata dibersihkan" : "") + (S.auto ? "" : " · simpan manual");
    $("#ghostOpts").hidden = S.mode !== "classic" && S.mode !== "auto";
    showSel();
  }
  let lastRead = null;
  function showSel() {
    const it = sel >= 0 && items[sel] && items[sel].info ? items[sel] : sample, i = it.info;
    $("#fname").textContent = it.name;
    $("#fnote").textContent = it === sample ? "Contoh, sebelum ada video" : it.engine ? "Diproses dengan mode " + MODES.find((x) => x.id === it.engine).name : "Video terpilih";
    const cells = [["Resolusi", i.w + "×" + i.h], ["Frame rate", Math.round(i.fps * 100) / 100 + " fps"], ["Format", CODEC[i.codec] || i.codec], ["Bitrate", i.mbps.toFixed(1) + " Mbps"], ["Warna", i.hdr], ["Durasi", fmtDur(i.secs)], ["Ukuran", fmtSize(i.size)], ["Frame", i.frames.toLocaleString("id-ID")]];
    const prev = lastRead; lastRead = cells.map((c) => c[1]);
    $("#read").innerHTML = cells.map(([k, v], n) => "<div" + (prev && prev[n] !== v ? ' class="chg"' : "") + "><b>" + esc(k) + '</b><span class="num">' + esc(v) + "</span></div>").join("");
    draw();
  }
  const strip = $("#strip");
  const reduceMotion = window.matchMedia ? matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
  let shown = null, anim = 0;
  // target state of the frame diagram: real frames, multiplier m, g = how much "ghost" (classic) is shown (0..1)
  function target() {
    const it = sel >= 0 && items[sel] && items[sel].info ? items[sel] : sample;
    const eng = it.engine || (S.mode === "auto" ? (it.info.audio === "mp4a" ? "tail" : "classic") : S.mode);
    return { real: it.info.frames, m: eng === "classic" ? S.mult : 1, g: eng === "classic" ? 1 : 0, eng };
  }
  // animate from what is on screen to the new target (strength / mode / file changes)
  function draw() {
    const t = target();
    cancelAnimationFrame(anim);
    if (!strip.clientWidth || !shown || reduceMotion.matches) { shown = t; paint(t); return; }
    if (shown.real === t.real && shown.m === t.m && shown.g === t.g && shown.eng === t.eng) { paint(t); return; }
    const from = { ...shown }, t0 = performance.now(), D = 640;
    // ease-out with a small overshoot, like a spring settling
    const ease = (x) => { const c = 1.25; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
    const step = (now) => {
      const p = Math.min(1, (now - t0) / D), e = ease(p), lin = (a, b) => a + (b - a) * e;
      shown = { real: lin(from.real, t.real), m: Math.max(1, lin(from.m, t.m)), g: Math.min(1, Math.max(0, from.g + (t.g - from.g) * Math.min(1, p * 1.6))), eng: t.eng };
      paint(shown);
      if (p < 1) anim = requestAnimationFrame(step); else { shown = t; paint(t); }
    };
    anim = requestAnimationFrame(step);
  }
  function paint(st) {
    const W = strip.clientWidth, H = strip.clientHeight;
    if (!W) return;
    const real = Math.max(1, Math.round(st.real)), m = st.m, g = st.g;
    const pad = 4, bw = W - pad * 2, small = W < 520;
    const rw = bw + (Math.max(6, bw / m) - bw) * g;
    const cells = Math.min(real, Math.floor(rw / 3)), cw = rw / Math.max(cells, 1), h = H - 70;
    let s = "";
    for (let k = 0; k < cells; k++) s += '<rect x="' + (pad + k * cw).toFixed(1) + '" y="30" width="' + Math.max(1, cw - 1).toFixed(1) + '" height="' + h + '" rx="1" fill="var(--co2)"/>';
    const ticks = g > 0.01 ? Math.min(Math.floor((bw - rw) / 4), 400) : 0;
    if (ticks > 0) {
      s += '<g opacity="' + g.toFixed(3) + '">';
      for (let k = 0; k < ticks; k++) s += '<rect x="' + (pad + rw + 2 + k * ((bw - rw - 2) / ticks)).toFixed(1) + '" y="' + (30 + h * 0.62) + '" width="1" height="' + h * 0.38 + '" fill="var(--mute)"/>';
      s += "</g>";
    }
    s += '<line x1="' + pad + '" x2="' + (W - pad) + '" y1="' + (H - 38) + '" y2="' + (H - 38) + '" stroke="var(--ink)" stroke-width="2"/>';
    s += '<text x="' + pad + '" y="20" font-size="14" font-weight="600" fill="var(--ink)">' + (small ? "" : "Frame asli ") + real.toLocaleString("id-ID") + "</text>";
    const right = g >= 0.5 ? (small ? "" : "Dibaca TikTok ") + Math.round(real * m).toLocaleString("id-ID") : st.eng === "fps" ? "Frame sama, timescale dibagi" : (small ? "Frame & fps sama" : "Frame, durasi & fps sama · audio akhir diganti");
    s += '<text x="' + (W - pad) + '" y="20" font-size="14" fill="var(--mute)" text-anchor="end">' + esc(right) + "</text>";
    if (g > 0.01) s += '<text x="' + (W - pad) + '" y="' + (H - 14) + '" font-size="13" fill="var(--mute)" opacity="' + g.toFixed(3) + '" text-anchor="end">Tambahan ≈ ' + fmtSize(real * (m - 1) * 8) + "</text>";
    strip.innerHTML = s;
    $("#lg2").hidden = st.eng !== "classic";
  }
  const ro = new ResizeObserver(() => paint(shown || target())); ro.observe(strip);

  // ---- events ----
  const drop = $("#drop");
  $("#pick").addEventListener("change", (e) => { add(e.target.files); e.target.value = ""; });
  ["dragenter", "dragover"].forEach((t) => document.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((t) => document.addEventListener(t, (e) => { if (t === "drop" || !e.relatedTarget) drop.classList.remove("over"); }));
  document.addEventListener("drop", (e) => { e.preventDefault(); add(e.dataTransfer.files); });

  $("#list").addEventListener("click", (e) => {
    const s = e.target.closest("[data-save]"), d = e.target.closest("[data-del]"), li = e.target.closest("li[data-k]");
    if (s) save(items[Number(s.dataset.save)]);
    else if (d) { const k = Number(d.dataset.del); if (items[k].state !== "work") { items.splice(k, 1); sel = Math.min(sel, items.length - 1); render(); } }
    else if (li) { sel = Number(li.dataset.k); showSel(); }
  });
  $("#clear").addEventListener("click", () => { items = items.filter((x) => x.state === "work" || x.state === "read" || x.state === "queued"); sel = -1; render(); });

  $("#modes").addEventListener("click", (e) => {
    const b = e.target.closest("[data-mode]"); if (!b) return;
    const m = MODES.find((x) => x.id === b.dataset.mode);
    if (m.feat && !Billing.can(m.feat)) { Billing.prompt("Mode " + m.name + " adalah fitur Pro."); return; }
    S.mode = m.id; persist(); renderModes(); redo();
  });
  document.querySelectorAll("#strength button").forEach((b) => b.addEventListener("click", () => {
    const v = Number(b.dataset.m);
    if (v > 10 && !Billing.can("strength_strong")) { Billing.prompt("Kekuatan Kuat adalah fitur Pro."); return; }
    S.mult = v; persist(); renderModes(); redo();
  }));
  $("#auto").addEventListener("click", () => { S.auto = !S.auto; persist(); renderModes(); });
  $("#keepMeta").addEventListener("click", () => { S.keepMeta = !S.keepMeta; persist(); renderModes(); redo(); });
  $("#compat").addEventListener("click", () => { S.compat = !S.compat; persist(); renderModes(); redo(); });
  $("#reset").addEventListener("click", () => { S = { ...DEF }; persist(); renderModes(); redo(); });
  // settings changed: rebuild results that are not saved yet
  function redo() { let any = false; for (const it of items) if (it.state === "done" || it.state === "error" && it.src) { it.state = "queued"; it.blob = null; any = true; } if (any) { render(); pump(); } }

  // ---- billing UI (placeholder) ----
  Billing.onPrompt((text) => {
    $("#mBody").textContent = (text ? text + " " : "") + (Billing.paywall ? "Upgrade untuk membukanya." : "Selama masa beta, semua fitur Pro gratis. Paket berbayar akan hadir saat peluncuran.");
    $("#plans").innerHTML = Billing.plans.map((p) => '<div class="plan"><b>' + esc(p.name) + '</b><div class="num">' + esc(p.price) + "</div><p>" + esc(p.note) + "</p></div>").join("");
    $("#licMsg").textContent = "";
    $("#modal").hidden = false; $("#licKey").focus();
  });
  $("#planChip").addEventListener("click", () => Billing.prompt(""));
  $("#mClose").addEventListener("click", () => { $("#modal").hidden = true; });
  $("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") $("#modal").hidden = true; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("#modal").hidden = true; });
  $("#licGo").addEventListener("click", async () => { $("#licMsg").textContent = "Memeriksa…"; $("#licMsg").textContent = await Billing.activate($("#licKey").value.trim()); renderPlan(); });
  document.addEventListener("click", (e) => { const p = e.target.closest(".pro[data-feat]"); if (p) { e.preventDefault(); Billing.prompt(""); } });
  function renderPlan() { $("#planChip").textContent = Billing.label(); }

  (async () => {
    try {
      const desk = window.claude && window.claude.use ? await window.claude.use("desktop") : null;
      if (desk && desk.install) {
        const st = await desk.install.state(), b = $("#install");
        if (st === "available") { b.hidden = false; b.onclick = () => desk.install.request(); }
        else if (st === "installed" && desk.install.open) { b.hidden = false; b.textContent = "Buka app"; b.onclick = () => desk.install.open(); }
      }
    } catch (e) {}
  })();

  Billing.init().then(renderPlan);
  renderModes(); render(); renderPlan();
}
