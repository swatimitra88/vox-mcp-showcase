import {fade} from '@remotion/transitions/fade';
import {linearTiming, TransitionSeries} from '@remotion/transitions';
import React from 'react';
import {AbsoluteFill, Img, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {resolveAsset} from '../lib/assets';

const KenBurns: React.FC<{src: string; index: number; durationInFrames: number}> = ({
  src,
  index,
  durationInFrames,
}) => {
  const frame = useCurrentFrame();
  const progress = interpolate(frame, [0, durationInFrames], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const zoomIn = index % 2 === 0;
  const scale = zoomIn ? 1.05 + progress * 0.13 : 1.18 - progress * 0.13;
  const panX = (index % 3 === 0 ? -1 : index % 3 === 1 ? 1 : 0) * progress * 3;

  return (
    <AbsoluteFill style={{overflow: 'hidden', backgroundColor: 'black'}}>
      <Img
        src={resolveAsset(src)}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform: `scale(${scale}) translateX(${panX}%)`,
        }}
      />
    </AbsoluteFill>
  );
};

const GradientBackground: React.FC<{color: string}> = ({color}) => {
  const frame = useCurrentFrame();
  const angle = 135 + Math.sin(frame / 90) * 25;
  return (
    <AbsoluteFill
      style={{background: `linear-gradient(${angle}deg, #0b0b12 0%, ${color} 140%)`}}
    />
  );
};

export const KenBurnsSlides: React.FC<{images: string[]; accentColor: string}> = ({
  images,
  accentColor,
}) => {
  const {fps, durationInFrames} = useVideoConfig();
  const n = images.length;

  if (n === 0) {
    return <GradientBackground color={accentColor} />;
  }

  // Each transition overlaps two slides, so slides are lengthened to still cover the full duration.
  const transition = n > 1 ? Math.min(Math.round(fps * 0.8), Math.floor(durationInFrames / n / 3)) : 0;
  const slide = Math.ceil((durationInFrames + (n - 1) * transition) / n);

  return (
    <TransitionSeries>
      {images.map((src, i) => (
        <React.Fragment key={`${src}-${i}`}>
          {i > 0 && transition > 0 ? (
            <TransitionSeries.Transition
              presentation={fade()}
              timing={linearTiming({durationInFrames: transition})}
            />
          ) : null}
          <TransitionSeries.Sequence durationInFrames={slide}>
            <KenBurns src={src} index={i} durationInFrames={slide} />
          </TransitionSeries.Sequence>
        </React.Fragment>
      ))}
    </TransitionSeries>
  );
};
