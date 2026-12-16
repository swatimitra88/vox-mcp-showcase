import {z} from 'zod';

// Animated map cues (components/MapLayer.tsx). A cue's atSec is absolute (seconds from the start of
// the video); every time INSIDE a cue (route draws, pins, callouts...) is relative to the cue's start.
// Pixel sizes (sizes, dx/dy offsets, dash lengths) are px at a 1080 px short side and scale with the
// frame. Colours are any CSS colour; the accent defaults to the theme's.

/** [longitude, latitude] in degrees */
export type LonLat = [number, number];

/** Where the camera looks: centre point, and how many degrees of longitude fit across the frame width. */
export type MapCamera = {lon: number; lat: number; span: number};

export type MapBounds = {lonMin: number; lonMax: number; latMin: number; latMax: number};

/**
 * An equirectangular raster and its geographic bounds (same degrees-per-pixel on both axes).
 * `detail` is a sharper crop of the SAME raster laid over the base where it covers, edges feathered,
 * so a close-up is not the base magnified. Keep the same basemap on every cue of a chained map so a
 * join never swaps rasters.
 */
export type MapBasemap = {
  src: string;
  bounds: MapBounds;
  /** CSS filter on the raster (default: slightly desaturated and darkened) */
  filter?: string;
  detail?: {src: string; bounds: MapBounds};
};

export type MapTraveller = {
  /** 'camel' | 'dromedary' | 'bactrian' | 'ship' (or the emoji 🐪 🐫 ⛵) draw a flat silhouette; anything else is drawn as text */
  icon: string;
  size?: number;
  /** Default: the route's draw window */
  fromSec?: number;
  toSec?: number;
  /** Fade the icon out this long after it arrives (omit = it stays at the end of the route) */
  fadeAfterSec?: number;
};

export type MapRoute = {
  /** Lets pins sync to this route (`pin.routeId`) */
  id?: string;
  points: LonLat[];
  color?: string;
  width?: number;
  /** Default true */
  dashed?: boolean;
  /** Default true */
  glow?: boolean;
  /** When the route starts / finishes drawing. Omit either = drawn from the start. */
  drawFromSec?: number;
  drawToSec?: number;
  /** Fade to dimOpacity (default 0.25) over dimDurationSec (default 1.2) starting here */
  dimAtSec?: number;
  dimOpacity?: number;
  dimDurationSec?: number;
  /** Opacity the route STARTS at (default 1), e.g. a route carried into a chained cue already dim */
  opacity?: number;
  /** Fade the route UP from nothing starting here, over lightSec (default 0.6) */
  lightAtSec?: number;
  lightSec?: number;
  /** A silhouette riding the drawing tip, e.g. a caravan or a ship */
  traveller?: MapTraveller;
};

export const PIN_LABEL_SIDES = ['left', 'right', 'above', 'below', 'aboveRight', 'belowLeft'] as const;
export type PinLabelSide = (typeof PIN_LABEL_SIDES)[number];

export type MapPin = {
  lon: number;
  lat: number;
  label: string;
  /** Omit with routeId = appears when the route's tip reaches it; omit without = from the start */
  atSec?: number;
  untilSec?: number;
  routeId?: string;
  /** Default true: a route-synced pin dims with its route */
  dimWithRoute?: boolean;
  size?: 'sm' | 'lg';
  /** Default 'right' (flips left automatically if the label would leave the frame) */
  labelSide?: PinLabelSide;
};

export type MapCallout = {
  lon: number;
  lat: number;
  atSec: number;
  untilSec?: number;
  title: string;
  label?: string;
  note?: string;
  /** Label offset from the anchor (default 160, 60); flipped / clamped to stay in frame */
  dx?: number;
  dy?: number;
};

export type MapPortrait = {
  lon: number;
  lat: number;
  atSec: number;
  untilSec?: number;
  /** Path under public/ (or URL) */
  image: string;
  name: string;
  dates?: string;
  /** Offset of the portrait from its anchor (default -240, 0); clamped to stay in frame */
  dx?: number;
  dy?: number;
  /** Square side (default 150) */
  size?: number;
};

export type MapLabel = {
  lon: number;
  lat: number;
  /** "\n" breaks lines */
  text: string;
  atSec?: number;
  /** Fades out (0.5 s) from here */
  untilSec?: number;
  /** Default 'sea' (italic, blue ink, wide tracking) */
  kind?: 'sea' | 'region';
  size?: number;
  rotate?: number;
  opacity?: number;
};

export type MapTitle = {text: string; subtitle?: string; atSec?: number; untilSec?: number};

/** Years: negative = BC */
export type MapTimeline = {
  from: number;
  to: number;
  ticks: number[];
  highlight?: {from: number; to: number; label?: string; atSec?: number};
  /** Keyframes: the marker glides between years */
  marker?: {atSec: number; year: number}[];
};

