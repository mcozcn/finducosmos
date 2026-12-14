import { describe, it, expect } from "vitest";
import { buildCaption, CORE_HASHTAGS, youtubeDescription, youtubeTitle } from "../src/caption.js";
import type { ReelContent } from "../src/types.js";

const base: ReelContent = { title: "t", subject: "s", scenes: [], caption: "Body text.", hashtags: ["#Saturn", "space", "rings"] };

describe("buildCaption", () => {
  it("appends credit, source, follow line, a blank line and the Reel's own tags before the core ones", () => {
    const c = buildCaption(base, { credit: "NASA/JPL-Caltech", sourceUrl: "https://images.nasa.gov/details/X" });
    expect(c).toBe([
      "Body text.",
      "📷 NASA/JPL-Caltech",
      "Source: https://images.nasa.gov/details/X",
      "Follow for a new piece of the universe every day → @finducosmos",
      "",
      "#Saturn #rings #space #nasa",
    ].join("\n"));
  });

  it("uses only the English core hashtags", () => {
    expect(CORE_HASHTAGS).toEqual(["space", "nasa"]);
  });

  it("caps hashtags at Instagram's 5 and total length at 2200", () => {
    const many = { ...base, caption: "x".repeat(3000), hashtags: Array.from({ length: 50 }, (_, i) => `tag${i}`) };
    const c = buildCaption(many, { credit: "NASA", sourceUrl: "u" });
    expect(c.length).toBeLessThanOrEqual(2200);
    expect(c.match(/#\S+/g)).toEqual(["#tag0", "#tag1", "#tag2", "#space", "#nasa"]);
    expect(c).toContain("📷 NASA"); // credit survives truncation
  });

  it("keeps tag case, strips punctuation, dedupes case-insensitively", () => {
    const c = buildCaption({ ...base, hashtags: ["ISS", "black-hole", "#Saturn", "saturn", "NASA"] }, { credit: "NASA", sourceUrl: "u" });
    expect(c.match(/#\S+/g)).toEqual(["#ISS", "#blackhole", "#Saturn", "#space", "#nasa"]);
  });

  it("always includes the core hashtags", () => {
    const c = buildCaption({ ...base, hashtags: [] }, { credit: "NASA", sourceUrl: "u" });
    for (const h of CORE_HASHTAGS) expect(c).toContain(`#${h}`);
  });
});

describe("buildCaption hashtag budget", () => {
  const count = (c: string) => (c.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;

  it("counts #tags in the caption body toward the 5-tag limit", () => {
    const c = buildCaption({ ...base, caption: "Look at #Jupiter and #Juno.", hashtags: ["t0", "t1", "t2"] }, { credit: "NASA", sourceUrl: "u" });
    expect(count(c)).toBe(5);
    expect(c).toContain("#t0");
    expect(c).toContain("#nasa");
  });

  it("drops the footer tag line when the body already uses all 5", () => {
    const body = Array.from({ length: 5 }, (_, i) => `#b${i}`).join(" ");
    const c = buildCaption({ ...base, caption: body }, { credit: "NASA", sourceUrl: "u" });
    expect(count(c)).toBe(5);
    expect(c.endsWith("@finducosmos")).toBe(true);
  });
});

describe("YouTube Shorts text", () => {
  it("uses the plain Reel title, cut to YouTube's 100 characters", () => {
    expect(youtubeTitle({ ...base, title: "A *black* hole" })).toBe("A black hole");
    const t = youtubeTitle({ ...base, title: "x".repeat(150) });
    expect(t).toHaveLength(100);
    expect(t.endsWith("…")).toBe(true);
  });

  it("swaps the Instagram follow line for a subscribe line and adds #Shorts to the tags", () => {
    const caption = buildCaption(base, { credit: "NASA", sourceUrl: "u" });
    const d = youtubeDescription(caption);
    expect(d).not.toContain("@finducosmos");
    expect(d).toContain("Subscribe for a new piece of the universe every day");
    expect(d).toContain("📷 NASA");
    expect(d.endsWith("#Saturn #rings #space #nasa #Shorts")).toBe(true);
  });

  it("adds a #Shorts line when the caption has no tag line", () => {
    const d = youtubeDescription("Body.\n📷 NASA\nSource: u\nFollow for a new piece of the universe every day → @finducosmos");
    expect(d.endsWith("Subscribe for a new piece of the universe every day\n\n#Shorts")).toBe(true);
  });
});
