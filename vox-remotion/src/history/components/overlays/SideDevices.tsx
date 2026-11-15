import React, {useEffect, useState} from 'react';
import {AbsoluteFill, Easing, Img, continueRender, delayRender} from 'remotion';
import {resolveAsset} from '../../../lib/assets';
import {SERIF_FONT, TITLE_FONT} from '../../fonts';
import type {DateCue, DocumentCue, PortraitCue, StatCue} from '../../overlays';
import {safeInterpolate} from '../../timeline';
import type {Theme} from '../../types';
import {Dim, LINING, OVERLAY, SHADOW, clamp, displayFont, fitSize, life, longestWord, ramp, shrinkToFit, useOverlayFrame, wrapLines} from './shared';

type P<C> = {cue: C; theme: Theme};

/* ---------------------------------------------------------------- side-device layout */
/*
 * The centred caption styles sit on the frame's vertical centre (lowerThird at the bottom), so the side
 * devices keep out of that band:
 *  landscape  date top-left, stat in the right half at the top, portrait card low on the left/right
 *             (between a one-line centred caption and the lowerThird band).
 *  square     everything in the TOP band, in two columns: date then card on the left, stat on the
 *             right, all ending above SQUARE_FLOOR (clear of a two-line centred caption).
 *  portrait   date then stat at the top (full width), the card below a three-line centred caption.
 * The date panel fits itself to its band (dateBandBottom; landscape: above a two-line centred caption),
 * so what is laid out below that line can rely on it. Only an upper-right stat is a side device: a
 * 'center' or 'lowerLeft' stat lands on the caption band, so it counts as full-frame
 * (isFullFrameOverlay) and the caption and name label stand down under it.
 */
/** Distance of the date plate from the top edge. */
const dateEdge = (H: number, portrait: boolean) => H * (portrait ? 0.1 : 0.085);
/** Lowest point a top-left date panel (text + note + padding) can reach, plus a gap. */
const dateBandBottom = (H: number, u: number, portrait: boolean) => dateEdge(H, portrait) + 160 * u;
/** Square: the left column (date, card) ends at SPLIT*W - gutter, the stat column starts at SPLIT*W + gutter. */
const SQUARE_SPLIT = 0.53;
const squareGutter = (u: number) => 14 * u;
/** Square: side devices end above this fraction of the height (a two-line centred caption starts ~0.42H). */
const SQUARE_FLOOR = 0.4;
/** Half the height of a three-line centred caption (60px type at 1.35 at a 1080 short side) plus a gap. */
const centredCaptionClear = (u: number) => 150 * u;

/**
 * besideStat: an upper-right stat is on screen during some of this date's time (HistoryVideo works it
 * out from the cue windows). Only then does a landscape date keep to the left half; otherwise it may
 * use the full width.
 */
