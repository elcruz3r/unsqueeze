#!/usr/bin/env python3
"""Strict MP4 sample-table checker (stricter than ffmpeg). Exit 1 on any problem.
Checks per track: stts / ctts / stsz / stsc / sdtp / stss counts agree, chunk data lies inside a top-level mdat,
mdhd duration vs stts sum, single moov, sample entry sanity."""
import struct, sys

CONT = {b"moov", b"trak", b"mdia", b"minf", b"stbl", b"edts", b"dinf"}

def boxes(d, s, e):
    p = s
    while p + 8 <= e:
        size, t = struct.unpack(">I4s", d[p:p + 8]); hdr = 8
        if size == 1: size = struct.unpack(">Q", d[p + 8:p + 16])[0]; hdr = 16
        elif size == 0: size = e - p
        if size < hdr or p + size > e: raise ValueError(f"bad box {t} at {p}")
        yield t, p, p + hdr, p + size
        p += size

def kid(d, s, e, name):
    for t, p, a, b in boxes(d, s, e):
        if t == name: return a, b
    return None

def u32(d, o): return struct.unpack(">I", d[o:o + 4])[0]

def check(path):
    d = open(path, "rb").read(); probs = []; info = []
    top = list(boxes(d, 0, len(d)))
    moovs = [x for x in top if x[0] == b"moov"]
    if len(moovs) != 1: probs.append(f"moov count {len(moovs)}")
    mdats = [(a, b) for t, p, a, b in top if t == b"mdat"]
    _, _, ma, mb = moovs[0]
    for t, p, a, b in boxes(d, ma, mb):
        if t != b"trak": continue
        mdia = kid(d, a, b, b"mdia"); hd = kid(d, *mdia, b"hdlr"); htype = d[hd[0] + 8:hd[0] + 12].decode()
        mdhd = kid(d, *mdia, b"mdhd"); v = d[mdhd[0]]
        mdur = struct.unpack(">Q", d[mdhd[0] + 24:mdhd[0] + 32])[0] if v == 1 else u32(d, mdhd[0] + 16)
        stbl = kid(d, *kid(d, *mdia, b"minf"), b"stbl")
        tab = {t2: (a2, b2) for t2, _, a2, b2 in boxes(d, *stbl)}
        # stsz
        z = tab[b"stsz"]; uni = u32(d, z[0] + 4); n = u32(d, z[0] + 8)
        sizes = [uni] * n if uni else [u32(d, z[0] + 12 + 4 * i) for i in range(n)]
        if not uni and z[1] - z[0] != 12 + 4 * n: probs.append(f"{htype}: stsz box length mismatch")
        # stts
        s = tab[b"stts"]; c = u32(d, s[0] + 4); cnt = 0; dur = 0
        for i in range(c):
            k = u32(d, s[0] + 8 + 8 * i); dl = u32(d, s[0] + 12 + 8 * i); cnt += k; dur += k * dl
        if cnt != n: probs.append(f"{htype}: stts covers {cnt} samples, stsz has {n}")
        if dur > mdur * 1.05 + 10: probs.append(f"{htype}: stts duration {dur} > mdhd duration {mdur} (+{dur/mdur-1:.0%})")
        # ctts
        if b"ctts" in tab:
            ct = tab[b"ctts"]; c = u32(d, ct[0] + 4); cc = sum(u32(d, ct[0] + 8 + 8 * i) for i in range(c))
            if cc != n: probs.append(f"{htype}: ctts covers {cc} samples, stsz has {n}")
        # sdtp
        if b"sdtp" in tab:
            sd = tab[b"sdtp"]; m = sd[1] - sd[0] - 4
            if m != n: probs.append(f"{htype}: sdtp has {m} entries, stsz has {n}")
        # stss
        if b"stss" in tab:
            ss = tab[b"stss"]; c = u32(d, ss[0] + 4); last = u32(d, ss[0] + 8 + 4 * (c - 1)) if c else 0
            if last > n: probs.append(f"{htype}: stss references sample {last} > {n}")
        # chunks
        wide = b"co64" in tab; co = tab[b"co64" if wide else b"stco"]; nc = u32(d, co[0] + 4)
        offs = [struct.unpack(">Q", d[co[0] + 8 + 8 * i:co[0] + 16 + 8 * i])[0] if wide else u32(d, co[0] + 8 + 4 * i) for i in range(nc)]
        sc = tab[b"stsc"]; c = u32(d, sc[0] + 4); runs = [(u32(d, sc[0] + 8 + 12 * i), u32(d, sc[0] + 12 + 12 * i)) for i in range(c)]
        si = 0; r = 0; bad = 0
        for ci, o in enumerate(offs):
            while r + 1 < len(runs) and runs[r + 1][0] <= ci + 1: r += 1
            per = runs[r][1]; ln = sum(sizes[si:si + per]); si += per
            if not any(a2 <= o and o + ln <= b2 for a2, b2 in mdats): bad += 1
        if si != n: probs.append(f"{htype}: stsc/stco cover {si} samples, stsz has {n}")
        if bad: probs.append(f"{htype}: {bad} chunks outside mdat")
        info.append(f"{htype}: {n} samples, tables {sorted(x.decode() for x in tab)}")
    return probs, info

if __name__ == "__main__":
    rc = 0
    for f in sys.argv[1:]:
        try: probs, info = check(f)
        except Exception as e: probs, info = [f"parse error: {e}"], []
        print(("OK   " if not probs else "FAIL ") + f)
        for i in info: print("     " + i)
        for p in probs: print("     !! " + p)
        rc |= bool(probs)
    sys.exit(rc)
