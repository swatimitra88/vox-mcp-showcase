import React from 'react';
import {AbsoluteFill, Easing} from 'remotion';
import {SERIF_FONT, TITLE_FONT} from '../../fonts';
import type {QuoteCue, RateCue} from '../../overlays';
import {safeInterpolate} from '../../timeline';
import type {Theme} from '../../types';
import {Dim, LINING, OVERLAY, SHADOW, clamp, displayFont, fitSize, life, longestWord, ramp, useOverlayFrame} from './shared';

/**
 * RATE: one figure over a held photograph. One number (never two to subtract), no split, no box:
 * a dim plus a wide elliptical lean that has no edge for the eye to name as a panel.
 */
export const Rate: React.FC<{cue: RateCue; theme: Theme}> = ({cue, theme}) => {
  const {t, u, W, H, mx, portrait} = useOverlayFrame();
  const accent = cue.accent ?? theme.accent;
  const ink = theme.captionColor;
  const o = life(t, cue.durationInSeconds);
  const k = ramp(t, 0.25, 0.9, Easing.out(Easing.cubic));
  const plate = ramp(t, 0, 0.8);
  const width = Math.min(560 * u, W - 2 * mx);
  const rateSize = fitSize(160 * u, cue.rate, width + 9 * u, 0.56);
  const kickerSize = fitSize(34 * u, longestWord(cue.kicker ?? ''), width, 0.94);
  return (
    <AbsoluteFill style={{pointerEvents: 'none', opacity: o}}>
      <Dim amount={0.42 * plate} o={1} />
      <AbsoluteFill
        style={{
          opacity: plate,
          background:
            'radial-gradient(135% 110% at 2% 58%, rgba(8,6,10,0.46) 0%, rgba(8,6,10,0.43) 18%, ' +
            'rgba(8,6,10,0.35) 34%, rgba(8,6,10,0.24) 50%, rgba(8,6,10,0.13) 66%, ' +
            'rgba(8,6,10,0.05) 82%, rgba(8,6,10,0) 100%)',
        }}
      />
      {/* anchored low, where text sits in these films, rather than floating mid-frame */}
      <div style={{position: 'absolute', left: mx, bottom: H * (portrait ? 0.2 : 0.185), width, opacity: k, transform: `translateY(${(1 - k) * 12 * u}px)`}}>
        {cue.kicker && (
          <div style={{fontFamily: TITLE_FONT, fontWeight: 700, fontSize: kickerSize, lineHeight: 1.25, letterSpacing: '0.16em', color: accent, textShadow: SHADOW}}>
            {cue.kicker}
          </div>
        )}
        <div
          style={{
            marginLeft: -9 * u * (rateSize / (160 * u)),
            marginTop: 6 * u,
            fontFamily: displayFont(rateSize),
            fontWeight: 600,
            fontSize: rateSize,
            lineHeight: 1.0,
            whiteSpace: 'nowrap',
            ...LINING,
            color: ink,
            textShadow: SHADOW,
          }}
        >
          {cue.rate}
        </div>
        {cue.line && (
          <div style={{marginTop: 4 * u, fontFamily: SERIF_FONT, fontWeight: 600, fontSize: 48 * u, lineHeight: 1.28, color: ink, opacity: 0.72, textShadow: SHADOW, maxWidth: Math.min(480 * u, width)}}>
            {cue.line}
          </div>
        )}
        {cue.source && (
          <div style={{marginTop: 16 * u, fontFamily: SERIF_FONT, fontStyle: 'italic', fontWeight: 600, fontSize: 30 * u, lineHeight: 1.25, color: OVERLAY.mutedInk, textShadow: SHADOW}}>
            {cue.source}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

/**
 * Dated attempt line: the dates come back at each attempt. Dates already past sit dimmed, this
 * attempt's date lights with an accent rule under it, the ones still to come wait faintly; at the
 * last attempt the whole line comes up together. Fitted to one line where it can be (wraps below that).
 */
const AttemptLine: React.FC<{dates: string[]; attempt: number; t: number; size: number; maxW: number; accent: string; ink: string; u: number}> = ({
  dates,
  attempt,
  t,
  size: base,
  maxW,
  accent,
  ink,
  u,
}) => {
  if (!dates.length) return null;
  const k = Math.max(0, Math.min(dates.length - 1, attempt));
  const last = k === dates.length - 1;
  const up = ramp(t, 0.05, 0.5);
  const lit = ramp(t, 0.25, 0.75);
  // Cinzel 700 at 0.1em tracking ~0.92 em/char; each separator costs two gaps (0.45 em) + a dot (~0.3 em)
  const ems = dates.reduce((sum, d) => sum + d.length * 0.92, 0) + (dates.length - 1) * 1.2;
  const size = Math.max(1, Math.min(base, maxW / Math.max(1, ems)));
  const gap = Math.round(size * 0.45);
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'center',
        alignItems: 'baseline',
        columnGap: gap,
        rowGap: size * 0.3,
        maxWidth: maxW,
        opacity: up,
        transform: `translateY(${(1 - up) * 14 * u}px)`,
      }}
    >
      {dates.map((d, i) => {
        const past = i < k;
        const current = i === k;
        const op = current ? 1 : past ? (last ? 0.42 + 0.58 * lit : 0.42) : 0.16;
        return (
          <React.Fragment key={i}>
            {i > 0 && <span style={{fontFamily: TITLE_FONT, fontSize: Math.round(size * 0.5), color: accent, opacity: 0.6}}>·</span>}
            <span
              style={{
                position: 'relative',
                display: 'inline-block',
                opacity: op,
                fontFamily: TITLE_FONT,
                fontWeight: 700,
                letterSpacing: '0.1em',
                fontSize: size,
                lineHeight: 1.15,
                whiteSpace: 'nowrap',
                ...LINING,
                color: past && !last ? OVERLAY.mutedInk : ink,
                textShadow: SHADOW,
              }}
            >
              {d}
              {current && (
                <span
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    bottom: -size * 0.14,
                    height: Math.max(2, 4 * u * (size / (88 * u))),
                    transformOrigin: 'left center',
                    transform: `scaleX(${lit})`,
                    backgroundColor: accent,
                  }}
                />
              )}
            </span>
          </React.Fragment>
        );
      })}
    </div>
  );
};

