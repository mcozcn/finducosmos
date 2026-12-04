import { describe, it, expect, vi } from "vitest";
import { createGeminiImageModel, generateFallbackImage } from "../src/imagegen.js";

describe("generateFallbackImage", () => {
  it("builds a no-text photoreal prompt from the topic and source", async () => {
    const generate = vi.fn(async (_prompt: string) => Buffer.from("img"));
    const out = await generateFallbackImage(
      { category: "black_holes", titleTr: "Olay ufku", searchQueryEn: "black hole event horizon", useApod: false },
      "A black hole is a region of spacetime where gravity is so strong that nothing can escape.",
      { generate },
    );
    expect(out.toString()).toBe("img");
    const prompt = generate.mock.calls[0][0] as string;
    expect(prompt).toContain("black hole event horizon");
    expect(prompt).toContain("no text");
    expect(prompt).toContain("3:4");
  });
});

describe("createGeminiImageModel", () => {
  const ok = { candidates: [{ content: { parts: [{ inlineData: { data: Buffer.from("png").toString("base64") } }] } }] };

  it("returns the inline image and asks for a 3:4 image", async () => {
    const generateContent = vi.fn(async (_r: any) => ok);
    const model = createGeminiImageModel("k", { generateContent } as any, 1);
    expect((await model.generate("p")).toString()).toBe("png");
    expect(generateContent.mock.calls[0][0].config.imageConfig.aspectRatio).toBe("3:4");
  });

  it("names the finishReason and does not retry a safety block", async () => {
    const generateContent = vi.fn(async () => ({ candidates: [{ finishReason: "IMAGE_SAFETY", content: { parts: [] } }] }));
    const model = createGeminiImageModel("k", { generateContent } as any, 1);
    await expect(model.generate("p")).rejects.toThrow("finishReason IMAGE_SAFETY");
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it("names a blocked prompt", async () => {
    const generateContent = vi.fn(async () => ({ promptFeedback: { blockReason: "PROHIBITED_CONTENT" } }));
    const model = createGeminiImageModel("k", { generateContent } as any, 1);
    await expect(model.generate("p")).rejects.toThrow("prompt blocked: PROHIBITED_CONTENT");
    expect(generateContent).toHaveBeenCalledTimes(1);
  });

  it("retries when no image came back for a non-safety reason", async () => {
    const generateContent = vi.fn()
      .mockResolvedValueOnce({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "sorry" }] } }] })
      .mockResolvedValueOnce(ok);
    const model = createGeminiImageModel("k", { generateContent } as any, 1);
    expect((await model.generate("p")).toString()).toBe("png");
    expect(generateContent).toHaveBeenCalledTimes(2);
  });
});
