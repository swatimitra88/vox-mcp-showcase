// Text helpers shared by the verse card (components/overlays/Verse.tsx) and manifest resolution
// (metadata.ts): the phrase tokeniser, how a verse line splits into words, and `follow` word matching.
import type {Word} from './types';

/**
 * Lowercase NFC runs of letters, combining marks and digits. Marks stay inside the token so Indic
 * matras/viramas (and decomposed accents) don't split a word into fragments that match other words.
 * vox-mcp's history_project.phrase_tokens tokenises identically.
 */
export const tokens = (text: string): string[] => text.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** One word of a verse line as drawn: `text` may carry trailing dandas / a verse number glued on with a thin space. */
export type VerseWord = {text: string; key: string};

const HAS_LETTER = /\p{L}/u;
const ALL_DIGITS = /^\p{N}+$/u;

/**
 * A word's comparison key: its tokens joined, leaving out tokens that are only digits. A verse number
 * written onto the last word ("सङ्गोऽस्त्वकर्मणि॥४७॥", "…कर्मणि।।47।।") is never spoken, so it must not
 * stop that word matching under `follow`; joining also keeps a word whole where a ZWJ/ZWNJ or an
 * apostrophe splits its tokens (Marathi eyelash ra दर्‍या, IAST so’ham).
 */
export const wordKey = (text: string): string => tokens(text).filter((t) => !ALL_DIGITS.test(t)).join('');

/**
 * A verse line split at spaces only (a Devanagari word is never broken, so a conjunct never is). A piece
 * without letters (। ॥ ॥४७॥ or "47") is glued to the word before it with a thin space (Tiro's
 * dandas carry wide sidebearings of their own), so a danda never starts a wrapped row: the card lays
 * out its own rows and never lets the browser break inside a word. `key` (wordKey) is what `follow`
 * and `emphasis` compare.
 */
export const verseWords = (line: string): VerseWord[] => {
  const out: VerseWord[] = [];
  for (const piece of line.normalize('NFC').split(/\s+/).filter(Boolean)) {
    if (!HAS_LETTER.test(piece) && out.length) {
      out[out.length - 1].text += `\u2009${piece}`;
      continue;
    }
    out.push({text: piece, key: HAS_LETTER.test(piece) ? wordKey(piece) : ''});
  }
  return out;
};

/** True when the word as a whole is one of the emphasis words (never on a fragment of it). */
export const isEmphasised = (w: VerseWord, emphasis: Set<string>): boolean => emphasis.size > 0 && w.key !== '' && emphasis.has(w.key);

/**
 * Emphasis keys: each entry as one word (so a compound written "karma-phala" or "so’ham" still matches
 * the word) and, for an entry of several words ("मा फलेषु"), each of its words.
 */
export const emphasisSet = (emphasis: string[] | undefined): Set<string> =>
  new Set((emphasis ?? []).flatMap((e) => [wordKey(e), ...e.split(/\s+/).map(wordKey)]).filter(Boolean));

/** A card word may be transcribed split into up to this many spoken tokens (sandhi read apart). */
const MAX_JOIN = 4;

/**
 * `follow`: when each Devanagari word of the card is spoken. Card words are aligned in order with the
 * spoken tokens of the cue's window (the atText tokeniser): a card word matches 1-4 consecutive spoken
 * tokens whose concatenation equals its own (a transcript that splits "कर्मण्येवाधिकारस्ते" into
 * "कर्मण्येवा धिकारस्ते" still matches; one that undoes the sandhi, "कर्मण्येव अधिकारस्ते", does not).
 * The alignment keeps the most matches and, among those, the fewest card words and spoken tokens
 * skipped between the first and last match, so talk before the verse is ignored, a cue that starts
 * mid-verse lights the right "मा", and a word the transcript got wrong is simply left out (null: it
 * never lights). `words` are segment-relative; the result is absolute seconds, [start, end] per word
 * of verseWords(line), per line.
 */
export const followTimes = (lines: string[], words: Word[], segStartSec: number, fromSec: number, toSec: number): ([number, number] | null)[][] => {
  const flat: {t: string; w: number}[] = [];
  words.forEach((w, wi) => {
    if (w.endSec > fromSec && w.startSec < toSec) tokens(w.text).forEach((t) => flat.push({t, w: wi}));
  });
  const card = lines.flatMap((line, li) => verseWords(line).map((vw, wi) => ({key: vw.key, li, wi})));
  const n = card.length;
  const m = flat.length;
  // joins[i][j] = k when card word i equals spoken tokens j..j+k-1 joined (0 = no match)
  const joinAt = (i: number, j: number): number[] => {
    const key = card[i].key;
    const out: number[] = [];
    if (!key) return out;
    let joined = '';
    for (let k = 1; k <= MAX_JOIN && j + k - 1 < m; k++) {
      joined += flat[j + k - 1].t;
      if (joined === key) out.push(k);
      if (joined.length >= key.length || !key.startsWith(joined)) break;
    }
    return out;
  };
  const MATCH = 1000;
  const W = m + 1;
  // inner[i*W+j]: best score of card[i..] x spoken[j..] once matching has begun (skips cost 1 while a
  // later match exists); lead[...]: the same before the first match, where skips are free.
  const inner = new Float64Array((n + 1) * W);
  const lead = new Float64Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m; j >= 0; j--) {
      const skipCard = inner[(i + 1) * W + j];
      const skipTok = j < m ? inner[i * W + j + 1] : -Infinity;
      let best = Math.max(skipCard - (skipCard >= MATCH ? 1 : 0), skipTok - (skipTok >= MATCH ? 1 : 0), 0);
      let lbest = Math.max(lead[(i + 1) * W + j], j < m ? lead[i * W + j + 1] : -Infinity, 0);
      for (const k of j < m ? joinAt(i, j) : []) {
        const v = MATCH + inner[(i + 1) * W + j + k];
        best = Math.max(best, v);
        lbest = Math.max(lbest, v);
      }
      inner[i * W + j] = best;
      lead[i * W + j] = lbest;
    }
  }
  const out: ([number, number] | null)[][] = lines.map((line) => verseWords(line).map(() => null));
  // walk the chosen path: in the lead table until the first match, then in the inner table
  let i = 0;
  let j = 0;
  let started = false;
  while (i < n && j <= m) {
    const table = started ? inner : lead;
    const here = table[i * W + j];
    if (here <= 0 && !started) break;
    const ks = j < m ? joinAt(i, j) : [];
    const k = ks.find((kk) => MATCH + inner[(i + 1) * W + j + kk] === here);
    if (k !== undefined) {
      const a = words[flat[j].w];
      const b = words[flat[j + k - 1].w];
      out[card[i].li][card[i].wi] = [segStartSec + a.startSec, segStartSec + Math.max(a.startSec, b.endSec)];
      started = true;
      i++;
      j += k;
      continue;
    }
    const pen = (v: number) => (started && v >= MATCH ? 1 : 0);
    const skipCard = table[(i + 1) * W + j];
    if (skipCard - pen(skipCard) === here) i++;
    else if (j < m) j++;
    else break;
  }
  return out;
};
