import { z } from "zod";
import { CATEGORIES } from "./types.js";

export const TopicSchema = z.object({
  category: z.enum(CATEGORIES),
  titleTr: z.string().describe("Short Turkish topic title, max 80 characters"),
  searchQueryEn: z.string().describe("2-5 word English search query for the NASA Image Library"),
  useApod: z.boolean().describe("true only if the topic is today's APOD"),
  newsUrl: z.string().nullable().describe("link of the chosen item from the recent NASA news list, or null for a timeless topic"),
});

export const CarouselSchema = z.object({
  title: z.string().describe("Turkish cover headline that opens a curiosity gap with a concrete detail, max 70 chars; wrap exactly one word in *asterisks* for emphasis"),
  slides: z
    .array(z.object({
      heading: z.string().optional(),
      body: z.string(),
      imageQueriesEn: z
        .array(z.string())
        .describe("2-3 varied English NASA Image Library searches (2-5 words each): one specific, one broader; for a spacecraft or mission also one like '<name> artist concept', for a picture of exactly what this slide talks about"),
      reel: z
        .array(z.string())
        .describe("1-3 short Turkish lines (max 50 characters each) that tell this slide's body in order for a vertical video, one line on screen at a time; shorten and split the body, add nothing it does not say; one word may be wrapped in *asterisks*"),
    }))
    .describe("2 or 3 Turkish slides that tell one story in order: setup, surprise, payoff; each body max 180 characters"),
  caption: z.string().describe("Turkish Instagram caption body, 300-900 characters, no hashtags; adds to the slides instead of repeating them and ends with a question"),
  hashtags: z.array(z.string()).describe("8-12 hashtags without '#', mixed Turkish and English"),
});

export const VerifySchema = z.object({
  supported: z.boolean(),
  unsupported: z.array(z.string()).describe("Exact sentences not supported by the source text"),
});
