import React from 'react';
import {AbsoluteFill, Easing, Img, useCurrentFrame, useVideoConfig} from 'remotion';
import {resolveAsset} from '../../../lib/assets';
import {DISPLAY_SERIF, SERIF_FONT, TITLE_FONT} from '../../fonts';
import {safeInterpolate} from '../../timeline';

/** Fallback palette for the overlay devices. The accent comes from the theme (or the cue). */
export const OVERLAY = {
  /** Warm white numerals: the font carries the data register, not a colour. */
  numberColor: '#FFF4E0',
  mutedInk: '#CBBF9F',
  highlighter: 'rgba(255, 222, 89, 0.48)',
  dim: 0.6,
  fadeInSec: 0.35,
  fadeOutSec: 0.4,
} as const;

export const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
export const ease = Easing.inOut(Easing.cubic);
/** A directional shadow (depth), not a symmetric glow (which reads as a sticker). */
export const SHADOW = '0 2px 10px rgba(0,0,0,0.55), 0 1px 2px rgba(0,0,0,0.75)';
export const LINING: React.CSSProperties = {fontVariantNumeric: 'lining-nums tabular-nums', fontFeatureSettings: '"lnum" 1, "tnum" 1'};

/** Any CSS colour at an alpha (cue accents are free colour strings, so withAlpha() can't be used). */
export const tint = (color: string, alpha: number): string =>
  `color-mix(in srgb, ${color} ${Math.round(Math.min(1, Math.max(0, alpha)) * 1000) / 10}%, transparent)`;

/** Cormorant is a hairline display face: below 62px fall back to the workhorse serif. */
export const displayFont = (size: number): string => (size >= 62 ? DISPLAY_SERIF : SERIF_FONT);

/** Largest size <= base at which `text` (estimated at emPerChar em per character) fits maxWidth. */
export const fitSize = (base: number, text: string, maxWidth: number, emPerChar: number): number =>
  Math.max(1, Math.min(base, maxWidth / (Math.max(1, text.length) * emPerChar)));

export const longestWord = (s: string): string => s.split(/\s+/).reduce((a, b) => (b.length > a.length ? b : a), '');

/** Lines a string wraps to at `size` px in `width` (greedy by words, ~emPerChar em per character). */
export const wrapLines = (text: string, size: number, emPerChar: number, width: number): number => {
  const ch = size * emPerChar;
  let lines = 1;
  let cur = 0;
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const ww = w.length * ch;
    if (cur === 0) cur = ww;
    else if (cur + ch + ww <= width) cur += ch + ww;
    else {
      lines++;
      cur = ww;
    }
  }
  return lines;
};

/** Largest k in [floor, 1] (stepping down by 0.05) at which height(k) <= budget; floor when none fits. */
export const shrinkToFit = (height: (k: number) => number, budget: number, floor: number): number => {
  let k = 1;
  while (k > floor && height(k) > budget) k = Math.max(floor, k - 0.05);
  return k;
};

/** 0 -> 1 ramp over [a, b] seconds, never throwing on degenerate ranges. */
export const ramp = (t: number, a: number, b: number, easing: (x: number) => number = ease): number =>
  safeInterpolate(t, [a, b], [0, 1], {...clamp, easing});

/** 0 -> 1 -> 0 envelope for a cue of `dur` seconds. */
export const life = (t: number, dur: number, inS: number = OVERLAY.fadeInSec, outS: number = OVERLAY.fadeOutSec): number =>
  Math.min(ramp(t, 0, inS), 1 - safeInterpolate(t, [dur - outS, dur], [0, 1], clamp));

/**
 * Frame geometry shared by every device.
 *  u   type scale from the shorter side (1 at 1080)
 *  mx  / my  6% safe margins
 *  portrait / square / landscape orientation flags
 */
export const useOverlayFrame = () => {
  const frame = useCurrentFrame();
  const {fps, width: W, height: H} = useVideoConfig();
  const portrait = H > W * 1.1;
  const landscape = W > H * 1.1;
  return {
    frame,
    fps,
    t: frame / fps,
    W,
    H,
    u: Math.min(W, H) / 1080,
    mx: Math.round(W * 0.06),
    my: Math.round(H * 0.06),
    portrait,
    landscape,
    square: !portrait && !landscape,
  };
};

export const Dim: React.FC<{amount: number; o: number}> = ({amount, o}) => (
  <AbsoluteFill style={{backgroundColor: `rgba(6,5,8,${Math.max(0, amount * o)})`}} />
);

