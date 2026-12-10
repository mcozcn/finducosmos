import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { buildCaption } from "./caption.js";
import type { AskJson } from "./claude.js";
import { todayIstanbul } from "./config.js";
import { isPublished, lastCategory, loadHistory, recentNewsUrls, recentTitles, saveHistory } from "./history.js";
import type { IssueClient } from "./github.js";
import type { InstagramClient } from "./instagram.js";
import type { NasaClient } from "./nasa.js";
import type { renderCarousel } from "./render/render.js";
import { chooseSlidePictures, type SlidePictureChoice } from "./pictures.js";
import { makeReel, reelSection, type ReelResult } from "./reel-step.js";
import type { ReleaseClient } from "./release.js";
import type { renderReel } from "./render/reel.js";
import { reviewCards, type Review } from "./review.js";
import { findSource } from "./sources.js";
import { pickTopic, TopicRuleError } from "./topic.js";
import { CATEGORY_LABEL_TR, type CarouselContent, type NewsItem, type SourceMaterial, type TopicChoice } from "./types.js";
import { writeVerifiedCarousel, WriteError } from "./write.js";

export interface PipelineDeps {
  askJson: AskJson;
  nasa: NasaClient;
  /** Recent nasa.gov news; an empty list (also on feed errors) means a timeless topic. */
  news: () => Promise<NewsItem[]>;
  sizeOf?: (b: Buffer) => { width?: number; height?: number };
  /** instagram: the bot posts; manual: the bot opens a GitHub issue with the cards and caption to post by hand. */
  publishMode: "instagram" | "manual";
  instagram: InstagramClient | null; // needed only for a live instagram run
  issues: IssueClient | null; // needed only for a live manual run
  render: typeof renderCarousel;
  /** Renders the day's Reel; when missing the run has no Reel (tests, instagram mode). */
  renderReel?: typeof renderReel;
  /** Uploads the Reel; needed only for a live manual run. */
  releases?: ReleaseClient | null;
  git: {
    commitAndPush(paths: string[], message: string): string;
    rawUrl(repo: string, sha: string, path: string): string;
    waitForUrl(url: string): Promise<void>;
  };
  repo: string; // "owner/name"
  now: Date;
  root: string; // repo root on disk
  dryRun: boolean;
}

const MAX_TOPIC_TRIES = 3;

