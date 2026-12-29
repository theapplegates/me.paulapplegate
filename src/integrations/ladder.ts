import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';
import { buildSite, type BuildSiteResult } from '../pipeline/build.ts';
import type { SiteConfig } from '../pipeline/types.ts';
import { watchSite, type SiteWatcher } from '../pipeline/watch.ts';

export interface LadderIntegrationOptions {
  /** Re-encode every variant, ignoring the cache. */
  force?: boolean;
  /** Suppress the per-build summary line. */
  quiet?: boolean;
  /** Watch source images during `astro dev` and rebuild on change (default true). */
  watch?: boolean;
  /** Filesystem debounce window for watch rebuilds, in ms (default 200). */
  debounceMs?: number;
  /**
   * Re-read the site config before every dev rebuild. Use this when the
   * config is generated (e.g. from a folder of auto-discovered images) so
   * newly added files are picked up without restarting the dev server.
   */
  loadConfig?: () => SiteConfig | Promise<SiteConfig>;
  /** Extra directories to watch during dev, relative to the project root. */
  watchDirs?: string[];
  /** Called after every successful dev rebuild (e.g. for custom logging). */
  onRebuild?: (result: BuildSiteResult, config: SiteConfig) => void | Promise<void>;
}

interface DevServerLike {
  moduleGraph: { invalidateAll: () => void };
  ws: { send: (message: { type: string; path: string }) => void };
}

function summaryLine(result: BuildSiteResult, started: number): string {
  const { stats } = result.manifest;
  const kb = (bytes: number) => `${(bytes / 1024).toFixed(0)} KB`;
  return (
    `[ladder] ${stats.images} images · ${stats.variants} variants ` +
    `(${result.encoded} encoded, ${result.cached} cached) · ` +
    `${kb(stats.bytes.jxl)} JXL / ${kb(stats.bytes.avif)} AVIF / ${kb(stats.bytes.webp)} WebP · ` +
    `${((Date.now() - started) / 1000).toFixed(1)}s`
  );
}

/**
 * Astro integration that runs the image pipeline before the site is compiled
 * (and whenever the dev server starts), then writes the manifest the
 * `<Picture>` component reads.
 *
 * Why `astro:config:setup`: it is awaited before Vite loads any page, so the
 * manifest and every generated image already exist by the time components
 * import them. Rebuilds are content-hashed and cached, so restarts are cheap.
 *
 * In `astro dev` the integration also watches the source images (and any
 * `config.watchDirs`); when one changes it rebuilds the affected variants and
 * manifest, invalidates Vite's module graph and triggers a full reload.
 */
export default function ladder(config: SiteConfig, options: LadderIntegrationOptions = {}): AstroIntegration {
  let root = '';
  let watcher: SiteWatcher | undefined;
  let devServer: DevServerLike | undefined;

  const loadConfig = async (): Promise<SiteConfig> => (options.loadConfig ? options.loadConfig() : config);

  async function publish(result: BuildSiteResult, resolved: SiteConfig): Promise<void> {
    await options.onRebuild?.(result, resolved);
    if (devServer) {
      devServer.moduleGraph.invalidateAll();
      devServer.ws.send({ type: 'full-reload', path: '*' });
    }
  }

  return {
    name: 'ladder',
    hooks: {
      'astro:config:setup': async ({ command, config: astroConfig }) => {
        root = fileURLToPath(astroConfig.root);

        if (command === 'dev' && options.watch !== false) {
          await watcher?.close();
          watcher = await watchSite({
            root,
            loadConfig,
            debounceMs: options.debounceMs,
            quiet: true,
            watchDirs: options.watchDirs,
            onBuild: async (result, resolved) => {
              const { stats } = result.manifest;
              if (!options.quiet) {
                const kb = (bytes: number) => `${(bytes / 1024).toFixed(0)} KB`;
                console.log(
                  `[ladder] rebuilt ${stats.images} images · ${stats.variants} variants ` +
                    `(${result.encoded} encoded, ${result.cached} cached) · ` +
                    `${kb(stats.bytes.jxl)} JXL / ${kb(stats.bytes.avif)} AVIF / ${kb(stats.bytes.webp)} WebP`,
                );
              }
              await publish(result, resolved);
            },
            onError: (error) => console.error(`[ladder] ${error.message}`),
          });
          // Wait for the initial build so the manifest exists before any page loads.
          await watcher.ready;
          return;
        }

        const started = Date.now();
        const config = await loadConfig();
        const result = await buildSite({ root, config, force: options.force });
        if (!options.quiet) console.log(summaryLine(result, started));
        await options.onRebuild?.(result, config);
      },
      'astro:server:setup': ({ server }) => {
        devServer = server as unknown as DevServerLike;
      },
      'astro:server:done': async () => {
        devServer = undefined;
        await watcher?.close();
        watcher = undefined;
      },
    },
  };
}
