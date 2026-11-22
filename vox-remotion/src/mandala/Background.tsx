// Full-frame backdrop: deep indigo radial, a warm glow and haze that follow the mandala, an outer aura of
// rings, a lotus garland and dotted rings that fills the extra space of portrait / landscape, a twinkling
// star field, slow gold dust and a fine static grain that breaks up gradient banding.
// Every motion here runs a whole number of cycles in 15 s, so the background loops seamlessly.
import React from 'react';
import {AbsoluteFill, useCurrentFrame, useVideoConfig} from 'remotion';
import {lotus} from './geometry';
import {COLORS, hash, MANDALA_FRAMES, windowed} from './theme';

// A small lotus motif for the garland, pointing outwards (built once, in units of the shorter side S / 1000).
const GARLAND_PETAL = lotus(560, 610, 15).outline;
const GARLAND_FULL = lotus(560, 610, 15).full;
// A second, larger garland of 48 lotuses that only falls inside the frame in 9:16 / 16:9 (beyond the square's
// corners), so the extra space above and below / left and right carries a warm, quiet echo of the mandala.
const OUTER_GARLAND = lotus(758, 826, 21);

const TAU = Math.PI * 2;
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const Background: React.FC = () => {
  const frame = useCurrentFrame();
  const {width, height} = useVideoConfig();
  const S = Math.min(width, height);
  const cx = width / 2;
  const cy = height / 2;
  const loop = frame / MANDALA_FRAMES; // 0..1 over the clip

  // How "present" the mandala is: rises while it draws, falls while it un-draws.
  const presence = windowed(frame, 30, 170, 340, 100);
  const wide = Math.max(width, height) / S; // 1 for the square, 1.78 for 9:16 / 16:9

  const starCount = Math.round(((width * height) / (1080 * 1080)) * 150);
  const stars = Array.from({length: starCount}, (_, i) => {
    const x = hash(i * 3 + 1) * width;
    const y = hash(i * 3 + 2) * height;
    const size = 0.45 + 1.25 * hash(i * 3 + 3) ** 2.2;
    const base = 0.18 + 0.5 * hash(i + 77);
    const cycles = 1 + Math.floor(hash(i + 5) * 4); // whole cycles per clip
    const twinkle = 0.6 + 0.4 * Math.sin(TAU * cycles * loop + TAU * hash(i + 9));
    // Keep the field quiet behind the mandala so the gold reads cleanly.
    const dist = Math.hypot(x - cx, y - cy) / (S * 0.5);
    const calm = 0.22 + 0.78 * smoothstep(0.62, 1.05, dist);
    return {x, y, size, o: base * twinkle * calm};
  });

  const dustCount = Math.round(((width * height) / (1080 * 1080)) * 34);
  const dust = Array.from({length: dustCount}, (_, i) => {
    const x0 = hash(i * 7 + 101) * width;
    const y0 = hash(i * 7 + 102) * height;
    const ax = 18 + 40 * hash(i * 7 + 103);
    const ay = 22 + 50 * hash(i * 7 + 104);
    const k = 1 + Math.floor(hash(i * 7 + 105) * 2);
    const ph = TAU * hash(i * 7 + 106);
    const x = x0 + ax * Math.sin(TAU * loop + ph);
    const y = y0 + ay * Math.sin(TAU * k * loop + ph * 1.7);
    const r = 2 + 3.8 * hash(i * 7 + 107);
    const o = (0.2 + 0.34 * hash(i * 7 + 108)) * (0.55 + 0.45 * Math.sin(TAU * 2 * loop + ph));
    return {x, y, r, o};
  });

  // Aura: just beyond the mandala (which ends at about 0.41 S), rings, a garland of 36 small lotus petals
  // and dotted rings. In the square only its inner rings and the corners show; in 9:16 / 16:9 it fills the
  // extra space above and below / left and right. Rotations are whole motif steps per clip, so it loops.
  const maxR = Math.hypot(width, height) / 2;
  const auraRings = [0.455, 0.56, 0.735, 0.86, 1.0, 1.16].map((k) => k * S).filter((r) => r < maxR + 20);
  const garlandSpin = -10 * loop; // 36 petals, 10 degrees apart
  const dotRings = [
    {k: 0.485, n: 72, r: 1.6, o: 0.32, spin: 5 * loop},
    {k: 0.665, n: 96, r: 1.8, o: 0.3, spin: -3.75 * loop},
    {k: 0.885, n: 120, r: 1.6, o: 0.26, spin: 3 * loop},
  ].filter((d) => d.k * S < maxR);
  const auraOpacity = 0.45 + 0.55 * presence;
  // 0 for the square, 1 for 9:16 / 16:9: the extra space gets a warmer, slightly brighter aura.
  const ext = smoothstep(1.05, 1.5, wide);
  const outerSpin = 7.5 * loop; // 48 lotuses, 7.5 degrees apart: one motif step per clip
  const glowEnd = Math.round(Math.max(S * 0.85, S * 0.62 * wide + S * 0.25));

  return (
    <AbsoluteFill>
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 50% 50%, ${COLORS.indigo} 0%, ${COLORS.indigoMid} ${Math.round(S * 0.42)}px, ${COLORS.night} ${Math.round(maxR)}px)`,
        }}
      />
      {/* Warm glow behind the mandala, breathing with its presence; reaches further in 9:16 / 16:9. */}
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 50% 50%, rgba(240,150,58,${(0.05 + 0.1 * presence).toFixed(3)}) 0px, rgba(224,166,58,${(0.025 + 0.05 * presence).toFixed(3)}) ${Math.round(S * 0.32)}px, rgba(224,166,58,0) ${glowEnd}px)`,
        }}
      />
      {/* Soft saffron haze shaped to the frame, so the long axis of 9:16 / 16:9 is lit, not black. */}
      {wide > 1.05 ? (
        <AbsoluteFill
          style={{
            background: `radial-gradient(ellipse at 50% 50%, rgba(244,150,58,${(0.045 + 0.06 * presence).toFixed(3)}) 0%, rgba(180,86,31,${(0.02 + 0.03 * presence).toFixed(3)}) 45%, rgba(180,86,31,0) 78%)`,
          }}
        />
      ) : null}
      {/* Warm halo ring just outside the mandala, lighting the long axis of 9:16 / 16:9 behind the garlands. */}
      {ext > 0 ? (
        <AbsoluteFill
          style={{
            background: `radial-gradient(circle at 50% 50%, rgba(244,150,58,0) ${Math.round(S * 0.52)}px, rgba(244,150,58,${(ext * (0.055 + 0.03 * presence)).toFixed(3)}) ${Math.round(S * 0.7)}px, rgba(226,90,43,${(ext * (0.04 + 0.02 * presence)).toFixed(3)}) ${Math.round(S * 0.82)}px, rgba(180,86,31,0) ${Math.round(S * 1.02)}px)`,
          }}
        />
      ) : null}
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{position: 'absolute', inset: 0}}>
        <defs>
          {/* Garland petal: a small warm ember in the belly, clear at the edges (no brown wash). */}
          <radialGradient id="bgPetal" cx="0.5" cy="0.62" r="0.52">
            <stop offset="0" stopColor={COLORS.goldLight} stopOpacity={0.7} />
            <stop offset="0.3" stopColor={COLORS.saffron} stopOpacity={0.5} />
            <stop offset="0.7" stopColor={COLORS.vermilion} stopOpacity={0.12} />
            <stop offset="1" stopColor={COLORS.vermilion} stopOpacity={0} />
          </radialGradient>
          <radialGradient id="bgDust">
            <stop offset="0" stopColor={COLORS.goldLight} stopOpacity={1} />
            <stop offset="1" stopColor={COLORS.gold} stopOpacity={0} />
          </radialGradient>
        </defs>
        {stars.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y} r={s.size} fill="#fbeed2" opacity={s.o} />
        ))}
        <g transform={`translate(${cx} ${cy})`} opacity={auraOpacity}>
          {auraRings.map((r, j) => (
            <circle key={j} r={r} fill="none" stroke={COLORS.gold} strokeWidth={1.1} strokeOpacity={0.26 - j * 0.03} />
          ))}
          {dotRings.flatMap((d, j) =>
            Array.from({length: d.n}, (_, i) => {
              const a = ((i * 360) / d.n + d.spin) * (Math.PI / 180);
              const r = d.k * S;
              return <circle key={`${j}-${i}`} cx={r * Math.sin(a)} cy={-r * Math.cos(a)} r={d.r} fill={COLORS.goldLight} opacity={d.o} />;
            }),
          )}
          <g transform={`scale(${(S / 1000).toFixed(4)}) rotate(${garlandSpin.toFixed(3)})`}>
            {Array.from({length: 36}, (_, i) => (
              <g key={i} transform={`rotate(${i * 10})`}>
                {ext > 0 ? <path d={GARLAND_FULL} fill="url(#bgPetal)" fillOpacity={0.55 * ext} /> : null}
                <path d={GARLAND_PETAL} fill="none" stroke={ext > 0 ? COLORS.goldLight : COLORS.gold} strokeWidth={1.2 + 0.2 * ext} strokeOpacity={0.34 + 0.16 * ext} strokeLinecap="round" />
                <circle cx={0} cy={-588} r={1.8 + 0.4 * ext} fill={COLORS.saffron} opacity={0.45 + 0.25 * ext} />
                <circle cx={0} cy={-622} r={1.3} fill={COLORS.goldLight} opacity={0.3 + 0.15 * ext} transform="rotate(5)" />
              </g>
            ))}
          </g>
          {ext > 0 ? (
            <g transform={`scale(${(S / 1000).toFixed(4)}) rotate(${outerSpin.toFixed(3)})`} opacity={ext}>
              {Array.from({length: 48}, (_, i) => (
                <g key={i} transform={`rotate(${i * 7.5})`}>
                  <path d={OUTER_GARLAND.full} fill="url(#bgPetal)" fillOpacity={0.42} />
                  <path d={OUTER_GARLAND.outline} fill="none" stroke={COLORS.gold} strokeWidth={1.3} strokeOpacity={0.42} strokeLinecap="round" />
                  <circle cx={0} cy={-790} r={2} fill={COLORS.vermilion} opacity={0.55} />
                  <circle cx={0} cy={-846} r={1.6} fill={COLORS.goldLight} opacity={0.4} transform="rotate(3.75)" />
                </g>
              ))}
            </g>
          ) : null}
        </g>
        {dust.map((d, i) => (
          <circle key={i} cx={d.x} cy={d.y} r={d.r} fill="url(#bgDust)" opacity={d.o} />
        ))}
      </svg>
      {/* Fine static grain (fixed seed, no frame dependence): dithers the dark gradients so 8-bit video
          does not show concentric banding. Kept very faint. */}
      <svg width={width} height={height} style={{position: 'absolute', inset: 0, mixBlendMode: 'overlay', opacity: 0.09}}>
        <filter id="bgGrain" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves={1} seed={7} stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width={width} height={height} filter="url(#bgGrain)" />
      </svg>
      {/* Gentle vignette. */}
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 50% 50%, rgba(0,0,0,0) ${Math.round(S * (0.5 + 0.14 * ext))}px, rgba(2,1,8,0.42) ${Math.round(maxR)}px)`,
        }}
      />
    </AbsoluteFill>
  );
};
