import { imageSize } from "image-size";
import type { Apod, NasaClient } from "./nasa.js";
import type { NewsItem, NewsPicture, SourceMaterial, TopicChoice } from "./types.js";

const MIN_TEXT = 200;
/** Smallest short edge for the cover picture: smaller ones look soft once scaled to the vertical frame. */
const MIN_SHORT_EDGE = 720;
/** A scene's own picture is shown whole inside a smaller box than the cover, so it may be smaller too. */
export const SLIDE_MIN_SHORT_EDGE = 600;
/** Pictures taken from one article; more would only slow the day down. */
const MAX_NEWS_PICTURES = 6;
/** Only NASA's own servers: their images are NASA's, so a missing credit line can safely default to "NASA". */
const NASA_IMAGE_HOST = /^https:\/\/(assets\.science\.nasa\.gov|images-assets\.nasa\.gov|www\.nasa\.gov\/wp-content)\//;
const MAX_CANDIDATES = 10;

export type SizeOf = (b: Buffer) => { width?: number; height?: number };

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[name.toLowerCase()] ?? whole;
  });
}

export function stripHtml(s: string): string {
  return decodeEntities(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

/**
 * NASA's own images are public domain, but the library also holds images processed or owned by others
 * (citizen scientists under CC BY, partner photos under copyright). Their credit cannot be "NASA", so skip them,
 * as with a copyrighted APOD.
 */
export function hasThirdPartyRights(description: string): boolean {
  return /\bCC[\s-]?BY\b|creative\s+commons|©|\(c\)\s*\d{4}|\bcopyright/i.test(stripHtml(description));
}

/** NASA credit fields sometimes carry HTML line breaks between several credits. */
export function cleanCredit(s: string): string {
  return stripHtml(s.replace(/<br\s*\/?>/gi, " · "))
    .replace(/(\s*·\s*)+/g, " · ")
    .replace(/^ · | · $/g, "")
    .replace(/\/\s+/g, "/")
    // NASA records sometimes drop the French elision apostrophe: "Institut dAstrophysique" -> "d'Astrophysique".
    .replace(/\bd(?=[AEIOUÉ][a-zé])/g, "d'");
}

/** Smallest first: ~large is usually enough and much lighter than ~orig. */
export function imageCandidates(urls: string[]): string[] {
  const pick = (re: RegExp) => urls.find((u) => re.test(u));
  return [pick(/~large\.jpe?g$/i), pick(/~orig\.jpe?g$/i)].filter((u): u is string => u !== undefined);
}

/**
 * nasa.gov appends page furniture after the story: author, share/details/related terms, "Explore More" and Photojournal's "Discover More Topics" (pictures
 * of other articles) and Earth Observatory's "You may also be interested in". Everything from the first such block
 * on is not the story; without one, the whole HTML is.
 */
const STORY_END = /<div\b[^>]*\bclass="[^"]*\b(?:hds-about-the-author|hds-topic-cards|wp-block-nasa-blocks-(?:about-the-author|credits-and-details|related-articles|content-lists))\b/i;

function storyHtml(html: string): string {
  const end = html.search(STORY_END);
  return end < 0 ? html : html.slice(0, end);
}

/** The NASA meatball and mission logos are page furniture, not pictures of the story. */
const LOGO_FILE = /meatball|logo/i;
const FIGCAPTION = /<figcaption\b[\s\S]*?<\/figcaption>/i;
const divOfClass = (cls: string) => new RegExp(`<div\\b[^>]*\\bclass="[^"]*\\b${cls}\\b[^"]*"[^>]*>([\\s\\S]*?)<\\/div>`, "i");
const CREDITS_DIV = divOfClass("hds-credits");
const CAPTION_TEXT_DIV = divOfClass("hds-caption-text");

export interface NewsFigure {
  url: string;
  /** .hds-caption-text, or the whole figcaption minus its .hds-credits element ("" when none). */
  caption: string;
  /** The img alt text ("" when none). */
  alt: string;
  credit: string;
}

/**
 * NASA-hosted pictures of an article, in order. nasa.gov puts the figcaption right after </figure> with the credit
 * in .hds-credits; older posts put it inside the figure with a "Credit:" line. "NASA" only when no credit is given.
 * Pictures in the page furniture after the story (other articles' thumbnails) are left out.
 */
export function newsFigures(html: string): NewsFigure[] {
  html = storyHtml(html);
  const out: NewsFigure[] = [];
  const seen = new Set<string>();
  const figures = [...html.matchAll(/<figure\b[\s\S]*?<\/figure>/gi)];
  figures.forEach((m, i) => {
    const fig = m[0];
    const img = fig.match(/<img\b[^>]*>/i)?.[0] ?? "";
    const src = img.match(/\bsrc="([^"]+)"/i)?.[1];
    if (!src) return;
    const raw = decodeEntities(src);
    if (!NASA_IMAGE_HOST.test(raw) || LOGO_FILE.test(raw.split("?")[0].split("/").pop() ?? "")) return;
    const url = raw.includes("/dynamicimage/") ? `${raw.split("?")[0]}?w=2400` : raw;
    if (seen.has(url)) return;
    seen.add(url);
    // The caption inside the figure, else the first one between this figure and the next.
    const after = html.slice(m.index + fig.length, figures[i + 1]?.index ?? html.length);
    const figcaption = fig.match(FIGCAPTION)?.[0] ?? after.match(FIGCAPTION)?.[0] ?? "";
    const creditsHtml = figcaption.match(CREDITS_DIV)?.[1];
    const captionHtml = figcaption.match(CAPTION_TEXT_DIV)?.[1] ?? figcaption.replace(CREDITS_DIV, " ");
    const caption = stripHtml(captionHtml);
    const fromElement = creditsHtml === undefined ? "" : cleanCredit(creditsHtml)
      .replace(/^Credits?:\s*/i, "")
      .replace(/\s*Release Date\b[\s\S]*$/i, "");
    const fromLine = caption.match(/\bCredit:\s*(.+)$/i)?.[1];
    const credit = fromElement || (fromLine ? cleanCredit(fromLine) : "NASA");
    out.push({ url, caption, alt: stripHtml(img.match(/\balt="([^"]*)"/i)?.[1] ?? ""), credit });
  });
  return out;
}

/** The article's own words: page furniture after the story, figures and captions (inside or after a figure), embeds, scripts and styles removed. */
export function newsText(html: string): string {
  return stripHtml(storyHtml(html).replace(/<(figure|figcaption|script|style|iframe)\b[\s\S]*?<\/\1>/gi, " "));
}

async function newsSource(
  url: string,
  deps: { news: NewsItem[]; nasa: NasaClient; sizeOf: SizeOf; excluded: Set<string> },
): Promise<SourceMaterial | null> {
  if (deps.excluded.has(url)) return null;
  const item = deps.news.find((n) => n.link === url);
  if (!item) {
    console.warn(`News ${url} is not in today's list`);
    return null;
  }
  const text = newsText(item.html);
  if (text.length < MIN_TEXT) {
    console.warn(`News ${url}: article text too short`);
    return null;
  }
  const pictures: NewsPicture[] = [];
  for (const f of newsFigures(item.html)) {
    if (pictures.length >= MAX_NEWS_PICTURES) break;
    if (hasThirdPartyRights(`${f.caption} ${f.credit} ${f.alt}`)) {
      console.warn(`News picture ${f.url}: licensed or copyrighted by a third party; skipping`);
      continue;
    }
    let image: Buffer;
    try {
      image = await deps.nasa.download(f.url);
    } catch (err) {
      console.warn(`News picture ${f.url}: download failed (${(err as Error).message})`);
      continue;
    }
    if (!bigEnough(image, deps.sizeOf, SLIDE_MIN_SHORT_EDGE)) continue;
    pictures.push({ id: `NEWS-${pictures.length + 1}`, title: item.title, description: f.caption || f.alt, credit: f.credit, url: f.url, image });
  }
  const coverAt = pictures.findIndex((p) => bigEnough(p.image, deps.sizeOf));
  if (coverAt < 0) {
    console.warn(`News ${url}: no NASA picture of ${MIN_SHORT_EDGE}px+; trying another topic`);
    return null;
  }
  const [cover] = pictures.splice(coverAt, 1);
  return { text, sourceUrl: item.link, credit: cover.credit, image: cover.image, imageUrl: cover.url, extraPictures: pictures };
}

function bigEnough(buf: Buffer, sizeOf: SizeOf, min = MIN_SHORT_EDGE): boolean {
  try {
    const { width = 0, height = 0 } = sizeOf(buf);
    return Math.min(width, height) >= min;
  } catch {
    return false; // unrecognised image data counts as not big enough
  }
}

function apodPageUrl(date: string): string {
  const [y, m, d] = date.split("-");
  return `https://apod.nasa.gov/apod/ap${y.slice(2)}${m}${d}.html`;
}

export async function findSource(
  topic: TopicChoice,
  deps: { nasa: NasaClient; apod: Apod | null; sizeOf?: SizeOf; excludeUrls?: string[]; news?: NewsItem[] },
): Promise<SourceMaterial | null> {
  const excluded = new Set(deps.excludeUrls ?? []);
  const sizeOf = deps.sizeOf ?? ((b: Buffer) => imageSize(b));
  if (topic.newsUrl) return newsSource(topic.newsUrl, { news: deps.news ?? [], nasa: deps.nasa, sizeOf, excluded });

  if (topic.useApod) {
    const a = deps.apod;
    if (a?.media_type !== "image" || excluded.has(apodPageUrl(a.date))) return null;
    // APOD is chosen for its picture: without a big enough one, drop it rather than invent an AI image.
    const imageUrl = a.hdurl ?? a.url;
    let img: Buffer;
    try {
      img = await deps.nasa.download(imageUrl);
    } catch (err) {
      console.warn(`APOD image could not be downloaded: ${(err as Error).message}`);
      return null;
    }
    if (!bigEnough(img, sizeOf)) {
      console.warn(`APOD image is smaller than ${MIN_SHORT_EDGE}px on its short edge; skipping APOD`);
      return null;
    }
    return {
      text: stripHtml(a.explanation),
      sourceUrl: apodPageUrl(a.date),
      credit: a.copyright ? `© ${a.copyright.replace(/\s+/g, " ").trim()}` : "NASA APOD",
      image: img,
      imageUrl,
    };
  }

  const items = (await deps.nasa.search(topic.searchQueryEn))
    .filter((it) => stripHtml(it.description).length >= MIN_TEXT)
    .filter((it) => !excluded.has(`https://images.nasa.gov/details/${it.nasaId}`))
    .filter((it) => {
      if (!hasThirdPartyRights(`${it.description} ${it.credit ?? ""}`)) return true;
      console.warn(`NASA ${it.nasaId}: licensed or copyrighted by a third party; skipping`);
      return false;
    })
    .slice(0, MAX_CANDIDATES);
  if (items.length === 0) return null;

  const creditOf = (it: (typeof items)[number]) => cleanCredit(it.credit ?? (it.center ? `NASA/${it.center}` : "NASA"));
  const pageOf = (it: (typeof items)[number]) => `https://images.nasa.gov/details/${it.nasaId}`;

  const imageOf = (it: (typeof items)[number]) => downloadPicture(it.nasaId, it.assetManifestUrl, deps.nasa, sizeOf);

  // Text and picture always come from the same item: other results of a search show related but different objects.
  for (const it of items) {
    const picture = await imageOf(it);
    if (picture) return { text: stripHtml(it.description), sourceUrl: pageOf(it), credit: creditOf(it), image: picture.image, imageUrl: picture.url };
  }
  console.warn(`No NASA image of ${MIN_SHORT_EDGE}px+ for "${topic.searchQueryEn}"; trying another topic`);
  return null;
}

/** The first big enough JPEG of a NASA library item and the URL it came from, or null. */
export async function downloadPicture(
  id: string, manifestUrl: string, nasa: NasaClient, sizeOf: SizeOf = (b) => imageSize(b), minShortEdge = MIN_SHORT_EDGE,
): Promise<{ image: Buffer; url: string } | null> {
  let urls: string[];
  try {
    urls = imageCandidates(await nasa.assetUrls(manifestUrl));
  } catch (err) {
    console.warn(`NASA ${id}: asset manifest unusable (${(err as Error).message})`);
    return null;
  }
  if (urls.length === 0) {
    console.warn(`NASA ${id}: no ~large/~orig JPEG in the manifest`);
    return null;
  }
  for (const url of urls) {
    try {
      const img = await nasa.download(url);
      if (bigEnough(img, sizeOf, minShortEdge)) return { image: img, url };
      console.warn(`NASA ${id}: ${url.split("/").pop()} is smaller than ${minShortEdge}px`);
    } catch (err) {
      console.warn(`NASA ${id}: download failed (${(err as Error).message})`);
    }
  }
  return null;
}

export interface PictureCandidate {
  id: string;
  title: string;
  description: string;
  credit: string;
  sourceUrl: string;
  manifestUrl: string;
  /** Already downloaded (a news article picture): used as is, no manifest lookup. */
  image?: Buffer;
}

/** Public-domain NASA library items for a picture search; nothing is downloaded yet. */
export async function searchPictures(query: string, nasa: NasaClient, limit: number): Promise<PictureCandidate[]> {
  return (await nasa.search(query))
    .filter((it) => it.description && !hasThirdPartyRights(`${it.description} ${it.credit ?? ""}`))
    .slice(0, limit)
    .map((it) => ({
      id: it.nasaId,
      title: stripHtml(it.title ?? ""),
      description: stripHtml(it.description),
      credit: cleanCredit(it.credit ?? (it.center ? `NASA/${it.center}` : "NASA")),
      sourceUrl: `https://images.nasa.gov/details/${it.nasaId}`,
      manifestUrl: it.assetManifestUrl,
    }));
}
