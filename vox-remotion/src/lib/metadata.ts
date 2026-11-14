import type {ElevenLabsTranscript} from '@remotion/elevenlabs';
import {elevenLabsTranscriptToCaptions} from '@remotion/elevenlabs';
import {ALL_FORMATS, Input, UrlSource} from 'mediabunny';
import type {CalculateMetadataFunction} from 'remotion';
import {DIMENSIONS, FPS, narratedSchema, TAIL_SEC, type NarratedProps} from '../schema';
import {resolveAsset} from './assets';

const getAudioDurationSec = async (src: string): Promise<number> => {
  const input = new Input({
    formats: ALL_FORMATS,
    source: new UrlSource(src, {getRetryDelay: () => null}),
  });
  try {
    return await input.computeDuration();
  } finally {
    input.dispose();
  }
};

const loadTranscriptCaptions = async (path: string, signal: AbortSignal) => {
  const res = await fetch(resolveAsset(path), {signal});
  if (!res.ok) {
    throw new Error(`Could not load transcript "${path}" (HTTP ${res.status})`);
  }
  const transcript = (await res.json()) as ElevenLabsTranscript;
  return elevenLabsTranscriptToCaptions({transcript}).captions;
};

export const calculateNarratedMetadata: CalculateMetadataFunction<NarratedProps> = async ({
  props,
  abortSignal,
}) => {
  // The CLI does not validate --props against the schema, so do it here for clear pipeline errors.
  const parsed = narratedSchema.safeParse(props);
  if (!parsed.success) {
    // Single line: Remotion's CLI error printer only shows the first line of the message.
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new Error(`Invalid Narrated props: ${issues.join('; ')}`);
  }

  const audioSec = props.durationSec ?? (await getAudioDurationSec(resolveAsset(props.audioFile)));
  const captions =
    props.captions ??
    (props.transcriptFile ? await loadTranscriptCaptions(props.transcriptFile, abortSignal) : []);

  return {
    fps: FPS,
    ...DIMENSIONS[props.orientation],
    durationInFrames: Math.ceil((audioSec + TAIL_SEC) * FPS),
    props: {...props, captions},
  };
};
