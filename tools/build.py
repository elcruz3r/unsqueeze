#!/usr/bin/env python3
"""Rakit halaman satu file dari src/ (jalankan dari root proyek:  python tools/build.py).

Halaman utama  src/index.src.html  -> Unsqueeze.html + public/index.html
Prototype      prototypes/<v>/index.src.html -> public/prototypes/<v>/index.html

Placeholder yang diganti:
  /*PATCHER*/ src/patcher.js   /*BILLING*/ src/billing.js   /*APP*/ src/app.js
  /*VENDOR*/  vendor/gsap.min.js + ScrollTrigger.min.js + lenis.min.js (hanya halaman utama)
  /*UI*/      src/ui.js (hanya halaman utama)
"""
from pathlib import Path

root = Path(__file__).resolve().parent.parent
read = lambda p: (root / p).read_text(encoding="utf-8")

parts = {
    "/*PATCHER*/": read("src/patcher.js"),
    "/*BILLING*/": read("src/billing.js"),
    "/*APP*/": read("src/app.js"),
    "/*VENDOR*/": "\n".join(read("vendor/" + f) for f in ("gsap.min.js", "ScrollTrigger.min.js", "lenis.min.js")),
    "/*UI*/": read("src/ui.js"),
}
for key, code in parts.items():
    if "</script" in code.lower():
        raise SystemExit(f"{key} berisi '</script' dan akan merusak HTML")


def assemble(html, required):
    for key in required:
        if html.count(key) != 1:
            raise SystemExit(f"placeholder {key} harus muncul tepat satu kali")
    for key, code in parts.items():
        html = html.replace(key, code)
    leftover = [k for k in parts if k in html]
    if leftover:
        raise SystemExit(f"placeholder tersisa: {leftover}")
    return html


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")


main = assemble(read("src/index.src.html"), ["/*PATCHER*/", "/*BILLING*/", "/*APP*/", "/*VENDOR*/", "/*UI*/"])
write(root / "Unsqueeze.html", main)
write(root / "public" / "index.html", main)
print("built: Unsqueeze.html + public/index.html", len(main.encode("utf-8")), "bytes")

for src in sorted((root / "prototypes").glob("*/index.src.html")):
    v = src.parent.name
    page = assemble(src.read_text(encoding="utf-8"), ["/*PATCHER*/", "/*BILLING*/", "/*APP*/"])
    write(root / "public" / "prototypes" / v / "index.html", page)
    print(f"built: public/prototypes/{v}/index.html", len(page.encode("utf-8")), "bytes")
