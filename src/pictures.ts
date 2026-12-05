import { z } from "zod";
import type { AskJson } from "./claude.js";
import type { NasaClient } from "./nasa.js";
import type { SlidePicture } from "./render/editorial.js";
import { downloadPicture, searchPictures, type PictureCandidate, type SizeOf } from "./sources.js";
import type { CarouselContent, SourceMaterial } from "./types.js";

/** What each info slide shows: the cover picture whole, a detail of it, or another NASA picture. */
export const COVER_WHOLE = "cover-whole";
export const COVER_DETAIL = "cover-detail";

const PER_QUERY = 6;

export const PictureChoiceSchema = z.object({
  choices: z.array(z.object({
    slide: z.number().int().describe("1-based info slide number"),
    pick: z.string().describe(`A candidate id, or "${COVER_DETAIL}" or "${COVER_WHOLE}"`),
    reason: z.string().describe("One short sentence: what the picture shows and why it fits the slide"),
  })),
});

const SYSTEM = `You are the picture editor of a Turkish Instagram carousel about space. Each info slide needs the picture that best shows what that slide says.
For each slide pick ONE of:
- a candidate id, only if its title and description show that the picture depicts exactly what the slide talks about (the same object, spacecraft, event or diagram). A picture of a different object that is merely related is wrong: it would mislead readers.
- "${COVER_DETAIL}": a zoomed region of the cover picture, only if the cover picture is rich in detail across its area.
- "${COVER_WHOLE}": the cover picture as a whole, when nothing fits better (always right for a mostly empty picture such as a tiny dot in dark space).
Never use the same candidate for two slides. Prefer variety only when the picture still fits.`;

const QuerySchema = z.object({
  slides: z.array(z.object({
    slide: z.number().int().describe("1-based info slide number"),
    searches: z.array(z.string()).describe("1-2 short English NASA Image Library searches (2-5 words)"),
  })),
});

/** Image searches for slides written without them (older posts, or a model that left them out). */
async function withImageQueries(askJson: AskJson, content: CarouselContent): Promise<CarouselContent> {
  if (content.slides.every((s) => s.imageQueriesEn?.length)) return content;
  try {
    const { slides } = await askJson({
      schema: QuerySchema,
      system: "For each Turkish slide, give 1-2 short English NASA Image Library searches for a picture of exactly what the slide talks about.",
      user: content.slides.map((s, i) => `SLIDE ${i + 1}: ${[s.heading, s.body].filter(Boolean).join(" — ")}`).join("\n"),
    });
    return {
      ...content,
      slides: content.slides.map((s, i) => (s.imageQueriesEn?.length ? s : { ...s, imageQueriesEn: slides.find((x) => x.slide === i + 1)?.searches ?? [] })),
    };
  } catch (err) {
    console.warn(`Image search suggestions failed: ${(err as Error).message}`);
    return content;
  }
}

export interface SlidePictureChoice {
  picture: SlidePicture;
  /** For content.json and the caption. */
  meta: { pick: string; reason: string; sourceUrl?: string; credit?: string };
}

/** Finds and picks a picture for every info slide; falls back to the cover picture whenever a pick cannot be used. */
export async function chooseSlidePictures(args: {
  askJson: AskJson;
  nasa: NasaClient;
  sizeOf?: SizeOf;
  content: CarouselContent;
  source: SourceMaterial;
}): Promise<SlidePictureChoice[]> {
  const slides = (await withImageQueries(args.askJson, args.content)).slides;
  const fallback = (reason: string): SlidePictureChoice => ({ picture: { kind: "detail" }, meta: { pick: COVER_DETAIL, reason } });

  // Candidates per slide, never the cover's own item, each id offered once.
  const seen = new Set<string>([args.source.sourceUrl]);
  const perSlide: PictureCandidate[][] = [];
  for (const s of slides) {
    const found: PictureCandidate[] = [];
    for (const q of (s.imageQueriesEn ?? []).slice(0, 2)) {
      try {
        for (const c of await searchPictures(q, args.nasa, PER_QUERY)) {
          if (!seen.has(c.sourceUrl)) { seen.add(c.sourceUrl); found.push(c); }
        }
      } catch (err) {
        console.warn(`Picture search "${q}" failed: ${(err as Error).message}`);
      }
    }
    perSlide.push(found);
  }

  const user = [
    `COVER PICTURE (source text): ${args.source.text.slice(0, 700)}`,
    ...slides.map((s, i) => [
      `SLIDE ${i + 1}: ${[s.heading, s.body].filter(Boolean).join(" — ")}`,
      ...(perSlide[i].length
        ? perSlide[i].map((c) => `  candidate ${c.id}: ${c.title} — ${c.description.slice(0, 350)}`)
        : ["  (no candidates)"]),
    ].join("\n")),
  ].join("\n\n");

  let choices: z.infer<typeof PictureChoiceSchema>["choices"];
  try {
    ({ choices } = await args.askJson({ schema: PictureChoiceSchema, system: SYSTEM, user }));
  } catch (err) {
    console.warn(`Picture choice failed: ${(err as Error).message}`);
    return slides.map(() => fallback("picture choice failed"));
  }

  const byId = new Map(perSlide.flat().map((c) => [c.id, c]));
  const used = new Set<string>();
  const out: SlidePictureChoice[] = [];
  for (let i = 0; i < slides.length; i++) {
    const ch = choices.find((c) => c.slide === i + 1);
    if (!ch) { out.push(fallback("no choice")); continue; }
    if (ch.pick === COVER_WHOLE) { out.push({ picture: { kind: "whole" }, meta: { pick: ch.pick, reason: ch.reason } }); continue; }
    const cand = byId.get(ch.pick);
    if (!cand || used.has(cand.id)) { out.push({ picture: { kind: "detail" }, meta: { pick: COVER_DETAIL, reason: ch.reason } }); continue; }
    used.add(cand.id);
    const image = await downloadPicture(cand.id, cand.manifestUrl, args.nasa, args.sizeOf);
    if (!image) { out.push(fallback(`${cand.id} could not be used`)); continue; }
    out.push({
      picture: { kind: "own", image, credit: cand.credit },
      meta: { pick: cand.id, reason: ch.reason, sourceUrl: cand.sourceUrl, credit: cand.credit },
    });
  }
  return out;
}
