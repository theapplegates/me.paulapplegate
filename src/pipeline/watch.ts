/**
 * Watch mode: rebuild variants and the manifest when source images change.
 *
 * Used by the Astro integration during `astro dev` and by `ladder watch`.
 * Directories are watched with Node's `fs.watch`; events are debounced and
 * coalesced so a burst of saves produces one rebuild. The config is re-read
 * through `loadConfig` before every rebuild, which lets a site pick up newly
 * added source images (auto-discovery) without restarting the dev server.
 */

import { watch as fsWatch, type FSWatcher } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { buildSite, type BuildSiteResult } from './build.ts';
import type { SiteConfig } from './types.ts';

const IMAGE_FILE = /\.(jpe?g|png|webp|avif|jxl)$/i;

export interface WatchSiteOptions {
  /** Project root; config paths are resolved against it. */
  root: string;
  /** Returns the current site config (may be async; called before every build). */
  loadConfig: () => SiteConfig | Promise<SiteConfig>;
  /** Debounce window for filesystem events in ms (default 200). */
  debounceMs?: number;
  /** Called after every successful rebuild. */
  onBuild?: (result: BuildSiteResult, config: SiteConfig) => void | Promise<void>;
  /** Called when a rebuild fails; the watcher keeps running. */
  onError?: (error: Error) => void;
  /** Progress line callback. */
  log?: (line: string) => void;
  /** Suppress per-image summary lines (default false). */
  quiet?: boolean;
  /** Extra directories to monitor, relative to root. */
  watchDirs?: string[];
}

export interface SiteWatcher {
  /** Resolve after the current rebuild (or the initial build) settles. */
  ready: Promise<void>;
  /** Force an immediate rebuild (debounced with pending events). */
  rebuild: () => Promise<void>;
  /** Absolute directories currently watched. */
  dirs: () => string[];
  /** Stop watching and wait for any in-flight rebuild. */
  close: () => Promise<void>;
}

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

