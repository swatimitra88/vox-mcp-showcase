import {z} from 'zod';

// Documentary overlay devices for the History format: one discriminated union on `type`.
// Rendered by components/Overlays.tsx (OverlayView), each cue inside its own <Sequence>, so every
// time *inside* a cue (highlight delaySec, a board square's atSec, ...) is relative to the cue's start.
//
// Two schemas:
//  - overlayCueSchema      absolute cues: {type, atSec, durationInSeconds, ...fields}
//  - overlayCueBodySchema  the same union WITHOUT atSec / durationInSeconds (the caller adds its own timing)
//
// Colours are free CSS colour strings. A cue's `accent` overrides theme.accent for that cue only.
// Asset paths are relative to public/ (or http(s) URLs) and go through resolveAsset().

const sec = z.number().min(0);
const unit = z.number().min(0).max(1);
const color = z.string().min(1);
const imagePath = z
  .string()
  .min(1)
  .refine((p) => /^https?:\/\//i.test(p) || /\.(jpe?g|png|webp|gif|avif|bmp|svg)$/i.test(p), {
    message: 'Image must be jpg, png, webp, gif, avif, bmp or svg (convert HEIC/TIFF to JPEG first)',
  });

/* ---------------------------------------------------------------- bodies (no timing) */

/** Date caption. 'panel' (default): larger upper-left plate. 'stamp': small, also top-left. A long date or
 *  note shrinks (and at worst the note is cut to the lines that fit) so the plate keeps to its band. */
const dateBody = z.object({
  type: z.literal('date'),
  text: z.string(),
  style: z.enum(['panel', 'stamp']).optional(),
  /** Italic second line under the date. */
  note: z.string().optional(),
  accent: color.optional(),
});

/** Big number counting from -> to over the first 60% of the cue, then holding; optional label + badge. */
const statBody = z.object({
  type: z.literal('stat'),
  from: z.number(),
  to: z.number(),
  /** int: 1,234 · percent: 25% (12.5% when from/to carry decimals, up to 3 places) · money_b: $1.23B. Default int. */
  format: z.enum(['int', 'percent', 'money_b']).optional(),
  label: z.string().optional(),
  /** Accent-boxed italic line that rises in once the count has landed. */
  badge: z.string().optional(),
  /** Default center. Only upperRight keeps clear of the caption band; center and lowerLeft are
   *  full-frame (the caption and name label stand down under them). */
  position: z.enum(['center', 'lowerLeft', 'upperRight']).optional(),
  /** 0-1 dark wash over the whole frame. Default 0.6. */
  dim: unit.optional(),
  /** Numeral size in px at a 1080-px short side (auto-shrinks to fit). Default 230. */
  size: z.number().positive().optional(),
  accent: color.optional(),
});

/** A source image placed like a document, with highlighter sweeps; rects are normalised 0-1 over the image. */
const documentBody = z.object({
  type: z.literal('document'),
  src: imagePath,
  /** Italic credit under the document. */
  source: z.string().optional(),
  highlights: z
    // a rect running past the image's right / bottom edge is clipped to it (w to 1 - x, h to 1 - y)
    .array(z.object({x: unit, y: unit, w: unit, h: unit, /** Default 0.6 + i * 0.5 */ delaySec: sec.optional()}))
    .optional(),
  /** [start, end] scale over the cue. Default [1, 1.04]. */
  zoom: z.tuple([z.number().positive(), z.number().positive()]).optional(),
  /** Max width as a fraction of the frame. Default 0.62 landscape, 0.78 square, 0.86 portrait. */
  widthFrac: z.number().positive().max(1).optional(),
  /** Image width / height. Optional: without it the image's natural aspect is measured. Either way the
   *  document fills widthFrac (small images scale up) unless the height cap is reached first. */
  aspect: z.number().positive().optional(),
  /** 0-1 dark wash behind the document. Default 0.72. */
  dim: unit.optional(),
  /** Highlighter colour (blended with multiply). Default warm yellow. */
  highlightColor: color.optional(),
});

/** A ruler's coin or bust as an accent-framed square over the footage, with name and dates. */
const portraitBody = z.object({
  type: z.literal('portrait'),
  image: imagePath,
  name: z.string(),
  dates: z.string().optional(),
  note: z.string().optional(),
  /** Default left. Square ignores it: the card keeps to the top band's left column (the right column
   *  belongs to an upper-right stat). */
  side: z.enum(['left', 'right']).optional(),
  accent: color.optional(),
});

