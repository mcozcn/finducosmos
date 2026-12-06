import { describe, it, expect, afterEach } from "vitest";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { imageSize } from "image-size";
import { escapeHtml, emphasize, shortCredit, slideHtml, type RenderInput } from "../src/render/editorial.js";
import { renderCarousel } from "../src/render/render.js";

// 1x1 JPEG
const PIXEL = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64");

const input: RenderInput = {
  content: {
    title: "Satürn'ün halkaları *yavaşça* yok oluyor",
    slides: [{ body: "Halkalar milyarlarca buz parçasından oluşur." }, { heading: "Buz yağmuru", body: "Parçalar gezegene doğru yağar." }],
    caption: "c", hashtags: [],
  },
  category: "solar_system",
  credit: "NASA/JPL-Caltech",
  image: PIXEL,
};

describe("editorial html", () => {
  it("escapes html and turns *word* into an accent em", () => {
    expect(escapeHtml(`<a href="x">&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
    expect(emphasize("bir *iki* üç")).toBe("bir <em>iki</em> üç");
    expect(emphasize("<b>*x*</b>")).toBe("&lt;b&gt;<em>x</em>&lt;/b&gt;");
  });

  it("cover shows headline, counter and category", () => {
    const h = slideHtml("cover", input, 0, 4);
    expect(h).toContain("<em>yavaşça</em>");
    expect(h).toContain("01 / 04");
    expect(h).toContain("Güneş Sistemi");
    expect(h).not.toContain("AI görseli");
  });

  it("an info slide with its own picture shows it with its own credit", () => {
    const own = { ...input, slidePictures: [{ kind: "own" as const, image: PIXEL, credit: "NASA/JPL-Caltech/Voyager" }] };
    const h = slideHtml("info", own, 1, 4, { x: 30, y: 70, zoom: 1.8 });
    expect(h).toContain('src="slide-1.jpg"');
    expect(h).toContain("object-fit:contain");
    expect(slideHtml("info", input, 1, 4)).not.toContain("object-fit:contain");
    expect(h).toContain("transform:scale(1)");
    expect(h).toContain("Görsel: NASA/JPL-Caltech/Voyager");
    expect(slideHtml("info", own, 2, 4)).toContain('src="bg.jpg"');
  });

  it("an info slide shows a zoomed region of the same picture, or the whole picture without a crop", () => {
    const zoomed = slideHtml("info", input, 1, 4, { x: 30, y: 70, zoom: 1.8 });
    expect(zoomed).toContain('src="bg.jpg"');
    expect(zoomed).toContain("object-position:30% 70%");
    expect(zoomed).toContain("transform:scale(1.8)");
    expect(slideHtml("info", input, 2, 4)).toContain("transform:scale(1)");
  });

  it("shortCredit drops labels and merges repeated institutions", () => {
    expect(shortCredit("IRAC Image: NASA/JPL-Caltech/Harvard-Smithsonian CfA/ESA/STScI · Visible Light Image: NASA/JPL-Caltech/Harvard-Smithsonian CfA/DSS"))
      .toBe("NASA/JPL-Caltech/Harvard-Smithsonian CfA/ESA/STScI/DSS");
    expect(shortCredit("NASA/JPL-Caltech/Space Science Institute")).toBe("NASA/JPL-Caltech/Space Science Institute");
    expect(shortCredit("NASA APOD")).toBe("NASA APOD");
  });

  it("long credits use the smaller footer; short ones do not", () => {
    const long = { ...input, credit: "IRAC Image: NASA/JPL-Caltech/Harvard-Smithsonian CfA/ESA/STScI · Visible Light Image: NASA/DSS" };
    expect(slideHtml("closing", long, 3, 4)).toContain('class="foot small"');
    expect(slideHtml("closing", input, 3, 4)).not.toContain('class="foot small"');
  });

  it("credit footers stay on one line and the cover has a shade behind the top bar", () => {
    expect(slideHtml("info", input, 1, 4)).toContain("text-overflow:ellipsis");
    expect(slideHtml("cover", input, 0, 4)).toContain('class="shade-top"');
    expect(slideHtml("closing", input, 3, 4)).toContain('class="shade-top"');
  });

  it("info slides carry no numeral (the counter at the top shows the position)", () => {
    expect(slideHtml("info", input, 2, 4)).not.toMatch(/class="num"|>ii.</);
  });

  it("long info bodies use the smaller body class", () => {
    const long = { ...input, content: { ...input.content, slides: [{ heading: "H", body: "a".repeat(180) }] } };
    expect(slideHtml("info", long, 1, 3)).toContain('class="body long"');
    expect(slideHtml("info", input, 1, 4)).toContain('class="body"');
  });

  it("credit footers use a text label, not an emoji", () => {
    for (const kind of ["info", "closing"] as const) {
      const h = slideHtml(kind, input, 1, 4);
      expect(h).toContain("Görsel: NASA/JPL-Caltech");
      expect(h).not.toContain("📷");
    }
  });
});

describe("renderCarousel", () => {
  let dir = "";
  afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }); });

  it("renders cover + info slides + closing as 1080x1350 JPEGs under 8MB", async () => {
    dir = await mkdtemp(join(tmpdir(), "fc-render-"));
    const files = await renderCarousel({ ...input, slidePictures: [{ kind: "own", image: PIXEL, credit: "NASA/ESA" }, { kind: "whole" }] }, dir);
    await expect(stat(join(dir, "html", "slide-1.jpg"))).resolves.toBeTruthy();
    expect(files.map((f) => basename(f))).toEqual(["01.jpg", "02.jpg", "03.jpg", "04.jpg"]);
    for (const f of files) {
      const buf = await readFile(f);
      expect(imageSize(buf)).toMatchObject({ width: 1080, height: 1350, type: "jpg" });
      expect((await stat(f)).size).toBeLessThan(8 * 1024 * 1024);
    }
  }, 60_000);
});
