import {loadFont as loadCinzel} from '@remotion/google-fonts/Cinzel';
import {loadFont as loadInter} from '@remotion/google-fonts/Inter';
import {loadFont as loadSourceCodePro} from '@remotion/google-fonts/SourceCodePro';
import {loadFont as loadSourceSerif} from '@remotion/google-fonts/SourceSerif4';

// Weights are the ones the History components ask for (the old project silently fell back for
// Inter 900 and Cinzel 600). latin-ext covers IAST/transliteration diacritics.
const subsets: ('latin' | 'latin-ext')[] = ['latin', 'latin-ext'];
const cinzel = loadCinzel('normal', {weights: ['400', '600', '700', '900'], subsets});
const sourceSerif = loadSourceSerif('normal', {weights: ['400', '500', '600', '700'], subsets});
loadSourceSerif('italic', {weights: ['400', '600'], subsets});
const inter = loadInter('normal', {weights: ['500', '600', '700', '800', '900'], subsets});
// Replaces the old system 'Courier New', which isn't guaranteed in headless Chrome.
const mono = loadSourceCodePro('normal', {weights: ['500', '600'], subsets});

/** Engraved capitals for chapter cards and the outro title. */
export const TITLE_FONT = cinzel.fontFamily;
/** Workhorse serif (cinematic / blurReveal captions, subtitles). */
export const SERIF_FONT = sourceSerif.fontFamily;
/** Clean sans for karaoke / pop captions and labels. */
export const SANS_FONT = inter.fontFamily;
/** Typewriter captions. */
export const MONO_FONT = mono.fontFamily;
