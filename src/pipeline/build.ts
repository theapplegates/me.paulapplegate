/**
 * Build orchestration: turn a SiteConfig (or explicit dimensions) into JXL,
 * AVIF and WebP files plus a manifest that the Astro components consume.
 *
 * Every output file name carries a short content signature, which gives us:
 *   – content-addressed URLs that can be cached forever,
 *   – incremental builds (existing file → skip encoding),
 *   – automatic invalidation when the source, a crop, a width, or an encoder
 *     setting changes.
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { planImage } from './breakpoints.ts';
import { cropKey, cropRect, mediaQueryFor, normalizeArtDirection } from './art.ts';
import {
  buildSupportProbes,
  encodeVariant,
  ensureEncodersReady,
  probeImage,
  prepareSource,
  validateEncodingSettings,
} from './encode.ts';
import {
  DEFAULT_ENCODING,
  DEFAULT_LAYOUT,
  FORMATS,
  FORMAT_LABELS,
  MIME_TYPES,
  PIPELINE_VERSION,
  type CropInfo,
  type EncodeSettings,
  type Format,
  type ImageDefinition,
  type ImageEntry,
  type IntrinsicSize,
  type PictureGroup,
  type ResponsiveManifest,
  type SiteConfig,
} from './types.ts';

const requireFromHere = createRequire(import.meta.url);

const GENERATOR = `ladder ${PIPELINE_VERSION}`;

function toolchainStamp(): string {
  let jxlVersion = 'unknown';
  try {
    jxlVersion = (requireFromHere('@jsquash/jxl/package.json') as { version: string }).version;
  } catch {
    /* ignore */
  }
  return `sharp-${sharp.versions.sharp}/vips-${sharp.versions.vips}/jxl-wasm-${jxlVersion}`;
}

function sha256(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

function joinUrl(...parts: string[]): string {
  return '/' + parts.map((p) => p.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/');
}

export function variantFileName(id: string, width: number, format: Format, signature: string): string {
  return `${id}-${width}-${signature.slice(0, 8)}.${format}`;
}

export function variantSignature(
  contentHash: string,
  format: Format,
  width: number,
  settings: EncodeSettings,
  crop = '',
): string {
  return sha256(
    [PIPELINE_VERSION, toolchainStamp(), contentHash, format, width, JSON.stringify(settings[format]), crop].join('|'),
  );
}

/** Width used for the <img src> fallback: the smallest candidate covering the slot at 1×. */
export function pickFallbackWidth(widths: number[], slotCap: number): number {
  for (const w of widths) if (w >= slotCap) return w;
  return widths[widths.length - 1];
}

async function writeFileAtomic(file: string, data: string | Buffer): Promise<void> {
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await writeFile(temp, data);
  await rename(temp, file);
}

async function exists(file: string): Promise<boolean> {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

async function pool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await worker(item);
    }
  });
  await Promise.all(runners);
}

function validateConfig(config: SiteConfig): void {
  if (!config.outDir) throw new Error('config.outDir is required');
  if (!config.sourceDir) throw new Error('config.sourceDir is required');
  if (!config.manifestPath) throw new Error('config.manifestPath is required');
  if (!config.publicPath || !config.publicPath.startsWith('/')) {
    throw new Error('config.publicPath must start with "/" (e.g. "/images")');
  }
  if (!Array.isArray(config.images)) throw new Error('config.images must be an array');
  validateEncodingSettings(config.encoding ?? DEFAULT_ENCODING);
  if (config.byteStep !== undefined && (!Number.isSafeInteger(config.byteStep) || config.byteStep < 1)) {
    throw new Error('byteStep must be a positive integer');
  }

  const seen = new Set<string>();
  for (const image of config.images) {
    if (!/^[a-z0-9][a-z0-9-_]*$/i.test(image.id)) {
      throw new Error(`Invalid image id "${image.id}": use letters, digits, "-" and "_"`);
    }
    if (seen.has(image.id)) throw new Error(`Duplicate image id "${image.id}"`);
    seen.add(image.id);
    if (!image.file) throw new Error(`Image "${image.id}" needs a source file`);
    if (image.artDirection !== undefined) {
      try {
        normalizeArtDirection(image.artDirection);
      } catch (error) {
        throw new Error(`Image "${image.id}": ${(error as Error).message}`);
      }
      if (image.widths !== undefined) {
        throw new Error(`Image "${image.id}": use artDirection[].widths instead of top-level widths`);
      }
    }
  }
}

