# Unsqueeze

Web app sekali-drop untuk menyiapkan video MP4 sebelum diupload ke TikTok, tanpa encode ulang. Semua diproses di browser; video tidak pernah diupload ke server.

- `src/index.src.html` — halaman utama (desain v2 "Soft light"), CSS + placeholder.
- `src/app.js` — logika aplikasi (dipakai semua halaman), `src/patcher.js` — mesin patch, `src/billing.js` — billing (placeholder).
- `src/ui.js` — micro-interactions: slider liquid glass, transisi, smooth scroll (GSAP + ScrollTrigger + Lenis, di-inline dari `vendor/`).
- `prototypes/v0|v1|v3/` — desain lain sebagai prototype, disajikan di `/prototypes/<v>/`.
- `tools/build.py` — rakit `public/index.html` + `public/prototypes/*` (satu file per halaman).
- `tools/patch.mjs` — harness Node: `node tools/patch.mjs in.mp4 out.mp4 [tail|classic|fps]`.
- `tools/mp4strict.py`, `tools/mp4diff.py` — validator & diff struktur MP4.

Build: `python tools/build.py`. Deploy: Vercel menyajikan folder `public/` (lihat `vercel.json`).

Library pihak ketiga (di-inline, tidak dimuat dari CDN): GSAP 3.15.1 (lisensi standar GSAP, gratis termasuk komersial), Lenis 1.3.30 (MIT).

Teknik ekor AAC berdasarkan karya open-source berlisensi MIT: buwryme/tiktok-lossless-upload, juga BastienGimbert/tiktok-quality, irgifebry/NoBlur, KizaruZero/tiktok-fidelity.

Alat independen, tidak berafiliasi dengan TikTok. Bukan fitur resmi; bisa berhenti bekerja sewaktu-waktu.
