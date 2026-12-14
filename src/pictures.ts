import { z } from "zod";
import type { AskJson } from "./claude.js";
import type { NasaClient } from "./nasa.js";
import type { SlidePicture } from "./render/text.js";
import { downloadPicture, searchPictures, SLIDE_MIN_SHORT_EDGE, type PictureCandidate, type SizeOf } from "./sources.js";
import type { ReelContent, SourceMaterial, StoryScene } from "./types.js";

/** What each scene shows: the cover picture whole, a detail of it, or another NASA picture. */
export const COVER_WHOLE = "cover-whole";
export const COVER_DETAIL = "cover-detail";

const PER_QUERY = 6;

export const PictureChoiceSchema = z.object({
  choices: z.array(z.object({
    scene: z.number().int().describe("1-based scene number"),
    picks: z.array(z.string()).describe(`Up to 3 options, best first: candidate ids, then optionally "${COVER_DETAIL}" or "${COVER_WHOLE}"`),
    reason: z.string().describe("One short sentence: what the first pick shows and why it fits the scene"),
  })),
});

const SYSTEM = `You are the picture editor of an English Instagram Reel about space. Each scene needs the picture that best shows what that scene says.
For each scene list up to 3 options, best first (later ones are used if an earlier picture cannot be downloaded or is rejected). Options:
- a candidate id, if its title and description show that the picture depicts what the scene talks about: the same object, the spacecraft or instrument the scene is about (a photo or an artist concept of it), the event, or a diagram/simulation of it. Example: a scene about Voyager 1 switching its cameras off fits an artist concept of Voyager 1.
  A picture of a different object that is merely related is wrong (e.g. another nebula under text about the Eagle Nebula): it would mislead readers.
- "${COVER_DETAIL}": a zoomed region of the cover picture, only if the cover picture is rich in detail across its area.
- "${COVER_WHOLE}": the cover picture as a whole, when nothing fits better (always right for a mostly empty picture such as a tiny dot in dark space).
Never use the same candidate for two scenes. The cover picture is already shown on the cover, so use "${COVER_WHOLE}" for at most one scene and list candidates before it whenever one fits.`;

/** What a scene says, for the picture prompts. */
const sceneText = (s: StoryScene) => `${s.label} — ${s.lines.join(" ")}`;

const QuerySchema = z.object({
  scenes: z.array(z.object({
    scene: z.number().int().describe("1-based scene number"),
    searches: z.array(z.string()).describe("2-3 varied English NASA Image Library searches (2-5 words each): one specific, one broader; for a spacecraft or mission also one like '<name> artist concept'"),
  })),
});

/** Image searches for scenes written without them (a model that left them out). */
async function withImageQueries(askJson: AskJson, content: ReelContent): Promise<ReelContent> {
  if (content.scenes.every((s) => s.imageQueriesEn?.length)) return content;
  try {
    const { scenes } = await askJson({
      schema: QuerySchema,
      system: "For each scene of an English Instagram Reel, give 2-3 varied English NASA Image Library searches (2-5 words each): one specific, one broader; for a spacecraft or mission also one like '<name> artist concept', for a picture of exactly what the scene talks about.",
      user: content.scenes.map((s, i) => `SCENE ${i + 1}: ${sceneText(s)}`).join("\n"),
    });
    return {
      ...content,
      scenes: content.scenes.map((s, i) => (s.imageQueriesEn?.length ? s : { ...s, imageQueriesEn: scenes.find((x) => x.scene === i + 1)?.searches ?? [] })),
    };
  } catch (err) {
    console.warn(`Image search suggestions failed: ${(err as Error).message}`);
    return content;
  }
}

export interface SlidePictureChoice {
  picture: SlidePicture;
  /**
   * For content.json and the caption. replaced: the pick the reviewer rejected before this one;
   * searches / offered: what was searched and which candidates the editor saw, to see why a scene got its picture.
   */
  meta: { pick: string; reason: string; sourceUrl?: string; credit?: string; replaced?: string; searches?: string[]; offered?: string[] };
}

