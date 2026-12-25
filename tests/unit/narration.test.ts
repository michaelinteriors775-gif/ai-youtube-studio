import { describe, expect, it } from "vitest";
import { splitSentences } from "@/lib/voice/narration";

describe("narration sentences", () => {
  it("splits on sentence ends and joins very short ones", () => {
    const parts = splitSentences("Hi. This is the first full sentence. And here is a second one!");
    expect(parts[0].startsWith("Hi.")).toBe(true);
    expect(parts.join(" ")).toBe("Hi. This is the first full sentence. And here is a second one!");
  });

  it("never returns a segment longer than the voice limit", () => {
    const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(" ");
    const parts = splitSentences(long);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(600);
    expect(parts.join(" ")).toBe(long);
  });
});
