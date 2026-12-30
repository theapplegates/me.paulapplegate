# CLAUDE.md

Working context for AI assistants editing this repository.

## Project

"Living Life — Fieldnotes", a personal journal built on the Design-led Astro Starter. The site has a home page, About, a paginated blog, search, RSS, sitemap, `/design` palette documentation, and an `/elements` component gallery.

- `README.md` — setup, writing posts, and the image workflow.
- `docs/Ladder-Guide.md` — Mac walkthrough for the Ladder image pipeline.
- `docs/ADDING-IMAGES.md` — concise guide to adding and using photos.
- `docs/DESIGN.md` and `docs/DESIGN/*.md` — design tokens and the ten theme palettes.

## Stack

| Layer | Choice |
| --- | --- |
| Framework | Astro 7 (`astro.config.mjs`) |
| Styling | Tailwind CSS v4, `src/styles/global.css`, `src/styles/journal.css` |
| Content | MDX via `@astrojs/mdx`; collection schema in `src/content.config.js` |
| Search | Orama (`@orama/orama`), index at `src/pages/search-index.json.ts` |
| Images | Ladder pipeline: `sharp` (resize, AVIF, WebP) + `@jsquash/jxl` WASM (JXL encode/decode) |
| Icons | `@lucide/astro` |
| Hosting | Netlify (`netlify.toml`), with `netlify-plugin-cache` for generated images |
| Package manager | pnpm (Node >= 22.23.4, pnpm >= 9; Netlify uses Node 24) |

## Commands

- `pnpm dev` / `pnpm start` — run Ladder, then the Astro dev server at http://127.0.0.1:4327. The development-only image checker is at `/image-check`. Ladder watches source photos and image references while dev runs.
- `pnpm images` — generate or refresh `public/images/`, `src/data/images.json`, and `src/data/social.json`.
- `pnpm images:force` — regenerate everything, ignoring the cache.
- `pnpm test` — run Ladder, then the Node tests in `tests/` (manifest, responsive markup, discovery, watch, encode).
- `pnpm build` — run Ladder, `astro check`, `astro build`, then `scripts/check-images.mjs` against the built HTML and files.
- `pnpm preview` — preview the existing `dist/`.

`public/images/`, `src/data/images.json`, and `src/data/social.json` are gitignored and generated at build time. Run the pnpm scripts rather than calling `astro` directly, otherwise the manifest will be missing.

## Image Pipeline (Ladder)

- `images.config.mjs` defines `layout` (viewports, container, gutters, densities), `encoding` (JXL quality 82 effort 5, AVIF quality 60 effort 5, WebP quality 82 effort 5), explicit photo entries in `loadImagesConfig()`, and art-direction layers.
- Explicit keys: `hero`, `about`, `lake`, `forest`, `coffee`, `starter`, `design`, `pyramid`, plus article photos `contestant`, `family`, `snow-road`, `trumpet`, `tree`, `windmill`, `france`, `mountains`. Originals for non-blog photos live in `src/images/source/` and are not served directly.
- Files in `src/images/blog/` (`.jpg`, `.jpeg`, `.png`, `.webp`, `.avif`, static `.jxl`) are auto-registered when their filename (without extension) is referenced literally as a key in `.md`, `.mdx`, or `.astro` files under `src/`. Spaced names are supported (`![Alt](jimp:cloud trails)`). Unreferenced files are skipped. Changing `images.config.mjs` requires restarting dev.
- `src/pipeline/` contains the implementation: `build.ts` (manifest/caching), `breakpoints.ts` (widths and `sizes`), `art.ts` (art direction), `encode.ts` (sharp + `@jsquash/jxl`), `watch.ts`, `types.ts`. `scripts/images.mjs` is the CLI entry; `scripts/social.mjs` builds the 1200×630 JPEG social card.
- Output files are `public/images/<id>/<id>-<width>-<hash8>.<ext>` plus `public/images/social/social-1200x630-<hash8>.jpg`. File names are content-addressed; changed inputs get new names and stale files are removed.
- `src/lib/images.mjs` turns the manifest into JXL → AVIF → WebP `<source>` groups with art-direction `media` conditions. Components use `src/components/Picture.astro` (`<Picture src="key" alt="…" sizes="…" />`). MDX uses `<jimp-picture src="key" alt="…"></jimp-picture>` or `![alt](jimp:key)`; `src/plugins/rehype-jimp-picture.mjs` expands both. The `jimp:` prefix and `<jimp-picture>` tag names are kept for compatibility — the Jimp library is not used.
- Post frontmatter `coverImage` and `coverAlt` reference a photo key for listing thumbnails.
- `netlify.toml` sets `Content-Type: image/jxl` for `/images/*.jxl`, long-lived immutable caching for hashed `/images/*` files, and caches `public/images`, `src/data/images.json`, and `src/data/social.json` between Netlify builds.
- The favicon and inline icons are SVG and do not go through the pipeline.

## Content

- Posts live in `src/content/post/<slug>/index.mdx` with `title`, `description`, `publishDate`, `tags`, optional `read`, `coverImage`, and `coverAlt`.
- Site settings: `src/config/site.js`. Themes: `src/config/themes.js`.
- Sample fieldnotes are explicitly labeled as sample writing.

## Conventions

- Keep changes consistent with the surrounding structure, naming, and style.
- Prefer existing components and design tokens before adding new ones.
- Preserve unrelated user changes; never `git add -A` while drafts or test photos are untracked.
- After image-pipeline or content changes run `pnpm test` and `pnpm build`. The build fails if any page image lacks JXL/AVIF sources, references a missing file, or the HTML still points at Cloudinary.

## Do Not

- Do not reintroduce Cloudinary, external image CDNs, or the old Jimp `scripts/photos.mjs` pipeline.
- Do not change the JXL → AVIF → WebP source order or drop the explicit `type` attributes.
- Do not commit `public/images/`, `src/data/images.json`, `src/data/social.json`, or `dist/`.
- Do not put photo originals in `public/`; files there are published as-is without processing.
