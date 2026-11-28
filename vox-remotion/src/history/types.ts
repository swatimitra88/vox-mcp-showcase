import type {MapCue} from './maps';
import type {OverlayCue} from './overlays';

// Fully resolved History types: what components receive after lib/metadata normalises the input manifest.
// The input format (most fields optional) lives in schema.ts.

export const CAPTION_STYLES = [
  'karaoke', // whole phrase visible, spoken word glows + scales
  'popWord', // words pop in one by one as spoken
  'typewriter', // characters typed out, documentary dossier
  'cinematic', // serif line fades in with settling letter-spacing
  'slideUp', // lines rise from behind a mask
  'highlightBox', // spoken word in a solid accent box
  'blurReveal', // serif words resolve out of a blur
  'stamp', // uppercase words slam down and stay, tilted
  'lowerThird', // documentary lower-third behind an accent bar
  'oneWord', // one huge word at a time, centre screen
  'none',
] as const;
export type CaptionStyle = (typeof CAPTION_STYLES)[number];

export const MOTIONS = ['zoomIn', 'zoomOut', 'panLeft', 'panRight', 'driftUp', 'driftDown', 'hold'] as const;
export type MotionPreset = (typeof MOTIONS)[number];
export const MOTION_CYCLE: MotionPreset[] = ['zoomIn', 'panRight', 'driftUp', 'zoomOut', 'panLeft', 'driftDown'];

export const INTRO_STYLES = ['epic', 'chapter', 'minimal'] as const;
export type IntroStyle = (typeof INTRO_STYLES)[number];

export const CAPTION_SETS: Record<string, CaptionStyle[]> = {
  documentary: ['cinematic', 'lowerThird', 'blurReveal', 'lowerThird', 'typewriter'],
  dramatic: ['oneWord', 'karaoke', 'stamp', 'slideUp', 'karaoke'],
  kinetic: ['karaoke', 'popWord', 'highlightBox', 'stamp', 'popWord'],
  playful: ['popWord', 'highlightBox', 'popWord', 'stamp'],
  elegant: ['cinematic', 'blurReveal', 'slideUp'],
  showcase: CAPTION_STYLES.filter((s) => s !== 'none'),
};

export const FORMATS = {
  landscape: {width: 1920, height: 1080},
  portrait: {width: 1080, height: 1920},
  square: {width: 1080, height: 1080},
} as const;
export type Format = keyof typeof FORMATS;

export type Theme = {
  /** 6-digit #RRGGBB, so withAlpha() can append a valid alpha suffix. */
  accent: string;
  captionColor: string;
  /** 0-1 dark wash over images */
  imageDim: number;
  /** 0-1 archival sepia grade */
  sepia: number;
  /** 0-1 film grain opacity */
  grain: number;
  /** 0-1 strength of the dark corner vignette (1 = default film look, 0 = none, e.g. for slides) */
  vignette: number;
  /** 0-1 strength of the film tone grade, the slight contrast lift and desaturation (0 = image colours untouched) */
  tone: number;
};

/** A spoken word, in seconds relative to its segment's start. Text has no leading space; punctuation stays attached. */
export type Word = {text: string; startSec: number; endSec: number};

export type Segment = {
  image: string | null;
  audio: string | null;
  words: Word[];
  durationInSeconds: number;
  /** Play only this window of the audio file (seconds into the file). */
  audioStartSec?: number;
  audioEndSec?: number;
  captionStyle: CaptionStyle;
  motion: MotionPreset;
  /** Bottom-left name label while this segment shows that person. */
  nameLabel?: string;
};

export type VideoClip = {src: string; durationInSeconds: number};
/** Muted B-roll clips played back to back, starting startSec after the part's segments begin. */
export type VideoTrack = {startSec: number; clips: VideoClip[]};

export type Part = {
  number: number;
  title: string;
  introStyle: IntroStyle;
  /** 0 = no chapter card */
  introDurationInSeconds: number;
  accent?: string;
  segments: Segment[];
  videoTracks: VideoTrack[];
};

export type ShotGrade = {sat?: number; warm?: number; gain?: number};
/** One shot on the base picture track. When shots exist they replace the per-segment backgrounds. atSec is absolute. */
export type ShotCue = {
  atSec: number;
  durationInSeconds: number;
  src: string;
  kind: 'image' | 'video';
  move?: {
    dir: 'push' | 'pull' | 'panLeft' | 'panRight' | 'hold';
    zoom?: number;
    focusX?: number;
    focusY?: number;
    pan?: number;
    from?: number;
    txFrom?: number;
    ease?: 'inOut' | 'in' | 'out' | 'linear';
  };
  rate?: number;
  inset?: {w: number};
  transitionIn?: 'cut' | 'dissolve' | 'fadeBlack' | 'fadeWhite';
  transitionSec?: number;
  clipStartSec?: number;
  dim?: number;
  grade?: ShotGrade;
};

/** A one-shot sound or ambience bed at an absolute time. */
export type SfxCue = {
  src: string;
  atSec: number;
  durationInSeconds: number;
  volume: number;
  fadeInSec: number;
  fadeOutSec: number;
  loop: boolean;
  duck: boolean;
  name?: string;
};

export type Outro = {title: string; subtitle: string; button?: string};

export type ResolvedManifest = {
  title: string;
  fps: number;
  width: number;
  height: number;
  theme: Theme;
  music: string | null;
  musicVolume: number;
  /** Duck the music bed under narration (the old project's README promised this; its code never did it). */
  duckMusic: boolean;
  sfx: SfxCue[];
  shots: ShotCue[];
  /** All maps and overlays at absolute seconds (segment-relative cues resolved by lib/metadata). */
  maps: MapCue[];
  overlays: OverlayCue[];
  parts: Part[];
  chapterLabel: string;
  showChapterNumbers: boolean;
  /** null = no sound at part changes */
  transitionSfx: string | null;
  transitionSfxVolume: number;
  transitionSfxDurationInSeconds: number;
  /** Seconds before the chapter card the transition sound starts; null = the crossfade length. */
  transitionSfxLeadSeconds: number | null;
  crossfadeSeconds: number;
  ducking: {floor: number; attackSeconds: number; releaseSeconds: number};
  outro: Outro | null;
  outroDurationInSeconds: number;
};

export const DEFAULT_THEME: Theme = {
  accent: '#d4a24e',
  captionColor: '#f3ede2',
  imageDim: 0.38,
  sepia: 0.25,
  grain: 0.16,
  vignette: 1,
  tone: 1,
};
