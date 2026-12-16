import React, {useEffect, useId, useMemo, useState} from 'react';
import {AbsoluteFill, Easing, cancelRender, continueRender, delayRender} from 'remotion';
import {DEVANAGARI_FONT, IAST_FONT, TRANSLATION_FONT, VERSE_SOURCE_FONT, verseFontsReady} from '../../fonts';
import type {VerseCue} from '../../overlays';
import {secToFrames} from '../../timeline';
import type {Theme} from '../../types';
import {emphasisSet, isEmphasised, verseWords, type VerseWord} from '../../verse';
import {Dim, SHADOW, life, ramp, tint, useOverlayFrame} from './shared';

/* ------------------------------------------------------------------ measuring */

// Widths come from the real faces (canvas measureText shapes Devanagari exactly as the DOM does), in em
// at a 100px reference, cached. Only measured once the faces have loaded (useVerseFonts), never before:
// a width taken from a fallback face would be cached for good.
const REF = 100;
const widthCache = new Map<string, number>();
let ctx: CanvasRenderingContext2D | null = null;
const quoted = (stack: string) =>
  stack
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean)
    .map((f) => (/^["']/.test(f) ? f : `"${f}"`))
    .join(', ');

type Face = {family: string; style: 'normal' | 'italic'; weight: number; trackEm?: number};

const faces = (lang: 'sa' | 'hi' | 'mr') => ({
  deva: {family: DEVANAGARI_FONT[lang], style: 'normal', weight: 400} as Face,
  iast: {family: IAST_FONT, style: 'italic', weight: 400} as Face,
  tr: {family: TRANSLATION_FONT, style: 'normal', weight: 400} as Face,
  src: {family: VERSE_SOURCE_FONT, style: 'normal', weight: 700, trackEm: 0.1} as Face,
});

// The combining candrabindu (m̐, U+0310) is in no face on the card (no Google subset serves it), so
// the card draws it (CandrabinduMark) and measures its letter without it: it takes no width of its own.
const CANDRABINDU = '\u0310';
const stripDrawn = (text: string) => text.replace(/\u0310/g, '');

const measure = (text: string, face: Face): TextMetrics | null => {
  if (!ctx) ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return null;
  ctx.font = `${face.style} ${face.weight} ${REF}px ${quoted(face.family)}`;
  ctx.letterSpacing = `${(face.trackEm ?? 0) * REF}px`;
  return ctx.measureText(stripDrawn(text));
};

const emWidth = (text: string, face: Face): number => {
  const key = `${face.style}|${face.weight}|${face.trackEm ?? 0}|${face.family}|${text}`;
  const hit = widthCache.get(key);
  if (hit !== undefined) return hit;
  // letter-spacing also follows the last glyph in the DOM; canvas measures it the same way
  const m = measure(text, face);
  const w = m ? m.width / REF : stripDrawn(text).length * 0.6;
  widthCache.set(key, w);
  return w;
};

type InkBox = {advance: number; left: number; right: number; top: number};
const inkCache = new Map<string, InkBox>();
/** A letter's advance and ink box in em (left/right from its origin, top above the baseline), untracked. */
const inkBox = (text: string, face: Face): InkBox => {
  const key = `${face.style}|${face.weight}|${face.family}|${text}`;
  const hit = inkCache.get(key);
  if (hit) return hit;
  const m = measure(text, {...face, trackEm: 0});
  const box = m
    ? {advance: m.width / REF, left: -m.actualBoundingBoxLeft / REF, right: m.actualBoundingBoxRight / REF, top: m.actualBoundingBoxAscent / REF}
    : {advance: 0.6, left: 0, right: 0.6, top: 0.5};
  inkCache.set(key, box);
  return box;
};

/** Holds the frame until every face the card measures with (and the Devanagari subsets) has loaded. */
const useVerseFonts = (): boolean => {
  const [handle] = useState(() => delayRender('Loading verse fonts'));
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    verseFontsReady()
      .then(() =>
        Promise.all([
          ...Object.values(DEVANAGARI_FONT).map((f) => document.fonts.load(`400 40px ${quoted(f)}`, 'कर्म ॥ ꣳ᳚ ᳵक क॓')),
          document.fonts.load(`italic 400 40px ${quoted(IAST_FONT)}`, 'āṛṣḹ'),
          document.fonts.load(`400 40px ${quoted(TRANSLATION_FONT)}`, 'aṁ'),
          document.fonts.load(`700 40px ${quoted(VERSE_SOURCE_FONT)}`, 'Gā ṛ ṝ'),
        ]),
      )
      .then(() => {
        if (live) setReady(true);
        continueRender(handle);
      })
      .catch((err) => cancelRender(err));
    return () => {
      live = false;
    };
  }, [handle]);
  return ready;
};

/* ------------------------------------------------------------------ line breaking */

/** Greedy rows (lists of word indices) at a width limit; a word wider than the limit gets a row to itself. */
const greedy = (ws: number[], space: number, limit: number): number[][] => {
  const rows: number[][] = [];
  let cur: number[] = [];
  let w = 0;
  ws.forEach((x, i) => {
    if (cur.length && w + space + x > limit) {
      rows.push(cur);
      cur = [];
      w = 0;
    }
    w = cur.length ? w + space + x : x;
    cur.push(i);
  });
  if (cur.length) rows.push(cur);
  return rows;
};

/** Rows at the width limit; balanced = the narrowest limit that keeps the same row count (even halves of a pada). */
const wrap = (ws: number[], space: number, limit: number, balanced: boolean): number[][] => {
  const g = greedy(ws, space, limit);
  if (!balanced || g.length < 2) return g;
  let lo = Math.max(...ws);
  let hi = limit;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (greedy(ws, space, mid).length <= g.length) hi = mid;
    else lo = mid;
  }
  return greedy(ws, space, hi);
};

