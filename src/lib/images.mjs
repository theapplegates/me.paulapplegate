import { photoId } from "./photo-key.mjs";
import rawManifest from "../data/images.json" with { type: "json" };
import socialData from "../data/social.json" with { type: "json" };

/** Manifest written by the ladder pipeline (`scripts/images.mjs` / the Astro integration). */
export const manifest = rawManifest;

/** Current 1200×630 JPEG social card URL. */
export function socialImage() {
  return socialData.url;
}

const AUTO = /^auto(?:\s*,|$)/i;
const FORMATS = ["jxl", "avif", "webp"];

/**
 * Resolve a photo key into `<source>` elements and an `<img>` fallback.
 *
 * Art-direction groups are emitted in ascending viewport order; each group
 * carries its own media condition, crop, `sizes` and JXL → AVIF → WebP ladder.
 * An explicit `sizes` overrides every group's derived value. Lazy images keep
 * the `auto` hint unless an explicit non-auto size is supplied.
 */
export function getPictureData(key, { loading = "lazy", sizes: explicit = "" } = {}) {
  const id = photoId(key?.replaceAll("%20", " "));
  const entry = Object.hasOwn(manifest.images, id) && manifest.images[id];
  if (!entry) {
    throw new Error(
      `Register photo "${key}" in images.config.mjs (or check the filename in src/images/blog without its extension) and wait for the image pipeline to finish.`,
    );
  }
  const groups = entry.artDirection?.length ? entry.artDirection : [{
    media: null,
    plan: entry.plan,
    intrinsic: entry.intrinsic,
    formats: entry.formats,
    sizes: entry.sizes,
  }];

  const requested = (explicit ?? "").trim();
  const auto = loading === "lazy" && (!requested || AUTO.test(requested));
  const hint = requested.replace(/^auto(?:\s*,\s*|$)/i, "") || undefined;
  const sizesFor = group => {
    const base = hint ?? group.sizes;
    return auto && (requested || !group.slot?.coverHeight) ? `auto, ${base}` : base;
  };

  const sources = groups.flatMap(group =>
    FORMATS.map(format => {
      const entry = group.formats[format];
      return {
        ...(group.media ? { media: group.media } : {}),
        type: entry.mime,
        srcset: entry.srcset,
        sizes: sizesFor(group),
      };
    }),
  );

  const fallback = groups[groups.length - 1];
  const img = {
    src: fallback.formats.webp.fallback,
    srcset: fallback.formats.webp.srcset,
    sizes: sizesFor(fallback),
    width: fallback.intrinsic.width,
    height: fallback.intrinsic.height,
  };
  return { sources, img };
}
