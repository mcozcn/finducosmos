import type { AskJson } from "./claude.js";
import { ReelSchema } from "./schemas.js";
import type { ReelContent, SourceMaterial, TopicChoice } from "./types.js";
import { verifyReel } from "./verify.js";

const SYSTEM = `You write short vertical videos (Instagram Reels) for an English-language space and astronomy page.
Use ONLY facts stated in the provided NASA source text. Do not add any number, date, name or claim that is not in the source.
If the source does not support a detail, leave it out rather than guessing.

THE SCENES TELL THE STORY
Most people only watch the video and never open the caption, so the cover and the scenes alone must carry one complete story with a payoff.
Before writing, find the single most surprising fact, contrast or consequence in the source. The whole Reel builds toward it.
- Cover title (the hook): open a curiosity gap. Use a concrete number, name or contrast from the source and leave a question in the viewer's mind that the scenes answer. Never a bare topic label ("Saturn's rings") and never a vague teaser ("You didn't know this!"). Wrap exactly one word in *asterisks*.
- subject: the official name as the source gives it; never invent a catalogue number. Shown small above the title, e.g. "Crab Nebula · M1" or "Europa Clipper".
- First scene (setup): ground the viewer: what we are looking at, or what one would normally expect.
- Middle scene (turn): the surprise, the detail that breaks that expectation.
- Last scene (payoff): what it means; the one sentence a viewer could repeat to a friend. It answers the cover's question.
With only two scenes, merge setup and turn into the first. Each scene continues the previous one; never a list of unrelated facts. No clickbait lies: the scenes keep the cover's promise.
Each scene has a 1-3 word label (sentence case, e.g. "Same mirror") naming the beat, and 1-3 lines shown one at a time.
Lines: each line is read in about two seconds, carries one idea and never ends mid-sentence; at most 50 characters. At most one word per scene may be wrapped in *asterisks*.
Numbers: keep the source's concrete numbers and names in the lines ("100 times wider than Hubble's view", not "much wider").
Write like you are telling a friend, not like an encyclopedia: short sentences, plain words. Never use filler such as "mysteries of the universe", "mind-blowing", "incredible journey" or "you won't believe".
Each scene gets its own picture, so do not write "this image" in the lines; give each scene 2-3 varied image searches (one specific, one broader; for a spacecraft or mission also '<name> artist concept') for a picture of exactly what it says.

THE CAPTION ADDS, IT DOES NOT REPEAT
Open the caption with a line that works on its own in the feed (people see only the first ~125 characters). Then add context or a detail from the source that the scenes did not use, if there is one. The caption ends with one specific question viewers can answer in the comments. Do not retell the scenes.

Tone: curious, clear, friendly; natural English.
No emoji anywhere in the title, subject, labels or lines. The caption may use at most two emoji.`;

/** The text for this topic could not be written within the rules; another topic may work. */
export class WriteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WriteError";
  }
}

export const HASHTAGS_MIN = 8;
export const HASHTAGS_MAX = 12;
export const MAX_LINES = 3;
export const MAX_LINE_CHARS = 50;
const MAX_TITLE_CHARS = 60;
const MAX_SUBJECT_CHARS = 32;
const visibleLength = (s: string) => s.replace(/\*/g, "").length;
const emphasisCount = (s: string) => s.match(/\*[^*]+\*/g)?.length ?? 0;

interface ShapeProblem { message: string; fatal: boolean }

