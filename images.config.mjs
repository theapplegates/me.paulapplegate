/**
 * Site image configuration for the ladder pipeline.
 *
 * Breakpoints, widths and `sizes` are derived from each image's decoded
 * dimensions and the slot it occupies in the page layout. Art-direction layers
 * give a viewport range its own crop and slot; each layer becomes its own
 * media-scoped `<source>` group with a truthful `sizes`.
 */
import { readdirSync } from "node:fs";
import { parse } from "node:path";
import { defineSite } from "./src/pipeline/types.ts";

export const blogImage = /\.(jpe?g|png|webp|avif|jxl)$/i;

// Layout measured from src/styles/journal.css, article.css and global.css.
//  - .site-container: max-width 1200px with 16px side padding (border-box) → 1168px content
//  - .article-wrapper: max-width 90ch desktop, 70ch on tablets (768–1024px)
//  - article TOC aside: 160px at 1024px+, 200px at 1280px+, gaps 32 / 48 / 64px
const PROSE_MAX = 905.63; // 90ch
const PROSE_TABLET = 704.38; // 70ch
const CARD_MOBILE = 83;
const CARD_DESKTOP = 154;
const CARD_ASPECT = 154 / 121;

export const layout = {
  minViewport: 320,
  maxViewport: 1920,
  containerMax: 1168,
  gutters: [{ minWidth: 0, px: 16 }],
  densities: [1, 1.5, 2],
  tolerance: 0.04,
};

export const encoding = {
  jxl: { quality: 84, effort: 4 },
  avif: { quality: 60, effort: 5 },
  webp: { quality: 82, effort: 5 },
};

const CARD_ART_DIRECTION = [
  { from: 0, aspect: 1, slot: { fixedWidth: CARD_MOBILE } },
  { from: 768, aspect: CARD_ASPECT, slot: { fixedWidth: CARD_DESKTOP } },
];

/** Article prose image slots; `aspect` (optional) crops every layer to that ratio. */
function articleArtDirection(aspect) {
  const layers = [
    // Single column, no TOC.
    { from: 0, slot: { fraction: 1 } },
    // 70ch wrapper cap applies from 768px.
    { from: 768, slot: { fraction: 1, maxWidth: PROSE_TABLET } },
    // TOC aside 160px + 48px gap; 90ch cap from 1025px.
    { from: 1025, slot: { fraction: 1, gap: 208, maxWidth: PROSE_MAX } },
    // TOC aside 200px + 64px gap at xl.
    { from: 1280, slot: { fraction: 1, gap: 264, maxWidth: PROSE_MAX } },
  ];
  if (aspect !== undefined) for (const layer of layers) layer.aspect = aspect;
  return layers;
}

const card = (id, file) => ({ id, file, artDirection: CARD_ART_DIRECTION });
const article = (id, file) => ({ id, file, artDirection: articleArtDirection() });

export function loadImagesConfig() {
  const images = [
    // Hero: single column on phones, then the 1fr side of a 1.05fr / 1fr grid
    // with a 30px gap (640–1000px) or 55px gap (1001px+).
    {
      id: "hero",
      file: "public/assets/journal/lake.jpg",
      artDirection: [
        { from: 0, aspect: 4 / 3, slot: { fraction: 1 } },
        { from: 768, aspect: 1, slot: { fraction: 1 / 2.05, gap: 30 } },
        { from: 1001, aspect: 3 / 2, slot: { fraction: 1 / 2.05, gap: 55 } },
      ],
    },
    // About photo: full width (inside a 1px-bordered frame) on phones, then
    // half of the 1fr / 1fr grid with a 70px gap.
    {
      id: "about",
      file: "public/assets/journal/forest.jpg",
      artDirection: [
        { from: 0, aspect: 4 / 3, slot: { fraction: 1, inset: 2 } },
        { from: 768, aspect: 1, slot: { fraction: 0.5, gap: 70, inset: 2 } },
      ],
    },

    // Blog card thumbnails: 83×83 square on phones, 154×121 from 768px.
    card("lake", "public/assets/journal/lake.jpg"),
    card("forest", "public/assets/journal/forest.jpg"),
    card("coffee", "public/assets/journal/coffee.jpg"),
    card("starter", "public/assets/blog/cover.jpg"),
    card("design", "public/assets/article-cover.jpg"),
    card("pyramid", "src/Game_Title_.jpg"),

    // Article prose photos.
    article("contestant", "src/images/blog/Contesttantform.jpg"),
    article("family", "src/images/blog/Mom-me.jpg"),
    article("snow-road", "src/images/blog/snow-road.jpg"),
    article("trumpet", "src/images/blog/trumpet.jpg"),
    // Keeps the square crop at every breakpoint.
    { id: "tree", file: "src/images/blog/lone-tree.jpg", artDirection: articleArtDirection(1) },
    article("windmill", "src/images/blog/diego-miranda-2vxthMQDeZc-unsplash.jpg"),
    article("france", "src/images/blog/martin-gleizes-sVOz4Jn7XMQ-unsplash.jpg"),
    article("mountains", "src/images/blog/sayan-nath-SmR2A69YuI4-unsplash.jpg"),
  ];

  // Explicit keys preserve aliases and custom crops. Other keys come from filenames.
  for (const entry of readdirSync("src/images/blog", { withFileTypes: true })) {
    if (!entry.isFile() || entry.name.startsWith(".") || !blogImage.test(entry.name)) continue;
    const key = parse(entry.name).name;
    const file = "src/images/blog/" + entry.name;
    const existing = images.find(image => image.id === key);
    if (existing) {
      if (existing.file === file) continue;
      throw new Error(`Images: rename ${file} to avoid duplicate or reserved key "${key}".`);
    }
    // Files already exposed through an explicit alias key are not duplicated
    // under their filename.
    if (images.some(image => image.file === file)) continue;
    images.push(article(key, file));
  }

  return defineSite({
    layout,
    encoding,
    sourceDir: ".",
    outDir: "public/images",
    publicPath: "/images",
    manifestPath: "src/data/images.json",
    watchDirs: ["src/images/blog"],
    images,
  });
}

export default loadImagesConfig();
