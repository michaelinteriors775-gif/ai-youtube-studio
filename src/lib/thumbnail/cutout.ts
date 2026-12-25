"use client";

/**
 * In-browser background removal with MODNet (Apache-2.0) through
 * transformers.js. MODNet is a portrait-matting model: it works on people and
 * is unreliable on other subjects, which the UI says.
 *
 * The ONNX Runtime files are served by this app (public/ort, copied by
 * scripts/copy-ort.mjs). The model weights (about 26 MB) are downloaded from
 * Hugging Face the first time and kept in the browser's cache. Nothing about
 * the image leaves the device.
 */

export const CUTOUT_MODEL = "Xenova/modnet";
export const CUTOUT_MODEL_MB = 26;

export interface CutoutProgress {
  phase: "loading" | "processing";
  /** 0..1 while the model downloads; null when unknown. */
  fraction: number | null;
}

type Segmenter = (input: unknown) => Promise<unknown>;

let segmenter: Promise<Segmenter> | null = null;

async function load(onProgress: (p: CutoutProgress) => void): Promise<Segmenter> {
  const tf = await import("@huggingface/transformers");
  const wasm = tf.env.backends.onnx.wasm;
  if (wasm) {
    wasm.wasmPaths = { mjs: "/ort/ort-wasm-simd-threaded.mjs", wasm: "/ort/ort-wasm-simd-threaded.wasm" };
    // Threads need cross-origin isolation, which this app doesn't enable.
    wasm.numThreads = 1;
  }
  tf.env.allowLocalModels = false;
  const pipe = await tf.pipeline("background-removal", CUTOUT_MODEL, {
    device: "wasm",
    dtype: "fp32",
    progress_callback: (info: { status: string; loaded?: number; total?: number }) => {
      if (info.status === "progress_total" && info.total) onProgress({ phase: "loading", fraction: Math.min(1, (info.loaded ?? 0) / info.total) });
    },
  });
  return pipe as unknown as Segmenter;
}

/** Returns a PNG of `image` with the background made transparent. */
export async function removeBackground(image: Blob, onProgress: (p: CutoutProgress) => void): Promise<Blob> {
  onProgress({ phase: "loading", fraction: null });
  if (!segmenter) {
    segmenter = load(onProgress);
    // A failed load (offline, blocked) should be retryable.
    segmenter.catch(() => {
      segmenter = null;
    });
  }
  let run: Segmenter;
  try {
    run = await segmenter;
  } catch (e) {
    throw new Error(
      `Couldn't load the background removal model from Hugging Face. Check the internet connection and try again.${e instanceof Error && e.message ? ` (${e.message.slice(0, 160)})` : ""}`,
    );
  }
  onProgress({ phase: "processing", fraction: null });
  const { RawImage } = await import("@huggingface/transformers");
  const input = await RawImage.fromBlob(image);
  const out = await run(input);
  const result = (Array.isArray(out) ? out[0] : out) as InstanceType<typeof RawImage>;
  if (!result || result.channels !== 4) throw new Error("Background removal returned no transparency.");
  const png = (await result.toBlob("image/png")) as Blob;
  return png;
}