/** Dark plate for tree and board, with an optional faint blurred picture and a vignette. */
export const Backdrop: React.FC<{image?: string}> = ({image}) => (
  <AbsoluteFill>
    <AbsoluteFill style={{backgroundColor: '#15141a'}} />
    {image && (
      <Img src={resolveAsset(image)} style={{width: '100%', height: '100%', objectFit: 'cover', opacity: 0.22, filter: 'grayscale(0.5) blur(1px)'}} />
    )}
    <AbsoluteFill style={{background: 'radial-gradient(ellipse at center, rgba(0,0,0,0) 40%, rgba(0,0,0,0.55) 100%)'}} />
  </AbsoluteFill>
);

/**
 * Title band of a tree / board. The title is fitted to ONE line where it can be (down to 40px at a
 * 1080 short side); only below that floor does it wrap, never narrower than its longest word.
 * `bottom` is the band's estimated lower edge, so rows and callouts can keep clear of it.
 */
export const boardTitleLayout = (text: string | undefined, sub: string | undefined, W: number, u: number, mx: number, my: number) => {
  const maxW = W - 2 * mx;
  const base = 64 * u;
  const oneLine = fitSize(base, text ?? '', maxW, 0.86);
  const wordFit = fitSize(base, longestWord(text ?? ''), maxW, 0.86);
  const size = Math.min(wordFit, Math.max(oneLine, 40 * u));
  const subSize = 32 * u;
  const lines = text ? Math.max(1, Math.ceil((text.length * 0.86 * size) / maxW - 0.02)) : 0;
  const subLines = sub ? Math.max(1, Math.ceil((sub.length * subSize * 0.52) / maxW)) : 0;
  const bottom = !text && !sub ? 0 : my + lines * size * 1.1 + (sub ? 4 * u + subLines * subSize * 1.25 : 0);
  return {size, subSize, bottom};
};

export const BoardTitle: React.FC<{text?: string; sub?: string; o: number; accent: string}> = ({text, sub, o, accent}) => {
  const {W, u, mx, my} = useOverlayFrame();
  if (!text && !sub) return null;
  const {size, subSize} = boardTitleLayout(text, sub, W, u, mx, my);
  return (
    <div style={{position: 'absolute', top: my, left: mx, right: mx, textAlign: 'center', opacity: o}}>
      {text && (
        <div style={{fontFamily: TITLE_FONT, fontWeight: 900, fontSize: size, lineHeight: 1.1, color: accent, textShadow: SHADOW, letterSpacing: '0.03em'}}>
          {text}
        </div>
      )}
      {sub && <div style={{marginTop: 4 * u, fontFamily: SERIF_FONT, fontWeight: 600, fontSize: subSize, lineHeight: 1.25, color: OVERLAY.mutedInk}}>{sub}</div>}
    </div>
  );
};

/** Estimated top edge of the footnote band (H when there is no footnote). */
export const footnoteTop = (text: string | undefined, W: number, H: number, u: number, mx: number, my: number): number => {
  if (!text) return H;
  const size = 24 * u;
  const lines = Math.max(1, Math.ceil((text.length * size * 0.5) / (W - 2 * mx)));
  return H - my * 0.6 - lines * size * 1.3;
};

/**
 * Default rows pushed down (bottom row held) until the first row's tallest tile clears the title band.
 * minFirst is the lowest allowed centre of row 0, as a fraction of the height.
 */
export const rowsBelowTitle = (rows: number[], minFirst: number): number[] => {
  if (!rows.length || rows[0] >= minFirst) return rows;
  const r0 = rows[0];
  const last = rows[rows.length - 1];
  if (rows.length === 1 || last <= minFirst + 0.05) return rows.map((r) => r + (minFirst - r0));
  return rows.map((r) => minFirst + ((r - r0) * (last - minFirst)) / (last - r0));
};

export const Footnote: React.FC<{text?: string}> = ({text}) => {
  const {u, mx, my} = useOverlayFrame();
  if (!text) return null;
  return (
    <div style={{position: 'absolute', bottom: my * 0.6, left: mx, right: mx, textAlign: 'center', fontFamily: SERIF_FONT, fontSize: 24 * u, lineHeight: 1.3, color: 'rgba(210,200,180,0.7)'}}>
      {text}
    </div>
  );
};

