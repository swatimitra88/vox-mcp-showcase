import React from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {MONO_FONT, SANS_FONT, SERIF_FONT} from '../fonts';
import {pageAt, paginate, safeInterpolate, secToFrames, toLines, withAlpha} from '../timeline';
import type {CaptionStyle, Theme, Word} from '../types';

type CaptionProps = {
  words: Word[];
  theme: Theme;
  style: CaptionStyle;
};

/** Seconds, in the captions' own (segment-local) clock, while a full-frame overlay owns the screen. */
export type MutedWindow = {from: number; to: number};

/** 1 = fully visible, 0 = hidden: fades over `fade` seconds outside each window instead of cutting. */
export const muteOpacity = (sec: number, windows: MutedWindow[], fade = 0.25): number => {
  let o = 1;
  for (const w of windows) {
    if (sec >= w.from && sec < w.to) return 0;
    if (sec < w.from) o = Math.min(o, (w.from - sec) / fade);
    else o = Math.min(o, (sec - w.to) / fade);
  }
  return Math.max(0, Math.min(1, o));
};

const findActive = (words: Word[], sec: number): number => {
  for (let i = words.length - 1; i >= 0; i--) {
    if (sec >= words[i].startSec) return i;
  }
  return -1;
};

const containerStyle: React.CSSProperties = {
  justifyContent: 'center',
  alignItems: 'center',
  padding: '0 7%',
};

const rowStyle: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'center',
  alignItems: 'baseline',
  columnGap: '0.42em',
  rowGap: '0.18em',
  textAlign: 'center',
};

