import React from 'react';
import {Composition} from 'remotion';
import {historyDemoManifest, historyNeutralManifest, historyShowcaseManifest, historyVersesManifest} from './history/demo';
import {HistoryVideo} from './history/HistoryVideo';
import {calculateHistoryMetadata} from './history/metadata';
import {historyPropsSchema} from './history/schema';
import {calculateNarratedMetadata} from './lib/metadata';
import {MANDALA_FPS, MANDALA_FRAMES, MANDALA_SIZES, MandalaDemo} from './mandala/MandalaDemo';
import {Narrated} from './Narrated';
import {DIMENSIONS, FPS, narratedSchema, type NarratedProps} from './schema';

// Input props are shallow-merged over defaultProps, so anything a pipeline job omits falls back to these.
// Keep them neutral: no images, title or transcript that could leak into a real render.
const neutralProps: NarratedProps = {
  audioFile: 'demo/narration.mp3',
  images: [],
  title: '',
  orientation: 'landscape',
  musicVolume: 0.15,
  accentColor: '#F5B83D',
  showWaveform: true,
};

const demoProps: NarratedProps = {
  ...neutralProps,
  images: ['demo/img_01.jpg', 'demo/img_04.jpg', 'demo/img_29.jpg'],
  title: 'Alexander the Great',
  transcriptFile: 'demo/transcript.json',
};

const shared = {
  component: Narrated,
  schema: narratedSchema,
  calculateMetadata: calculateNarratedMetadata,
  // Placeholders; calculateMetadata sets the real values from the audio and orientation.
  fps: FPS,
  durationInFrames: FPS * 10,
  ...DIMENSIONS.landscape,
};

const historyShared = {
  component: HistoryVideo,
  schema: historyPropsSchema,
  calculateMetadata: calculateHistoryMetadata,
  fps: FPS,
  durationInFrames: FPS * 10,
  ...DIMENSIONS.landscape,
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition id="Narrated" defaultProps={neutralProps} {...shared} />
      <Composition id="NarratedDemo" defaultProps={demoProps} {...shared} />
      <Composition id="History" defaultProps={{manifest: historyNeutralManifest}} {...historyShared} />
      <Composition id="HistoryDemo" defaultProps={{manifest: historyDemoManifest}} {...historyShared} />
      <Composition id="HistoryShowcase" defaultProps={{manifest: historyShowcaseManifest}} {...historyShared} />
      <Composition id="HistoryVerses" defaultProps={{manifest: historyVersesManifest}} {...historyShared} />
      {/* Animated mandala showcase (@remotion/shapes + @remotion/paths), silent, 15 s. */}
      <Composition id="MandalaDemo" component={MandalaDemo} fps={MANDALA_FPS} durationInFrames={MANDALA_FRAMES} {...MANDALA_SIZES.square} />
      <Composition id="MandalaDemoPortrait" component={MandalaDemo} fps={MANDALA_FPS} durationInFrames={MANDALA_FRAMES} {...MANDALA_SIZES.portrait} />
      <Composition id="MandalaDemoLandscape" component={MandalaDemo} fps={MANDALA_FPS} durationInFrames={MANDALA_FRAMES} {...MANDALA_SIZES.landscape} />
    </>
  );
};
