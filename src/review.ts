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
  imageMismatchCards: z
    .array(z.number().int())
    .describe("Info cards (1-based card numbers) whose picture clearly shows something other than what the card's text is about"),
});
export type Review = z.infer<typeof ReviewSchema>;

const SYSTEM = `You are the last check before a Turkish Instagram carousel about space is posted.
Open every card image with the Read tool and look at it as a Turkish reader on a phone would.
Report only things a reader would notice as wrong or odd:
- stray or meaningless characters, symbols or numbering; broken Turkish letters (ş ğ ı İ ç ö ü)
- text that is cut off, overflows, overlaps the picture or is hard to read
- emoji or decorations that look out of place
- a picture that clearly does not match the card's text, or the same picture shown again where a different one was expected
- wrong or missing image credit lines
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
