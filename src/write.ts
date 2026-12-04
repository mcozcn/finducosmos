import type { AskJson } from "./claude.js";
import { CarouselSchema } from "./schemas.js";
import type { CarouselContent, SourceMaterial, TopicChoice } from "./types.js";
import { verifyCarousel } from "./verify.js";

const SYSTEM = `You write Turkish Instagram carousel posts for a space and astronomy page.
Use ONLY facts stated in the provided NASA source text. Do not add any number, date, name or claim that is not in the source.
If the source does not support a detail, leave it out rather than guessing.
Tone: curious, clear, friendly; natural Turkish; at most one emoji per slide; no clickbait lies.
Structure: a hook headline for the cover, then 2-3 short info slides that each teach one idea, building on each other.`;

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
      parts.push(`A fact checker rejected these sentences as unsupported by the source. Remove or rewrite them using only the source:\n${args.feedback.map((f) => `- ${f}`).join("\n")}`);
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
  if (fatal) throw new Error(fatal.message);
  if (problems.length) console.warn(`Accepting carousel with: ${problems.map((p) => p.message).join("; ")}`);
  return { ...c, hashtags: c.hashtags.slice(0, HASHTAGS_MAX) };
}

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
  let feedback: string[] | undefined;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const content = await writeCarousel({ ...args, feedback });
    const v = await verifyCarousel({ askJson: args.askJson, content, sourceText: args.source.text });
    if (v.supported) return { content, verification: { supported: true, unsupported: v.unsupported, attempts: attempt } };
    feedback = v.unsupported;
  }
  throw new Error(`Carousel failed fact verification twice: ${feedback?.join(" | ")}`);
}
