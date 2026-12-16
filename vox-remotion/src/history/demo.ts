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

/**
 * Chant timings for the Gītā 2.47 card, as a reciter might take it (no audio: the segment is silent, its
 * words exist only so `follow` has something to light). "कर्मफलहेतुर्भूर्मा" is split in two, the way a
 * transcript can break a long compound, to show a card word matching consecutive spoken words.
 */
const gita247Chant: Word[] = [
  ['कर्मण्येवाधिकारस्ते', 1.3, 2.6],
  ['मा', 2.7, 2.95],
  ['फलेषु', 3.0, 3.6],
  ['कदाचन।', 3.65, 4.4],
  ['मा', 4.9, 5.15],
  ['कर्मफलहेतु', 5.2, 6.0],
  ['र्भूर्मा', 6.0, 6.6],
  ['ते', 6.65, 6.9],
  ['सङ्गोऽस्त्वकर्मणि॥', 7.0, 8.2],
].map(([text, startSec, endSec]) => ({text: text as string, startSec: startSec as number, endSec: endSec as number}));

/**
 * Verse cards (type 'verse') in each layout and reveal, public-domain scripture only. Silent segments
 * carry most of them; the last part anchors a verse to the demo narration with atText.
 */
export const historyVersesManifest: HistoryManifestInput = {
  title: 'Verses on screen',
  format: 'landscape',
  theme: {accent: '#e0a63a'},
  transitionSfx: null,
  parts: [
    {
      title: 'Scripture on screen',
      introStyle: 'chapter',
      introDurationInSeconds: 2.4,
      segments: [
        {
          durationInSeconds: 11,
          image: 'demo/img_01.jpg',
          captionStyle: 'none',
          words: gita247Chant,
          overlays: [
            {
              type: 'verse',
              lines: ['कर्मण्येवाधिकारस्ते मा फलेषु कदाचन ।', 'मा कर्मफलहेतुर्भूर्मा ते सङ्गोऽस्त्वकर्मणि ॥४७॥'],
              transliteration: ['karmaṇy evādhikāras te mā phaleṣu kadācana |', 'mā karmaphalahetur bhūr mā te saṅgo ’stv akarmaṇi || 47 ||'],
              translation:
                'Your right is to action alone, never to its fruits. Let the fruit of action not be your motive, nor let yourself cling to inaction.',
              source: 'Bhagavad Gītā 2.47',
              reveal: 'lines',
              follow: true,
              atSec: 0,
            },
          ],
        },
        {
          durationInSeconds: 9,
          image: 'demo/img_04.jpg',
          overlays: [
            {
              type: 'verse',
              lang: 'hi',
              lines: ['श्रीगुरु चरन सरोज रज निज मनु मुकुरु सुधारि ।', 'बरनउँ रघुबर बिमल जसु जो दायकु फल चारि ॥'],
              transliteration: ['śrīguru carana saroja raja nija manu mukuru sudhāri |', 'baranaũ raghubara bimala jasu jo dāyaku phala cāri ||'],
              translation:
                'With the dust of my Guru’s lotus feet I polish the mirror of my mind, and sing the spotless glory of Raghubar, which grants the four fruits of life.',
              source: 'Śrī Hanumān Cālīsā · opening dohā',
              reveal: 'words',
              emphasis: ['श्रीगुरु', 'रघुबर'],
            },
          ],
        },
        {
          durationInSeconds: 10,
          image: 'demo/img_29.jpg',
          overlays: [
            {
              type: 'verse',
              layout: 'lower',
              lines: ['ईशा वास्यमिदं सर्वं यत्किञ्च जगत्यां जगत् ।', 'तेन त्यक्तेन भुञ्जीथा मा गृधः कस्यस्विद्धनम् ॥१॥'],
              transliteration: ['īśā vāsyam idaṃ sarvaṃ yat kiñca jagatyāṃ jagat |', 'tena tyaktena bhuñjīthā mā gṛdhaḥ kasya svid dhanam || 1 ||'],
              translation:
                'All this, whatever moves in this moving world, is pervaded by the Lord. Enjoy it through renunciation; do not covet anyone’s wealth.',
              source: 'Īśa Upaniṣad 1',
            },
          ],
        },
        {
          durationInSeconds: 12,
          image: 'demo/img_01.jpg',
          overlays: [
            {
              // the long case: four 17-syllable padas, each with its IAST, and a two-sentence meaning
              type: 'verse',
              lines: [
                'शान्ताकारं भुजगशयनं पद्मनाभं सुरेशं',
                'विश्वाधारं गगनसदृशं मेघवर्णं शुभाङ्गम् ।',
                'लक्ष्मीकान्तं कमलनयनं योगिभिर्ध्यानगम्यं',
                'वन्दे विष्णुं भवभयहरं सर्वलोकैकनाथम् ॥',
              ],
              transliteration: [
                'śāntākāraṃ bhujagaśayanaṃ padmanābhaṃ sureśaṃ',
                'viśvādhāraṃ gaganasadṛśaṃ meghavarṇaṃ śubhāṅgam |',
                'lakṣmīkāntaṃ kamalanayanaṃ yogibhir dhyānagamyaṃ',
                'vande viṣṇuṃ bhavabhayaharaṃ sarvalokaikanātham ||',
              ],
              translation:
                'I bow to Viṣṇu, serene in form, who rests on the serpent, from whose navel the lotus springs, lord of the gods, support of the universe, vast as the sky, dark as a rain cloud, auspicious in every limb. Beloved of Lakṣmī, lotus-eyed, reached by yogis in meditation, he takes away the fear of worldly existence and is the one lord of all the worlds.',
              source: 'Viṣṇu dhyāna śloka',
              lineEverySec: 1.2,
            },
          ],
        },
      ],
    },
    {
      title: 'On the narration',
      introStyle: 'minimal',
      introDurationInSeconds: 1.6,
      segments: [
        {
          ...take(0, 7.96),
          image: 'demo/img_29.jpg',
          captionStyle: 'karaoke',
          overlays: [
            {
              type: 'verse',
              lines: ['वासांसि जीर्णानि यथा विहाय नवानि गृह्णाति नरोऽपराणि ।', 'तथा शरीराणि विहाय जीर्णान्यन्यानि संयाति नवानि देही ॥२२॥'],
              transliteration: ['vāsāṃsi jīrṇāni yathā vihāya navāni gṛhṇāti naro ’parāṇi |', 'tathā śarīrāṇi vihāya jīrṇāny anyāni saṃyāti navāni dehī || 22 ||'],
              translation:
                'As a man casts off worn-out clothes and puts on others that are new, so the embodied self casts off worn-out bodies and enters others that are new.',
              source: 'Bhagavad Gītā 2.22',
              reveal: 'fade',
              ornament: false,
              atText: 'stood over the body',
            },
          ],
        },
      ],
    },
  ],
  outro: null,
};
