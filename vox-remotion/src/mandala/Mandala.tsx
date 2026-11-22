// The mandala itself: one SVG centred on 0,0, scaled to whatever square it is given. The design is laid out in
// 1080 units but the viewBox is 1200 wide, so the mandala fills about 90% of the shorter side and keeps a
// calm margin (also clear of YouTube / Shorts overlays) even at the top of its breath.
import {evolvePath, interpolatePath} from '@remotion/paths';
import React, {useMemo} from 'react';
import {Easing, interpolateColors, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {OM, OM_FONT, useOmFont} from './font';
import {circlePath, lotus, type Petal, polar, polygonPath, ray, starPath, sunRay, tipOf} from './geometry';
import {CENTER, COLORS, drawInProgress, exitProgress, fillProgress, MIDDLE, ramp, RING, RINGS, windowed} from './theme';

const range = (n: number) => Array.from({length: n}, (_, i) => i);
const VIEW = 600; // half of the viewBox

// ---------------------------------------------------------------------------------------------
// Geometry, built once. Radii are in design units (1 unit = 1 px in a 1080 square before the 0.9 fit).
// Every petal's base corners sit exactly on its supporting circle, so the circle stroke closes the base.
const G = {
  omRing: 54,
  shatkona: polygonPath(3, 108),
  circle112: circlePath(112),
  lotus12: lotus(112, 170, 28),
  lotus12Vein: 'M 0 -154 L 0 -122',
  dots24: {r: 180, size: 3.4},
  star16: starPath(16, 188, 216),
  circle222: circlePath(223),
  lotus8: lotus(223, 306, 62),
  lotus8Inner: lotus(242, 290, 36),
  leaf8: ray(223, 292, 15),
  dots32: {r: 314, size: 3.6},
  wave32: starPath(32, 322, 339, 0.9),
  circle348: circlePath(348),
  outerLotus: lotus(348, 432, 66),
  outerRay: sunRay(348, 453, 52),
  outerLotusInner: lotus(366, 412, 38),
  outerRayInner: sunRay(366, 430, 28),
  circle449: circlePath(449),
  dots48: {r: 459, size: 2.4},
  crown32: starPath(32, 467, 490),
};

// Slow rotation per ring, degrees per second, alternating directions. Nothing spins fast.
const SPIN = [2.4, 0, -1.6, 2.0, 0.9, 0, -1.1, 1.5, -0.6, 0, 0.7, 0, -0.9, 0.45];

// ---------------------------------------------------------------------------------------------
// Drawing primitives

type StrokeStyle = {color: string; width: number; opacity?: number};

/** One outline drawn to `p` with evolvePath. Hidden at 0 (a round cap on an empty dash still shows a dot). */
const Drawn: React.FC<{d: string; p: number} & StrokeStyle> = ({d, p, color, width, opacity = 1}) => {
  if (p <= 0.002) return null;
  const evo = p >= 0.998 ? null : evolvePath(p, d);
  return (
    <path
      d={d}
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeOpacity={opacity}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray={evo?.strokeDasharray}
      strokeDashoffset={evo?.strokeDashoffset}
    />
  );
};

/** A bright point riding the pen tip while a stroke draws in. `at` places it, `o` is its brightness. */
const Spark: React.FC<{d: string; at: number; o: number; size?: number}> = ({d, at, o, size = 2.6}) => {
  if (o <= 0.01) return null;
  const tip = tipOf(d, at);
  if (!tip) return null;
  return (
    <>
      <circle cx={tip.x} cy={tip.y} r={size * 3.2} fill="url(#mSpark)" opacity={o * 0.8} />
      <circle cx={tip.x} cy={tip.y} r={size} fill={COLORS.goldPale} opacity={o} />
    </>
  );
};

/** Spark brightness over a stroke's whole draw: swells in, and has faded to nothing by the time it closes. */
const sparkLevel = (p: number) => (p <= 0 || p >= 1 ? 0 : Math.sin(Math.PI * p) ** 0.6);

/**
 * A closed shape that starts at 12 o'clock and is mirror-symmetric (circle, star, polygon) is drawn as two
 * halves at once, clockwise and mirrored, meeting at 6 o'clock, so the symmetry holds while it draws.
 * The two sparks are placed at each half's tip but fade with the whole stroke, so they are gone when the
 * halves meet instead of blinking off at full brightness.
 */
const MirrorDrawn: React.FC<{d: string; p: number; exit?: number; pieces?: number; spark?: boolean} & StrokeStyle> = ({
  d,
  p,
  exit = 0,
  pieces = 24,
  spark,
  ...style
}) => {
  if (exit > 0.001) return <Retract d={d} e={exit} pieces={pieces} {...style} />;
  if (p >= 0.998) return <Drawn d={d} p={1} {...style} />;
  const half = p * 0.5;
  const o = spark ? sparkLevel(p) : 0;
  return (
    <>
      <Drawn d={d} p={half} {...style} />
      <g transform="scale(-1 1)">
        <Drawn d={d} p={half} {...style} />
      </g>
      {o > 0.01 ? (
        <>
          <Spark d={d} at={half} o={o} />
          <g transform="scale(-1 1)">
            <Spark d={d} at={half} o={o} />
          </g>
        </>
      ) : null}
    </>
  );
};

/**
 * The exit of a circle or star: instead of retracting towards 12 o'clock (which left a lone arc hanging over
 * the top), the outline breaks into `pieces` equal arcs that each shrink about their own centre, all around
 * the ring at once, while the stroke fades, thins and drifts slightly inwards. `pathLength` makes the dash
 * cells exact, so every piece is identical and the ring stays symmetric; the light is gone before the
 * pieces become dots. For a star with `pieces` equal to its points, each cell runs tip to tip, so the
 * pieces gather into the valleys.
 */
const Retract: React.FC<{d: string; e: number; pieces: number} & StrokeStyle> = ({d, e, pieces, color, width, opacity = 1}) => {
  if (e >= 0.995) return null;
  const cell = 100;
  const dash = cell * (1 - e);
  const fade = (1 - e) ** 1.6 * (1 - Math.min(1, Math.max(0, (e - 0.8) / 0.18)));
  if (fade <= 0.004) return null;
  return (
    <path
      d={d}
      pathLength={cell * pieces}
      fill="none"
      stroke={color}
      strokeWidth={width * (1 - 0.35 * e)}
      strokeOpacity={opacity * fade}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray={`${dash.toFixed(3)} ${(cell - dash).toFixed(3)}`}
      strokeDashoffset={(-(cell - dash) / 2).toFixed(3)}
      transform={`scale(${(1 - 0.04 * e).toFixed(4)})`}
    />
  );
};

/**
 * One petal: both sides are drawn from the tip down to the base corners together, so the silhouette reads
 * as a pointed petal from the first frames; once complete, one open outline (the circle closes the base).
 */
const PetalOutline: React.FC<{petal: Petal; p: number; spark?: boolean} & StrokeStyle> = ({petal, p, spark, ...style}) => {
  if (p >= 0.998) return <Drawn d={petal.outline} p={1} {...style} />;
  const o = spark ? sparkLevel(p) : 0;
  return (
    <>
      <Drawn d={petal.right} p={p} {...style} />
      <Drawn d={petal.left} p={p} {...style} />
      {o > 0.01 ? (
        <>
          <Spark d={petal.right} at={p} o={o} size={2} />
          <Spark d={petal.left} at={p} o={o} size={2} />
        </>
      ) : null}
    </>
  );
};

/** A ring that leaves by dissolving: fades out while drifting slightly inwards (no fragments). */
const Dissolve: React.FC<{exit: number; children: React.ReactNode}> = ({exit, children}) => {
  if (exit >= 0.999) return null;
  if (exit <= 0.001) return <>{children}</>;
  return (
    <g opacity={1 - exit} transform={`scale(${(1 - 0.06 * exit).toFixed(4)})`}>
      {children}
    </g>
  );
};

/**
 * Petal fill in each petal's own box (before rotation): a light glowing from the belly, clear at the base and
 * the edges, so the indigo stays deep and the gold lines carry the shape. One gradient per petal ring, driven
 * by that ring's fill: the light is kindled in the belly first (a small, already bright saffron core) and then
 * spreads outwards and pales to gold, instead of the whole petal fading up as a thin tan veil over the indigo.
 * At fill = 1 it is exactly the held look. The same path runs backwards as the fill goes out.
 */
const PetalGlow: React.FC<{id: string; fill: number}> = ({id, fill}) => {
  const f = Math.min(1, Math.max(0, fill));
  const t = Math.min(1, f / 0.32);
  const core = t * t * (3 - 2 * t);
  const grow = 0.22 + 0.78 * (1 - (1 - f) ** 2);
  return (
    <radialGradient id={id} cx="0.5" cy="0.6" r={(0.55 * grow).toFixed(4)} fx="0.5" fy="0.66">
      <stop offset="0" stopColor={interpolateColors(f, [0, 0.6, 1], [COLORS.saffron, COLORS.goldLight, COLORS.goldLight])} stopOpacity={0.5 * core} />
      <stop offset="0.38" stopColor={interpolateColors(f, [0, 1], [COLORS.vermilion, COLORS.saffron])} stopOpacity={0.3 * core} />
      <stop offset="0.75" stopColor={COLORS.vermilion} stopOpacity={0.08 * f} />
      <stop offset="1" stopColor={COLORS.vermilion} stopOpacity={0} />
    </radialGradient>
  );
};

const Rotated: React.FC<{deg: number; children: React.ReactNode}> = ({deg, children}) => (
  <g transform={deg === 0 ? undefined : `rotate(${deg.toFixed(3)})`}>{children}</g>
);

/** Dots that pop in one after another around the ring (gentle spring); they leave with their ring's Dissolve. */
const DotRing: React.FC<{
  n: number;
  r: number;
  size: number;
  ring: number;
  colors: string[];
  boost?: (deg: number) => number;
}> = ({n, r, size, ring, colors, boost}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = RING[ring];
  return (
    <>
      {range(n).map((i) => {
        const start = t.in + (i / n) * t.inDur;
        const pop = spring({frame: frame - start, fps, config: {damping: 13, stiffness: 150, mass: 0.6}});
        const s = pop;
        if (s <= 0.01) return null;
        const deg = (i * 360) / n;
        const {x, y} = polar(r, deg);
        const b = boost ? boost(deg) : 0;
        return <circle key={i} cx={x} cy={y} r={size * s * (1 + 0.9 * b)} fill={colors[i % colors.length]} opacity={Math.min(1, s * 1.4)} />;
      })}
    </>
  );
};

// ---------------------------------------------------------------------------------------------

const wrap180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

export const Mandala: React.FC<{size: number}> = ({size}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const ink = useOmFont();
  const sec = frame / fps;

  /** Outline that draws in (circles and stars then leave through Retract, petal rings through Dissolve). */
  const pIn = (ring: number) => drawInProgress(frame, RING[ring]);
  /** A detail of a ring that starts drawing `delay` frames after it. */
  const pLate = (ring: number, delay: number, dur: number) => drawInProgress(frame, {...RING[ring], in: RING[ring].in + delay, inDur: dur});
  const exit = (ring: number) => exitProgress(frame, RING[ring]);
  const fillT = (ring: number) => fillProgress(frame, RING[ring]);
  const drawingIn = (ring: number) => frame < RING[ring].in + RING[ring].inDur;
  const spin = (ring: number) => SPIN[ring] * sec;

  // --- 6.5-11.5 s: hold, breath, shimmer, morph ----------------------------------------------
  const breathEnv = windowed(frame, MIDDLE.breathStart, 24, MIDDLE.breathEnd, 50);
  const breathPhase = Math.max(0, frame - MIDDLE.breathStart) / MIDDLE.breathPeriod;
  const breath = 1 + 0.022 * breathEnv * (0.5 - 0.5 * Math.cos(2 * Math.PI * breathPhase));

  const shimmerEnv = windowed(frame, MIDDLE.shimmerStart, 26, MIDDLE.shimmerStart + MIDDLE.shimmerDur - 30, 30);
  const shimmerAngle = -60 + 420 * ramp(frame, MIDDLE.shimmerStart, MIDDLE.shimmerDur, Easing.bezier(0.45, 0.1, 0.55, 0.9));
  /** Light at a screen angle (deg), 0..1: a soft sweep about 50 degrees wide. */
  const shimmerAt = (deg: number) => {
    if (shimmerEnv <= 0) return 0;
    const d = wrap180(deg - shimmerAngle);
    return shimmerEnv * Math.exp(-((d / 26) ** 2));
  };

  const morph = ramp(frame, MIDDLE.morphTo, MIDDLE.morphDur) - ramp(frame, MIDDLE.morphBack, MIDDLE.morphDur);
  const outer = useMemo(() => {
    const blend = (a: Petal, b: Petal): Petal =>
      morph <= 0.0005
        ? a
        : morph >= 0.9995
          ? b
          : {
              right: a.right,
              left: a.left,
              outline: interpolatePath(morph, a.outline, b.outline),
              full: interpolatePath(morph, a.full, b.full),
            };
    return {main: blend(G.outerLotus, G.outerRay), inner: blend(G.outerLotusInner, G.outerRayInner)};
  }, [morph]);

  // --- Centre: bindu, its release into the Om ring, and the gather back at the end -----------
  const bloom = spring({frame, fps, config: {damping: 11, stiffness: 120, mass: 0.7}});
  const release = ramp(frame, CENTER.releaseStart, CENTER.releaseDur, Easing.bezier(0.3, 0, 0.2, 1));
  const gather = ramp(frame, CENTER.gatherStart, CENTER.gatherDur, Easing.bezier(0.55, 0, 0.45, 1));
  const omRingR = 14 + (G.omRing - 14) * release - (G.omRing - 14) * gather;
  const omRingOpacity = Math.min(1, release * 2.5) * (1 - ramp(frame, CENTER.gatherStart + 8, 10));
  // Start: the bindu shrinks and fades quickly as it releases into the ring, gone before the Om is half in.
  const binduHandOff = ramp(frame, 22, 14);
  // End: it re-forms with a small eased swell and comes to rest at exactly its frame-0 size, with zero
  // velocity, so the loop point has no corner (frame 0's spring also starts from rest).
  const back = ramp(frame, CENTER.binduBack, 16);
  const swell = Math.sin(Math.PI * ramp(frame, CENTER.binduBack, 16, (t) => t)) ** 2;
  const atEnd = frame >= CENTER.binduBack - 2;
  const binduR = atEnd ? 4 * back + 3 * swell : (4 + 10 * bloom) * (1 - 0.55 * release) * (1 - 0.7 * binduHandOff);
  const binduOpacity = atEnd ? ramp(frame, CENTER.binduBack, 10) : 1 - binduHandOff;
  const omIn = ramp(frame, CENTER.omIn, CENTER.omInDur, Easing.bezier(0.33, 0, 0.2, 1));
  const omOut = ramp(frame, CENTER.omOut, CENTER.omOutDur);
  // The glyph is tied to the ring: its scale follows omRingR (with a margin), so while the ring grows at the
  // start and shrinks at the end the Om always sits inside it, and it is faint while the ring is small.
  const OM_MARGIN = 8;
  const omFit = Math.min(1, Math.max(0, (omRingR - OM_MARGIN) / (G.omRing - OM_MARGIN)));
  const omOpacity = omIn * (1 - omOut) * omFit ** 1.5;
  const omScale = (0.93 + 0.07 * omIn - 0.05 * omOut) * omFit;
  // When the rings have gone, the Om rests a moment in a warm glow before gathering back into the bindu.
  const finalGlow = windowed(frame, 392, 26, CENTER.omOut, 18);

  // Om placement from its measured ink box: ink about 76 units tall, centred on 0,0.
  const om = ink
    ? (() => {
        const k = 76 / (ink.ascent + ink.descent);
        return {fontSize: 100 * k, x: ((ink.left - ink.right) / 2) * k, y: ((ink.ascent - ink.descent) / 2) * k + 1.5};
      })()
    : null;

  const outerSpin = spin(RINGS.outer16);
  const dots48Spin = spin(RINGS.dots48);
  const shatkonaExit = exit(RINGS.shatkona);

  return (
    <svg width={size} height={size} viewBox={`${-VIEW} ${-VIEW} ${VIEW * 2} ${VIEW * 2}`} style={{display: 'block', overflow: 'visible'}}>
      <defs>
        {/* One glow for the whole mandala: a tight halo and a wide soft one under the crisp lines. */}
        <filter id="mGlow" filterUnits="userSpaceOnUse" x={-VIEW} y={-VIEW} width={VIEW * 2} height={VIEW * 2} colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation={2.4} result="near" />
          <feGaussianBlur in="SourceGraphic" stdDeviation={8} result="far" />
          <feColorMatrix in="far" type="matrix" values="1 0 0 0 0  0 0.9 0 0 0  0 0 0.75 0 0  0 0 0 0.6 0" result="farWarm" />
          <feMerge>
            <feMergeNode in="farWarm" />
            <feMergeNode in="near" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        {/* Petal fill in each petal's own box (before rotation): a light glowing from the belly, clear at the
            base and the edges, so the indigo stays deep and the gold lines carry the shape. */}
        <PetalGlow id="mPetal2" fill={fillT(RINGS.lotus12)} />
        <PetalGlow id="mPetal6" fill={fillT(RINGS.lotus8)} />
        <PetalGlow id="mPetal10" fill={fillT(RINGS.outer16)} />
        <linearGradient id="mLeaf" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor={COLORS.vermilion} stopOpacity={0.7} />
          <stop offset="1" stopColor={COLORS.saffron} stopOpacity={0.12} />
        </linearGradient>
        {/* Travelling light: brightest towards the petal's tip and centre line, added on top. */}
        <radialGradient id="mShine" cx="0.5" cy="0.35" r="0.6">
          <stop offset="0" stopColor={COLORS.goldPale} stopOpacity={0.55} />
          <stop offset="0.5" stopColor={COLORS.goldLight} stopOpacity={0.18} />
          <stop offset="1" stopColor={COLORS.goldLight} stopOpacity={0} />
        </radialGradient>
        {/* Star bands: clear at the inner circle, warm only towards the points. */}
        <radialGradient id="mStar16" gradientUnits="userSpaceOnUse" cx={0} cy={0} r={216}>
          <stop offset={188 / 216} stopColor={COLORS.saffron} stopOpacity={0} />
          <stop offset="1" stopColor={COLORS.saffron} stopOpacity={0.45} />
        </radialGradient>
        <radialGradient id="mCrown" gradientUnits="userSpaceOnUse" cx={0} cy={0} r={490}>
          <stop offset={466 / 490} stopColor={COLORS.saffron} stopOpacity={0} />
          <stop offset="1" stopColor={COLORS.saffron} stopOpacity={0.4} />
        </radialGradient>
        <radialGradient id="mSpark">
          <stop offset="0" stopColor={COLORS.goldPale} stopOpacity={0.9} />
          <stop offset="1" stopColor={COLORS.goldLight} stopOpacity={0} />
        </radialGradient>
        <radialGradient id="mBinduHalo">
          <stop offset="0" stopColor={COLORS.goldLight} stopOpacity={0.75} />
          <stop offset="0.45" stopColor={COLORS.saffron} stopOpacity={0.25} />
          <stop offset="1" stopColor={COLORS.saffron} stopOpacity={0} />
        </radialGradient>
        {/* Warm heart behind the Om, fading out before the ring. */}
        <radialGradient id="mOmDisc">
          <stop offset="0" stopColor={COLORS.saffron} stopOpacity={0.2} />
          <stop offset="0.55" stopColor={COLORS.amberDeep} stopOpacity={0.16} />
          <stop offset="1" stopColor={COLORS.amberDeep} stopOpacity={0} />
        </radialGradient>
        <linearGradient id="mOm" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={COLORS.goldPale} />
          <stop offset="0.55" stopColor={COLORS.goldLight} />
          <stop offset="1" stopColor={COLORS.gold} />
        </linearGradient>
      </defs>

      <g filter="url(#mGlow)">
        <g transform={`scale(${breath.toFixed(5)})`}>
          {/* 13 · crown of 32 sun points */}
          <Rotated deg={spin(RINGS.crown32)}>
            <path d={G.crown32} fill="url(#mCrown)" fillOpacity={fillT(RINGS.crown32)} />
            <MirrorDrawn d={G.crown32} p={pIn(RINGS.crown32)} exit={exit(RINGS.crown32)} pieces={32} color={COLORS.gold} width={1.5} spark={drawingIn(RINGS.crown32)} />
          </Rotated>

          {/* 12 · 48 small dots, brightened as the shimmer passes */}
          <Dissolve exit={exit(RINGS.dots48)}>
            <Rotated deg={dots48Spin}>
              <DotRing
                n={48}
                r={G.dots48.r}
                size={G.dots48.size}
                ring={RINGS.dots48}
                colors={[COLORS.goldLight]}
                boost={(deg) => shimmerAt(deg + dots48Spin)}
              />
            </Rotated>
          </Dissolve>

          {/* 11 · circle */}
          <MirrorDrawn d={G.circle449} p={pIn(RINGS.circle449)} exit={exit(RINGS.circle449)} pieces={32} color={COLORS.gold} width={1.6} spark={drawingIn(RINGS.circle449)} />

          {/* 10 · 16 outer lotus petals: these morph into sun rays and back */}
          <Dissolve exit={exit(RINGS.outer16)}>
            <Rotated deg={outerSpin}>
              {range(16).map((i) => {
                const deg = i * 22.5;
                const light = shimmerAt(deg + outerSpin);
                const fill = fillT(RINGS.outer16);
                const accent = polar(376 + 26 * morph, 0);
                return (
                  <g key={i} transform={`rotate(${deg})`}>
                    {/* a faint ghost of the lotus stays under the rays so the band never empties */}
                    {morph > 0.001 ? <path d={G.outerLotus.full} fill="url(#mPetal10)" fillOpacity={0.18 * morph} /> : null}
                    {fill > 0.001 ? <path d={outer.main.full} fill="url(#mPetal10)" fillOpacity={0.9} /> : null}
                    {light > 0.01 ? <path d={outer.main.full} fill="url(#mShine)" fillOpacity={light} style={{mixBlendMode: 'screen'}} /> : null}
                    <PetalOutline petal={outer.main} p={pIn(RINGS.outer16)} color={COLORS.gold} width={2.3} spark={drawingIn(RINGS.outer16)} />
                    <PetalOutline petal={outer.inner} p={pLate(RINGS.outer16, 14, 36)} color={COLORS.goldLight} width={1.1} opacity={0.85} />
                    <circle cx={accent.x} cy={accent.y} r={3.2 * fill} fill={COLORS.vermilion} />
                    {light > 0.01 ? (
                      <path d={outer.main.outline} fill="none" stroke={COLORS.goldPale} strokeWidth={2.3} strokeOpacity={Math.min(0.7, light * 0.8)} strokeLinecap="round" />
                    ) : null}
                  </g>
                );
              })}
            </Rotated>
          </Dissolve>

          {/* 9 · circle */}
          <MirrorDrawn d={G.circle348} p={pIn(RINGS.circle348)} exit={exit(RINGS.circle348)} pieces={32} color={COLORS.gold} width={1.4} spark={drawingIn(RINGS.circle348)} />

          {/* 8 · wavy band: a 32-point star with rounded edges (path re-started on its top crest) */}
          <Rotated deg={spin(RINGS.wave32)}>
            <MirrorDrawn d={G.wave32} p={pIn(RINGS.wave32)} exit={exit(RINGS.wave32)} pieces={32} color={COLORS.goldLight} width={1.3} opacity={0.9} spark={drawingIn(RINGS.wave32)} />
          </Rotated>

          {/* 7 · 32 saffron and vermilion dots */}
          <Dissolve exit={exit(RINGS.dots32)}>
            <Rotated deg={spin(RINGS.dots32)}>
              <DotRing n={32} r={G.dots32.r} size={G.dots32.size} ring={RINGS.dots32} colors={[COLORS.saffron, COLORS.vermilion]} />
            </Rotated>
          </Dissolve>

          {/* 6 · 8 large lotus petals with an inner outline, 8 leaves between them */}
          <Dissolve exit={exit(RINGS.lotus8)}>
            <Rotated deg={spin(RINGS.lotus8)}>
              {range(8).map((i) => {
                const fill = fillT(RINGS.lotus8);
                return (
                  <React.Fragment key={i}>
                    <g transform={`rotate(${i * 45 + 22.5})`}>
                      <path d={G.leaf8.full} fill="url(#mLeaf)" fillOpacity={0.8 * fill} />
                      <PetalOutline petal={G.leaf8} p={pLate(RINGS.lotus8, 22, 32)} color={COLORS.goldLight} width={1.3} />
                    </g>
                    <g transform={`rotate(${i * 45})`}>
                      {fill > 0.001 ? <path d={G.lotus8.full} fill="url(#mPetal6)" /> : null}
                      <PetalOutline petal={G.lotus8} p={pIn(RINGS.lotus8)} color={COLORS.gold} width={2.4} spark={drawingIn(RINGS.lotus8)} />
                      <PetalOutline petal={G.lotus8Inner} p={pLate(RINGS.lotus8, 14, 36)} color={COLORS.saffron} width={1.4} />
                    </g>
                  </React.Fragment>
                );
              })}
            </Rotated>
          </Dissolve>

          {/* 5 · circle */}
          <MirrorDrawn d={G.circle222} p={pIn(RINGS.circle222)} exit={exit(RINGS.circle222)} pieces={24} color={COLORS.gold} width={1.4} spark={drawingIn(RINGS.circle222)} />

          {/* 4 · 16-point star, warm only towards its points */}
          <Rotated deg={spin(RINGS.star16)}>
            <path d={G.star16} fill="url(#mStar16)" fillOpacity={fillT(RINGS.star16)} />
            <MirrorDrawn d={G.star16} p={pIn(RINGS.star16)} exit={exit(RINGS.star16)} pieces={16} color={COLORS.goldLight} width={1.5} spark={drawingIn(RINGS.star16)} />
          </Rotated>

          {/* 3 · 24 dots, vermilion and gold */}
          <Dissolve exit={exit(RINGS.dots24)}>
            <Rotated deg={spin(RINGS.dots24)}>
              <DotRing n={24} r={G.dots24.r} size={G.dots24.size} ring={RINGS.dots24} colors={[COLORS.vermilion, COLORS.goldLight]} />
            </Rotated>
          </Dissolve>

          {/* 2 · 12 inner lotus petals with a vein */}
          <Dissolve exit={exit(RINGS.lotus12)}>
            <Rotated deg={spin(RINGS.lotus12)}>
              {range(12).map((i) => (
                <g key={i} transform={`rotate(${i * 30})`}>
                  {fillT(RINGS.lotus12) > 0.001 ? <path d={G.lotus12.full} fill="url(#mPetal2)" /> : null}
                  <PetalOutline petal={G.lotus12} p={pIn(RINGS.lotus12)} color={COLORS.gold} width={2.1} spark={drawingIn(RINGS.lotus12)} />
                  <Drawn d={G.lotus12Vein} p={pLate(RINGS.lotus12, 18, 24)} color={COLORS.goldLight} width={1.1} opacity={0.8} />
                </g>
              ))}
            </Rotated>
          </Dissolve>

          {/* 1 · circle */}
          <MirrorDrawn d={G.circle112} p={pIn(RINGS.circle112)} exit={exit(RINGS.circle112)} pieces={16} color={COLORS.goldLight} width={1.4} spark={drawingIn(RINGS.circle112)} />

          {/* 0 · shatkona: two interlaced triangles (makePolygon), their sides tangent to the Om ring.
              At the end it contracts evenly into the Om ring and fades, staying symmetric. */}
          {shatkonaExit < 0.999 ? (
            <g opacity={1 - shatkonaExit} transform={shatkonaExit > 0 ? `scale(${(1 - 0.5 * shatkonaExit).toFixed(4)})` : undefined}>
              <Rotated deg={spin(RINGS.shatkona)}>
                <MirrorDrawn d={G.shatkona} p={pIn(RINGS.shatkona)} color={COLORS.goldLight} width={1.6} spark={drawingIn(RINGS.shatkona)} />
                <g transform="rotate(180)">
                  <MirrorDrawn d={G.shatkona} p={pIn(RINGS.shatkona)} color={COLORS.saffron} width={1.6} spark={drawingIn(RINGS.shatkona)} />
                </g>
              </Rotated>
            </g>
          ) : null}

          {/* Centre: the bindu blooms, releases into the ring around Om, and gathers back at the end */}
          {finalGlow > 0.005 ? <circle r={150} fill="url(#mBinduHalo)" opacity={0.55 * finalGlow} /> : null}
          {omRingOpacity > 0.005 && omRingR > 2 ? <circle r={omRingR - 1} fill="url(#mOmDisc)" opacity={omRingOpacity} /> : null}
          {omRingOpacity > 0.005 ? <circle r={omRingR} fill="none" stroke={COLORS.goldLight} strokeWidth={2} opacity={omRingOpacity} /> : null}
          {om && omOpacity > 0.003 ? (
            <g opacity={omOpacity} transform={`scale(${omScale.toFixed(4)})`}>
              <text x={om.x} y={om.y} fontFamily={OM_FONT} fontSize={om.fontSize} fill="url(#mOm)">
                {OM}
              </text>
            </g>
          ) : null}
          {binduOpacity > 0.005 && binduR > 0.05 ? (
            <>
              <circle r={binduR * 3.4} fill="url(#mBinduHalo)" opacity={binduOpacity} />
              <circle r={binduR} fill={COLORS.vermilion} opacity={binduOpacity} />
              <circle r={binduR * 0.42} fill={COLORS.saffron} opacity={binduOpacity * 0.8} />
            </>
          ) : null}
        </g>
      </g>
    </svg>
  );
};
