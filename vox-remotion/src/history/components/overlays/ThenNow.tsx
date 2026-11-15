import React from 'react';
import {AbsoluteFill, Img} from 'remotion';
import {resolveAsset} from '../../../lib/assets';
import {SERIF_FONT, TITLE_FONT} from '../../fonts';
import type {ThenNowCue, ThenNowSide} from '../../overlays';
import type {Theme} from '../../types';
import {LINING, OVERLAY, SHADOW, displayFont, fitSize, life, longestWord, ramp, tint, useOverlayFrame} from './shared';

type Rect = {x: number; y: number; w: number; h: number};
type Box = {left: number; top: number; width: number; height: number};

/** A coin scan arrives on a WHITE square: mask it to a disc and overscan ~118% (centred) so the
 *  scan's corners never show inside the rim; the rim hides the strike edge. */
const Coin: React.FC<{src: string; size: number; accent: string; u: number}> = ({src, size, accent, u}) => (
  <div
    style={{
      position: 'relative',
      width: size,
      height: size,
      flexShrink: 0,
      borderRadius: '50%',
      overflow: 'hidden',
      boxSizing: 'border-box',
      border: `${Math.max(2, 8 * u * (size / (420 * u)))}px solid ${accent}`,
      boxShadow: `0 0 0 1px ${tint(accent, 0.25)}, 0 18px 60px rgba(0,0,0,0.65), 0 0 ${90 * u}px ${tint(accent, 0.1)}`,
    }}
  >
    <Img
      src={resolveAsset(src)}
      style={{
        position: 'absolute',
        left: '50%',
        top: '50%',
        width: '118%',
        height: '118%',
        transform: 'translate(-50%, -50%)',
        objectFit: 'cover',
        display: 'block',
        filter: 'saturate(0.90) contrast(1.06) brightness(0.98) sepia(0.10)',
      }}
    />
  </div>
);

/** Ledger type: 34u at most, never below 26u (beyond that the label wraps instead). */
const LEDGER_FS = 34;
const LEDGER_MIN_FS = 26;
const LEDGER_PAD_X = 36;
/** Characters of the widest row (label + value + the gap between them, ~2 chars). */
const ledgerWidest = (rows: NonNullable<ThenNowSide['rows']>) => rows.reduce((m, r) => Math.max(m, r.label.length + r.value.length + 2), 1);
/** Width at which every row fits on one line at full ledger type (Source Serif 600 ~0.56 em/char). */
const ledgerNaturalWidth = (rows: NonNullable<ThenNowSide['rows']>, u: number) =>
  ledgerWidest(rows) * LEDGER_FS * u * 0.56 + 2 * LEDGER_PAD_X * u + 16 * u;

/** Our own receipt, in our own type, instead of a screenshot that can't be graded into the film. */
const Ledger: React.FC<{rows: NonNullable<ThenNowSide['rows']>; width: number; minHeight: number; accent: string; ink: string; u: number}> = ({
  rows,
  width,
  minHeight,
  accent,
  ink,
  u,
}) => {
  const padX = LEDGER_PAD_X * u;
  const widest = ledgerWidest(rows);
  const fit = fitSize(LEDGER_FS * u, 'x'.repeat(widest), width - 2 * padX - 16 * u, 0.56);
  // Floor the type: one long label must not shrink every row to an unreadable size. Below the floor
  // the label wraps inside its own span (the value never wraps, so a minus sign stays with its number).
  const fs = Math.max(fit, LEDGER_MIN_FS * u);
  const wrapLabel = fit < LEDGER_MIN_FS * u;
  return (
    <div
      style={{
        width,
        minHeight,
        flexShrink: 0,
        borderRadius: 16 * u,
        boxSizing: 'border-box',
        border: `${Math.max(1, 2 * u)}px solid ${accent}`,
        background: 'rgba(10,8,12,0.55)',
        padding: `${40 * u}px ${padX}px`,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 22 * u * (fs / (34 * u)),
        boxShadow: '0 18px 60px rgba(0,0,0,0.65)',
      }}
    >
      {rows.map((r, i) => (
        <React.Fragment key={i}>
          {i === rows.length - 1 && rows.length > 1 && <div style={{height: Math.max(1, 2 * u), background: accent, opacity: 0.45, margin: `${4 * u}px 0`}} />}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              gap: 16 * u,
              fontFamily: SERIF_FONT,
              fontWeight: 600,
              fontSize: fs,
              ...LINING,
              color: r.strong ? accent : ink,
            }}
          >
            {/* nowrap on both, or a wrapped label carries the value's minus sign onto the line above */}
            <span style={wrapLabel ? {minWidth: 0, flexShrink: 1, lineHeight: 1.2} : {whiteSpace: 'nowrap'}}>{r.label}</span>
            <span style={{whiteSpace: 'nowrap', flexShrink: 0}}>{r.value}</span>
          </div>
        </React.Fragment>
      ))}
    </div>
  );
};

