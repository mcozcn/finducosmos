import type { AskJson } from "./claude.js";
import { VerifySchema } from "./schemas.js";
import type { ReelContent } from "./types.js";

const SYSTEM = `You are a strict fact checker. You compare English Instagram Reel text against an English NASA source text.
A sentence is supported only if every fact in it (numbers, names, dates, causes, comparisons) is stated in or directly implied by the source.
Rhetorical hooks, questions and calls to action without factual claims count as supported.
A faithful paraphrase of a stated fact is supported. Unit conversions or rounding of numbers given in the source do not make a sentence unsupported.`;

export async function verifyReel(args: {
  askJson: AskJson;
  content: ReelContent;
  sourceText: string;
}): Promise<{ supported: boolean; unsupported: string[] }> {
  const c = args.content;
  // The cover title, the subject, every scene line with its label, and the caption.
  const sentences = [
    c.title,
    `subject: ${c.subject}`,
    ...c.scenes.flatMap((s) => s.lines.map((l) => `${s.label} — ${l}`)),
    c.caption,
  ];
  const user = `SOURCE TEXT:\n${args.sourceText}\n\nREEL TEXTS TO CHECK (one per line):\n${sentences.map((s) => `- ${s}`).join("\n")}\n\nList every unsupported sentence verbatim.`;
  const r = await args.askJson({ schema: VerifySchema, system: SYSTEM, user });
  return { supported: r.supported && r.unsupported.length === 0, unsupported: r.unsupported };
}