const rowWidth = (row: number[], ws: number[], space: number) => row.reduce((s, i) => s + ws[i], 0) + Math.max(0, row.length - 1) * space;

/* ------------------------------------------------------------------ layout */

const HAS_DEVANAGARI = /[ऀ-ॿ꣠-ꣿ᳐-᳿]/;
// Devanagari needs the tall line: Tiro's glyphs run from -0.545 em (stacked conjuncts, ॄ) to 1.058 em
// (reph over ी), and at 1.7 the half-leading keeps both inside each row, so wrapped rows never touch.
const LH_DEVA = 1.7;
const LH_IAST = 1.45;

type Text = {words: VerseWord[]; ws: number[]; space: number};
type Item =
  | {kind: 'deva'; line: number; rows: number[][]; size: number; lh: number; mt: number}
  | {kind: 'iast'; line: number; rows: number[][]; size: number; lh: number; mt: number}
  | {kind: 'rule'; h: number; mt: number}
  | {kind: 'para'; line: number; rows: number[][]; size: number; lh: number; mt: number}
  | {kind: 'source'; rows: number[][]; size: number; lh: number; mt: number};

const itemHeight = (it: Item) => it.mt + (it.kind === 'rule' ? it.h : it.rows.length * it.size * it.lh);

/* ------------------------------------------------------------------ the card */

/**
 * VERSE: scripture on screen. Devanagari largest (Tiro, per lang), IAST in Tiro's italic under each line,
 * a lotus divider, the meaning in Source Serif, the source in the title capitals. Everything is measured
 * with the real faces and laid out row by row here (the browser never wraps): type shrinks first with
 * every pada on one row (down to 0.72), then padas wrap at spaces only, balanced, down to 0.25.
 */
