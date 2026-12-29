# Living Life — Fieldnotes

A complete Astro blog based on the supplied Design-led Astro Starter. The original template remains untouched. All ten theme choices and their light/dark controls are preserved. Blog listings use open rows with small thumbnails and Read more links.

## Run locally

Requires Node 22.23.4+ and pnpm 9+. Netlify uses Node 24.

```sh
pnpm install
pnpm dev
```

Open http://127.0.0.1:4327. For production validation, run `pnpm build`; use `pnpm preview` to inspect that build.

## Write a post

Add an MDX file in `src/content/post/<slug>/index.mdx`, following an existing post. Add a title, description, publishDate, tags, optional read time, and optional image. New posts automatically appear in the journal, pagination, RSS, and search index after a build. The four journal entries are explicitly marked as sample writing; the three original starter guides remain in the archive.

## Images

The ladder pipeline generates responsive files locally before `pnpm dev`, `pnpm start`, `pnpm test` and `pnpm build`. Use Node 24 and the pnpm version in package.json. The first run processes the full photo collection. Later runs reuse unchanged files from a content-addressed cache. No Cloudinary credentials or uploads are needed.

Every page photo is emitted as JPEG XL (`@jsquash/jxl` WASM) → AVIF → WebP (sharp), in that preference order. Widths come from each image's real dimensions and the layout slot it fills, so nothing is upscaled and `sizes` matches the rendered width. Images with art direction get one `<picture>` group per breakpoint range with its own crop, media condition, widths and `sizes`. Generated variants live under `public/images/<key>/`, named `<key>-<width>-<hash>.<ext>`, and are ignored by git.

Social cards are generated separately as a 1200 × 630 JPEG (`scripts/social.mjs`) and referenced from `src/config/site.js`. The favicon and inline icons stay in SVG.

### Add a photo

1. Save your original as `src/images/blog/river.jpg`.
2. Wait for the dev terminal to rebuild the images. Use the filename without its extension, matching capitalization.

   ```html
   <jimp-picture src="river" alt="A bend in the Ohio River"></jimp-picture>
   ```

   Markdown also works with `![A bend in the Ohio River](jimp:river)`. For a cover, set `coverImage: "river"` and supply `coverAlt`.

3. Commit the original and the post. Generated files are ignored. All supported photos in `src/images/blog/` are discovered automatically and produce renditions, even when unused.

Use unique filenames directly in the folder (JPEG, PNG, WebP, AVIF or JXL). Existing aliases (`contestant`, `tree`, `windmill`, `france`, `mountains`, …) and layout slots are configured in `images.config.mjs`, which also holds the site layout used to derive breakpoints. Raise an image's `from` layers, `aspect`, `focus`, or per-layer `slot`/`widths` there for custom crops. The client-facing component is `src/components/Picture.astro`; it accepts a photo key as `src`, plus `alt` and optional `sizes`, `loading` and `fetchpriority`.

During `pnpm dev`, the Astro integration watches the image folders and extra `watchDirs`; new or changed originals trigger a rebuild, manifest refresh and full page reload. `pnpm images` rebuilds once without the dev server, and `pnpm images:force` re-encodes everything.

### Check images locally

Run `pnpm dev` and open [Responsive image checks](http://127.0.0.1:4327/image-check). Pick a page and screen width. Scroll inside the preview to load lazy images. The table shows the selected format, file dimensions and display size. A fresh private window helps when a browser reuses a larger cached file. The checker appears only during development.

Run `pnpm test` to decode every output and check the markup, art-direction groups and manifest. Run `pnpm build` to check the Astro project, build the site and verify the pictures in the generated HTML (`scripts/check-images.mjs`).

## Search

OramaJS (`@orama/orama`) powers title, description, tag, and full-text search with typo tolerance. Open Search in the header or press Command/Control K. The index loads on demand. It works without an Orama account or API key. This integrates the open-source engine, not Orama's hosted cloud/AI service. See https://docs.orama.com/docs/orama-js.

## Preserved template elements

- `/elements`: complete component gallery, including buttons, badges, inputs, typography, and icons.
- `/design`: design documentation and all palette references.
- Header: original theme picker and dark/light controls, unchanged; branding/navigation and search action adapted.
- Article layouts, reading progress, table of contents, pagination, RSS, sitemap, and back-to-top control retained.
- Home and About reuse the button, badge, separator, section-heading, browser frame, and accordion components. Their photos and blog thumbnails use the shared `Picture` component.

## Site settings

Edit `src/config/site.js` for title and description. Set PUBLIC_SITE_URL when using another domain, then rebuild. Theme settings are in `src/config/themes.js`; journal layout styles are in `src/styles/journal.css`. Original MIT license is retained. The original template assets are retained.

The site is published privately through Sites. `.openai/hosting.json` identifies its hosting project.