const Karaoke: React.FC<CaptionProps> = ({words, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const sec = frame / fps;
  const pages = React.useMemo(() => paginate(words, 5), [words]);
  const page = pageAt(pages, sec);
  if (!page) return null;
  const activeIdx = findActive(page.words, sec);

  return (
    <AbsoluteFill style={containerStyle}>
      <div style={{...rowStyle, fontFamily: SANS_FONT, fontWeight: 800, fontSize: 58}}>
        {page.words.map((w, i) => {
          const active = i === activeIdx;
          const spoken = i <= activeIdx;
          return (
            <span
              key={`${w.startSec}-${i}`}
              style={{
                display: 'inline-block',
                color: active ? theme.accent : theme.captionColor,
                opacity: spoken ? 1 : 0.45,
                transform: active ? 'scale(1.07)' : 'scale(1)',
                transformOrigin: 'center bottom',
                textShadow: active
                  ? `0 0 28px ${withAlpha(theme.accent, 0x99 / 255)}, 0 2px 12px rgba(0,0,0,0.9)`
                  : '0 2px 12px rgba(0,0,0,0.9)',
              }}
            >
              {w.text}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

const PopWord: React.FC<CaptionProps> = ({words, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const sec = frame / fps;
  const pages = React.useMemo(() => paginate(words, 4), [words]);
  const page = pageAt(pages, sec);
  if (!page) return null;
  const activeIdx = findActive(page.words, sec);

  return (
    <AbsoluteFill style={containerStyle}>
      <div style={{...rowStyle, fontFamily: SANS_FONT, fontWeight: 800, fontSize: 62}}>
        {page.words.map((w, i) => {
          if (i > activeIdx) {
            // Reserve the word's space so the line never reflows as words land.
            return (
              <span key={i} style={{display: 'inline-block', opacity: 0}}>
                {w.text}
              </span>
            );
          }
          const pop = spring({
            frame: frame - secToFrames(w.startSec, fps),
            fps,
            config: {damping: 11, stiffness: 180, mass: 0.6},
          });
          const active = i === activeIdx;
          return (
            <span
              key={`${w.startSec}-${i}`}
              style={{
                display: 'inline-block',
                color: active ? theme.accent : theme.captionColor,
                opacity: pop,
                transform: `scale(${interpolate(pop, [0, 1], [1.1, 1])}) translateY(${interpolate(pop, [0, 1], [18, 0])}px) rotate(${interpolate(pop, [0, 1], [2, 0])}deg)`,
                transformOrigin: 'center center',
                textShadow: '0 3px 16px rgba(0,0,0,0.95)',
              }}
            >
              {w.text}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

const Typewriter: React.FC<CaptionProps> = ({words, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const sec = frame / fps;
  const pages = React.useMemo(() => paginate(words, 6), [words]);
  const page = pageAt(pages, sec);
  if (!page) return null;

  return (
    <AbsoluteFill style={containerStyle}>
      <div
        style={{
          ...rowStyle,
          fontFamily: MONO_FONT,
          fontWeight: 600,
          fontSize: 48,
          background: 'rgba(0,0,0,0.45)',
          padding: '0.5em 0.8em',
          borderRadius: 8,
          maxWidth: '92%',
        }}
      >
        {page.words.map((w, i) => {
          const wordDur = Math.max(w.endSec - w.startSec, 0.12);
          const charsShown =
            sec < w.startSec
              ? 0
              : Math.min(w.text.length, Math.ceil(((sec - w.startSec) / wordDur) * w.text.length) + 1);
          const isTyping = charsShown > 0 && charsShown < w.text.length;
          return (
            <span key={i} style={{display: 'inline-block', color: theme.captionColor}}>
              <span style={{visibility: 'hidden', position: 'absolute'}}>{w.text}</span>
              <span aria-hidden style={{display: 'inline-block', minWidth: `${w.text.length}ch`}}>
                {w.text.slice(0, charsShown)}
                {isTyping && <span style={{color: theme.accent}}>▌</span>}
              </span>
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

const Cinematic: React.FC<CaptionProps> = ({words, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const sec = frame / fps;
  const lines = React.useMemo(() => toLines(words, 7), [words]);
  const line = pageAt(lines, sec);
  if (!line) return null;
  const local = frame - secToFrames(line.startSec, fps);
  const appear = safeInterpolate(local, [0, Math.round(fps * 0.6)], [0, 1]);
  const tracking = interpolate(appear, [0, 1], [0.32, 0.06]);

  return (
    <AbsoluteFill style={containerStyle}>
      <div
        style={{
          fontFamily: SERIF_FONT,
          fontWeight: 600,
          fontSize: 60,
          color: theme.captionColor,
          textAlign: 'center',
          letterSpacing: `${tracking}em`,
          opacity: appear,
          textShadow: '0 3px 20px rgba(0,0,0,0.95)',
          lineHeight: 1.35,
          maxWidth: '90%',
        }}
      >
        {line.words.map((w) => w.text).join(' ')}
      </div>
    </AbsoluteFill>
  );
};

const SlideUp: React.FC<CaptionProps> = ({words, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const sec = frame / fps;
  const lines = React.useMemo(() => toLines(words, 6), [words]);
  const line = pageAt(lines, sec);
  if (!line) return null;
  const local = frame - secToFrames(line.startSec, fps);
  const rise = spring({frame: local, fps, config: {damping: 16, stiffness: 120}});
  const activeIdx = findActive(line.words, sec);

  return (
    <AbsoluteFill style={containerStyle}>
      <div style={{overflow: 'hidden', padding: '0.15em 0'}}>
        <div
          style={{
            ...rowStyle,
            fontFamily: SANS_FONT,
            fontWeight: 700,
            fontSize: 56,
            transform: `translateY(${interpolate(rise, [0, 1], [110, 0])}%)`,
          }}
        >
          {line.words.map((w, i) => (
            <span
              key={i}
              style={{
                display: 'inline-block',
                color: i === activeIdx ? theme.accent : theme.captionColor,
                textShadow: '0 3px 16px rgba(0,0,0,0.95)',
              }}
            >
              {w.text}
            </span>
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const HighlightBox: React.FC<CaptionProps> = ({words, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const sec = frame / fps;
  const pages = React.useMemo(() => paginate(words, 4), [words]);
  const page = pageAt(pages, sec);
  if (!page) return null;
  const activeIdx = findActive(page.words, sec);

  return (
    <AbsoluteFill style={containerStyle}>
      <div style={{...rowStyle, fontFamily: SANS_FONT, fontWeight: 800, fontSize: 56}}>
        {page.words.map((w, i) => {
          const active = i === activeIdx;
          return (
            <span
              key={`${w.startSec}-${i}`}
              style={{
                display: 'inline-block',
                padding: '0.08em 0.22em',
                borderRadius: 12,
                backgroundColor: active ? theme.accent : 'transparent',
                color: active ? '#141008' : theme.captionColor,
                boxShadow: active ? `0 6px 30px ${withAlpha(theme.accent, 0x55 / 255)}` : undefined,
                textShadow: active ? 'none' : '0 2px 12px rgba(0,0,0,0.9)',
              }}
            >
              {w.text}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

const BlurReveal: React.FC<CaptionProps> = ({words, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const sec = frame / fps;
  const lines = React.useMemo(() => toLines(words, 6), [words]);
  const line = pageAt(lines, sec);
  if (!line) return null;

  return (
    <AbsoluteFill style={containerStyle}>
      <div style={{...rowStyle, fontFamily: SERIF_FONT, fontWeight: 600, fontSize: 62}}>
        {line.words.map((w, i) => {
          const reveal = safeInterpolate(
            frame - secToFrames(w.startSec, fps),
            [0, Math.round(fps * 0.35)],
            [0, 1],
          );
          return (
            <span
              key={`${w.startSec}-${i}`}
              style={{
                display: 'inline-block',
                color: theme.captionColor,
                opacity: reveal,
                filter: `blur(${interpolate(reveal, [0, 1], [10, 0])}px)`,
                textShadow: '0 3px 18px rgba(0,0,0,0.9)',
              }}
            >
              {w.text}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

const Stamp: React.FC<CaptionProps> = ({words, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const sec = frame / fps;
  const pages = React.useMemo(() => paginate(words, 4), [words]);
  const page = pageAt(pages, sec);
  if (!page) return null;
  const activeIdx = findActive(page.words, sec);

  return (
    <AbsoluteFill style={containerStyle}>
      <div style={{...rowStyle, fontFamily: SANS_FONT, fontWeight: 800, fontSize: 58}}>
        {page.words.map((w, i) => {
          if (i > activeIdx) {
            return (
              <span key={i} style={{display: 'inline-block', opacity: 0}}>
                {w.text}
              </span>
            );
          }
          const slam = spring({
            frame: frame - secToFrames(w.startSec, fps),
            fps,
            config: {damping: 16, stiffness: 320, mass: 0.5},
          });
          const tilt = ((i * 7) % 5) - 2;
          const active = i === activeIdx;
          return (
            <span
              key={`${w.startSec}-${i}`}
              style={{
                display: 'inline-block',
                color: active ? theme.accent : theme.captionColor,
                opacity: Math.min(1, slam * 2),
                transform: `scale(${interpolate(slam, [0, 1], [1.9, 1])}) rotate(${tilt}deg)`,
                transformOrigin: 'center center',
                textTransform: 'uppercase',
                textShadow: '0 4px 18px rgba(0,0,0,0.95)',
              }}
            >
              {w.text}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

const LowerThird: React.FC<CaptionProps> = ({words, theme}) => {
  const frame = useCurrentFrame();
  const {fps, height} = useVideoConfig();
  const sec = frame / fps;
  const lines = React.useMemo(() => toLines(words, 8), [words]);
  const line = pageAt(lines, sec);
  if (!line) return null;
  const local = frame - secToFrames(line.startSec, fps);
  const barIn = spring({frame: local, fps, config: {damping: 18, stiffness: 140}});
  const activeIdx = findActive(line.words, sec);
  // px from height, not a % (CSS % padding resolves against width); 173px at 1080 tall, clears mobile UI in portrait.
  const bottomPad = Math.round(height * 0.16);

  return (
    <AbsoluteFill
      style={{justifyContent: 'flex-end', alignItems: 'flex-start', padding: `0 8% ${bottomPad}px`}}
    >
      <div style={{display: 'flex', gap: 26, alignItems: 'stretch', maxWidth: '92%'}}>
        <div
          style={{
            width: 7,
            flexShrink: 0,
            borderRadius: 4,
            background: theme.accent,
            transformOrigin: 'center top',
            transform: `scaleY(${barIn})`,
            boxShadow: `0 0 18px ${withAlpha(theme.accent, 0x66 / 255)}`,
          }}
        />
        <div
          style={{
            ...rowStyle,
            justifyContent: 'flex-start',
            textAlign: 'left',
            fontFamily: SANS_FONT,
            fontWeight: 600,
            fontSize: 44,
            lineHeight: 1.4,
          }}
        >
          {line.words.map((w, i) => (
            <span
              key={i}
              style={{
                display: 'inline-block',
                color: theme.captionColor,
                opacity: i <= activeIdx ? 1 : 0.35,
                textShadow: '0 2px 12px rgba(0,0,0,0.95)',
              }}
            >
              {w.text}
            </span>
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const OneWord: React.FC<CaptionProps> = ({words, theme}) => {
  const frame = useCurrentFrame();
  const {fps, width} = useVideoConfig();
  const sec = frame / fps;
  const idx = findActive(words, sec);
  if (idx < 0) return null;
  const w = words[idx];
  const pop = spring({
    frame: frame - secToFrames(w.startSec, fps),
    fps,
    config: {damping: 13, stiffness: 240, mass: 0.5},
  });
  const punch = /[.!?]$/.test(w.text);
  const label = w.text.replace(/[.,!?;:]$/, '');
  // Cap by the text box (86% padding x 92% maxWidth) so long words don't split mid-word on 1080-wide frames.
  const fitSize = (width * 0.86 * 0.92) / (Math.max(label.length, 1) * 0.75);
  const fontSize = Math.min(Math.min(120, 900 / Math.max(w.text.length, 4)) + 40, fitSize);

  return (
    <AbsoluteFill style={containerStyle}>
      <div
        style={{
          fontFamily: SANS_FONT,
          fontWeight: 900,
          fontSize,
          textTransform: 'uppercase',
          letterSpacing: '0.02em',
          color: punch ? theme.accent : theme.captionColor,
          opacity: Math.min(1, pop * 2),
          transform: `scale(${interpolate(pop, [0, 1], [1.35, 1])})`,
          textShadow: punch
            ? `0 0 44px ${withAlpha(theme.accent, 0x77 / 255)}, 0 4px 22px rgba(0,0,0,0.9)`
            : '0 4px 22px rgba(0,0,0,0.9)',
          textAlign: 'center',
          maxWidth: '92%',
          wordBreak: 'break-word',
        }}
      >
        {label}
      </div>
    </AbsoluteFill>
  );
};

export const HistoryCaptions: React.FC<CaptionProps & {mutedWindows?: MutedWindow[]}> = ({mutedWindows, ...rest}) => {
  // A full-frame overlay owns the screen while it is up: the caption stands down instead of landing on
  // the tree's dates or repeating a quote's words. Done once here rather than in each of the ten styles.
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const sec = frame / fps;
  const windows = mutedWindows ?? [];
  // When a window closes, words already spoken under it must not flash back as a stale page.
  const closed = windows.filter((w) => w.to <= sec).map((w) => w.to);
  const resumeAt = closed.length ? Math.max(...closed) : null;
  const words = React.useMemo(
    () => (resumeAt === null ? rest.words : rest.words.filter((w) => w.endSec > resumeAt)),
    [rest.words, resumeAt],
  );
  const opacity = muteOpacity(sec, windows);
  if (opacity <= 0 || words.length === 0) return null;
  const props: CaptionProps = {...rest, words};
  return <AbsoluteFill style={{opacity}}>{renderStyle(props)}</AbsoluteFill>;
};

const renderStyle = (props: CaptionProps): React.ReactNode => {
  switch (props.style) {
    case 'karaoke':
      return <Karaoke {...props} />;
    case 'popWord':
      return <PopWord {...props} />;
    case 'typewriter':
      return <Typewriter {...props} />;
    case 'cinematic':
      return <Cinematic {...props} />;
    case 'slideUp':
      return <SlideUp {...props} />;
    case 'highlightBox':
      return <HighlightBox {...props} />;
    case 'blurReveal':
      return <BlurReveal {...props} />;
    case 'stamp':
      return <Stamp {...props} />;
    case 'lowerThird':
      return <LowerThird {...props} />;
    case 'oneWord':
      return <OneWord {...props} />;
    default:
      return null;
  }
};
