Instructions

[Certain] **Every photo on your site now runs through Jimp in the new GitHub branch.** I couldn’t directly access your Mac, so your local files and live website remain unchanged.
~[View the Jimp branch on GitHub](https://github.com/theapplegates/me.paulapplegate/tree/jimp-jxl-images)~
### What changed
| **Feature** | **New implementation** |
|---|---|
| JPEG XL | @jimp/wasm-jxl |
| AVIF | @jimp/wasm-avif |
| WebP | @jimp/wasm-webp |
| Image resizing | Jimp with Lanczos2 |
| Cloudinary | Removed from the pipeline |
| Maximum article width | 1,920 px |
| Upscaling | Disabled |
| Image caching | Enabled |
[Certain] Your preferred **JXL → AVIF → WebP** order is preserved. Social previews remain JPEG, and SVG icons remain SVG.
### Test results
[Certain] All five automated tests passed.
* 17 pages built successfully.
* 29 responsive photo placements verified.
* 373 generated image files decoded successfully.
* Zero Astro errors or warnings.
* First clean build took 96 seconds.
* Cached image generation took 0.29 seconds.

⠀Try it on your Mac
If your directory is already a Git checkout of this repository, copy and paste the following into Ghostty.
bash
Copy
cd /Users/paulapplegate/Documents/jimp-paulapplegate && \
git fetch origin jimp-jxl-images && \
git switch -c jimp-jxl-images FETCH_HEAD && \
pnpm install --frozen-lockfile && \
pnpm dev
Then open:
* ~[Local website](http://127.0.0.1:4327/)~
* ~[Responsive image checker](http://127.0.0.1:4327/image-check)~

⠀[Certain] I also tested a simulated iPhone 16 Pro Max screen at 3× pixel density. The browser selected 336-pixel JXL thumbnails and 1,280-pixel JXL article photographs.
**No Cloudinary account, API keys, or external image hosting required.**

