/**
 * Image-derived responsive breakpoints.
 *
 * The idea
 * --------
 * A responsive image should be encoded at the widths it will *actually* be
 * displayed at. Those widths are a property of the image itself and its slot:
 *
 *   contentWidth(v) = min(v - 2·gutter(v), containerMax)
 *   fluid(v)        = fixedWidth
 *                   | (contentWidth(v) - gap) × fraction - inset
 *   rendered(v)     = max(coverHeight × aspectRatio, min(fluid(v), slotCap))
 *   slotCap         = min(maxWidth, maxHeight × aspectRatio, largest fluid width)
 *
 * `aspectRatio` and the intrinsic pixel size come from decoding the source
 * image (per art-direction layer, after cropping). The only site-level inputs
 * are the page gutters, the container width and the viewport range. Everything
 * else — in particular where along the viewport axis the image stops growing —
 * is derived per image.
 *
 * The steps
 * ---------
 * 1. Boundaries: the edges of the layer's viewport range, every gutter change,
 *    and every viewport where this image reaches its slot cap ("image
 *    breakpoint", e.g. a 2:3 portrait capped at 720px tall stops growing at
 *    480 + 2×gutter CSS px).
 * 2. Between two boundaries the rendered width is one simple formula:
 *    either a fluid `calc(...vw - ...px)` line or a constant.
 * 3. Candidate widths: evaluate the rendered CSS width at every boundary from
 *    both sides (a gutter jump changes the width instantaneously), multiply by
 *    each planned DPR, round up, and clamp to the intrinsic width so we never
 *    upscale.
 * 4. Collapse near-duplicates (within `tolerance`), keeping the larger one.
 * 5. Emit the `sizes` attribute straight from the same intervals, so the
 *    browser's selection and our ladder describe identical geometry. This is
 *    asserted by simulation before a plan is returned.
 */

import type {
  Breakpoint,
  GutterRule,
  ImagePlan,
  IntrinsicSize,
  LayoutConfig,
  PlanInterval,
  Slot,
} from './types.ts';

const EPSILON = 1e-6;

/** Round up to 2 decimals. Used so reported sizes/conditions never under-state. */
function roundUp2(n: number): number {
  return Math.ceil((n - 1e-7) * 100) / 100;
}

/** Format a number with at most 2 decimals, no trailing zeros. */
function num(n: number): string {
  return String(Math.round(n * 100) / 100);
}

function length(n: number): string {
  return `${num(n)}px`;
}

/** Higher precision for coefficients inside calc(), so rounding never understates. */
function precise(n: number): string {
  return String(Number(n.toFixed(6)));
}

export function normalizeLayout(layout: LayoutConfig): LayoutConfig {
  const fail = (message: string): never => {
    throw new Error(`Invalid layout: ${message}`);
  };

  if (!(layout.minViewport > 0)) fail('minViewport must be > 0');
  if (!(layout.maxViewport > layout.minViewport)) fail('maxViewport must be greater than minViewport');
  if (!(layout.containerMax > 0)) fail('containerMax must be > 0');
  if (!Array.isArray(layout.densities) || layout.densities.length === 0) fail('densities must not be empty');
  for (const d of layout.densities) {
    if (!(Number.isFinite(d) && d > 0)) fail(`density ${d} must be a positive number`);
  }
  if (!(layout.tolerance >= 0 && layout.tolerance < 1)) fail('tolerance must be in [0, 1)');
  if (!Array.isArray(layout.gutters) || layout.gutters.length === 0) fail('gutters must not be empty');

  const gutters = [...layout.gutters].sort((a, b) => a.minWidth - b.minWidth);
  for (let i = 0; i < gutters.length; i++) {
    const g = gutters[i];
    if (!(Number.isFinite(g.minWidth) && g.minWidth >= 0)) fail(`gutter minWidth ${g.minWidth} is invalid`);
    if (!(Number.isFinite(g.px) && g.px >= 0)) fail(`gutter px ${g.px} is invalid`);
    if (i > 0 && g.minWidth === gutters[i - 1].minWidth) fail(`duplicate gutter minWidth ${g.minWidth}`);
  }
  if (gutters[0].minWidth > layout.minViewport) {
    fail(`gutters must start at or before minViewport (${layout.minViewport}px)`);
  }

  const normalized: LayoutConfig = {
    ...layout,
    densities: [...new Set(layout.densities)].sort((a, b) => a - b),
    gutters,
  };

  // The layout must leave room for an image at the narrowest viewport.
  const narrowest = layout.minViewport - 2 * gutterAt(normalized, layout.minViewport);
  if (!(narrowest > 0)) fail('gutters leave no room for content at minViewport');

  return normalized;
}

