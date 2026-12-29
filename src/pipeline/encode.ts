/**
 * Format encoders.
 *
 *  – AVIF and WebP are encoded by sharp (libvips).
 *  – JPEG XL is encoded by libjxl compiled to WebAssembly (@jsquash/jxl), so
 *    the pipeline needs no native JXL binary. The WASM module is instantiated
 *    from the file on disk rather than fetched, which is what lets it run in
 *    Node during a static build.
 *
 * Every encoder takes the same input plus a target width and returns the
 * encoded bytes. Aspect ratio is preserved; heights come from the source.
 */

import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import encodeJxlDefault, { init as initJxlEncodeRaw } from '@jsquash/jxl/encode.js';
import decodeJxlDefault, { init as initJxlDecodeRaw } from '@jsquash/jxl/decode.js';
import { MIME_TYPES, type CropInfo, type EncodeSettings, type Format, type IntrinsicSize } from './types.ts';

const requireFromHere = createRequire(import.meta.url);

type InitWasm = (module: WebAssembly.Module) => Promise<unknown>;
const initJxlEncode = initJxlEncodeRaw as unknown as InitWasm;
const initJxlDecode = initJxlDecodeRaw as unknown as InitWasm;

export type ImageSource = string | Buffer;

let jxlReady: Promise<void> | undefined;

/** Compile and instantiate the JXL encoder/decoder WASM once per process. */
export function ensureJxl(): Promise<void> {
  if (!jxlReady) {
    jxlReady = (async () => {
      const [encoder, decoder] = await Promise.all([
        WebAssembly.compile(readFileSync(requireFromHere.resolve('@jsquash/jxl/codec/enc/jxl_enc.wasm'))),
        WebAssembly.compile(readFileSync(requireFromHere.resolve('@jsquash/jxl/codec/dec/jxl_dec.wasm'))),
      ]);
      await initJxlEncode(encoder);
      await initJxlDecode(decoder);
    })();
  }
  return jxlReady;
}

export async function ensureEncodersReady(): Promise<void> {
  await ensureJxl();
  if (!sharp.format.heif.output.file || !sharp.format.webp.output.file) {
    throw new Error('This sharp build cannot encode AVIF and/or WebP; install a prebuilt sharp >= 0.33');
  }
}

/** Decode static JXL originals once per source, even on stock sharp builds.
 * A lossless RGBA PNG keeps the existing sharp rotation/crop path identical. */
export async function prepareSource(source: ImageSource): Promise<Buffer> {
  const data = typeof source === 'string' ? await readFile(source) : source;
  const jxl = (data[0] === 0xff && data[1] === 0x0a) ||
    data.subarray(0, 12).equals(Buffer.from('0000000c4a584c200d0a870a', 'hex'));
  if (!jxl) return data;
  const decoded = await decodeJxl(data);
  return sharp(Buffer.from(decoded.data), {
    raw: { width: decoded.width, height: decoded.height, channels: 4 },
  }).png({ compressionLevel: 1 }).toBuffer();
}

/**
 * Read the intrinsic dimensions from the image itself. EXIF orientation is
 * applied, so a rotated camera JPEG reports the size it is displayed at.
 */
export async function probeImage(source: ImageSource): Promise<IntrinsicSize> {
  const meta = await sharp(await prepareSource(source)).metadata();
  if (!meta.width || !meta.height) {
    throw new Error('Could not read intrinsic dimensions from image');
  }
  const rotated = (meta.orientation ?? 1) >= 5;
  const width = rotated ? meta.height : meta.width;
  const height = rotated ? meta.width : meta.height;
  return { width, height, aspectRatio: width / height };
}

export interface EncodedVariant {
  data: Buffer;
  /** Actual output pixel dimensions. */
  width: number;
  height: number;
}

/**
 * Normalise the source once: apply EXIF rotation and strip metadata, then
 * (for an art-direction layer) cut out the crop rectangle in oriented
 * coordinates. Every derivative of a layer starts from the same pixels.
 */
