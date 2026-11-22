// Animated mandala showcase for @remotion/shapes + @remotion/paths. One component for every aspect ratio:
// the mandala is sized from the shorter side and stays identical; the backdrop fills the rest.
import React from 'react';
import {AbsoluteFill, useVideoConfig} from 'remotion';
import {Background} from './Background';
import {Mandala} from './Mandala';
import {COLORS} from './theme';

export {MANDALA_FPS, MANDALA_FRAMES} from './theme';

export const MANDALA_SIZES = {
  square: {width: 1080, height: 1080},
  portrait: {width: 1080, height: 1920},
  landscape: {width: 1920, height: 1080},
} as const;

export const MandalaDemo: React.FC = () => {
  const {width, height} = useVideoConfig();
  const S = Math.min(width, height);
  return (
    <AbsoluteFill style={{backgroundColor: COLORS.night}}>
      <Background />
      <div style={{position: 'absolute', left: (width - S) / 2, top: (height - S) / 2, width: S, height: S}}>
        <Mandala size={S} />
      </div>
    </AbsoluteFill>
  );
};
