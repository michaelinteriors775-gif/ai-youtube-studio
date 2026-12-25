// Copies the ONNX Runtime Web files used for in-browser background removal
// into public/ort, so they are served by the app instead of a third-party CDN.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

// The package doesn't export its dist folder, so find it on disk: hoisted, or
// nested under transformers.js when npm couldn't hoist it.
const candidates = [
  join(process.cwd(), "node_modules", "onnxruntime-web", "dist"),
  join(process.cwd(), "node_modules", "@huggingface", "transformers", "node_modules", "onnxruntime-web", "dist"),
];
const from = candidates.find((d) => existsSync(d));
if (!from) throw new Error("onnxruntime-web is not installed; run npm install");
const to = join(process.cwd(), "public", "ort");
mkdirSync(to, { recursive: true });
for (const f of ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]) {
  const src = join(from, f);
  if (!existsSync(src)) throw new Error(`onnxruntime-web is missing ${f}`);
  copyFileSync(src, join(to, f));
}
console.log("Copied ONNX Runtime Web files to public/ort");
