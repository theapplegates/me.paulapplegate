import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { createJimp } from "@jimp/core";
import { defaultFormats, defaultPlugins, ResizeStrategy } from "jimp";
import jxl from "@jimp/wasm-jxl";
import avif from "@jimp/wasm-avif";
import webp from "@jimp/wasm-webp";
import { photos } from "./photos.mjs";
import pkg from "../package.json" with { type: "json" };

const Jimp = createJimp({ plugins: defaultPlugins, formats: [...defaultFormats, jxl, avif, webp] });
const formats = {
  jxl: ["image/jxl", { quality: 84, effort: 4 }],
  avif: ["image/avif", { quality: 60, speed: 9 }],
  webp: ["image/webp", { quality: 82 }],
};
const output = "public/jimp";
const manifest = "src/data/jimp-generated.json";
const versions = Object.entries(pkg.dependencies).filter(([name]) => name === "jimp" || name.startsWith("@jimp/"));
const recipe = createHash("sha256").update(await readFile(new URL(import.meta.url)))
  .update(JSON.stringify(versions)).digest();
const previous = JSON.parse(await readFile(manifest, "utf8").catch(() => "{}"));
const assets = {};
const keep = new Set();
await mkdir(output, { recursive: true });

async function save(file, data) {
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, data);
  await rename(temp, file);
}

async function render(key, { file, widths, aspect, jpeg = false }) {
  const bytes = await readFile(file);
  const hash = createHash("sha256").update(bytes).update(recipe)
    .update(JSON.stringify([widths, aspect, jpeg])).digest("hex").slice(0, 16);
  const cached = Object.values(assets).find(asset => asset.hash === hash) ?? previous[key];
  if (cached?.hash === hash && (await Promise.all(Object.entries(cached.files).map(
    async ([name, size]) => (await stat(`${output}/${name}`).catch(() => null))?.size === size,
  ))).every(Boolean)) return cached;

  console.log(`Jimp · ${key} (${file})`);
  const image = await Jimp.fromBuffer(bytes, { "image/jpeg": { maxMemoryUsageInMB: 1024 } });
  if (aspect) image.crop(image.coverRect({ w: aspect[0], h: aspect[1] }));
  const { width, height } = image;
  const targets = [...new Set(widths.map(w => Math.min(w, width)))].sort((a, b) => b - a);
  const files = {};
  const variants = [];
  // Downsample the original once. Every smaller size starts at the largest rendition.
  for (const w of targets) {
    const h = Math.max(1, Math.round(w * height / width));
    const resized = w === targets[0] ? image : image.clone();
    if (w !== resized.width) resized.resize({ w, h, mode: ResizeStrategy.LANCZOS2 });
    const base = `${hash}-${w}x${h}`;
    const encoders = jpeg ? { jpg: ["image/jpeg", { quality: 86 }] } : formats;
    for (const [ext, [mime, options]] of Object.entries(encoders)) {
      const name = `${base}.${ext}`;
      const data = await resized.getBuffer(mime, options);
      await save(`${output}/${name}`, data);
      files[name] = data.length;
    }
    variants.push({ width: w, height: h, path: `/jimp/${base}` });
  }
  return { hash, width, height, variants: variants.reverse(), files };
}

// Serialize large decodes to keep the 41 MP windmill and other originals out of memory together.
for (const [key, photo] of Object.entries(photos)) {
  const asset = await render(key, photo);
  assets[key] = asset;
  for (const name of Object.keys(asset.files)) keep.add(name);
}
if (JSON.stringify(previous) !== JSON.stringify(assets)) await save(manifest, JSON.stringify(assets));
for (const name of await readdir(output)) {
  if (/^[0-9a-f]{16}-\d+x\d+\.(jxl|avif|webp|jpg)$/.test(name) && !keep.has(name))
    await unlink(`${output}/${name}`);
}
console.log(`Jimp · ${keep.size} files ready`);