export const DateBox: React.FC<P<DateCue> & {besideStat?: boolean}> = ({cue, theme, besideStat = false}) => {
  const {t, u, W, H, mx, portrait, landscape, square} = useOverlayFrame();
  const accent = cue.accent ?? theme.accent;
  const o = life(t, cue.durationInSeconds, 0.33, 0.35);
  const rise = 1 - ramp(t, 0, 0.33, Easing.linear);
  // 'stamp': small, held through the scene. 'panel': the larger plate, for the one date that carries a
  // whole act. Both sit top-left in every format: the bottom belongs to the lowerThird caption, the name
  // label, a map's timeline band and (portrait) the Shorts UI.
  const stamp = cue.style === 'stamp';
  const edge = dateEdge(H, portrait);
  // square: the date shares the top band with an upper-right stat, so it keeps to the left column;
  // landscape: while an upper-right stat shares the screen it ends before the right half, where that
  // stat starts (0.5W - mx); otherwise the whole width is free.
  const maxW = square
    ? W * SQUARE_SPLIT - squareGutter(u) - mx
    : landscape && besideStat
      ? W * 0.5 - 2 * mx - squareGutter(u)
      : W - 2 * mx;
  // Fit the plate to its band: the square card and the portrait stat are laid out below dateBandBottom,
  // and a landscape plate must end above a two-line centred caption. Estimate the wrapped height, shrink
  // the type (down to 0.7) until it fits, and as a last resort clamp the note to the lines that fit.
  const textSize = (stamp ? 30 : 44) * u;
  const noteSize = (stamp ? 22 : 30) * u;
  const padV = (stamp ? 13 : 22) * u;
  const innerW = maxW - (stamp ? 30 : 44) * u - Math.max(2, (stamp ? 3 : 4) * u);
  const textEm = stamp ? 0.9 : 0.55; // Cinzel caps at 0.16em tracking / the serif at 600
  const noteEm = 0.5;
  const textLinesAt = (k: number) => wrapLines(cue.text, textSize * k, textEm, innerW);
  const noteLinesAt = (k: number) => (cue.note ? wrapLines(cue.note, noteSize * k, noteEm, innerW) : 0);
  const heightAt = (k: number) =>
    padV + textLinesAt(k) * textSize * k * 1.2 + (cue.note ? 3 * u + noteLinesAt(k) * noteSize * k * 1.2 : 0);
  const budget = landscape ? H / 2 - 110 * u - edge : dateBandBottom(H, u, portrait) - edge - 12 * u;
  const k = shrinkToFit(heightAt, budget, 0.7);
  const noteRoom = Math.max(1, Math.floor((budget - padV - textLinesAt(k) * textSize * k * 1.2 - 3 * u) / (noteSize * k * 1.2)));
  const clampNote = cue.note && noteLinesAt(k) > noteRoom;
  return (
    <AbsoluteFill style={{pointerEvents: 'none'}}>
      <div
        style={{
          position: 'absolute',
          left: mx,
          maxWidth: maxW,
          boxSizing: 'border-box',
          top: edge,
          opacity: o,
          transform: `translateY(${rise * -6 * u}px)`,
          padding: stamp ? `${6 * u}px ${16 * u}px ${7 * u}px ${14 * u}px` : `${10 * u}px ${24 * u}px ${12 * u}px ${20 * u}px`,
          background: stamp ? 'rgba(10,8,12,0.42)' : 'rgba(10,8,12,0.58)',
          borderLeft: `${Math.max(2, (stamp ? 3 : 4) * u)}px solid ${accent}`,
          fontFamily: stamp ? TITLE_FONT : SERIF_FONT,
          fontWeight: 600,
          fontSize: textSize * k,
          lineHeight: 1.2,
          letterSpacing: stamp ? '0.16em' : '0.02em',
          color: theme.captionColor,
          textShadow: SHADOW,
        }}
      >
        {cue.text}
        {cue.note ? (
          <div
            style={{
              fontFamily: SERIF_FONT,
              fontStyle: 'italic',
              fontSize: noteSize * k,
              letterSpacing: 0,
              color: OVERLAY.mutedInk,
              marginTop: 3 * u,
              ...(clampNote ? {display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: noteRoom, overflow: 'hidden'} : {}),
            }}
          >
            {cue.note}
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};

/* ---------------------------------------------------------------- StatCounter */
/** Decimal places a number is written with (0-3): 12.5 -> 1, 0.25 -> 2, 40 -> 0. */
const decimalsOf = (n: number): number => {
  for (let d = 0; d < 3; d++) {
    const s = n * 10 ** d;
    if (Math.abs(s - Math.round(s)) < 1e-6) return d;
  }
  return 3;
};

/** Round to `dp` places; a result that rounds to zero is +0, so nothing ever shows '-0'. */
const roundTo = (v: number, dp: number): number => {
  const r = Math.round(Math.abs(v) * 10 ** dp) / 10 ** dp;
  return r === 0 ? 0 : v < 0 ? -r : r;
};

/** `dp` is the percent precision (the cue's from / to decide it, so 12.5 shows as 12.5%, not 13%). */
const fmt = (v: number, f: StatCue['format'], dp = 0): string => {
  if (!Number.isFinite(v)) return '—';
  if (f === 'percent') return `${roundTo(v, dp).toFixed(dp)}%`;
  if (f === 'money_b') {
    const r = roundTo(v, 2);
    return `${r < 0 ? '−' : ''}$${Math.abs(r).toFixed(2)}B`;
  }
  return roundTo(v, 0).toLocaleString('en-US');
};

export const StatCounter: React.FC<P<StatCue>> = ({cue, theme}) => {
  const {t, u, W, H, mx, landscape, portrait, square} = useOverlayFrame();
  const accent = cue.accent ?? theme.accent;
  const d = cue.durationInSeconds;
  const o = life(t, d);
  // count over the first 60% with an ease-out, then HOLD: a number still ticking reads as broken
  const p = ramp(t, 0.2, d * 0.6, Easing.out(Easing.cubic));
  const v = cue.from + (cue.to - cue.from) * p;
  const scale = safeInterpolate(t, [0, 0.4], [0.94, 1], {...clamp, easing: Easing.inOut(Easing.cubic)});
  const badgeIn = ramp(t, d * 0.6, d * 0.6 + 0.35);
  const position = cue.position ?? 'center';
  const upperRight = position === 'upperRight';
  // Width the block may use: corners get half the frame in landscape, the right column of the top band
  // for a square upper-right stat, the full safe width elsewhere.
  const maxW =
    position === 'center' ? W - 2 * mx : landscape ? W * 0.5 : square && upperRight ? W - mx - (W * SQUARE_SPLIT + squareGutter(u)) : W - 2 * mx;
  // the square's narrow column takes slightly smaller label / badge type
  const labelSize = (square && upperRight ? 38 : 46) * u;
  const badgeSize = (square && upperRight ? 34 : 42) * u;
  // landscape: the right half, clear of a left-side date. Square: the right column, level with the date.
  // Portrait: the stat takes the full width, so it starts below the band a top-left date panel can occupy.
  const top = landscape ? H * 0.1 : square ? dateEdge(H, false) : dateBandBottom(H, u, portrait);
  // Size from the widest string the counter will show, so the numeral never resizes while counting.
  const dp = Math.max(decimalsOf(cue.from), decimalsOf(cue.to));
  const widest = [fmt(cue.from, cue.format, dp), fmt(cue.to, cue.format, dp)].reduce((a, b) => (b.length > a.length ? b : a));
  const fit = fitSize((cue.size ?? 230) * u, widest, maxW, 0.58);
  // Upper-right: the whole block (numeral, label, badge) ends above the centred caption band, so a long
  // label or a badge takes its room from the numeral (never below 72u). Landscape captions are wide and
  // short (one line, at most two), so there the block only has to clear a two-line caption.
  const floorY = landscape ? H / 2 - 110 * u : square ? H * SQUARE_FLOOR : H / 2 - centredCaptionClear(u);
  const labelH = cue.label ? wrapLines(cue.label, labelSize, 0.5, maxW) * labelSize * 1.2 + 10 * u : 0;
  const badgeH = cue.badge ? 8 * u + wrapLines(cue.badge, badgeSize, 0.5, maxW - 40 * u) * badgeSize * 1.2 + 12 * u + 10 * u : 0;
  const size = upperRight ? Math.max(72 * u, Math.min(fit, floorY - top - labelH - badgeH)) : fit;
  const align = position === 'lowerLeft' ? 'flex-start' : position === 'upperRight' ? 'flex-end' : 'center';
  const textAlign = position === 'lowerLeft' ? 'left' : position === 'upperRight' ? 'right' : 'center';
  const pos: React.CSSProperties =
    position === 'lowerLeft'
      ? {left: mx, bottom: H * 0.37}
      : position === 'upperRight'
        ? {right: mx, top}
        : {left: mx, right: mx, top: 0, bottom: 0, justifyContent: 'center'};
  return (
    <AbsoluteFill style={{pointerEvents: 'none'}}>
      <Dim amount={cue.dim ?? OVERLAY.dim} o={o} />
      <div style={{position: 'absolute', display: 'flex', flexDirection: 'column', gap: 10 * u, alignItems: align, maxWidth: maxW, opacity: o, ...pos}}>
        {/* lining figures: Cormorant defaults to old-style numerals, which read as ornament, not data */}
        <div
          style={{
            fontFamily: displayFont(size),
            fontWeight: 600,
            fontSize: size,
            lineHeight: 1,
            whiteSpace: 'nowrap',
            color: OVERLAY.numberColor,
            textShadow: SHADOW,
            transform: `scale(${scale})`,
            ...LINING,
          }}
        >
          {fmt(v, cue.format, dp)}
        </div>
        {cue.label && (
          <div style={{fontFamily: SERIF_FONT, fontWeight: 600, fontSize: labelSize, lineHeight: 1.2, color: theme.captionColor, textShadow: SHADOW, textAlign}}>
            {cue.label}
          </div>
        )}
        {cue.badge && (
          <div
            style={{
              marginTop: 8 * u,
              opacity: badgeIn,
              transform: `translateY(${(1 - badgeIn) * 10 * u}px)`,
              padding: `${6 * u}px ${20 * u}px`,
              border: `${Math.max(1, 2 * u)}px solid ${accent}`,
              background: 'rgba(10,8,12,0.55)',
              fontFamily: SERIF_FONT,
              fontStyle: 'italic',
              fontWeight: 600,
              fontSize: badgeSize,
              lineHeight: 1.2,
              textAlign,
              color: accent,
              fontFeatureSettings: '"lnum" 1',
            }}
          >
            {cue.badge}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

/* ---------------------------------------------------------------- DocumentReceipt */
/**
 * Natural width / height of an image, measured once (render held with delayRender until known).
 * null while unknown, when skipped, or when the image fails to load (Img then reports the error).
 */
const useNaturalAspect = (src: string, skip: boolean): number | null => {
  const [state, setState] = useState<{done: boolean; aspect: number | null}>({done: skip, aspect: null});
  const [handle] = useState(() => (skip ? null : delayRender(`Measuring document image ${src}`)));
  useEffect(() => {
    if (handle === null) return;
    let finished = false;
    const img = new Image();
    const finish = (aspect: number | null) => {
      if (finished) return;
      finished = true;
      setState({done: true, aspect});
    };
    img.onload = () => finish(img.naturalWidth > 0 && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : null);
    img.onerror = () => finish(null);
    img.src = src;
    return () => {
      img.onload = null;
      img.onerror = null;
      if (!finished) continueRender(handle);
    };
  }, [src, handle]);
  useEffect(() => {
    if (handle !== null && state.done) continueRender(handle);
  }, [handle, state.done]);
  return state.aspect;
};

export const DocumentReceipt: React.FC<P<DocumentCue>> = ({cue}) => {
  const {t, fps, u, W, H, portrait, landscape} = useOverlayFrame();
  const d = cue.durationInSeconds;
  const o = life(t, d);
  const [z0, z1] = cue.zoom ?? [1, 1.04];
  const z = safeInterpolate(t, [0, d], [z0, z1]);
  const wFrac = cue.widthFrac ?? (landscape ? 0.62 : portrait ? 0.86 : 0.78);
  const maxW = W * wFrac;
  // leave room under the document for its credit
  const maxH = H * (cue.source ? (portrait ? 0.7 : 0.74) : 0.8);
  const src = resolveAsset(cue.src);
  // The document fills widthFrac (scaling a small image UP), unless that would exceed maxH. Without
  // an explicit `aspect` the image's natural aspect is measured, so the box is exact and highlights align.
  const measured = useNaturalAspect(src, !!cue.aspect);
  const aspect = cue.aspect ?? measured;
  const box: React.CSSProperties = aspect
    ? (() => {
        const bw = Math.min(maxW, maxH * aspect);
        return {width: bw, height: bw / aspect};
      })()
    : {};
  return (
    <AbsoluteFill style={{pointerEvents: 'none', alignItems: 'center', justifyContent: 'center'}}>
      <Dim amount={cue.dim ?? 0.72} o={o} />
      <div
        style={{
          position: 'relative',
          display: 'inline-block',
          ...box,
          opacity: o,
          transform: `scale(${z}) translateY(${(1 - o) * 14 * u}px)`,
          boxShadow: '0 18px 60px rgba(0,0,0,0.7)',
        }}
      >
        <Img
          src={src}
          style={
            aspect
              ? {width: '100%', height: '100%', display: 'block', objectFit: 'fill'}
              : {display: 'block', width: 'auto', height: 'auto', maxWidth: maxW, maxHeight: maxH}
          }
        />
        {(cue.highlights ?? []).map((h, i) => {
          const at = h.delaySec ?? 0.6 + i * 0.5;
          const p = ramp(t, at, at + 14 / fps);
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: `${h.x * 100}%`,
                top: `${h.y * 100}%`,
                height: `${Math.min(h.h, 1 - h.y) * 100}%`,
                width: `${Math.min(h.w, 1 - h.x) * 100 * p}%`,
                background: cue.highlightColor ?? OVERLAY.highlighter,
                mixBlendMode: 'multiply',
              }}
            />
          );
        })}
        {cue.source && (
          <div
            style={{
              position: 'absolute',
              right: 0,
              top: '100%',
              marginTop: 12 * u,
              width: 'max-content',
              maxWidth: '100%',
              textAlign: 'right',
              fontFamily: SERIF_FONT,
              fontStyle: 'italic',
              fontSize: 28 * u,
              color: OVERLAY.mutedInk,
              textShadow: SHADOW,
            }}
          >
            {cue.source}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

/* ---------------------------------------------------------------- PortraitCard (a ruler's square over footage) */
export const PortraitCard: React.FC<P<PortraitCue>> = ({cue, theme}) => {
  const {t, u, W, H, mx, portrait, square} = useOverlayFrame();
  const accent = cue.accent ?? theme.accent;
  const o = life(t, cue.durationInSeconds);
  // Square: the card is sized for the top band's LEFT column (the right column belongs to an upper-right
  // stat), so it stays there whatever its side; side only places it in landscape and portrait.
  const left = square || (cue.side ?? 'left') === 'left';
  const gap = 26 * u;
  // Square: the card lives in the top band's left column, between the date band and SQUARE_FLOOR.
  const squareBand = SQUARE_FLOOR * H - dateBandBottom(H, u, false);
  const img = Math.min(250 * u, W * 0.3, square ? squareBand : Infinity);
  const cardW = square ? W * SQUARE_SPLIT - squareGutter(u) - mx : W - 2 * mx;
  const textW = cardW - img - gap;
  const fitName = fitSize(46 * u, longestWord(cue.name), textW, 0.82);
  // Square: scale the text column (down to 0.7) until its estimated height fits the band, so a long
  // name or note does not climb into the date band. Elsewhere there is room and the type stays put.
  const inner = textW - 36 * u;
  const textH = (k: number) =>
    16 * u +
    wrapLines(cue.name, fitName * k, 0.62, inner) * fitName * k * 1.12 +
    (cue.dates ? 4 * u + wrapLines(cue.dates, 32 * u * k, 0.5, inner) * 32 * u * k * 1.2 : 0) +
    (cue.note ? 4 * u + wrapLines(cue.note, 28 * u * k, 0.48, inner) * 28 * u * k * 1.25 : 0);
  let k = 1;
  while (square && k > 0.7 && textH(k) > Math.max(img, squareBand)) k = Math.max(0.7, k - 0.05);
  const nameSize = fitName * k;
  // landscape: low, between a one-line centred caption and the lowerThird band (unchanged).
  // square: bottom on SQUARE_FLOOR, so extra text grows up toward the date band, not into the caption.
  // portrait: top below a three-line centred caption, growing down.
  const pos: React.CSSProperties = square
    ? {bottom: H * (1 - SQUARE_FLOOR)}
    : portrait
      ? {top: H / 2 + centredCaptionClear(u)}
      : {bottom: H * 0.28};
  return (
    <AbsoluteFill style={{pointerEvents: 'none'}}>
      <div
        style={{
          position: 'absolute',
          ...pos,
          [left ? 'left' : 'right']: mx,
          display: 'flex',
          alignItems: 'flex-end',
          gap,
          flexDirection: left ? 'row' : 'row-reverse',
          opacity: o,
          transform: `translateX(${(1 - o) * (left ? -40 : 40) * u}px)`,
        }}
      >
        <Img
          src={resolveAsset(cue.image)}
          style={{
            width: img,
            height: img,
            flexShrink: 0,
            boxSizing: 'border-box',
            objectFit: 'cover',
            border: `${Math.max(2, 5 * u)}px solid ${accent}`,
            boxShadow: '0 10px 30px rgba(0,0,0,0.6)',
          }}
        />
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 4 * u,
            maxWidth: textW,
            boxSizing: 'border-box',
            textAlign: left ? 'left' : 'right',
            padding: `${8 * u}px ${18 * u}px ${8 * u}px ${18 * u}px`,
            [left ? 'marginLeft' : 'marginRight']: -12 * u,
            // a soft lean, not a box: separation from a bright picture without a panel edge
            background: `linear-gradient(to ${left ? 'right' : 'left'}, rgba(8,6,10,0.5) 0%, rgba(8,6,10,0.32) 60%, rgba(8,6,10,0) 100%)`,
          }}
        >
          <div style={{fontFamily: TITLE_FONT, fontWeight: 700, fontSize: nameSize, lineHeight: 1.12, color: accent, textShadow: SHADOW}}>{cue.name}</div>
          {cue.dates && <div style={{fontFamily: SERIF_FONT, fontWeight: 600, fontSize: 32 * u * k, lineHeight: 1.2, color: theme.captionColor, textShadow: SHADOW}}>{cue.dates}</div>}
          {cue.note && <div style={{fontFamily: SERIF_FONT, fontStyle: 'italic', fontSize: 28 * u * k, lineHeight: 1.25, color: OVERLAY.mutedInk, textShadow: SHADOW}}>{cue.note}</div>}
        </div>
      </div>
    </AbsoluteFill>
  );
};