/** Gutter (px per side) active at viewport width `v`. */
export function gutterAt(layout: LayoutConfig, v: number): number {
  let px = layout.gutters[0].px;
  for (const rule of layout.gutters) {
    if (v >= rule.minWidth - EPSILON) px = rule.px;
  }
  return px;
}

export function validateSlot(slot: Slot): void {
  const positive = (name: string, value: number | undefined) => {
    if (value !== undefined && !(Number.isFinite(value) && value > 0)) {
      throw new Error(`Invalid slot: ${name} must be a positive number`);
    }
  };
  positive('maxWidth', slot.maxWidth);
  positive('maxHeight', slot.maxHeight);
  positive('fixedWidth', slot.fixedWidth);
  positive('coverHeight', slot.coverHeight);
  if (slot.fraction !== undefined && !(Number.isFinite(slot.fraction) && slot.fraction > 0 && slot.fraction <= 1)) {
    throw new Error('Invalid slot: fraction must be in (0, 1]');
  }
  for (const name of ['gap', 'inset'] as const) {
    const value = slot[name];
    if (value !== undefined && !(Number.isFinite(value) && value >= 0)) {
      throw new Error(`Invalid slot: ${name} must be a non-negative number`);
    }
  }
}

/** Content column width at viewport `v` (before any slot constraints). */
export function contentWidth(layout: LayoutConfig, v: number): number {
  const effective = Math.min(Math.max(v, 0), layout.maxViewport);
  return Math.max(0, Math.min(effective - 2 * gutterAt(layout, effective), layout.containerMax));
}

/** Width the slot asks for at viewport `v`, before the slot's caps. */
export function fluidWidth(layout: LayoutConfig, slot: Slot, v: number): number {
  if (slot.fixedWidth !== undefined) return slot.fixedWidth;
  const fraction = slot.fraction ?? 1;
  const gap = slot.gap ?? 0;
  const inset = slot.inset ?? 0;
  return Math.max(0, (contentWidth(layout, v) - gap) * fraction - inset);
}

/** Largest fluid width across the designed viewport range. */
export function maxFluidWidth(layout: LayoutConfig, slot: Slot): number {
  if (slot.fixedWidth !== undefined) return slot.fixedWidth;
  let max = fluidWidth(layout, slot, layout.minViewport);
  for (const rule of layout.gutters) {
    for (const v of [rule.minWidth, rule.minWidth - 1e-4]) {
      if (v >= layout.minViewport && v <= layout.maxViewport) {
        max = Math.max(max, fluidWidth(layout, slot, v));
      }
    }
  }
  return Math.max(max, fluidWidth(layout, slot, layout.maxViewport));
}

/**
 * The largest CSS width the image can be rendered at, given the slot and the
 * image's aspect ratio. This single number is what turns an image's shape into
 * its own breakpoint: the viewport at which the fluid width reaches it.
 */
export function slotCap(slot: Slot, aspectRatio: number, layout: LayoutConfig): number {
  const limits = [
    slot.maxWidth,
    slot.fixedWidth,
    slot.maxHeight !== undefined ? slot.maxHeight * aspectRatio : undefined,
    maxFluidWidth(layout, slot),
  ].filter((n): n is number => n !== undefined);
  return Math.min(...limits);
}

/** Rendered CSS width of an image capped at `cap` at viewport `v`. */
export function renderedCssWidth(layout: LayoutConfig, cap: number, v: number): number {
  return Math.min(contentWidth(layout, v), cap);
}

/** Rendered CSS width for a full slot description and image aspect ratio. */
export function renderedSlotWidth(layout: LayoutConfig, slot: Slot, aspectRatio: number, v: number): number {
  const box = Math.min(fluidWidth(layout, slot, v), slotCap(slot, aspectRatio, layout));
  // A wide crop in a tall box scales to its height, then CSS clips the sides.
  return Math.max(box, (slot.coverHeight ?? 0) * aspectRatio);
}

