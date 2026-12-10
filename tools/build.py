#!/usr/bin/env python3
"""Rakit aplikasi web satu file dari src/: index.src.html + patcher.js + billing.js -> 'TikTok 4K60 Patch.html' dan public/index.html (Vercel).
Jalankan dari root proyek:  python tools/build.py"""
from pathlib import Path

root = Path(__file__).resolve().parent.parent
src = root / "src"
html = (src / "index.src.html").read_text(encoding="utf-8")
patcher = (src / "patcher.js").read_text(encoding="utf-8")
billing = (src / "billing.js").read_text(encoding="utf-8")
for name, code in (("patcher.js", patcher), ("billing.js", billing)):
    if "</script" in code:
        raise SystemExit(f"{name} berisi '</script' dan akan merusak HTML")
out = html.replace("/*PATCHER*/", patcher).replace("/*BILLING*/", billing)
assert "/*PATCHER*/" not in out and "/*BILLING*/" not in out
(root / "TikTok 4K60 Patch.html").write_text(out, encoding="utf-8")
(root / "public").mkdir(exist_ok=True)
(root / "public" / "index.html").write_text(out, encoding="utf-8")  # untuk deploy Vercel
print("built:", root / "TikTok 4K60 Patch.html", "+ public/index.html", len(out), "bytes")
