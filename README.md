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

Jimp generates responsive files locally before `pnpm dev`, `pnpm start`, `pnpm test` and `pnpm build`. Use Node 24 and the pnpm version in package.json. The first run processes the full photo collection. Later runs reuse unchanged files. No Cloudinary credentials or uploads are needed.

Every page photo uses a JPEG XL source via `@jimp/wasm-jxl`, then AVIF and a responsive WebP fallback. The browser chooses a file using the display size and pixel density. Social cards use a separate 1200 × 630 JPEG. The favicon and inline icons stay in SVG.

### Add a photo

1. Save your original as `src/images/blog/river.jpg`.
2. Add these entries inside `photos` in `scripts/photos.mjs`. Keep only the entries you need.

   ```js
   river: { file: "src/images/blog/river.jpg", ...article },
   "river-card": { file: "src/images/blog/river.jpg", ...card },
   ```

3. Use the card key in the post's frontmatter.

   ```yaml
   coverImage: "river-card"
   coverAlt: "A bend in the Ohio River"
   ```

4. In Markdown or MDX, use `![A bend in the Ohio River](jimp:river)`. For a lead photo visible when the page opens, use this tag.

   ```html
   <jimp-picture src="river" alt="A bend in the Ohio River" loading="eager" fetchpriority="high"></jimp-picture>
   ```

5. Restart `pnpm dev` after changing the photo list or replacing an original. Commit your original, the photo list and the post. Git ignores the generated files in `public/jimp/` and the generated manifest in `src/data/`.

The article preset keeps the source proportions and limits width to 1920 px. Add `aspect: [1, 1]` after `...article` for a centered square. The card preset creates centered 4:3 thumbnails up to 480 px wide. Jimp caps all widths at the available source pixels. The Astro component `JimpImage.astro` accepts a photo key as `src`, plus alt text and an optional `sizes` hint.

### Check images locally

Run `pnpm dev` and open [Responsive image checks](http://127.0.0.1:4327/image-check). Pick a page and screen width. Scroll inside the preview to load lazy images. The table shows the selected format, file dimensions and display size. A fresh private window helps when a browser reuses a larger cached file. The checker appears only during development.

Run `pnpm images` to refresh the files alone. Run `pnpm test` to decode every output and check the markup. Run `pnpm build` to check the Astro project, build the site and verify the pictures in the generated HTML.

## Search

OramaJS (`@orama/orama`) powers title, description, tag, and full-text search with typo tolerance. Open Search in the header or press Command/Control K. The index loads on demand. It works without an Orama account or API key. This integrates the open-source engine, not Orama's hosted cloud/AI service. See https://docs.orama.com/docs/orama-js.

## Preserved template elements

- `/elements`: complete component gallery, including buttons, badges, inputs, typography, and icons.
- `/design`: design documentation and all palette references.
- Header: original theme picker and dark/light controls, unchanged; branding/navigation and search action adapted.
- Article layouts, reading progress, table of contents, pagination, RSS, sitemap, and back-to-top control retained.
- Home and About reuse the button, badge, separator, section-heading, browser frame, and accordion components. Their photos and blog thumbnails use the shared `JimpImage` component.

## Site settings

Edit `src/config/site.js` for title and description. Set PUBLIC_SITE_URL when using another domain, then rebuild. Theme settings are in `src/config/themes.js`; journal layout styles are in `src/styles/journal.css`. Original MIT license is retained. The original template assets are retained.

The site is published privately through Sites. `.openai/hosting.json` identifies its hosting project.