const treeNode = z.object({
  id: z.string(),
  name: z.string(),
  dates: z.string().optional(),
  image: imagePath.optional(),
  /** Shown in the square when there is no image. Default '—'. */
  initials: z.string().optional(),
  /** Row index into rowsY (0 = top). */
  row: z.number().int().min(0),
  /** 0 = left column, 1 = right column (inside the safe margins). */
  col: z.number(),
  size: z.enum(['sm', 'md', 'lg']).optional(),
  /** Accent glow round the square. */
  highlight: z.boolean().optional(),
  /** id of the king this queen hangs under (a thin accent line from his label to her square). */
  queenOf: z.string().optional(),
});
const treeEdge = z.object({from: z.string(), to: z.string(), label: z.string().optional(), dashed: z.boolean().optional()});

/** Royal family tree: squares on rows, revealed one by one, joined by straight (adjacent, same row) or elbow edges; a same-row edge or marriage line with tiles between its ends routes under the row. */
const treeBody = z.object({
  type: z.literal('tree'),
  title: z.string().optional(),
  subtitle: z.string().optional(),
  /** Faint, blurred backdrop image. */
  background: imagePath.optional(),
  /** Seconds between node reveals. Default 0.3. */
  revealEverySec: sec.optional(),
  /** Row centres: values <= 1 are fractions of the frame height; values > 1 are px in a 1080-tall
   *  reference frame (old manifests), scaled to the real height. Default per orientation. */
  rowsY: z.array(z.number().min(0)).optional(),
  footnote: z.string().optional(),
  nodes: z.array(treeNode).optional(),
  edges: z.array(treeEdge).optional(),
  /** Text beside one node, after every node is up. */
  callout: z.object({nodeId: z.string(), text: z.string(), sub: z.string().optional()}).optional(),
  accent: color.optional(),
});

const boardSquare = z.object({
  name: z.string(),
  note: z.string().optional(),
  image: imagePath.optional(),
  initials: z.string().optional(),
  /** No genuine portrait exists: '?' (emphasis) or '—' in the square. */
  blank: z.boolean().optional(),
  /** Dashed, muted frame. */
  dotted: z.boolean().optional(),
  /** Bigger, double accent frame, title-font name. */
  emphasis: z.boolean().optional(),
  /** Reveal time, seconds from the cue's start. Default 0.5 + i * revealEverySec, with the step shrunk so every square is up about 1 s before the cue ends. */
  atSec: sec.optional(),
  /** Grid placement (row into rowsY, col 0-1) ... */
  row: z.number().int().min(0).optional(),
  col: z.number().optional(),
  /** ... or free placement as fractions of the frame (override row/col). */
  x: z.number().optional(),
  y: z.number().optional(),
});

/** Evidence board: portrait squares that appear one by one. */
const boardBody = z.object({
  type: z.literal('board'),
  title: z.string().optional(),
  background: imagePath.optional(),
  /** Default 0.35. */
  revealEverySec: sec.optional(),
  /** Same convention as the tree's rowsY. */
  rowsY: z.array(z.number().min(0)).optional(),
  footnote: z.string().optional(),
  squares: z.array(boardSquare).optional(),
  accent: color.optional(),
});

const thenNowSide = z.object({
  /** A photograph filling the half (fit cover), framed inside it (fit contain), or the coin face (shape coin). */
  image: imagePath.optional(),
  caption: z.string().optional(),
  /** Default 'THEN' / 'NOW'. */
  label: z.string().optional(),
  fit: z.enum(['cover', 'contain']).optional(),
  /** coin: image masked to an accent-rimmed disc (with overscan, so a scan's white corners vanish).
   *  ledger: our own receipt drawn from `rows`. */
  shape: z.enum(['coin', 'ledger']).optional(),
  /** The one big number that owns the half, e.g. "25%". */
  hero: z.string().optional(),
  /** Small spaced-caps line above the hero. */
  kicker: z.string().optional(),
  /** shape ledger: rows; the last gets a rule above it. */
  rows: z.array(z.object({label: z.string(), value: z.string(), strong: z.boolean().optional()})).optional(),
  /** Italic accent credit under the caption. */
  source: z.string().optional(),
});

/** History-rhymes split with an accent seam: THEN left / NOW right (portrait: THEN top / NOW bottom). */
const thenNowBody = z.object({
  type: z.literal('thenNow'),
  then: thenNowSide,
  now: thenNowSide,
  accent: color.optional(),
});

/** One figure over a held picture: kicker, the number, one line, a source. Long text shrinks (text
 *  first, then the number) so the block stays inside the frame. */
