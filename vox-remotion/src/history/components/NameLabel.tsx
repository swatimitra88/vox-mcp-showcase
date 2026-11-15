import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {SERIF_FONT} from '../fonts';

export const NameLabel: React.FC<{name: string; accent: string}> = ({name, accent}) => {
  const frame = useCurrentFrame();
  const {width, height} = useVideoConfig();
  const opacity = interpolate(frame, [0, 12], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  // Portrait: sit above the Shorts/Reels bottom overlay and the lowerThird caption band.
  const bottom = height > width ? Math.round(height * 0.3) : 64;
  return (
    <AbsoluteFill style={{justifyContent: 'flex-end', alignItems: 'flex-start', pointerEvents: 'none'}}>
      <div
        style={{
          margin: `0 0 ${bottom}px 64px`,
          maxWidth: 'calc(100% - 128px)',
          padding: '10px 22px',
          borderLeft: `3px solid ${accent}`,
          background: 'rgba(5,4,8,0.45)',
          opacity,
        }}
      >
        <div
          style={{
            fontFamily: SERIF_FONT,
            fontWeight: 500,
            fontSize: 26,
            color: '#ffffff',
            letterSpacing: '0.02em',
          }}
        >
          {name}
        </div>
      </div>
    </AbsoluteFill>
  );
};
