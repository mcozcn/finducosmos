import { describe, it, expect } from "vitest";
import { buildCaption, CORE_HASHTAGS } from "../src/caption.js";
import type { ReelContent } from "../src/types.js";

const base: ReelContent = { title: "t", subject: "s", scenes: [], caption: "Body text.", hashtags: ["#Saturn", "space", "rings"] };

describe("buildCaption", () => {
  it("appends credit, source, follow line, a blank line and normalized, deduped hashtags", () => {
    const c = buildCaption(base, { credit: "NASA/JPL-Caltech", sourceUrl: "https://images.nasa.gov/details/X" });
    expect(c).toBe([
      "Body text.",
      "📷 NASA/JPL-Caltech",
      "Source: https://images.nasa.gov/details/X",
      "Follow for a new piece of the universe every day → @finducosmos",
      "",
      "#space #astronomy #nasa #universe #astrophotography #Saturn #rings",
    ].join("\n"));
  });

  it("uses only the English core hashtags", () => {
    expect(CORE_HASHTAGS).toEqual(["space", "astronomy", "nasa", "universe", "astrophotography"]);
  });

  it("caps hashtags at 30 and total length at 2200", () => {
    const many = { ...base, caption: "x".repeat(3000), hashtags: Array.from({ length: 50 }, (_, i) => `tag${i}`) };
    const c = buildCaption(many, { credit: "NASA", sourceUrl: "u" });
    expect(c.length).toBeLessThanOrEqual(2200);
    expect((c.match(/#\S+/g) ?? []).length).toBeLessThanOrEqual(30);
    expect(c).toContain("📷 NASA"); // credit survives truncation
  });

  it("keeps tag case, strips punctuation, dedupes case-insensitively", () => {
    const c = buildCaption({ ...base, hashtags: ["ISS", "black-hole", "#Saturn", "saturn", "NASA"] }, { credit: "NASA", sourceUrl: "u" });
    expect(c).toContain("#ISS");
    expect(c).toContain("#blackhole");
    expect(c.match(/#saturn\b/gi)).toHaveLength(1);
    expect(c).toContain("#Saturn");
    expect(c.match(/#nasa\b/gi)).toHaveLength(1);
  });

  it("always includes the core hashtags", () => {
    const c = buildCaption({ ...base, hashtags: [] }, { credit: "NASA", sourceUrl: "u" });
    for (const h of CORE_HASHTAGS) expect(c).toContain(`#${h}`);
  });
});

describe("buildCaption hashtag budget", () => {
  const count = (c: string) => (c.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;

  it("counts #tags in the caption body toward the 30-tag limit", () => {
    const body = Array.from({ length: 25 }, (_, i) => `#b${i}`).join(" ");
    const c = buildCaption({ ...base, caption: body, hashtags: Array.from({ length: 12 }, (_, i) => `t${i}`) }, { credit: "NASA", sourceUrl: "u" });
    expect(count(c)).toBe(30);
    expect(c).toContain("#space"); // core tags come first
  });

  it("drops the footer tag line when the body already uses all 30", () => {
    const body = Array.from({ length: 30 }, (_, i) => `#b${i}`).join(" ");
    const c = buildCaption({ ...base, caption: body }, { credit: "NASA", sourceUrl: "u" });
    expect(count(c)).toBe(30);
    expect(c.endsWith("@finducosmos")).toBe(true);
  });
});