const rateBody = z.object({
  type: z.literal('rate'),
  rate: z.string(),
  kicker: z.string().optional(),
  line: z.string().optional(),
  source: z.string().optional(),
  accent: color.optional(),
});

/** Kinetic text card, line by line. `kind` picks the typography: quote = display italic over a
 *  darkened frame; title/stat/name/receipt = spaced caps (a sentence-case line after the first becomes
 *  a small accent sub-line); corner = small caps top-right, no dim. */
const quoteBody = z.object({
  type: z.literal('quote'),
  lines: z.array(z.string()),
  attribution: z.string().optional(),
  /** Default 0.72 for quote, 0.58 otherwise, 0 for corner. */
  dim: unit.optional(),
  /** Default 0.9. Shortened when needed so every line and the attribution are up ~1 s before the fade. */
  lineEverySec: sec.optional(),
  /** px at a 1080-px short side. Default per kind: quote 70, title 76, stat 88, name 60, receipt 64, corner 28.
   *  Shrinks so the longest word fits the width and the wrapped block (with attribution) fits the height. */
  size: z.number().positive().optional(),
  kind: z.enum(['quote', 'title', 'stat', 'name', 'receipt', 'corner']).optional(),
  /** corner only: mute captions under it as well (other kinds always mute). */
  muteCaptions: z.boolean().optional(),
  /** A card carried over a chunk boundary: it resumes this many seconds into its own life
   *  (no second fade-in, its lines already up). Default 0. */
  elapsedSec: sec.optional(),
  /** Dated attempt line: `lines` joined and split on '·' give the dates; this is the index of the
   *  current one. Earlier dates dim, this one lights with an accent rule, later ones wait faintly;
   *  at the last index the whole line comes up together. Replaces the line-by-line layout. */
  attempt: z.number().int().min(0).optional(),
  accent: color.optional(),
});

/**
 * Scripture on screen: a shloka, doha, chaupai or abhang in Devanagari (largest), optional IAST
 * transliteration, a translation under a divider and a source credit. Type shrinks, then wraps at
 * spaces only (never inside a word or conjunct), to fit the safe area in every format.
 */
const lettered = (what: string) => z.string().regex(/\p{L}/u, `${what} must contain letters (a blank or punctuation-only line has nothing to draw)`);
const verseBody = z.object({
  type: z.literal('verse'),
  /** The verse in Devanagari, one entry per pada / half-verse. Dandas and a verse number (। ॥ ॥४७॥) stay with the word before them. */
  lines: z.array(lettered('each verse line')).min(1),
  /** IAST, ideally one line per Devanagari line (then each sits under its line; otherwise they follow as a block). */
  transliteration: z.array(lettered('each transliteration line')).optional(),
  /** The meaning, under the divider; a list is set as separate paragraphs. */
  translation: z.union([lettered('translation'), z.array(lettered('each translation paragraph')).min(1)]).optional(),
  /** Credit, e.g. "Bhagavad Gītā 2.47". */
  source: z.string().optional(),
  /** Picks the Devanagari face: Tiro Devanagari Sanskrit (default) / Hindi / Marathi. */
  lang: z.enum(['sa', 'hi', 'mr']).optional(),
  /** lines (default): line by line · words: word by word · fade: all together. Every step shrinks so the
   *  whole card (lines, transliteration, translation, source) is up about 1 s before the fade. */
  reveal: z.enum(['lines', 'words', 'fade']).optional(),
  /** Seconds between lines. Default 1.4 (lines) / 2.2 (words). */
  lineEverySec: sec.optional(),
  /** Segment cues only: light each Devanagari word in the accent colour while the segment's narration
   *  speaks it (matched in order with the atText tokeniser; words not found never light). */
  follow: z.boolean().optional(),
  /** Words (Devanagari or IAST) always drawn in the accent colour, compared like atText. */
  emphasis: z.array(z.string().min(1)).optional(),
  /** center (default): dimmed frame, card in the middle · lower: picture stays, verse in a lower band over a scrim. Both own the caption band. */
  layout: z.enum(['center', 'lower']).optional(),
  /** 0-1 dark wash over the frame. Default 0.72 (center) / 0 (lower, which has its own scrim). */
  dim: unit.optional(),
  /** Code-drawn lotus between two rules as the divider. Default true; false = a plain hairline. */
  ornament: z.boolean().optional(),
  accent: color.optional(),
});

const bodies = [dateBody, statBody, documentBody, portraitBody, treeBody, boardBody, thenNowBody, rateBody, quoteBody, verseBody] as const;
const timing = {atSec: sec, durationInSeconds: z.number().positive()};

