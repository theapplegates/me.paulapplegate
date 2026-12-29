import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import sharp from "sharp";
import { referencedKeys, layout, encoding } from "../images.config.mjs";
import { buildSite, extraWidths, encodeVariant, probeImage, watchSite, evaluateSizes } from "../src/pipeline/index.ts";
import { getPictureData, manifest } from "../src/lib/images.mjs";

test("discover inline images, Markdown, covers and components without registering unrelated keys", () => {
  const text = `coverImage: "river"
![alt](jimp:photo-1)
<jimp-picture alt="hello" src='photo_2'></jimp-picture>
<Picture
  src="Lake-3" />
a stray filename.jpg`;
  assert.deepEqual([...referencedKeys(text)].sort(), ["Lake-3", "photo-1", "photo_2", "river"]);
});

test("only large byte and width gaps produce an intermediate candidate", () => {
  const size = (format, w) => format === "avif" ? w * 100 : w;
  assert.deepEqual(extraWidths([320, 480, 720, 750], 20000, size), [588]);
  assert.deepEqual(extraWidths([320, 480, 720, 750], 40000, size), []);
  assert.deepEqual(extraWidths([1000, 1250], 10000, size), []);
});

test("fixed-height photos have enough resolution for cover on each side of a breakpoint", () => {
  for (const [v, height, box] of [[390,300,358], [767,300,735], [768,390,345], [1000,390,457], [1001,420,446], [1280,420,543]]) {
    const group = manifest.images.hero.artDirection.find(g => !g.to || v < g.to);
    const required = Math.max(box, height * group.intrinsic.aspectRatio);
    const hint = evaluateSizes(group.sizes, v);
    assert.ok(Math.abs(hint - required) < 1, String(v));
    assert.ok(group.widths.at(-1) >= Math.min(Math.ceil(hint * 2 - 0.02), group.intrinsic.width));
  }
  assert.ok(getPictureData("hero").sources.every(s => !s.sizes.startsWith("auto")));
});

const tiny = color => sharp({ create: { width: 96, height: 64, channels: 3, background: color } }).png().toBuffer();
async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "ladder-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, "photos"));
  const config = {
    layout, encoding, sourceDir: "photos", outDir: "out", publicPath: "/images",
    manifestPath: "index.json", watchDirs: ["photos"], images: [],
  };
  return { root, config };
}

test("static JXL originals work without native libjxl, overlapping layers share files, warm rebuild is cached", async t => {
  const { root, config } = await fixture(t);
  const jxl = await encodeVariant(await tiny("red"), "jxl", 96, encoding);
  const src = path.join(root, "photos/input.jxl");
  await writeFile(src, jxl.data);
  assert.equal((await probeImage(src)).width, 96);
  config.images = [{ id:"input", file:"input.jxl", artDirection: [
    {from:0, widths:[48,96]}, {from:768, widths:[48,200]},
  ]}];
  config.byteStep = 1;
  const first = await buildSite({root, config});
  assert.equal(first.encoded, 6);
  assert.deepEqual(first.manifest.images.input.widths, [48,96]);
  const second = await buildSite({root, config});
  assert.equal(second.cached, 6);
  assert.equal(second.encoded, 0);
  assert.deepEqual(second.manifest, first.manifest);
  const fallback = first.manifest.images.input.formats.jxl.fallback;
  await writeFile(path.join(root, "out", path.relative("/images", fallback)), "truncated");
  const repaired = await buildSite({root, config});
  assert.equal(repaired.encoded, 1);
  assert.equal(repaired.cached, 5);
  assert.deepEqual(repaired.manifest, first.manifest);
  const changed = await buildSite({root, config: {
    ...config, encoding: {...encoding, webp: {...encoding.webp, quality: 70}},
  }});
  assert.equal(changed.encoded, 2);
  assert.equal(changed.cached, 4);
  assert.equal(changed.manifest.images.input.formats.jxl.fallback, fallback);
});

async function until(predicate) {
  for (let i = 0; i < 160; i++) {
    if (predicate()) return;
    await delay(50);
  }
  assert.fail("timed out waiting for watcher");
}

test("watch add, atomic replace, failure recovery, removal and clean shutdown", async t => {
  const { root, config } = await fixture(t);
  const source = path.join(root, "photos/a.png");
  const builds = [], errors = [];
  const watcher = await watchSite({
    root, pollMs: 45, debounceMs: 20, quiet: true, log: () => {},
    loadConfig: async () => ({
      ...config, images: (await readdir(path.join(root, "photos"))).filter(f=>f.endsWith(".png"))
        .map(file => ({id:"a",file,widths:[48]})),
    }),
    onBuild: result => { builds.push(result.manifest); },
    onError: error => errors.push(error),
  });
  try {
    await watcher.ready;
    assert.equal(builds[0].stats.images, 0);
    await writeFile(source, await tiny("blue"));
    await until(() => builds.length === 2);
    const first = builds[1].images.a.formats.jxl.fallback;
    await writeFile(source + ".tmp", await tiny("green"));
    await rename(source + ".tmp", source);
    await until(() => builds.length === 3);
    assert.notEqual(builds[2].images.a.formats.jxl.fallback, first);
    await writeFile(source, "broken");
    await until(() => errors.length === 1);
    assert.equal(builds.length, 3);
    await writeFile(source, await tiny("red"));
    await until(() => builds.length === 4);
    await rm(source);
    await until(() => builds.length === 5);
    assert.equal(builds.at(-1).stats.images, 0);
    assert.deepEqual(await readdir(path.join(root, "out")), []);
  } finally {
    await watcher.close();
  }
  await writeFile(source, await tiny("red"));
  await delay(180);
  assert.equal(builds.length, 5);
});