function croppedIntrinsic(source: IntrinsicSize, crop: CropInfo | null): IntrinsicSize {
  if (!crop) return source;
  return { width: crop.width, height: crop.height, aspectRatio: crop.width / crop.height };
}

export interface BuildSiteOptions {
  /** Project root; all config paths are resolved against it. */
  root: string;
  config: SiteConfig;
  /** Re-encode even when a cached variant exists. */
  force?: boolean;
  /** How many encodes to run in parallel. */
  concurrency?: number;
  /** Called once per image (or art-direction layer) with a short summary line. */
  onImage?: (line: string) => void;
}

export interface BuildSiteResult {
  manifest: ResponsiveManifest;
  manifestPath: string;
  encoded: number;
  cached: number;
  durationMs: number;
}

type BuildTask = {
  layerIndex: number;
  format: Format;
  width: number;
  file: string;
  url: string;
  crop: CropInfo | null;
  key: string;
};

/** Split only costly jumps. A single pass bounds both work and output count.
 * Use every format so a cheaper JXL does not hide a large WebP jump. */
export function extraWidths(
  widths: number[], step: number, bytes: (format: Format, width: number) => number,
): number[] {
  const result: number[] = [];
  for (let i = 1; i < widths.length; i++) {
    const lo = widths[i - 1], hi = widths[i];
    if (hi - lo < 2 || hi / lo < 1.30) continue;
    if (FORMATS.some(format => bytes(format, hi) - bytes(format, lo) >= step)) {
      result.push(Math.round(Math.sqrt(lo * hi)));
    }
  }
  return result;
}