export async function runDailyPipeline(d: PipelineDeps): Promise<{ status: "skipped" | "dry_run" | "published" | "prepared"; date: string; files: string[]; issueUrl?: string }> {
  const date = todayIstanbul(d.now);
  const historyPath = join(d.root, "history.json");
  const history = await loadHistory(historyPath);
  // A dry run is a test: it renders even when today is already done, and never records anything.
  if (!d.dryRun && isPublished(history, date)) return { status: "skipped", date, files: [] };

  const apod = await d.nasa.apod().catch(() => null);
  let imageApod = apod && apod.media_type === "image" && !apod.copyright ? apod : null;
  const postedNews = recentNewsUrls(history);
  const news = (await d.news().catch((err) => {
    console.warn(`NASA news unavailable: ${(err as Error).message}`);
    return [];
  })).filter((n) => !postedNews.includes(n.link)); // a story is posted once
  const triedNews: string[] = []; // a news item whose post failed is not offered again today

  const relDir = `posts/${date}`;
  const outDir = join(d.root, relDir);
  await mkdir(outDir, { recursive: true });

  type Attempt = { topic: TopicChoice; source: SourceMaterial; made: Awaited<ReturnType<typeof makeCards>> };
  let chosen: Attempt | null = null;
  let fallback: Attempt | null = null; // best effort when every topic's picture is flawed
  const tried: string[] = [];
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
      tried.push(err.topic.titleTr);
      if (err.topic.newsUrl) triedNews.push(err.topic.newsUrl);
      failures.push(`${err.topic.titleTr} (${err.message})`);
      continue;
    }
    tried.push(pick.titleTr);
    if (pick.newsUrl) triedNews.push(pick.newsUrl);

    // Up to two NASA items per topic: a flawed picture (black blocks, collage, diagram) gets one replacement.
    const rejectedUrls: string[] = [];
    let writeFailure: string | null = null;
    for (let k = 0; k < 2 && !chosen; k++) {
      const source = await findSource(pick, { nasa: d.nasa, apod: imageApod, sizeOf: d.sizeOf, excludeUrls: rejectedUrls, news });
      if (!source) break;
      let made: Awaited<ReturnType<typeof makeCards>>;
      try {
        made = await makeCards(d, pick, source, outDir);
      } catch (err) {
        // Text that keeps failing the fact check (or the format rules) costs this topic, not the day.
        if (!(err instanceof WriteError)) throw err;
        console.warn(`Topic ${i + 1}: ${err.message}`);
        writeFailure = err.message;
        break;
      }
      if (!made.review?.coverPictureBad) {
        chosen = { topic: pick, source, made };
      } else {
        console.warn(`Reviewer says the picture of ${source.sourceUrl} is flawed; trying another`);
        rejectedUrls.push(source.sourceUrl);
        fallback ??= { topic: pick, source, made };
      }
    }
    if (!chosen) {
      const why = writeFailure ? "text failed the checks" : rejectedUrls.length ? "picture flawed" : "no NASA text or image";
      console.warn(`Topic ${i + 1} has no usable NASA source (${why}): ${pick.titleTr}`);
      failures.push(`${pick.titleTr} (${why})`);
      if (pick.useApod) imageApod = null; // do not offer APOD again today
    }
  }
  if (!chosen && fallback) console.warn("Every topic's picture was flawed; preparing the first attempt with the reviewer's notes");
  const attempt = chosen ?? fallback;
  if (!attempt) throw new Error(`No usable topic after ${MAX_TOPIC_TRIES} tries: ${failures.join("; ")}`);
  const { topic, source, made } = attempt;
  // The cards on disk belong to the last attempt; the fallback may be an earlier one, so render it again.
  if (attempt !== chosen) {
    await d.render({
      content: made.content, category: topic.category, credit: source.credit, image: source.image,
      slidePictures: made.pictures.map((p) => p.picture),
    }, outDir);
  }
  const { content, verification, files, review, pictures } = made;

  const caption = buildCaption(content, { credit: slideCredits(source, pictures), sourceUrl: source.sourceUrl });
  await writeFile(
    join(outDir, "content.json"),
    JSON.stringify({
      date, topic,
      source: { text: source.text, sourceUrl: source.sourceUrl, credit: source.credit },
      content, verification, slidePictures: pictures.map((p) => p.meta), review, caption,
    }, null, 2) + "\n",
  );

  await writeFile(join(outDir, "caption.txt"), caption + "\n");

  const reel = await makeReel(d, {
    content, category: topic.category, credit: source.credit, image: source.image,
    slidePictures: pictures.map((p) => p.picture),
  }, outDir, date);

  if (d.dryRun) return { status: "dry_run", date, files };
  if (d.publishMode === "instagram" && !d.instagram) throw new Error("Instagram client missing for a live run");
  if (d.publishMode === "manual" && !d.issues) throw new Error("GitHub issue client missing for a manual run");

  const newsRef = topic.newsUrl ? { newsUrl: topic.newsUrl } : {};
  const relFiles = files.map((f) => `${relDir}/${basename(f)}`);
  const sha = d.git.commitAndPush([...relFiles, `${relDir}/content.json`, `${relDir}/caption.txt`], `post: ${date} ${topic.titleTr}`);
  const urls = relFiles.map((p) => d.git.rawUrl(d.repo, sha, p));
  for (const u of urls) await d.git.waitForUrl(u);

  if (d.publishMode === "manual") {
    const issue = await d.issues!.create(
      `📸 ${date} · ${topic.titleTr}`,
      issueBody({ content, topic, caption, urls, sourceUrl: source.sourceUrl, review, reel }),
    );
    const entry = { date, category: topic.category, title: topic.titleTr, status: "prepared" as const, issueUrl: issue.url, ...newsRef };
    history.push(entry);
    try {
      await saveHistory(historyPath, history);
      d.git.commitAndPush(["history.json"], `history: ${date} prepared`);
    } catch (err) {
      console.error(`::error::Opened ${issue.url} for ${date} but history push failed; add this entry to history.json by hand: ${JSON.stringify(entry)}`);
      throw err;
    }
    console.log(`Ready to post: ${issue.url}`);
    return { status: "prepared", date, files, issueUrl: issue.url };
  }

  let published: { mediaId: string; permalink?: string };
  try {
    published = await d.instagram!.publishCarousel(urls, caption);
  } catch (err) {
    const e = err as { stage?: string; creationId?: string };
    if (e.stage === "publish") {
      console.error(`::error::Publish outcome unknown for ${date} — check Instagram before re-running (creation ${e.creationId ?? "unknown"})`);
    }
    throw err;
  }
  const { mediaId, permalink } = published;
  const entry = { date, category: topic.category, title: topic.titleTr, status: "published" as const, mediaId, ...(permalink ? { permalink } : {}), ...newsRef };
  history.push(entry);
  try {
    await saveHistory(historyPath, history);
    d.git.commitAndPush(["history.json"], `history: ${date} published`);
  } catch (err) {
    // The post is live but unrecorded: a re-run would double-post, so surface what to add by hand.
    console.error(`::error::Published ${date} (mediaId ${mediaId}, ${permalink ?? "no permalink"}) but history push failed; add this entry to history.json by hand: ${JSON.stringify(entry)}`);
    throw err;
  }
  return { status: "published", date, files };
}