/** The type and object stack of one half, laid out inside its safe rect. */
const captionSizeOf = (u: number) => 40 * u;
const sourceSizeOf = (u: number) => 30 * u;
/** Estimated caption lines in a rect (Source Serif 600 runs ~0.56 em/char, plus word-wrap slack). */
const captionLinesOf = (side: ThenNowSide, w: number, u: number) =>
  side.caption ? Math.min(8, Math.max(1, Math.ceil((side.caption.length * captionSizeOf(u) * 0.56) / Math.max(1, w * 0.94)))) : 0;
const sourceLinesOf = (side: ThenNowSide, w: number, u: number) =>
  side.source ? Math.min(3, Math.max(1, Math.ceil((side.source.length * sourceSizeOf(u) * 0.5) / Math.max(1, w * 0.94)))) : 0;

const Half: React.FC<{
  side: ThenNowSide;
  rect: Rect;
  align: 'left' | 'right';
  label: string;
  labelColor: string;
  o: number;
  accent: string;
  ink: string;
  u: number;
  /** Shared by both halves: fixed-height caption and source blocks at the bottom of each rect, so the
   *  two captions start on the same y whatever either one wraps to. */
  captionLines: number;
  sourceLines: number;
}> = ({
  side,
  captionLines,
  sourceLines,
  rect,
  align,
  label,
  labelColor,
  o,
  accent,
  ink,
  u,
}) => {
  const gap = 16 * u;
  const labelSize = fitSize(60 * u, label, rect.w, 0.86);
  const captionSize = captionSizeOf(u);
  const captionH = captionLines * captionSize * 1.3;
  const sourceSize = sourceSizeOf(u);
  const sourceH = sourceLines ? sourceLines * sourceSize * 1.3 + 8 * u : 0;
  const captionBlockH = captionLines ? captionH + gap : 0;
  const centreAvail = Math.max(0, rect.h - labelSize * 1.2 - captionBlockH - sourceH - 2 * gap);
  const hasObject = (side.shape === 'coin' && !!side.image) || (side.shape === 'ledger' && !!side.rows?.length) || (!side.shape && side.fit === 'contain' && !!side.image);
  // A wide, short half (portrait's top/bottom split) sets the object beside the number instead of above it.
  const row = hasObject && !!(side.hero || side.kicker) && rect.w > centreAvail * 1.3;
  const textW = row ? rect.w * 0.5 - gap : rect.w;
  const kickerSize = side.kicker ? fitSize(30 * u, longestWord(side.kicker), textW, 0.98) : 0;
  const kickerH = side.kicker ? kickerSize * 1.4 * (row ? Math.ceil((side.kicker.length * kickerSize * 0.98) / textW) : 1) : 0;
  const heroSize = side.hero
    ? Math.min(200 * u, textW / (Math.max(1, side.hero.length) * 0.56), row ? centreAvail - kickerH : centreAvail * (hasObject ? 0.38 : 0.8))
    : 0;
  const objectSize = row
    ? Math.min(420 * u, rect.w * 0.46, centreAvail)
    : Math.min(420 * u, rect.w * 0.86, centreAvail - heroSize - kickerH - 2 * gap);
  const showObject = hasObject && objectSize >= 40 * u;
  return (
    <div style={{position: 'absolute', left: rect.x, top: rect.y, width: rect.w, height: rect.h, display: 'flex', flexDirection: 'column', opacity: o}}>
      <div style={{fontFamily: TITLE_FONT, fontWeight: 700, fontSize: labelSize, lineHeight: 1.2, letterSpacing: '0.08em', color: labelColor, textShadow: SHADOW, textAlign: align}}>
        {label}
      </div>
      <div style={{flex: 1, minHeight: 0, display: 'flex', flexDirection: row ? 'row' : 'column', alignItems: 'center', justifyContent: 'center', gap: row ? gap * 2 : gap}}>
        {showObject && side.shape === 'coin' && side.image && <Coin src={side.image} size={objectSize} accent={accent} u={u} />}
        {showObject && side.shape === 'ledger' && side.rows && (
          <Ledger
            rows={side.rows}
            // stacked: as wide as the rows need at full type (at least the object size / 420u), up to
            // 92% of the half, before the type starts to shrink
            width={row ? objectSize : Math.min(rect.w * 0.92, Math.max(objectSize, 420 * u, ledgerNaturalWidth(side.rows, u)))}
            minHeight={objectSize}
            accent={accent}
            ink={ink}
            u={u}
          />
        )}
        {showObject && !side.shape && side.image && (
          <Img
            src={resolveAsset(side.image)}
            style={{width: Math.min(rect.w, objectSize * 1.5), height: objectSize, objectFit: 'contain', flexShrink: 0, filter: 'drop-shadow(0 18px 40px rgba(0,0,0,0.6))'}}
          />
        )}
        {(side.kicker || side.hero) && (
          <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', width: row ? textW : '100%'}}>
            {side.kicker && (
              <div style={{fontFamily: TITLE_FONT, fontWeight: 700, fontSize: kickerSize, lineHeight: 1.4, letterSpacing: '0.20em', color: accent, textShadow: SHADOW, textAlign: 'center'}}>
                {side.kicker}
              </div>
            )}
            {side.hero && (
              <div style={{fontFamily: displayFont(heroSize), fontWeight: 600, fontSize: heroSize, lineHeight: 1, whiteSpace: 'nowrap', ...LINING, color: OVERLAY.numberColor, textShadow: SHADOW}}>
                {side.hero}
              </div>
            )}
          </div>
        )}
      </div>
      {captionLines > 0 && (
        // fixed height shared by both halves (as is the source block below), so the captions start on one y
        <div style={{height: captionH, flexShrink: 0, marginTop: gap, fontFamily: SERIF_FONT, fontWeight: 600, fontSize: captionSize, lineHeight: 1.3, color: ink, textShadow: SHADOW, textAlign: align}}>
          {side.caption}
        </div>
      )}
      {sourceLines > 0 && (
        <div style={{height: sourceH - 8 * u, flexShrink: 0, marginTop: 8 * u, fontFamily: SERIF_FONT, fontStyle: 'italic', fontWeight: 600, fontSize: sourceSize, lineHeight: 1.3, color: accent, textAlign: 'center'}}>
          {side.source}
        </div>
      )}
    </div>
  );
};