export async function buildSite(options: BuildSiteOptions): Promise<BuildSiteResult> {
  const started = Date.now();
  const { root, config } = options;
  const force = options.force ?? false;
  const concurrency = options.concurrency ?? 4;

  const encoding = config.encoding ?? DEFAULT_ENCODING;
  const layout = config.layout ?? DEFAULT_LAYOUT;
  validateConfig({ ...config, encoding, layout });

  const sourceDir = path.resolve(root, config.sourceDir);
  const outDir = path.resolve(root, config.outDir);
  const manifestPath = path.resolve(root, config.manifestPath);
  const publicPath = config.publicPath.replace(/\/+$/, '');

  // Previous manifest, used to delete outputs that are no longer part of the site.
  let previous: ResponsiveManifest | undefined;
  try {
    previous = JSON.parse(await readFile(manifestPath, 'utf8')) as ResponsiveManifest;
  } catch {
    previous = undefined;
  }

  // A partially restored file can have the right hash in its name. Check
  // the byte count from the last successful build before reusing it.
  const expectedBytes = new Map<string, number>();
  for (const image of Object.values(previous?.images ?? {})) {
    for (const layer of image.artDirection ?? []) {
      for (const format of FORMATS) {
        const info = layer.formats[format];
        for (const candidate of info.srcset.split(', ')) {
          const [url, descriptor] = candidate.split(' ');
          expectedBytes.set(url, info.bytes[descriptor.slice(0, -1)]);
        }
      }
    }
  }
  await ensureEncodersReady();

  const images: Record<string, ImageEntry> = {};
  const currentFiles = new Set<string>();
  const fileSizes = new Map<string, { format: Format; bytes: number }>();
  let encoded = 0;
  let cached = 0;

  for (const definition of config.images) {
    const sourcePath = path.resolve(sourceDir, definition.file);
    const relativeSource = toPosix(path.relative(root, sourcePath));

    let sourceBytes: Buffer;
    try {
      sourceBytes = await readFile(sourcePath);
    } catch {
      throw new Error(`Image "${definition.id}": source file not found at ${relativeSource}`);
    }

    const contentHash = sha256(sourceBytes);
    sourceBytes = await prepareSource(sourceBytes);
    const intrinsic = await probeImage(sourceBytes);
    const layers = normalizeArtDirection(definition.artDirection);
    const multiLayer = layers.length > 1;

    type LayerBuild = {
      layerIndex: number;
      crop: CropInfo | null;
      cropKey: string;
      intrinsic: IntrinsicSize;
      slot: NonNullable<ImageDefinition['slot']>;
      plan: ReturnType<typeof planImage>;
    };
    const built: LayerBuild[] = [];

    const tasks: BuildTask[] = [];
    for (let layerIndex = 0; layerIndex < layers.length; layerIndex++) {
      const layer = layers[layerIndex];
      const crop = cropRect(intrinsic.width, intrinsic.height, layer.aspect, layer.focus);
      const groupIntrinsic = croppedIntrinsic(intrinsic, crop);
      const slot = layer.slot ?? definition.slot ?? {};
      const explicitWidths = layer.widths ?? (layers.length === 1 ? definition.widths : undefined);
      const plan = planImage(groupIntrinsic, layout, slot, {
        widths: explicitWidths,
        from: layer.from,
        to: layer.to ?? undefined,
      });
      const key = cropKey(crop);
      built.push({ layerIndex, crop, cropKey: key, intrinsic: groupIntrinsic, slot, plan });
    }

    // A desktop layout can demand 904px where the adjacent layout needs 906.
    // Share the larger file only for identical crops, never change manual widths.
    for (const layer of built) {
      if (layer.plan.derivedFrom === 'explicit') continue;
      const peers = built.filter(p => p.cropKey === layer.cropKey).flatMap(p => p.plan.widths);
      layer.plan.widths = [...new Set(layer.plan.widths.map(w =>
        Math.max(w, ...peers.filter(other => other > w && other <= w * 1.01)),
      ))];
    }

    const imageDir = path.join(outDir, definition.id);
    function addTasks(layer: LayerBuild, widths: number[]) {
      const { layerIndex, crop, cropKey: key } = layer;
      for (const format of ['avif', 'webp', 'jxl'] as const) {
        for (const width of widths) {
          const signature = variantSignature(contentHash, format, width, encoding, key);
          const fileName = variantFileName(definition.id, width, format, signature);
          const file = path.join(imageDir, fileName);
          const url = joinUrl(publicPath, definition.id, fileName);
          tasks.push({ layerIndex, format, width, file, url, crop, key });
        }
      }
    }
    async function renderPending() {
      const pending = new Map(tasks.filter(t => !fileSizes.has(t.file)).map(t => [t.file, t]));
      if (!pending.size) return;
      await mkdir(imageDir, { recursive: true });
      await pool([...pending.values()], concurrency, async task => {
        currentFiles.add(task.file);
        const size = force ? 0 : (await stat(task.file).catch(() => null))?.size;
        if (size && size === (expectedBytes.get(task.url) ?? size)) {
          cached++;
          fileSizes.set(task.file, { format: task.format, bytes: size });
          return;
        }
        const variant = await encodeVariant(sourceBytes, task.format, task.width, encoding, task.crop);
        await writeFileAtomic(task.file, variant.data);
        encoded++;
        fileSizes.set(task.file, { format: task.format, bytes: variant.data.byteLength });
      });
    }
    for (const layer of built) addTasks(layer, layer.plan.widths);
    await renderPending();
    if (config.byteStep) {
      for (const layer of built) {
        if (layer.plan.derivedFrom === 'explicit' || layer.slot.fixedWidth) continue;
        const extra = extraWidths(layer.plan.widths, config.byteStep, (format, width) => {
          const task = tasks.find(t => t.layerIndex === layer.layerIndex && t.width === width && t.format === format)!;
          return fileSizes.get(task.file)!.bytes;
        });
        // Reuse a close intermediate rendition already made for another range.
        const shared = tasks.filter(t => t.key === layer.cropKey && t.format === 'jxl').map(t => t.width);
        for (const [i, w] of extra.entries()) {
          const match = shared.find(value => Math.abs(value - w) <= w * 0.04);
          if (match) extra[i] = match;
        }
        layer.plan.widths = layer.plan.widths.concat(extra).sort((a, b) => a - b);
        addTasks(layer, extra);
      }
      await renderPending();
    }

    const groups: PictureGroup[] = [];
    for (const layer of built) {
      const { layerIndex, crop, intrinsic: groupIntrinsic, slot, plan } = layer;
      const formats = {} as PictureGroup['formats'];
      for (const format of FORMATS) {
        const bytes: Record<string, number> = {};
        const parts: string[] = [];
        for (const task of tasks
          .filter((t) => t.layerIndex === layerIndex && t.format === format)
          .sort((x, y) => x.width - y.width)) {
          bytes[String(task.width)] = fileSizes.get(task.file)!.bytes;
          parts.push(`${task.url} ${task.width}w`);
        }
        const fallbackWidth = pickFallbackWidth(plan.widths, plan.slotCap);
        const fallbackTask = tasks.find(
          (t) => t.layerIndex === layerIndex && t.format === format && t.width === fallbackWidth,
        )!;
        formats[format] = {
          mime: MIME_TYPES[format],
          srcset: parts.join(', '),
          fallback: fallbackTask.url,
          bytes,
        };
      }
      const layerDef = layers[layerIndex];
      groups.push({
        from: layerDef.from,
        to: layerDef.to,
        media: mediaQueryFor(layerDef.to),
        range: plan.range,
        crop,
        intrinsic: groupIntrinsic,
        slot,
        plan,
        widths: plan.widths,
        sizes: plan.sizes,
        formats,
      });
    }

    const defaultGroup = groups[groups.length - 1];
    images[definition.id] = {
      id: definition.id,
      source: relativeSource,
      intrinsic,
      slot: definition.slot ?? {},
      plan: defaultGroup.plan,
      widths: defaultGroup.widths,
      sizes: defaultGroup.sizes,
      formats: defaultGroup.formats,
      artDirection: groups,
    };

    if (options.onImage) {
      for (const group of groups) {
        const label = multiLayer ? `${definition.id}@${group.from}` : definition.id;
        const cropLabel = group.crop
          ? ` crop ${group.crop.width}×${group.crop.height} (${Number(group.crop.aspect.toFixed(3))}:1)`
          : '';
        options.onImage(
          `${label.padEnd(14)} ${`${group.intrinsic.width}×${group.intrinsic.height}`.padEnd(10)}${cropLabel} ` +
            `cap ${String(Math.round(group.plan.slotCap)).padStart(4)}px  ` +
            `${String(group.widths.length).padStart(2)} widths  ` +
            `[${group.widths.join(', ')}]`,
        );
      }
    }
  }

  const probes = await buildSupportProbes(encoding);

  const totalBytes = (format: Format): number => {
    let sum = 0;
    for (const entry of fileSizes.values()) if (entry.format === format) sum += entry.bytes;
    return sum;
  };

  const manifest: ResponsiveManifest = {
    version: 1,
    generator: GENERATOR,
    publicPath,
    layout,
    encoding,
    formats: {
      jxl: { mime: MIME_TYPES.jxl, label: FORMAT_LABELS.jxl },
      avif: { mime: MIME_TYPES.avif, label: FORMAT_LABELS.avif },
      webp: { mime: MIME_TYPES.webp, label: FORMAT_LABELS.webp },
    },
    probes,
    images,
    stats: {
      images: Object.keys(images).length,
      variants: fileSizes.size,
      bytes: { jxl: totalBytes('jxl'), avif: totalBytes('avif'), webp: totalBytes('webp') },
    },
  };

  const manifestJson = JSON.stringify(manifest, null, 2) + '\n';
  let previousJson: string | undefined;
  try {
    previousJson = await readFile(manifestPath, 'utf8');
  } catch {
    previousJson = undefined;
  }
  if (previousJson !== manifestJson) {
    await mkdir(path.dirname(manifestPath), { recursive: true });
    await writeFileAtomic(manifestPath, manifestJson);
  }

  // Clean up variants that belonged to the previous manifest but are gone now.
  if (previous?.images) {
    const previousPublic = previous.publicPath ?? publicPath;
    for (const entry of Object.values(previous.images)) {
      const groups =
        entry.artDirection && entry.artDirection.length > 0
          ? entry.artDirection.map((group) => group.formats)
          : [entry.formats];
      for (const formats of groups) {
        for (const format of FORMATS) {
          const old = formats?.[format];
          if (!old) continue;
          const urls = [old.fallback, ...old.srcset.split(/,\s*/).map((part) => part.split(/\s+/)[0])];
          for (const url of urls) {
            if (!url || !url.startsWith(previousPublic + '/')) continue;
            const relative = url.slice(previousPublic.length + 1);
            const file = path.resolve(outDir, relative);
            if (!file.startsWith(outDir + path.sep)) continue;
            if (currentFiles.has(file)) continue;
            await rm(file, { force: true });
          }
        }
      }
    }
    // Prune now-empty image directories.
    try {
      for (const dirent of await readdir(outDir, { withFileTypes: true })) {
        if (!dirent.isDirectory()) continue;
        const dir = path.join(outDir, dirent.name);
        try {
          await rmdir(dir); // only succeeds when empty
        } catch {
          /* not empty – keep */
        }
      }
    } catch {
      /* outDir may not exist yet */
    }
  }

  return {
    manifest,
    manifestPath,
    encoded,
    cached,
    durationMs: Date.now() - started,
  };
}

