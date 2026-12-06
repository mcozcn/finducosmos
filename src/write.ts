import type { AskJson } from "./claude.js";
import { CarouselSchema } from "./schemas.js";
import type { CarouselContent, SourceMaterial, TopicChoice } from "./types.js";
import { verifyCarousel } from "./verify.js";

const SYSTEM = `You write Turkish Instagram carousel posts for a space and astronomy page.
Use ONLY facts stated in the provided NASA source text. Do not add any number, date, name or claim that is not in the source.
If the source does not support a detail, leave it out rather than guessing.
Tone: curious, clear, friendly; natural Turkish; no clickbait lies.
No emoji anywhere in the title, slide headings or slide bodies. The caption may use at most two emoji.
Each info slide gets its own picture, so do not write "this image" / "bu görüntüde" on info slides; give each slide 2-3 varied image searches (one specific, one broader; for a spacecraft or mission also '<name> artist concept') for a picture of exactly what it says.
Structure: a hook headline for the cover, then 2-3 short info slides that each teach one idea, building on each other.`;

/** The text for this topic could not be written within the rules; another topic may work. */
export class WriteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WriteError";
  }
}

const MAX_BODY = 180;
export const HASHTAGS_MIN = 8;
export const HASHTAGS_MAX = 12;

interface ShapeProblem { message: string; fatal: boolean }

/** Rules the schema cannot enforce. Fatal ones break the slides; the rest are fixed up after one rewrite. */
export function shapeProblems(c: CarouselContent): ShapeProblem[] {
  const problems: ShapeProblem[] = [];
  if (c.slides.length < 2 || c.slides.length > 3) problems.push({ message: `Carousel must have 2-3 slides, got ${c.slides.length}`, fatal: true });
  for (const s of c.slides) {
    if (s.body.length > MAX_BODY) problems.push({ message: `Slide body exceeds ${MAX_BODY} characters (${s.body.length}): ${s.body.slice(0, 40)}…`, fatal: true });
  }
  if (c.hashtags.length < HASHTAGS_MIN || c.hashtags.length > HASHTAGS_MAX) {
    problems.push({ message: `Hashtags must be ${HASHTAGS_MIN}-${HASHTAGS_MAX}, got ${c.hashtags.length}`, fatal: false });
  }
  return problems;
}

export async function writeCarousel(args: {
  askJson: AskJson;
  topic: TopicChoice;
  source: SourceMaterial;
  feedback?: string[];
}): Promise<CarouselContent> {
  const ask = (shapeFeedback: string[]) => {
    const parts = [
      `TOPIC: ${args.topic.titleTr}`,
      `NASA SOURCE TEXT:\n${args.source.text}`,
    ];
    if (args.feedback?.length) {
      parts.push(`A fact checker rejected these sentences as unsupported by the source. Drop the claims in them entirely; do not restate the same facts in other words. Fill the space with other facts that the source states plainly:\n${args.feedback.map((f) => `- ${f}`).join("\n")}`);
    }
    if (shapeFeedback.length) {
      parts.push(`Your previous draft broke these format rules. Fix them:\n${shapeFeedback.map((f) => `- ${f}`).join("\n")}`);
    }
    return args.askJson({ schema: CarouselSchema, system: SYSTEM, user: parts.join("\n\n") });
  };

  let c = await ask([]);
  let problems = shapeProblems(c);
  if (problems.length) {
    c = await ask(problems.map((p) => p.message));
    problems = shapeProblems(c);
  }
  const fatal = problems.find((p) => p.fatal);
  if (fatal) throw new WriteError(fatal.message);
  if (problems.length) console.warn(`Accepting carousel with: ${problems.map((p) => p.message).join("; ")}`);
  return {
    ...c,
    title: stripEmoji(c.title),
    slides: c.slides.map((s) => ({
      ...(s.heading ? { heading: stripEmoji(s.heading) } : {}),
      body: stripEmoji(s.body),
      ...(s.imageQueriesEn?.length ? { imageQueriesEn: s.imageQueriesEn } : {}),
    })),
    hashtags: c.hashtags.slice(0, HASHTAGS_MAX),
  };
}

/** Slides are typeset text; emoji render as off-topic coloured blobs there, so they are removed whatever the model wrote. */
export function stripEmoji(s: string): string {
  return s
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F3FB}-\u{1F3FF}\u200D\uFE0E\uFE0F\u20E3]/gu, "")
    .replace(/\s+([.,!?;:])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const MAX_WRITE_ATTEMPTS = 3;

export interface Verification {
  supported: boolean;
  unsupported: string[];
  attempts: number;
}

export async function writeVerifiedCarousel(args: {
  askJson: AskJson;
  topic: TopicChoice;
  source: SourceMaterial;
}): Promise<{ content: CarouselContent; verification: Verification }> {
  // Every rejected sentence stays in the feedback, so a rewrite cannot slip an earlier claim back in.
  const rejected: string[] = [];
  let last: string[] = [];
  for (let attempt = 1; attempt <= MAX_WRITE_ATTEMPTS; attempt++) {
    const content = await writeCarousel({ ...args, feedback: rejected.length ? [...rejected] : undefined });
    const v = await verifyCarousel({ askJson: args.askJson, content, sourceText: args.source.text });
    if (v.supported) return { content, verification: { supported: true, unsupported: v.unsupported, attempts: attempt } };
    last = v.unsupported;
    for (const s of v.unsupported) if (!rejected.includes(s)) rejected.push(s);
  }
  throw new WriteError(`Carousel failed fact verification ${MAX_WRITE_ATTEMPTS} times: ${last.join(" | ")}`);
}