/** Estimated height of a tile's name + sub block (for routing edges below it). */
export const tileLabelHeight = (ts: number, name: string, sub: string | undefined, big: boolean, labelW: number): number => {
  const nameSize = (big ? 38 : 30) * ts;
  const subSize = (big ? 28 : 23) * ts;
  const nameLines = Math.max(1, Math.ceil((name.length * nameSize * (big ? 0.8 : 0.55)) / labelW));
  const subLines = sub ? Math.max(1, Math.ceil((sub.length * subSize * 0.52) / labelW)) : 0;
  return 10 * ts + nameLines * nameSize * 1.15 + subLines * subSize * 1.2;
};

/** A square on a board or tree: image or initials, name and sub underneath. (x, y) is the square's centre. */
export const SquareTile: React.FC<{
  x: number;
  y: number;
  size: number;
  /** Label width; the label wraps inside it. */
  labelW: number;
  ts: number;
  o: number;
  accent: string;
  ink: string;
  image?: string;
  initials?: string;
  name: string;
  sub?: string;
  big?: boolean;
  emphasis?: boolean;
  dotted?: boolean;
  highlight?: boolean;
}> = ({x, y, size, labelW, ts, o, accent, ink, image, initials, name, sub, big, emphasis, dotted, highlight}) => {
  const glyph = initials ?? '—';
  const w = Math.max(size, labelW);
  const borderW = dotted ? Math.max(2, 3 * ts) : Math.max(2, (emphasis ? 6 : 4) * ts);
  // fit the glyph inside the square's inner width: Cinzel 700 capitals run ~0.8 em/char, wide ones (M, W) ~0.95
  const glyphSize = Math.min(size * 0.3, (size - 2 * borderW - 12 * ts) / (Math.max(1, glyph.length) * 0.95));
  return (
    <div
      style={{
        position: 'absolute',
        left: x - w / 2,
        top: y - size / 2,
        width: w,
        opacity: o,
        transform: `scale(${0.92 + 0.08 * o})`,
        transformOrigin: `50% ${size / 2}px`,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
      }}
    >
      <div
        style={{
          width: size,
          height: size,
          boxSizing: 'border-box',
          border: dotted ? `${borderW}px dashed rgba(230,222,200,0.55)` : `${borderW}px ${emphasis ? 'double' : 'solid'} ${accent}`,
          background: '#1d1c24',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          boxShadow: highlight ? `0 0 ${26 * ts}px ${accent}` : '0 8px 22px rgba(0,0,0,0.55)',
        }}
      >
        {image ? (
          <Img src={resolveAsset(image)} style={{width: '100%', height: '100%', objectFit: 'cover'}} />
        ) : (
          <div
            style={{
              fontFamily: TITLE_FONT,
              fontWeight: 700,
              fontSize: Math.max(1, glyphSize),
              lineHeight: 1,
              whiteSpace: 'nowrap',
              color: dotted ? 'rgba(230,222,200,0.65)' : 'rgba(200,195,210,0.45)',
            }}
          >
            {glyph}
          </div>
        )}
      </div>
      <div
        style={{
          marginTop: 10 * ts,
          fontFamily: big ? TITLE_FONT : SERIF_FONT,
          fontWeight: 700,
          fontSize: (big ? 38 : 30) * ts,
          lineHeight: 1.15,
          color: big || emphasis ? accent : ink,
          textShadow: SHADOW,
          textAlign: 'center',
          width: w,
        }}
      >
        {name}
      </div>
      {sub && (
        <div
          style={{
            fontFamily: SERIF_FONT,
            fontWeight: 600,
            fontSize: (big ? 28 : 23) * ts,
            lineHeight: 1.2,
            color: OVERLAY.mutedInk,
            textShadow: SHADOW,
            textAlign: 'center',
            width: w,
          }}
        >
          {sub}
        </div>
      )}
    </div>
  );
};

/** Tile scale for tree/board: full size in landscape, shrunk where the frame is only 1080 wide. */
export const tileScale = (W: number, H: number): number => Math.min(H / 1080, (W / 1920) * 1.35);

/** rowsY convention: <= 1 is a fraction of the height, > 1 is px in a 1080-tall reference frame. */
export const rowY = (rows: number[], row: number, H: number): number => {
  const frac = (v: number) => (v <= 1 ? v : v / 1080);
  const i = Math.max(0, row);
  if (!rows.length) return (0.3 + i * 0.25) * H;
  let f = frac(rows[Math.min(i, rows.length - 1)]);
  if (i >= rows.length) f += (i - rows.length + 1) * 0.2; // rows past the list continue downward
  return f * H;
};
