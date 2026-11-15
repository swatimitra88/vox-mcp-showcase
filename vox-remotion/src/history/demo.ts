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

/**
 * Maps + documentary overlays, timed against the demo narration with atText phrases.
 * Silent segments (durationInSeconds, no audio) carry the full-frame devices.
 */
export const historyShowcaseManifest: HistoryManifestInput = {
  title: 'Maps and overlays',
  format: 'landscape',
  captionSet: 'documentary',
  parts: [
    {
      title: 'The Voyage to Alexandria',
      introStyle: 'epic',
      segments: [
        {
          ...take(0, 4.9),
          image: 'demo/img_01.jpg',
          overlays: [{type: 'date', text: '30 BC', note: 'Alexandria, Egypt', style: 'stamp', atSec: 0.2, durationInSeconds: 1.6}],
          maps: [
            {
              atText: 'a Roman emperor',
              offsetSec: -0.2,
              entry: 'circleReveal',
              camera: {from: {lon: 19, lat: 37, span: 36}, to: {lon: 24, lat: 35, span: 24}},
              labels: [{lon: 19.5, lat: 34.2, text: 'MEDITERRANEAN SEA', kind: 'sea'}],
              routes: [
                {
                  id: 'voyage',
                  points: [[12.3, 41.75], [15.6, 38.1], [20, 36], [24.5, 34.3], [29.9, 31.2]],
                  drawFromSec: 0.4,
                  drawToSec: 2.6,
                  traveller: {icon: 'ship'},
                },
              ],
              pins: [
                {lon: 12.5, lat: 41.9, label: 'Rome', atSec: 0.2, size: 'lg'},
                {lon: 29.9, lat: 31.2, label: 'Alexandria', routeId: 'voyage', size: 'lg'},
              ],
              timeline: {from: -100, to: 50, ticks: [-100, -50, 1, 50], marker: [{atSec: 0.4, year: -30}]},
            },
          ],
        },
      ],
    },
    {
      title: 'The Golden Crown',
      introStyle: 'chapter',
      segments: [
        {
          ...take(4.9, 7.96),
          image: 'demo/img_04.jpg',
          captionStyle: 'cinematic',
          overlays: [
            {type: 'portrait', image: 'demo/img_29.jpg', name: 'Augustus', dates: '63 BC – AD 14', note: 'First Roman emperor', side: 'left', atText: 'He laid'},
            {type: 'stat', from: 0, to: 293, label: 'years in the tomb', position: 'upperRight', dim: 0, atText: 'golden crown', durationInSeconds: 2.2},
          ],
        },
        {
          ...take(7.96, 12),
          image: 'demo/img_29.jpg',
          captionStyle: 'lowerThird',
          nameLabel: 'Alexander the Great',
          overlays: [
            {type: 'quote', kind: 'quote', lines: ['“I wished to see a king,', 'not corpses.”'], attribution: '— Augustus, per Suetonius', atText: 'little too close', durationInSeconds: 3.2},
          ],
        },
        {
          durationInSeconds: 5.5,
          image: 'demo/img_01.jpg',
          overlays: [
            {
              type: 'tree',
              title: 'The Julio-Claudians',
              subtitle: 'Rome’s first dynasty',
              background: 'demo/img_04.jpg',
              nodes: [
                {id: 'caesar', name: 'Julius Caesar', dates: '100–44 BC', initials: 'JC', row: 0, col: 0.5},
                {id: 'augustus', name: 'Augustus', dates: '27 BC – AD 14', image: 'demo/img_29.jpg', row: 1, col: 0.3, size: 'lg', highlight: true},
                {id: 'livia', name: 'Livia', dates: '58 BC – AD 29', initials: 'L', row: 1, col: 0.72, size: 'sm', queenOf: 'augustus'},
                {id: 'tiberius', name: 'Tiberius', dates: 'AD 14–37', initials: 'T', row: 2, col: 0.15},
                {id: 'caligula', name: 'Caligula', dates: 'AD 37–41', initials: 'C', row: 2, col: 0.5},
                {id: 'claudius', name: 'Claudius', dates: 'AD 41–54', initials: 'CL', row: 2, col: 0.85},
              ],
              edges: [
                {from: 'caesar', to: 'augustus', label: 'adopted', dashed: true},
                {from: 'augustus', to: 'tiberius', label: 'adopted', dashed: true},
                {from: 'augustus', to: 'caligula'},
                {from: 'augustus', to: 'claudius'},
              ],
              callout: {nodeId: 'augustus', text: 'Visited the tomb', sub: '30 BC'},
              footnote: 'Simplified: great-nephews and grandsons shown as direct lines',
            },
          ],
        },
        {
          durationInSeconds: 4.5,
          image: 'demo/img_04.jpg',
          overlays: [
            {
              type: 'thenNow',
              then: {image: 'demo/img_29.jpg', shape: 'coin', caption: 'A king buried in gold', label: '323 BC'},
              now: {shape: 'ledger', caption: 'The tomb is still lost', label: 'TODAY', rows: [
                {label: 'Searches', value: '140+'},
                {label: 'Sites dug', value: '40'},
                {label: 'Tomb found', value: '0', strong: true},
              ]},
            },
          ],
        },
        {
          durationInSeconds: 4,
          image: 'demo/img_29.jpg',
          overlays: [
            {
              type: 'board',
              title: 'Who saw the body?',
              squares: [
                {name: 'Augustus', note: '30 BC', image: 'demo/img_29.jpg', emphasis: true},
                {name: 'Caligula', note: 'took the breastplate', initials: 'C'},
                {name: 'Septimius Severus', note: 'sealed the tomb', blank: true},
                {name: 'Unknown', note: 'after AD 200', dotted: true, blank: true},
              ],
            },
          ],
        },
      ],
    },
  ],
  outro: {title: 'To be continued…', subtitle: 'Next: the search for the tomb', button: 'SUBSCRIBE'},
};
