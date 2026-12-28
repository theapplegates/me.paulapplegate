import { readdirSync } from "node:fs";
import { parse } from "node:path";

import { blogImage } from "./blog-image.mjs";

// Keys are used in coverImage, <jimp-picture src="…"> and <JimpImage src="…">.
// Layouts request only the sizes they need. The encoder caps them at the source.
const card = { widths: [112, 168, 224, 336, 480], aspect: [4, 3] };
const article = { widths: [320, 400, 480, 640, 720, 832, 960, 1120, 1280, 1600, 1920] };
const lake = "public/assets/journal/lake.jpg";
const forest = "public/assets/journal/forest.jpg";

export const photos = {
  hero: { file: lake, widths: [480, 640, 768, 960, 1200, 1400] },
  about: { file: forest, widths: [480, 560, 640, 768, 800] },
  social: { file: lake, widths: [1200], aspect: [1200, 630], jpeg: true },

  lake: { file: lake, ...card },
  forest: { file: forest, ...card },
  coffee: { file: "public/assets/journal/coffee.jpg", ...card },
  starter: { file: "public/assets/blog/cover.jpg", ...card },
  design: { file: "public/assets/article-cover.jpg", ...card },
  pyramid: { file: "src/Game_Title_.jpg", ...card },

  contestant: { file: "src/images/blog/Contesttantform.jpg", ...article },
  family: { file: "src/images/blog/Mom-me.jpg", ...article },
  "snow-road": { file: "src/images/blog/snow-road.jpg", ...article },
  trumpet: { file: "src/images/blog/trumpet.jpg", ...article },
  tree: { file: "src/images/blog/lone-tree.jpg", ...article, aspect: [1, 1] },
  windmill: { file: "src/images/blog/diego-miranda-2vxthMQDeZc-unsplash.jpg", ...article },
  france: { file: "src/images/blog/martin-gleizes-sVOz4Jn7XMQ-unsplash.jpg", ...article },
  mountains: { file: "src/images/blog/sayan-nath-SmR2A69YuI4-unsplash.jpg", ...article },
};

// Explicit keys preserve aliases and custom crops. Other keys come from filenames.
for (const entry of readdirSync("src/images/blog", { withFileTypes: true })) {
  if (!entry.isFile() || entry.name.startsWith(".") || !blogImage.test(entry.name)) continue;
  const key = parse(entry.name).name;
  const file = "src/images/blog/" + entry.name;
  if (Object.hasOwn(photos, key) && photos[key].file === file) continue;
  if (key in photos) throw new Error(`Jimp: rename ${file} to avoid duplicate or reserved key "${key}".`);
  photos[key] = { file, ...article };
}
