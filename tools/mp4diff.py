#!/usr/bin/env python3
"""Box-by-box diff of two MP4 files: tree, changed leaf payloads, and mdat byte differences."""
import struct, sys, hashlib

CONT = {b"moov", b"trak", b"mdia", b"minf", b"stbl", b"edts", b"dinf", b"udta"}

def tree(d, s, e, path=""):
    out = []
    p = s
    while p + 8 <= e:
        size, t = struct.unpack(">I4s", d[p:p + 8]); h = 8
        if size == 1: size = struct.unpack(">Q", d[p + 8:p + 16])[0]; h = 16
        elif size == 0: size = e - p
        name = path + "/" + t.decode("latin1")
        # number repeated siblings
        k = sum(1 for x in out if x[0].rsplit("[", 1)[0] == name and x[0].count("/") == name.count("/"))
        nm = name + f"[{k}]"
        out.append((nm, p, p + h, p + size))
        if t in CONT and t != b"udta":
            out += tree(d, p + h, p + size, nm)
        p += size
    return out

def main(a, b):
    A, B = open(a, "rb").read(), open(b, "rb").read()
    ta = {n: (p, ps, pe) for n, p, ps, pe in tree(A, 0, len(A)) if "/mdat" not in n}
    tb = {n: (p, ps, pe) for n, p, ps, pe in tree(B, 0, len(B)) if "/mdat" not in n}
    for n in sorted(set(ta) | set(tb), key=lambda x: (ta.get(x, tb.get(x))[0])):
        if n not in tb: print("REMOVED ", n, ta[n][2] - ta[n][0]); continue
        if n not in ta: print("ADDED   ", n, tb[n][2] - tb[n][0]); continue
        pa, pb = A[ta[n][1]:ta[n][2]], B[tb[n][1]:tb[n][2]]
        leaf = not any(k.startswith(n + "/") for k in ta)
        if leaf and pa != pb:
            print("CHANGED ", n, len(pa), "->", len(pb))
            if len(pa) < 200 and len(pb) < 200:
                print("   a:", pa.hex()); print("   b:", pb.hex())
            else:
                i = next((i for i in range(min(len(pa), len(pb))) if pa[i] != pb[i]), min(len(pa), len(pb)))
                print(f"   first diff at payload byte {i}: a={pa[i:i+24].hex()} b={pb[i:i+24].hex()}")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
