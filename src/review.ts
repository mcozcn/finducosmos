import { basename, dirname } from "node:path";
import { z } from "zod";
import type { AskJson } from "./claude.js";
import type { CarouselContent } from "./types.js";

export const ReviewSchema = z.object({
  problems: z
    .array(z.object({
      card: z.number().int().describe("1-based card number"),
      detail: z.string().describe("What a reader would notice, in Turkish, one short sentence"),
    }))
    .describe("Only real problems a reader would notice; empty if the cards look right"),
  coverPictureBad: z
    .boolean()
    .describe("true if the picture itself (as on the cover) has visible defects such as black blocks, missing patches, borders, labels or heavy artifacts, or is a collage/diagram of several panels separated by lines"),
  badPictureCards: z
    .array(z.number().int())
    .describe("Info cards (1-based) whose picture area is mostly empty, blurry, shows defects such as black blocks, or shows a different object than the card's text describes (labelled diagrams that illustrate the text are fine)"),
});
export type Review = z.infer<typeof ReviewSchema>;

const SYSTEM = `You are the last check before a Turkish Instagram carousel about space is posted.
Open every card image with the Read tool and look at it as a Turkish reader on a phone would.
Report only things a reader would notice as wrong or odd:
- stray or meaningless characters, symbols, numbering or HTML; broken Turkish letters (ş ğ ı İ ç ö ü)
- text that is cut off, overflows, overlaps lines or the picture, or is hard to read against the picture (including the small top bar)
- emoji or decorations that look out of place
- a picture that shows a different object than the text describes, or a picture area that is empty, blurry or has defects (black blocks, broken borders). On info cards, labels, diagrams and simulations are fine when they illustrate the card's text.
- a cover picture that is a collage or diagram: several panels separated by lines, or a line running through the title
- two info cards showing the same picture area
- wrong or missing image credit lines
Info cards may show the cover picture, a zoomed region of it, or a different NASA picture chosen for that card's text; judge whether each fits its own card.
Do not report taste preferences. Write each problem in Turkish.`;

export async function reviewCards(args: { askJson: AskJson; files: string[]; content: CarouselContent }): Promise<Review> {
  const dir = dirname(args.files[0]);
  const lines = args.files.map((f, i) => {
    const what = i === 0 ? "cover" : i === args.files.length - 1 ? "closing card" : `info card: ${args.content.slides[i - 1]?.body ?? ""}`;
    return `${i + 1}. ${f} (${basename(f)}, ${what})`;
  });
  const user = `Review these ${args.files.length} cards, in order:\n${lines.join("\n")}`;
  return args.askJson({ schema: ReviewSchema, system: SYSTEM, user, readDirs: [dir] });
}
