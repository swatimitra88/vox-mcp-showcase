import {createTikTokStyleCaptions, type TikTokPage} from '@remotion/captions';
import {fitTextOnNLines} from '@remotion/layout-utils';
import React, {useMemo} from 'react';
import {
  AbsoluteFill,
  Sequence,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {fontFamily, useFontReady} from '../lib/font';
import type {CaptionData} from '../schema';

const COMBINE_WITHIN_MS = 1200;
const FONT_WEIGHT = 800;

const Page: React.FC<{page: TikTokPage; accentColor: string; fontReady: boolean}> = ({
  page,
  accentColor,
  fontReady,
}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const timeMs = page.startMs + (frame / fps) * 1000;
  const isPortrait = height > width;

  const fontSize = useMemo(() => {
    const maxFontSize = isPortrait ? 96 : 76;
    if (!fontReady) return maxFontSize;
    return fitTextOnNLines({
      text: page.text,
      maxLines: 2,
      maxBoxWidth: width * 0.84,
      fontFamily,
      fontWeight: FONT_WEIGHT,
      maxFontSize,
    }).fontSize;
  }, [fontReady, page.text, width, isPortrait]);

  const enter = spring({frame, fps, config: {damping: 200}, durationInFrames: 8});

  return (
    <AbsoluteFill
      style={{
        justifyContent: 'flex-end',
        alignItems: 'center',
        paddingBottom: isPortrait ? height * 0.24 : height * 0.1,
      }}
    >
      <div
        style={{
          width: width * 0.84,
          textAlign: 'center',
          fontFamily,
          fontWeight: FONT_WEIGHT,
          fontSize,
          lineHeight: 1.15,
          color: 'white',
          whiteSpace: 'pre-wrap',
          textShadow: '0 4px 18px rgba(0,0,0,0.85)',
          transform: `translateY(${(1 - enter) * 20}px) scale(${0.96 + enter * 0.04})`,
          opacity: enter,
        }}
      >
        {page.tokens.map((token, i) => {
          const active = token.fromMs <= timeMs && timeMs < token.toMs;
          return (
            <span key={`${token.fromMs}-${i}`} style={{color: active ? accentColor : 'white'}}>
              {token.text}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

export const Captions: React.FC<{captions: CaptionData[]; accentColor: string}> = ({
  captions,
  accentColor,
}) => {
  const {fps} = useVideoConfig();
  const fontReady = useFontReady();

  const pages = useMemo(
    () => createTikTokStyleCaptions({captions, combineTokensWithinMilliseconds: COMBINE_WITHIN_MS}).pages,
    [captions],
  );

  return (
    <>
      {pages.map((page, i) => {
        const next = pages[i + 1];
        const from = Math.round((page.startMs / 1000) * fps);
        const endMs = next ? Math.min(next.startMs, page.startMs + page.durationMs) : page.startMs + page.durationMs;
        const duration = Math.max(1, Math.round((endMs / 1000) * fps) - from);
        return (
          <Sequence key={`${page.startMs}-${i}`} from={from} durationInFrames={duration} layout="none">
            <Page page={page} accentColor={accentColor} fontReady={fontReady} />
          </Sequence>
        );
      })}
    </>
  );
};