export const Verse: React.FC<{cue: VerseCue; theme: Theme}> = ({cue, theme}) => {
  const ready = useVerseFonts();
  const {t, fps, u, W, H, mx, my, portrait, landscape} = useOverlayFrame();
  const accent = cue.accent ?? theme.accent;
  const ink = theme.captionColor;
  const lower = cue.layout === 'lower';
  const lang = cue.lang ?? 'sa';
  const reveal = cue.reveal ?? 'lines';
  const d = cue.durationInSeconds;

  const layout = useMemo(() => {
    if (!ready) return null;
    const {deva: devaFace, iast: iastFace, tr: trFace, src: srcFace} = faces(lang);
    const text = (s: string, face: Face): Text => {
      const words = verseWords(s);
      return {words, ws: words.map((w) => emWidth(w.text, face)), space: emWidth(' ', face)};
    };
    const deva = cue.lines.map((l) => text(l, devaFace));
    const translit = (cue.transliteration ?? []).map((l) => text(l, iastFace));
    const paras = (cue.translation === undefined ? [] : Array.isArray(cue.translation) ? cue.translation : [cue.translation]).map((p) => ({
      ...text(p, trFace),
      devanagari: HAS_DEVANAGARI.test(p),
    }));
    const source = cue.source ? text(cue.source, srcFace) : null;
    const interleaved = translit.length > 0 && translit.length === deva.length;
    const ornament = cue.ornament !== false;

    // The box: center = the safe area; lower = a band above the bottom margin (higher in portrait, clear
    // of the Shorts/Reels controls), about half the frame, taller only when a long verse needs it.
    const maxW = W - 2 * mx;
    const bottom = lower ? (portrait ? Math.round(H * 0.16) : my) : 0;
    const bands = lower ? (portrait ? [0.42, 0.5] : landscape ? [0.5, 0.58, 0.66] : [0.55, 0.62, 0.7]).map((b) => H * b) : [H - 2 * my];
    const lim = maxW * 0.97;
    // a translation reads better at a book measure than across a 1920 frame
    const trLim = Math.min(lim, (lower ? 1300 : 1150) * u);
    const D0 = (lower ? 64 : 84) * u;
    // lower: the meaning keeps body-text size (like the other overlays' 28-32u) and a book measure of
    // about 90 characters, the credit 20u; the verse shrinks no further than LOWER_K_MIN before the band
    // grows instead (to two thirds of a landscape frame)
    const TR_FLOOR = 30 * u;
    const TR_MEASURE_EM = 42;
    const LOWER_K_MIN = 0.66;

    type Fit = {maxH: number; trLimit: number; floorT: boolean};
    const build = (k: number, wrapVerse: boolean, fit: Fit): {items: Item[]; ok: boolean; height: number} => {
      const D = D0 * k;
      const I = D * 0.48;
      const T = fit.floorT ? Math.max(D * 0.47, Math.min(TR_FLOOR, D * 0.72)) : D * (lower ? 0.47 : 0.46);
      const trLimit = fit.floorT ? Math.min(fit.trLimit, T * TR_MEASURE_EM) : fit.trLimit;
      const S = fit.floorT ? Math.max(D * 0.31, 20 * u) : D * 0.31;
      let ok = true;
      const verseRows = (x: Text, size: number) => {
        const px = x.ws.map((w) => w * size);
        const sp = x.space * size;
        if (Math.max(0, ...px) > lim) ok = false; // a word wider than the box: shrink, never break it
        if (!wrapVerse) {
          if (rowWidth(px.map((_, i) => i), px, sp) > lim) ok = false;
          return [px.map((_, i) => i)];
        }
        return wrap(px, sp, lim, true);
      };
      const proseRows = (x: Text, size: number, limit: number) => {
        const px = x.ws.map((w) => w * size);
        if (Math.max(0, ...px) > limit) ok = false;
        return wrap(px, x.space * size, limit, true); // balanced: no one-word last row
      };
      const items: Item[] = [];
      deva.forEach((x, i) => {
        items.push({kind: 'deva', line: i, rows: verseRows(x, D), size: D, lh: LH_DEVA, mt: i === 0 ? 0 : interleaved ? D * 0.22 : D * 0.08});
        // tucked up under its line (the Devanagari row's bottom leading is clear of ु ू ृ)
        if (interleaved) items.push({kind: 'iast', line: i, rows: verseRows(translit[i], I), size: I, lh: LH_IAST, mt: -D * 0.06});
      });
      if (!interleaved) {
        translit.forEach((x, i) => items.push({kind: 'iast', line: i, rows: verseRows(x, I), size: I, lh: LH_IAST, mt: i === 0 ? D * 0.22 : I * 0.12}));
      }
      if (paras.length || source) items.push({kind: 'rule', h: ornament ? D * 0.42 : Math.max(2, 2 * u), mt: D * (ornament ? 0.3 : 0.4)});
      paras.forEach((x, i) =>
        items.push({kind: 'para', line: i, rows: proseRows(x, T, trLimit), size: T, lh: x.devanagari ? LH_DEVA : 1.42, mt: i === 0 ? D * 0.28 : T * 0.45}),
      );
      if (source) items.push({kind: 'source', rows: proseRows(source, S, lim), size: S, lh: 1.4, mt: D * (paras.length ? 0.3 : 0.26)});
      const height = items.reduce((h, it) => h + itemHeight(it), 0);
      return {items, ok: ok && height <= fit.maxH, height};
    };
    // Largest type that fits: every pada on one row down to 0.72, then padas wrapped, down to kMin.
    const search = (attempt: (k: number, wrapVerse: boolean) => ReturnType<typeof build>, kMin: number) => {
      for (let k = 1; k >= Math.max(0.72, kMin) - 1e-9; k -= 0.02) {
        const b = attempt(k, false);
        if (b.ok) return b;
      }
      for (let k = 0.72; k >= kMin - 1e-9; k -= 0.02) {
        const b = attempt(k, true);
        if (b.ok) return b;
      }
      return null;
    };
    const tallest = bands[bands.length - 1];
    let best = null as ReturnType<typeof build> | null;
    // lower: a readable meaning at a book measure first, in the smallest band that holds it
    if (lower) {
      for (const maxH of bands) {
        best = search((k, wrapVerse) => build(k, wrapVerse, {maxH, trLimit: trLim, floorT: true}), LOWER_K_MIN);
        if (best) break;
      }
    }
    // Otherwise (and always in center) at each size the translation first keeps its book measure; a
    // long one may run the full width before the type gets smaller.
    if (!best) {
      best = search((k, wrapVerse) => {
        const b = build(k, wrapVerse, {maxH: tallest, trLimit: trLim, floorT: false});
        return b.ok || trLim >= lim ? b : build(k, wrapVerse, {maxH: tallest, trLimit: lim, floorT: false});
      }, 0.25);
    }
    if (!best) best = build(0.25, true, {maxH: tallest, trLimit: lim, floorT: false});
    return {...best, deva, translit, paras, source, interleaved, ornament, maxW, bottom};
  }, [ready, cue, lang, lower, W, H, mx, my, u, portrait, landscape]);

  // Absolute word times (follow) -> seconds into this cue's Sequence, which starts on a whole frame.
  const startSec = secToFrames(cue.atSec, fps) / fps;
  const spoken = useMemo(
    () => (cue.follow && cue.wordTimes ? cue.wordTimes.map((line) => line.map((w) => (w ? ([w[0] - startSec, w[1] - startSec] as [number, number]) : null))) : null),
    [cue.follow, cue.wordTimes, startSec],
  );

  // Reveal schedule, shrunk so everything is fully up ~1 s before the 0.4 s fade (as KineticQuote).
  const schedule = useMemo(() => {
    if (!layout) return null;
    const n = layout.deva.length;
    const gap0 = cue.lineEverySec ?? (reveal === 'words' ? 2.2 : 1.4);
    const RAMP_LINE = 0.6;
    const RAMP_WORD = 0.35;
    const build = (gap: number) => {
      const lineAt = layout.deva.map((_, i) => (reveal === 'fade' ? 0.1 : 0.1 + i * gap));
      const span = gap * 0.8;
      const wordAt = layout.deva.map((x, i) =>
        x.words.map((_, j) => {
          let at = reveal === 'words' ? lineAt[i] + (x.words.length > 1 ? (j / x.words.length) * span : 0) : lineAt[i];
          // with follow, a word is never revealed after it is spoken
          const sp = spoken?.[i]?.[j];
          if (sp) at = Math.min(at, Math.max(0, sp[0] - (reveal === 'words' ? 0.15 : 0.3)));
          return at;
        }),
      );
      const ramp0 = reveal === 'words' ? RAMP_WORD : reveal === 'fade' ? 0.7 : RAMP_LINE;
      const iastAt = layout.translit.map((_, i) =>
        layout.interleaved
          ? reveal === 'fade'
            ? 0.35
            : (wordAt[i]?.length ? Math.min(...wordAt[i]) : lineAt[i] ?? 0.1) + (reveal === 'words' ? span * 0.5 : 0.25)
          : 0,
      );
      const devaDone = Math.max(0.1 + ramp0, ...wordAt.flat().map((a) => a + ramp0));
      if (!layout.interleaved) layout.translit.forEach((_, i) => (iastAt[i] = (reveal === 'fade' ? 0.35 : devaDone - 0.1) + i * 0.15));
      const versesDone = Math.max(devaDone, ...iastAt.map((a) => a + RAMP_LINE));
      const ruleAt = reveal === 'fade' ? 0.45 : versesDone - 0.2;
      const paraAt = layout.paras.map((_, i) => (reveal === 'fade' ? 0.55 : versesDone + 0.1) + i * 0.35);
      const sourceAt = reveal === 'fade' ? 0.7 : (paraAt.length ? paraAt[paraAt.length - 1] : versesDone) + 0.4;
      const end = Math.max(versesDone, ruleAt + 0.6, ...paraAt.map((a) => a + 0.7), layout.source ? sourceAt + 0.5 : 0);
      return {wordAt, ramp0, iastAt, ruleAt, paraAt, sourceAt, end, scale: 1};
    };
    const budget = Math.max(Math.min(0.6, d * 0.5), d - 1.4);
    let s = build(gap0);
    if (s.end > budget && n > 1 && reveal !== 'fade') {
      let lo = 0.05;
      let hi = gap0;
      if (build(lo).end <= budget) {
        for (let i = 0; i < 20; i++) {
          const mid = (lo + hi) / 2;
          if (build(mid).end <= budget) lo = mid;
          else hi = mid;
        }
        s = build(lo);
      } else s = build(lo);
    }
    // still too long (a very short cue): compress every time and ramp together
    if (s.end > budget) s.scale = budget / s.end;
    return s;
  }, [layout, cue.lineEverySec, reveal, d, spoken]);

  if (!layout || !schedule) return null;
  const o = life(t, d);
  const sc = schedule.scale;
  const up = (at: number, dur: number) => ramp(t, at * sc, (at + dur) * sc, Easing.out(Easing.cubic));
  const emph = emphasisSet(cue.emphasis);
  const face = faces(lang);
  const {items, deva, translit, paras, source} = layout;
  const lift = (p: number, size: number) => `translateY(${(1 - p) * Math.min(14 * u, size * 0.2)}px)`;

  const renderItem = (it: Item, key: number) => {
    if (it.kind === 'rule') {
      const p = up(schedule.ruleAt, 0.6);
      return (
        <div key={key} style={{marginTop: it.mt, height: it.h, display: 'flex', justifyContent: 'center', opacity: p}}>
          {layout.ornament ? (
            <Ornament height={it.h} maxWidth={layout.maxW * 0.7} accent={accent} p={p} />
          ) : (
            <div style={{width: layout.maxW * 0.28 * (0.5 + 0.5 * p), height: it.h, background: tint(accent, 0.8)}} />
          )}
        </div>
      );
    }
    const base: React.CSSProperties = {marginTop: it.mt, fontSize: it.size, lineHeight: it.lh, textAlign: 'center', textShadow: SHADOW};
    if (it.kind === 'deva') {
      const x = deva[it.line];
      return (
        <div key={key} lang={lang} style={{...base, fontFamily: DEVANAGARI_FONT[lang], fontWeight: 400, color: ink}}>
          {it.rows.map((row, ri) => (
            <div key={ri} style={{whiteSpace: 'nowrap'}}>
              {row.map((wi, n) => {
                const w = x.words[wi];
                const p = up(schedule.wordAt[it.line][wi], schedule.ramp0);
                const sp = spoken?.[it.line]?.[wi];
                const lit = sp ? Math.min(ramp(t, sp[0] - 0.06, sp[0] + 0.08, Easing.linear), 1 - ramp(t, sp[1] + 0.12, sp[1] + 0.45, Easing.linear)) : 0;
                const em = isEmphasised(w, emph);
                const color = em ? accent : lit > 0 ? `color-mix(in srgb, ${accent} ${Math.round(lit * 100)}%, ${ink})` : ink;
                return (
                  <React.Fragment key={wi}>
                    {n > 0 ? ' ' : null}
                    <span
                      style={{
                        display: 'inline-block',
                        opacity: p,
                        transform: reveal === 'words' ? lift(p, it.size) : undefined,
                        color,
                        textShadow: lit > 0 ? `0 0 ${18 * u * lit}px ${tint(accent, 0.55 * lit)}, ${SHADOW}` : SHADOW,
                      }}
                    >
                      {w.text}
                    </span>
                  </React.Fragment>
                );
              })}
            </div>
          ))}
        </div>
      );
    }
    if (it.kind === 'iast') {
      const x = translit[it.line];
      const p = up(schedule.iastAt[it.line], 0.6);
      return (
        <div key={key} lang="sa-Latn" style={{...base, fontFamily: IAST_FONT, fontStyle: 'italic', color: tint(ink, 0.84), opacity: p, transform: lift(p, it.size)}}>
          {it.rows.map((row, ri) => (
            <div key={ri} style={{whiteSpace: 'nowrap'}}>
              {row.map((wi, n) => (
                <React.Fragment key={wi}>
                  {n > 0 ? ' ' : null}
                  <span style={{color: isEmphasised(x.words[wi], emph) ? accent : undefined}}>{withCandrabindu(x.words[wi].text, face.iast)}</span>
                </React.Fragment>
              ))}
            </div>
          ))}
        </div>
      );
    }
    const x = it.kind === 'para' ? paras[it.line] : source!;
    const p = it.kind === 'para' ? up(schedule.paraAt[it.line], 0.7) : up(schedule.sourceAt, 0.5);
    return (
      <div
        key={key}
        style={{
          ...base,
          fontFamily: it.kind === 'para' ? TRANSLATION_FONT : VERSE_SOURCE_FONT,
          fontWeight: it.kind === 'para' ? 400 : 700,
          letterSpacing: it.kind === 'source' ? '0.1em' : undefined,
          color: it.kind === 'para' ? tint(ink, 0.94) : accent,
          // capped below 1: at exactly opacity 1 Chrome dropped the credit's layer and it rendered dim (see KineticQuote)
          opacity: Math.min(0.999, p),
          transform: lift(p, it.size),
        }}
      >
        {it.rows.map((row, ri) => (
          <div key={ri} style={{whiteSpace: 'nowrap'}}>
            {withCandrabindu(row.map((wi) => x.words[wi].text).join(' '), it.kind === 'para' ? face.tr : face.src)}
          </div>
        ))}
      </div>
    );
  };

  const block = (
    <div style={{position: 'relative', width: layout.maxW, display: 'flex', flexDirection: 'column', alignItems: 'stretch', opacity: o}}>
      {items.map(renderItem)}
    </div>
  );

  if (lower) {
    const top = layout.bottom + layout.height;
    return (
      <AbsoluteFill style={{pointerEvents: 'none'}}>
        <Dim amount={cue.dim ?? 0} o={o} />
        <AbsoluteFill
          style={{
            opacity: o,
            background: `linear-gradient(to top, rgba(6,5,8,0.88) 0px, rgba(6,5,8,0.8) ${Math.round(layout.bottom + layout.height * 0.6)}px, rgba(6,5,8,0.55) ${Math.round(top + 0.04 * H)}px, rgba(6,5,8,0) ${Math.round(top + 0.2 * H)}px)`,
          }}
        />
        <div style={{position: 'absolute', left: mx, right: mx, bottom: layout.bottom, display: 'flex', justifyContent: 'center'}}>{block}</div>
      </AbsoluteFill>
    );
  }
  return (
    <AbsoluteFill style={{pointerEvents: 'none', alignItems: 'center', justifyContent: 'center'}}>
      <Dim amount={cue.dim ?? 0.72} o={o} />
      <AbsoluteFill style={{opacity: o, background: 'radial-gradient(ellipse at center, rgba(0,0,0,0) 45%, rgba(0,0,0,0.35) 100%)'}} />
      {block}
    </AbsoluteFill>
  );
};

