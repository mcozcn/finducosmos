import { createAskJson } from "./claude.js";
import { isDryRun, publishMode, requireEnv } from "./config.js";
import { createIssueClient } from "./github.js";
import { commitAndPush, rawUrl, waitForUrl } from "./git.js";
import { createGeminiImageModel } from "./imagegen.js";
import { createInstagramClient } from "./instagram.js";
import { createNasaClient } from "./nasa.js";
import { runDailyPipeline } from "./pipeline.js";
import { renderCarousel } from "./render/render.js";

const dryRun = isDryRun();
const mode = publishMode();
// A dry run never builds image URLs, so a local run does not need the Actions variable.
const repo = dryRun ? (process.env.GITHUB_REPOSITORY ?? "local/dry-run") : requireEnv("GITHUB_REPOSITORY");
const result = await runDailyPipeline({
  askJson: createAskJson(),
  nasa: createNasaClient(requireEnv("NASA_API_KEY")),
  imageModel: createGeminiImageModel(requireEnv("GEMINI_API_KEY")),
  publishMode: mode,
  instagram: dryRun || mode !== "instagram" ? null : createInstagramClient({ userId: requireEnv("IG_USER_ID"), token: requireEnv("IG_ACCESS_TOKEN") }),
  issues: dryRun || mode !== "manual" ? null : createIssueClient({ repo, token: requireEnv("GITHUB_TOKEN") }),
  render: renderCarousel,
  git: { commitAndPush, rawUrl, waitForUrl: (u) => waitForUrl(u) },
  repo,
  now: new Date(),
  root: process.cwd(),
  dryRun,
});
console.log(JSON.stringify(result, null, 2));
