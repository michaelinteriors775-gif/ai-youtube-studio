/** Style presets: text added to the prompt, plus things to avoid. Plain prompt text, so they work with every model. */
export interface StylePreset {
  id: string;
  label: string;
  prompt: string;
  avoid: string;
}

export const STYLE_PRESETS: StylePreset[] = [
  { id: "none", label: "No preset", prompt: "", avoid: "" },
  { id: "cinematic", label: "Cinematic", prompt: "cinematic film still, dramatic lighting, shallow depth of field, rich colour grading, 35mm lens", avoid: "text, watermark, blurry" },
  { id: "documentary", label: "Documentary photo", prompt: "documentary photograph, natural light, realistic, high detail, authentic textures", avoid: "illustration, cartoon, text, watermark" },
  { id: "historical", label: "Historical painting", prompt: "historical oil painting, museum quality, classical composition, visible brushwork", avoid: "photo, modern objects, text" },
  { id: "2d", label: "2D flat illustration", prompt: "flat 2D vector illustration, clean shapes, bold limited colour palette, minimal shading", avoid: "photo, 3D, text" },
  { id: "3d", label: "3D render", prompt: "stylised 3D render, soft global illumination, appealing characters, high detail", avoid: "photo, flat, text" },
  { id: "anime", label: "Anime", prompt: "anime style illustration, cel shading, vibrant colours, detailed background", avoid: "photo, 3D, text" },
  { id: "comic", label: "Comic book", prompt: "comic book art, bold ink outlines, halftone shading, dynamic composition", avoid: "photo, speech bubbles, text" },
  { id: "watercolor", label: "Watercolour", prompt: "watercolour painting, soft washes, visible paper texture, gentle colours", avoid: "photo, hard edges, text" },
  { id: "whiteboard", label: "Whiteboard sketch", prompt: "whiteboard explainer style, black marker line drawing on a plain white background, simple hand-drawn sketch", avoid: "colour, shading, photo, text" },
  { id: "stick", label: "Stick figures", prompt: "simple stick figure drawing, black lines on a white background, minimal and humorous", avoid: "colour, realistic, shading, text" },
  { id: "pixel", label: "Pixel art", prompt: "16-bit pixel art, crisp pixels, limited palette", avoid: "blurry, photo, text" },
];

export function stylePreset(id: string): StylePreset {
  return STYLE_PRESETS.find((s) => s.id === id) ?? STYLE_PRESETS[0];
}

/** The prompt the model receives (before the avoid-list), as shown to the user. */
export function styledPrompt(prompt: string, styleId: string): string {
  const s = stylePreset(styleId);
  const p = prompt.trim();
  return s.prompt ? `${p}\n\nStyle: ${s.prompt}` : p;
}

/** Avoid-list combining the preset's and the user's own, without duplicates. */
export function combinedAvoid(styleId: string, own: string): string {
  const parts = [...stylePreset(styleId).avoid.split(","), ...own.split(",")].map((x) => x.trim()).filter(Boolean);
  return [...new Map(parts.map((p) => [p.toLowerCase(), p])).values()].join(", ");
}
