import React from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {fontFamily} from '../lib/font';

export const TitleCard: React.FC<{title: string; accentColor: string; durationInFrames: number}> = ({
  title,
  accentColor,
  durationInFrames,
}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const enter = spring({frame, fps, config: {damping: 14, stiffness: 120}});
  const exit = interpolate(frame, [durationInFrames - 12, durationInFrames], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const rule = interpolate(frame, [6, 24], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

  return (
    <AbsoluteFill style={{justifyContent: 'flex-start', alignItems: 'center', paddingTop: height * 0.09, opacity: exit}}>
      <div
        style={{
          fontFamily,
          fontWeight: 800,
          fontSize: Math.min(width, height) * 0.075,
          color: 'white',
          letterSpacing: '0.02em',
          textAlign: 'center',
          maxWidth: width * 0.85,
          textShadow: '0 4px 24px rgba(0,0,0,0.8)',
          transform: `translateY(${(1 - enter) * -40}px)`,
          opacity: enter,
        }}
      >
        {title}
      </div>
      <div
        style={{
          marginTop: 18,
          height: 6,
          width: width * 0.18 * rule,
          borderRadius: 3,
          backgroundColor: accentColor,
        }}
      />
    </AbsoluteFill>
  );
};
