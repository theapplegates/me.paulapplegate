import { createHash } from "node:crypto";

// Keep existing IDs and cached paths intact. A spaced name must stay distinct
// from a real hyphenated filename, even when both photos appear in one post.
export function photoId(key) {
  if (typeof key !== "string" || !key.includes(" ")) return key;
  const stem = key.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 80);
  const suffix = createHash("sha256").update(key).digest("hex").slice(0, 12);
  return `photo-${stem}-${suffix}`;
}
