// TTP v2: MP4 patch engines (no video re-encode). Works on File/Blob; media data is referenced, not copied.
// Engines:
//   classic     sample-table inflation (structure compatible with the widely used "ghost frame" output)
//   passthrough AAC tail method: last 4 audio frames replaced, moov rebuilt at end (MIT-licensed technique
//               published in buwryme/tiktok-lossless-upload; re-implemented here)
//   fps         mvhd/mdhd timescale + duration divided by 2 (60fps) or 4 (120fps)
// References for the techniques (all MIT): BastienGimbert/tiktok-quality, irgifebry/NoBlur,
// buwryme/tiktok-lossless-upload, KizaruZero/tiktok-fidelity.
const TTP = (() => {
  const CONT = new Set(["moov", "trak", "mdia", "minf", "stbl", "edts"]);
  const enc = new TextEncoder();
  const u16 = (d, o) => (d[o] << 8) | d[o + 1];
  const u32 = (d, o) => d[o] * 16777216 + ((d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]);
  const u64 = (d, o) => u32(d, o) * 4294967296 + u32(d, o + 4);
  const s32 = (d, o) => (d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3];
  const typ = (d, o) => String.fromCharCode(d[o], d[o + 1], d[o + 2], d[o + 3]);
  const fail = (m) => { throw new Error(m); };

  class W {
    constructor(n) { this.b = new Uint8Array(n || 1024); this.n = 0; }
    need(k) { if (this.n + k > this.b.length) { const nb = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); nb.set(this.b.subarray(0, this.n)); this.b = nb; } }
    u8(v) { this.need(1); this.b[this.n++] = v & 255; }
    u16(v) { this.u8(v >>> 8); this.u8(v); }
    u32(v) { this.need(4); const b = this.b, n = this.n; b[n] = Math.floor(v / 16777216) & 255; b[n + 1] = (v >>> 16) & 255; b[n + 2] = (v >>> 8) & 255; b[n + 3] = v & 255; this.n += 4; }
    u64(v) { this.u32(Math.floor(v / 4294967296)); this.u32(v % 4294967296); }
    str(s) { this.bytes(enc.encode(s)); }
    typ(t) { this.need(4); for (let i = 0; i < 4; i++) this.b[this.n++] = t.charCodeAt(i) & 255; }
    bytes(a) { this.need(a.length); this.b.set(a, this.n); this.n += a.length; }
    out() { return this.b.subarray(0, this.n); }
  }
  const box = (t, payload) => { const w = new W(payload.length + 8); w.u32(payload.length + 8); w.typ(t); w.bytes(payload); return w.out(); };
  const set32 = (d, o, v) => { d[o] = Math.floor(v / 16777216) & 255; d[o + 1] = (v >>> 16) & 255; d[o + 2] = (v >>> 8) & 255; d[o + 3] = v & 255; };

  // ---------- box tree ----------
  function parse(d, s, e) {
    const out = [];
    let p = s;
    while (p + 8 <= e) {
      let size = u32(d, p), hdr = 8;
      const t = typ(d, p + 4);
      if (size === 1) { size = u64(d, p + 8); hdr = 16; } else if (size === 0) size = e - p;
      if (size < hdr || p + size > e) fail("Struktur MP4 rusak di box " + t);
      const b = { t };
      if (CONT.has(t)) b.kids = parse(d, p + hdr, p + size);
      else b.data = d.slice(p + hdr, p + size);
      out.push(b);
      p += size;
    }
    return out;
  }
  const size = (b) => 8 + (b.kids ? b.kids.reduce((a, k) => a + size(k), 0) : b.data.length);
  function write(b, w) { w.u32(size(b)); w.typ(b.t); if (b.kids) b.kids.forEach((k) => write(k, w)); else w.bytes(b.data); }
  const ser = (b) => { const w = new W(size(b)); write(b, w); return w.out(); };
  const kid = (b, t) => (b && b.kids ? b.kids.find((k) => k.t === t) : undefined);
  const swap = (b, t, nb) => { const i = b.kids.findIndex((k) => k.t === t); if (i < 0) fail("box " + t + " tidak ada"); b.kids[i] = nb; };
  const full = (t, w) => { const x = new W(w.n + 4); x.u32(0); x.bytes(w.out()); return { t, data: x.out().slice() }; };
  const clone = (b) => { const s = ser(b); return parse(s, 0, s.length)[0]; };

  async function readAt(file, off, len) { return new Uint8Array(await file.slice(off, off + len).arrayBuffer()); }

  async function topLevel(file) {
    const L = file.size, out = [];
    let p = 0;
    while (p + 8 <= L) {
      const h = await readAt(file, p, 16);
      let sz = u32(h, 0), hdr = 8, zero = false;
      const t = typ(h, 4);
      if (sz === 1) { sz = u64(h, 8); hdr = 16; } else if (sz === 0) { sz = L - p; zero = true; }
      if (sz < hdr || p + sz > L) fail(out.length ? "File terpotong atau rusak (box " + t + ")" : "Bukan file MP4/MOV");
      out.push({ t, off: p, size: sz, hdr, zero });
      p += sz;
    }
    if (!out.length || !["ftyp", "moov", "mdat", "wide", "free", "skip"].includes(out[0].t)) fail("Bukan file MP4/MOV");
    return out;
  }

  function trackInfo(trak) {
    const mdia = kid(trak, "mdia"), hdlr = kid(mdia, "hdlr");
    const handler = hdlr && hdlr.data.length >= 12 ? typ(hdlr.data, 8) : "";
    const minf = kid(mdia, "minf");
    return { trak, handler, mdia, minf, stbl: kid(minf, "stbl") };
  }
  const tracks = (moov) => moov.kids.filter((k) => k.t === "trak").map(trackInfo);

  // ---------- sample tables ----------
  function sampleSizes(stbl) {
    const z = kid(stbl, "stsz") || fail("Format stz2 belum didukung"), d = z.data, uni = u32(d, 4), n = u32(d, 8);
    const s = new Array(n);
    for (let i = 0; i < n; i++) s[i] = uni || u32(d, 12 + i * 4);
    return s;
  }
  function chunkOffsets(stbl) {
    const c = kid(stbl, "stco") || kid(stbl, "co64") || fail("Tabel offset tidak ada");
    const wide = c.t === "co64", n = u32(c.data, 4), r = new Array(n);
    for (let i = 0; i < n; i++) r[i] = wide ? u64(c.data, 8 + i * 8) : u32(c.data, 8 + i * 4);
    return { box: c, offs: r };
  }
  function stscRuns(stbl) {
    const d = kid(stbl, "stsc").data, n = u32(d, 4), r = [];
    for (let i = 0; i < n; i++) r.push([u32(d, 8 + i * 12), u32(d, 12 + i * 12), u32(d, 16 + i * 12)]);
    return r;
  }
  // [{offset, first, count, length}] per chunk
  function chunkList(stbl, sizes) {
    const { offs } = chunkOffsets(stbl), runs = stscRuns(stbl), out = [];
    let run = 0, s = 0;
    for (let i = 0; i < offs.length; i++) {
      while (run + 1 < runs.length && runs[run + 1][0] <= i + 1) run++;
      const per = runs[run][1];
      let len = 0;
      for (let k = s; k < s + per && k < sizes.length; k++) len += sizes[k];
      out.push({ offset: offs[i], first: s, count: per, length: len });
      s += per;
    }
    return out;
  }
  const chunkBox = (t, offs, wide) => { const w = new W(8 + offs.length * (wide ? 8 : 4)); w.u32(offs.length); offs.forEach((o) => (wide ? w.u64(o) : w.u32(o))); return full(wide ? "co64" : "stco", w); };

  // ---------- inspect ----------
  function inspect(moov, fileSize) {
    for (const ti of tracks(moov)) {
      if (ti.handler !== "vide" || !ti.stbl) continue;
      const tk = kid(ti.trak, "tkhd").data, mx = (tk[0] === 1 ? 32 : 20) + 20;
      let w = u32(tk, mx + 36) / 65536, h = u32(tk, mx + 40) / 65536;
      if (s32(tk, mx) === 0) [w, h] = [h, w];
      const md = kid(ti.mdia, "mdhd").data, ts = md[0] === 1 ? u32(md, 20) : u32(md, 12);
      const st = kid(ti.stbl, "stts").data, c = u32(st, 4), deltas = new Set();
      let n = 0, dur = 0;
      for (let i = 0; i < c; i++) { const k = u32(st, 8 + i * 8), dl = u32(st, 12 + i * 8); n += k; dur += k * dl; deltas.add(dl); }
      const bytes = sampleSizes(ti.stbl).reduce((a, b) => a + b, 0);
      const sd = kid(ti.stbl, "stsd").data, codec = typ(sd, 12);
      let hdr = "SDR";
      for (let i = 16; i + 18 < sd.length; i++) {
        if (sd[i] === 0x63 && typ(sd, i) === "colr" && typ(sd, i + 4) === "nclx") { const trc = u16(sd, i + 10); if (trc === 16) hdr = "HDR (PQ)"; else if (trc === 18) hdr = "HDR (HLG)"; }
        if (sd[i] === 0x64 && (typ(sd, i) === "dvcC" || typ(sd, i) === "dvvC")) hdr = "Dolby Vision";
      }
      const secs = dur / ts;
      const au = tracks(moov).find((t) => t.handler === "soun");
      const audio = au && au.stbl ? typ(kid(au.stbl, "stsd").data, 12) : "";
      return { codec, w: Math.round(w), h: Math.round(h), frames: n, secs, fps: n / secs, vfr: deltas.size > 2, mbps: (bytes * 8) / secs / 1e6, hdr, size: fileSize, audio };
    }
    fail("Tidak ada track video di file ini");
  }

  async function load(file) {
    const top = await topLevel(file);
    if (top.some((b) => b.t === "moof")) fail("Fragmented MP4 belum didukung. Export ulang sebagai MP4 biasa.");
    const mvs = top.filter((b) => b.t === "moov");
    if (mvs.length !== 1) fail(mvs.length ? "File punya lebih dari satu moov" : "Box moov tidak ada (file belum selesai di-export?)");
    const mv = mvs[0];
    if (mv.size > 512 * 1048576) fail("Metadata terlalu besar");
    const raw = await readAt(file, mv.off, mv.size);
    const moov = parse(raw, 0, raw.length)[0];
    const ftyp = top.find((b) => b.t === "ftyp");
    const brand = ftyp ? typ(await readAt(file, ftyp.off + 8, 4), 0) : "";
    return { file, top, mv, moov, brand, info: inspect(moov, file.size) };
  }

  function udtaComment(moov, tag) {
    if (!tag) return;
    const hd = new W(); hd.u32(0); hd.u32(0); hd.str("mdir"); hd.str("appl"); hd.bytes(new Uint8Array(9));
    const dw = new W(); dw.u32(1); dw.u32(0); dw.str(tag);
    const ilst = box("ilst", box("©cmt", box("data", dw.out())));
    const mw = new W(); mw.u32(0); mw.bytes(box("hdlr", hd.out())); mw.bytes(ilst);
    const meta = box("meta", mw.out());
    const u = kid(moov, "udta");
    if (u) { const nd = new Uint8Array(u.data.length + meta.length); nd.set(u.data); nd.set(meta, u.data.length); u.data = nd; }
    else moov.kids.push({ t: "udta", data: meta.slice() });
  }
  const fixZero = (b) => { const w = new W(16); if (b.size > 4294967295) { w.u32(1); w.str(b.t); w.u64(b.size + 8); } else { w.u32(b.size); w.str(b.t); } return w.out(); };

  // ---------- engine: classic (sample-table inflation) ----------
  const FILLER = {
    avc: Uint8Array.from([0, 0, 0, 4, 0, 0, 0, 0]),
    hevc: Uint8Array.from([0, 0, 0, 12, 0x4c, 0x01, 255, 255, 255, 255, 255, 255, 255, 255, 255, 0x80]),
  };

  async function classic(src, opt) {
    const mult = opt.mult || 10;
    if (mult < 2) fail("Kelipatan minimal 2");
    const { file, top, mv } = src;
    const moov = clone(src.moov);
    const all = tracks(moov), vt = all.find((t) => t.handler === "vide" && t.stbl) || fail("Track video tidak ditemukan");
    const stbl = vt.stbl, stsd = kid(stbl, "stsd");
    const codec = typ(stsd.data, 12), hevc = codec === "hvc1" || codec === "hev1", avc = codec === "avc1" || codec === "avc3";
    const filler = hevc ? FILLER.hevc : FILLER.avc;

    // offsets of every track before any change
    const tabs = all.filter((t) => t.stbl && (kid(t.stbl, "stco") || kid(t.stbl, "co64"))).map((t) => ({ ti: t, ...chunkOffsets(t.stbl) }));
    const vtab = tabs.find((x) => x.ti === vt);
    const sizes = sampleSizes(stbl);
    const real = sizes.length, fake = real * (mult - 1);

    // strip SEI / parameter sets from first H.264 sample (keep slices only)
    let cut = null;
    if (codec === "avc1" && opt.stripSei !== false) {
      const avcC = (() => { const d = stsd.data; for (let i = 16; i < d.length - 8; i++) if (typ(d, i) === "avcC") return d.subarray(i + 4, i - 4 + u32(d, i - 4)); return null; })();
      const nls = avcC ? (avcC[4] & 3) + 1 : 4, firstOff = vtab.offs[0], firstSize = sizes[0];
      const s = await readAt(file, firstOff, firstSize), keep = [];
      let p = 0, ok = true;
      while (p + nls <= s.length) {
        let n = 0; for (let k = 0; k < nls; k++) n = n * 256 + s[p + k];
        if (p + nls + n > s.length || n === 0) { ok = false; break; }
        const t = s[p + nls] & 31;
        if (t === 1 || t === 5) keep.push(s.subarray(p, p + nls + n));
        p += nls + n;
      }
      if (ok && keep.length && p === s.length) {
        const ns = new Uint8Array(keep.reduce((a, k) => a + k.length, 0)); let q = 0; keep.forEach((k) => { ns.set(k, q); q += k.length; });
        if (ns.length < firstSize) { cut = { off: firstOff, end: firstOff + firstSize, bytes: ns, removed: firstSize - ns.length }; sizes[0] = ns.length; }
      }
    }

    // avcC: add High profile extension if missing
    if (avc) {
      const d = stsd.data;
      for (let i = 16; i < d.length - 8; i++) if (typ(d, i) === "avcC") {
        const st = i - 4, len = u32(d, st), c = d.subarray(i + 4, st + len);
        if ([100, 110, 122, 244].includes(c[1])) {
          let p = 5; const nsps = c[p++] & 31;
          for (let k = 0; k < nsps; k++) p += 2 + u16(c, p);
          const npps = c[p++]; for (let k = 0; k < npps; k++) p += 2 + u16(c, p);
          if (p === c.length) {
            const ext = Uint8Array.from([0xfd, 0xf8, 0xf8, 0x00]), nd = new Uint8Array(d.length + 4);
            nd.set(d.subarray(0, st + len)); nd.set(ext, st + len); nd.set(d.subarray(st + len), st + len + 4);
            set32(nd, st, len + 4);
            // grow sample entry size and its parents inside stsd payload
            set32(nd, 8, u32(nd, 8) + 4);
            stsd.data = nd;
          }
        }
        break;
      }
    }

    // stts: keep entries, add ghost entry
    const st = kid(stbl, "stts").data, sN = u32(st, 4);
    let tot = 0; for (let i = 0; i < sN; i++) tot += u32(st, 8 + i * 8) * u32(st, 12 + i * 8);
    const avg = Math.max(1, Math.round(tot / real));
    const gd = opt.ghost === "tick" ? 1 : avg;
    let w = new W(); w.u32(sN + 1); w.bytes(st.subarray(8, 8 + sN * 8)); w.u32(fake); w.u32(gd);
    swap(stbl, "stts", full("stts", w));
    // stsz
    w = new W(12 + (real + fake) * 4); w.u32(0); w.u32(real + fake);
    sizes.forEach((s) => w.u32(s)); for (let i = 0; i < fake; i++) w.u32(filler.length);
    swap(stbl, "stsz", full("stsz", w));
    // ctts / sdtp: per-sample tables must cover ghost samples too (strict players reject the track otherwise)
    const ctts = kid(stbl, "ctts");
    if (ctts) {
      const d = ctts.data, v = d[0], n = u32(d, 4);
      let cnt = 0, mx = -Infinity;
      for (let i = 0; i < n; i++) { cnt += u32(d, 8 + i * 8); const o = v === 1 ? s32(d, 12 + i * 8) : u32(d, 12 + i * 8); if (o > mx) mx = o; }
      if (cnt !== real) fail("Tabel ctts tidak cocok dengan jumlah frame");
      const cw = new W(16 + n * 8); cw.u32(d[0] * 16777216 + (d[1] << 16) + (d[2] << 8) + d[3]); cw.u32(n + 1); cw.bytes(d.subarray(8, 8 + n * 8)); cw.u32(fake); cw.u32(mx < 0 ? mx + 4294967296 : mx);
      swap(stbl, "ctts", { t: "ctts", data: cw.out().slice() });
    }
    const sdtp = kid(stbl, "sdtp");
    if (sdtp) {
      const d = sdtp.data;
      if (d.length - 4 !== real) fail("Tabel sdtp tidak cocok dengan jumlah frame");
      const nd = new Uint8Array(d.length + fake); nd.set(d); sdtp.data = nd;
    }
    // stsc: one ghost chunk per ghost sample
    const cp = kid(stbl, "stsc").data, cN = u32(cp, 4), origChunks = vtab.offs.length;
    w = new W(); w.u32(cN + 1); w.bytes(cp.subarray(8, 8 + cN * 12)); w.u32(origChunks + 1); w.u32(1); w.u32(1);
    swap(stbl, "stsc", full("stsc", w));

    // btrt: recompute average bitrate
    {
      const d = stsd.data, bytes = sizes.reduce((a, b) => a + b, 0);
      const md = kid(vt.mdia, "mdhd").data, ts = md[0] === 1 ? u32(md, 20) : u32(md, 12);
      for (let i = 16; i < d.length - 12; i++) if (typ(d, i) === "btrt") { set32(d, i + 12, Math.round((bytes * 8) / (tot / ts))); break; }
    }

    // audio: standard handler name and 'und' language
    for (const t of all) {
      if (t.handler !== "soun") continue;
      const hw = new W(); hw.u32(0); hw.u32(0); hw.str("soun"); hw.bytes(new Uint8Array(12)); hw.str("SoundHandler"); hw.u8(0);
      swap(t.mdia, "hdlr", { t: "hdlr", data: hw.out().slice() });
      const md = kid(t.mdia, "mdhd").data, lo = md[0] === 1 ? 32 : 20;
      md[lo] = 0x55; md[lo + 1] = 0xc4;
    }
    udtaComment(moov, opt.tag);

    // ---- layout: ftyp(isom)+free, other boxes, moov before first mdat, filler at end of last mdat ----
    const ftw = new W(); ftw.str("isom"); ftw.u32(512); ftw.str("isomiso2"); ftw.str(hevc ? "hvc1" : "avc1"); ftw.str("mp41");
    const head = [box("ftyp", ftw.out()), Uint8Array.from([0, 0, 0, 8, 102, 114, 101, 101])];
    const firstMdat = top.find((x) => x.t === "mdat"), fOff = firstMdat ? firstMdat.off : Infinity;
    const rest = top.filter((b) => b !== mv && b.t !== "ftyp" && !(["free", "skip", "wide"].includes(b.t) && b.off < fOff));
    const mi = rest.findIndex((b) => b.t === "mdat");
    const order = mi < 0 ? [...rest, mv] : [...rest.slice(0, mi), mv, ...rest.slice(mi)];
    const lastIsMdat = order.length && order[order.length - 1].t === "mdat";

    const build = (wide) => {
      for (const x of tabs) {
        const n = x.offs.length + (x === vtab ? fake : 0);
        const nb = chunkBox(null, new Array(n).fill(0), wide);
        swap(x.ti.stbl, x.box.t, nb); x.box = nb;
      }
      const msize = size(moov);
      let pos = head.reduce((a, h) => a + h.length, 0);
      const lay = order.map((b, idx) => {
        if (b === mv) { const r = { b, start: pos, hdr: 8, len: msize }; pos += msize; return r; }
        let payload = b.size - b.hdr;
        const hasCut = cut && cut.off >= b.off + b.hdr && cut.end <= b.off + b.size;
        if (hasCut) payload -= cut.removed;
        const tail = lastIsMdat && idx === order.length - 1;
        if (tail) payload += filler.length;
        const changed = hasCut || tail || b.zero;
        const hdr = changed ? (payload + 8 > 4294967295 ? 16 : 8) : b.hdr;
        const r = { b, start: pos, hdr, len: hdr + payload, changed, hasCut, tail };
        pos += r.len;
        return r;
      });
      let fillerOff;
      if (lastIsMdat) { const l = lay[lay.length - 1]; fillerOff = l.start + l.len - filler.length; }
      else { fillerOff = pos + 8; pos += 8 + filler.length; }
      return { lay, total: pos, fillerOff, msize };
    };
    let wide = tabs.some((x) => x.box.t === "co64");
    let L = build(wide);
    if (!wide && L.total > 4294967295) { wide = true; L = build(true); }

    const media = L.lay.filter((r) => r.b !== mv).sort((a, b) => a.b.off - b.b.off);
    const remap = (o) => {
      let lo = 0, hi = media.length - 1;
      while (lo <= hi) {
        const m = (lo + hi) >> 1, r = media[m];
        if (o < r.b.off) hi = m - 1; else if (o >= r.b.off + r.b.size) lo = m + 1;
        else return r.start + r.hdr + (o - r.b.off - r.b.hdr) - (r.hasCut && o >= cut.end ? cut.removed : 0);
      }
      fail("Offset data di luar box mdat");
    };
    for (const x of tabs) {
      const offs = x.offs.map(remap);
      if (x === vtab) for (let i = 0; i < fake; i++) offs.push(L.fillerOff);
      const nb = chunkBox(null, offs, wide); swap(x.ti.stbl, x.box.t, nb);
    }
    const mbytes = ser(moov);
    if (mbytes.length !== L.msize) fail("Ukuran moov tidak konsisten");

    const parts = [...head];
    for (const r of L.lay) {
      if (r.b === mv) { parts.push(mbytes); continue; }
      if (!r.changed) { parts.push(file.slice(r.b.off, r.b.off + r.b.size)); continue; }
      const h = new W(16); if (r.hdr === 16) { h.u32(1); h.str(r.b.t); h.u64(r.len); } else { h.u32(r.len); h.str(r.b.t); }
      parts.push(h.out());
      const ps = r.b.off + r.b.hdr, pe = r.b.off + r.b.size;
      if (r.hasCut) parts.push(file.slice(ps, cut.off), cut.bytes, file.slice(cut.end, pe)); else parts.push(file.slice(ps, pe));
      if (r.tail) parts.push(filler);
    }
    if (!lastIsMdat) { const h = new W(8); h.u32(8 + filler.length); h.str("mdat"); parts.push(h.out(), filler); }
    const blob = new Blob(parts, { type: "video/mp4" });
    if (blob.size !== L.total) fail("Ukuran hasil tidak konsisten");
    return { blob, note: real + " frame + " + fake + " ghost (" + mult + "×)" + (cut ? ", SEI " + cut.removed + " B dibuang" : "") };
  }

  // ---------- engine: passthrough (AAC tail) ----------
  const AAC_RATES = 13;
  function desc(o, pos, end) {
    const tag = o[pos]; let p = pos + 1, len = 0;
    for (let k = 0; k < 4; k++) { const b = o[p++]; len = len * 128 + (b & 127); if (!(b & 128)) break; }
    if (p + len > end) fail("esds rusak");
    return [tag, p, p + len];
  }
  function aacRateIndex(stbl) {
    const e = kid(stbl, "stsd").data;
    if (u32(e, 4) !== 1) fail("Audio punya lebih dari satu sample entry");
    const n = e.subarray(8);
    if (typ(n, 4) !== "mp4a") fail("Audio bukan AAC (mp4a). Export ulang dengan audio AAC.");
    const ver = u16(n, 16), kids = parse(n, ver === 1 ? 52 : ver === 2 ? 72 : 36, u32(n, 0));
    if (kids.some((x) => x.t === "wave" || x.t === "sinf")) fail("Format audio MOV ini belum didukung engine Passthrough");
    const es = kids.find((x) => x.t === "esds") || fail("esds tidak ada");
    const o = es.data, c = desc(o, 4, o.length);
    if (c[0] !== 3) fail("esds tidak standar");
    let found = null, pos = c[1] + 3;
    while (pos < c[2]) {
      const d = desc(o, pos, c[2]);
      if (d[0] === 4) { let q = d[1] + 13; while (q < d[2]) { const g = desc(o, q, d[2]); if (g[0] === 5) found = o.subarray(g[1], g[2]); q = g[2]; } }
      pos = d[2];
    }
    if (!found || found.length < 2) fail("AudioSpecificConfig tidak ditemukan");
    const p = found, ri = ((p[0] & 7) << 1) | (p[1] >> 7), ch = (p[1] >> 3) & 15;
    if (p[0] >> 3 !== 2) fail("Audio harus AAC-LC");
    if (ri >= AAC_RATES || (ch !== 1 && ch !== 2)) fail("Audio harus mono/stereo AAC-LC");
    return ri;
  }
  function aacTail(ri) {
    let bits = "";
    const add = (v, n) => { bits += v.toString(2).padStart(n, "0"); };
    [[5, 3], [0, 4], [1, 2], [ri, 4], [0, 4], [0, 4], [0, 4], [2, 2], [0, 3], [0, 4], [0, 1], [0, 1], [0, 1], [2, 4], [5, 4]].forEach(([v, n]) => add(v, n));
    bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, "0") + "00000000";
    for (const a of [2, 5]) [[3, 3], [a, 4], [0, 8], [0, 11], [0, 3]].forEach(([v, n]) => add(v, n));
    add(7, 3);
    bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, "0");
    const out = new Uint8Array(bits.length / 8);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
    return out;
  }

  async function passthrough(src, opt) {
    const { file, top, mv } = src;
    const moov = clone(src.moov);
    const all = tracks(moov), au = all.find((t) => t.handler === "soun" && t.stbl);
    if (!au) fail("Engine Passthrough butuh track audio AAC. Tambahkan audio (boleh hening) di editor.");
    const ids = all.map((t) => { const d = kid(t.trak, "tkhd").data; return u32(d, d[0] === 1 ? 20 : 12); });
    if (ids.some((x) => !x) || new Set(ids).size !== ids.length) fail("Track ID tidak valid");
    const tail = aacTail(aacRateIndex(au.stbl));
    const sizes = sampleSizes(au.stbl);
    if (sizes.length <= 4) fail("Audio terlalu pendek");
    const chunks = chunkList(au.stbl, sizes), last = sizes.length - 4, existing = [];
    for (const c of chunks) { let o = c.offset; for (let i = c.first; i < c.first + c.count; i++) { if (i >= last) existing.push([o, sizes[i]]); o += sizes[i]; } }
    if (existing.length !== 4) fail("Tabel audio tidak konsisten");
    let inPlace = existing.every(([, l]) => l >= tail.length);
    if (inPlace) for (const t of all) {
      if (t === au || !t.stbl) continue;
      const other = chunkList(t.stbl, sampleSizes(t.stbl));
      if (existing.some(([a, l]) => other.some((b) => a < b.offset + b.length && b.offset < a + l))) { inPlace = false; break; }
    }
    const edits = [];
    let extra = null;
    if (inPlace) {
      for (const [o, l] of existing) { const b = new Uint8Array(l); b.set(tail); edits.push([o, o + l, b]); }
    } else {
      const kept = [];
      for (const c of chunks) { const n = Math.min(c.count, Math.max(0, last - c.first)); if (n) kept.push([c.offset, n]); }
      kept.push([file.size + 8, 4]);
      const old = kid(au.stbl, "stco") || kid(au.stbl, "co64"), wide = old.t === "co64" || kept.some(([o]) => o > 4294967295);
      swap(au.stbl, old.t, chunkBox(null, kept.map(([o]) => o), wide));
      const groups = [];
      kept.forEach(([, n], i) => { if (!groups.length || groups[groups.length - 1][1] !== n) groups.push([i + 1, n, 1]); });
      let w = new W(); w.u32(groups.length); groups.forEach((g) => g.forEach((v) => w.u32(v))); swap(au.stbl, "stsc", full("stsc", w));
      w = new W(); w.u32(0); w.u32(sizes.length); sizes.forEach((s, i) => w.u32(i < last ? s : tail.length)); swap(au.stbl, "stsz", full("stsz", w));
      const ew = new W(); ew.u32(8 + tail.length * 4); ew.str("mdat"); for (let k = 0; k < 4; k++) ew.bytes(tail);
      extra = ew.out();
    }
    udtaComment(moov, opt.tag);
    edits.push([mv.off + 4, mv.off + 8, enc.encode("free")]);
    for (const b of top) if (b.zero) { if (b.size > 4294967295) fail("Box terlalu besar"); const h = new Uint8Array(4); set32(h, 0, b.size); edits.push([b.off, b.off + 4, h]); }
    edits.sort((a, b) => a[0] - b[0]);
    const parts = [];
    let cur = 0;
    for (const [s, e, r] of edits) { if (s < cur) fail("Edit tumpang tindih"); parts.push(file.slice(cur, s), r); cur = e; }
    parts.push(file.slice(cur));
    if (extra) parts.push(extra);
    parts.push(ser(moov));
    return { blob: new Blob(parts, { type: "video/mp4" }), note: "4 frame AAC terakhir diganti (" + (inPlace ? "di tempat" : "mdat baru") + "), moov dibangun ulang di akhir" };
  }

  // ---------- engine: tail (structure observed in a popular optimizer's "Classic" output) ----------
  // No added frames, no timing changes. Edits: SEI removed from the first H.264 frame, last 4 AAC frames
  // replaced by a fixed 15-byte tail (grown in place when shorter), btrt removed, compressor name cleared,
  // top-level uuid/XMP dropped, udta replaced by our tag, moov placed before mdat, mdat rebuilt contiguously.
  // opt.keepMeta: only the audio tail is changed; SEI, sample entries (btrt, compressor name), udta and
  // top-level uuid/meta/udta boxes are kept as they are (A/B test: does the metadata cleanup matter?).
  function stripChildren(entryData, start, types) {
    // entryData: full sample entry incl. 8-byte header; returns new entry with listed child boxes removed
    const kidsOut = [];
    let p = start, removed = false;
    while (p + 8 <= entryData.length) {
      const sz = u32(entryData, p), t = typ(entryData, p + 4);
      if (sz < 8 || p + sz > entryData.length) return entryData;
      if (types.includes(t)) removed = true; else kidsOut.push(entryData.subarray(p, p + sz));
      p += sz;
    }
    if (!removed) return entryData;
    const len = start + kidsOut.reduce((a, k) => a + k.length, 0), out = new Uint8Array(len);
    out.set(entryData.subarray(0, start)); let q = start; kidsOut.forEach((k) => { out.set(k, q); q += k.length; });
    set32(out, 0, len);
    return out;
  }
  function cleanStsd(stsd, kind) {
    const d = stsd.data, n = u32(d, 4), entries = [];
    let p = 8;
    for (let i = 0; i < n; i++) {
      const sz = u32(d, p); let e = d.slice(p, p + sz);
      if (kind === "vide" && e.length >= 86) { e.fill(0, 50, 82); e = stripChildren(e, 86, ["btrt"]); }
      if (kind === "soun" && typ(e, 4) === "mp4a" && u16(e, 16) === 0) e = stripChildren(e, 36, ["btrt"]);
      entries.push(e); p += sz;
    }
    const w = new W(); w.bytes(d.subarray(0, 8)); entries.forEach((e) => w.bytes(e));
    stsd.data = w.out().slice();
  }

  async function tail(src, opt) {
    const { file, top } = src;
    const moov = clone(src.moov);
    const all = tracks(moov);
    const vt = all.find((t) => t.handler === "vide" && t.stbl) || fail("Track video tidak ditemukan");
    const au = all.find((t) => t.handler === "soun" && t.stbl);
    if (!au) fail("Video ini tidak punya suara. Tambahkan audio (boleh hening) di editor, lalu export ulang.");
    const tailBytes = aacTail(aacRateIndex(au.stbl));
    const mdats = top.filter((b) => b.t === "mdat");
    if (!mdats.length) fail("Data video tidak ditemukan");
    const inMdat = (o, l) => mdats.findIndex((m) => o >= m.off + m.hdr && o + l <= m.off + m.size);

    const edits = []; // {off, len, bytes}
    // video: drop SEI (type 6) from the first H.264 sample
    const vsizes = sampleSizes(vt.stbl), vch = chunkList(vt.stbl, vsizes);
    const vcodec = typ(kid(vt.stbl, "stsd").data, 12);
    if (!opt.keepMeta && (vcodec === "avc1" || vcodec === "avc3")) {
      const d = kid(vt.stbl, "stsd").data; let nls = 4;
      for (let i = 16; i < d.length - 8; i++) if (typ(d, i) === "avcC") { nls = (d[i + 8] & 3) + 1; break; }
      const off = vch[0].offset, len = vsizes[0], s = await readAt(file, off, len), keep = [];
      let p = 0, ok = true;
      while (p < s.length) {
        if (p + nls > s.length) { ok = false; break; }
        let n = 0; for (let k = 0; k < nls; k++) n = n * 256 + s[p + k];
        if (!n || p + nls + n > s.length) { ok = false; break; }
        if ((s[p + nls] & 31) !== 6) keep.push(s.subarray(p, p + nls + n));
        p += nls + n;
      }
      if (ok && keep.length && keep.reduce((a, k) => a + k.length, 0) < len) {
        const nb = new Uint8Array(keep.reduce((a, k) => a + k.length, 0)); let q = 0; keep.forEach((k) => { nb.set(k, q); q += k.length; });
        edits.push({ off, len, bytes: nb }); vsizes[0] = nb.length;
      }
    }
    // audio: last 4 frames -> tail (zero padded to original length, grown when shorter)
    const asizes = sampleSizes(au.stbl), aorig = asizes.slice();
    if (asizes.length <= 4) fail("Audio terlalu pendek");
    let i = 0;
    for (const c of chunkList(au.stbl, aorig)) {
      let o = c.offset;
      for (let k = c.first; k < c.first + c.count && k < asizes.length; k++) {
        if (k >= asizes.length - 4) {
          const nb = new Uint8Array(Math.max(asizes[k], tailBytes.length)); nb.set(tailBytes);
          edits.push({ off: o, len: asizes[k], bytes: nb }); asizes[k] = nb.length; i++;
        }
        o += aorig[k];
      }
    }
    if (i !== 4) fail("Tabel audio tidak konsisten");
    edits.sort((a, b) => a.off - b.off);
    for (let k = 1; k < edits.length; k++) if (edits[k].off < edits[k - 1].off + edits[k - 1].len) fail("Edit tumpang tindih");
    for (const e of edits) if (inMdat(e.off, e.len) < 0) fail("Sampel di luar mdat");

    // tables
    const putSizes = (t, sizes) => { const w = new W(12 + sizes.length * 4); w.u32(0); w.u32(sizes.length); sizes.forEach((x) => w.u32(x)); swap(t.stbl, "stsz", full("stsz", w)); };
    putSizes(vt, vsizes); putSizes(au, asizes);
    if (!opt.keepMeta) { cleanStsd(kid(vt.stbl, "stsd"), "vide"); cleanStsd(kid(au.stbl, "stsd"), "soun"); }
    // udta: replace with our own tag (keepMeta: leave the creator's udta untouched)
    if (!opt.keepMeta) moov.kids = moov.kids.filter((k) => k.t !== "udta");
    if (opt.tag && !opt.keepMeta) {
      const hd = new W(); hd.u32(0); hd.u32(0); hd.str("mdir"); hd.bytes(new Uint8Array(12)); hd.u8(0);
      const dw = new W(); dw.u32(1); dw.u32(0); dw.str(opt.tag);
      const mw = new W(); mw.u32(0); mw.bytes(box("hdlr", hd.out())); mw.bytes(box("ilst", box("©too", box("data", dw.out()))));
      moov.kids.push({ t: "udta", data: box("meta", mw.out()).slice() });
    }

    // layout: ftyp, moov, free(8), mdat...
    const ftyp = top.find((b) => b.t === "ftyp");
    const ftypBytes = ftyp ? await readAt(file, ftyp.off, ftyp.size) : null;
    // keepMeta: carry top-level metadata boxes (no sample offsets inside) right after moov
    const extra = [];
    // opt.dropC2pa: skip the C2PA (Content Credentials) manifest box, uuid d8fec3d6-1b0e-483c-9297-5828877ec481
    const C2PA = "d8fec3d61b0e483c92975828877ec481";
    let c2paDropped = 0;
    if (opt.keepMeta) for (const b of top) if (["uuid", "meta", "udta"].includes(b.t) && b.size < 64 << 20) {
      const bytes = await readAt(file, b.off, b.size);
      if (opt.dropC2pa && b.t === "uuid" && Array.from(bytes.subarray(b.hdr, b.hdr + 16), (x) => x.toString(16).padStart(2, "0")).join("") === C2PA) { c2paDropped++; continue; }
      extra.push(bytes);
    }
    const extraLen = extra.reduce((a, x) => a + x.length, 0);
    const tabs = all.filter((t) => t.stbl && (kid(t.stbl, "stco") || kid(t.stbl, "co64"))).map((t) => ({ t, ...chunkOffsets(t.stbl) }));
    const plan = (wide) => {
      for (const x of tabs) { const nb = chunkBox(null, new Array(x.offs.length).fill(0), wide); swap(x.t.stbl, x.box.t, nb); x.box = nb; }
      const msize = size(moov);
      let pos = (ftypBytes ? ftypBytes.length : 0) + msize + extraLen + 8;
      const lay = mdats.map((m) => {
        const mine = edits.filter((e) => e.off >= m.off + m.hdr && e.off < m.off + m.size);
        const payload = m.size - m.hdr + mine.reduce((a, e) => a + e.bytes.length - e.len, 0);
        const hdr = payload + 8 > 4294967295 ? 16 : 8, r = { m, mine, start: pos, hdr, payload };
        pos += hdr + payload; return r;
      });
      return { lay, total: pos, msize };
    };
    let wide = tabs.some((x) => x.box.t === "co64"), L = plan(wide);
    if (!wide && L.total > 4294967295) { wide = true; L = plan(true); }
    const remap = (o) => {
      const r = L.lay.find((x) => o >= x.m.off + x.m.hdr && o < x.m.off + x.m.size) || fail("Offset di luar mdat");
      let d = 0; for (const e of r.mine) if (e.off < o) d += e.bytes.length - e.len;
      return r.start + r.hdr + (o - r.m.off - r.m.hdr) + d;
    };
    for (const x of tabs) swap(x.t.stbl, x.box.t, chunkBox(null, x.offs.map(remap), wide));
    const mb = ser(moov);
    if (mb.length !== L.msize) fail("Ukuran moov tidak konsisten");

    const parts = [];
    if (ftypBytes) parts.push(ftypBytes);
    parts.push(mb, ...extra, Uint8Array.from([0, 0, 0, 8, 102, 114, 101, 101]));
    for (const r of L.lay) {
      const h = new W(16); if (r.hdr === 16) { h.u32(1); h.str("mdat"); h.u64(16 + r.payload); } else { h.u32(8 + r.payload); h.str("mdat"); }
      parts.push(h.out());
      let cur = r.m.off + r.m.hdr;
      for (const e of r.mine) { parts.push(file.slice(cur, e.off), e.bytes); cur = e.off + e.len; }
      parts.push(file.slice(cur, r.m.off + r.m.size));
    }
    const blob = new Blob(parts, { type: "video/mp4" });
    if (blob.size !== L.total) fail("Ukuran hasil tidak konsisten");
    return { blob, note: opt.keepMeta ? "frame & fps tidak berubah; hanya ekor audio diganti, metadata dipertahankan" + (c2paDropped ? " (tanpa C2PA)" : "") : "frame & fps tidak berubah; SEI dibuang, ekor audio diganti" };
  }

  // ---------- engine: fps (timescale patch) ----------
  async function fps(src, opt) {
    const { file, mv, info } = src;
    const div = opt.divisor || (info.fps >= 100 ? 4 : info.fps >= 50 ? 2 : 0);
    if (!div) fail("Engine FPS butuh video 60 atau 120 fps");
    const moov = clone(src.moov);
    const patchTs = (d) => {
      if (d[0] === 1) { set32(d, 20, Math.floor(u32(d, 20) / div)); const v = Math.floor(u64(d, 24) / div); set32(d, 24, Math.floor(v / 4294967296)); set32(d, 28, v % 4294967296); }
      else { set32(d, 12, Math.floor(u32(d, 12) / div)); set32(d, 16, Math.floor(u32(d, 16) / div)); }
    };
    patchTs(kid(moov, "mvhd").data);
    for (const t of tracks(moov)) if (!opt.videoOnly || t.handler === "vide") patchTs(kid(t.mdia, "mdhd").data);
    const mb = ser(moov);
    if (mb.length !== mv.size || mv.hdr !== 8) fail("Ukuran moov berubah");
    return { blob: new Blob([file.slice(0, mv.off), mb, file.slice(mv.off + mv.size)], { type: "video/mp4" }), note: "timescale dibagi " + div };
  }

  const ENGINES = { tail, classic, passthrough, fps };
  async function patch(src, opt) {
    const e = ENGINES[(opt && opt.engine) || "classic"] || fail("Engine tidak dikenal");
    return e(src, opt || {});
  }

  // Sanity check on output: parse it again and compare sample counts.
  // Strict per-track consistency (same rules as tools/mp4strict.py)
  function strict(out) {
    const mdats = out.top.filter((b) => b.t === "mdat").map((b) => [b.off + b.hdr, b.off + b.size]);
    for (const t of tracks(out.moov)) {
      if (!t.stbl) continue;
      const tag = t.handler || "track", sizes = sampleSizes(t.stbl), n = sizes.length;
      const st = kid(t.stbl, "stts").data; let c = 0; for (let i = 0, m = u32(st, 4); i < m; i++) c += u32(st, 8 + i * 8);
      if (c !== n) fail(tag + ": stts " + c + " ≠ stsz " + n);
      const ct = kid(t.stbl, "ctts");
      if (ct) { let k = 0; for (let i = 0, m = u32(ct.data, 4); i < m; i++) k += u32(ct.data, 8 + i * 8); if (k !== n) fail(tag + ": ctts " + k + " ≠ " + n); }
      const sd = kid(t.stbl, "sdtp");
      if (sd && sd.data.length - 4 !== n) fail(tag + ": sdtp " + (sd.data.length - 4) + " ≠ " + n);
      const ss = kid(t.stbl, "stss");
      if (ss) { const m = u32(ss.data, 4); if (m && u32(ss.data, 4 + m * 4) > n) fail(tag + ": stss di luar jangkauan"); }
      const ch = chunkList(t.stbl, sizes);
      const cover = ch.reduce((a, x) => a + Math.min(x.count, Math.max(0, n - x.first)), 0);
      if (cover !== n) fail(tag + ": chunk mencakup " + cover + " ≠ " + n);
      for (const x of ch) if (!mdats.some(([a, b]) => x.offset >= a && x.offset + x.length <= b)) fail(tag + ": data chunk di luar mdat");
    }
  }

  async function verify(blob, src, engine, mult) {
    const out = await load(blob);
    strict(out);
    const vi = out.info.frames, si = src.info.frames;
    if (engine === "classic" && vi !== si * mult) fail("Verifikasi gagal: jumlah sampel " + vi);
    if (engine !== "classic" && vi !== si) fail("Verifikasi gagal: jumlah frame berubah");
    if (engine === "tail" && Math.abs(out.info.fps - src.info.fps) > 0.01) fail("Verifikasi gagal: fps berubah");
    return out.info;
  }

  return { load, patch, inspect, verify, aacTail };
})();