/**
 * Text with each letter that carries a combining candrabindu (m̐ M̐, U+0310) drawn by the card: the
 * letter (and any other marks on it) in the text face, the candrabindu as a small SVG centred over the
 * letter's ink, just above its top.
 */
const withCandrabindu = (text: string, face: Face): React.ReactNode => {
  if (!text.includes(CANDRABINDU)) return text;
  const out: React.ReactNode[] = [];
  let plain = '';
  let n = 0;
  // clusters: a letter with its combining marks (or stray marks at the start)
  for (const [cluster] of text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    if (!cluster.includes(CANDRABINDU)) {
      plain += cluster;
      continue;
    }
    if (plain) out.push(plain);
    plain = '';
    const letter = stripDrawn(cluster);
    out.push(
      <span key={n++} style={{whiteSpace: 'nowrap'}}>
        {letter}
        <CandrabinduMark letter={letter} face={face} />
      </span>,
    );
  }
  if (plain) out.push(plain);
  return out;
};

/** Zero-width anchor on the baseline right after its letter; the mark hangs above that letter's ink. */
const CandrabinduMark: React.FC<{letter: string; face: Face}> = ({letter, face}) => {
  const box = inkBox(letter, face);
  const track = face.trackEm ?? 0;
  const italic = face.style === 'italic';
  const w = 0.34; // em
  const h = 0.24;
  const gap = 0.07;
  // centre of the letter's ink, from the anchor (letter-spacing follows the letter, before the anchor);
  // an italic letter leans, so its top sits right of its box centre
  const cx = -track - box.advance + (box.left + box.right) / 2 + (italic ? 0.2 * (box.top / 2 + gap + h / 2) : 0);
  const stroke = face.weight >= 600 ? 15 : 11;
  return (
    <span aria-hidden style={{display: 'inline-block', width: 0, height: 0, position: 'relative', verticalAlign: 'baseline'}}>
      <svg
        viewBox="0 0 100 70"
        style={{position: 'absolute', left: `${cx - w / 2}em`, bottom: `${box.top + gap}em`, width: `${w}em`, height: `${h}em`, overflow: 'visible'}}
      >
        <path d="M10 26 C16 66 84 66 90 26" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" />
        <circle cx={50} cy={12} r={stroke * 0.85} fill="currentColor" />
      </svg>
    </span>
  );
};

