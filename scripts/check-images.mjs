import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import { fromHtml } from "hast-util-from-html";
import photos from "../src/data/jimp-generated.json" with { type: "json" };
import { socialImage } from "../src/lib/jimp-picture.mjs";

const paths = new Map();
for (const photo of Object.values(photos)) {
  for (const [file, size] of Object.entries(photo.files)) {
    assert.equal((await stat(`dist/jimp/${file}`)).size, size, file);
    paths.set(`/jimp/${file}`, size);
  }
}

let count = 0;
function visit(node, parent, page) {
  const p = node.properties;
  if (node.tagName === "meta" && [p.property, p.name].some(k => ["og:image", "twitter:image"].includes(k))) {
    assert.equal(new URL(p.content).pathname, socialImage, page);
  }
  if (node.tagName === "img" && !p.src?.endsWith(".svg")) {
    assert.equal(parent.tagName, "picture", page);
    const sources = parent.children.filter(c => c.tagName === "source").map(c => c.properties);
    assert.deepEqual(sources.map(s => s.type), ["image/jxl", "image/avif"], page);
    assert.ok(paths.has(p.src) && p.src.endsWith(".webp") && typeof p.alt === "string", page);
    for (const [i, part] of [...sources, p].entries()) {
      assert.ok(part.sizes && part.sizes === p.sizes && part.srcSet, page);
      const ext = ["jxl", "avif", "webp"][i];
      for (const candidate of part.srcSet.split(",")) {
        const [url, width] = candidate.trim().split(/\s+/);
        assert.ok(paths.has(url) && url.endsWith("." + ext), `${page} → ${url}`);
        assert.equal(width, url.match(/-(\d+)x/)[1] + "w", page);
      }
    }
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
console.log(`Verified ${count} pictures on ${pages.length} pages and ${paths.size} local files.`);