/** CSS expression for the fluid part of a slot within a constant-gutter interval. */
function fluidCss(slot: Slot, gutter: number): string {
  const fraction = slot.fraction ?? 1;
  const gap = slot.gap ?? 0;
  const inset = slot.inset ?? 0;
  const vw = fraction * 100;
  const offset = (2 * gutter + gap) * fraction + inset;
  return `calc(${precise(vw)}vw - ${precise(offset)}px)`;
}

export interface PlanOptions {
  /** Explicit widths to encode instead of the derived ladder (still never upscales). */
  widths?: number[];
  /** Viewport width where this layer starts applying (inclusive). Default 0. */
  from?: number;
  /** Viewport width where this layer stops applying (exclusive). Default Infinity. */
  to?: number;
}

export function normalizeWidths(widths: number[], naturalWidth: number): number[] {
  if (!Array.isArray(widths) || widths.length === 0) {
    throw new Error('Explicit widths must be a non-empty array');
  }
  const out = new Set<number>();
  for (const w of widths) {
    if (!Number.isInteger(w) || w <= 0) {
      throw new Error(`Explicit width ${w} must be a positive integer`);
    }
    out.add(Math.min(w, naturalWidth));
  }
  return [...out].sort((a, b) => a - b);
}

function widthsFromSamples(cssSamples: number[], densities: number[], naturalWidth: number, tolerance: number): number[] {
  const candidates: number[] = [];
  for (const cssWidth of cssSamples) {
    for (const density of densities) {
      const needed = Math.max(1, Math.ceil(cssWidth * density - 1e-7));
      candidates.push(Math.min(needed, naturalWidth));
    }
  }
  candidates.sort((a, b) => a - b);
  const widths: number[] = [];
  for (const w of candidates) {
    const last = widths[widths.length - 1];
    if (last !== undefined && w / last < 1 + tolerance) {
      // Near-duplicate: keep the larger width so we never under-serve.
      widths[widths.length - 1] = w;
    } else {
      widths.push(w);
    }
  }
  return widths;
}

