// Harness Node untuk patcher (Node 20+):
//   node tools/patch.mjs <input.mp4> <output.mp4> [engine=tail] [mult=10]
// engine: tail (default, struktur Haze Classic) | classic (ghost frame, cadangan) | passthrough (lama) | fps
// Engine tail mempertahankan metadata (default app sejak 10 Des 2026). Env CLEAN=1 = bersihkan metadata (struktur Haze persis, untuk mp4diff).
// Env DROPC2PA=1 = metadata dipertahankan, kecuali manifest C2PA (Content Credentials).
// Env GHOST=avg untuk ghost lama (durasi rata-rata); default tick.
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
vm.runInThisContext(fs.readFileSync(path.join(here, "..", "src", "patcher.js"), "utf8") + "\nglobalThis.TTP = TTP;");
const [inp, out, engine = "tail", mult = "10"] = process.argv.slice(2);
if (!inp || !out) { console.log("usage: node tools/patch.mjs in.mp4 out.mp4 [tail|classic|passthrough|fps] [mult]"); process.exit(2); }
try {
  const src = await TTP.load(await fs.openAsBlob(inp));
  const r = await TTP.patch(src, { engine, mult: Number(mult), tag: "Unsqueeze", ghost: process.env.GHOST || "tick", keepMeta: !process.env.CLEAN, dropC2pa: !!process.env.DROPC2PA });
  const vi = await TTP.verify(r.blob, src, engine, Number(mult));
  fs.writeFileSync(out, Buffer.from(await r.blob.arrayBuffer()));
  console.log("OK", engine, "|", r.note, "| frames", vi.frames, "| fps", vi.fps.toFixed(2));
} catch (e) {
  console.log("ERR", engine, e.message);
  process.exit(1);
}
