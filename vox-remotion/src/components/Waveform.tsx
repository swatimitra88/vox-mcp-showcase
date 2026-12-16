import {useAudioData, visualizeAudio} from '@remotion/media-utils';
import React from 'react';
import {AbsoluteFill, useCurrentFrame, useVideoConfig} from 'remotion';

const BARS = 48;
const FLAT = new Array<number>(BARS).fill(0);

// useAudioData (whole file) instead of useWindowedAudioData: visualizeAudio normalises by the buffer's
// peak, and with windows that peak depends on which windows happen to be loaded -> non-deterministic bars.
export const Waveform: React.FC<{src: string; color: string}> = ({src, color}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const audioData = useAudioData(src);

  let values = FLAT;
  if (audioData && frame / fps < audioData.durationInSeconds) {
    // Speech energy sits in the lowest bins (~0-2 kHz here), so use those on a dB scale, mirrored from the centre.
    const spectrum = visualizeAudio({audioData, frame, fps, numberOfSamples: 256, smoothing: true});
    const half = spectrum.slice(1, BARS / 2 + 1).map((v) => {
      const db = 20 * Math.log10(Math.max(v, 1e-4));
      return Math.min(1, Math.max(0, (db + 55) / 45));
    });
    values = [...half].reverse().concat(half);
  }

  const barWidth = (width * 0.4) / BARS;
  const maxHeight = height * 0.05;

  return (
    <AbsoluteFill style={{justifyContent: 'flex-end', alignItems: 'center', paddingBottom: height * 0.03}}>
      <div style={{display: 'flex', alignItems: 'center', gap: barWidth * 0.35, height: maxHeight}}>
        {values.map((v, i) => (
          <div
            key={i}
            style={{
              width: barWidth * 0.65,
              height: Math.max(3, v * maxHeight),
              borderRadius: barWidth,
              backgroundColor: color,
              opacity: 0.75,
            }}
          />
        ))}
      </div>
    </AbsoluteFill>
  );
};