export async function watchSite(options: WatchSiteOptions): Promise<SiteWatcher> {
  const root = path.resolve(options.root);
  const debounceMs = options.debounceMs ?? 200;
  const watchers = new Map<string, FSWatcher>();
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queue: Promise<void> = Promise.resolve();
  let currentConfig: SiteConfig;
  let knownSources = new Set<string>();
  // size:mtime fingerprints of every relevant file as of the last build, so
  // spurious OS watch events (macOS FSEvents fire for existing files when a
  // watcher attaches) and duplicate change events do not trigger rebuilds.
  let snapshots = new Map<string, string>();

  const log = options.log ?? ((line: string) => console.log(line));
  const absolute = (p: string) => path.resolve(root, p);

  const extraDirs = (config: SiteConfig): string[] =>
    [...(config.watchDirs ?? []), ...(options.watchDirs ?? [])].map(absolute);

  const sourceSet = (config: SiteConfig): Set<string> =>
    new Set(config.images.map((image) => absolute(path.join(config.sourceDir, image.file))));

  function desiredDirs(config: SiteConfig): Set<string> {
    const dirs = new Set<string>();
    for (const source of sourceSet(config)) dirs.add(path.dirname(source));
    for (const dir of extraDirs(config)) dirs.add(dir);
    return dirs;
  }

  async function fingerprint(file: string): Promise<string | null> {
    try {
      const info = await stat(file);
      return `${info.size}:${info.mtimeMs}`;
    } catch {
      return null;
    }
  }

  async function refreshSnapshots(config: SiteConfig): Promise<void> {
    const next = new Map<string, string>();
    const files = new Set<string>(sourceSet(config));
    for (const dir of extraDirs(config)) {
      try {
        for (const entry of await readdir(dir, { withFileTypes: true })) {
          if (!entry.isFile() || entry.name.startsWith('.') || !IMAGE_FILE.test(entry.name)) continue;
          files.add(path.join(dir, entry.name));
        }
      } catch {
        /* optional directory missing */
      }
    }
    for (const file of files) {
      const fp = await fingerprint(file);
      if (fp !== null) next.set(file, fp);
    }
    snapshots = next;
  }

  /** True when `file` was added, removed, or its contents/timestamp changed since the last build. */
  async function changedSinceBuild(file: string): Promise<boolean> {
    const previous = snapshots.get(file);
    const current = await fingerprint(file);
    if (current === null) return previous !== undefined;
    return previous !== current;
  }

  function onEvent(dir: string, filename: string | Buffer | null): void {
    if (closed) return;
    const name = typeof filename === 'string' ? filename : filename?.toString('utf8');
    if (!name) {
      // Some platforms omit the filename; treat it as a change in a watched dir.
      schedule();
      return;
    }
    if (path.basename(name).startsWith('.')) return;
    const file = path.resolve(dir, name);
    const underWatchDir = extraDirs(currentConfig).some(
      (extra) => file === extra || file.startsWith(extra + path.sep),
    );
    if (!knownSources.has(file) && !(underWatchDir && IMAGE_FILE.test(file))) return;
    // Confirm the file really changed before scheduling a rebuild.
    void changedSinceBuild(file).then((changed) => {
      if (changed) schedule();
    });
  }

  function reconcileDirs(config: SiteConfig): void {
    const wanted = desiredDirs(config);
    for (const [dir, watcher] of watchers) {
      if (!wanted.has(dir)) {
        watcher.close();
        watchers.delete(dir);
      }
    }
    for (const dir of wanted) {
      if (watchers.has(dir)) continue;
      try {
        const watcher = fsWatch(dir, { persistent: true }, (_event, filename) => onEvent(dir, filename));
        watcher.on('error', () => {
          /* directory disappeared; the next rebuild reconciles */
        });
        watchers.set(dir, watcher);
      } catch {
        /* directory may not exist (e.g. optional watchDir) */
      }
    }
  }

  async function runBuild(reason: string): Promise<void> {
    const started = Date.now();
    const config = await options.loadConfig();
    currentConfig = config;
    knownSources = sourceSet(config);
    reconcileDirs(config);
    await refreshSnapshots(config);

    const result = await buildSite({
      root,
      config,
      onImage: options.quiet ? undefined : (line) => log(`  ${line}`),
    });
    const { stats } = result.manifest;
    log(
      `[ladder] ${reason}: ${stats.images} images · ${stats.variants} variants ` +
        `(${result.encoded} encoded, ${result.cached} cached) · ${((Date.now() - started) / 1000).toFixed(1)}s`,
    );
    await options.onBuild?.(result, config);
  }

  function schedule(): void {
    if (closed) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      queue = queue
        .then(() => (closed ? undefined : runBuild('source changed')))
        .catch((error: unknown) => {
          const err = error instanceof Error ? error : new Error(String(error));
          options.onError?.(err);
          log(`[ladder] rebuild failed: ${err.message}`);
        });
    }, debounceMs);
  }

  function rebuild(): Promise<void> {
    clearTimeout(timer);
    timer = undefined;
    queue = queue
      .then(() => (closed ? undefined : runBuild('rebuild requested')))
      .catch((error: unknown) => {
        const err = error instanceof Error ? error : new Error(String(error));
        options.onError?.(err);
        log(`[ladder] rebuild failed: ${err.message}`);
      });
    return queue;
  }

  // Initial build, then start watching.
  currentConfig = await options.loadConfig();
  knownSources = sourceSet(currentConfig);
  await refreshSnapshots(currentConfig);
  reconcileDirs(currentConfig);
  queue = runBuild('initial build').catch((error: unknown) => {
    const err = error instanceof Error ? error : new Error(String(error));
    options.onError?.(err);
    log(`[ladder] build failed: ${err.message}`);
  });
  const ready = queue;

  return {
    ready,
    rebuild,
    dirs: () => [...watchers.keys()].sort(),
    close: async () => {
      closed = true;
      clearTimeout(timer);
      for (const watcher of watchers.values()) watcher.close();
      watchers.clear();
      await queue;
    },
  };
}

/** Describe watch directories for logging/debugging. */
export function watchDirsFor(config: SiteConfig, root: string, extra: string[] = []): string[] {
  const dirs = new Set<string>();
  for (const image of config.images) {
    dirs.add(toPosix(path.dirname(path.resolve(root, config.sourceDir, image.file))));
  }
  for (const dir of [...(config.watchDirs ?? []), ...extra]) dirs.add(toPosix(path.resolve(root, dir)));
  return [...dirs].sort();
}