function oriented(source: ImageSource, crop?: CropInfo | null) {
  const pipeline = sharp(source, { failOn: 'error' }).rotate();
  if (!crop) return pipeline;
  return pipeline.extract({ left: crop.left, top: crop.top, width: crop.width, height: crop.height });
}

async function encodeJxl(
  source: ImageSource,
  width: number,
  settings: EncodeSettings['jxl'],
  crop?: CropInfo | null,
): Promise<EncodedVariant> {
  await ensureJxl();
  const { data, info } = await oriented(source, crop)
    .resize({ width, withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels !== 4) {
    throw new Error(`JXL encoder expects RGBA pixels, got ${info.channels} channels`);
  }
  // @jsquash/jxl encodes straight RGBA bytes as an ImageData-shaped object.
  const pixels = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength) as unknown as ImageData;
  const encoded = await encodeJxlDefault(
    { data: pixels, width: info.width, height: info.height } as unknown as ImageData,
    { quality: settings.quality, effort: settings.effort },
  );
  if (!encoded) throw new Error('JPEG XL encoding failed');
  return { data: Buffer.from(encoded), width: info.width, height: info.height };
}

/**
 * Encode one variant at `width` px in the requested format.
 * Widths larger than the source are clamped (never upscaled).
 */
export async function encodeVariant(
  source: ImageSource,
  format: Format,
  width: number,
  settings: EncodeSettings,
  crop?: CropInfo | null,
): Promise<EncodedVariant> {
  if (!Number.isInteger(width) || width <= 0) throw new Error(`Invalid target width: ${width}`);

  source = await prepareSource(source);
  if (format === 'jxl') return encodeJxl(source, width, settings.jxl, crop);

  if (format === 'avif') {
    const { data, info } = await oriented(source, crop)
      .resize({ width, withoutEnlargement: true })
      .avif({ quality: settings.avif.quality, effort: settings.avif.effort, chromaSubsampling: '4:2:0' })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  }

  if (format === 'webp') {
    const { data, info } = await oriented(source, crop)
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: settings.webp.quality, effort: settings.webp.effort, smartSubsample: true })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  }

  throw new Error(`Unsupported format: ${format satisfies never}`);
}

/** Decode a JXL buffer back to pixels (used by tests to verify real decodability). */
export async function decodeJxl(buffer: Buffer): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  await ensureJxl();
  const bytes = new Uint8Array(buffer);
  const decoded = await decodeJxlDefault(bytes.buffer as ArrayBuffer);
  return { data: decoded.data, width: decoded.width, height: decoded.height };
}

export function validateEncodingSettings(settings: EncodeSettings): void {
  const ranges: Record<Format, { quality: [number, number]; effort: [number, number] }> = {
    jxl: { quality: [0, 100], effort: [1, 9] },
    avif: { quality: [0, 100], effort: [0, 9] },
    webp: { quality: [0, 100], effort: [0, 6] },
  };
  for (const format of Object.keys(ranges) as Format[]) {
    const s = settings[format];
    const r = ranges[format];
    const check = (name: string, value: number, [min, max]: [number, number]) => {
      if (!Number.isFinite(value) || value < min || value > max) {
        throw new Error(`Invalid encoding.${format}.${name}: ${value} (expected ${min}–${max})`);
      }
    };
    check('quality', s.quality, r.quality);
    check('effort', s.effort, r.effort);
  }
}

/** Tiny data-URI images the demo page loads to detect what the browser decodes. */
export async function buildSupportProbes(settings: EncodeSettings): Promise<Record<Format, string>> {
  // 2×2 RGBA PNG: four distinct colours, so the probes are real images.
  const png = await sharp(
    Buffer.from([255, 80, 40, 255, 40, 160, 255, 255, 250, 210, 60, 255, 30, 40, 80, 255]),
    { raw: { width: 2, height: 2, channels: 4 } },
  )
    .png()
    .toBuffer();

  const out = {} as Record<Format, string>;
  for (const format of ['jxl', 'avif', 'webp'] as const) {
    if (format === 'jxl') await ensureJxl();
    const { data } = await encodeVariant(png, format, 2, settings);
    out[format] = `data:${MIME_TYPES[format]};base64,${data.toString('base64')}`;
  }
  return out;
}
