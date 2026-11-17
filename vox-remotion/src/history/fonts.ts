import {loadFont as loadCinzel} from '@remotion/google-fonts/Cinzel';
import {loadFont as loadCormorant} from '@remotion/google-fonts/CormorantGaramond';
import {getInfo as cormorantSCInfo} from '@remotion/google-fonts/CormorantSC';
import {loadFont as loadInter} from '@remotion/google-fonts/Inter';
import {loadFont as loadNotoSerifDevanagari} from '@remotion/google-fonts/NotoSerifDevanagari';
import {loadFont as loadSourceCodePro} from '@remotion/google-fonts/SourceCodePro';
import {getInfo as sourceSerifInfo, loadFont as loadSourceSerif} from '@remotion/google-fonts/SourceSerif4';
import {loadFont as loadSpectralSC} from '@remotion/google-fonts/SpectralSC';
import {loadFont as loadTiroHindi} from '@remotion/google-fonts/TiroDevanagariHindi';
import {loadFont as loadTiroMarathi} from '@remotion/google-fonts/TiroDevanagariMarathi';
import {getInfo as tiroSaInfo, loadFont as loadTiroSanskrit} from '@remotion/google-fonts/TiroDevanagariSanskrit';

// Weights are the ones the History components ask for (the old project silently fell back for
// Inter 900 and Cinzel 600). latin-ext covers IAST/transliteration diacritics, except in Cinzel (below).
const subsets: ('latin' | 'latin-ext')[] = ['latin', 'latin-ext'];
const cinzel = loadCinzel('normal', {weights: ['400', '600', '700', '900'], subsets});
// Cinzel's latin-ext file claims U+1E00-1E9F but has no dot-below letters (ṛ ṣ ṇ ṭ ḍ ṃ ḥ ḷ), so Chrome
// drew them as true lowercase from a system serif inside Cinzel's small-cap words ('KṛṣṇA'). Spectral SC
// has them, as small caps (lowercase in) and full caps (capitals in) close to Cinzel's in height and
// weight, and only fills in the glyphs Cinzel lacks: latin-ext only, 900 falls back to its 800.
const titleFallback = loadSpectralSC('normal', {weights: ['400', '600', '700', '800'], subsets: ['latin-ext']});
const sourceSerif = loadSourceSerif('normal', {weights: ['400', '500', '600', '700'], subsets});
const sourceSerifItalic = loadSourceSerif('italic', {weights: ['400', '600'], subsets});
// Cormorant is a high-contrast display Garamond (hairline ~0.024em): use it at 62px and above only.
const cormorant = loadCormorant('normal', {weights: ['500', '600', '700'], subsets});
loadCormorant('italic', {weights: ['500', '600', '700'], subsets});
const inter = loadInter('normal', {weights: ['500', '600', '700', '800', '900'], subsets});
// Replaces the old system 'Courier New', which isn't guaranteed in headless Chrome.
const mono = loadSourceCodePro('normal', {weights: ['500', '600'], subsets});

// Scripture (the verse card). Tiro's three Devanagari faces share one design and differ in regional
// letterforms. Checked with fontTools + hb-shape on the woff2 files these subsets fetch (v7): all three
// shape क्ष ज्ञ श्र र्म द्ध ङ्ग स्त्व द्य ह्म ञ्च हृ as conjunct/reph glyphs and cover ं ँ ः ऽ, nukta क़ ज़ फ़
// (precomposed or with ़), । ॥, ०-९, ॐ, ॰ and udātta/anudātta ॑ ॒. Only the Sanskrit face has the Vedic
// Extensions (U+1CD0-1CF9) and Devanagari Extended (U+A8E0-A8FD, e.g. ꣳ); the Marathi face also lacks
// U+0900. So Hindi and Marathi fall back to Tiro Sanskrit, cluster by cluster, for those marks.
// latin carries the space, NBSP, digits and punctuation; latin-ext the IAST letters in a translation.
const tiroSa = loadTiroSanskrit('normal', {weights: ['400'], subsets: ['devanagari', 'latin', 'latin-ext']});
const tiroHi = loadTiroHindi('normal', {weights: ['400'], subsets: ['devanagari', 'latin']});
const tiroMr = loadTiroMarathi('normal', {weights: ['400'], subsets: ['devanagari', 'latin']});

/** Registers one extra face for a Google Fonts file (a URL a loadFont subset also uses is fetched once). */
const extraFace = (family: string, url: string | undefined, unicodeRange: string, style = 'normal', weight = '400'): Promise<unknown> => {
  if (!url || typeof FontFace === 'undefined' || typeof document === 'undefined') return Promise.resolve();
  const face = new FontFace(family, `url(${url}) format('woff2')`, {style, weight, unicodeRange});
  document.fonts.add(face);
  return face.load();
};

