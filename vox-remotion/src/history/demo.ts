import transcript from '../../public/demo/transcript.json';
import type {HistoryManifestInput} from './schema';
import type {Word} from './types';

// Words for one window of the demo narration, relative to the window start.
const wordsBetween = (from: number, to: number): Word[] =>
  transcript.words
    .filter((w) => w.type === 'word' && w.start >= from && w.end <= to + 0.001)
    .map((w) => ({text: w.text, startSec: +(w.start - from).toFixed(3), endSec: +(w.end - from).toFixed(3)}));

const take = (from: number, to: number) => ({
  audio: 'demo/narration.mp3',
  audioStartSec: from,
  audioEndSec: to,
  words: wordsBetween(from, to),
});

export const historyDemoManifest: HistoryManifestInput = {
  title: "The Emperor's Visit",
  format: 'landscape',
  parts: [
    {
      title: "The Emperor's Visit",
      introStyle: 'epic',
      segments: [{...take(0, 4.9), image: 'demo/img_01.jpg', captionStyle: 'karaoke', nameLabel: 'Alexander the Great'}],
    },
    {
      title: 'The Golden Crown',
      introStyle: 'chapter',
      segments: [
        {...take(4.9, 7.96), image: 'demo/img_04.jpg', captionStyle: 'cinematic'},
        {...take(7.96, 12), image: 'demo/img_29.jpg', captionStyle: 'lowerThird'},
      ],
    },
  ],
  outro: {title: 'To be continued…', subtitle: 'Part II — tomorrow', button: 'SUBSCRIBE'},
};

// Shallow-merged under --props, but the whole `manifest` key is replaced, so nothing here leaks into jobs.
export const historyNeutralManifest: HistoryManifestInput = {
  parts: [{introDurationInSeconds: 0, segments: [{audio: 'demo/narration.mp3', image: null}]}],
  transitionSfx: null,
  outro: null,
};
