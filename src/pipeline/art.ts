/**
 * Art direction: per-breakpoint crops and layout slots.
 *
 * An image can describe several layers, each covering a viewport range. A
 * layer may crop the source to a different aspect ratio (around a focal
 * point) and/or use a different slot. Each layer is planned independently:
 * its cropped dimensions feed the same image-derived breakpoint algorithm as
 * an uncropped image, and the browser chooses the layer through the `<source
 * media>` attribute.
 */

import { validateSlot } from './breakpoints.ts';
import type { ArtDirection, CropFocus, CropInfo, Slot } from './types.ts';

export interface ResolvedArtDirection {
  /** Viewport width where this layer starts applying (inclusive). */
  from: number;
  /** Viewport width where it stops applying (exclusive); null = no upper bound. */
  to: number | null;
  aspect?: number;
  focus: Required<CropFocus>;
  slot?: Slot;
  widths?: number[];
}

function num(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/**
 * Media query for a group that is active below `to`. `<source>` elements are
 * evaluated in order, so every layer except the last only needs an upper
 * bound: the first matching layer wins and the last layer (no media) catches
 * everything else. Using `to - 1` mirrors the integer `max-width` conditions
 * in site CSS exactly, including at fractional (zoomed) viewport widths.
 */
export function mediaQueryFor(to: number | null): string | null {
  if (to === null) return null;
  return `(max-width: ${num(Math.max(0, to - 1))}px)`;
}

export function normalizeArtDirection(input?: ArtDirection[]): ResolvedArtDirection[] {
  if (input === undefined) return [{ from: 0, to: null, focus: { x: 0.5, y: 0.5 } }];
  if (!Array.isArray(input) || input.length === 0) {
    throw new Error('artDirection must be a non-empty array when provided');
  }

  const layers: ResolvedArtDirection[] = [];
  let previousFrom = -Infinity;
  for (let i = 0; i < input.length; i++) {
    const layer = input[i];
    const from = i === 0 ? (layer.from ?? 0) : layer.from;
    if (from === undefined) throw new Error(`artDirection[${i}].from is required (only the first layer defaults to 0)`);
    if (!Number.isInteger(from) || from < 0) {
      throw new Error(`artDirection[${i}].from must be a non-negative integer, got ${from}`);
    }
    if (i === 0 && from !== 0) throw new Error(`artDirection[0].from must be 0 (got ${from})`);
    if (from <= previousFrom) {
      throw new Error(`artDirection must be ordered by strictly ascending from (layer ${i} starts at ${from})`);
    }
    if (from === previousFrom) throw new Error(`Duplicate artDirection from ${from}`);

    if (layer.aspect !== undefined) {
      if (!(Number.isFinite(layer.aspect) && layer.aspect > 0)) {
        throw new Error(`artDirection[${i}].aspect must be a positive number, got ${layer.aspect}`);
      }
    }
    const fx = layer.focus?.x ?? 0.5;
    const fy = layer.focus?.y ?? 0.5;
    if (!(Number.isFinite(fx) && fx >= 0 && fx <= 1) || !(Number.isFinite(fy) && fy >= 0 && fy <= 1)) {
      throw new Error(`artDirection[${i}].focus coordinates must be within 0..1`);
    }
    if (layer.slot !== undefined) {
      try {
        validateSlot(layer.slot);
      } catch (error) {
        throw new Error(`artDirection[${i}]: ${(error as Error).message}`);
      }
    }
    if (layer.widths !== undefined && (!Array.isArray(layer.widths) || layer.widths.length === 0)) {
      throw new Error(`artDirection[${i}].widths must be a non-empty array when provided`);
    }

    layers.push({
      from,
      to: null,
      focus: { x: fx, y: fy },
      ...(layer.aspect !== undefined ? { aspect: layer.aspect } : {}),
      ...(layer.slot !== undefined ? { slot: layer.slot } : {}),
      ...(layer.widths !== undefined ? { widths: layer.widths } : {}),
    });
    previousFrom = from;
  }

  for (let i = 0; i < layers.length - 1; i++) layers[i].to = layers[i + 1].from;
  return layers;
}

/**
 * The largest crop of a `width`×`height` source with the requested aspect
 * ratio, positioned around `focus` (0..1 on each axis). Returns null when no
 * crop is requested or the source already has that aspect ratio.
 */
export function cropRect(
  width: number,
  height: number,
  aspect?: number,
  focus: CropFocus = {},
): CropInfo | null {
  if (aspect === undefined) return null;
  if (!(Number.isFinite(aspect) && aspect > 0)) throw new Error(`Invalid crop aspect ${aspect}`);
  const sourceAspect = width / height;
  if (Math.abs(sourceAspect - aspect) < 1e-9) return null;

  let cropW: number;
  let cropH: number;
  if (sourceAspect > aspect) {
    // Source is wider than the target: keep full height, trim the sides.
    cropH = height;
    cropW = Math.max(1, Math.min(width, Math.round(height * aspect)));
  } else {
    // Source is taller than the target: keep full width, trim top/bottom.
    cropW = width;
    cropH = Math.max(1, Math.min(height, Math.round(width / aspect)));
  }

  const fx = Math.min(1, Math.max(0, focus.x ?? 0.5));
  const fy = Math.min(1, Math.max(0, focus.y ?? 0.5));
  const left = Math.min(width - cropW, Math.max(0, Math.round((width - cropW) * fx)));
  const top = Math.min(height - cropH, Math.max(0, Math.round((height - cropH) * fy)));

  return { aspect, left, top, width: cropW, height: cropH };
}

/** Stable key describing a crop, folded into variant signatures. */
export function cropKey(crop: CropInfo | null): string {
  return crop ? `${crop.left},${crop.top},${crop.width},${crop.height}@${crop.aspect}` : '';
}

/** Slot equality ignoring key order, used by tests and validation helpers. */
export function slotsEqual(a: Slot, b: Slot): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Slot>;
  for (const key of keys) if (a[key] !== b[key]) return false;
  return true;
}
