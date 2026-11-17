import type {CalculateMetadataFunction} from 'remotion';
import {resolveAsset} from '../lib/assets';
import {getAudioDurationSec} from '../lib/audio';
import type {MapCue} from './maps';
import type {OverlayCue} from './overlays';
import {historyPropsSchema, type HistoryManifestInput, type HistoryProps, type SegmentMapInput, type SegmentOverlayInput} from './schema';
import {buildTimeline} from './timeline';
import {followTimes, tokens} from './verse';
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

/* ---- phrase anchoring for segment-relative maps and overlays ---- */

// The phrase tokeniser lives in verse.ts (verse cues match their `follow` words with it too).
export {tokens};

/** [first word index, last word index] of the phrase's first occurrence at or after word `from`, or null. */
export const findPhrase = (words: Word[], phrase: string, from = 0): [number, number] | null => {
  const want = tokens(phrase);
  if (!want.length) return null;
  const flat: {t: string; w: number}[] = [];
  words.forEach((w, wi) => {
    if (wi >= from) tokens(w.text).forEach((t) => flat.push({t, w: wi}));
  });
  for (let i = 0; i + want.length <= flat.length; i++) {
    if (want.every((t, j) => flat[i + j].t === t)) return [flat[i].w, flat[i + want.length - 1].w];
  }
  return null;
};

type CueTiming = {atSec?: number; atText?: string; offsetSec?: number; untilText?: string; durationInSeconds?: number};

/**
 * Absolute [start, duration] in seconds for a cue inside a segment that starts at frame segStart and
 * lasts segFrames. Both are whole frames (start = round(start * fps), end exclusive), so the Sequence,
 * the caption mute windows and the segment boundaries agree to the frame. Mistakes throw with a clear
 * reason instead of silently turning the cue into a 1-frame flash. vox-mcp's history_project
 * validate_project (check_cue) mirrors these rules so render_history can report them before any credits are spent.
 */
export const placeCue = (cue: CueTiming, words: Word[], segStart: number, segFrames: number, fps: number, where: string): [number, number] => {
  const segStartSec = segStart / fps;
  const segDurSec = segFrames / fps;
  const noWords = words.length ? '' : ' (the segment has no word timings)';
  let startWord = 0;
  let rel = cue.atSec ?? 0;
  if (cue.atText !== undefined) {
    const hit = findPhrase(words, cue.atText);
    if (!hit) throw new Error(`${where}: atText "${cue.atText}" is not in this segment's captions${noWords}`);
    startWord = hit[0];
    rel = words[hit[0]].startSec;
  }
  rel += cue.offsetSec ?? 0;
  const relFrame = Math.round(rel * fps);
  // A start in the segment's last half-frame would land on the next segment's first frame.
  if (relFrame >= segFrames) {
    throw new Error(`${where}: starts ${rel.toFixed(2)}s into a segment that is only ${segDurSec.toFixed(2)}s long`);
  }
  let end: number;
  let ownEnd = false;
  if (cue.untilText !== undefined) {
    // Search from the first word still being spoken when the cue starts (never before the atText
    // word), so a repeated phrase ends at its next occurrence.
    const first = words.findIndex((w) => w.endSec > rel);
    const hit = findPhrase(words, cue.untilText, Math.max(startWord, first < 0 ? words.length : first));
    if (!hit) {
      throw new Error(`${where}: untilText "${cue.untilText}" is not spoken after the cue starts${noWords}`);
    }
    end = words[hit[1]].endSec + 0.25;
  } else if (cue.durationInSeconds !== undefined) {
    // An explicit duration is the author's call and may run on into the next segment.
    end = rel + cue.durationInSeconds;
    ownEnd = true;
  } else {
    end = segDurSec;
  }
  // A negative offset may lead into the previous segment; only the start of the video clamps it.
  if (segStartSec + end <= Math.max(0, segStartSec + rel)) throw new Error(`${where}: ends before it starts`);
  const startFrame = Math.max(0, segStart + relFrame);
  let endFrame = segStart + Math.round(end * fps);
  // untilText's 0.25 s tail and the default end stop at the segment's last frame.
  if (!ownEnd) endFrame = Math.min(endFrame, segStart + segFrames);
  endFrame = Math.max(endFrame, startFrame + 1);
  return [startFrame / fps, (endFrame - startFrame) / fps];
};