/* ---------------------------------------------------------------- THEN / NOW split */
export const ThenNow: React.FC<{cue: ThenNowCue; theme: Theme}> = ({cue, theme}) => {
  const {t, u, W, H, mx, my, portrait} = useOverlayFrame();
  const accent = cue.accent ?? theme.accent;
  const ink = theme.captionColor;
  const o = life(t, cue.durationInSeconds);
  const inThen = ramp(t, 0, 0.55);
  const inNow = ramp(t, 0.35, 0.9);
  const seam = ramp(t, 0.3, 0.8);

  // Landscape/square: diagonal seam, THEN left / NOW right. Portrait: THEN top / NOW bottom.
  let clipThen: string, clipNow: string, boxThen: Box, boxNow: Box, rectThen: Rect, rectNow: Rect;
  let s0: [number, number], s1: [number, number], slide: [number, number];
  if (portrait) {
    const yl = H * 0.56;
    const yr = H * 0.44;
    clipThen = `polygon(0 0, ${W}px 0, ${W}px ${yr}px, 0 ${yl}px)`;
    clipNow = `polygon(0 ${yl}px, ${W}px ${yr}px, ${W}px ${H}px, 0 ${H}px)`;
    boxThen = {left: 0, top: 0, width: W, height: yl};
    boxNow = {left: 0, top: yr, width: W, height: H - yr};
    rectThen = {x: mx, y: H * 0.07, w: W - 2 * mx, h: yr - H * 0.025 - H * 0.07};
    const nowTop = yl + H * 0.025;
    rectNow = {x: mx, y: nowTop, w: W - 2 * mx, h: H * 0.9 - nowTop};
    s0 = [0, yl];
    s1 = [W, yr];
    slide = [0, 60 * u];
  } else {
    const xt = W * 0.56;
    const xb = W * 0.44;
    clipThen = `polygon(0 0, ${xt}px 0, ${xb}px ${H}px, 0 ${H}px)`;
    clipNow = `polygon(${xt}px 0, ${W}px 0, ${W}px ${H}px, ${xb}px ${H}px)`;
    boxThen = {left: 0, top: 0, width: xt, height: H};
    boxNow = {left: xb, top: 0, width: W - xb, height: H};
    rectThen = {x: mx, y: my, w: xb - W * 0.025 - mx, h: H - 2 * my};
    rectNow = {x: xt + W * 0.025, y: my, w: W - mx - (xt + W * 0.025), h: H - 2 * my};
    s0 = [xt, 0];
    s1 = [xb, H];
    slide = [60 * u, 0];
  }

  // Side by side, both halves reserve the larger counts so first lines share a y. Stacked (portrait),
  // each half reserves only its own.
  const shared = (f: (s: ThenNowSide, w: number, u: number) => number) => Math.max(f(cue.then, rectThen.w, u), f(cue.now, rectNow.w, u));
  const capThen = portrait ? captionLinesOf(cue.then, rectThen.w, u) : shared(captionLinesOf);
  const capNow = portrait ? captionLinesOf(cue.now, rectNow.w, u) : shared(captionLinesOf);
  const srcThen = portrait ? sourceLinesOf(cue.then, rectThen.w, u) : shared(sourceLinesOf);
  const srcNow = portrait ? sourceLinesOf(cue.now, rectNow.w, u) : shared(sourceLinesOf);

  const panel = (which: 'then' | 'now') => {
    const p = cue[which];
    const inn = which === 'then' ? inThen : inNow;
    const sign = which === 'then' ? -1 : 1;
    const box = which === 'then' ? boxThen : boxNow;
    // BOTH halves dark: a light half makes anything dropped into it read as pasted on. Cool vs warm
    // near-black keeps them two places, by temperature rather than value.
    const bg = which === 'then' ? '#141118' : '#1B1410';
    const full = p.fit !== 'contain' && !!p.image && !p.shape;
    return (
      <AbsoluteFill
        style={{clipPath: which === 'then' ? clipThen : clipNow, opacity: inn, transform: `translate(${(1 - inn) * sign * slide[0]}px, ${(1 - inn) * sign * slide[1]}px)`}}
      >
        <AbsoluteFill style={{backgroundColor: bg}} />
        <div style={{position: 'absolute', ...box, overflow: 'hidden'}}>
          {full && <Img src={resolveAsset(p.image!)} style={{width: '100%', height: '100%', objectFit: 'cover'}} />}
          {/* a photo can be bright where the THEN / NOW label sits: a light lean from the top */}
          {full && <AbsoluteFill style={{background: 'linear-gradient(to bottom, rgba(0,0,0,0.5) 0%, rgba(0,0,0,0.22) 14%, rgba(0,0,0,0) 28%)'}} />}
          {/* full strength where the type lives (the bottom of each half) */}
          <AbsoluteFill style={{background: 'linear-gradient(to top, rgba(0,0,0,0.80) 0%, rgba(0,0,0,0.78) 18%, rgba(0,0,0,0.42) 38%, rgba(0,0,0,0) 58%)'}} />
        </div>
      </AbsoluteFill>
    );
  };

  return (
    <AbsoluteFill style={{pointerEvents: 'none', opacity: o}}>
      {panel('then')}
      {panel('now')}
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{position: 'absolute', inset: 0}}>
        <line x1={s0[0]} y1={s0[1]} x2={s0[0] + (s1[0] - s0[0]) * seam} y2={s0[1] + (s1[1] - s0[1]) * seam} stroke={accent} strokeWidth={Math.max(2, 6 * u)} />
      </svg>
      <Half side={cue.then} rect={rectThen} align="left" label={cue.then.label ?? 'THEN'} labelColor="#ffffff" o={inThen} accent={accent} ink={ink} u={u} captionLines={capThen} sourceLines={srcThen} />
      <Half side={cue.now} rect={rectNow} align="right" label={cue.now.label ?? 'NOW'} labelColor={accent} o={inNow} accent={accent} ink={ink} u={u} captionLines={capNow} sourceLines={srcNow} />
    </AbsoluteFill>
  );
};
