/**
 * Shared types for the image pipeline.
 *
 * Format order is deliberate and load-bearing: JXL is offered first, then AVIF,
 * then WebP. The same order is used when emitting <source> elements so that a
 * browser always takes the first format it can decode.
 */

export const FORMATS = ['jxl', 'avif', 'webp'] as const;
export type Format = (typeof FORMATS)[number];

export const MIME_TYPES: Record<Format, string> = {
  jxl: 'image/jxl',
  avif: 'image/avif',
  webp: 'image/webp',
};

export const FORMAT_LABELS: Record<Format, string> = {
  jxl: 'JPEG XL',
  avif: 'AVIF',
  webp: 'WebP',
};

/** Bump when encoding behaviour changes so cached variants are invalidated. */
export const PIPELINE_VERSION = '1.1.0';

export interface GutterRule {
  /** Viewport width (CSS px) at which this gutter starts applying. */
  minWidth: number;
  /** Space on each side of the page container (CSS px). */
  px: number;
}

export interface LayoutConfig {
  /** Narrowest viewport the design targets. */
  minViewport: number;
  /** Widest viewport the design targets; larger screens reuse this size. */
  maxViewport: number;
  /** Maximum width of the page content column (CSS px), excluding gutters. */
  containerMax: number;
  /** Page gutters. Their `minWidth` values are the site's layout breakpoints. */
  gutters: GutterRule[];
  /**
   * Device pixel ratios to plan candidates for. 1, 1.5 and 2 cover the vast
   * majority of displays without bloating the ladder; 3x phones can select
   * from the same set, up to the largest generated width.
   */
  densities: number[];
  /** Candidates closer together than this fraction collapse into the larger one. */
  tolerance: number;
}

export interface Slot {
  /** CSS px cap on the rendered width (e.g. a narrow column). */
  maxWidth?: number;
  /** CSS px cap on the rendered height (the image's aspect ratio then caps width). */
  maxHeight?: number;
  /**
   * CSS px width that does not depend on the viewport (e.g. a fixed-size
   * thumbnail). When set, `fraction`, `gap` and `inset` are ignored.
   */
  fixedWidth?: number;
  /** Fixed CSS height for object-fit:cover. Include clipped pixels in the resolution target. */
  coverHeight?: number;
  /**
   * Share of the available content width the image occupies (default 1).
   * A half-width column is `0.5`; a `1.05fr 1fr` grid's image column is
   * `1 / 2.05`.
   */
  fraction?: number;
  /** CSS px gap subtracted from the content width before `fraction` (default 0). */
  gap?: number;
  /** CSS px subtracted after `fraction` (e.g. a frame border; default 0). */
  inset?: number;
}

/** Focal point for a crop, in 0..1 source coordinates (default centred). */
export interface CropFocus {
  x?: number;
  y?: number;
}

/**
 * One art-direction layer: a viewport range with its own crop and/or slot.
 * Layers must partition the viewport axis; list them in ascending `from`
 * order. The first layer's `from` defaults to 0 (or may be omitted); later
 * layers need an explicit `from`. Each layer ends where the next begins; the
 * last layer has no upper bound.
 */
export interface ArtDirection {
  /** Viewport width (CSS px) at which this layer starts. */
  from?: number;
  /** Crop aspect ratio (width / height). Omit to keep the source aspect. */
  aspect?: number;
  /** Focal point for a crop (0..1 coordinates). Default centre. */
  focus?: CropFocus;
  /** Slot for this layer. Replaces the image's top-level slot when present. */
  slot?: Slot;
  /** Explicit widths for this layer only (overrides derived widths). */
  widths?: number[];
}

export interface ImageDefinition {
  /** Unique, URL-safe id. Used for the output folder and the manifest key. */
  id: string;
  /** Source file, relative to `sourceDir`. */
  file: string;
  /** How the image is displayed in the layout. Omit for a full-container image. */
  slot?: Slot;
  /**
   * Explicit widths (in px) to encode instead of deriving them from the image
   * and its slot. Widths above the intrinsic width are clamped; order and
   * duplicates are normalised. Prefer per-art-direction `widths` when using
   * art direction.
   */
  widths?: number[];
  /**
   * Per-breakpoint crops and slots. When present, each layer is emitted as
   * its own `<source>` group (with a media condition) in the `<picture>`.
   */
  artDirection?: ArtDirection[];
}

export interface EncodeSettings {
  jxl: { quality: number; effort: number };
  avif: { quality: number; effort: number };
  webp: { quality: number; effort: number };
}

export interface SiteConfig {
  /** Add an intermediate width when a wide gap also costs this many bytes. */
  byteStep?: number;
  layout: LayoutConfig;
  encoding: EncodeSettings;
  /** Directory containing source images, relative to the project root. */
  sourceDir: string;
  /** Output directory the pipeline owns (wiped of stale variants), relative to root. */
  outDir: string;
  /** URL prefix that `outDir` is served from. */
  publicPath: string;
  /** Where the generated manifest is written, relative to root. */
  manifestPath: string;
  images: ImageDefinition[];
  /**
   * Extra directories (relative to root) monitored in watch mode, e.g. a
   * folder of auto-discovered source images. Image files added, changed or
   * removed under these directories trigger a rebuild.
   */
  watchDirs?: string[];
}

