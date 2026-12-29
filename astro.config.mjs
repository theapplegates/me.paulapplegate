import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import { unified } from "@astrojs/markdown-remark";
import { loadEnv } from "vite";
import manifest from "./src/data/images.json" with { type: "json" };
import socialData from "./src/data/social.json" with { type: "json" };
import { loadImagesConfig } from "./images.config.mjs";
import ladder from "./src/integrations/ladder.ts";
import rehypeJimpPicture from "./src/plugins/rehype-jimp-picture.mjs";
import { buildSocial } from "./scripts/social.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const env = loadEnv(process.env.NODE_ENV || "production", __dirname, "PUBLIC_");
const siteUrl = env.PUBLIC_SITE_URL || "https://paulapplegate.com";

async function readJson(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

// The MDX rehype plugin and lib modules hold references to these imported JSON
// objects. Replace their contents in place after a rebuild so a full reload
// sees the new manifest/social URL without restarting the dev server.
function replaceContents(target, next) {
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, next);
}

const imageCheck = {
  name: "image-check",
  hooks: {
    "astro:config:setup"({ command, injectRoute }) {
      if (command === "dev") {
        injectRoute({ pattern: "/image-check", entrypoint: "./src/dev/image-check.astro" });
      }
    },
  },
};

const images = ladder(loadImagesConfig(), {
  loadConfig: loadImagesConfig,
  // Runs after every build (initial, watched rebuild and production) before
  // the dev server invalidates modules and reloads.
  onRebuild: async () => {
    await buildSocial(__dirname);
    replaceContents(manifest, await readJson(path.join(__dirname, "src/data/images.json")));
    replaceContents(socialData, await readJson(path.join(__dirname, "src/data/social.json")));
  },
});

// https://astro.build/config
export default defineConfig({
  site: siteUrl,
  base: "/",
  envPrefix: "PUBLIC_",

  markdown: {
    processor: unified({
      rehypePlugins: [rehypeJimpPicture],
    }),
  },

  vite: {
    plugins: [tailwindcss()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
  },

  server: {
    host: "127.0.0.1",
    port: 4327,
  },

  integrations: [images, imageCheck, mdx(), sitemap()],
});