/** Rules the schema cannot enforce. Fatal ones break the Reel; too many or too few hashtags is fixed up after one rewrite. */
export function shapeProblems(c: ReelContent): ShapeProblem[] {
  const problems: ShapeProblem[] = [];
  const fatal = (message: string) => problems.push({ message, fatal: true });
  if (c.scenes.length < 2 || c.scenes.length > 3) fatal(`Reel must have 2-3 scenes, got ${c.scenes.length}`);
  for (const [i, s] of c.scenes.entries()) {
    if (s.lines.length < 1 || s.lines.length > MAX_LINES) fatal(`Scene ${i + 1} must have 1-${MAX_LINES} lines, got ${s.lines.length}`);
    for (const l of s.lines) {
      if (visibleLength(l) > MAX_LINE_CHARS) fatal(`Scene ${i + 1} line exceeds ${MAX_LINE_CHARS} characters (${visibleLength(l)}): ${l}`);
    }
    if (!s.label.trim()) fatal(`Scene ${i + 1} label is empty`);
    const emphasised = s.lines.reduce((n, l) => n + emphasisCount(l), 0);
    if (emphasised > 1) fatal(`Scene ${i + 1} may have at most one *word*, got ${emphasised}`);
  }
  if (emphasisCount(c.title) !== 1) fatal(`Title must have exactly one *word*, got ${emphasisCount(c.title)}: ${c.title}`);
  if (visibleLength(c.title) > MAX_TITLE_CHARS) fatal(`Title exceeds ${MAX_TITLE_CHARS} characters (${visibleLength(c.title)}): ${c.title}`);
  const subject = c.subject.trim();
  if (!subject || subject.length > MAX_SUBJECT_CHARS) fatal(`Subject must be 1-${MAX_SUBJECT_CHARS} characters, got ${subject.length}: ${subject}`);
  if (c.hashtags.length < HASHTAGS_MIN || c.hashtags.length > HASHTAGS_MAX) {
    problems.push({ message: `Hashtags must be ${HASHTAGS_MIN}-${HASHTAGS_MAX}, got ${c.hashtags.length}`, fatal: false });
  }
  return problems;
}

/** Strips emoji from the on-screen text, so the shape rules are checked on what will be shown. */
function clean(c: ReelContent): ReelContent {
  return {
    ...c,
    title: stripEmoji(c.title),
    subject: stripEmoji(c.subject),
    scenes: c.scenes.map((s) => ({
      label: stripEmoji(s.label),
      lines: s.lines.map(stripEmoji).filter(Boolean),
      ...(s.imageQueriesEn?.length ? { imageQueriesEn: s.imageQueriesEn } : {}),
    })),
  };
}

export async function writeReel(args: {
  askJson: AskJson;
  topic: TopicChoice;
  source: SourceMaterial;
  feedback?: string[];
}): Promise<ReelContent> {
  const ask = async (shapeFeedback: string[]) => {
    const parts = [
      `TOPIC: ${args.topic.title}`,
      `NASA SOURCE TEXT:\n${args.source.text}`,
    ];
    if (args.feedback?.length) {
      parts.push(`A fact checker rejected these sentences as unsupported by the source. Drop the claims in them entirely; do not restate the same facts in other words. Fill the space with other facts that the source states plainly:\n${args.feedback.map((f) => `- ${f}`).join("\n")}`);
    }
    if (shapeFeedback.length) {
      parts.push(`Your previous draft broke these format rules. Fix them:\n${shapeFeedback.map((f) => `- ${f}`).join("\n")}`);
    }
    return clean(await args.askJson({ schema: ReelSchema, system: SYSTEM, user: parts.join("\n\n") }));
  };

  let c = await ask([]);
  let problems = shapeProblems(c);
  if (problems.length) {
    c = await ask(problems.map((p) => p.message));
    problems = shapeProblems(c);
  }
  const fatal = problems.find((p) => p.fatal);
  if (fatal) throw new WriteError(fatal.message);
  if (problems.length) console.warn(`Accepting Reel with: ${problems.map((p) => p.message).join("; ")}`);
  return { ...c, hashtags: c.hashtags.slice(0, HASHTAGS_MAX) };
}

/** On-screen text is typeset; emoji render as off-topic coloured blobs there, so they are removed whatever the model wrote. */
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

export async function writeVerifiedReel(args: {
  askJson: AskJson;
  topic: TopicChoice;
  source: SourceMaterial;
}): Promise<{ content: ReelContent; verification: Verification }> {
  // Every rejected sentence stays in the feedback, so a rewrite cannot slip an earlier claim back in.
  const rejected: string[] = [];
  let last: string[] = [];
  for (let attempt = 1; attempt <= MAX_WRITE_ATTEMPTS; attempt++) {
    const content = await writeReel({ ...args, feedback: rejected.length ? [...rejected] : undefined });
    const v = await verifyReel({ askJson: args.askJson, content, sourceText: args.source.text });
    if (v.supported) return { content, verification: { supported: true, unsupported: v.unsupported, attempts: attempt } };
    last = v.unsupported;
    for (const s of v.unsupported) if (!rejected.includes(s)) rejected.push(s);
  }
  throw new WriteError(`Reel failed fact verification ${MAX_WRITE_ATTEMPTS} times: ${last.join(" | ")}`);
}