export const overlayCueBodySchema = z.discriminatedUnion('type', [...bodies]);
export const overlayCueSchema = z.discriminatedUnion('type', [
  dateBody.extend(timing),
  statBody.extend(timing),
  documentBody.extend(timing),
  portraitBody.extend(timing),
  treeBody.extend(timing),
  boardBody.extend(timing),
  thenNowBody.extend(timing),
  rateBody.extend(timing),
  quoteBody.extend(timing),
  verseBody.extend(timing),
]);

type ParsedOverlayCue = z.infer<typeof overlayCueSchema>;
/** A verse cue after manifest resolution: `wordTimes` is filled in from the segment's words for `follow`
 *  (absolute seconds, [start, end] per word of verseWords(line), null = not found). Never part of the input. */
export type VerseCue = Extract<ParsedOverlayCue, {type: 'verse'}> & {wordTimes?: ([number, number] | null)[][]};
export type OverlayCue = Exclude<ParsedOverlayCue, {type: 'verse'}> | VerseCue;
export type OverlayCueBody = z.infer<typeof overlayCueBodySchema>;
export type OverlayType = OverlayCue['type'];

export type DateCue = Extract<OverlayCue, {type: 'date'}>;
export type StatCue = Extract<OverlayCue, {type: 'stat'}>;
export type DocumentCue = Extract<OverlayCue, {type: 'document'}>;
export type PortraitCue = Extract<OverlayCue, {type: 'portrait'}>;
export type TreeCue = Extract<OverlayCue, {type: 'tree'}>;
export type BoardCue = Extract<OverlayCue, {type: 'board'}>;
export type ThenNowCue = Extract<OverlayCue, {type: 'thenNow'}>;
export type ThenNowSide = ThenNowCue['then'];
export type RateCue = Extract<OverlayCue, {type: 'rate'}>;
export type QuoteCue = Extract<OverlayCue, {type: 'quote'}>;

/**
 * Full-frame devices own the screen, so the caption stands down under them:
 * tree, board, thenNow, rate, document always; quote unless kind === 'corner' (a corner quote
 * mutes only with muteCaptions === true); stat unless position === 'upperRight' (a center stat sits
 * on the centred caption line and a lowerLeft one between it and the lowerThird band, so neither can
 * share the frame with a caption). verse always (both layouts take the caption band). date, portrait and
 * an upper-right stat sit beside the caption.
 */
export const isFullFrameOverlay = (cue: OverlayCue | OverlayCueBody): boolean => {
  switch (cue.type) {
    case 'tree':
    case 'board':
    case 'thenNow':
    case 'rate':
    case 'document':
    case 'verse':
      return true;
    case 'quote':
      return cue.kind !== 'corner' || cue.muteCaptions === true;
    case 'stat':
      return cue.position !== 'upperRight';
    default:
      return false;
  }
};

/** Paint order, bottom to top: full-frame devices first, then quote, stat, portrait, date on top. A verse
 *  owns the frame: every other overlay fades out while one is up (HistoryVideo), so none draws over it. */
export const OVERLAY_Z_ORDER: OverlayType[] = ['tree', 'board', 'thenNow', 'rate', 'document', 'verse', 'quote', 'stat', 'portrait', 'date'];

/**
 * Every asset path a cue references (the Python side mirrors this list exactly):
 *   document  -> [src]
 *   portrait  -> [image]
 *   tree      -> [background?, nodes[i].image? ... in node order]
 *   board     -> [background?, squares[i].image? ... in square order]
 *   thenNow   -> [then.image?, now.image?]
 *   date, stat, rate, quote, verse -> []
 * Missing optionals are skipped; duplicates are removed keeping the first occurrence.
 */
export const overlayAssetPaths = (cue: OverlayCue | OverlayCueBody): string[] => {
  let paths: (string | undefined)[] = [];
  switch (cue.type) {
    case 'document':
      paths = [cue.src];
      break;
    case 'portrait':
      paths = [cue.image];
      break;
    case 'tree':
      paths = [cue.background, ...(cue.nodes ?? []).map((n) => n.image)];
      break;
    case 'board':
      paths = [cue.background, ...(cue.squares ?? []).map((s) => s.image)];
      break;
    case 'thenNow':
      paths = [cue.then.image, cue.now.image];
      break;
    default:
      paths = [];
  }
  const out: string[] = [];
  for (const p of paths) if (p && !out.includes(p)) out.push(p);
  return out;
};
