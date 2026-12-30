import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import sharp from "sharp";
import { photoId } from "../src/lib/photo-key.mjs";
import { layout, loadImagesConfig, referencedKeys } from "../images.config.mjs";
import { evaluateSizes, normalizeLayout, renderedSlotWidth } from "../src/pipeline/breakpoints.ts";
import { decodeJxl } from "../src/pipeline/encode.ts";
import { getPictureData, manifest, socialImage } from "../src/lib/images.mjs";
import social from "../src/data/social.json" with { type: "json" };
import rehypeJimpPicture from "../src/plugins/rehype-jimp-picture.mjs";

const FORMATS = ["jxl", "avif", "webp"];
const lastGroup = entry => entry.artDirection[entry.artDirection.length - 1];

test("every generated file exists, has the advertised dimensions and never upscales", async () => {
  const files = new Set();
  for (const [key, entry] of Object.entries(manifest.images)) {
    for (const group of entry.artDirection) {
      const cropped = group.intrinsic;
      if (group.crop) {
        assert.deepEqual([group.crop.width, group.crop.height], [cropped.width, cropped.height], key);
        assert.ok(group.crop.left >= 0 && group.crop.top >= 0, key);
        assert.ok(group.crop.left + group.crop.width <= entry.intrinsic.width, key);
        assert.ok(group.crop.top + group.crop.height <= entry.intrinsic.height, key);
      }
      assert.deepEqual(group.widths, [...group.widths].sort((a, b) => a - b), key);
      for (const width of group.widths) {
        assert.ok(width > 0 && width <= cropped.width, `${key}@${group.from}: ${width} <= ${cropped.width}`);
        const expectedHeight = Math.max(1, Math.round((width * cropped.height) / cropped.width));
        for (const format of FORMATS) {
          const f = group.formats[format];
          const url = f.srcset.split(", ").find(part => part.startsWith(`${manifest.publicPath}/${key}/`) && part.split(" ")[1] === `${width}w`)?.split(" ")[0];
          assert.ok(url, `${key}@${group.from} ${format} ${width}w in srcset`);
          const file = `public${url}`;
          const bytes = await readFile(file);
          assert.equal(bytes.length, f.bytes[String(width)], `${url} byte size`);
          files.add(url);
          if (format === "jxl") {
            // JPEG XL codestream signature.
            assert.deepEqual([...bytes.subarray(0, 2)], [0xff, 0x0a], `${url} codestream`);
          } else {
            const meta = await sharp(bytes).metadata();
            assert.equal(meta.format, format === "avif" ? "heif" : format, url);
            assert.equal(meta.width, width, url);
            assert.ok(Math.abs(meta.height - expectedHeight) <= 1, `${url}: height ${meta.height} vs ~${expectedHeight}`);
          }
        }
      }
      // Decode one JXL per group (the widest) to prove the WASM stream is real.
      const widest = group.widths[group.widths.length - 1];
      const jxlUrl = group.formats.jxl.srcset.split(", ").at(-1).split(" ")[0];
      const decoded = await decodeJxl(await readFile(`public${jxlUrl}`));
      assert.equal(decoded.width, widest, `${key}@${group.from} JXL width`);
      const jxlHeight = Math.max(1, Math.round((widest * cropped.height) / cropped.width));
      assert.ok(Math.abs(decoded.height - jxlHeight) <= 1, `${key}@${group.from} JXL height ${decoded.height} vs ~${jxlHeight}`);
    }
  }
  assert.equal(files.size, manifest.stats.variants, "every variant in the manifest was checked");

  const socialMeta = await sharp(`public${social.url}`).metadata();
  assert.deepEqual([socialMeta.width, socialMeta.height, socialMeta.format], [1200, 630, "jpeg"]);
});

