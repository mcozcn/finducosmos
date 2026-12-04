import { GoogleGenAI } from "@google/genai";
import { GEMINI_IMAGE_MODEL } from "./config.js";
import { withRetry } from "./retry.js";
import type { TopicChoice } from "./types.js";

export interface ImageModel { generate(prompt: string): Promise<Buffer> }

type GenerateContent = Pick<GoogleGenAI["models"], "generateContent">;

export function createGeminiImageModel(apiKey: string, models: GenerateContent = new GoogleGenAI({ apiKey }).models, baseMs?: number): ImageModel {
  return {
    generate: (prompt) =>
      withRetry(async () => {
        const res = await models.generateContent({
          model: GEMINI_IMAGE_MODEL,
          contents: prompt,
          config: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "3:4" } },
        });
        const candidate = res.candidates?.[0];
        const part = candidate?.content?.parts?.find((p) => p.inlineData?.data);
        if (!part?.inlineData?.data) {
          const blocked = res.promptFeedback?.blockReason;
          const reason = blocked ? `prompt blocked: ${blocked}` : candidate?.finishReason ? `finishReason ${candidate.finishReason}` : "no candidates";
          // A safety block repeats for the same prompt, so retrying only burns quota.
          const permanent = Boolean(blocked) || /SAFETY|PROHIBITED|BLOCKLIST|SPII|RECITATION/.test(String(candidate?.finishReason ?? ""));
          throw Object.assign(new Error(`Gemini returned no image (${reason})`), { permanent });
        }
        return Buffer.from(part.inlineData.data, "base64");
      }, { label: "Gemini image", baseMs }),
  };
}

export async function generateFallbackImage(topic: TopicChoice, sourceText: string, model: ImageModel): Promise<Buffer> {
  const prompt = [
    `Photorealistic astronomy image of: ${topic.searchQueryEn}.`,
    `Scientific context: ${sourceText.slice(0, 600)}`,
    "Style: deep space, realistic lighting like a NASA telescope image, dark background, rich detail.",
    "Composition: vertical 3:4, main subject in the upper-middle, darker lower third for overlaid text.",
    "Absolutely no text, letters, logos, watermarks or borders.",
  ].join("\n");
  return model.generate(prompt);
}
