import { dirname } from "node:path";
import { z } from "zod";
import type { AskJson } from "./claude.js";
import type { ReelFrame } from "./render/reel.js";

export const ReviewSchema = z.object({
  problems: z
    .array(z.object({
      frame: z.number().int().describe("1-based still number"),
      detail: z.string().describe("What a viewer would notice, in Turkish, one short sentence"),
    }))
    .describe("Only real problems a viewer would notice; empty if the stills look right"),
  coverPictureBad: z
    .boolean()
    .describe("true if the cover picture itself has visible defects such as black blocks, missing patches, borders, labels or heavy artifacts, or is a collage/diagram of several panels separated by lines"),
  badPictureScenes: z
    .array(z.number().int())
    .describe("Scenes (1-based scene numbers) whose picture is mostly empty, blurry, shows defects such as black blocks, or shows a different object than the scene's line describes (labelled diagrams that illustrate the line are fine)"),
});
export type Review = z.infer<typeof ReviewSchema>;

const SYSTEM = `You are the last check before a vertical Instagram Reel about space is posted.
You get stills taken from the rendered video: the cover, one from each scene and the closing card. The on-screen text is in English.
Open every still with the Read tool and look at it as a viewer on a phone would.
Report only things a viewer would notice as wrong or odd:
- broken letters, or stray characters, symbols or HTML
- text that is cut off, overflows, overlaps other text, or is hard to read on the picture
- a picture that shows a different object than the line describes (labels, diagrams and simulations are fine when they illustrate the line)
- a picture that is empty, blurry or defective (black blocks, broken borders), or a collage of several panels separated by lines
- two scenes showing the same picture area
- a wrong or missing image credit
Scenes may show the cover picture, a zoomed region of it, or a different NASA picture chosen for that scene's line; judge whether each fits its own line.
Do not report taste preferences. Write each problem in Turkish.`;

export async function reviewFrames(args: { askJson: AskJson; frames: Array<ReelFrame & { file: string }> }): Promise<Review> {
  const lines = args.frames.map((f, i) => {
    const what = f.what === "cover" ? "cover" : f.what === "closing" ? "closing card" : `scene ${f.scene}: ${f.text}`;
    return `${i + 1}. ${f.file} (${what})`;
  });
  const user = `Review these ${args.frames.length} stills from the Reel, in order:\n${lines.join("\n")}`;
  return args.askJson({ schema: ReviewSchema, system: SYSTEM, user, readDirs: [dirname(args.frames[0].file)] });
}