/** Writes and fact-checks the text, renders the cards and has them reviewed; a rejected crop falls back to the whole picture. */
async function makeCards(d: PipelineDeps, topic: TopicChoice, source: SourceMaterial, outDir: string) {
  const { content, verification } = await writeVerifiedCarousel({ askJson: d.askJson, topic, source });
  return { content, verification, ...(await illustrate(d, topic, source, content, outDir)) };
}

/**
 * Picks a picture for each info slide (another NASA picture, or the cover whole or in detail), renders the cards
 * and has them reviewed; any picture the reviewer rejects falls back to the whole cover picture once.
 */
export async function illustrate(
  d: Pick<PipelineDeps, "askJson" | "nasa" | "sizeOf" | "render">,
  topic: TopicChoice, source: SourceMaterial, content: CarouselContent, outDir: string,
) {
  const chosen = await chooseSlidePictures({ askJson: d.askJson, nasa: d.nasa, sizeOf: d.sizeOf, content, source });
  const pictures: SlidePictureChoice[] = chosen.pictures;
  const renderNow = () => d.render({
    content, category: topic.category, credit: source.credit, image: source.image,
    slidePictures: pictures.map((p) => p.picture),
  }, outDir);
  let files = await renderNow();
  let review = await checkCards(d.askJson, files, content);
  const bad = (review?.badPictureCards ?? []).map((card) => card - 2).filter((i) => i >= 0 && i < content.slides.length);
  if (bad.length && !review?.coverPictureBad) {
    // A rejected picture gives way to the editor's next option for that slide, then to the whole cover picture.
    for (const i of bad) pictures[i] = await chosen.replace(i);
    console.warn(`Reviewer rejected the picture on card(s) ${bad.map((i) => i + 2).join(", ")}; using other pictures there`);
    files = await renderNow();
    review = await checkCards(d.askJson, files, content);
  }
  return { files, review, pictures };
}

export function slideCredits(source: SourceMaterial, pictures: SlidePictureChoice[]): string {
  return [...new Set([source.credit, ...pictures.flatMap((p) => (p.meta.credit ? [p.meta.credit] : []))])].join(" · ");
}

/** A failed check must not cost the day's post: it is reported in the issue instead. */
async function checkCards(askJson: AskJson, files: string[], content: CarouselContent): Promise<Review | null> {
  try {
    return await reviewCards({ askJson, files, content });
  } catch (err) {
    console.warn(`Card review failed: ${(err as Error).message}`);
    return null;
  }
}

function reviewSection(review: Review | null | undefined): string[] {
  if (review === undefined) return [];
  if (review === null) return ["> ⚠️ **Otomatik görsel kontrol yapılamadı.** Paylaşmadan önce kartlara kendin bir göz at.", ""];
  if (review.problems.length === 0) return ["> ✅ Otomatik görsel kontrol: sorun bulunmadı.", ""];
  return [
    "> ⚠️ **Otomatik görsel kontrol notları** — paylaşmadan önce bak:",
    ...review.problems.map((p) => `> - Kart ${p.card}: ${p.detail}`),
    "",
  ];
}

export function issueBody(p: { content: CarouselContent; topic: TopicChoice; caption: string; urls: string[]; sourceUrl: string; review?: Review | null; reel?: ReelResult | null }): string {
  const cards = p.urls.map((u, i) => `**${i + 1}/${p.urls.length}**\n\n![Kart ${i + 1}](${u})`).join("\n\n");
  return [
    `**${p.content.title.replace(/\*/g, "")}** · ${CATEGORY_LABEL_TR[p.topic.category]}`,
    "",
    ...reviewSection(p.review),
    "### Nasıl paylaşılır",
    `1. Aşağıdaki ${p.urls.length} kartı sırayla kaydet (telefonda görsele uzun bas → Kaydet).`,
    "2. Caption'ı kopyala (kutunun sağ üstündeki kopyala düğmesi).",
    "3. Instagram → + → Gönderi → kartları 1'den başlayarak sırayla seç → caption'ı yapıştır → Paylaş.",
    "4. Paylaştıktan sonra bu issue'yu kapat.",
    "",
    ...reelSection(p.reel),
    "### Kartlar",
    "",
    cards,
    "",
    "### Caption",
    "",
    "```text",
    p.caption,
    "```",
    "",
    `Kaynak: ${p.sourceUrl}`,
  ].join("\n");
}