const RetrySchema = z.object({
  searches: z.array(z.string()).describe("2-3 new English NASA Image Library searches (2-5 words each)"),
});

const RETRY_SYSTEM = `The earlier NASA Image Library searches for this scene of an English Instagram Reel found no usable picture.
Give 2-3 NEW, different searches for a picture of exactly what the scene talks about: the spacecraft, instrument, mission or object itself,
an artist concept of it ("<name> artist concept"), or a diagram of it. Do not repeat the earlier searches.`;

export interface SlidePictures {
  pictures: SlidePictureChoice[];
  /** The next option for scene i (0-based) after its picture was rejected; the whole cover picture once options run out. */
  replace(i: number): Promise<SlidePictureChoice>;
}

const whole = (reason: string): SlidePictureChoice => ({ picture: { kind: "whole" }, meta: { pick: COVER_WHOLE, reason } });
const detail = (reason: string): SlidePictureChoice => ({ picture: { kind: "detail" }, meta: { pick: COVER_DETAIL, reason } });

/** Finds and picks a picture for every scene, keeping the editor's ranked options for later replacements. */
export async function chooseSlidePictures(args: {
  askJson: AskJson;
  nasa: NasaClient;
  sizeOf?: SizeOf;
  content: ReelContent;
  source: SourceMaterial;
}): Promise<SlidePictures> {
  const scenes = (await withImageQueries(args.askJson, args.content)).scenes;

  // Candidates per scene, never the cover's own item. A candidate may be offered to several scenes
  // (the editor decides where it fits best) but is used in one scene only.
  const search = async (queries: string[], already: PictureCandidate[] = []): Promise<PictureCandidate[]> => {
    const seen = new Set<string>([args.source.sourceUrl, ...already.map((c) => c.sourceUrl)]);
    const found: PictureCandidate[] = [];
    for (const q of queries.slice(0, 3)) {
      try {
        for (const c of await searchPictures(q, args.nasa, PER_QUERY)) {
          if (!seen.has(c.sourceUrl)) { seen.add(c.sourceUrl); found.push(c); }
        }
      } catch (err) {
        console.warn(`Picture search "${q}" failed: ${(err as Error).message}`);
      }
    }
    return found;
  };
  const searched = scenes.map((s) => (s.imageQueriesEn ?? []).slice(0, 3));
  const perScene: PictureCandidate[][] = [];
  // A news article's own pictures show exactly what the story is about: offer them to every scene, first.
  const extras: PictureCandidate[] = (args.source.extraPictures ?? []).map((p) => ({
    id: p.id, title: p.title, description: p.description || p.title, credit: p.credit, sourceUrl: p.url, manifestUrl: "", image: p.image,
  }));
  for (const q of searched) perScene.push([...extras, ...(await search(q, extras))]);

  const cover = `COVER PICTURE (source text): ${args.source.text.slice(0, 700)}`;
  const listing = (n: number, i: number) => [
    `SCENE ${n}: ${sceneText(scenes[i])}`,
    ...(perScene[i].length
      ? perScene[i].map((c) => `  candidate ${c.id}: ${c.title} — ${c.description.slice(0, 350)}`)
      : ["  (no candidates)"]),
  ].join("\n");
  const user = [cover, ...scenes.map((_, i) => listing(i + 1, i))].join("\n\n");

  let choices: z.infer<typeof PictureChoiceSchema>["choices"] | null = null;
  try {
    ({ choices } = await args.askJson({ schema: PictureChoiceSchema, system: SYSTEM, user }));
  } catch (err) {
    console.warn(`Picture choice failed: ${(err as Error).message}`);
  }

  const byId = new Map<string, PictureCandidate>(perScene.flat().map((c) => [c.id, c]));
  const pictures: SlidePictureChoice[] = [];
  const used = new Set<string>();
  const queue = scenes.map((_, i) => [...(choices?.find((c) => c.scene === i + 1)?.picks ?? [])]);
  const reasons = scenes.map((_, i) => choices?.find((c) => c.scene === i + 1)?.reason ?? "");

  /** Whether some scene other than i already shows the whole cover picture. */
  const wholeElsewhere = (i: number) => pictures.some((p, j) => j !== i && p.picture.kind === "whole");

  /** Takes scene i's next usable option; null when none is left. The whole cover is shown in one scene at most. */
  const next = async (i: number): Promise<SlidePictureChoice | null> => {
    while (queue[i].length) {
      const pick = queue[i].shift()!;
      if (pick === COVER_WHOLE) {
        if (wholeElsewhere(i) && queue[i].length) continue;
        return whole(reasons[i]);
      }
      if (pick === COVER_DETAIL) return detail(reasons[i]);
      const cand = byId.get(pick);
      if (!cand || used.has(cand.id)) continue;
      used.add(cand.id);
      const image = cand.image ?? (await downloadPicture(cand.id, cand.manifestUrl, args.nasa, args.sizeOf, SLIDE_MIN_SHORT_EDGE))?.image;
      if (!image) continue;
      return { picture: { kind: "own", image, credit: cand.credit }, meta: { pick: cand.id, reason: reasons[i], sourceUrl: cand.sourceUrl, credit: cand.credit } };
    }
    return null;
  };

  /**
   * Second chance for scene i, once: new searches (spacecraft, artist concept, diagram), then the editor picks again
   * for this scene only. Null when that finds nothing usable either.
   */
  const retried = new Set<number>();
  const retry = async (i: number): Promise<SlidePictureChoice | null> => {
    if (retried.has(i)) return null;
    retried.add(i);
    try {
      const { searches } = await args.askJson({
        schema: RetrySchema, system: RETRY_SYSTEM,
        user: `SCENE: ${sceneText(scenes[i])}\nEarlier searches: ${searched[i].join("; ") || "(none)"}`,
      });
      const fresh = (searches ?? []).filter((q) => !searched[i].includes(q));
      searched[i].push(...fresh);
      const found = (await search(fresh, perScene[i])).filter((c) => !used.has(c.id));
      if (!found.length) return null;
      perScene[i].push(...found);
      for (const c of found) byId.set(c.id, c);
      const note = "The cover picture is already shown in another scene. Pick the best candidate that shows this scene's subject (object, spacecraft, instrument, event or diagram); list none only if every candidate shows a different object.";
      const r = await args.askJson({ schema: PictureChoiceSchema, system: SYSTEM, user: [cover, listing(1, i), note].join("\n\n") });
      const ch = r.choices?.find((c) => c.scene === 1);
      // Only real candidates here: the cover options were already considered for this scene.
      queue[i] = (ch?.picks ?? []).filter((p) => p !== COVER_WHOLE && p !== COVER_DETAIL);
      reasons[i] = ch?.reason ?? reasons[i];
      return await next(i);
    } catch (err) {
      console.warn(`Second picture search for scene ${i + 1} failed: ${(err as Error).message}`);
      return null;
    }
  };

  for (let i = 0; i < scenes.length; i++) {
    if (!choices || !queue[i].length) { pictures.push(detail("no picture chosen")); continue; }
    let r = await next(i);
    // Nothing usable, or the whole cover again: search once more for this scene before settling.
    if (!r || (r.picture.kind === "whole" && wholeElsewhere(i))) r = (await retry(i)) ?? r;
    pictures.push(r ?? whole("no listed picture could be used"));
  }
  const withTrace = (i: number, r: SlidePictureChoice): SlidePictureChoice =>
    ({ ...r, meta: { ...r.meta, searches: [...searched[i]], offered: perScene[i].map((c) => c.id) } });
  pictures.forEach((r, i) => { pictures[i] = withTrace(i, r); });
  return {
    pictures,
    replace: async (i) => {
      const replaced = pictures[i]?.meta.pick;
      const r = (await next(i)) ?? (await retry(i)) ?? whole("reviewer rejected the picture");
      return withTrace(i, { ...r, meta: { ...r.meta, ...(replaced ? { replaced } : {}) } });
    },
  };
}
