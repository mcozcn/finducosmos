import { createAskJson } from "./claude.js";
import { isDryRun, publishMode, requireEnv } from "./config.js";
import { createIssueClient } from "./github.js";
import { commitAndPush, rawUrl, waitForUrl } from "./git.js";
import { createInstagramClient } from "./instagram.js";
import { fetchNews } from "./news.js";
import { createNasaClient } from "./nasa.js";
import { runDailyPipeline, type PipelineDeps } from "./pipeline.js";
import { redoDay } from "./redo.js";
import { createReleaseClient } from "./release.js";
import { renderReel } from "./render/reel.js";
import { renderCarousel } from "./render/render.js";

const dryRun = isDryRun();
const mode = publishMode();
// A dry run never builds image URLs, so a local run does not need the Actions variable.
const repo = dryRun ? (process.env.GITHUB_REPOSITORY ?? "local/dry-run") : requireEnv("GITHUB_REPOSITORY");
const deps: PipelineDeps = {
  askJson: createAskJson(),
  nasa: createNasaClient(requireEnv("NASA_API_KEY")),
  news: () => fetchNews({ now: new Date() }),
  publishMode: mode,
  instagram: dryRun || mode !== "instagram" ? null : createInstagramClient({ userId: requireEnv("IG_USER_ID"), token: requireEnv("IG_ACCESS_TOKEN") }),
  issues: dryRun || mode !== "manual" ? null : createIssueClient({ repo, token: requireEnv("GITHUB_TOKEN") }),
  render: renderCarousel,
  renderReel,
  releases: dryRun || mode !== "manual" ? null : createReleaseClient({ repo, token: requireEnv("GITHUB_TOKEN") }),
  git: { commitAndPush, rawUrl, waitForUrl: (u) => waitForUrl(u) },
  repo,
  now: new Date(),
  root: process.cwd(),
  dryRun,
};
// REDO_DATE=YYYY-MM-DD re-illustrates an already prepared day instead of making a new one.
const redo = process.env.REDO_DATE?.trim();
const result = redo ? await redoDay(deps, redo) : await runDailyPipeline(deps);
console.log(JSON.stringify(result, null, 2));
