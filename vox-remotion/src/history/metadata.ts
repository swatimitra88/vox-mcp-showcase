import type {CalculateMetadataFunction} from 'remotion';
import {resolveAsset} from '../lib/assets';
import {getAudioDurationSec} from '../lib/audio';
import {historyPropsSchema, type HistoryManifestInput, type HistoryProps} from './schema';
import {buildTimeline} from './timeline';
import {
  CAPTION_SETS,
  DEFAULT_THEME,
  FORMATS,
  MOTION_CYCLE,
  type CaptionStyle,
  type ResolvedManifest,
  type Segment,
  type Word,
} from './types';

export type HistoryVideoProps = HistoryProps & {resolved?: ResolvedManifest};

/** Bundled with vox-remotion; render jobs must copy it into their public dir (render_history does). */
export const DEFAULT_TRANSITION_SFX = 'history/ding.mp3';

const cleanWords = (words: Word[] | undefined): Word[] =>
  (words ?? [])
    .map((w) => ({text: w.text.trim(), startSec: w.startSec, endSec: Math.max(w.endSec, w.startSec)}))
    .filter((w) => w.text.length > 0)
    .sort((a, b) => a.startSec - b.startSec);

/** Resolve defaults, caption-set rotation, motion cycling and audio-derived durations. */
export const resolveManifest = async (m: HistoryManifestInput): Promise<ResolvedManifest> => {
  const fps = m.fps ?? 30;
  const set: CaptionStyle[] | null = !m.captionSet
    ? null
    : Array.isArray(m.captionSet)
      ? m.captionSet
      : CAPTION_SETS[m.captionSet];
  const fallbackStyle = m.defaultCaptionStyle ?? 'karaoke';
  const pad = m.segmentPadSeconds ?? 0.35;

  // One probe per audio file, even when several segments play windows of the same take.
  const durations = new Map<string, Promise<number>>();
  const fileDuration = (src: string) => {
    if (!durations.has(src)) durations.set(src, getAudioDurationSec(resolveAsset(src)));
    return durations.get(src)!;
  };

  let index = 0;
  const parts = await Promise.all(
    m.parts.map(async (p, pi) => {
      const segments = await Promise.all(
        p.segments.map(async (s): Promise<Segment> => {
          const i = index++;
          let durationInSeconds = s.durationInSeconds;
          if (durationInSeconds === undefined) {
            const start = s.audioStartSec ?? 0;
            const end = s.audioEndSec ?? (await fileDuration(s.audio!));
            durationInSeconds = Math.max(0.1, end - start) + (s.padSeconds ?? pad);
          }
          return {
            image: s.image ?? null,
            audio: s.audio ?? null,
            words: cleanWords(s.words),
            durationInSeconds,
            audioStartSec: s.audioStartSec,
            audioEndSec: s.audioEndSec,
            captionStyle: s.captionStyle ?? (set ? set[i % set.length] : fallbackStyle),
            motion: s.motion ?? MOTION_CYCLE[i % MOTION_CYCLE.length],
            nameLabel: s.nameLabel,
          };
        }),
      );
      return {
        number: pi + 1,
        title: p.title ?? '',
        introStyle: p.introStyle ?? m.defaultIntroStyle ?? 'epic',
        introDurationInSeconds: p.introDurationInSeconds ?? 3.2,
        accent: p.accent,
        segments,
        videoTracks: p.videoTracks ?? [],
      };
    }),
  );

  return {
    title: m.title ?? '',
    fps,
    ...FORMATS[m.format ?? 'landscape'],
    theme: {...DEFAULT_THEME, ...m.theme},
    music: m.music ?? null,
    musicVolume: m.musicVolume ?? 0.12,
    duckMusic: m.duckMusic ?? true,
    sfx: (m.sfx ?? []).map((c) => ({
      src: c.src,
      atSec: c.atSec,
      durationInSeconds: c.durationInSeconds,
      volume: c.volume ?? 0.5,
      fadeInSec: c.fadeInSec ?? 0,
      fadeOutSec: c.fadeOutSec ?? 0,
      loop: c.loop ?? false,
      duck: c.duck ?? false,
      name: c.name,
    })),
    shots: m.shots ?? [],
    parts,
    chapterLabel: m.chapterLabel ?? 'PART',
    showChapterNumbers: m.showChapterNumbers ?? true,
    transitionSfx: m.transitionSfx === undefined ? DEFAULT_TRANSITION_SFX : m.transitionSfx,
    transitionSfxVolume: m.transitionSfxVolume ?? 0.85,
    transitionSfxDurationInSeconds: m.transitionSfxDurationInSeconds ?? 2,
    transitionSfxLeadSeconds: m.transitionSfxLeadSeconds ?? null,
    crossfadeSeconds: m.crossfadeSeconds ?? 0.4,
    ducking: {
      floor: m.ducking?.floor ?? 0.32,
      attackSeconds: m.ducking?.attackSeconds ?? 0.25,
      releaseSeconds: m.ducking?.releaseSeconds ?? 0.9,
    },
    outro: m.outro ? {title: m.outro.title, subtitle: m.outro.subtitle ?? '', button: m.outro.button} : null,
    outroDurationInSeconds: m.outroDurationInSeconds ?? 3,
  };
};

export const calculateHistoryMetadata: CalculateMetadataFunction<HistoryVideoProps> = async ({props}) => {
  // The CLI does not validate --props against the schema, so do it here for clear pipeline errors.
  const parsed = historyPropsSchema.safeParse(props);
  if (!parsed.success) {
    // Single line: Remotion's CLI error printer only shows the first line of the message.
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new Error(`Invalid History props: ${issues.join('; ')}`);
  }
  const resolved = await resolveManifest(parsed.data.manifest);
  const {total} = buildTimeline(resolved);
  return {
    fps: resolved.fps,
    width: resolved.width,
    height: resolved.height,
    durationInFrames: total,
    props: {...props, resolved},
  };
};
