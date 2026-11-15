import {loadFont as loadCinzel} from '@remotion/google-fonts/Cinzel';
import {loadFont as loadCormorant} from '@remotion/google-fonts/CormorantGaramond';
import {loadFont as loadInter} from '@remotion/google-fonts/Inter';
import {loadFont as loadSourceCodePro} from '@remotion/google-fonts/SourceCodePro';
import {loadFont as loadSourceSerif} from '@remotion/google-fonts/SourceSerif4';
import {loadFont as loadSpectralSC} from '@remotion/google-fonts/SpectralSC';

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
loadSourceSerif('italic', {weights: ['400', '600'], subsets});
// Cormorant is a high-contrast display Garamond (hairline ~0.024em): use it at 62px and above only.
const cormorant = loadCormorant('normal', {weights: ['500', '600', '700'], subsets});
loadCormorant('italic', {weights: ['500', '600', '700'], subsets});
const inter = loadInter('normal', {weights: ['500', '600', '700', '800', '900'], subsets});
// Replaces the old system 'Courier New', which isn't guaranteed in headless Chrome.
const mono = loadSourceCodePro('normal', {weights: ['500', '600'], subsets});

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
