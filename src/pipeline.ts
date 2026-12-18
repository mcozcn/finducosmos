import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildCaption, youtubeDescription, youtubeTitle } from "./caption.js";
import type { AskJson } from "./claude.js";
import { REELS_PER_DAY, todayIstanbul } from "./config.js";
import { lastCategory, loadHistory, loadTitleList, nextFreeSlot, recentNewsUrls, recentTitles, saveHistory } from "./history.js";
import type { IssueClient } from "./github.js";
import type { NasaClient } from "./nasa.js";
import { chooseSlidePictures, type SlidePictureChoice } from "./pictures.js";
import { reelSection, renderWithRetry, uploadReel } from "./reel-step.js";
import type { ReleaseClient } from "./release.js";
import type { extractFrames } from "./render/frames.js";
import { reelFrameTimes, reelPlan, type ReelInput, type renderReel } from "./render/reel.js";
import { reviewFrames, type Review } from "./review.js";
import { findSource } from "./sources.js";
import { pickTopic, TopicRuleError } from "./topic.js";
import { CATEGORY_LABEL_TR, type NewsItem, type ReelContent, type SourceMaterial, type TopicChoice } from "./types.js";
import { writeVerifiedReel, WriteError } from "./write.js";

export interface PipelineDeps {
  askJson: AskJson;
  nasa: NasaClient;
  /** Recent nasa.gov news; an empty list (also on feed errors) means a timeless topic. */
  news: () => Promise<NewsItem[]>;
  sizeOf?: (b: Buffer) => { width?: number; height?: number };
  /** Opens the day's issue with the Reel and caption to post by hand; needed only for a live run. */
  issues: IssueClient | null;
  /** Uploads the Reel; needed only for a live run. */
  releases: ReleaseClient | null;
  renderReel: typeof renderReel;
  /** Takes stills from the rendered Reel for the review. */
  extractFrames: typeof extractFrames;
  git: { commitAndPush(paths: string[], message: string): string };
  now: Date;
  root: string; // repo root on disk
  dryRun: boolean;
  /** Topic titles the picker must avoid (dry-run helper for making several sample Reels). */
  excludeTopics?: string[];
}

const MAX_TOPIC_TRIES = 5;

/**
 * A Reel goes out only if the reviewer passed its cover and left at most one weak scene after the replacement
 * round. Publishing a known-bad Reel (black cover, empty scenes) is worse than skipping to the next run.
 */
function picturesUsable(review: Review | null | undefined): boolean {
  if (!review) return true; // the check itself failed: the issue says so and asks for a manual look
  return !review.coverPictureBad && review.badPictureScenes.length < 2;
}

