import { ACCOUNT_HANDLE } from "../config.js";
import { CATEGORY_LABEL_TR, type CarouselContent, type Category } from "../types.js";

export interface RenderInput {
  content: CarouselContent;
  category: Category;
  credit: string;
  image: Buffer;
  /** What each info slide shows; missing entries show a detail of the cover picture. */
  slidePictures?: SlidePicture[];
}

/** own: another NASA picture chosen for the slide; whole: the cover picture; detail: a zoomed region of it. */
export type SlidePicture = { kind: "own"; image: Buffer; credit: string } | { kind: "whole" } | { kind: "detail" };

/** File name of info slide n's own picture (1-based), written next to the HTML by render.ts. */
export const slidePictureFile = (n: number) => `slide-${n}.jpg`;



/** A zoomed region of the main picture: centre in % of the picture, zoom 1 = whole picture. */
export interface Crop { x: number; y: number; zoom: number }

/** Bodies longer than this step down from 64px to 54px so five lines still fit. */
const BODY_LONG_CHARS = 120;

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Escape, then turn *word* into <em>word</em>. */
export function emphasize(s: string): string {
  return escapeHtml(s).replace(/\*([^*]+)\*/g, "<em>$1</em>");
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Font CSS files are linked by absolute file:// URL so Chromium loads latin + latin-ext (Turkish) subsets. */
const FONT_CSS = [
  "@fontsource/instrument-serif/400.css",
  "@fontsource/instrument-serif/400-italic.css",
  "@fontsource/inter-tight/400.css",
  "@fontsource/inter-tight/500.css",
].map((p) => import.meta.resolve(p));

const STYLE = `
  *{margin:0;padding:0;box-sizing:border-box}
  html,body{width:1080px;height:1350px;background:#0b0c14;color:#fff;overflow:hidden}
  .slide{position:relative;width:1080px;height:1350px;overflow:hidden}
  .photo{position:absolute;inset:0;background:center/cover no-repeat url("bg.jpg")}
  .shade{position:absolute;inset:0;background:linear-gradient(to top,rgba(3,4,10,.94) 0%,rgba(3,4,10,.55) 38%,rgba(3,4,10,0) 70%)}
  .top{position:absolute;top:56px;left:64px;right:64px;display:flex;justify-content:space-between;
       font:500 28px/1 'Inter Tight';letter-spacing:.18em;text-transform:uppercase;color:rgba(255,255,255,.86)}
  h1{position:absolute;left:64px;right:64px;bottom:196px;font:400 118px/1.0 'Instrument Serif';letter-spacing:-.01em}
  em{font-style:italic;color:#f1d7a6}
  .rule{position:absolute;left:64px;right:64px;bottom:140px;border-top:2px solid rgba(255,255,255,.4)}
  .foot{position:absolute;left:64px;right:64px;bottom:72px;display:flex;justify-content:space-between;
        font:400 28px/1 'Inter Tight';color:rgba(255,255,255,.82)}
  .info{position:absolute;top:160px;left:64px;right:64px;bottom:196px;display:flex;flex-direction:column;gap:24px}
  .heading{font:500 30px/1.2 'Inter Tight';letter-spacing:.14em;text-transform:uppercase;color:#f1d7a6}
  .body{font:400 64px/1.28 'Instrument Serif';padding-right:16px}
  .body.long{font-size:54px}
  .strip{position:relative;flex:1;min-height:160px;border-radius:8px;overflow:hidden;background:#000}
  .strip img{display:block;width:100%;height:100%;object-fit:cover}
  .shade-top{position:absolute;left:0;right:0;top:0;height:240px;background:linear-gradient(to bottom,rgba(3,4,10,.8),rgba(3,4,10,0))}
  .foot span{white-space:nowrap}
  .foot span:first-child{overflow:hidden;text-overflow:ellipsis;min-width:0}
  .foot span:last-child{flex-shrink:0;margin-left:32px}
  .foot.small{font-size:22px;bottom:76px}
  .close-title{position:absolute;left:64px;right:64px;top:420px;font:400 132px/1.0 'Instrument Serif'}
  .close-sub{position:absolute;left:64px;right:64px;top:720px;font:400 40px/1.4 'Inter Tight';color:rgba(255,255,255,.86)}
`;

function page(body: string): string {
  const links = FONT_CSS.map((href) => `<link rel="stylesheet" href="${href}">`).join("");
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8">${links}<style>${STYLE}</style></head><body><div class="slide">${body}</div></body></html>`;
}

/**
 * Card-sized credit: drops labels such as "IRAC Image:" and merges repeated institutions, so
 * "IRAC Image: NASA/JPL-Caltech/CfA · Visible Light Image: NASA/JPL-Caltech/DSS" becomes "NASA/JPL-Caltech/CfA/DSS".
 * The caption keeps the full credit.
 */
export function shortCredit(credit: string): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const piece of credit.split(/\s*·\s*/)) {
    for (const p of piece.replace(/^[^:/]{1,40}:\s*/, "").split("/")) {
      const t = p.trim();
      if (t && !seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); parts.push(t); }
    }
  }
  return parts.join("/") || credit;
}

