import React from 'react';
import {AbsoluteFill, Html5Audio, Sequence, useVideoConfig} from 'remotion';
import {Captions} from './components/Captions';
import {KenBurnsSlides} from './components/KenBurnsSlides';
import {TitleCard} from './components/TitleCard';
import {Waveform} from './components/Waveform';
import {resolveAsset} from './lib/assets';
import type {NarratedProps} from './schema';

export const Narrated: React.FC<NarratedProps> = ({
  audioFile,
  images,
  title,
  captions = [],
  musicFile,
  musicVolume,
  accentColor,
  showWaveform,
}) => {
  const {fps} = useVideoConfig();
  const audioSrc = resolveAsset(audioFile);
  const titleFrames = Math.round(fps * 2.5);

  return (
    <AbsoluteFill style={{backgroundColor: 'black'}}>
      <KenBurnsSlides images={images} accentColor={accentColor} />
      <AbsoluteFill
        style={{
          background:
            'linear-gradient(180deg, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0) 28%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.7) 100%)',
        }}
      />
      {title ? (
        <Sequence durationInFrames={titleFrames} layout="none">
          <TitleCard title={title} accentColor={accentColor} durationInFrames={titleFrames} />
        </Sequence>
      ) : null}
      <Captions captions={captions} accentColor={accentColor} />
      {showWaveform ? <Waveform src={audioSrc} color={accentColor} /> : null}
      <Html5Audio src={audioSrc} />
      {musicFile ? <Html5Audio src={resolveAsset(musicFile)} volume={musicVolume} loop /> : null}
    </AbsoluteFill>
  );
};
