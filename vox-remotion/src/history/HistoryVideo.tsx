import React, {useMemo} from 'react';
import {AbsoluteFill, Html5Audio, Sequence, useCurrentFrame} from 'remotion';
import {resolveAsset} from '../lib/assets';
import {Background, FilmGrade} from './components/Background';
import {HistoryCaptions} from './components/Captions';
import {NameLabel} from './components/NameLabel';
import {HistoryOutro} from './components/Outro';
import {PartIntro} from './components/PartIntro';
import {ShotTrack} from './components/ShotTrack';
import {VideoCutaway} from './components/VideoCutaway';
import type {HistoryVideoProps} from './metadata';
import {buildTimeline, safeInterpolate, secToFrames, type Block} from './timeline';
import type {Part, ResolvedManifest, Theme} from './types';

const FadeIn: React.FC<{frames: number; children: React.ReactNode}> = ({frames, children}) => {
  const frame = useCurrentFrame();
  const opacity = frames <= 0 ? 1 : safeInterpolate(frame, [0, frames], [0, 1]);
  return <AbsoluteFill style={{opacity}}>{children}</AbsoluteFill>;
};

const themeFor = (m: ResolvedManifest, part: Part): Theme => (part.accent ? {...m.theme, accent: part.accent} : m.theme);

/** Per-frame ducking gain from the narration word timings: 1 = full volume, floor = under speech. */
const buildDuckEnvelope = (m: ResolvedManifest, blocks: Block[], total: number): Float32Array => {
  const {fps} = m;
  const env = new Float32Array(total).fill(1);
  const {floor} = m.ducking;
  const attack = Math.max(1, Math.round(fps * m.ducking.attackSeconds));
  const release = Math.max(1, Math.round(fps * m.ducking.releaseSeconds));
  for (const b of blocks) {
    if (b.kind !== 'segment') continue;
    for (const w of b.segment.words) {
      const a = b.start + secToFrames(w.startSec, fps);
      const z = b.start + secToFrames(w.endSec, fps);
      for (let f = Math.max(0, a - attack); f < Math.min(total, z + release); f++) {
        let g = floor;
        if (f < a) g = 1 - (1 - floor) * ((f - (a - attack)) / attack);
        else if (f > z) g = floor + (1 - floor) * ((f - z) / release);
        if (g < env[f]) env[f] = g;
      }
    }
  }
  return env;
};

