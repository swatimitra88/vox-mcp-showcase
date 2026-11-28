import React from 'react';
import {AbsoluteFill, OffthreadVideo, Sequence, useVideoConfig} from 'remotion';
import {resolveAsset} from '../../lib/assets';
import {secToFrames} from '../timeline';
import type {Theme, VideoTrack} from '../types';
import {toneFilter} from './Background';

export const VideoCutaway: React.FC<{track: VideoTrack; theme: Theme}> = ({track, theme}) => {
  const {fps} = useVideoConfig();
  let cursorSec = 0;
  return (
    <AbsoluteFill style={{backgroundColor: '#000'}}>
      {track.clips.map((clip, i) => {
        // rounded from cumulative time so a long run of clips doesn't drift
        const from = secToFrames(cursorSec, fps);
        cursorSec += clip.durationInSeconds;
        const dur = secToFrames(cursorSec, fps) - from;
        if (dur <= 0) return null;
        return (
          <Sequence key={i} from={from} durationInFrames={dur} name={`cutaway ${i}`}>
            <OffthreadVideo
              src={resolveAsset(clip.src)}
              muted
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                filter: toneFilter(theme),
              }}
            />
          </Sequence>
        );
      })}
      <AbsoluteFill style={{backgroundColor: `rgba(5, 4, 8, ${theme.imageDim})`}} />
    </AbsoluteFill>
  );
};
