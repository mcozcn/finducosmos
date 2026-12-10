import type { AskJson } from "./claude.js";
import { TopicSchema } from "./schemas.js";
import { CATEGORIES, type Category, type NewsItem, type TopicChoice } from "./types.js";

const SYSTEM = `You choose one topic per day for a Turkish-language Instagram page about space and astronomy.
Audience: curious general public in Turkey. Topics must be things NASA has published images and descriptions about.
Prefer surprising, concrete, visual topics. Write titleTr in natural Turkish.
Recent NASA news: if the list holds a story that is genuinely interesting and visual for this audience (a new image, a discovery, a launch or landing, a record), choose it and set newsUrl to its link; the topic is then that story.
Never choose contracts, vendor selections, seminars, event announcements, puzzles, staff news or policy news without a picture.
If no news item qualifies, set newsUrl to null and choose a timeless topic.`;

/** The model broke a topic rule; asking again (with the title excluded) can fix it. */
export class TopicRuleError extends Error {
  constructor(message: string, readonly topic: TopicChoice) {
    super(message);
    this.name = "TopicRuleError";
  }
}

export async function pickTopic(args: {
  askJson: AskJson;
  recent: string[];
  last: Category | null;
  apodTitle: string | null;
  exclude?: string[];
  news?: NewsItem[];
}): Promise<TopicChoice> {
  const banned = [...args.recent, ...(args.exclude ?? [])];
  const news = args.news ?? [];
  const allowed = CATEGORIES.filter((c) => c !== args.last && (c !== "apod" || args.apodTitle !== null));
  const newsList = news.length
    ? `Recent NASA news (newest first):\n${news.map((n, i) => [
        `${i + 1}. [${n.published.toISOString().slice(0, 10)}] ${n.title}${n.categories.length ? ` (${n.categories.join(", ")})` : ""}`,
        `   ${n.summary}`,
        `   link: ${n.link}`,
      ].join("\n")).join("\n")}`
    : "No recent NASA news today; newsUrl must be null.";
  const user = [
    `Allowed categories: ${allowed.join(", ")}`,
    `Yesterday's category (do not use): ${args.last ?? "none"}`,
    args.apodTitle
      ? `Today's NASA APOD image is "${args.apodTitle}". You may pick it (category "apod", useApod true) if it is interesting.`
      : `There is no usable APOD image today; useApod must be false.`,
    newsList,
    `Do NOT repeat or closely paraphrase any of these recent topics:\n${banned.map((t) => `- ${t}`).join("\n") || "- (none)"}`,
  ].join("\n\n");

  const raw = await args.askJson({ schema: TopicSchema, system: SYSTEM, user });
  const t: TopicChoice = { ...raw, newsUrl: raw.newsUrl?.trim() || null };

  if (t.category === args.last) throw new TopicRuleError(`Topic uses the same category as yesterday: ${t.category}`, t);
  if (t.useApod && !args.apodTitle) throw new TopicRuleError("Topic wants APOD but there is no image APOD today", t);
  if (t.useApod && t.newsUrl) throw new TopicRuleError("Topic wants both APOD and a news story; choose one", t);
  if (t.newsUrl && !news.some((n) => n.link === t.newsUrl)) throw new TopicRuleError(`Topic newsUrl is not in the news list: ${t.newsUrl}`, t);
  const norm = (s: string) => s.trim().toLocaleLowerCase("tr");
  if (banned.some((b) => norm(b) === norm(t.titleTr))) throw new TopicRuleError(`Topic repeats a recent title: ${t.titleTr}`, t);
  return t;
}
