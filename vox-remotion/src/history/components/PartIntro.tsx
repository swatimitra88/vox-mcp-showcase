import React from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {SERIF_FONT, TITLE_FONT} from '../fonts';
import {romanNumeral, safeInterpolate, withAlpha} from '../timeline';
import {IntroStyle, Theme} from '../types';

type IntroProps = {
  number: number;
  title: string;
  theme: Theme;
  durationInFrames: number;
  label: string;
  showNumber: boolean;
};

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

const Ornament: React.FC<{progress: number; accent: string; width?: number}> = ({progress, accent, width = 420}) => (
  <div style={{display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 18, width}}>
    <div
      style={{
        height: 2,
        flex: 1,
        transformOrigin: 'right center',
        transform: `scaleX(${progress})`,
        background: `linear-gradient(90deg, transparent, ${accent})`,
      }}
    />
    <div
      style={{
        width: 10,
        height: 10,
        transform: `rotate(45deg) scale(${progress})`,
        background: accent,
        boxShadow: `0 0 18px ${withAlpha(accent, 0x88 / 255)}`,
      }}
    />
    <div
      style={{
        height: 2,
        flex: 1,
        transformOrigin: 'left center',
        transform: `scaleX(${progress})`,
        background: `linear-gradient(90deg, ${accent}, transparent)`,
      }}
    />
  </div>
);