export async function runDailyPipeline(d: PipelineDeps): Promise<{ status: "skipped" | "dry_run" | "prepared"; date: string; files: string[]; issueUrl?: string }> {
  const day = todayIstanbul(d.now);
  const historyPath = join(d.root, "history.json");
  const history = await loadHistory(historyPath);
  // Each run makes the day's next missing Reel. A dry run is a test: it renders even when the day is
  // already done, and never records anything.
  const slot = nextFreeSlot(history, day, REELS_PER_DAY);
  if (!d.dryRun && !slot) return { status: "skipped", date: day, files: [] };
  const date = slot ?? day;

  const apod = await d.nasa.apod().catch(() => null);
  let imageApod = apod && apod.media_type === "image" && !apod.copyright ? apod : null;
  const postedNews = recentNewsUrls(history);
  const news = (await d.news().catch((err) => {
    console.warn(`NASA news unavailable: ${(err as Error).message}`);
    return [];
  })).filter((n) => !postedNews.includes(n.link)); // a story is posted once
  // Topics already on YouTube from Reels made outside the daily run: the same Reel must not appear twice.
  const excluded = [...(d.excludeTopics ?? []), ...(await loadTitleList(join(d.root, "youtube-topics.json")))];
  // A news item whose post failed is not offered again today; neither is one whose title was excluded by hand.
  const triedNews: string[] = news.filter((n) => excluded.includes(n.title)).map((n) => n.link);

  const relDir = `posts/${date}`;
  const outDir = join(d.root, relDir);
  await mkdir(outDir, { recursive: true });

  type Attempt = { topic: TopicChoice; source: SourceMaterial; made: Awaited<ReturnType<typeof makeReel>> };
  let chosen: Attempt | null = null;
  const tried: string[] = [...excluded];
  const failures: string[] = [];
  for (let i = 0; i < MAX_TOPIC_TRIES && !chosen; i++) {
    let pick: TopicChoice;
    try {
      pick = await pickTopic({
        askJson: d.askJson, recent: recentTitles(history), last: lastCategory(history),
        apodTitle: imageApod?.title ?? null, exclude: tried,
        news: news.filter((n) => !triedNews.includes(n.link)),
      });
    } catch (err) {
      if (!(err instanceof TopicRuleError)) throw err;
      console.warn(`Topic ${i + 1} rejected: ${err.message}`);
      tried.push(err.topic.title);
      if (err.topic.newsUrl) triedNews.push(err.topic.newsUrl);
      failures.push(`${err.topic.title} (${err.message})`);
      continue;
    }
    tried.push(pick.title);
    if (pick.newsUrl) triedNews.push(pick.newsUrl);

    // Up to two NASA items per topic: a flawed picture (black blocks, collage, diagram) gets one replacement.
    const rejectedUrls: string[] = [];
    let writeFailure: string | null = null;
    for (let k = 0; k < 2 && !chosen; k++) {
      const source = await findSource(pick, { nasa: d.nasa, apod: imageApod, sizeOf: d.sizeOf, excludeUrls: rejectedUrls, news });
      if (!source) break;
      let made: Awaited<ReturnType<typeof makeReel>>;
      try {
        made = await makeReel(d, pick, source, outDir);
      } catch (err) {
        // Text that keeps failing the fact check (or the format rules) costs this topic, not the day.
        if (!(err instanceof WriteError)) throw err;
        console.warn(`Topic ${i + 1}: ${err.message}`);
        writeFailure = err.message;
        break;
      }
      if (picturesUsable(made.review)) {
        chosen = { topic: pick, source, made };
      } else {
        console.warn(`Reviewer says the pictures of ${source.sourceUrl} are flawed; trying another`);
        rejectedUrls.push(source.sourceUrl);
      }
    }
    if (!chosen) {
      const why = writeFailure ? "text failed the checks" : rejectedUrls.length ? "picture flawed" : "no NASA text or image";
      console.warn(`Topic ${i + 1} has no usable NASA source (${why}): ${pick.title}`);
      failures.push(`${pick.title} (${why})`);
      if (pick.useApod) imageApod = null; // do not offer APOD again today
    }
  }
  // No Reel beats a bad one: nothing is recorded, so the next scheduled slot tries again.
  if (!chosen) throw new Error(`No usable topic after ${MAX_TOPIC_TRIES} tries: ${failures.join("; ")}`);
  const { topic, source, made } = chosen;
  const { content, verification, review, pictures, video } = made;

  const caption = buildCaption(content, { credit: slideCredits(source, pictures), sourceUrl: source.sourceUrl });
  await writeFile(
    join(outDir, "content.json"),
    JSON.stringify({
      date, topic,
      source: { text: source.text, sourceUrl: source.sourceUrl, credit: source.credit, imageUrl: source.imageUrl },
      content, verification, slidePictures: pictures.map((p) => p.meta), review, caption,
    }, null, 2) + "\n",
  );

  await writeFile(join(outDir, "caption.txt"), caption + "\n");

  if (d.dryRun) return { status: "dry_run", date, files: [video] };
  if (!d.issues || !d.releases) throw new Error("GitHub issue and release clients are needed for a live run");

  const reelUrl = await uploadReel(d.releases, date, video);
  d.git.commitAndPush([`${relDir}/content.json`, `${relDir}/caption.txt`], `post: ${date} ${topic.title}`);
  const issue = await d.issues.create(
    `🎬 ${date} · ${topic.title}`,
    issueBody({ content, topic, caption, reelUrl, sourceUrl: source.sourceUrl, review }),
  );
  const newsRef = topic.newsUrl ? { newsUrl: topic.newsUrl } : {};
  const entry = { date, category: topic.category, title: topic.title, status: "prepared" as const, issueUrl: issue.url, ...newsRef };
  history.push(entry);
  try {
    await saveHistory(historyPath, history);
    d.git.commitAndPush(["history.json"], `history: ${date} prepared`);
  } catch (err) {
    console.error(`::error::Opened ${issue.url} for ${date} but history push failed; add this entry to history.json by hand: ${JSON.stringify(entry)}`);
    throw err;
  }
  console.log(`Ready to post: ${issue.url}`);
  return { status: "prepared", date, files: [video], issueUrl: issue.url };
}

/** Writes and fact-checks the text, then renders the Reel and has it reviewed. */
async function makeReel(d: PipelineDeps, topic: TopicChoice, source: SourceMaterial, outDir: string) {
  const { content, verification } = await writeVerifiedReel({ askJson: d.askJson, topic, source });
  return { content, verification, ...(await illustrate(d, topic, source, content, outDir)) };
}

