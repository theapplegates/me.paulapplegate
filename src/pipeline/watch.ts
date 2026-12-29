/** Check source metadata in dev. Polling also handles atomic saves and
 * volumes where native directory events are coalesced or unavailable. */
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
  /** Delay between metadata checks. No encoding runs unless something changed. */
  pollMs?: number;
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
  const pollMs = options.pollMs ?? 750;
  const log = options.log ?? console.log;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let directories: string[] = [];
  let snapshot = '';
  let queued = Promise.resolve();
  let lastError = '';
  let failedStamp = '';

  async function inspect() {
    const config = await options.loadConfig();
    directories = watchDirsFor(config, root, options.watchDirs);
    const files = new Set(config.images.map(image => path.resolve(root, config.sourceDir, image.file)));
    for (const dir of [...(config.watchDirs ?? []), ...(options.watchDirs ?? [])]) {
      const absolute = path.resolve(root, dir);
      const entries = await readdir(absolute, { withFileTypes: true }).catch(error => {
        if (error.code === 'ENOENT') return [];
        throw error;
      });
      for (const entry of entries) {
        if (entry.isFile() && !entry.name.startsWith('.') && IMAGE_FILE.test(entry.name)) {
          files.add(path.join(absolute, entry.name));
        }
      }
    }
    const metadata = await Promise.all([...files].sort().map(async file => {
      try {
        const info = await stat(file, { bigint: true });
        return [file, String(info.ino), String(info.size), String(info.mtimeNs), String(info.ctimeNs)];
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        return [file, 'missing'];
      }
    }));
    return { config, stamp: JSON.stringify([config, metadata]) };
  }

  async function check(reason: string, force: boolean) {
    if (closed) return;
    let state = await inspect();
    if (!force && (state.stamp === snapshot || state.stamp === failedStamp)) return;
    if (!force && debounceMs > 0) {
      await new Promise(resolve => setTimeout(resolve, debounceMs));
      const stable = await inspect();
      if (stable.stamp !== state.stamp) return; // Still being written. Retry next poll.
      state = stable;
    }
    if (closed) return;
    const { config, stamp } = state;
    // Avoid re-encoding on every poll while a broken source awaits a fix.
    failedStamp = stamp;
    const result = await buildSite({
      root, config, onImage: options.quiet ? undefined : line => log('  ' + line),
    });
    if (!closed) await options.onBuild?.(result, config);
    // Keep the pre-build snapshot so a save during a slow encode is picked up.
    snapshot = stamp;
    failedStamp = '';
    lastError = '';
    if (!options.quiet) log(`[ladder] ${reason}: ${result.encoded} encoded, ${result.cached} cached`);
  }

  function enqueue(force: boolean) {
    queued = queued.then(() => check(force ? 'rebuild requested' : 'source changed', force))
      .catch((error: unknown) => {
        const err = error instanceof Error ? error : new Error(String(error));
        if (err.message !== lastError) {
          lastError = err.message;
          options.onError?.(err);
          log('[ladder] rebuild failed: ' + err.message);
        }
      });
    return queued;
  }

  function poll() {
    if (closed) return;
    timer = setTimeout(() => { void enqueue(false).then(poll); }, pollMs);
    timer.unref();
  }

  // Startup failures must reach Astro instead of leaving an old manifest active.
  const ready = check('initial build', true).then(poll);
  queued = ready;
  return {
    ready,
    rebuild: () => enqueue(true),
    dirs: () => [...directories],
    close: async () => {
      closed = true;
      clearTimeout(timer);
      await queued;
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
