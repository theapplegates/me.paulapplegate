# Ladder on your Mac

> **Note:** The one-time merge in sections 1–2 is complete and the preview folder has been retired. Start at [section 3](#3-preview-the-site-whenever-you-write) for day-to-day use; sections 1–2 are kept as a record of the merge.

**Keep the original project in Documents.** Bring the tested changes into it once. Then use that same folder for writing, previewing and publishing.

| Folder | What to do |
| --- | --- |
| `~/Documents/paulapplegate-com-image-redo/me.paulapplegate` | **Keep this one.** It has your normal GitHub connection and your unfinished post. |
| `~/Documents/Codex/2026-12-29/new-chat/me.paulapplegate` | Use this preview as the source for the one-time merge. |

Both folders end in `me.paulapplegate`. Check the parent folder before moving anything. Git can transfer the changes without copying folders over one another.

## 1. Merge once

Open Ghostty. If a preview is running, press **Control + C** in its tab. Paste each block as a whole and press Return.

### Check the two copies

```zsh
cd "$HOME/Documents/paulapplegate-com-image-redo/me.paulapplegate" &&
pwd &&
git status --short --branch &&
git -C "$HOME/Documents/Codex/2026-12-29/new-chat/me.paulapplegate" status --short --branch
```

Expect `main` first and `ladder-improvements` second. A line beginning with `?? src/content/post/a-beautiful-sky/` in the original is expected. The question marks mean Git hasn’t tracked that draft. If you see other changes, save your work and review them before continuing.

### Bring the preview into the original

This block checks the branches and tracked files, saves a local backup branch for the current committed version, and brings over the Ladder commits. It stops if Git cannot move forward cleanly. It leaves your untracked draft in place and does not publish anything.

```zsh
(
  set -e
  cd "$HOME/Documents/paulapplegate-com-image-redo/me.paulapplegate"
  preview="$HOME/Documents/Codex/2026-12-29/new-chat/me.paulapplegate"
  [[ "$(git branch --show-current)" == main ]] || { echo "Stop. The original is not on main."; exit 1; }
  [[ "$(git -C "$preview" branch --show-current)" == ladder-improvements ]] || { echo "Stop. Check the preview branch."; exit 1; }
  git diff --quiet HEAD -- || { echo "Stop. Save your changes in the original first."; exit 1; }
  [[ -z "$(git -C "$preview" status --porcelain)" ]] || { echo "Stop. The preview has unsaved Git changes."; exit 1; }
  git fetch --no-tags "$preview" refs/heads/ladder-improvements
  git merge-base --is-ancestor HEAD FETCH_HEAD || { echo "Stop. The histories have diverged. Keep both folders."; exit 1; }
  git branch "backup/before-ladder-$(date +%Y%m%d-%H%M%S)" HEAD
  git merge --ff-only FETCH_HEAD
  git log -2 --oneline
  git status --short --branch
)
```

Look for **Fast-forward** or **Already up to date**. The two newest commits should describe the guide and the Ladder changes. If you see an error, **keep both folders**. Save the error message. Avoid force, reset and clean commands.

The backup branch protects committed files only. Keep a separate copy of any draft you want to save. An untracked post inside `src/content/post` can still appear in a local preview or a local build. Leave it out of Git until you want it on the website.

## 2. Verify before retiring the preview

```zsh
cd "$HOME/Documents/paulapplegate-com-image-redo/me.paulapplegate" &&
pnpm test &&
pnpm build &&
pnpm images
```

The first run may take several minutes while the original folder generates the updated photos. The preview’s cache stays in the preview folder.

- **Tests** should report zero failures. The guide was checked with 13 tests.
- **Build** should finish with a line beginning with `Verified`. Your local draft can change the number of pages.
- **Images** should report `0 encoded` on the last run if nothing changed. The tested set had 645 cached variants. Your count can change as you add photos.

If Ghostty says packages are missing, run `pnpm install --frozen-lockfile` in the original project and repeat the checks.

Start the preview in section 3. Check the home page and **The Game Show**. Then stop the preview with **Control + C** and run this last check.

```zsh
(
  set -e
  cd "$HOME/Documents/paulapplegate-com-image-redo/me.paulapplegate"
  preview="$HOME/Documents/Codex/2026-12-29/new-chat/me.paulapplegate"
  git merge-base --is-ancestor "$(git -C "$preview" rev-parse HEAD)" HEAD
  [[ -z "$(git -C "$preview" status --porcelain)" ]]
  test -f docs/Ladder-Guide.md
  echo "The original contains the preview commits and the guide."
  git status --short --branch
)
```

**Only after the checks pass**, open Finder and press **Command + Shift + G**. Paste the path below.

```text
~/Documents/Codex/2026-12-29/new-chat/
```

Check the preview for any personal files you added outside Git. You can move **only the `me.paulapplegate` folder inside that Codex folder** to the Trash once you have everything. Keep the original in `paulapplegate-com-image-redo`. Leave the Trash intact until you are comfortable with the merged site.

Your permanent copy of these instructions will be in `docs/Ladder-Guide.md` inside the original project.

## 3. Preview the site whenever you write

```zsh
cd "$HOME/Documents/paulapplegate-com-image-redo/me.paulapplegate" &&
pnpm dev
```

Leave Ghostty open. Use [the homepage](http://127.0.0.1:4327/) or [the image inspector](http://127.0.0.1:4327/image-check). If Astro prints a different port, use its address and add `/image-check` for the inspector. Press **Control + C** when finished.

### See which file the browser picked

1. Open the inspector and choose **The Game Show** under **Page**.
2. Select **Phone · 390 px**. Scroll **inside the preview** until the snowy road appears.
3. Compare **Display (CSS px)** with **Selected file (px)**. The first is the space on the page. The second shows the photo file the browser chose. Click the file link to open it.
4. Try **440 px**, **Tablet · 820 px** and **Desktop · 1280 px**. For the homepage, compare 767 with 768 and 1000 with 1001 to see where the crop changes.

The preview changes the width and keeps your Mac’s pixel density. It cannot reproduce every iPhone setting. A larger file on a high-density screen is normal. When testing widths, start small in a private window to reduce reuse of a larger file.

## 4. Add a photo to a post

Open the photo and post folders in Finder.

```zsh
cd "$HOME/Documents/paulapplegate-com-image-redo/me.paulapplegate" &&
open src/images/blog &&
open src/content/post
```

1. Put your original photo directly inside `src/images/blog`. For example, name it `river.jpg`. Choose a unique name. Letters, numbers, spaces, hyphens and underscores work.
2. Open the post’s `index.mdx` in your editor. Use the filename without the extension and match its capitalization.
3. Save the post. Wait for the `[ladder]` line in Ghostty. Refresh the page if the preview does not change automatically.

### Photo inside the article

Put this on its own line below the second `---` in the post. Leave a blank line above and below it.

```md
![A bend in the Ohio River](jimp:river)
```

**If the filename has spaces**, keep them. For example, use this line for `InflightBombardierGlobal8000-cloud trails.jpg` in a Markdown or MDX post.

```md
![Bombardier Global 8000 in flight](jimp:InflightBombardierGlobal8000-cloud trails)
```

Copy only the part before `.jpg` after `jimp:`. A Finder path pasted on its own will appear as text. A space and a hyphen identify different photos. If your editor replaces a space with `%20`, that works too. To use the same photo in a tag or on a card, write `src="InflightBombardierGlobal8000-cloud trails"` or `coverImage: "InflightBombardierGlobal8000-cloud trails"`.

The older `jimp:` spelling still works. Ladder creates the JXL, AVIF and WebP files. A loose photo starts generating variants once you reference it. Explicitly configured photos are always included.

### Photo at the top of the article

For the first prominent photo visible on opening the article, you can use this **instead of the Markdown line**. Let lower photos load as the reader scrolls.

```html
<jimp-picture src="river" alt="A bend in the Ohio River" loading="eager" fetchpriority="high"></jimp-picture>
```

### Thumbnail in the journal list

These two lines go **between the two `---` lines** at the top. Replace the existing cover fields if present. This example uses the existing `lake` thumbnail.

```yaml
coverImage: "lake"
coverAlt: "A mountain lake beside a cabin"
```

The cover controls the journal card. Add a separate body image wherever you want one in the article. Existing thumbnail keys include `lake`, `forest`, `coffee`, `pyramid`, `starter` and `design`.

### Complete example using photos already in the project

For a new post, the file would be `src/content/post/winter-drive/index.mdx`. This example is for copying into a new file. Saving it creates a real local post.

```mdx
---
title: "A winter drive"
description: "A quiet road after fresh snow."
publishDate: 2026-12-29
coverImage: "forest"
coverAlt: "Sunlight through trees in the forest"
tags: ["Outdoors"]
---

The road was quiet that morning.

![A road lined with snow-covered trees](jimp:snow-road)
```

## 5. Cache and troubleshooting

| What you see | What to do |
| --- | --- |
| `0 encoded` and a positive cached count | The image build reused the existing files. No action needed. |
| Some files encoded after a photo change | This is expected. The changed photo gets a new URL. |
| Photo missing | Check the spelling, case and key. For example, `snow-road.jpg` uses `snow-road`. Check the first error in Ghostty. |
| Old photo still visible | Wait for the rebuild. Refresh with **Command + R** or open a private window. Restart `pnpm dev` after changing `images.config.mjs`. |
| Inspector says **Waiting for scroll** | Scroll inside the embedded page until the image is near the screen. |
| Inspector returns 404 | Use `pnpm dev`. The inspector is available only in development. |
| A new build still looks broken | Stop the server, run `pnpm images` in the original project, then retry. Reserve `pnpm images:force` for a complete re-encode. |

**Netlify has a separate build cache.** After the corrected configuration reaches Netlify, check the first `[ladder]` summary in the next unchanged build log. Look for a successful restore and `0 encoded`. A later line in the same build can be a local cache hit even if Netlify restored nothing.

## 6. Publishing is separate

The merge stays on your Mac. Before publishing, inspect exactly which commits and files would go to GitHub.

```zsh
cd "$HOME/Documents/paulapplegate-com-image-redo/me.paulapplegate" &&
git status --short --branch &&
git log --oneline origin/main..HEAD &&
git diff --stat origin/main..HEAD
```

Review the whole list. The original cache configuration commit may be included. Keep unfinished drafts untracked. Avoid `git add .` and avoid manually uploading a local `dist` folder that contains drafts.

**Only when you want to publish the reviewed commits**, run the following block. A push to `main` can trigger a Netlify deployment.

```zsh
cd "$HOME/Documents/paulapplegate-com-image-redo/me.paulapplegate" &&
git push origin main
```

If Git rejects the push, stop and keep the message. Do not force it. After a successful deployment, check [the live homepage](https://paulapplegate.com/) and [The Game Show](https://paulapplegate.com/blog/the-game-show/).
