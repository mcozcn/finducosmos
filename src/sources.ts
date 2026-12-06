import { imageSize } from "image-size";
import type { Apod, NasaClient } from "./nasa.js";
import type { SourceMaterial, TopicChoice } from "./types.js";

const MIN_TEXT = 200;
/** Slides are 1080x1350; a 720px short edge is upscaled at most ~1.9x, which still looks clean. */
const MIN_SHORT_EDGE = 720;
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
  deps: { nasa: NasaClient; apod: Apod | null; sizeOf?: SizeOf; excludeUrls?: string[] },
): Promise<SourceMaterial | null> {
  const excluded = new Set(deps.excludeUrls ?? []);
  const sizeOf = deps.sizeOf ?? ((b: Buffer) => imageSize(b));

  if (topic.useApod) {
    const a = deps.apod;
    if (a?.media_type !== "image" || excluded.has(apodPageUrl(a.date))) return null;
    // APOD is chosen for its picture: without a big enough one, drop it rather than invent an AI image.
    let img: Buffer;
    try {
      img = await deps.nasa.download(a.hdurl ?? a.url);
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
    };
  }

  const items = (await deps.nasa.search(topic.searchQueryEn))
    .filter((it) => stripHtml(it.description).length >= MIN_TEXT)
    .filter((it) => !excluded.has(`https://images.nasa.gov/details/${it.nasaId}`))
    .filter((it) => {
      if (!hasThirdPartyRights(it.description)) return true;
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
    const image = await imageOf(it);
    if (image) return { text: stripHtml(it.description), sourceUrl: pageOf(it), credit: creditOf(it), image };
  }
  console.warn(`No NASA image of ${MIN_SHORT_EDGE}px+ for "${topic.searchQueryEn}"; trying another topic`);
  return null;
}

/** The first big enough JPEG of a NASA library item, or null. */
export async function downloadPicture(
  id: string, manifestUrl: string, nasa: NasaClient, sizeOf: SizeOf = (b) => imageSize(b), minShortEdge = MIN_SHORT_EDGE,
): Promise<Buffer | null> {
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
      if (bigEnough(img, sizeOf, minShortEdge)) return img;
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
}

/** Public-domain NASA library items for a picture search; nothing is downloaded yet. */
export async function searchPictures(query: string, nasa: NasaClient, limit: number): Promise<PictureCandidate[]> {
  return (await nasa.search(query))
    .filter((it) => it.description && !hasThirdPartyRights(it.description))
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