function reelInput(topic: TopicChoice, source: SourceMaterial, content: ReelContent, pictures: SlidePictureChoice[]): ReelInput {
  return { content, category: topic.category, credit: source.credit, image: source.image, slidePictures: pictures.map((p) => p.picture) };
}

/**
 * Picks a picture for each scene (another NASA picture, or the cover whole or in detail), renders the Reel and has
 * stills from it reviewed; a scene picture the reviewer rejects gives way to the editor's next option once.
 */
export async function illustrate(
  d: Pick<PipelineDeps, "askJson" | "nasa" | "sizeOf" | "renderReel" | "extractFrames">,
  topic: TopicChoice, source: SourceMaterial, content: ReelContent, outDir: string,
): Promise<{ video: string; review: Review | null; pictures: SlidePictureChoice[] }> {
  const chosen = await chooseSlidePictures({ askJson: d.askJson, nasa: d.nasa, sizeOf: d.sizeOf, content, source });
  const pictures: SlidePictureChoice[] = chosen.pictures;
  const renderAndReview = async () => {
    const input = reelInput(topic, source, content, pictures);
    const video = await renderWithRetry(d.renderReel, input, outDir);
    return { video, review: await checkFrames(d, video, input, outDir) };
  };
  let { video, review } = await renderAndReview();
  const bad = (review?.badPictureScenes ?? []).map((n) => n - 1).filter((i) => i >= 0 && i < content.scenes.length);
  if (bad.length && !review?.coverPictureBad) {
    // A rejected picture gives way to the editor's next option for that scene, then to the whole cover picture.
    for (const i of bad) pictures[i] = await chosen.replace(i);
    console.warn(`Reviewer rejected the picture in scene(s) ${bad.map((i) => i + 1).join(", ")}; using other pictures there`);
    ({ video, review } = await renderAndReview());
  }
  return { video, review, pictures };
}

export function slideCredits(source: SourceMaterial, pictures: SlidePictureChoice[]): string {
  return [...new Set([source.credit, ...pictures.flatMap((p) => (p.meta.credit ? [p.meta.credit] : []))])].join(" · ");
}

/** Takes stills and has them reviewed. A failed check must not cost the day's post: it is reported in the issue instead. */
async function checkFrames(
  d: Pick<PipelineDeps, "askJson" | "extractFrames">, video: string, input: ReelInput, outDir: string,
): Promise<Review | null> {
  try {
    const frames = await d.extractFrames(video, reelFrameTimes(reelPlan(input)), join(outDir, "frames"));
    return await reviewFrames({ askJson: d.askJson, frames });
  } catch (err) {
    console.warn(`Frame check failed: ${(err as Error)?.message ?? err}`);
    return null;
  }
}

function reviewSection(review: Review | null | undefined): string[] {
  if (review === undefined) return [];
  if (review === null) return ["> ⚠️ **Otomatik görsel kontrol yapılamadı.** Paylaşmadan önce videoya kendin bir göz at.", ""];
  if (review.problems.length === 0) return ["> ✅ Otomatik görsel kontrol: sorun bulunmadı.", ""];
  return [
    "> ⚠️ **Otomatik görsel kontrol notları** — paylaşmadan önce bak:",
    "> _(Kare 1 kapak, ortadakiler sırayla sahneler, son kare kapanış.)_",
    ...review.problems.map((p) => `> - Kare ${p.frame}: ${p.detail}`),
    "",
  ];
}

export function issueBody(p: { content: ReelContent; topic: TopicChoice; caption: string; reelUrl: string; sourceUrl: string; review?: Review | null }): string {
  return [
    `**${p.content.title.replace(/\*/g, "")}** · ${CATEGORY_LABEL_TR[p.topic.category]}`,
    "",
    ...reviewSection(p.review),
    ...reelSection(p.reelUrl),
    "### Caption",
    "",
    "```text",
    p.caption,
    "```",
    "",
    "### YouTube Shorts",
    "",
    "İstersen aynı videoyu YouTube → + → Short yükle ile paylaş; müziği YouTube'un kendi kütüphanesinden ekleyebilirsin.",
    "",
    "Başlık:",
    "",
    "```text",
    youtubeTitle(p.content),
    "```",
    "",
    "Açıklama:",
    "",
    "```text",
    youtubeDescription(p.caption),
    "```",
    "",
    `Kaynak: ${p.sourceUrl}`,
  ].join("\n");
}
