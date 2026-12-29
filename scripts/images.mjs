import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSite } from "../src/pipeline/build.ts";
import { loadImagesConfig } from "../images.config.mjs";
import { buildSocial } from "./social.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const force = process.argv.includes("--force");
const started = Date.now();

const result = await buildSite({
  root,
  config: loadImagesConfig(),
  force,
  onImage: line => console.log(`  ${line}`),
});
const social = await buildSocial(root, { force });

const { stats } = result.manifest;
const mb = bytes => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
console.log(
  `[ladder] ${stats.images} images · ${stats.variants} variants ` +
    `(${result.encoded} encoded, ${result.cached} cached) · ` +
    `${mb(stats.bytes.jxl)} JXL / ${mb(stats.bytes.avif)} AVIF / ${mb(stats.bytes.webp)} WebP · ` +
    `social ${social.encoded ? "encoded" : "cached"} (${social.url}) · ` +
    `${((Date.now() - started) / 1000).toFixed(1)}s`,
);