export const HistoryVideo: React.FC<HistoryVideoProps> = ({resolved}) => {
  if (!resolved) {
    throw new Error('History props were not resolved; render through calculateHistoryMetadata.');
  }
  const m = resolved;
  const {fps} = m;
  const timeline = useMemo(() => buildTimeline(m), [m]);
  const {blocks, total, outroStart, outroDuration, partSegmentStart} = timeline;
  const duckEnv = useMemo(() => buildDuckEnvelope(m, blocks, total), [m, blocks, total]);
  const duckAt = (frame: number) => duckEnv[Math.min(total - 1, Math.max(0, frame))] ?? 1;
  const overlap = Math.max(0, secToFrames(m.crossfadeSeconds, fps));
  const hasShots = m.shots.length > 0;

  const renderBlock = (block: Block, i: number) => {
    // A block crossfades in by starting `overlap` frames early over the block beneath it.
    const early = i === 0 ? 0 : overlap;
    const theme = themeFor(m, block.part);
    if (block.kind === 'segment' && hasShots) return null;
    return (
      <Sequence
        key={`block-${i}`}
        from={block.start - early}
        durationInFrames={block.duration + early}
        name={block.kind === 'intro' ? `Part ${block.part.number} intro` : `Segment ${i}`}
      >
        <FadeIn frames={early}>
          {block.kind === 'intro' ? (
            <>
              {block.part.introStyle !== 'epic' && !hasShots ? (
                <Background image={block.bgImage} motion="zoomIn" theme={theme} durationInFrames={block.duration + early} seed={block.part.number * 7} />
              ) : null}
              <PartIntro
                style={block.part.introStyle}
                number={block.part.number}
                title={block.part.title}
                theme={theme}
                durationInFrames={block.duration + early}
                label={m.chapterLabel}
                showNumber={m.showChapterNumbers}
              />
            </>
          ) : (
            <Background
              image={block.segment.image}
              motion={block.segment.motion}
              theme={theme}
              durationInFrames={block.duration + early}
              seed={block.seed}
            />
          )}
        </FadeIn>
      </Sequence>
    );
  };

  const transitionLead =
    m.transitionSfxLeadSeconds === null ? overlap : secToFrames(m.transitionSfxLeadSeconds, fps);

  return (
    <AbsoluteFill style={{backgroundColor: '#000'}}>
      {/* With a shot track, shots are the base layer and chapter cards draw above them. */}
      {hasShots ? <ShotTrack shots={m.shots} theme={m.theme} /> : null}
      {blocks.map(renderBlock)}

      {m.parts.flatMap((part, pi) =>
        part.videoTracks.map((track, ti) => (
          <Sequence
            key={`cutaway-${pi}-${ti}`}
            from={(partSegmentStart[pi] ?? 0) + secToFrames(track.startSec, fps)}
            // Rounded from the total, like VideoCutaway's cumulative clip layout, so the two agree to the frame.
            durationInFrames={Math.max(1, secToFrames(track.clips.reduce((s, c) => s + c.durationInSeconds, 0), fps))}
            name={`Part ${part.number} cutaway ${ti}`}
          >
            <VideoCutaway track={track} theme={themeFor(m, part)} />
          </Sequence>
        )),
      )}

      {blocks.map((block, i) =>
        block.kind === 'segment' && block.segment.nameLabel ? (
          <Sequence key={`name-${i}`} from={block.start} durationInFrames={block.duration} name="name label">
            <NameLabel name={block.segment.nameLabel} accent={themeFor(m, block.part).accent} />
          </Sequence>
        ) : null,
      )}

      {blocks.map((block, i) =>
        block.kind === 'segment' && block.segment.captionStyle !== 'none' && block.segment.words.length > 0 ? (
          <Sequence key={`captions-${i}`} from={block.start} durationInFrames={block.duration} name="captions">
            <HistoryCaptions words={block.segment.words} theme={themeFor(m, block.part)} style={block.segment.captionStyle} />
          </Sequence>
        ) : null,
      )}

      {m.outro && outroDuration > 0 ? (
        <Sequence from={outroStart - overlap} durationInFrames={outroDuration + overlap} name="outro">
          <FadeIn frames={overlap}>
            <HistoryOutro outro={m.outro} theme={m.theme} />
          </FadeIn>
        </Sequence>
      ) : null}

      <FilmGrade theme={m.theme} />

      {blocks.map((block, i) => {
        if (block.kind !== 'segment' || !block.segment.audio) return null;
        const {audio, audioStartSec, audioEndSec} = block.segment;
        const startFrame = secToFrames(audioStartSec ?? 0, fps);
        // A trimmed take stops at audioEndSec; the rest of the block is the segment's silent pad.
        const playFrames = audioEndSec === undefined
          ? block.duration
          : Math.max(1, Math.min(block.duration, secToFrames(audioEndSec, fps) - startFrame));
        return (
          <Sequence key={`narration-${i}`} from={block.start} durationInFrames={playFrames} name={`narration ${i}`}>
            <Html5Audio src={resolveAsset(audio)} trimBefore={startFrame > 0 ? startFrame : undefined} />
          </Sequence>
        );
      })}

      {m.transitionSfx
        ? blocks.map((block, i) =>
            block.kind === 'intro' && i > 0 ? (
              <Sequence
                key={`transition-${i}`}
                from={Math.max(0, block.start - transitionLead)}
                durationInFrames={Math.max(1, secToFrames(m.transitionSfxDurationInSeconds, fps))}
                name={`transition ${i}`}
              >
                <Html5Audio src={resolveAsset(m.transitionSfx!)} volume={m.transitionSfxVolume} />
              </Sequence>
            ) : null,
          )
        : null}

      {m.sfx.map((cue, i) => {
        const from = secToFrames(cue.atSec, fps);
        const dur = Math.max(1, secToFrames(cue.durationInSeconds, fps));
        const fIn = secToFrames(cue.fadeInSec, fps);
        const fOut = secToFrames(cue.fadeOutSec, fps);
        return (
          <Sequence key={`sfx-${i}`} from={from} durationInFrames={dur} name={`sfx ${cue.name ?? i}`}>
            <Html5Audio
              src={resolveAsset(cue.src)}
              loop={cue.loop}
              // 'extend': the volume curve runs over the whole cue, not restarting on every loop.
              loopVolumeCurveBehavior="extend"
              volume={(f) => {
                const base = safeInterpolate(f, [0, fIn, dur - fOut, dur], [fIn ? 0 : cue.volume, cue.volume, cue.volume, fOut ? 0 : cue.volume]);
                return cue.duck ? base * duckAt(from + f) : base;
              }}
            />
          </Sequence>
        );
      })}

      {m.music ? (
        <Html5Audio
          src={resolveAsset(m.music)}
          loop
          loopVolumeCurveBehavior="extend"
          volume={(f) => {
            const base = safeInterpolate(f, [0, fps, total - fps * 2, total], [0, m.musicVolume, m.musicVolume, 0]);
            return m.duckMusic ? base * duckAt(f) : base;
          }}
        />
      ) : null}
    </AbsoluteFill>
  );
};