/* ------------------------------------------------------------------ */
/* Explicit-dimensions encoding (the "dimensions passed in" entry)     */
/* ------------------------------------------------------------------ */

export interface EncodeFilesOptions {
  /** Source image path. */
  source: string;
  /** Target widths in px. Widths above the intrinsic width are clamped. */
  widths: number[];
  /** Output directory for the encoded files. */
  outDir: string;
  /** Base name for generated files (defaults to the source file name). */
  id?: string;
  /** URL prefix to report alongside files (optional). */
  publicPath?: string;
  encoding?: EncodeSettings;
  force?: boolean;
  concurrency?: number;
}

export interface EncodedFile {
  format: Format;
  width: number;
  height: number;
  bytes: number;
  path: string;
  url?: string;
  cached: boolean;
}

export interface EncodeFilesResult {
  id: string;
  intrinsic: IntrinsicSize;
  widths: number[];
  files: EncodedFile[];
}

/**
 * Encode explicit dimensions to JXL, AVIF and WebP. This is the low-level
 * entry point behind `ladder encode photo.jpg --widths 480,960,1440`.
 */
export async function encodeToFiles(options: EncodeFilesOptions): Promise<EncodeFilesResult> {
  const encoding = options.encoding ?? DEFAULT_ENCODING;
  validateEncodingSettings(encoding);
  await ensureEncodersReady();

  const source = path.resolve(options.source);
  const original = await readFile(source);
  const sourceBytes = await prepareSource(original);
  const intrinsic = await probeImage(sourceBytes);
  const id = (options.id ?? path.basename(options.source, path.extname(options.source))).replace(
    /[^a-z0-9-_]+/gi,
    '-',
  );
  const widths = planImage(intrinsic, DEFAULT_LAYOUT, {}, { widths: options.widths }).widths;
  // libvips resizes to width and rounds the proportional height.
  const heightAt = (width: number): number => Math.max(1, Math.round((intrinsic.height * width) / intrinsic.width));

  const outDir = path.resolve(options.outDir);
  const publicPath = options.publicPath?.replace(/\/+$/, '');
  const contentHash = sha256(original);

  type Task = { format: Format; width: number; file: string };
  const tasks: Task[] = [];
  for (const format of ['avif', 'webp', 'jxl'] as const) {
    for (const width of widths) {
      const signature = variantSignature(contentHash, format, width, encoding);
      tasks.push({ format, width, file: path.join(outDir, variantFileName(id, width, format, signature)) });
    }
  }

  const results = new Map<string, EncodedFile>();
  await pool(tasks, options.concurrency ?? 4, async (task) => {
    const key = `${task.format}:${task.width}`;
    const height = heightAt(task.width);
    const url = publicPath ? joinUrl(publicPath, path.basename(task.file)) : undefined;
    if (!options.force && (await exists(task.file))) {
      const size = (await stat(task.file)).size;
      results.set(key, { format: task.format, width: task.width, height, bytes: size, path: task.file, url, cached: true });
      return;
    }
    const variant = await encodeVariant(sourceBytes, task.format, task.width, encoding);
    await mkdir(outDir, { recursive: true });
    await writeFileAtomic(task.file, variant.data);
    results.set(key, {
      format: task.format,
      width: task.width,
      height: variant.height,
      bytes: variant.data.byteLength,
      path: task.file,
      url,
      cached: false,
    });
  });

  const files: EncodedFile[] = [];
  for (const format of FORMATS) {
    for (const width of widths) files.push(results.get(`${format}:${width}`)!);
  }
  return { id, intrinsic, widths, files };
}

/** Remove leftover temp files from an interrupted build (used by `--clean`). */
export async function cleanOutputDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true });
}