const DEFAULT_SIZE: Record<NonNullable<QuoteCue['kind']>, number> = {quote: 70, title: 76, stat: 88, name: 60, receipt: 64, corner: 28};

/**
 * Kinetic text card. `kind` picks the typography: quote italic is right for somebody's words and
 * wrong for everything else (a title in quote italic reads as the film quoting itself).
 */
export const KineticQuote: React.FC<{cue: QuoteCue; theme: Theme}> = ({cue, theme}) => {
  const {t: t0, u, W, mx, my} = useOverlayFrame();
  const accent = cue.accent ?? theme.accent;
  const ink = theme.captionColor;
  // a card carried over a chunk boundary resumes mid-life: no second fade-in, its lines already up
  const elapsed = cue.elapsedSec ?? 0;
  const t = t0 + elapsed;
  const d = cue.durationInSeconds + elapsed;
  const o = life(t, d);
  const lines = cue.lines ?? [];
  const gap = cue.lineEverySec ?? 0.9;
  // the credit holds ~1.5 s at full brightness before the fade, but never arrives before the last line starts
  const attrAt = Math.max(0.5 + (lines.length - 1) * gap, Math.min(0.3 + lines.length * gap, d - 2.4));
  const kind = cue.kind ?? 'quote';
  const isQuote = kind === 'quote';
  const corner = kind === 'corner';
  const maxW = W * 0.8;
  // no single word may be wider than the card: shrink the whole card to the longest word
  const emPerChar = isQuote ? 0.46 : 0.92;
  const longest = lines.reduce((a, l) => {
    const w = longestWord(l);
    return w.length > a.length ? w : a;
  }, '');
  const size = fitSize((cue.size ?? DEFAULT_SIZE[kind]) * u, longest, maxW, emPerChar);
  const quoteFont = displayFont(size);
  return (
    <AbsoluteFill
      style={{
        pointerEvents: 'none',
        alignItems: corner ? 'flex-end' : 'center',
        justifyContent: corner ? 'flex-start' : 'center',
        padding: corner ? `${Math.max(my, 54 * u)}px ${mx}px` : 0,
      }}
    >
      <Dim amount={corner ? 0 : (cue.dim ?? (isQuote ? 0.72 : 0.58))} o={o} />
      <div style={{position: 'relative', display: 'flex', flexDirection: 'column', alignItems: corner ? 'flex-end' : 'center', gap: (isQuote ? 6 : 14) * u, opacity: o, maxWidth: maxW}}>
        {typeof cue.attempt === 'number' ? (
          <AttemptLine
            dates={lines.join(' · ').split('·').map((s) => s.trim()).filter(Boolean)}
            attempt={cue.attempt}
            t={t}
            size={size}
            maxW={maxW}
            accent={accent}
            ink={ink}
            u={u}
          />
        ) : lines.map((l, i) => {
          // text arrives WITH the card (line 0 from 0.05 s), so the card's sound never lands on an empty frame
          const p = safeInterpolate(t, [0.05 + i * gap, 0.5 + i * gap], [0, 1], {...clamp, easing: Easing.inOut(Easing.cubic)});
          // a sub-line is sentence case under a caps headline ("688 DENARII / three years of pay");
          // position alone does not decide it: two caps halves of one statement stay equal
          const sub = !isQuote && !corner && i > 0 && l !== l.toUpperCase();
          return (
            <div
              key={i}
              style={{
                opacity: p,
                transform: `translateY(${(1 - p) * 14 * u}px)`,
                fontFamily: isQuote ? quoteFont : TITLE_FONT,
                fontStyle: isQuote ? 'italic' : 'normal',
                fontWeight: isQuote ? 600 : 700,
                letterSpacing: isQuote ? 0 : '0.14em',
                fontSize: sub ? Math.round(size * 0.42) : size,
                lineHeight: 1.15,
                color: sub ? accent : ink,
                textShadow: SHADOW,
                textAlign: corner ? 'right' : 'center',
                ...LINING,
              }}
            >
              {l}
            </div>
          );
        })}
        {cue.attribution && (
          // capped below 1: at exactly opacity 1 Chrome dropped the credit's layer and it rendered dim
          <div
            style={{
              marginTop: 24 * u,
              opacity: Math.min(0.999, ramp(t, attrAt, attrAt + 0.5, Easing.linear)),
              fontFamily: TITLE_FONT,
              fontWeight: 700,
              fontSize: 30 * u,
              lineHeight: 1.3,
              letterSpacing: '0.08em',
              color: accent,
              textShadow: '0 0 4px rgba(0,0,0,1), 0 0 18px rgba(0,0,0,0.9)',
              background: 'rgba(8,6,10,0.45)',
              padding: `${6 * u}px ${16 * u}px`,
              textAlign: 'center',
            }}
          >
            {cue.attribution}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};
