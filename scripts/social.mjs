/**
 * Social card: a plain 1200×630 JPEG (crawlers expect JPEG, not JXL/AVIF).
 * Content-addressed and cleaned up like the responsive variants.
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

export const SOCIAL_SOURCE = "public/assets/journal/lake.jpg";
export const SOCIAL_FILE = "src/data/social.json";
export const SOCIAL_WIDTH = 1200;
export const SOCIAL_HEIGHT = 630;
export const SOCIAL_QUALITY = 86;
const OUTPUT_DIR = "public/images/social";
const NAME = /^social-(\d+)x(\d+)-[0-9a-f]{8}\.jpg$/;

async function saveAtomic(file, data) {
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await writeFile(temp, data);
  await rename(temp, file);
}

export async function buildSocial(root, { force = false } = {}) {
  const sourceFile = path.join(root, SOCIAL_SOURCE);
  const metaFile = path.join(root, SOCIAL_FILE);
  const outDir = path.join(root, OUTPUT_DIR);
  const bytes = await readFile(sourceFile);
  const signature = createHash("sha256")
    .update(bytes)
    .update(JSON.stringify([SOCIAL_WIDTH, SOCIAL_HEIGHT, SOCIAL_QUALITY, sharp.versions.sharp, "social-v1"]))
    .digest("hex")
    .slice(0, 8);
  const name = `social-${SOCIAL_WIDTH}x${SOCIAL_HEIGHT}-${signature}.jpg`;
  const file = path.join(outDir, name);
  const url = `/images/social/${name}`;

  let previous;
  try {
    previous = JSON.parse(await readFile(metaFile, "utf8"));
  } catch {
    previous = undefined;
  }
  const exists = Boolean(await stat(file).catch(() => null));
  let encoded = false;
  if (force || !exists || previous?.url !== url) {
    const data = await sharp(bytes)
      .rotate()
      .resize(SOCIAL_WIDTH, SOCIAL_HEIGHT, { fit: "cover", position: "centre" })
      .jpeg({ quality: SOCIAL_QUALITY })
      .toBuffer();
    await mkdir(outDir, { recursive: true });
    await saveAtomic(file, data);
    encoded = true;
  }

  // Remove stale social cards (older content hashes or sizes).
  for (const entry of await readdir(outDir).catch(() => [])) {
    if (entry !== name && NAME.test(entry)) await rm(path.join(outDir, entry), { force: true });
  }

  const meta = { url, width: SOCIAL_WIDTH, height: SOCIAL_HEIGHT };
  const json = JSON.stringify(meta, null, 2) + "\n";
  const previousJson = await readFile(metaFile, "utf8").catch(() => undefined);
  if (previousJson !== json) {
    await mkdir(path.dirname(metaFile), { recursive: true });
    await saveAtomic(metaFile, json);
  }
  const size = (await stat(file)).size;
  return { ...meta, file: path.relative(root, file), bytes: size, encoded };
}