test("art-direction groups carry media conditions, crops and slots derived from the layout", () => {
  const hero = manifest.images.hero;
  assert.deepEqual(hero.artDirection.map(g => g.media), [
    "(max-width: 767px)",
    "(max-width: 1000px)",
    null,
  ]);
  assert.deepEqual(hero.artDirection.map(g => Number(g.crop?.aspect.toFixed(4))), [1.3333, 1, 1.5]);
  assert.deepEqual(hero.artDirection.map(g => g.slot), [
    { fraction: 1, coverHeight: 300 },
    { fraction: 1 / 2.05, gap: 30, coverHeight: 390 },
    { fraction: 1 / 2.05, gap: 55, coverHeight: 420 },
  ]);

  const about = manifest.images.about;
  assert.deepEqual(about.artDirection.map(g => g.media), ["(max-width: 767px)", null]);
  assert.deepEqual(about.artDirection.map(g => g.slot), [
    { fraction: 1, inset: 2, coverHeight: 310 },
    { fraction: 0.5, gap: 70, inset: 2, coverHeight: 500 },
  ]);
  assert.deepEqual(about.artDirection.map(g => Number(g.crop?.aspect.toFixed(4))), [1.3333, 1]);

  const lake = manifest.images.lake;
  assert.deepEqual(lake.artDirection.map(g => g.media), ["(max-width: 767px)", null]);
  assert.deepEqual(lake.artDirection.map(g => g.slot), [{ fixedWidth: 83 }, { fixedWidth: 154 }]);
  assert.deepEqual(lake.artDirection[0].widths, [83, 125, 166]);
  assert.equal(lake.artDirection[0].sizes, "83px");
  assert.deepEqual(lake.artDirection[1].widths, [154, 231, 308]);
  assert.equal(lake.artDirection[1].sizes, "154px");
  assert.deepEqual(lake.artDirection.map(g => [g.crop.width, g.crop.height]), [[933, 933], [1187, 933]]);

  const tree = manifest.images.tree;
  assert.ok(tree.artDirection.every(g => g.crop?.aspect === 1));
  assert.ok(tree.artDirection.every(g => g.intrinsic.width === g.intrinsic.height));
  assert.deepEqual(tree.artDirection.map(g => g.media), [
    "(max-width: 767px)",
    "(max-width: 1024px)",
    "(max-width: 1279px)",
    null,
  ]);

  // Top-level mirrors the default group.
  for (const entry of Object.values(manifest.images)) {
    const group = lastGroup(entry);
    assert.equal(entry.sizes, group.sizes);
    assert.deepEqual(entry.formats, group.formats);
    assert.ok(group.intrinsic.width <= entry.intrinsic.width);
  }
});

test("sizes in the manifest describe the required source width at every viewport in each group range", () => {
  const normalized = normalizeLayout(layout);
  for (const [key, entry] of Object.entries(manifest.images)) {
    for (const group of entry.artDirection) {
      const from = Math.max(group.from, layout.minViewport);
      const to = group.to === null ? layout.maxViewport : Math.min(group.to - 1, layout.maxViewport);
      const probes = new Set();
      for (let v = Math.ceil(from); v <= Math.floor(to); v++) probes.add(v);
      for (const bp of group.plan.breakpoints) {
        for (const delta of [-0.001, 0, 0.001]) {
          const v = bp.viewport + delta;
          if (v >= from && v <= to) probes.add(v);
        }
      }
      for (const v of probes) {
        const expected = renderedSlotWidth(normalized, group.slot, group.intrinsic.aspectRatio, v);
        const reported = evaluateSizes(group.sizes, v);
        assert.ok(
          reported >= expected - 0.001 && reported <= expected + 0.02,
          `${key}@${group.from} at ${v}px: sizes ${reported}, layout ${expected}`,
        );
      }
    }
  }
});

test("page sources prefer JXL then AVIF then WebP, grouped by art direction, with a responsive fallback", () => {
  const { sources, img } = getPictureData("lake", { sizes: "162px" });
  assert.deepEqual(sources.map(s => s.type), [
    "image/jxl", "image/avif", "image/webp",
    "image/jxl", "image/avif", "image/webp",
  ]);
  assert.deepEqual(sources.map(s => s.media ?? null), [
    "(max-width: 767px)", "(max-width: 767px)", "(max-width: 767px)",
    null, null, null,
  ]);
  assert.ok([...sources, img].every(s => s.sizes === "162px"));
  assert.match(img.srcset, /-308-[0-9a-f]{8}\.webp 308w$/);
  assert.match(img.src, /\.webp$/);
  assert.equal(img.width, 1187);
  assert.equal(img.height, 933);
  assert.match(socialImage(), /^\/images\/social\/social-1200x630-[0-9a-f]{8}\.jpg$/);
  assert.equal(socialImage(), social.url);
  assert.throws(() => getPictureData("social"), /Register photo/);
  assert.throws(() => getPictureData("unknown"), /Register photo/);
});

test("only lazy images use auto sizes and explicit hints win", () => {
  const tree = getPictureData("tree");
  const fallback = lastGroup(manifest.images.tree);
  assert.equal(tree.img.sizes, `auto, ${fallback.sizes}`);
  assert.ok(tree.sources.every((source, index) => {
    const group = manifest.images.tree.artDirection[Math.floor(index / 3)];
    return source.sizes === `auto, ${group.sizes}`;
  }));

  const heroEager = getPictureData("hero", { loading: "eager", sizes: "auto, 631px" });
  assert.equal(heroEager.img.sizes, "631px");
  assert.ok(heroEager.sources.every(source => source.sizes === "631px"));
  assert.equal(getPictureData("hero", { sizes: "auto, 631px" }).img.sizes, "auto, 631px");

  const aboutHint = getPictureData("about", { sizes: "751px" });
  assert.equal(aboutHint.img.sizes, "751px");
  assert.ok(aboutHint.sources.every(source => source.sizes === "751px"));

  const hero = getPictureData("hero", { loading: "eager" });
  assert.equal(hero.img.sizes, lastGroup(manifest.images.hero).sizes);
  assert.ok(!hero.sources.some(source => source.sizes.startsWith("auto")));
});

