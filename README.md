# Unsqueeze

Web app sekali-drop untuk menyiapkan video MP4 sebelum diupload ke TikTok, tanpa encode ulang. Semua diproses di browser; video tidak pernah diupload ke server.

- `src/` — UI (`index.src.html`), mesin patch (`patcher.js`), lapisan billing (`billing.js`, placeholder).
- `tools/build.py` — rakit `public/index.html` (satu file).
- `tools/patch.mjs` — harness Node: `node tools/patch.mjs in.mp4 out.mp4 [tail|classic|fps]`.
- `tools/mp4strict.py`, `tools/mp4diff.py` — validator & diff struktur MP4.

Build: `python tools/build.py`. Deploy: Vercel menyajikan folder `public/` (lihat `vercel.json`).

Teknik ekor AAC berdasarkan karya open-source berlisensi MIT: buwryme/tiktok-lossless-upload, juga BastienGimbert/tiktok-quality, irgifebry/NoBlur, KizaruZero/tiktok-fidelity.

Alat independen, tidak berafiliasi dengan TikTok. Bukan fitur resmi; bisa berhenti bekerja sewaktu-waktu.
