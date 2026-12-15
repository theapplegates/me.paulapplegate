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

Post thumbnails use Cloudinary. Set `coverImage` to the asset's public ID, `coverAlt` to a short description, and `coverCloudName` to `"paulapplegate-com"`. The local `img:` / `img_alt:` workflow is no longer used.

```yaml
coverImage: "assets/journal/lake"
coverAlt: "A still lake beneath the mountains"
coverCloudName: "paulapplegate-com"
```

To register a Cloudinary asset, set `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` in your local `.env.local`. Run one of these commands:

```sh
pnpm cloudinary:breakpoints src/images/blog/photo.jpg --alt="A description of the photo"
pnpm cloudinary:breakpoints public/assets/journal/photo.jpg --alt="A description of the photo"
pnpm cloudinary:breakpoints images/blog/photo --existing --alt="A description of the photo"
```

The upload command derives the public ID by removing the leading `src/` or `public/` and the file extension. Commit the updated `src/data/cloudinary-images.json` and use the printed cover fields for a thumbnail or paste the printed tag into the post body. For a registered image, you can also write `![A description](cloudinary:images/blog/photo)`. The Astro build reads the manifest without Cloudinary credentials.

The registration command prints the original pixel dimensions returned by Cloudinary and saves them alongside the breakpoints. Register each image before using it, including images with hand-written width and height attributes. Those attributes describe the intended shape. Responsive URLs are capped by the original dimensions available for that shape. The browser chooses a candidate using the display width and pixel density.

Cloudinary's analysis supplies suggested widths by format. For article photos, the renderer fills gaps near common display widths. Custom crops use widths suited to their placement and stay within the pixels available in the original. Versions, crops, widths, and formats are encoded in delivery URLs. The analysis command discards its temporary derivatives. Cloudinary generates the delivered variants on request.

Set just `width` or `height` to keep the original aspect ratio. Set both for a custom crop. The default `crop="fill"` fits the requested shape. For a fixed region of the original, use `crop="crop"` with both dimensions. Cloudinary extracts that region once per request and scales it to the selected width.

Use `loading="eager" fetchpriority="high"` for a lead photo visible on page load. Other article images lazy-load by default and use `sizes="auto, …"` with a layout fallback. An explicit `sizes` attribute takes precedence, which is useful when a photo covers a fixed-height frame. Use literal attributes on `<cloudinary-picture>` in Markdown and MDX. For dynamic values, use `CloudinaryImage.astro`.

Every photo uses `<picture>` with a JPEG XL source, an AVIF source and a responsive WebP `<img>` fallback. Social previews use a separate JPEG.

### Check images locally

Run `pnpm dev --port 49383` from the repo and open [Responsive image checks](http://127.0.0.1:49383/image-check). If you already use `pnpm dev`, open [the checker on the default port](http://127.0.0.1:4327/image-check). This page is available only while the development server runs. Production builds omit it.

To run it in the background, use `pnpm dev --background --port 49383`. Check whether it is running with `pnpm dev status` and stop it with `pnpm dev stop`.

Choose a page and a viewport width. The table shows each photo's rendered size, the actual Cloudinary file selected by your browser, and its loading priority. Scroll the page inside the preview to trigger lazy loading. The preview uses your display's pixel density. Try a private window for a fresh selection if the browser reuses a larger cached image.

Verify image changes with `pnpm test` and `pnpm build`.

## Search

OramaJS (`@orama/orama`) powers title, description, tag, and full-text search with typo tolerance. Open Search in the header or press Command/Control K. The index loads on demand. It works without an Orama account or API key. This integrates the open-source engine, not Orama's hosted cloud/AI service. See https://docs.orama.com/docs/orama-js.

## Preserved template elements

- `/elements`: complete component gallery, including buttons, badges, inputs, typography, and icons.
- `/design`: design documentation and all palette references.
- Header: original theme picker and dark/light controls, unchanged; branding/navigation and search action adapted.
- Article layouts, reading progress, table of contents, pagination, RSS, sitemap, and back-to-top control retained.
- Home and About reuse the button, badge, separator, section-heading, browser frame, and accordion components. Their photos and blog thumbnails use the shared `CloudinaryImage` component.

## Site settings

Edit `src/config/site.js` for title and description. Set PUBLIC_SITE_URL when using another domain, then rebuild. Theme settings are in `src/config/themes.js`; journal layout styles are in `src/styles/journal.css`. Original MIT license is retained. The journal uses Cloudinary-hosted photos. The original template assets are retained.

The site is published privately through Sites. `.openai/hosting.json` identifies its hosting project.
