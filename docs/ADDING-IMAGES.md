# Adding an Image

Every photo on the site goes through the **Ladder** image pipeline (`scripts/images.mjs` + `images.config.mjs`). You add the original, reference it by its **photo key**, and the pipeline writes JPEG XL, AVIF, and WebP renditions at widths derived from the layout. The browser picks one using `sizes` and pixel density. No external image host or account is involved.

For a longer Mac walkthrough with screenshots of the inspector, see [Ladder-Guide.md](Ladder-Guide.md).

## Quick start: a photo in a post

1. Save the original in `src/images/blog/`, for example `src/images/blog/river.jpg`.
   - Supported formats: `.jpg`, `.jpeg`, `.png`, `.webp`, `.avif`, static `.jxl`. Use SDR stills.
   - Use a unique filename. Letters, numbers, spaces, underscores, and hyphens are fine. Avoid the explicit keys listed below.
2. The photo key is the filename without its extension, case- and space-sensitive: `river`. For `cloud trails.jpg` the key is `cloud trails`.
3. Reference the key in the post (`src/content/post/<slug>/index.mdx`):

   ```mdx
   <jimp-picture src="river" alt="A bend in the Ohio River"></jimp-picture>
   ```

   Markdown also works: `![A bend in the Ohio River](jimp:river)`. Spaced keys work too: `![Plane](jimp:cloud trails)`.

4. Optional — to use it as the post's listing thumbnail, add both fields to the frontmatter:

   ```yaml
   coverImage: "river"
   coverAlt: "A bend in the Ohio River"
   ```

5. Commit the original and the post. Generated files (`public/images/`, `src/data/images.json`, `src/data/social.json`) are ignored and rebuilt automatically.

Loose files in `src/images/blog/` are only encoded when a literal reference to their key exists in a `.md`, `.mdx`, or `.astro` file under `src/` (Markdown `jimp:`, `<jimp-picture src="…">`, `coverImage`, or the `Picture` component). Unreferenced files are skipped, so a photo you have not used yet costs nothing at build time.

## What the pipeline generates

| File | Encoder | Settings |
| --- | --- | --- |
| `.jxl` | `@jsquash/jxl` (libjxl WASM) | `quality: 82`, `effort: 5` |
| `.avif` | `sharp` | `quality: 60`, `effort: 5` |
| `.webp` | `sharp` | `quality: 82`, `effort: 5` |

- Output goes to `public/images/<id>/<id>-<width>-<hash8>.<ext>`, with manifests in `src/data/images.json` and `src/data/social.json`.
- Widths come from the photo's slot in the layout (art direction) and target pixel densities (1×, 1.5×, 2×); the encoder never enlarges beyond the source. When two derived widths differ by at least 30% and 24 KiB or more in any format, one intermediate width is added. See `byteStep` in `images.config.mjs` to adjust or disable this.
- The hash covers the source, crop, width, encoder settings, and encoder version, so a changed photo gets new file names and old files are cleaned up.
- The social card is a separate 1200 × 630 JPEG built by `scripts/social.mjs` from `src/images/source/lake.jpg`. The favicon and icons stay SVG.

## Explicit entries and art direction

All hand-tuned photos are registered in `loadImagesConfig()` inside `images.config.mjs`:

| Key | Source | Notes |
| --- | --- | --- |
| `hero` | `src/images/source/lake.jpg` | 4:3 phone, 1:1 tablet, 3:2 desktop crops |
| `about` | `src/images/source/forest.jpg` | 4:3 phone, 1:1 from 768px |
| `social` | `src/images/source/lake.jpg` | 1200 × 630 JPEG (`scripts/social.mjs`) |
| `lake`, `forest`, `coffee`, `starter`, `design`, `pyramid` | `src/images/source/*` | 83×83 square on phones, 154×121 from 768px |
| `contestant`, `family`, `snow-road`, `trumpet`, `windmill`, `france`, `mountains` | `src/images/blog/*` | Article prose widths, source proportions |
| `tree` | `src/images/blog/lone-tree.jpg` | Square crop at every breakpoint |

To add or change one, edit `images.config.mjs`:

```js
// Article photo with explicit art direction:
article("river", "src/images/blog/river.jpg"),

// Square crop at every breakpoint:
{ id: "river-square", file: "src/images/blog/river.jpg", artDirection: articleArtDirection(1) },

// A photo that lives outside src/images/blog (not auto-discovered there):
{
  id: "portrait",
  file: "src/images/source/portrait.jpg",
  artDirection: [
    { from: 0, aspect: 4 / 5, slot: { fraction: 1 } },
    { from: 768, aspect: 4 / 5, slot: { fraction: 0.5, gap: 70 } },
  ],
},
```

