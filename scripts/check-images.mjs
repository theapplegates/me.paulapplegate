import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import { fromHtml } from "hast-util-from-html";
import sharp from "sharp";
import manifest from "../src/data/images.json" with { type: "json" };
import social from "../src/data/social.json" with { type: "json" };

const FORMATS = ["jxl", "avif", "webp"];
const paths = new Map();

function parseSrcset(srcset) {
  return srcset.split(/,\s*/).map(part => {
    const [url, descriptor] = part.trim().split(/\s+/);
    return { url, width: Number(descriptor?.replace(/w$/, "")) };
  });
}

async function checkFile(url, expected, label) {
  const file = `dist${url}`;
  const info = await stat(file);
  if (expected.bytes !== undefined) assert.equal(info.size, expected.bytes, `${label}: ${url} size`);
  const known = paths.get(url);
  if (known) {
    assert.equal(known.width, expected.width, `${label}: ${url} width`);
    assert.equal(known.format, expected.format, `${label}: ${url} format`);
  } else {
    paths.set(url, { ...expected });
  }
}

for (const [id, entry] of Object.entries(manifest.images)) {
  assert.ok(entry.artDirection?.length > 0, `${id}: artDirection groups`);
  for (const [index, group] of entry.artDirection.entries()) {
    const label = `${id}@${group.from}`;
    assert.equal(group.from, index === 0 ? 0 : entry.artDirection[index - 1].to, `${label}: contiguous range`);
    assert.equal(group.to, entry.artDirection[index + 1]?.from ?? null, `${label}: range end`);
    assert.equal(group.media, group.to === null ? null : `(max-width: ${group.to - 1}px)`, `${label}: media`);
    assert.deepEqual(group.widths, [...group.widths].sort((a, b) => a - b), `${label}: widths sorted`);
    for (const width of group.widths) {
      assert.ok(width <= group.intrinsic.width, `${label}: ${width} <= ${group.intrinsic.width} (no upscale)`);
    }
    for (const format of FORMATS) {
      const f = group.formats[format];
      assert.ok(f, `${label}: ${format}`);
      const candidates = parseSrcset(f.srcset);
      assert.deepEqual(candidates.map(c => c.width), group.widths, `${label}: ${format} srcset widths`);
      assert.ok(candidates.some(c => c.url === f.fallback), `${label}: ${format} fallback in srcset`);
      assert.match(f.fallback, new RegExp(`^${manifest.publicPath}/${id}/${id}-\\d+-[0-9a-f]{8}\\.${format}$`));
      for (const { url, width } of candidates) {
        assert.ok(url.startsWith(`${manifest.publicPath}/${id}/`), `${label}: ${url} under image folder`);
        assert.match(url, new RegExp(`-${width}-[0-9a-f]{8}\\.${format}$`), `${label}: ${url} width in name`);
        await checkFile(url, { width, format, bytes: f.bytes[String(width)] }, label);
      }
    }
  }
}

// The default group is mirrored at the top level for backwards compatibility.
const lastGroup = entry => entry.artDirection[entry.artDirection.length - 1];
for (const [id, entry] of Object.entries(manifest.images)) {
  const group = lastGroup(entry);
  assert.equal(entry.sizes, group.sizes, `${id}: default sizes`);
  assert.deepEqual(entry.widths, group.widths, `${id}: default widths`);
  assert.equal(entry.formats.webp.fallback, group.formats.webp.fallback, `${id}: default fallback`);
}

// Social card is a real 1200×630 JPEG.
const socialFile = `dist${social.url}`;
assert.ok((await stat(socialFile)).size > 0, social.url);
const socialMeta = await sharp(socialFile).metadata();
assert.deepEqual([socialMeta.width, socialMeta.height, socialMeta.format], [1200, 630, "jpeg"], social.url);

const normalize = value => value.replace(/\s+/g, " ").trim();
const baseSizes = value => (value ?? "").replace(/^auto,\s*/, "").trim();

let count = 0;
let artDirected = 0;

function visit(node, parent, page) {
  const p = node.properties ?? {};
  if (node.tagName === "meta" && [p.property, p.name].some(k => ["og:image", "twitter:image"].includes(k))) {
    assert.equal(new URL(p.content).pathname, social.url, `${page}: social image`);
  }
  if (node.tagName === "img" && !p.src?.endsWith(".svg")) {
    const where = `${page}: ${p.alt || p.src}`;
    assert.equal(parent?.tagName, "picture", where);
    assert.ok(paths.has(p.src) && p.src.endsWith(".webp") && typeof p.alt === "string", where);

    const id = p.src.slice(manifest.publicPath.length + 1).split("/")[0];
    const entry = manifest.images[id];
    assert.ok(entry, `${where}: known image id ${id}`);
    const groups = entry.artDirection;
    if (groups.length > 1) artDirected++;

    const sources = parent.children.filter(c => c.tagName === "source").map(c => c.properties);
    const expected = groups.flatMap(group =>
      FORMATS.map(format => ({ group, format, entry: group.formats[format] })));
    assert.equal(sources.length, expected.length, `${where}: source count`);
    for (const [i, source] of sources.entries()) {
      const { group, format, entry: f } = expected[i];
      assert.equal(source.type, f.mime, `${where}: source ${i} type`);
      assert.equal(source.media ?? null, group.media, `${where}: source ${i} media`);
      assert.equal(normalize(source.srcSet), normalize(f.srcset), `${where}: source ${i} srcset`);
      assert.equal(baseSizes(source.sizes), group.sizes, `${where}: source ${i} sizes`);
    }

    const fallback = groups[groups.length - 1];
    assert.equal(p.src, fallback.formats.webp.fallback, where);
    assert.equal(normalize(p.srcSet), normalize(fallback.formats.webp.srcset), `${where}: img srcset`);
    assert.equal(baseSizes(p.sizes), fallback.sizes, `${where}: img sizes`);
    assert.equal(Number(p.width), fallback.intrinsic.width, `${where}: img width`);
    assert.equal(Number(p.height), fallback.intrinsic.height, `${where}: img height`);
    count++;
  }
  for (const child of node.children ?? []) visit(child, node, page);
}

const pages = (await readdir("dist", { recursive: true })).filter(name => name.endsWith(".html"));
for (const page of pages) {
  const html = await readFile(`dist/${page}`, "utf8");
  assert.doesNotMatch(html, /res\.cloudinary\.com|<(?:jimp|cloudinary)-picture\b/i, page);
  visit(fromHtml(html), null, page);
}
assert.ok(count > 0, "No responsive photos in production HTML");
assert.ok(artDirected > 0, "No art-directed pictures in production HTML");
console.log(
  `Verified ${count} pictures (${artDirected} art-directed) on ${pages.length} pages and ${paths.size} local files.`,
);