/** Two rules with a dot at each inner end and a small lotus between them, drawn in the accent colour. */
const Ornament: React.FC<{height: number; maxWidth: number; accent: string; p: number}> = ({height, maxWidth, accent, p}) => {
  const width = Math.min(maxWidth, height * 10);
  const s = 0.55 + 0.45 * p;
  // gradient ids are document-wide: two cards with different accents must not share them
  const id = useId().replace(/:/g, '');
  return (
    <svg width={width} height={height} viewBox="0 0 400 40" style={{overflow: 'visible'}}>
      <defs>
        <linearGradient id={`${id}l`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor={accent} stopOpacity={0} />
          <stop offset="1" stopColor={accent} stopOpacity={0.9} />
        </linearGradient>
        <linearGradient id={`${id}r`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor={accent} stopOpacity={0.9} />
          <stop offset="1" stopColor={accent} stopOpacity={0} />
        </linearGradient>
      </defs>
      <g transform={`translate(200 0) scale(${s} 1) translate(-200 0)`}>
        <rect x={14} y={27} width={144} height={1.6} fill={`url(#${id}l)`} />
        <rect x={242} y={27} width={144} height={1.6} fill={`url(#${id}r)`} />
        <circle cx={164} cy={27.8} r={2.4} fill={accent} />
        <circle cx={236} cy={27.8} r={2.4} fill={accent} />
      </g>
      <g fill={tint(accent, 0.22)} stroke={accent} strokeWidth={1.6} strokeLinejoin="round" opacity={p}>
        {/* outer, side, then the centre petal; a base line under them */}
        <path d="M200 34 C186 34 174 29 168 21 C181 20 193 26 200 34 Z" />
        <path d="M200 34 C214 34 226 29 232 21 C219 20 207 26 200 34 Z" />
        <path d="M200 34 C189 30 180 20 182 9 C192 13 199 23 200 34 Z" />
        <path d="M200 34 C211 30 220 20 218 9 C208 13 201 23 200 34 Z" />
        <path d="M200 3 C209 12 210 25 200 34 C190 25 191 12 200 3 Z" />
        <path d="M184 37.5 L216 37.5" fill="none" strokeLinecap="round" />
      </g>
    </svg>
  );
};