- `article(id, file)` uses the measured article prose column at each breakpoint (single column, 70ch tablet cap, 90ch desktop cap with the table-of-contents gap).
- `card(id, file)` uses the journal thumbnail slots.
- `from` is the viewport width where a layer starts; `aspect` is optional; `slot` describes the available space (`fraction`, `maxWidth`, `gap`, `fixedWidth`, `coverHeight`, `inset`).
- A layer only affects which crop and `sizes` the browser sees for its viewport range.
- If a filename in `src/images/blog/` collides with an explicit key for a different file, the build stops with `Images: rename … to avoid duplicate or reserved key "…"`. Rename the file or the key.
- You can also register an alias for an existing file under a new id (for example a second crop of the same original).
- Changes to `images.config.mjs` (layout, encoding, art direction) require restarting `pnpm dev`. Adding or removing photos and editing references is picked up automatically while dev runs.

## Using a photo

### In MDX posts

`<jimp-picture>` accepts literal attributes only (no expressions or spreads):

| Attribute | Required | Notes |
| --- | --- | --- |
| `src` | yes | Photo key |
| `alt` | yes | Use `alt=""` for decorative images |
| `loading` | no | `lazy` (default) or `eager` |
| `fetchpriority` | no | `high`, `low`, or `auto` |
| `sizes` | no | Override the layout-derived sizes hint |
| `class` / `className` | no | Class applied to the `<img>` |
| `title` | no | Tooltip text |

For the first image in an article, load it eagerly so it isn't delayed:

```mdx
<jimp-picture
  src="river"
  alt="A bend in the Ohio River"
  loading="eager"
  fetchpriority="high"
></jimp-picture>
```

Markdown syntax (`![alt](jimp:river "Optional title")`) supports the key, alt text, and title. Spaced keys are supported with spaces in the destination.

### In Astro components and pages

```astro
---
import Picture from "@/components/Picture.astro";
---

<Picture
  src="river"
  alt="A bend in the Ohio River"
  loading="eager"
  fetchpriority="high"
/>
```

Props: `src`, `alt`, `sizes`, `loading`, `fetchpriority`, `class`, `pictureClass`. `hero`, `about`, and the blog cards already show this in `HeroSection.astro`, `about.astro`, and `BlogCard.astro`.

### About `sizes`

Unlike the old Jimp pipeline, Ladder derives each photo's `sizes` from the measured layout and art-direction layer, and computes candidate widths from the display size and pixel densities. You normally do not need to pass `sizes`. If a photo sits in a new layout the config does not describe, add an art-direction layer or an explicit `sizes` hint that matches the real CSS — too small gives blurry images, too large makes phones download extra files.

## Verify the result

- While `pnpm dev` runs, the terminal prints a summary each time images rebuild (`[ladder] … encoded … cached`) and requests a browser reload when references change.
- Open <http://127.0.0.1:4327/image-check> (development only). Pick the page and a screen width, scroll inside the preview so lazy images load, and compare **Display (CSS px)** with **Selected file (px)**. Try widths on both sides of a breakpoint (for example 767/768 and 1000/1001) to see art-direction changes. Use a private window when a browser has reused a larger cached file.
- `pnpm test` runs the pipeline and the Node tests (manifest dimensions, art-direction groups, `sizes` math, markup helpers, discovery, watch mode, JXL input).
- `pnpm build` runs Ladder, Astro type checks, the build, and `scripts/check-images.mjs`. The build fails if any page image is missing JXL/AVIF sources, references a missing or missized file, or the HTML still references Cloudinary.
- `pnpm images` rebuilds once; `pnpm images:force` ignores the cache. An unchanged run should report `0 encoded`.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Photo not generated / `Photo "river" unavailable…` | The key isn't in the manifest. Check spelling, capitalization, and spaces; make sure the post references it literally; wait for dev to rebuild or run `pnpm images` and read the terminal error. |
| `Images: rename … to avoid duplicate or reserved key` | A file in `src/images/blog/` has the same name as an explicit key for a different file. Rename the file or the key. |
| Edited `images.config.mjs` but nothing changed | Restart `pnpm dev`; the watcher only tracks photos and page references. Then run `pnpm images`. |
| The browser shows the old picture | Generated names are content hashes, so edits produce new URLs. Hard-refresh or use a private window to rule out a reused cached file. |
| Replacing a photo without changing its key | Overwrite the file in place and save. Ladder hashes the bytes and regenerates; existing references keep working. |
| Dev keeps reporting a changed photo | Make sure the file finished saving/downloading; Ladder waits for a stable save. Correct the source and save again. |

## Rules of thumb

- Keep originals in `src/images/blog/` or `src/images/source/`, never in `public/` — files in `public/` are published as-is without processing.
- Don't commit `public/images/`, `src/data/images.json`, `src/data/social.json`, or `dist/`.
- Always provide meaningful `alt` text (or `alt=""` for decoration).
- Don't add external image URLs or reintroduce Cloudinary or another image processor.
