import React, {useId} from 'react';
import {AbsoluteFill, Easing, Img, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {resolveAsset} from '../../lib/assets';
import {SERIF_FONT, TITLE_FONT} from '../fonts';
import {
  DEFAULT_BASEMAP,
  DEFAULT_MAP_CREDIT,
  LonLat,
  MapCallout,
  MapCamera,
  MapCue,
  MapRoute,
  MapTimeline,
  withLongitudesNear,
} from '../maps';
import {safeInterpolate} from '../timeline';
import type {Theme} from '../types';

/**
 * MapLayer: a generic animated historical map.
 *
 * The basemap is a real equirectangular raster (default: the bundled Natural Earth shaded relief)
 * with known lon/lat bounds; every overlay is drawn in code as real type and vector lines.
 * Projection is plain equirectangular: x = (lon − camLon)·k, y = −(lat − camLat)·k, where
 * k = frame width / camera span (degrees of longitude across the frame).
 *
 * Placed in its own <Sequence>, so frame 0 is the cue's start and every time inside the cue is
 * relative to it. Pixel sizes are px at a 1080 px short side (scale `u`); every size, colour and
 * duration below is a fallback that the cue overrides.
 */
const DEFAULTS = {
  ink: '#F6EEDC',
  seaInk: '#A9CBDB',
  baseFilter: 'saturate(0.72) brightness(0.82) contrast(1.08)',
  gridStepDeg: 5,
  gridOpacity: 0.07,
  dash: '16 11',
  routeWidth: 5,
  entrySec: 0.9,
  exitFadeSec: 0.5,
  pinWipeSec: 0.3,
  typeOnSec: 0.8,
  portraitSize: 150,
} as const;

const ease = Easing.inOut(Easing.cubic);

/** 0→1 style ramp over [a, b] that never throws: a zero-length (or reversed) range is a step at b. */
const ramp = (t: number, a: number, b: number, v0: number, v1: number, easing?: (x: number) => number) =>
  b - a > 1e-6
    ? interpolate(t, [a, b], [v0, v1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing})
    : t >= b
      ? v1
      : v0;

// A directional shadow (depth), not a symmetric glow (which reads as a sticker).
const TEXT_SHADOW = '0 2px 10px rgba(0,0,0,0.55), 0 1px 2px rgba(0,0,0,0.75)';
// Pale sea ink needs a darker, tighter edge to hold each stroke on the sea.
const SEA_TEXT_SHADOW = '0 1px 1px rgba(0,0,0,0.95), 0 1px 3px rgba(0,0,0,0.85), 0 2px 6px rgba(0,0,0,0.55)';

export const fmtYear = (y: number) => (y < 0 ? `${-y} BC` : y === 1 ? 'AD 1' : `AD ${y}`);

/* ---- traveller silhouettes: flat fills in a 64x48 box, legible at 46 px and at phone size ---- */
const DROMEDARY =
  'M12 32 C8 30 8 24 12 21 C14 20 16 19 18 15 C20 10 24 7 28 7 C32 7 35 10 37 15 ' +
  'C38 18 41 21 44 22.5 C45 24 46 25 47 25 C48 18 50 12 52 8 ' +
  'C53 5 56 4 58 6 C60 8 61 11 60 13 L55 14 C54 14 54 13 54 12 ' +
  'C52 16 50 20 49 26 C48 30 44 32 38 32 Z ' +
  'M14 31 L13 44 L17 44 L18 31 Z M22 31 L21 44 L25 44 L26 31 Z ' +
  'M35 31 L34 44 L38 44 L39 31 Z M43 30 L43 44 L47 44 L47 30 Z';
// Two humps: a Central Asian animal; use the dromedary for Arabian / African caravans.
const BACTRIAN =
  'M12 32 C8 30 8 24 12 22 C14 14 20 11 24 16 C27 19 29 19 31 16 ' +
  'C34 11 40 12 42 20 C44 24 45 25 47 25 C48 18 50 12 52 8 ' +
  'C53 5 56 4 58 6 C60 8 61 11 60 13 L55 14 C54 14 54 13 54 12 ' +
  'C52 16 50 20 49 26 C48 30 44 32 38 32 Z ' +
  'M14 31 L13 44 L17 44 L18 31 Z M22 31 L21 44 L25 44 L26 31 Z ' +
  'M35 31 L34 44 L38 44 L39 31 Z M43 30 L43 44 L47 44 L47 30 Z';
const SHIP = 'M4 38 C14 44 42 44 54 38 L58 34 L6 34 Z M28 32 L28 4 L30 4 L30 32 Z M31 30 L31 8 L50 30 Z M27 30 L27 12 L12 30 Z';
const GLYPH_PATHS: Record<string, string> = {
  '🐪': DROMEDARY,
  camel: DROMEDARY,
  dromedary: DROMEDARY,
  '🐫': BACTRIAN,
  bactrian: BACTRIAN,
  '⛵': SHIP,
  ship: SHIP,
};

const TravellerGlyph: React.FC<{icon?: string; size: number; accent: string; u: number}> = ({icon, size, accent, u}) => {
  const shadow = `drop-shadow(0 0 ${10 * u}px ${accent}) drop-shadow(0 ${2 * u}px ${4 * u}px rgba(0,0,0,0.8))`;
  const d = icon ? GLYPH_PATHS[icon] ?? GLYPH_PATHS[icon.toLowerCase()] : undefined;
  if (!d) return <div style={{fontSize: size, lineHeight: 1, filter: shadow}}>{icon}</div>;
  return (
    <svg width={size * 1.25} height={size} viewBox="0 0 64 48" style={{display: 'block', filter: shadow}}>
      <path d={d} fill="#14110E" stroke="rgba(255,255,255,0.22)" strokeWidth={0.8} strokeLinejoin="round" />
    </svg>
  );
};

/** Frame size, layout scale, safe margins, and yMax: the lowest y a label may reach (the bottom safe
 *  margin, or just above the timeline band when the cue has one). */
type Frame = {W: number; H: number; u: number; mx: number; my: number; yMax: number};

const TIMELINE_BAND = 170;
const TIMELINE_FS = 30;
/** Top edge of the timeline band (see TimelineBand). Shared so map labels can stay clear of it. */
const timelineBandTop = ({W, H, u, my}: Pick<Frame, 'W' | 'H' | 'u' | 'my'>) => {
  const band = TIMELINE_BAND * u;
  // Lift the band so the tick labels end inside the bottom safe margin in every format; portrait lifts
  // it a full 6% clear of the phone UI along the bottom edge.
  const lift = Math.max(H > W ? Math.round(H * 0.06) : 0, Math.ceil(my - (band - 84 * u - 14 * u - TIMELINE_FS * u * 1.2)));
  return {band, lift, bandTop: H - lift - band};
};

/**
 * Where a callout's label sits: the preferred side of the anchor if it fits, else the other side,
 * else whichever has more room; then clamped so the label box stays inside the safe margin (and
 * above the timeline band, via f.yMax).
 * Returns the label's anchor edge (x, y) and whether it extends to the left of that edge.
 */
const calloutPlacement = (c: MapCallout, x: number, y: number, f: Frame, labelW: number, labelH: number) => {
  const dxAbs = Math.abs((c.dx ?? 160) * f.u);
  const dy = (c.dy ?? 60) * f.u;
  const preferLeft = (c.dx ?? 160) < 0;
  const rightRoom = f.W - f.mx - (x + dxAbs);
  const leftRoom = x - dxAbs - f.mx;
  let left: boolean;
  if (preferLeft) left = leftRoom >= labelW || (rightRoom < labelW && leftRoom >= rightRoom);
  else left = !(rightRoom >= labelW || (leftRoom < labelW && rightRoom >= leftRoom));
  const lx = left
    ? Math.min(f.W - f.mx, Math.max(f.mx + labelW, x - dxAbs))
    : Math.max(f.mx, Math.min(f.W - f.mx - labelW, x + dxAbs));
  const ly = Math.min(f.yMax - labelH / 2, Math.max(f.my + labelH / 2, y + dy));
  return {lx, ly, left};
};

const cameraAt = (from: MapCamera, to: MapCamera, p: number): MapCamera => {
  const s0 = Math.max(1e-6, from.span);
  const s1 = Math.max(1e-6, to.span);
  return {
    lon: from.lon + (to.lon - from.lon) * p,
    lat: from.lat + (to.lat - from.lat) * p,
    // geometric zoom so the move feels even at every scale
    span: s0 * Math.pow(s1 / s0, p),
  };
};

/**
 * Keep one axis of the view on the raster. While the view fits inside the bounds, the centre is clamped
 * so no edge of the basemap shows. Once the view is wider than the bounds the clamp range has shrunk to
 * the bounds' centre, so the centre is held there and then eased back to the camera's own value as the
 * view keeps growing (fully back once the view is twice the bounds). Continuous at every span, so a zoom
 * across the threshold never jumps.
 */
const keepOnRaster = (c: number, lo: number, hi: number, half: number) => {
  const w = hi - lo;
  if (!(w > 0)) return c;
  if (w >= 2 * half) return Math.min(hi - half, Math.max(lo + half, c));
  const mid = (lo + hi) / 2;
  const x = Math.min(1, (2 * half - w) / w);
  return mid + (c - mid) * x * x * (3 - 2 * x);
};

const cumulative = (pts: LonLat[]): number[] => {
  const c = [0];
  for (let i = 1; i < pts.length; i++) {
    c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  return c;
};

/** The route cut at `frac` (0-1) of its length, plus the tip point. Needs at least one point. */
const partial = (pts: LonLat[], frac: number): {pts: LonLat[]; tip: LonLat} => {
  const cum = cumulative(pts);
  const target = cum[cum.length - 1] * Math.min(1, Math.max(0, frac));
  const out: LonLat[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (cum[i] <= target) {
      out.push(pts[i]);
      continue;
    }
    const f = (target - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    const tip: LonLat = [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f];
    out.push(tip);
    return {pts: out, tip};
  }
  return {pts: out, tip: pts[pts.length - 1]};
};

const lengthDeg = (pts: LonLat[]): number => {
  const c = cumulative(pts);
  return c[c.length - 1];
};

/**
 * Dash pattern for a route. Without dashRefSpan it is screen px (scaled by u). With dashRefSpan the
 * pattern is given in DEGREES (style.dash px at that camera span, via pathLength), so a dash covers
 * the same ground every frame and never slides along the route while the camera zooms; where the
 * camera is wide enough that the gaps between round-capped dashes close, a solid line fades in under them.
 */
const dashFor = (
  pts: LonLat[],
  dash: string,
  refSpan: number | undefined,
  span: number,
  /** k x span: screen px per degree times the camera span (constant for a given frame size) */
  kSpan: number,
  width: number,
  u: number,
): {dasharray?: string; pathLength?: number; fill: number} => {
  // Zero entries are kept: '0 14' with round caps is a dotted line, '16 8 0 8' a dash-dot. Only
  // negative / non-numeric entries are dropped; an all-zero pattern draws a solid line.
  const px = dash.split(/[\s,]+/).filter(Boolean).map(Number).filter((v) => Number.isFinite(v) && v >= 0);
  if (!px.some((v) => v > 0)) return {fill: 0};
  if (!refSpan) return {dasharray: px.map((v) => (v * u).toFixed(2)).join(' '), fill: 0};
  const L = lengthDeg(pts);
  if (L <= 1e-9) return {fill: 0};
  const toDeg = refSpan / kSpan; // degrees per px at the reference span
  // An odd-length pattern repeats, so every entry serves as a gap somewhere; else the odd entries are the gaps.
  const gaps = px.length % 2 === 0 ? px.filter((_, i) => i % 2 === 1) : px;
  const gapNow = Math.min(...gaps) * u * (refSpan / span); // px on screen in this frame
  return {
    dasharray: px.map((v) => (v * u * toDeg).toFixed(6)).join(' '),
    pathLength: L,
    fill: ramp(gapNow - width, 0.5 * u, 3 * u, 1, 0),
  };
};

const drawFrac = (r: MapRoute, t: number) =>
  r.drawFromSec === undefined || r.drawToSec === undefined ? 1 : ramp(t, r.drawFromSec, r.drawToSec, 0, 1);

/** A route's opacity at t: starts at `opacity`, dims to dimOpacity, and lightAtSec fades it up from nothing. */
const routeOpacity = (r: MapRoute, t: number) => {
  const base = r.opacity ?? 1;
  const dimmed =
    r.dimAtSec === undefined ? base : ramp(t, r.dimAtSec, r.dimAtSec + (r.dimDurationSec ?? 1.2), base, r.dimOpacity ?? 0.25, ease);
  const lit = r.lightAtSec === undefined ? 1 : ramp(t, r.lightAtSec, r.lightAtSec + (r.lightSec ?? 0.6), 0, 1, ease);
  return dimmed * lit;
};

/** When a route's drawing tip reaches the vertex nearest to (lon, lat). Lets pins sync to the route. */
const arrivalSec = (r: MapRoute, lon: number, lat: number): number => {
  if (r.drawFromSec === undefined || r.drawToSec === undefined || r.points.length === 0) return 0;
  const cum = cumulative(r.points);
  let best = 0;
  r.points.forEach((p, i) => {
    if (Math.hypot(p[0] - lon, p[1] - lat) < Math.hypot(r.points[best][0] - lon, r.points[best][1] - lat)) best = i;
  });
  return r.drawFromSec + (cum[best] / (cum[cum.length - 1] || 1)) * (r.drawToSec - r.drawFromSec);
};

/** 1 while an item is on screen, easing to 0 over `fadeSec` after its untilSec. */
const outFade = (t: number, untilSec?: number, fadeSec = 0.5) => (untilSec === undefined ? 1 : ramp(t, untilSec, untilSec + fadeSec, 1, 0));

/** Typed-on text whose untyped rest is laid out invisibly, so a wrapping title never reflows while it types. */
const Typed: React.FC<{text: string; p: number}> = ({text, p}) => {
  const n = Math.round(text.length * Math.min(1, Math.max(0, p)));
  return (
    <>
      {text.slice(0, n)}
      <span style={{color: 'transparent', textShadow: 'none'}}>{text.slice(n)}</span>
    </>
  );
};

/** Rough rendered width of a one-line string (no canvas measuring, so it is deterministic). */
const estWidth = (text: string, fontSize: number, perChar: number) =>
  Math.max(...text.split('\n').map((l) => l.length)) * fontSize * perChar;

export const MapLayer: React.FC<{cue: MapCue; theme: Theme}> = ({cue: rawCue, theme}) => {
  const frame = useCurrentFrame();
  const {fps, width: W, height: H} = useVideoConfig();
  const glowId = `mapGlow${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const t = frame / fps;
  const basemap = rawCue.basemap ?? DEFAULT_BASEMAP;
  const b = basemap.bounds;
  // every longitude to the copy nearest the basemap's centre, so antimeridian basemaps (e.g. lon
  // 120..240) take -180..180 points and a route across 180° goes the short way
  const cue = withLongitudesNear(rawCue, (b.lonMin + b.lonMax) / 2);
  const st = cue.style ?? {};
  const accent = st.accent ?? theme.accent;
  const dur = Math.max(0, cue.durationInSeconds);

  // layout scale and ~6% safe margins; with a timeline, labels stay a little above the band
  const u = Math.min(W, H) / 1080;
  const mx = Math.round(W * 0.06);
  const my = Math.round(H * 0.06);
  const yMax = cue.timeline ? Math.min(H - my, timelineBandTop({W, H, u, my}).bandTop - 12 * u) : H - my;
  const fr: Frame = {W, H, u, mx, my, yMax};

  const camFrom = cue.camera.from;
  const camTo = cue.camera.to ?? camFrom;
  // span = degrees of longitude across a 16:9 frame. Taller frames zoom in a little (fourth root of
  // the aspect change) so portrait/square crop the sides slightly instead of showing a tiny strip.
  const aspectZoom = Math.max(1, Math.pow(H / W / (9 / 16), 0.25));
  /** The camera (kept on the raster) and px-per-degree at cue time tt. */
  const viewAt = (tt: number) => {
    const c = cameraAt(camFrom, camTo, ramp(tt, 0, dur, 0, 1, cue.camera.ease === 'linear' ? undefined : ease));
    const kk = (W / c.span) * aspectZoom;
    c.lon = keepOnRaster(c.lon, b.lonMin, b.lonMax, W / 2 / kk);
    c.lat = keepOnRaster(c.lat, b.latMin, b.latMax, H / 2 / kk);
    return {cam: c, k: kk};
  };
  const {cam, k} = viewAt(t);
  const halfLon = W / 2 / k;
  const halfLat = H / 2 / k;
  const projAt = (v: {cam: MapCamera; k: number}, [lon, lat]: LonLat): [number, number] => [
    W / 2 + (lon - v.cam.lon) * v.k,
    H / 2 - (lat - v.cam.lat) * v.k,
  ];
  const proj = (p: LonLat) => projAt({cam, k}, p);
  const [bx, by] = proj([b.lonMin, b.latMax]);
  const baseFilter = basemap.filter ?? DEFAULTS.baseFilter;

  // entry / exit
  const entry = cue.entry ?? 'cut';
  const entrySec = st.entrySec ?? DEFAULTS.entrySec;
  const reveal = entry === 'circleReveal' ? ramp(t, 0, entrySec, 0, 1, Easing.out(Easing.cubic)) : 1;
  const fadeIn = entry === 'fade' ? ramp(t, 0, entrySec, 0, 1) : 1;
  const exitSec = cue.exitFadeSec ?? DEFAULTS.exitFadeSec;
  // exitFadeSec 0 = a hard cut (chained cues): no fade at all
  const fadeOut = exitSec > 0 ? ramp(t, dur - exitSec, dur, 1, 0) : 1;
  const radius = reveal * (Math.hypot(W, H) / 2) * 1.05;
  const ring = 6 * u;

  // grid lines inside the view (step widened if it would draw more than ~60 lines)
  let step = st.gridStepDeg ?? (cam.span > 60 ? 10 : DEFAULTS.gridStepDeg);
  if (!(step > 0)) step = DEFAULTS.gridStepDeg;
  while ((2 * halfLon) / step > 60) step *= 2;
  const lonA = cam.lon - halfLon;
  const lonB = cam.lon + halfLon;
  const latA = cam.lat - halfLat;
  const latB = cam.lat + halfLat;
  const gridLons: number[] = [];
  for (let g = Math.ceil(lonA / step) * step; g <= lonB; g += step) gridLons.push(g);
  const gridLats: number[] = [];
  for (let g = Math.ceil(latA / step) * step; g <= latB; g += step) gridLats.push(g);

  const routes = (cue.routes ?? []).filter((r) => r.points.length > 0);
  const routeById = (id?: string) => (id === undefined ? undefined : routes.find((r) => r.id === id));
  const d = (pts: LonLat[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${proj(p)[0].toFixed(1)},${proj(p)[1].toFixed(1)}`).join(' ');

  const titlesOn = (cue.titles ?? []).filter((x) => t >= (x.atSec ?? 0) && t < (x.untilSec ?? Infinity));
  const activeTitle = titlesOn[titlesOn.length - 1];

  const credit = cue.credit ?? st.credit ?? (cue.basemap ? '' : DEFAULT_MAP_CREDIT);
  const corner = cue.creditCorner ?? 'br';
  // a top-corner credit ('tl' or 'tr') takes its own row at the top of the title column, so a wide
  // right-aligned title can never run into it from either side
  const creditTop = !cue.timeline && !!credit && corner.startsWith('t');
  const creditStyle: React.CSSProperties = {
    padding: `${3 * u}px ${9 * u}px`,
    borderRadius: 3 * u,
    background: 'rgba(10,8,12,0.38)',
    fontFamily: SERIF_FONT,
    fontSize: 17 * u,
    lineHeight: 1.3,
    letterSpacing: '0.02em',
    color: 'rgba(240,232,212,0.88)',
    textAlign: corner.endsWith('l') ? 'left' : 'right',
  };

  // callout label box: at least 380 px wide; widened (up to the safe width) so a title that fits the
  // frame stays on one line, as in the old component. Its height is estimated from the wrapped line
  // counts so the vertical clamp keeps the whole block inside the safe margin.
  const CALLOUT_FS = {title: 34 * u, label: 27 * u, note: 23 * u};
  const lines = (text: string, fs: number, perChar: number, w: number) =>
    text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil((l.length * fs * perChar) / w - 1e-6)), 0);
  const calloutBox = (c: MapCallout) => {
    const safeW = W - 2 * mx;
    const natural = Math.max(
      estWidth(c.title, CALLOUT_FS.title, 0.9),
      c.label ? estWidth(c.label, CALLOUT_FS.label, 0.5) : 0,
      c.note ? estWidth(c.note, CALLOUT_FS.note, 0.5) : 0,
    );
    const w = Math.min(safeW, Math.max(380 * u, natural));
    const h =
      2 * u +
      10 * u +
      lines(c.title, CALLOUT_FS.title, 0.9, w) * 1.15 * CALLOUT_FS.title +
      (c.label ? 5 * u + lines(c.label, CALLOUT_FS.label, 0.5, w) * 1.2 * CALLOUT_FS.label : 0) +
      (c.note ? 4 * u + lines(c.note, CALLOUT_FS.note, 0.5, w) * 1.2 * CALLOUT_FS.note : 0);
    return {w, h: Math.min(h, yMax - my)};
  };

  return (
    <AbsoluteFill style={{opacity: fadeIn * fadeOut, pointerEvents: 'none'}}>
      {entry === 'circleReveal' && reveal < 1 && (
        <div
          style={{
            position: 'absolute',
            left: W / 2 - radius - ring - 4,
            top: H / 2 - radius - ring - 4,
            width: 2 * (radius + ring + 4),
            height: 2 * (radius + ring + 4),
            borderRadius: '50%',
            border: `${ring}px solid rgba(255,255,255,0.9)`,
          }}
        />
      )}
      <AbsoluteFill style={{clipPath: reveal < 1 ? `circle(${radius}px at 50% 50%)` : undefined, backgroundColor: '#0b0a0d', overflow: 'hidden'}}>
        {/* ---- basemap ---- */}
        <Img
          src={resolveAsset(basemap.src)}
          style={{
            position: 'absolute',
            left: bx,
            top: by,
            width: (b.lonMax - b.lonMin) * k,
            height: (b.latMax - b.latMin) * k,
            maxWidth: 'none',
            filter: baseFilter,
          }}
        />
        {/* the sharper crop of the same raster, edges feathered so a wide shot shows no seam */}
        {basemap.detail
          ? (() => {
              const db = basemap.detail.bounds;
              const [dx0, dy0] = proj([db.lonMin, db.latMax]);
              const feather = 'linear-gradient(to right, transparent 0%, #000 2.5%, #000 97.5%, transparent 100%)';
              const featherV = 'linear-gradient(to bottom, transparent 0%, #000 3.5%, #000 96.5%, transparent 100%)';
              return (
                <Img
                  src={resolveAsset(basemap.detail.src)}
                  style={{
                    position: 'absolute',
                    left: dx0,
                    top: dy0,
                    width: (db.lonMax - db.lonMin) * k,
                    height: (db.latMax - db.latMin) * k,
                    maxWidth: 'none',
                    filter: baseFilter,
                    WebkitMaskImage: `${feather}, ${featherV}`,
                    WebkitMaskComposite: 'source-in',
                    maskImage: `${feather}, ${featherV}`,
                    maskComposite: 'intersect',
                  }}
                />
              );
            })()
          : null}
        <AbsoluteFill style={{backgroundColor: `rgba(8,7,10,${st.dim ?? 0.12})`}} />

        <svg width={W} height={H} style={{position: 'absolute', inset: 0}}>
          <defs>
            {/* region in frame px, not the path's bbox: a route along one parallel or meridian has a
                zero-height (or zero-width) bbox, which would leave an empty region and no glow */}
            <filter id={glowId} filterUnits="userSpaceOnUse" x={0} y={0} width={W} height={H}>
              <feGaussianBlur stdDeviation={6 * u} />
            </filter>
          </defs>
          {/* grid */}
          {st.grid !== false && (
            <g stroke="#ffffff" strokeOpacity={st.gridOpacity ?? DEFAULTS.gridOpacity} strokeWidth={Math.max(1, u)}>
              {gridLons.map((g) => (
                <line key={`x${g}`} x1={proj([g, 0])[0]} x2={proj([g, 0])[0]} y1={0} y2={H} />
              ))}
              {gridLats.map((g) => (
                <line key={`y${g}`} y1={proj([0, g])[1]} y2={proj([0, g])[1]} x1={0} x2={W} />
              ))}
            </g>
          )}
          {/* routes */}
          {routes.map((r, i) => {
            const frac = drawFrac(r, t);
            if (frac <= 0 || r.points.length < 2) return null;
            const {pts} = partial(r.points, frac);
            const color = r.color ?? accent;
            const w = (r.width ?? DEFAULTS.routeWidth) * u;
            const path = d(pts);
            const dash = r.dashed === false ? null : dashFor(pts, st.dash ?? DEFAULTS.dash, st.dashRefSpan, cam.span, k * cam.span, w, u);
            return (
              <g key={i} opacity={routeOpacity(r, t)}>
                {r.glow !== false && (
                  <path
                    d={path}
                    fill="none"
                    stroke={color}
                    strokeWidth={w * 3.2}
                    strokeOpacity={0.4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    filter={`url(#${glowId})`}
                  />
                )}
                {dash && dash.fill > 0.001 && (
                  <path d={path} fill="none" stroke={color} strokeWidth={w} strokeOpacity={dash.fill} strokeLinecap="round" strokeLinejoin="round" />
                )}
                <path
                  d={path}
                  fill="none"
                  stroke={color}
                  strokeWidth={w}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={dash?.dasharray}
                  pathLength={dash?.pathLength}
                />
              </g>
            );
          })}
          {/* callout leader lines */}
          {(cue.callouts ?? []).map((c, i) => {
            if (t < c.atSec) return null;
            const [x, y] = proj([c.lon, c.lat]);
            const p = ramp(t, c.atSec + 0.15, c.atSec + 0.45, 0, 1, ease);
            const box = calloutBox(c);
            const {lx, ly} = calloutPlacement(c, x, y, fr, box.w, box.h);
            return (
              <line
                key={i}
                x1={x}
                y1={y}
                x2={x + (lx - x) * p}
                y2={y + (ly - y) * p}
                stroke={accent}
                strokeWidth={2 * u}
                strokeOpacity={0.9 * outFade(t, c.untilSec)}
              />
            );
          })}
        </svg>

        {/* ---- region / sea labels (anchored to the ground, so they move with the camera) ---- */}
        {(cue.labels ?? []).map((l, i) => {
          const at = l.atSec ?? 0;
          const o = ramp(t, at, at + 0.8, 0, 1) * outFade(t, l.untilSec);
          if (o <= 0) return null;
          const [x, y] = proj([l.lon, l.lat]);
          const sea = l.kind !== 'region';
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: x,
                top: y,
                transform: `translate(-50%, -50%) rotate(${l.rotate ?? 0}deg)`,
                opacity: o * (l.opacity ?? 0.9),
                fontFamily: SERIF_FONT,
                fontStyle: sea ? 'italic' : 'normal',
                fontWeight: 600,
                fontSize: (l.size ?? (sea ? 30 : 28)) * u,
                letterSpacing: sea ? '0.28em' : '0.06em',
                color: sea ? DEFAULTS.seaInk : DEFAULTS.ink,
                textShadow: sea ? SEA_TEXT_SHADOW : TEXT_SHADOW,
                whiteSpace: 'pre',
                textAlign: 'center',
                lineHeight: 1.1,
              }}
            >
              {l.text}
            </div>
          );
        })}

        {/* ---- travellers riding their route's tip ---- */}
        {routes.map((r, i) => {
          if (!r.traveller) return null;
          const tr = r.traveller;
          const from = tr.fromSec ?? r.drawFromSec ?? 0;
          const to = tr.toSec ?? r.drawToSec ?? from + 1;
          if (t < from) return null;
          const arrived = tr.fadeAfterSec === undefined ? 1 : outFade(t, to + tr.fadeAfterSec, 0.6);
          if (arrived <= 0) return null;
          const [x, y] = proj(partial(r.points, ramp(t, from, to, 0, 1)).tip);
          return (
            <div
              key={`tr${i}`}
              style={{
                position: 'absolute',
                left: x,
                top: y,
                transform: 'translate(-50%, -62%)',
                opacity: arrived * routeOpacity(r, t) * ramp(t, from, from + 0.3, 0, 1),
              }}
            >
              <TravellerGlyph icon={tr.icon} size={(tr.size ?? 46) * u} accent={accent} u={u} />
            </div>
          );
        })}

        {/* ---- pins: the marker wipes down into place, the label follows ---- */}
        {(cue.pins ?? []).map((p, i) => {
          const r = routeById(p.routeId);
          const at = p.atSec ?? (r ? arrivalSec(r, p.lon, p.lat) : 0);
          if (t < at) return null;
          const pinOut = outFade(t, p.untilSec);
          if (pinOut <= 0) return null;
          const [x, y] = proj([p.lon, p.lat]);
          const big = p.size === 'lg';
          const rad = (big ? 13 : 7) * u;
          const wipe = ramp(t, at, at + DEFAULTS.pinWipeSec, 100, 0, ease);
          const lab = ramp(t, at + 0.12, at + 0.5, 0, 1, ease);
          const fs = (big ? 46 : 30) * u;
          const labelW = estWidth(p.label, fs, big ? 0.82 : 0.56);
          let side = p.labelSide ?? 'right';
          // A default right-hand label that would leave the frame goes to the left instead. The side is
          // chosen once per pin (sampled across its whole time on screen), never per frame, so a moving
          // camera cannot make a label jump across its pin.
          if (p.labelSide === undefined) {
            const t0 = Math.min(dur, Math.max(0, at));
            const t1 = Math.max(t0, Math.min(dur, p.untilSec ?? dur));
            const xs = [0, 0.25, 0.5, 0.75, 1].map((q) => projAt(viewAt(t0 + (t1 - t0) * q), [p.lon, p.lat])[0]);
            const fitsR = (px: number) => px + rad + 12 * u + labelW <= W - mx;
            const fitsL = (px: number) => px - rad - 12 * u - labelW >= mx;
            if (!xs.every(fitsR) && (xs.every(fitsL) || (!fitsR(xs[0]) && fitsL(xs[0])))) side = 'left';
          }
          const m = 1 - lab;
          const labelPos: React.CSSProperties =
            side === 'left'
              ? {right: rad + 12 * u, top: 0, transform: `translate(${m * 12 * u}px, -55%)`}
              : side === 'above'
                ? {left: 0, bottom: rad + 6 * u, transform: `translate(-50%, ${m * 8 * u}px)`}
                : side === 'below'
                  ? {left: 0, top: rad + 4 * u, transform: `translate(-50%, ${m * -8 * u}px)`}
                  : side === 'aboveRight'
                    ? {left: rad + 4 * u, bottom: rad + 2 * u, transform: `translate(${m * -10 * u}px, ${m * 8 * u}px)`}
                    : side === 'belowLeft'
                      ? {right: rad + 4 * u, top: rad + 2 * u, transform: `translate(${m * 10 * u}px, ${m * -8 * u}px)`}
                      : {left: rad + 12 * u, top: 0, transform: `translate(${m * -12 * u}px, -55%)`};
          // A camera move can carry a pin toward (or past) the frame edge: fade dot + label out over the
          // last stretch inside the edge instead of drawing a label cut by it. The box is the dot plus the
          // settled label (estimated, deterministic); it is fully opaque while >= ~48u inside the frame,
          // which is inside the 6% safe margin, so a pin placed normally is unaffected.
          const labelH = p.label.split('\n').length * fs * 1.1;
          const dotR = rad + 2 * u;
          const [lx0, ly0] =
            side === 'left'
              ? [x - rad - 12 * u - labelW, y - 0.55 * labelH]
              : side === 'above'
                ? [x - labelW / 2, y - rad - 6 * u - labelH]
                : side === 'below'
                  ? [x - labelW / 2, y + rad + 4 * u]
                  : side === 'aboveRight'
                    ? [x + rad + 4 * u, y - rad - 2 * u - labelH]
                    : side === 'belowLeft'
                      ? [x - rad - 4 * u - labelW, y + rad + 2 * u]
                      : [x + rad + 12 * u, y - 0.55 * labelH];
          const inset = Math.min(
            Math.min(x - dotR, lx0),
            Math.min(y - dotR, ly0),
            W - Math.max(x + dotR, lx0 + labelW),
            H - Math.max(y + dotR, ly0 + labelH),
          );
          const edgeFade = ramp(inset, 8 * u, 48 * u, 0, 1);
          if (edgeFade <= 0) return null;
          return (
            <div
              key={i}
              style={{position: 'absolute', left: x, top: y, opacity: edgeFade * pinOut * (r && p.dimWithRoute !== false ? routeOpacity(r, t) : 1)}}
            >
              <div
                style={{
                  position: 'absolute',
                  // dot of radius `rad` plus its 2 px border (the old outer size), centred on the point
                  left: -rad - 2 * u,
                  top: -rad - 2 * u,
                  width: 2 * rad + 4 * u,
                  height: 2 * rad + 4 * u,
                  boxSizing: 'border-box',
                  borderRadius: '50%',
                  background: big ? accent : DEFAULTS.ink,
                  border: `${2 * u}px solid ${big ? 'rgba(255,255,255,0.85)' : accent}`,
                  boxShadow: `0 0 ${(big ? 18 : 8) * u}px ${accent}`,
                  clipPath: `inset(0 0 ${wipe}% 0)`,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  ...labelPos,
                  opacity: lab,
                  whiteSpace: 'pre',
                  fontFamily: big ? TITLE_FONT : SERIF_FONT,
                  fontWeight: 700,
                  fontSize: fs,
                  lineHeight: 1.1,
                  letterSpacing: big ? '0.06em' : '0.02em',
                  color: DEFAULTS.ink,
                  textShadow: TEXT_SHADOW,
                }}
              >
                {p.label}
              </div>
            </div>
          );
        })}

        {/* ---- callouts: a small anchor square, a leader line, and a plain label ---- */}
        {(cue.callouts ?? []).map((c, i) => {
          if (t < c.atSec) return null;
          const gone = outFade(t, c.untilSec);
          if (gone <= 0) return null;
          const [x, y] = proj([c.lon, c.lat]);
          const f = (t - c.atSec) * fps;
          const pop = f < 5 ? interpolate(f, [0, 5], [0, 1.1]) : ramp(f, 5, 10, 1.1, 1);
          const textIn = ramp(t, c.atSec + 0.45, c.atSec + 0.85, 0, 1, ease);
          const box = calloutBox(c);
          const calloutW = box.w;
          const {lx, ly, left} = calloutPlacement(c, x, y, fr, box.w, box.h);
          const sq = 14 * u;
          return (
            <React.Fragment key={i}>
              <div
                style={{
                  position: 'absolute',
                  left: x - sq / 2,
                  top: y - sq / 2,
                  width: sq,
                  height: sq,
                  background: accent,
                  transform: `rotate(45deg) scale(${pop})`,
                  opacity: gone,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: left ? lx - calloutW : lx,
                  top: ly,
                  width: calloutW,
                  transform: `translateY(-50%) translateX(${(1 - textIn) * (left ? 14 : -14) * u}px)`,
                  textAlign: left ? 'right' : 'left',
                  opacity: textIn * gone,
                }}
              >
                <div
                  style={{
                    height: 2 * u,
                    width: 64 * u,
                    background: accent,
                    opacity: 0.85,
                    marginBottom: 10 * u,
                    marginLeft: left ? 'auto' : 0,
                  }}
                />
                <div
                  style={{
                    fontFamily: TITLE_FONT,
                    fontWeight: 600,
                    fontSize: CALLOUT_FS.title,
                    lineHeight: 1.15,
                    letterSpacing: '0.18em',
                    color: DEFAULTS.ink,
                    textShadow: TEXT_SHADOW,
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {c.title}
                </div>
                {c.label ? (
                  <div
                    style={{
                      fontFamily: SERIF_FONT,
                      fontStyle: 'italic',
                      fontSize: CALLOUT_FS.label,
                      lineHeight: 1.2,
                      color: '#D9CDAE',
                      textShadow: TEXT_SHADOW,
                      marginTop: 5 * u,
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {c.label}
                  </div>
                ) : null}
                {c.note ? (
                  <div
                    style={{
                      fontFamily: SERIF_FONT,
                      fontSize: CALLOUT_FS.note,
                      lineHeight: 1.2,
                      color: '#BFB394',
                      textShadow: TEXT_SHADOW,
                      marginTop: 4 * u,
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {c.note}
                  </div>
                ) : null}
              </div>
            </React.Fragment>
          );
        })}

        {/* ---- portrait squares: coins and busts sit ON the map, kept inside the frame ---- */}
        {(cue.portraits ?? []).map((p, i) => {
          if (t < p.atSec) return null;
          const inP = ramp(t, p.atSec, p.atSec + 0.55, 0, 1, ease) * outFade(t, p.untilSec);
          if (inP <= 0) return null;
          const [x, y] = proj([p.lon, p.lat]);
          // image side plus its 5 px border on each side (the old outer size)
          const s = Math.min(((p.size ?? DEFAULTS.portraitSize) + 10) * u, W - 2 * mx, (yMax - my) * 0.6);
          const nameFs = 30 * u;
          const datesFs = 24 * u;
          const boxW = Math.min(W - 2 * mx, Math.max(s, estWidth(p.name, nameFs, 0.78), p.dates ? estWidth(p.dates, datesFs, 0.52) : 0));
          const boxH = s + 8 * u + nameFs * 1.2 + (p.dates ? datesFs * 1.2 : 0);
          const dxRaw = (p.dx ?? -240) * u;
          const dir = dxRaw < 0 ? -1 : 1;
          const cx = Math.min(W - mx - boxW / 2, Math.max(mx + boxW / 2, x + dxRaw));
          const cy = Math.min(yMax - boxH / 2, Math.max(my + boxH / 2, y + (p.dy ?? 0) * u));
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: cx,
                top: cy,
                width: boxW,
                transform: `translate(-50%, -50%) translateX(${(1 - inP) * 40 * u * dir}px)`,
                opacity: inP,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 8 * u,
                textAlign: 'center',
              }}
            >
              <Img
                src={resolveAsset(p.image)}
                style={{
                  width: s,
                  height: s,
                  objectFit: 'cover',
                  boxSizing: 'border-box',
                  border: `${5 * u}px solid ${accent}`,
                  boxShadow: `0 ${8 * u}px ${26 * u}px rgba(0,0,0,0.6)`,
                }}
              />
              <div style={{fontFamily: TITLE_FONT, fontWeight: 700, fontSize: nameFs, lineHeight: 1.2, color: accent, textShadow: TEXT_SHADOW}}>
                {p.name}
              </div>
              {p.dates && (
                <div
                  style={{
                    fontFamily: SERIF_FONT,
                    fontWeight: 600,
                    fontSize: datesFs,
                    lineHeight: 1.2,
                    color: DEFAULTS.ink,
                    textShadow: TEXT_SHADOW,
                    marginTop: -6 * u,
                  }}
                >
                  {p.dates}
                </div>
              )}
            </div>
          );
        })}

        {/* ---- title block, top-right, wraps inside the safe margin. A top-corner credit ('tl' or
             'tr') takes the top row of the same column, on its own side, and the title sits under it,
             so the two never overprint and the credit never moves as titles come and go ---- */}
        {(activeTitle || creditTop) && (
          <div
            style={{
              position: 'absolute',
              right: mx,
              top: my,
              // full safe width when a credit shares the column, so a 'tl' credit can sit at the left margin
              ...(creditTop ? {left: mx} : {maxWidth: W - 2 * mx}),
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-end',
              gap: 12 * u,
            }}
          >
            {creditTop ? (
              <div style={{...creditStyle, maxWidth: '100%', alignSelf: corner === 'tl' ? 'flex-start' : 'flex-end'}}>{credit}</div>
            ) : null}
            {activeTitle && (
              <div style={{maxWidth: '100%', textAlign: 'right'}}>
                <div
                  style={{
                    fontFamily: TITLE_FONT,
                    fontWeight: 900,
                    fontSize: 60 * u,
                    lineHeight: 1.1,
                    letterSpacing: '0.04em',
                    color: accent,
                    textShadow: TEXT_SHADOW,
                  }}
                >
                  <Typed
                    text={activeTitle.text}
                    p={ramp(t, activeTitle.atSec ?? 0, (activeTitle.atSec ?? 0) + (st.typeOnSec ?? DEFAULTS.typeOnSec), 0, 1)}
                  />
                </div>
                {activeTitle.subtitle && (
                  <div
                    style={{
                      fontFamily: SERIF_FONT,
                      fontStyle: 'italic',
                      fontWeight: 600,
                      fontSize: 32 * u,
                      lineHeight: 1.2,
                      marginTop: 4 * u,
                      color: DEFAULTS.ink,
                      textShadow: TEXT_SHADOW,
                      opacity: ramp(t, (activeTitle.atSec ?? 0) + 0.6, (activeTitle.atSec ?? 0) + 1.2, 0, 1),
                    }}
                  >
                    {activeTitle.subtitle}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ---- timeline band along the bottom (carries the credit) ---- */}
        {cue.timeline && <TimelineBand tl={cue.timeline} t={t} f={fr} accent={accent} credit={credit} />}

        {/* ---- standalone source credit, in a bottom corner inside the safe margin, on a faint scrim ('tl'/'tr' sit in the title column above) ---- */}
        {!cue.timeline && credit && !creditTop ? (
          <div
            style={{
              position: 'absolute',
              ...(corner.endsWith('l') ? {left: mx} : {right: mx}),
              ...(corner.startsWith('t') ? {top: my} : {bottom: my}),
              maxWidth: W - 2 * mx,
              ...creditStyle,
            }}
          >
            {credit}
          </div>
        ) : null}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const TimelineBand: React.FC<{tl: MapTimeline; t: number; f: Frame; accent: string; credit: string}> = ({tl, t, f, accent, credit}) => {
  const {W, H, u, mx} = f;
  // rows: credit (top), highlight label, the year line, tick labels (lineHeight 1.2, so the tick row
  // ends 36 px below its top, i.e. 36 px above the band's bottom edge before the lift)
  const fs = TIMELINE_FS * u;
  const {band, lift, bandTop} = timelineBandTop(f);
  const ticks = [...tl.ticks].sort((a, b) => a - b);
  const widest = ticks.reduce((w, yr) => Math.max(w, estWidth(fmtYear(yr), fs, 0.55)), 0);
  // end ticks' labels are centred on them, so keep half the widest label inside the side margin too
  const x0 = Math.min(W / 2 - 1, Math.max(mx + widest / 2, mx + 40 * u, 150 * u));
  const x1 = W - x0;
  const y = bandTop + 84 * u;
  const range = tl.to - tl.from;
  const X = (yr: number) => (range === 0 ? (x0 + x1) / 2 : x0 + ((yr - tl.from) / range) * (x1 - x0));
  const hl = tl.highlight;
  const hlP = hl ? ramp(t, hl.atSec ?? 0, (hl.atSec ?? 0) + 0.7, 0, 1, ease) : 0;
  const keys = [...(tl.marker ?? [])].sort((a, b) => a.atSec - b.atSec);
  const markerYear =
    keys.length === 0
      ? null
      : keys.length === 1
        ? keys[0].year
        : safeInterpolate(t, keys.map((m) => m.atSec), keys.map((m) => m.year), {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease});
  // Tick labels: thin them out (every n-th) when neighbours would collide on a narrow frame.
  const minGap = ticks.length > 1 ? Math.min(...ticks.slice(1).map((yr, i) => Math.abs(X(yr) - X(ticks[i])))) : Infinity;
  const every = minGap > 0 && Number.isFinite(minGap) ? Math.max(1, Math.ceil((widest + 16 * u) / minGap)) : 1;
  const tickInk = '#d9ceb4';
  return (
    <>
      <div style={{position: 'absolute', left: 0, right: 0, top: bandTop, height: band + lift, background: 'rgba(12,10,14,0.8)'}} />
      <svg width={W} height={H} style={{position: 'absolute', inset: 0}}>
        <line x1={x0} x2={x1} y1={y} y2={y} stroke={tickInk} strokeOpacity={0.7} strokeWidth={3 * u} />
        {ticks.map((yr) => (
          <line key={yr} x1={X(yr)} x2={X(yr)} y1={y - 8 * u} y2={y + 8 * u} stroke={tickInk} strokeOpacity={0.8} strokeWidth={2 * u} />
        ))}
        {hl && hlP > 0 && (
          <rect
            x={Math.min(X(hl.from), X(hl.to))}
            y={y - 6 * u}
            width={Math.abs(X(hl.to) - X(hl.from)) * hlP}
            height={16 * u}
            fill={accent}
          />
        )}
        {markerYear !== null && <circle cx={X(markerYear)} cy={y} r={13 * u} fill="#fff4d6" stroke={accent} strokeWidth={3 * u} />}
      </svg>
      {ticks.map((yr, i) =>
        i % every === 0 ? (
          <div
            key={yr}
            style={{
              position: 'absolute',
              left: X(yr),
              top: y + 14 * u,
              transform: 'translateX(-50%)',
              fontFamily: SERIF_FONT,
              fontWeight: 600,
              fontSize: fs,
              lineHeight: 1.2,
              color: '#e6dcc2',
              whiteSpace: 'nowrap',
            }}
          >
            {fmtYear(yr)}
          </div>
        ) : null,
      )}
      {hl?.label && (
        <div
          style={{
            position: 'absolute',
            left: (() => {
              const half = Math.min(estWidth(hl.label, fs, 0.8), W - 2 * mx) / 2;
              return Math.min(W - mx - half, Math.max(mx + half, (X(hl.from) + X(hl.to)) / 2));
            })(),
            top: y - 44 * u,
            transform: 'translateX(-50%)',
            opacity: hlP,
            fontFamily: TITLE_FONT,
            fontWeight: 700,
            fontSize: fs,
            color: accent,
            whiteSpace: 'nowrap',
          }}
        >
          {hl.label}
        </div>
      )}
      {/* source credit: its own row along the top of the band, clear of the highlight label and tick labels */}
      {credit ? (
        <div
          style={{
            position: 'absolute',
            left: mx,
            top: bandTop + 6 * u,
            maxWidth: W - 2 * mx,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            fontFamily: SERIF_FONT,
            fontSize: 17 * u,
            color: 'rgba(230,222,200,0.6)',
          }}
        >
          {credit}
        </div>
      ) : null}
    </>
  );
};
