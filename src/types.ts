export const CATEGORIES = [
  "solar_system",
  "stars_galaxies",
  "black_holes",
  "missions_history",
  "scale",
  "apod",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABEL_TR: Record<Category, string> = {
  solar_system: "Güneş Sistemi",
  stars_galaxies: "Yıldızlar & Galaksiler",
  black_holes: "Kara Delikler",
  missions_history: "Görevler & Tarih",
  scale: "Ölçek",
  apod: "Günün Görüntüsü",
};

export const CATEGORY_LABEL_EN: Record<Category, string> = {
  solar_system: "Solar System",
  stars_galaxies: "Stars & Galaxies",
  black_holes: "Black Holes",
  missions_history: "Missions & History",
  scale: "Scale",
  apod: "Picture of the Day",
};

export interface HistoryEntry {
  date: string; // YYYY-MM-DD, Europe/Istanbul
  category: Category;
  title: string;
  /** published: posted to Instagram by the bot; prepared: handed over in a GitHub issue to post by hand. */
  status: "published" | "prepared";
  mediaId?: string;
  permalink?: string;
  issueUrl?: string;
  /** Link of the nasa.gov news story the post was made from; absent for a timeless or APOD post. */
  newsUrl?: string;
}

export interface TopicChoice {
  category: Category;
  titleTr: string;
  searchQueryEn: string;
  useApod: boolean;
  /** Link of the chosen nasa.gov news item; null/absent for a timeless (or APOD) topic. */
  newsUrl?: string | null;
}

export interface SourceMaterial {
  text: string; // NASA's own description, plain text
  sourceUrl: string;
  credit: string; // e.g. "NASA/JPL-Caltech"
  image: Buffer;
  /** News topics only: the article's other usable pictures, offered first for the info slides. */
  extraPictures?: NewsPicture[];
}

export interface Slide {
  heading?: string;
  body: string;
  /** English NASA Image Library searches for a picture of exactly what this slide says. */
  imageQueriesEn?: string[];
  /** 1–3 short lines that tell this slide in the Reel; missing in posts made before the Reel existed. */
  reel?: string[];
}

export interface CarouselContent {
  title: string; // cover headline; one word may be wrapped in *asterisks* for italic accent
  slides: Slide[]; // 2–3 info slides (cover and closing are added by the renderer)
  caption: string; // body text only; credits and hashtags are appended by buildCaption
  hashtags: string[]; // without '#'
}

/** One recent nasa.gov news article from the RSS feed. */
export interface NewsItem {
  title: string;
  /** Article URL; also the news item's identity (TopicChoice.newsUrl). */
  link: string;
  published: Date;
  categories: string[];
  /** Plain-text teaser, at most 400 characters. */
  summary: string;
  /** content:encoded: the article's full HTML, figures included. */
  html: string;
}

/** A usable picture from a news article (NASA-hosted, no third-party rights, already downloaded). */
export interface NewsPicture {
  id: string; // NEWS-1, NEWS-2, … in article order
  title: string; // the article title
  description: string; // the figure caption ("" when none)
  credit: string;
  url: string;
  image: Buffer;
}
