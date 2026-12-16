import React from 'react';
import {AbsoluteFill, Img, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {resolveAsset} from '../../lib/assets';
import {safeInterpolate} from '../timeline';
import type {MotionPreset, Theme} from '../types';

/** The film grade on images: sepia plus a slight contrast lift and desaturation, scaled by theme.tone. */
export const toneFilter = (theme: Theme, satMul = 1) =>
  `sepia(${theme.sepia}) contrast(${(1 + 0.06 * theme.tone).toFixed(3)}) saturate(${((1 - 0.08 * theme.tone) * satMul).toFixed(3)})`;

const motionTransform = (preset: MotionPreset, progress: number): {scale: number; x: number; y: number} => {
  switch (preset) {
    case 'zoomIn':
      return {scale: 1.08 + 0.14 * progress, x: 0, y: 0};
    case 'zoomOut':
      return {scale: 1.24 - 0.14 * progress, x: 0, y: 0};
    case 'panLeft':
      return {scale: 1.18, x: interpolate(progress, [0, 1], [4, -4]), y: 0};
    case 'panRight':
      return {scale: 1.18, x: interpolate(progress, [0, 1], [-4, 4]), y: 0};
    case 'driftUp':
      return {scale: 1.16, x: 0, y: interpolate(progress, [0, 1], [3, -3])};
    case 'driftDown':
      return {scale: 1.16, x: 0, y: interpolate(progress, [0, 1], [-3, 3])};
    case 'hold':
      // matches VideoCutaway's full-frame scale so a clip -> still handoff is seamless
      return {scale: 1, x: 0, y: 0};
  }
};

const GRAIN_URI = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter="url(#n)" opacity="0.6"/></svg>`,
)}`;

export const FilmGrade: React.FC<{theme: Theme}> = ({theme}) => {
  const frame = useCurrentFrame();
  const gx = (frame * 37) % 240;
  const gy = (frame * 53) % 240;
  return (
    <>
      {theme.grain > 0 && (
        <AbsoluteFill
          style={{
            backgroundImage: `url("${GRAIN_URI}")`,
            backgroundPosition: `${gx}px ${gy}px`,
            opacity: theme.grain,
            mixBlendMode: 'overlay',
            pointerEvents: 'none',
          }}
        />
      )}
      {theme.vignette > 0 && (
        <AbsoluteFill
          style={{
            background: `radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,${(0.55 * theme.vignette).toFixed(3)}) 100%)`,
            pointerEvents: 'none',
          }}
        />
      )}
    </>
  );
};

const GradientFallback: React.FC<{seed: number}> = ({seed}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const angle = (seed * 47) % 360;
  const drift = Math.sin(frame / (fps * 4)) * 12;
  return (
    <AbsoluteFill
      style={{
        background: `linear-gradient(${angle + drift}deg, #14100b 0%, #2a2115 45%, #0d0c12 100%)`,
      }}
    />
  );
};

export const Background: React.FC<{
  image: string | null;
  motion: MotionPreset;
  theme: Theme;
  durationInFrames: number;
  seed: number;
}> = ({image, motion, theme, durationInFrames, seed}) => {
  const frame = useCurrentFrame();
  const progress = safeInterpolate(frame, [0, durationInFrames], [0, 1]);
  const {scale, x, y} = motionTransform(motion, progress);

  return (
    <AbsoluteFill style={{backgroundColor: '#000'}}>
      {image ? (
        <Img
          src={resolveAsset(image)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            transform: `scale(${scale}) translate(${x}%, ${y}%)`,
            filter: toneFilter(theme),
          }}
        />
      ) : (
        <GradientFallback seed={seed} />
      )}
      <AbsoluteFill style={{backgroundColor: `rgba(5, 4, 8, ${theme.imageDim})`}} />
    </AbsoluteFill>
  );
};