const stripTiming = <T extends CueTiming>(cue: T): Omit<T, keyof CueTiming> => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const {atSec, atText, offsetSec, untilText, durationInSeconds, ...body} = cue;
  return body;
};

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
  const segmentCues = new Map<Segment, {maps: SegmentMapInput[]; overlays: SegmentOverlayInput[]; where: string}>();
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
          const seg: Segment = {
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
          if (s.maps?.length || s.overlays?.length) {
            segmentCues.set(seg, {maps: s.maps ?? [], overlays: s.overlays ?? [], where: `parts[${pi}].segments[${p.segments.indexOf(s)}]`});
          }
          return seg;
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

  const resolved: ResolvedManifest = {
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
    maps: m.maps ?? [],
    overlays: m.overlays ?? [],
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

  // A top-level cue that starts after the last frame would never mount: say so instead of dropping it.
  const timeline = buildTimeline(resolved);
  const {total} = timeline;
  const startsInVideo = (kind: string, cues: {atSec: number}[]) =>
    cues.forEach((c, i) => {
      if (Math.round(c.atSec * fps) >= total) {
        throw new Error(`${kind}[${i}]: starts at ${c.atSec.toFixed(2)}s, but the video is only ${(total / fps).toFixed(2)}s long`);
      }
    });
  startsInVideo('maps', resolved.maps);
  startsInVideo('overlays', resolved.overlays);

  // Segment-relative cues -> absolute seconds, using the same frame-rounded starts the timeline renders.
  if (segmentCues.size) {
    const maps: MapCue[] = [...resolved.maps];
    const overlays: OverlayCue[] = [...resolved.overlays];
    const placedSegments = new Set<Segment>();
    for (const b of timeline.blocks) {
      if (b.kind !== 'segment') continue;
      const cues = segmentCues.get(b.segment);
      if (!cues) continue;
      placedSegments.add(b.segment);
      cues.maps.forEach((c, i) => {
        const [atSec, durationInSeconds] = placeCue(c, b.segment.words, b.start, b.duration, fps, `${cues.where}.maps[${i}]`);
        maps.push({...stripTiming(c), atSec, durationInSeconds});
      });
      cues.overlays.forEach((c, i) => {
        const [atSec, durationInSeconds] = placeCue(c, b.segment.words, b.start, b.duration, fps, `${cues.where}.overlays[${i}]`);
        // follow: when each of the card's Devanagari words is spoken in this segment (absolute seconds),
        // matched with the atText tokeniser; the card itself only reads the times.
        if (c.type === 'verse') {
          const body = stripTiming(c);
          const segStartSec = b.start / fps;
          const timed = body.follow === true && b.segment.words.length > 0;
          overlays.push({
            ...body,
            ...(timed ? {wordTimes: followTimes(body.lines, b.segment.words, segStartSec, atSec - segStartSec, atSec + durationInSeconds - segStartSec)} : {}),
            atSec,
            durationInSeconds,
          });
          return;
        }
        overlays.push({...stripTiming(c), atSec, durationInSeconds} as OverlayCue);
      });
    }
    for (const [seg, cues] of segmentCues) {
      if (!placedSegments.has(seg)) {
        throw new Error(`${cues.where}: the segment is shorter than one frame, so its maps/overlays cannot be placed`);
      }
    }
    resolved.maps = maps.sort((a, b) => a.atSec - b.atSec);
    resolved.overlays = overlays.sort((a, b) => a.atSec - b.atSec);
  }
  return resolved;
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
  const timeline = buildTimeline(resolved);
  const {total} = timeline;
  return {
    fps: resolved.fps,
    width: resolved.width,
    height: resolved.height,
    durationInFrames: total,
    props: {...props, resolved},
  };
};