const Epic: React.FC<IntroProps> = ({number, title, theme, durationInFrames, label}) => {
  const frame = useCurrentFrame();
  const {fps, width} = useVideoConfig();

  const numeralIn = spring({frame: frame - Math.round(fps * 0.15), fps, config: {damping: 15, stiffness: 60}});
  const labelIn = interpolate(frame, [fps * 0.1, fps * 0.7], [0, 1], clamp);
  const titleIn = interpolate(frame, [fps * 0.55, fps * 1.25], [0, 1], clamp);
  const ornamentIn = spring({frame: frame - Math.round(fps * 0.7), fps, config: {damping: 18, stiffness: 80}});
  const fadeOut = safeInterpolate(frame, [durationInFrames - fps * 0.5, durationInFrames], [1, 0]);
  const tracking = interpolate(titleIn, [0, 1], [0.55, 0.14]);
  const glow = 0.5 + 0.5 * Math.sin(frame / (fps * 0.8));
  const numeral = romanNumeral(number);
  // Long numerals (XXVIII…) would overflow a 1080-wide frame at the full 210px.
  const numeralSize = Math.min(210, Math.floor((width * 0.86) / (numeral.length * 0.78)));

  return (
    <AbsoluteFill style={{backgroundColor: '#060507', justifyContent: 'center', alignItems: 'center', opacity: fadeOut}}>
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 50% 42%, ${withAlpha(theme.accent, (14 + glow * 10) / 255)} 0%, transparent 55%)`,
        }}
      />
      <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 34}}>
        <div
          style={{
            fontFamily: TITLE_FONT,
            fontWeight: 400,
            fontSize: 34,
            letterSpacing: '0.6em',
            paddingLeft: '0.6em',
            color: theme.captionColor,
            opacity: labelIn * 0.85,
            transform: `translateY(${interpolate(labelIn, [0, 1], [18, 0])}px)`,
          }}
        >
          {label.toUpperCase()}
        </div>
        <div
          style={{
            fontFamily: TITLE_FONT,
            fontWeight: 900,
            fontSize: numeralSize,
            lineHeight: 1,
            color: theme.accent,
            opacity: numeralIn,
            transform: `translateY(${interpolate(numeralIn, [0, 1], [60, 0])}px)`,
            textShadow: `0 0 60px ${withAlpha(theme.accent, 0x55 / 255)}, 0 6px 30px rgba(0,0,0,0.8)`,
          }}
        >
          {numeral}
        </div>
        <Ornament progress={ornamentIn} accent={theme.accent} />
        <div
          style={{
            fontFamily: SERIF_FONT,
            fontWeight: 600,
            fontSize: 54,
            color: theme.captionColor,
            letterSpacing: `${tracking}em`,
            paddingLeft: `${tracking}em`,
            opacity: titleIn,
            textAlign: 'center',
            // Same as Minimal: a percentage cap would resolve against the numeral-wide column and
            // wrap a short title while its tracking animates.
            width: 'max-content',
            maxWidth: Math.round(width * 0.86),
          }}
        >
          {title}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const Chapter: React.FC<IntroProps> = ({number, title, theme, durationInFrames, showNumber}) => {
  const frame = useCurrentFrame();
  const {fps, width} = useVideoConfig();
  const slide = spring({frame, fps, config: {damping: 17, stiffness: 90}});
  const barIn = spring({frame: frame - Math.round(fps * 0.25), fps, config: {damping: 20, stiffness: 110}});
  const titleIn = interpolate(frame, [fps * 0.4, fps * 1.0], [0, 1], clamp);
  const fadeOut = safeInterpolate(frame, [durationInFrames - fps * 0.45, durationInFrames], [1, 0]);
  // The left-aligned uppercase title has ~45% less room on a 1080-wide frame; shrink it there only.
  const fit = Math.min(1, width / 1440);

  return (
    <AbsoluteFill style={{backgroundColor: 'rgba(4,3,6,0.82)', justifyContent: 'center', opacity: fadeOut}}>
      <div style={{paddingLeft: '10%', display: 'flex', flexDirection: 'column', gap: 10}}>
        {showNumber && (
          <div
            style={{
              fontFamily: TITLE_FONT,
              fontWeight: 900,
              fontSize: 260,
              lineHeight: 0.95,
              color: 'transparent',
              WebkitTextStroke: `3px ${theme.accent}`,
              opacity: slide,
              transform: `translateX(${interpolate(slide, [0, 1], [-140, 0])}px)`,
            }}
          >
            {String(number).padStart(2, '0')}
          </div>
        )}
        <div
          style={{
            height: 4,
            width: showNumber ? 340 : 300,
            background: theme.accent,
            transformOrigin: 'left center',
            transform: `scaleX(${barIn})`,
            boxShadow: `0 0 22px ${withAlpha(theme.accent, 0x77 / 255)}`,
          }}
        />
        <div
          style={{
            fontFamily: TITLE_FONT,
            fontWeight: 700,
            // Without the numeral the title carries the card, so it takes the number's visual weight.
            fontSize: Math.round((showNumber ? 58 : 96) * fit),
            color: theme.captionColor,
            letterSpacing: '0.12em',
            opacity: titleIn,
            transform: `translateY(${interpolate(titleIn, [0, 1], [24, 0])}px)`,
            maxWidth: '82%',
          }}
        >
          {title.toUpperCase()}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const Minimal: React.FC<IntroProps> = ({number, title, theme, durationInFrames, label, showNumber}) => {
  const frame = useCurrentFrame();
  const {fps, width} = useVideoConfig();
  const appear = interpolate(frame, [0, fps * 0.4], [0, 1], clamp);
  const rule = spring({frame: frame - Math.round(fps * 0.15), fps, config: {damping: 20, stiffness: 130}});
  const fadeOut = safeInterpolate(frame, [durationInFrames - fps * 0.35, durationInFrames], [1, 0]);
  const upperLabel = label.toUpperCase();

  return (
    <AbsoluteFill
      style={{
        backgroundColor: 'rgba(5,4,8,0.75)',
        justifyContent: 'center',
        alignItems: 'center',
        opacity: Math.min(appear, fadeOut),
      }}
    >
      <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22}}>
        {showNumber && (
          <div
            style={{
              fontFamily: TITLE_FONT,
              fontSize: 30,
              letterSpacing: '0.5em',
              paddingLeft: '0.5em',
              color: theme.accent,
            }}
          >
            {upperLabel} {upperLabel === 'PART' ? romanNumeral(number) : number}
          </div>
        )}
        <Ornament progress={rule} accent={theme.accent} width={300} />
        <div
          style={{
            fontFamily: SERIF_FONT,
            fontWeight: 600,
            fontSize: showNumber ? 50 : 64,
            color: theme.captionColor,
            textAlign: 'center',
            // max-content stops the centred column squeezing a short title to the ornament's width.
            // The cap is in pixels: a percentage would resolve against that same narrow column.
            width: 'max-content',
            maxWidth: Math.round(width * 0.84),
          }}
        >
          {title}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const PartIntro: React.FC<{
  style: IntroStyle;
  number: number;
  title: string;
  theme: Theme;
  durationInFrames: number;
  label: string;
  showNumber: boolean;
}> = ({style, ...props}) => {
  switch (style) {
    case 'epic':
      return <Epic {...props} />;
    case 'chapter':
      return <Chapter {...props} />;
    case 'minimal':
      return <Minimal {...props} />;
  }
};