// Tiro Sanskrit's devanagari file has jihvāmūlīya ᳵ and upadhmānīya ᳶ (U+1CF5-1CF6, shaped with the
// following ka/pa as one ligature), but Google's unicode-range for that subset skips them, so Chrome
// never asked Tiro for them (one came from a system font, one was tofu). This face is the same file
// with the range it really covers. It claims the whole Devanagari block too: a cluster is shaped in one
// font, so a range on the two marks alone would split क from ᳵ and lose the ligature.
const VEDIC_FAMILY = 'Verse Devanagari Vedic';
const vedic = extraFace(
  VEDIC_FAMILY,
  tiroSaInfo().fonts.normal?.['400']?.devanagari,
  'U+0900-097F, U+1CD0-1CF9, U+200C-200D, U+25CC, U+A830-A839, U+A8E0-A8FF',
);
// The Vedic grave/acute ॓ ॔ (U+0953-0954) are in no Tiro face; Noto Serif Devanagari has them (and the
// whole block), so a cluster carrying one is drawn in that serif instead of a system face.
const notoDeva = loadNotoSerifDevanagari('normal', {weights: ['400'], subsets: ['devanagari']});

// Transliteration: Tiro's own Latin italic, drawn for IAST beside the Devanagari. It has ā ī ū ṛ ṝ ḷ ṃ ḥ
// ṅ ñ ṭ ḍ ṇ ś ṣ ṁ in both cases but not ḹ Ḹ. A plain fallback family doesn't help there: Chrome decomposes
// ḹ into ḷ + combining macron, which Tiro has, and stacks the macron into the l (rendered and seen). So
// a face that claims only U+1E38-1E39 goes FIRST in the stack and draws them from Source Serif 4
// italic, which has them. No Google face serves the combining candrabindu U+0310 (m̐) in any subset:
// the card draws that mark itself (Verse.tsx, CandrabinduMark).
const tiroSaItalic = loadTiroSanskrit('italic', {weights: ['400'], subsets: ['latin', 'latin-ext']});
const VOCALIC_LL_FAMILY = 'Verse IAST Vocalic LL';
const vocalicLL = extraFace(VOCALIC_LL_FAMILY, sourceSerifInfo().fonts.italic?.['400']?.['latin-ext'], 'U+1E38-1E39', 'italic');
// The source credit has the same problem one step further: neither Cinzel nor Spectral SC has ṝ Ṝ ḹ Ḹ
// precomposed, and the decomposed macron landed up and to the right of the small-cap R/L. Cormorant SC
// 700 has all four, plus ṁ Ṁ (Spectral SC lacks them), as small caps / capitals like the credit's, so it draws just those.
const SOURCE_VOCALIC_FAMILY = 'Verse Source Vocalic';
const sourceVocalic = extraFace(SOURCE_VOCALIC_FAMILY, cormorantSCInfo().fonts.normal?.['700']?.['latin-ext'], 'U+1E38-1E39, U+1E40-1E41, U+1E5C-1E5D', 'normal', '700');

/** Engraved capitals for chapter cards and the outro title (Spectral SC fills Cinzel's IAST gaps). */
export const TITLE_FONT = `${cinzel.fontFamily}, ${titleFallback.fontFamily}`;
/** Workhorse serif (cinematic / blurReveal captions, subtitles). */
export const SERIF_FONT = sourceSerif.fontFamily;
/** Display Garamond for map titles, quotes and big overlay text — 62px and above only. */
export const DISPLAY_SERIF = cormorant.fontFamily;
/** Clean sans for karaoke / pop captions and labels. */
export const SANS_FONT = inter.fontFamily;
/** Typewriter captions. */
export const MONO_FONT = mono.fontFamily;

/** Devanagari verse face per verse `lang`, backed by Tiro Sanskrit for the Vedic marks, then Noto Serif Devanagari. */
export const DEVANAGARI_FONT: Record<'sa' | 'hi' | 'mr', string> = {
  sa: `${VEDIC_FAMILY}, ${tiroSa.fontFamily}, ${notoDeva.fontFamily}`,
  hi: `${tiroHi.fontFamily}, ${VEDIC_FAMILY}, ${tiroSa.fontFamily}, ${notoDeva.fontFamily}`,
  mr: `${tiroMr.fontFamily}, ${VEDIC_FAMILY}, ${tiroSa.fontFamily}, ${notoDeva.fontFamily}`,
};
/** IAST transliteration, set with fontStyle italic (ḹ Ḹ come from Source Serif 4 italic). */
export const IAST_FONT = `${VOCALIC_LL_FAMILY}, ${tiroSaItalic.fontFamily}, ${sourceSerif.fontFamily}`;
/** Verse translations: the workhorse serif, then Tiro for ṁ (absent from Source Serif) and any Devanagari. */
export const TRANSLATION_FONT = `${sourceSerif.fontFamily}, ${DEVANAGARI_FONT.sa}`;
/** Verse source credit: Cormorant SC for ṝ Ṝ ḹ Ḹ, the title capitals, then Tiro for a Devanagari credit. */
export const VERSE_SOURCE_FONT = `${SOURCE_VOCALIC_FAMILY}, ${TITLE_FONT}, ${DEVANAGARI_FONT.sa}`;
/** Resolves once every face the verse card measures with has loaded (measurement must wait for it). */
export const verseFontsReady = (): Promise<unknown> =>
  Promise.all([
    ...[tiroSa, tiroHi, tiroMr, notoDeva, tiroSaItalic, sourceSerif, sourceSerifItalic, cinzel, titleFallback].map((f) => f.waitUntilDone()),
    vocalicLL,
    vedic,
    sourceVocalic,
  ]);
