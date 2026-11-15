import React from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {SANS_FONT, SERIF_FONT, TITLE_FONT} from '../fonts';
import {Outro, Theme} from '../types';

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

export const HistoryOutro: React.FC<{outro: Outro; theme: Theme}> = ({outro, theme}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const appear = interpolate(frame, [fps * 0.2, fps * 0.9], [0, 1], clamp);
  const sub = interpolate(frame, [fps * 0.7, fps * 1.3], [0, 1], clamp);
  const buttonIn = spring({frame: frame - Math.round(fps * 0.8), fps, config: {damping: 11, stiffness: 190, mass: 0.7}});
  const pulse = 1 + 0.035 * Math.sin((frame / fps) * Math.PI * 2.2) * Math.min(buttonIn, 1);
  return (
    <AbsoluteFill style={{backgroundColor: '#060507', justifyContent: 'center', alignItems: 'center'}}>
      <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 30, padding: '0 8%'}}>
        <div
          style={{
            fontFamily: TITLE_FONT,
            fontWeight: 700,
            fontSize: 62,
            color: theme.captionColor,
            textAlign: 'center',
            opacity: appear,
            transform: `translateY(${interpolate(appear, [0, 1], [24, 0])}px)`,
          }}
        >
          {outro.title}
        </div>
        {outro.button && (
          <div
            style={{
              fontFamily: SANS_FONT,
              fontWeight: 800,
              fontSize: 40,
              letterSpacing: '0.04em',
              color: '#ffffff',
              backgroundColor: '#ff0033',
              padding: '0.55em 1.3em',
              borderRadius: 999,
              boxShadow: '0 10px 44px rgba(255, 0, 51, 0.45)',
              opacity: Math.min(1, buttonIn * 1.5),
              transform: `scale(${interpolate(buttonIn, [0, 1], [0.4, 1]) * pulse})`,
              whiteSpace: 'nowrap',
            }}
          >
            {outro.button}
          </div>
        )}
        <div
          style={{
            fontFamily: SERIF_FONT,
            fontWeight: 500,
            fontSize: 40,
            color: theme.accent,
            textAlign: 'center',
            opacity: sub,
          }}
        >
          {outro.subtitle}
        </div>
      </div>
    </AbsoluteFill>
  );
};
