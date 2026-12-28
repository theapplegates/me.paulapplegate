import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { blogImage } from "./scripts/blog-image.mjs";
import manifest from "./src/data/jimp-generated.json" with { type: "json" };
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import { unified } from "@astrojs/markdown-remark";
import { fileURLToPath } from "url";
import path from "path";
import { loadEnv } from "vite";
import rehypeJimpPicture from "./src/plugins/rehype-jimp-picture.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const env = loadEnv(process.env.NODE_ENV || "production", __dirname, "PUBLIC_");
const siteUrl = env.PUBLIC_SITE_URL || "https://paulapplegate.com";

const imageCheck = {
  name: "image-check",
  hooks: {
    "astro:server:setup"({ server }) {
      const folder = path.join(__dirname, "src/images/blog");
      let timer;
      let queue = Promise.resolve();
      async function refresh() {
        const { stdout } = await promisify(execFile)(process.execPath, ["scripts/images.mjs"], { cwd: __dirname });
        // The MDX plugin retains the manifest imported when Astro started.
        const next = JSON.parse(await readFile(path.join(__dirname, "src/data/jimp-generated.json"), "utf8"));
        for (const key of Object.keys(manifest)) delete manifest[key];
        Object.assign(manifest, next);
        server.moduleGraph.invalidateAll();
        server.ws.send({ type: "full-reload" });
        console.log(stdout.trim());
      }
      server.watcher.on("all", (event, file) => {
        if (!["add", "change", "unlink"].includes(event) || path.dirname(file) !== folder ||
            path.basename(file).startsWith(".") || !blogImage.test(file)) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          queue = queue.then(refresh).catch(error => console.error(error.message));
        }, 350);
      });
    },
    "astro:config:setup"({ command, injectRoute }) {
      if (command === "dev") {
        injectRoute({ pattern: "/image-check", entrypoint: "./src/dev/image-check.astro" });
      }
    },
  },
};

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

  integrations: [mdx(), sitemap(), imageCheck],
});
