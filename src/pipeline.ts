import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { buildCaption } from "./caption.js";
import type { AskJson } from "./claude.js";
import { todayIstanbul } from "./config.js";
import { isPublished, lastCategory, loadHistory, recentTitles, saveHistory } from "./history.js";
import { generateFallbackImage, type ImageModel } from "./imagegen.js";
import type { InstagramClient } from "./instagram.js";
import type { NasaClient } from "./nasa.js";
import type { renderCarousel } from "./render/render.js";
import { findSource } from "./sources.js";
import { pickTopic, TopicRuleError } from "./topic.js";
import type { SourceMaterial, TopicChoice } from "./types.js";
import { writeVerifiedCarousel } from "./write.js";

export interface PipelineDeps {
  askJson: AskJson;
  nasa: NasaClient;
  sizeOf?: (b: Buffer) => { width?: number; height?: number };
  imageModel: ImageModel;
  instagram: InstagramClient | null; // null allowed in dry run
  render: typeof renderCarousel;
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

export async function runDailyPipeline(d: PipelineDeps): Promise<{ status: "skipped" | "dry_run" | "published"; date: string; files: string[] }> {
  const date = todayIstanbul(d.now);
  const historyPath = join(d.root, "history.json");
  const history = await loadHistory(historyPath);
  if (isPublished(history, date)) return { status: "skipped", date, files: [] };

  const apod = await d.nasa.apod().catch(() => null);
  let imageApod = apod && apod.media_type === "image" && !apod.copyright ? apod : null;

  let topic: TopicChoice | null = null;
  let source: SourceMaterial | null = null;
  const tried: string[] = [];
  const failures: string[] = [];
  for (let i = 0; i < MAX_TOPIC_TRIES && !source; i++) {
    let pick: TopicChoice;
    try {
      pick = await pickTopic({
        askJson: d.askJson, recent: recentTitles(history), last: lastCategory(history),
        apodTitle: imageApod?.title ?? null, exclude: tried,
      });
    } catch (err) {
      if (!(err instanceof TopicRuleError)) throw err;
      console.warn(`Topic ${i + 1} rejected: ${err.message}`);
      tried.push(err.topic.titleTr);
      failures.push(`${err.topic.titleTr} (${err.message})`);
      continue;
    }
    topic = pick;
    tried.push(pick.titleTr);
    source = await findSource(pick, { nasa: d.nasa, apod: imageApod, sizeOf: d.sizeOf });
    if (!source) {
      console.warn(`Topic ${i + 1} has no usable NASA source: ${pick.titleTr}`);
      failures.push(`${pick.titleTr} (no NASA source)`);
      if (pick.useApod) imageApod = null; // its image was unusable; do not offer APOD again today
    }
  }
  if (!topic || !source) throw new Error(`No usable topic after ${MAX_TOPIC_TRIES} tries: ${failures.join("; ")}`);

  const aiImage = source.image === null;
  const image = source.image ?? (await generateFallbackImage(topic, source.text, d.imageModel));
  const { content, verification } = await writeVerifiedCarousel({ askJson: d.askJson, topic, source });
  const caption = buildCaption(content, { credit: source.credit, sourceUrl: source.sourceUrl, aiImage });

  const relDir = `posts/${date}`;
  const outDir = join(d.root, relDir);
  await mkdir(outDir, { recursive: true });
  const files = await d.render({ content, category: topic.category, credit: source.credit, image, aiImage }, outDir);
  await writeFile(
    join(outDir, "content.json"),
    JSON.stringify({ date, topic, source: { text: source.text, sourceUrl: source.sourceUrl, credit: source.credit }, aiImage, content, verification, caption }, null, 2) + "\n",
  );

  if (d.dryRun) return { status: "dry_run", date, files };
  if (!d.instagram) throw new Error("Instagram client missing for a live run");

  const relFiles = files.map((f) => `${relDir}/${basename(f)}`);
  const sha = d.git.commitAndPush([...relFiles, `${relDir}/content.json`], `post: ${date} ${topic.titleTr}`);
  const urls = relFiles.map((p) => d.git.rawUrl(d.repo, sha, p));
  for (const u of urls) await d.git.waitForUrl(u);

  let published: { mediaId: string; permalink?: string };
  try {
    published = await d.instagram.publishCarousel(urls, caption);
  } catch (err) {
    const e = err as { stage?: string; creationId?: string };
    if (e.stage === "publish") {
      console.error(`::error::Publish outcome unknown for ${date} — check Instagram before re-running (creation ${e.creationId ?? "unknown"})`);
    }
    throw err;
  }
  const { mediaId, permalink } = published;
  const entry = { date, category: topic.category, title: topic.titleTr, status: "published" as const, mediaId, ...(permalink ? { permalink } : {}) };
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
