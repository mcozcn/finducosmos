import { z } from "zod";
import { CATEGORIES } from "./types.js";

export const TopicSchema = z.object({
  category: z.enum(CATEGORIES),
  title: z.string().describe("Short English topic title, max 80 characters"),
  searchQueryEn: z.string().describe("2-5 word English search query for the NASA Image Library"),
  useApod: z.boolean().describe("true only if the topic is today's APOD"),
  newsUrl: z.string().nullable().describe("link of the chosen item from the recent NASA news list, or null for a timeless topic"),
});

export const ReelSchema = z.object({
  title: z.string().describe("English cover hook, max 60 characters, opens a curiosity gap with a concrete detail; wrap exactly one word in *asterisks*"),
  subject: z.string().describe("Official name of the object or mission as the source gives it, max 32 characters, e.g. 'Crab Nebula · M1'; never invent a catalogue number"),
  scenes: z.array(z.object({
    label: z.string().describe("1-3 word name for this beat, sentence case, e.g. 'Same mirror'"),
    lines: z.array(z.string()).describe("1-3 short English lines (max 50 characters each), shown one at a time, each one complete idea; at most one word per scene in *asterisks*"),
    imageQueriesEn: z.array(z.string()).describe("2-3 varied English NASA Image Library searches (2-5 words each) for a picture of exactly what this scene says; for a spacecraft or mission also '<name> artist concept'"),
  })).describe("2 or 3 scenes that tell one story in order: setup, turn, payoff"),
  caption: z.string().describe("English Instagram caption body, 300-900 characters, no hashtags; adds to the scenes instead of repeating them and ends with one specific question"),
  hashtags: z.array(z.string()).describe("3 English hashtags without '#', the most specific to this Reel: the object, mission or telescope (e.g. 'GreatRedSpot', 'Juno', 'Jupiter'); not generic ones like space or nasa, which are added automatically"),
});

export const VerifySchema = z.object({
  supported: z.boolean(),
  unsupported: z.array(z.string()).describe("Exact sentences not supported by the source text"),
});
