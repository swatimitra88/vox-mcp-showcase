import React from 'react';
import {AbsoluteFill, Easing, Img, OffthreadVideo, Sequence, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {resolveAsset} from '../../lib/assets';
import {safeInterpolate, secToFrames} from '../timeline';
import type {ShotCue, Theme} from '../types';

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
const DEFAULT_TRANSITION_SEC = {cut: 0, dissolve: 0.6, fadeBlack: 0.5, fadeWhite: 0.7} as const;

const gradeCss = (shot: ShotCue, theme: Theme) => {
  const g = shot.grade ?? {};
  const sat = (g.sat ?? 1) * (1 - 0.08 * theme.tone);
  const gain = g.gain ?? 1;
  const warm = g.warm ?? 0;
  const sepia = Math.max(0, theme.sepia + warm * 0.18);
  return `sepia(${sepia.toFixed(3)}) contrast(${(1 + 0.06 * theme.tone).toFixed(3)}) saturate(${sat.toFixed(3)}) brightness(${gain.toFixed(3)})`;
};

const ShotImage: React.FC<{shot: ShotCue; theme: Theme; frames: number}> = ({shot, theme, frames}) => {
  const frame = useCurrentFrame();
  const {fps, width} = useVideoConfig();
  const mv = shot.move ?? {dir: 'push'};
  const easing = mv.ease === 'linear' ? Easing.linear : mv.ease === 'in' ? Easing.in(Easing.sin)
    : mv.ease === 'out' ? Easing.out(Easing.sin) : Easing.inOut(Easing.sin);
  // progress spans frames - 1: the last frame is the overlap tail, so a continuation shot moves one step at the join, not two
  const p = safeInterpolate(frame, [0, Math.max(1, frames - 1)], [0, 1], {...clamp, easing});
  const z = mv.zoom ?? 1.08;
  const fx = (mv.focusX ?? 0.5) * 100, fy = (mv.focusY ?? 0.5) * 100;
  const dimTarget = shot.dim ?? 1;
  const dimNow = safeInterpolate(frame, [0, secToFrames(0.9, fps)], [1, dimTarget], {...clamp, easing: Easing.inOut(Easing.sin)});
  let scale = 1, tx = 0;
  const s0 = mv.from ?? 1;
  switch (mv.dir) {
    case 'push': scale = s0 + (z - s0) * p; tx = mv.txFrom ?? 0; break;
    case 'pull': scale = z - (z - 1) * p; break;
    case 'panLeft': scale = z; tx = interpolate(p, [0, 1], [mv.pan ?? 2, -(mv.pan ?? 2)]); break;
    case 'panRight': scale = z; tx = interpolate(p, [0, 1], [-(mv.pan ?? 2), mv.pan ?? 2]); break;
    default: scale = z; tx = mv.txFrom ?? 0;
  }
  const src = resolveAsset(shot.src);
  if (shot.inset) {
    // a small source is shown at most ~2x over a blurred copy of itself instead of blown up until its JPEG blocks show
    return (
      <AbsoluteFill style={{backgroundColor: '#000', overflow: 'hidden'}}>
        <Img src={src} style={{width: '100%', height: '100%', objectFit: 'cover',
             transform: 'scale(1.15)', filter: `blur(34px) brightness(0.38) ${gradeCss(shot, theme)}`}} />
        <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center'}}>
          <Img src={src} style={{width: Math.min(shot.inset.w, width), height: 'auto',
               transform: `scale(${scale})`, boxShadow: '0 18px 60px rgba(0,0,0,0.75)',
               filter: `${gradeCss(shot, theme)} brightness(${dimNow})`}} />
        </AbsoluteFill>
        <AbsoluteFill style={{backgroundColor: `rgba(5, 4, 8, ${theme.imageDim})`}} />
      </AbsoluteFill>
    );
  }
  return (
    <AbsoluteFill style={{backgroundColor: '#000', overflow: 'hidden'}}>
      <Img
        src={src}
        style={{
          width: '100%', height: '100%', objectFit: 'cover',
          transform: `scale(${scale}) translateX(${tx}%)`, transformOrigin: `${fx}% ${fy}%`,
          filter: `${gradeCss(shot, theme)} brightness(${dimNow})`,
        }}
      />
      <AbsoluteFill style={{backgroundColor: `rgba(5, 4, 8, ${theme.imageDim})`}} />
    </AbsoluteFill>
  );
};

const ShotVideo: React.FC<{shot: ShotCue; theme: Theme; fps: number}> = ({shot, theme, fps}) => (
  <AbsoluteFill style={{backgroundColor: '#000'}}>
    <OffthreadVideo
      src={resolveAsset(shot.src)}
      muted
      trimBefore={secToFrames(shot.clipStartSec ?? 0, fps)}
      playbackRate={shot.rate ?? 1}
      style={{width: '100%', height: '100%', objectFit: 'cover', filter: gradeCss(shot, theme)}}
    />
    <AbsoluteFill style={{backgroundColor: `rgba(5, 4, 8, ${theme.imageDim})`}} />
  </AbsoluteFill>
);

const Arrival: React.FC<{kind: ShotCue['transitionIn']; lead: number; children: React.ReactNode}> = ({kind, lead, children}) => {
  const frame = useCurrentFrame();
  if (!kind || kind === 'cut' || lead <= 0) return <AbsoluteFill>{children}</AbsoluteFill>;
  if (kind === 'dissolve') {
    const o = safeInterpolate(frame, [0, lead], [0, 1], clamp);
    return <AbsoluteFill style={{opacity: o}}>{children}</AbsoluteFill>;
  }
  // the veil colour peaks at the cut point, half-way through the lead
  const colour = kind === 'fadeWhite' ? '#f6f1e6' : '#000';
  const half = lead / 2;
  const show = frame >= half ? 1 : 0;
  const veil = frame < half ? safeInterpolate(frame, [0, half], [0, 1], clamp) : safeInterpolate(frame, [half, lead], [1, 0], clamp);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{opacity: show}}>{children}</AbsoluteFill>
      <AbsoluteFill style={{backgroundColor: colour, opacity: veil}} />
    </AbsoluteFill>
  );
};

export const ShotTrack: React.FC<{shots: ShotCue[]; theme: Theme}> = ({shots, theme}) => {
  const {fps} = useVideoConfig();
  return (
    <>
      {shots.map((shot, i) => {
        const kind = shot.transitionIn ?? 'cut';
        const lead = Math.max(0, secToFrames(shot.transitionSec ?? DEFAULT_TRANSITION_SEC[kind], fps));
        // dissolves overlap the previous shot; fades centre on the cut; cuts start on time
        const from = Math.max(0, secToFrames(shot.atSec, fps) - (kind === 'dissolve' ? lead : kind === 'cut' ? 0 : Math.round(lead / 2)));
        // +1 frame of tail so rounding never leaves a one-frame black blink; the next shot paints over it
        const frames = secToFrames(shot.atSec + shot.durationInSeconds, fps) - from + 1;
        if (frames <= 0) return null;
        return (
          <Sequence key={`shot-${i}`} from={from} durationInFrames={frames} name={`shot ${i} ${shot.src.split('/').pop()}`}>
            <Arrival kind={kind} lead={lead}>
              {shot.kind === 'video' ? <ShotVideo shot={shot} theme={theme} fps={fps} /> : <ShotImage shot={shot} theme={theme} frames={frames} />}
            </Arrival>
          </Sequence>
        );
      })}
    </>
  );
};