export function planImage(
  intrinsicInput: IntrinsicSize,
  layoutInput: LayoutConfig,
  slotInput: Slot = {},
  options: PlanOptions = {},
): ImagePlan {
  const layout = normalizeLayout(layoutInput);
  validateSlot(slotInput);

  const naturalWidth = intrinsicInput.width;
  const naturalHeight = intrinsicInput.height;
  if (!(Number.isInteger(naturalWidth) && naturalWidth > 0 && Number.isInteger(naturalHeight) && naturalHeight > 0)) {
    throw new Error(`Invalid intrinsic size ${naturalWidth}×${naturalHeight}`);
  }
  const aspectRatio = naturalWidth / naturalHeight;
  const intrinsic: IntrinsicSize = { width: naturalWidth, height: naturalHeight, aspectRatio };
  const floor = (slotInput.coverHeight ?? 0) * aspectRatio;
  const cap = slotCap(slotInput, aspectRatio, layout);

  const groupFrom = options.from ?? 0;
  const groupTo = options.to ?? Infinity;
  if (!(Number.isFinite(groupFrom) && groupFrom >= 0)) throw new Error(`Invalid plan from: ${groupFrom}`);
  if (!(groupTo > groupFrom)) throw new Error(`Invalid plan range [${groupFrom}, ${groupTo})`);
  const range = { from: groupFrom, to: Number.isFinite(groupTo) ? groupTo : null };

  const { minViewport, maxViewport, gutters } = layout;
  const a = Math.max(groupFrom, minViewport);
  const b = Math.min(groupTo, maxViewport);

  /* ---- 0. A layer that never applies inside the designed range -------- */
  if (!(b > a + EPSILON)) {
    const sampleV =
      groupFrom >= maxViewport ? maxViewport : Math.max(1, Math.min(groupTo - 1, minViewport));
    const rendered = Math.max(1, renderedSlotWidth(layout, slotInput, aspectRatio, sampleV));
    const widths =
      options.widths !== undefined
        ? normalizeWidths(options.widths, naturalWidth)
        : widthsFromSamples([rendered], layout.densities, naturalWidth, layout.tolerance);
    return {
      derivedFrom: options.widths !== undefined ? 'explicit' : 'image',
      intrinsic,
      slotCap: Math.max(floor, cap),
      range,
      breakpoints: [],
      intervals: [],
      widths,
      sizes: length(roundUp2(rendered)),
    };
  }

  /* ---- 1. Boundaries ------------------------------------------------ */
  const boundaryKinds = new Map<number, Breakpoint['kind']>();
  const addBoundary = (viewport: number, kind: Breakpoint['kind']) => {
    if (!boundaryKinds.has(viewport)) boundaryKinds.set(viewport, kind);
  };
  addBoundary(a, 'viewport');
  addBoundary(b, 'viewport');
  for (const rule of gutters) {
    if (rule.minWidth > a && rule.minWidth < b) addBoundary(rule.minWidth, 'gutter');
  }

  // Where does this image reach its slot cap inside an interval of constant gutter?
  //   (v - 2·gutter - gap) × fraction - inset = cap
  //   v = (cap + inset) / fraction + 2·gutter + gap
  if (slotInput.fixedWidth === undefined) {
    const fraction = slotInput.fraction ?? 1;
    const gap = slotInput.gap ?? 0;
    const inset = slotInput.inset ?? 0;
    for (let i = 0; i < gutters.length; i++) {
      const intervalStart = Math.max(gutters[i].minWidth, minViewport, a);
      const intervalEnd = Math.min(gutters[i + 1]?.minWidth ?? Infinity, maxViewport, b);
      if (intervalEnd <= intervalStart + EPSILON) continue;
      for (const limit of floor > 0 && floor < cap ? [floor, cap] : [cap]) {
        const crossing = (limit + inset) / fraction + 2 * gutters[i].px + gap;
        const boundary = Number(precise(crossing));
        if (boundary > intervalStart && boundary < intervalEnd) addBoundary(boundary, 'image');
      }
    }
  }

  const points = [...boundaryKinds.keys()].sort((x, y) => x - y);
  const breakpoints: Breakpoint[] = points.map((viewport) => ({
    viewport,
    kind: boundaryKinds.get(viewport) ?? 'viewport',
  }));

  /* ---- 2. Intervals & their formulas -------------------------------- */
  const intervals: PlanInterval[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const from = points[i];
    const to = points[i + 1];
    const mid = (from + to) / 2;
    const gutter = gutterAt(layout, mid);
    const raw = fluidWidth(layout, slotInput, mid);
    const capped = raw >= cap - EPSILON || raw <= floor || floor >= cap;
    intervals.push({
      from,
      to,
      gutter,
      capped,
      cssWidth: capped ? length(roundUp2(Math.max(floor, Math.min(raw, cap)))) : fluidCss(slotInput, gutter),
    });
  }

  /* ---- 3. sizes from runs of identical formulas --------------------- */
  const runs: Array<{ start: number; cssWidth: string }> = [];
  for (const interval of intervals) {
    if (runs.length > 0 && runs[runs.length - 1].cssWidth === interval.cssWidth) continue;
    runs.push({ start: interval.from, cssWidth: interval.cssWidth });
  }
  const sizes = runs
    .map((run, i) => (i === 0 ? run.cssWidth : `(min-width: ${precise(run.start)}px) ${run.cssWidth}`))
    .reverse()
    .join(', ');

  /* ---- 4. Candidate widths ------------------------------------------ */
  const cssSamples: number[] = [];
  const endIncluded = groupTo > maxViewport; // the designed range ends inside this layer
  for (const point of points) {
    // Right-hand side of the boundary (new gutter, if one starts here).
    if (point < b - EPSILON || (Math.abs(point - b) <= EPSILON && endIncluded)) {
      cssSamples.push(Math.max(1, renderedSlotWidth(layout, slotInput, aspectRatio, point)));
    }
    // Left-hand side of the boundary (previous gutter), within this layer.
    if (point > a + EPSILON) {
      cssSamples.push(Math.max(1, renderedSlotWidth(layout, slotInput, aspectRatio, point - 1e-4)));
    }
  }

  let widths: number[];
  let derivedFrom: ImagePlan['derivedFrom'];
  if (options.widths !== undefined) {
    widths = normalizeWidths(options.widths, naturalWidth);
    derivedFrom = 'explicit';
  } else {
    widths = widthsFromSamples(cssSamples, layout.densities, naturalWidth, layout.tolerance);
    derivedFrom = 'image';
  }

  const plan: ImagePlan = {
    derivedFrom,
    intrinsic,
    slotCap: Math.max(floor, cap),
    range,
    breakpoints,
    intervals,
    widths,
    sizes,
  };

  assertSizesMatchPlan(plan, layout, slotInput, aspectRatio, a, b, endIncluded);
  return plan;
}