export type MapStyle = {
  accent?: string;
  grid?: boolean;
  gridStepDeg?: number;
  gridOpacity?: number;
  /** 0-1 dark wash over the basemap (default 0.12) */
  dim?: number;
  /** SVG dash pattern in px (default '16 11') */
  dash?: string;
  /** The camera span at which `dash` is in screen px. Set, it locks the dash pattern to the GROUND, so
   *  dashes grow and shrink with the map and never crawl along a route while the camera zooms. */
  dashRefSpan?: number;
  /** Length of circleReveal / fade entries (default 0.9 s) */
  entrySec?: number;
  /** Title type-on length (default 0.8 s) */
  typeOnSec?: number;
  credit?: string;
};

export const MAP_ENTRIES = ['cut', 'circleReveal', 'fade'] as const;
export const CREDIT_CORNERS = ['br', 'bl', 'tr', 'tl'] as const;

/** A map cue without its placement in time (segment-relative manifests add their own). */
export type MapCueBody = {
  name?: string;
  /** Omit to use the bundled Natural Earth relief (DEFAULT_BASEMAP) */
  basemap?: MapBasemap;
  /** Source credit. Omit = the default Natural Earth credit when the bundled basemap is used, none otherwise; '' hides it. */
  credit?: string;
  /** Which corner the standalone credit takes (default 'br'); 'tl'/'tr' take their own row above the map title. With a timeline band the credit sits in the band */
  creditCorner?: (typeof CREDIT_CORNERS)[number];
  /** `to` omitted = a static camera */
  camera: {from: MapCamera; to?: MapCamera; ease?: 'inOut' | 'linear'};
  /** Default 'cut' */
  entry?: (typeof MAP_ENTRIES)[number];
  /** Default 0.5; 0 = hard cut out */
  exitFadeSec?: number;
  titles?: MapTitle[];
  routes?: MapRoute[];
  pins?: MapPin[];
  callouts?: MapCallout[];
  portraits?: MapPortrait[];
  labels?: MapLabel[];
  timeline?: MapTimeline;
  style?: MapStyle;
};

export type MapCue = MapCueBody & {atSec: number; durationInSeconds: number};

/* ---- bundled basemap: Natural Earth shaded relief (public domain), Europe / Africa / Middle East / western Asia ---- */

export const DEFAULT_BASEMAP: MapBasemap = {
  src: 'history/maps/relief.jpg', // 30 px/deg
  bounds: {lonMin: -30, lonMax: 90, latMin: -45, latMax: 48},
  detail: {
    src: 'history/maps/relief_detail.jpg', // 120 px/deg
    bounds: {lonMin: 16, lonMax: 64, latMin: 9, latMax: 40},
  },
};

export const DEFAULT_MAP_CREDIT = 'Map: Natural Earth (public domain) · routes approximate';

export type MapCueWithBasemap<T extends MapCueBody = MapCue> = T & {basemap: MapBasemap};

/** The cue with the bundled relief basemap filled in when it has none. Pure. */
export const withDefaultBasemap = <T extends MapCueBody>(cue: T): MapCueWithBasemap<T> =>
  (cue.basemap ? cue : {...cue, basemap: DEFAULT_BASEMAP}) as MapCueWithBasemap<T>;

/**
 * `lon` moved by whole turns (±360°) to the copy nearest `ref`, i.e. within 180° of it. A point exactly
 * 180° away keeps the side it was written on (lon 180 with ref 0 stays 180, the right edge of a
 * -180..180 basemap; -180 stays -180), rather than Math.round's tie-break flipping it to ref - 180.
 */
export const wrapLonNear = (lon: number, ref: number): number => {
  const d = lon - ref;
  let n = Math.round(d / 360);
  if (d > 0 && d - 360 * n === -180) n -= 1;
  return lon - 360 * n;
};

/**
 * The cue with every longitude it places (camera, route points, pins, callouts, portraits, labels)
 * moved to the copy nearest `ref` (MapLayer passes the basemap's centre longitude). So a point written
 * in the usual -180..180 convention lands on a basemap whose bounds cross the antimeridian (say
 * lon 120..240), and a route across 180° goes the short way. Points within 180° of `ref` are unchanged.
 * Basemap bounds are not touched. Pure.
 */
export const withLongitudesNear = <T extends MapCueBody>(cue: T, ref: number): T => {
  const w = <P extends {lon: number}>(p: P): P => {
    const lon = wrapLonNear(p.lon, ref);
    return lon === p.lon ? p : {...p, lon};
  };
  return {
    ...cue,
    camera: {...cue.camera, from: w(cue.camera.from), to: cue.camera.to && w(cue.camera.to)},
    routes: cue.routes?.map((r) => ({...r, points: r.points.map(([lon, lat]): LonLat => [wrapLonNear(lon, ref), lat])})),
    pins: cue.pins?.map(w),
    callouts: cue.callouts?.map(w),
    portraits: cue.portraits?.map(w),
    labels: cue.labels?.map(w),
  };
};

/* ---- zod input schema ---- */

