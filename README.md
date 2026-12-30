# Living Life — Fieldnotes

**[Start here on your Mac](docs/Ladder-Guide.md)** · Add photos, test responsive sizes and check the cache.

A complete Astro blog built from the supplied Design-led Astro Starter. Its pages, component examples, all ten theme choices and their light/dark controls are preserved. Blog listings use open rows with small thumbnails and Read more links.

## Run locally

Requires Node 22.23.4+ and pnpm 9+. Netlify uses Node 24.

```sh
pnpm install
pnpm dev
```

Open http://127.0.0.1:4327. For production validation, run `pnpm build`; use `pnpm preview` to inspect that build.

## Write a post

Add an MDX file in `src/content/post/<slug>/index.mdx`, following an existing post. Add a title, description, publishDate, tags, optional read time, and optional image. New posts automatically appear in the journal, pagination, RSS, and search index after a build. Five journal entries are explicitly marked as sample writing; the three original starter guides and newer posts remain in the blog archive.

## Images

Ladder generates static photos before development, tests and production builds. The browser tries **JPEG XL → AVIF → WebP** for the matching crop. The browser can reuse a cached file. Format priority does not guarantee the fewest bytes. The pipeline needs no Cloudinary account.

See [docs/ADDING-IMAGES.md](docs/ADDING-IMAGES.md) for the step-by-step guide to adding photos, art direction, sizes, and troubleshooting.

### Add a photo

1. Put the photo in `src/images/blog/`, for example `river.jpg`. Use a unique name with letters, numbers, spaces, underscores or hyphens.
2. Reference its name without the extension in a post. Match capitalization and spacing. For `cloud trails.jpg`, use `![Plane](jimp:cloud trails)`.

   ```md
   ![A bend in the Ohio River](jimp:river)
   ```

   Or use the existing tag if you need loading controls.

   ```html
   <jimp-picture src="river" alt="A bend in the Ohio River"></jimp-picture>
   ```

   For a card, use `coverImage: "river"` and supply `coverAlt`. Both the `jimp:` Markdown syntax and the `<jimp-picture>` tag are supported; Ladder handles the encoding.
3. Save the post and wait for the dev terminal to report a rebuild. Commit the original photo and post. Leave generated files out of Git.

JPEG, PNG, WebP, AVIF and static JXL originals are supported. The WebAssembly decoder converts JXL to 8-bit RGBA for processing. Use an SDR still for consistent results. The build scans literal image keys in Markdown, MDX and Astro files under `src/`. Loose photos with no references are skipped. Register dynamic keys, aliases and custom crops explicitly in `images.config.mjs`. Explicit entries are always built.

### Sizing and compression

- Each crop uses its source dimensions, layout and target pixel densities. The encoder never enlarges a source. A browser may still scale a small original.
- Keep `coverHeight` in sync with the fixed heights in `src/styles/journal.css`. The homepage and About page include the pixels clipped by CSS when choosing a file.
- For derived widths at least 30% apart, a difference of 24 KiB or more in any format prompts one intermediate width. The build can reuse a close match from another viewport range with the same crop. Adjust `byteStep` in `images.config.mjs` or omit it to disable this extra step. Explicit widths and fixed thumbnails skip it.
- JXL uses quality 82 and effort 5. AVIF uses 60 and 5. WebP uses 82 and 5. These quality scales differ between codecs.
- The social card is a separate 1200 × 630 JPEG. The favicon and inline icons stay in SVG.

### Watch and cache

During `pnpm dev`, Ladder checks file metadata and image references about every 750 ms, waits for a stable save, then updates the manifest and requests a reload. If a source is damaged, correct it and save again. Restart the dev server after editing the configuration itself.

Run `pnpm images` for a one-time rebuild. Unchanged files should show `0 encoded`. A changed photo gets new filenames. A changed encoder setting invalidates only its format. Missing or truncated variants are rebuilt when the previous manifest lists their expected size. Use `pnpm images:force` to regenerate everything.

Netlify saves `public/images`, `src/data/images.json` and `src/data/social.json` after a successful build. Check the first image summary on the next build for cache hits. The first build after enabling or clearing this cache may encode all images. Only generated, hash-named URLs belong under `/images/` because browser caching there lasts a year.

### Check images locally

Run `pnpm dev` and open [Responsive image checks](http://127.0.0.1:4327/image-check). Choose a page and screen width. Scroll inside the preview to load lazy images. The table distinguishes the selected file's pixel dimensions from its display size. Use a private window to avoid reuse of a larger cached image. The checker is available only during development.

Run `pnpm test` for the pipeline tests, then `pnpm build` to validate the site and check all generated picture markup against the manifest.

## Search

OramaJS (`@orama/orama`) powers title, description, tag, and full-text search with typo tolerance. Open Search in the header or press Command/Control K. The index loads on demand. It works without an Orama account or API key. This integrates the open-source engine, not Orama's hosted cloud/AI service. See https://docs.orama.com/docs/orama-js.

## Preserved template elements

- `/elements`: complete component gallery, including buttons, badges, inputs, typography, and icons.
- `/design`: design documentation and all palette references.
- Header: original theme picker and dark/light controls, unchanged; branding/navigation and search action adapted.
- Article layouts, reading progress, table of contents, pagination, RSS, sitemap, and back-to-top control retained.
- Home and About reuse the button, badge, separator, section-heading, browser frame, and accordion components. Their photos and blog thumbnails use the shared `Picture` component.

## Site settings

Edit `src/config/site.js` for title and description. Set PUBLIC_SITE_URL when using another domain, then rebuild. Theme settings are in `src/config/themes.js`; journal layout styles are in `src/styles/journal.css`. Original MIT license is retained. Source photos used by the image pipeline live in `src/images/source/` and `src/images/blog/`.

The production site at [paulapplegate.com](https://paulapplegate.com/) uses Netlify. See [the publishing checklist](docs/Ladder-Guide.md#6-publishing-is-separate) before pushing to main.