export const DEFAULT_LAYOUT: LayoutConfig = {
  minViewport: 320,
  maxViewport: 1920,
  containerMax: 1120,
  gutters: [
    { minWidth: 0, px: 16 },
    { minWidth: 640, px: 24 },
    { minWidth: 960, px: 32 },
    { minWidth: 1280, px: 40 },
  ],
  densities: [1, 1.5, 2],
  tolerance: 0.04,
};

export const DEFAULT_ENCODING: EncodeSettings = {
  jxl: { quality: 80, effort: 5 },
  avif: { quality: 60, effort: 5 },
  webp: { quality: 82, effort: 5 },
};

/** Identity helper that gives `ladder.config.ts` full type checking. */
export function defineSite(config: SiteConfig): SiteConfig {
  return config;
}

/* ------------------------------------------------------------------ */
/* Manifest                                                            */
/* ------------------------------------------------------------------ */

export interface IntrinsicSize {
  width: number;
  height: number;
  aspectRatio: number;
}

export type BreakpointKind = 'viewport' | 'gutter' | 'image';

export interface Breakpoint {
  /** Viewport width in CSS px at which the image's plan changes. */
  viewport: number;
  /**
   * `gutter` – the site's page gutters change here (a site layout breakpoint).
   * `image`  – the image itself stops (or starts) growing here because its
   *            aspect ratio × the slot's height/width cap has been reached.
   * `viewport` – edge of the designed viewport range.
   */
  kind: BreakpointKind;
}

export interface PlanInterval {
  /** Viewport range [from, to) in CSS px over which one formula applies. */
  from: number;
  to: number;
  /** Page gutter active in this range (CSS px per side). */
  gutter: number;
  /** True when the slot cap, not the viewport, decides the rendered width. */
  capped: boolean;
  /** Rendered CSS width as a CSS length expression. */
  cssWidth: string;
}

export interface ImagePlan {
  derivedFrom: 'image' | 'explicit';
  intrinsic: IntrinsicSize;
  /** Effective maximum rendered width in CSS px over the plan's viewport range. */
  slotCap: number;
  /** Viewport range [from, to) this plan covers; `to: null` means no upper bound. */
  range: { from: number; to: number | null };
  breakpoints: Breakpoint[];
  intervals: PlanInterval[];
  /** Encoded widths in ascending order. Never exceeds the intrinsic width. */
  widths: number[];
  /** Exact `sizes` attribute matching `intervals`. */
  sizes: string;
}

export interface FormatEntry {
  mime: string;
  srcset: string;
  /** URL used for the <img> element's `src` attribute (WebP). */
  fallback: string;
  /** Encoded bytes keyed by width. */
  bytes: Record<string, number>;
}

/** Source-pixel rectangle a crop keeps. `aspect` is the requested ratio. */
export interface CropInfo {
  aspect: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * One responsive `<source>` group of a picture: the media condition under
 * which it applies, the crop, the exact `sizes` and the per-format srcsets.
 */
export interface PictureGroup {
  /** Viewport range [from, to) in CSS px; `to: null` means no upper bound. */
  from: number;
  to: number | null;
  /** Media query for the `<source media>` attributes; null for the default group. */
  media: string | null;
  /** Viewport range this group's plan was derived for. */
  range: { from: number; to: number | null };
  /** Crop applied to the source, or null when the full source is used. */
  crop: CropInfo | null;
  /** Intrinsic size of the cropped image that is actually encoded. */
  intrinsic: IntrinsicSize;
  slot: Slot;
  plan: ImagePlan;
  widths: number[];
  sizes: string;
  formats: Record<Format, FormatEntry>;
}

export interface ImageEntry {
  id: string;
  /** Source file path relative to the project root. */
  source: string;
  /** Original (uncropped) source dimensions. */
  intrinsic: IntrinsicSize;
  slot: Slot;
  /** The default (last, unconditional) art-direction group, mirrored for convenience. */
  plan: ImagePlan;
  widths: number[];
  sizes: string;
  /** Keyed in priority order: jxl, avif, webp. Mirrors the default group. */
  formats: Record<Format, FormatEntry>;
  /**
   * Art-direction groups in ascending viewport order. A plain image has a
   * single group with `from: 0`, `to: null`, `media: null` and no crop.
   */
  artDirection: PictureGroup[];
}

export interface ResponsiveManifest {
  version: 1;
  generator: string;
  /** URL prefix the generated files are served from (e.g. `/images`). */
  publicPath: string;
  layout: LayoutConfig;
  encoding: EncodeSettings;
  formats: Record<Format, { mime: string; label: string }>;
  /** Tiny data-URI images used by the demo page to probe browser support. */
  probes: Record<Format, string>;
  images: Record<string, ImageEntry>;
  stats: {
    images: number;
    variants: number;
    bytes: Record<Format, number>;
  };
}