const lonLat = z.tuple([z.number(), z.number()]);
const camera = z.object({lon: z.number(), lat: z.number(), span: z.number().positive()});
const bounds = z
  .object({lonMin: z.number(), lonMax: z.number(), latMin: z.number(), latMax: z.number()})
  .refine((b) => b.lonMax > b.lonMin && b.latMax > b.latMin, {message: 'bounds need lonMax > lonMin and latMax > latMin'});
const asset = z.string().min(1);
const opacity = z.number().min(0).max(1);
const px = z.number().positive();

const routeSchema = z.object({
  id: z.string().optional(),
  /** One point is accepted (nothing is drawn, a traveller just sits on it), as in the old MapRoute type */
  points: z.array(lonLat).min(1),
  color: z.string().optional(),
  width: px.optional(),
  dashed: z.boolean().optional(),
  glow: z.boolean().optional(),
  drawFromSec: z.number().optional(),
  drawToSec: z.number().optional(),
  dimAtSec: z.number().optional(),
  dimOpacity: opacity.optional(),
  dimDurationSec: z.number().min(0).optional(),
  opacity: opacity.optional(),
  lightAtSec: z.number().optional(),
  lightSec: z.number().min(0).optional(),
  traveller: z
    .object({
      icon: z.string(),
      size: px.optional(),
      fromSec: z.number().optional(),
      toSec: z.number().optional(),
      fadeAfterSec: z.number().min(0).optional(),
    })
    .optional(),
});

export const mapCueBodySchema = z.object({
  name: z.string().optional(),
  basemap: z
    .object({
      src: asset,
      bounds,
      filter: z.string().optional(),
      detail: z.object({src: asset, bounds}).optional(),
    })
    .optional(),
  credit: z.string().optional(),
  creditCorner: z.enum(CREDIT_CORNERS).optional(),
  camera: z.object({from: camera, to: camera.optional(), ease: z.enum(['inOut', 'linear']).optional()}),
  entry: z.enum(MAP_ENTRIES).optional(),
  exitFadeSec: z.number().min(0).optional(),
  titles: z
    .array(z.object({text: z.string(), subtitle: z.string().optional(), atSec: z.number().optional(), untilSec: z.number().optional()}))
    .optional(),
  routes: z.array(routeSchema).optional(),
  pins: z
    .array(
      z.object({
        lon: z.number(),
        lat: z.number(),
        label: z.string(),
        atSec: z.number().optional(),
        untilSec: z.number().optional(),
        routeId: z.string().optional(),
        dimWithRoute: z.boolean().optional(),
        size: z.enum(['sm', 'lg']).optional(),
        labelSide: z.enum(PIN_LABEL_SIDES).optional(),
      }),
    )
    .optional(),
  callouts: z
    .array(
      z.object({
        lon: z.number(),
        lat: z.number(),
        atSec: z.number(),
        untilSec: z.number().optional(),
        title: z.string(),
        label: z.string().optional(),
        note: z.string().optional(),
        dx: z.number().optional(),
        dy: z.number().optional(),
      }),
    )
    .optional(),
  portraits: z
    .array(
      z.object({
        lon: z.number(),
        lat: z.number(),
        atSec: z.number(),
        untilSec: z.number().optional(),
        image: asset,
        name: z.string(),
        dates: z.string().optional(),
        dx: z.number().optional(),
        dy: z.number().optional(),
        size: px.optional(),
      }),
    )
    .optional(),
  labels: z
    .array(
      z.object({
        lon: z.number(),
        lat: z.number(),
        text: z.string(),
        atSec: z.number().optional(),
        untilSec: z.number().optional(),
        kind: z.enum(['sea', 'region']).optional(),
        size: px.optional(),
        rotate: z.number().optional(),
        opacity: opacity.optional(),
      }),
    )
    .optional(),
  timeline: z
    .object({
      from: z.number(),
      to: z.number(),
      ticks: z.array(z.number()),
      highlight: z
        .object({from: z.number(), to: z.number(), label: z.string().optional(), atSec: z.number().optional()})
        .optional(),
      marker: z.array(z.object({atSec: z.number(), year: z.number()})).optional(),
    })
    .refine((tl) => tl.to !== tl.from, {message: 'timeline needs to !== from'})
    .optional(),
  style: z
    .object({
      accent: z.string().optional(),
      grid: z.boolean().optional(),
      gridStepDeg: z.number().positive().optional(),
      gridOpacity: opacity.optional(),
      dim: opacity.optional(),
      dash: z.string().optional(),
      dashRefSpan: z.number().positive().optional(),
      entrySec: z.number().min(0).optional(),
      typeOnSec: z.number().min(0).optional(),
      credit: z.string().optional(),
    })
    .optional(),
});

export const mapCueSchema = mapCueBodySchema.extend({
  atSec: z.number().min(0),
  durationInSeconds: z.number().positive(),
});

// Compile-time guard: the schema's output must stay assignable to the hand-written types.
const _bodyCheck: z.ZodType<MapCueBody> = mapCueBodySchema;
const _cueCheck: z.ZodType<MapCue> = mapCueSchema;
export type MapCueInput = z.input<typeof mapCueSchema>;
void _bodyCheck;
void _cueCheck;