test("config auto-discovers blog images without aliasing files twice", () => {
  const config = loadImagesConfig();
  assert.equal(config.images.length, Object.keys(manifest.images).length);
  assert.equal(new Set(config.images.map(image => image.id)).size, config.images.length);
  // Only hero/lake and about/forest intentionally share source files.
  assert.equal(new Set(config.images.map(image => image.file)).size, config.images.length - 2);
  for (const key of [
    "contestant", "family", "snow-road", "trumpet", "tree", "windmill", "france", "mountains",
    "filip-kvasnak-unbGP5xADuk-unsplash",
  ]) {
    assert.ok(manifest.images[key], key);
  }
});

test("Markdown keeps captions, code, alt text, priority and art-direction sources", async () => {
  const processor = await createMarkdownProcessor({ syntaxHighlight: false, rehypePlugins: [rehypeJimpPicture] });
  const { code } = await processor.render([
    '![A lake](jimp:lake "Day one")',
    '<figure>\n<jimp-picture src="tree" alt="" loading="eager" fetchpriority="high"></jimp-picture>\n<figcaption>View</figcaption>\n</figure>',
    '`<jimp-picture src="missing" alt="code">`',
  ].join("\n\n"));
  assert.equal(code.match(/<picture /g)?.length, 2);
  assert.match(code, /title="Day one"/);
  assert.match(code, /alt="A lake"/);
  assert.match(code, /fetchpriority="high"/i);
  assert.match(code, /<source media="\(max-width: 767px\)" type="image\/jxl"/);
  assert.match(code, /<figcaption>View<\/figcaption>/);
  assert.match(code, /<code>.*jimp-picture/);
  // lake has 2 art-direction groups × 3 formats = 6 sources; tree has 4 × 3 = 12.
  assert.equal(code.match(/<source /g)?.length, 18);
  assert.equal(code.match(/<source media="\(max-width: 767px\)"/g)?.length, 6);
  assert.match(code, /<img [^>]*sizes="auto, 154px"/);
});

test("MDX rejects missing alt text, expressions and invalid priority", () => {
  const convert = attrs => rehypeJimpPicture()({ type: "root", children: [{
    type: "mdxJsxFlowElement", name: "jimp-picture",
    attributes: Object.entries({ src: "tree", ...attrs }).map(([name, value]) =>
      ({ type: "mdxJsxAttribute", name, value })),
  }] }, { fail(message) { throw new Error(message); } });
  assert.throws(() => convert({}), /alt text/);
  assert.throws(() => convert({ alt: { type: "mdxJsxAttributeValueExpression" } }), /literal value/);
  assert.throws(() => convert({ alt: "", fetchpriority: "now" }), /fetchpriority/);
});

test("spaced filenames stay distinct and work in Markdown, tags, and covers", async t => {
  const name = "Cloud--test  trails";
  const id = photoId(name);
  assert.match(id, /^[a-zA-Z0-9_-]+$/);
  assert.notEqual(id, photoId("Cloud--test-trails"));
  assert.notEqual(id, photoId("Cloud--test trails"));
  assert.equal(photoId("snow-road"), "snow-road");
  const markdown = `![Plane](jimp:${name} "Jet trails")`;
  const encoded = "![Plane](jimp:Cloud--test%20%20trails)";
  const tag = `<jimp-picture src="${name}" alt="Plane"></jimp-picture>`;
  for (const line of [markdown, encoded, tag, `coverImage: "${name}"`, `<Picture src={'${name}'} />`]) {
    assert.deepEqual([...referencedKeys(line)], [name]);
  }

  const original = manifest.images[id];
  t.after(() => {
    if (original) manifest.images[id] = original;
    else delete manifest.images[id];
  });
  manifest.images[id] = manifest.images.lake;
  assert.deepEqual(getPictureData(name), getPictureData("lake"));
  const processor = await createMarkdownProcessor({ syntaxHighlight: false, rehypePlugins: [rehypeJimpPicture] });
  const { code } = await processor.render([
    `Before ${markdown} and ${encoded} after.`,
    tag,
    `\`${markdown}\``,
    "\\![literal](jimp:no such image)",
    "![ordinary](unrelated file)",
  ].join("\n\n"));
  assert.equal(code.match(/<picture /g)?.length, 3);
  assert.match(code, /title="Jet trails"/);
  assert.match(code, /Before <picture/);
  assert.match(code, /<\/picture> after\./);
  assert.match(code, /<code>!\[Plane\]/);
  assert.ok(code.includes("![literal](jimp:no such image)"));
  assert.ok(code.includes("![ordinary](unrelated file)"));
});