/** Credits longer than this use the smaller footer so they fit on one line. */
const CREDIT_LONG_CHARS = 44;

export function slideHtml(kind: "cover" | "info" | "closing", input: RenderInput, index: number, total: number, crop?: Crop): string {
  const top = `<div class="top"><span lang="en">finducosmos</span><span>${pad(index + 1)} / ${pad(total)}</span></div>`;
  const short = shortCredit(input.credit);
  const credit = escapeHtml(short);
  const footClass = `foot${short.length > CREDIT_LONG_CHARS ? " small" : ""}`;

  if (kind === "cover") {
    return page(`
      <div class="photo"></div><div class="shade"></div><div class="shade-top"></div>${top}
      <h1>${emphasize(input.content.title)}</h1>
      <div class="rule"></div>
      <div class="foot"><span>${escapeHtml(CATEGORY_LABEL_TR[input.category])}</span><span>kaydır →</span></div>`);
  }

  if (kind === "info") {
    const slide = input.content.slides[index - 1];
    const pic = input.slidePictures?.[index - 1];
    const own = pic?.kind === "own" ? pic : null;
    const c = own ? { x: 50, y: 50, zoom: 1 } : crop ?? { x: 50, y: 50, zoom: 1 };
    const src = own ? slidePictureFile(index) : "bg.jpg";
    const slideShort = own ? shortCredit(own.credit) : short;
    const slideFoot = `foot${slideShort.length > CREDIT_LONG_CHARS ? " small" : ""}`;
    // A picture chosen for the slide is shown whole (panels, labels and diagrams must not be cut); the cover may be cropped.
    const fit = own ? "object-fit:contain;" : "";
    const imgStyle = `${fit}object-position:${c.x}% ${c.y}%;transform-origin:${c.x}% ${c.y}%;transform:scale(${c.zoom})`;
    return page(`
      ${top}
      <div class="info">
        ${slide.heading ? `<div class="heading">${escapeHtml(slide.heading)}</div>` : ""}
        <div class="body${slide.body.length > BODY_LONG_CHARS ? " long" : ""}">${emphasize(slide.body)}</div>
        <div class="strip"><img src="${src}" alt="" style="${imgStyle}"></div>
      </div>
      <div class="rule"></div>
      <div class="${slideFoot}"><span>Görsel: ${escapeHtml(slideShort)}</span><span>→</span></div>`);
  }

  return page(`
    <div class="photo" style="opacity:.35"></div><div class="shade-top"></div>${top}
    <div class="close-title">Kaydet &amp; <em>takip et</em></div>
    <div class="close-sub">Her gün evrenden bir hikâye.<br>${escapeHtml(ACCOUNT_HANDLE)}</div>
    <div class="rule"></div>
    <div class="${footClass}"><span>Görsel: ${credit}</span><span>Kaynak: NASA</span></div>`);
}