/* ------------------------------------------------------------------ */
/* sizes evaluation & self-check                                       */
/* ------------------------------------------------------------------ */

/** Evaluate a `sizes` attribute produced by this module at a viewport width. */
export function evaluateSizes(sizes: string, viewport: number): number {
  const entries = sizes.split(/,\s*/);
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const isLast = i === entries.length - 1;
    let expression = entry;
    if (!isLast) {
      const match = /^\(min-width:\s*([\d.]+)px\)\s+(.+)$/.exec(entry);
      if (!match) throw new Error(`Unsupported sizes entry: ${entry}`);
      if (viewport < Number(match[1])) continue;
      expression = match[2];
    }
    const constant = /^([\d.]+)px$/.exec(expression);
    if (constant) return Number(constant[1]);
    const fluid = /^calc\(([\d.]+)vw\s*-\s*([\d.]+)px\)$/.exec(expression);
    if (fluid) return (viewport * Number(fluid[1])) / 100 - Number(fluid[2]);
    throw new Error(`Unsupported sizes expression: ${expression}`);
  }
  throw new Error('sizes attribute has no default entry');
}

/**
 * Simulate the browser's sizing across the layer's viewport range. Guarantees
 * that the `sizes` we ship never under-states the real rendered width (which
 * would make the browser choose too small an image) beyond sub-pixel rounding.
 */
function assertSizesMatchPlan(
  plan: ImagePlan,
  layout: LayoutConfig,
  slot: Slot,
  aspectRatio: number,
  a: number,
  b: number,
  endIncluded: boolean,
): void {
  const probes = new Set<number>();
  const upper = endIncluded ? b : b - 1e-3;
  for (let v = Math.ceil(a); v <= Math.floor(upper); v++) probes.add(v);
  for (const bp of plan.breakpoints) {
    for (const delta of [-0.001, 0, 0.001]) {
      const v = bp.viewport + delta;
      if (v >= a && v <= upper) probes.add(v);
    }
  }
  for (const v of probes) {
    const expected = renderedSlotWidth(layout, slot, aspectRatio, v);
    const reported = evaluateSizes(plan.sizes, v);
    // `sizes` may round up by at most ~0.011px, never down.
    if (reported < expected - 0.001 || reported > expected + 0.02) {
      throw new Error(
        `sizes mismatch at ${num(v)}px: sizes reports ${num(reported)}px, layout renders ${num(expected)}px ` +
          `(sizes: ${plan.sizes})`,
      );
    }
  }
}

/* ------------------------------------------------------------------ */
/* Layout contract → CSS (keeps the page and the plan in lock-step)    */
/* ------------------------------------------------------------------ */

/**
 * CSS custom properties and media queries that implement the fluid part of
 * `LayoutConfig` in the browser. Pages include this verbatim, so the
 * stylesheet and the `sizes` attributes come from one source of truth. Slots
 * with `fraction`, `gap`, `inset` or `fixedWidth` mirror the same numbers in
 * their component CSS.
 */
export function layoutCss(layout: LayoutConfig): string {
  const l = normalizeLayout(layout);
  const lines: string[] = [':root {', `  --page-max: ${l.containerMax}px;`];
  const base = l.gutters[0];
  lines.push(`  --page-gutter: ${base.px}px;`, '}');
  for (const rule of l.gutters.slice(1)) {
    lines.push(`@media (min-width: ${num(rule.minWidth)}px) {`, `  :root {`, `    --page-gutter: ${rule.px}px;`, '  }', '}');
  }
  return lines.join('\n');
}

export type { GutterRule };
