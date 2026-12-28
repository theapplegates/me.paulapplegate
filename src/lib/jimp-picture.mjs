import photos from "../data/jimp-generated.json" with { type: "json" };

const PROSE_SIZES = [
  "(min-width: 80rem) calc(1200px - 18.5rem)",
  "(width > 1024px) min(57rem, calc(100vw - 15rem))",
  "(min-width: 768px) 44rem",
  "calc(100vw - 2rem)",
].join(", ");

export function getPictureData(key, { loading = "lazy", sizes: explicit = "" } = {}) {
  const variants = photos[key]?.variants;
  if (!variants || key === "social") throw new Error(`Photo "${key}" unavailable. Check the filename in src/images/blog without its extension and wait for Jimp to finish.`);
  const hint = explicit.trim().replace(/^auto(?:\s*,\s*|$)/i, "") || PROSE_SIZES;
  const auto = loading === "lazy" && (!explicit.trim() || /^auto(?:\s*,|$)/i.test(explicit.trim()));
  const sizes = auto ? "auto, " + hint : hint;
  const srcset = ext => variants.map(v => `${v.path}.${ext} ${v.width}w`).join(", ");
  const fallback = variants.findLast(v => v.width <= 960) ?? variants[0];
  const { width, height } = variants.at(-1);
  return {
    sources: ["jxl", "avif"].map(ext => ({ type: `image/${ext}`, srcset: srcset(ext), sizes })),
    img: { src: fallback.path + ".webp", srcset: srcset("webp"), sizes, width, height },
  };
}
export const socialImage = photos.social.variants[0].path + ".jpg";
