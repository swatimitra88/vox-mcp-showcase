import {zColor} from '@remotion/zod-types';
import {z} from 'zod';

export const captionSchema = z.object({
  text: z.string(),
  startMs: z.number(),
  endMs: z.number(),
  timestampMs: z.number().nullable(),
  confidence: z.number().nullable(),
});

// Chrome cannot decode HEIC/TIFF; fail at validation with a clear message instead of mid-render.
const imagePath = z
  .string()
  .refine((p) => /^https?:\/\//i.test(p) || /\.(jpe?g|png|webp|gif|avif|bmp|svg)$/i.test(p), {
    message: 'Image must be jpg, png, webp, gif, avif, bmp or svg (convert HEIC/TIFF to JPEG first)',
  });

// Asset paths are relative to public/ (or http(s) URLs). Absolute disk paths do not work in Remotion.
export const narratedSchema = z.object({
  audioFile: z.string().min(1),
  images: z.array(imagePath),
  title: z.string(),
  orientation: z.enum(['landscape', 'portrait', 'square']),
  captions: z.array(captionSchema).optional(),
  transcriptFile: z.string().optional(),
  durationSec: z.number().positive().optional(),
  musicFile: z.string().optional(),
  musicVolume: z.number().min(0).max(1),
  accentColor: zColor(),
  showWaveform: z.boolean(),
});

export type NarratedProps = z.infer<typeof narratedSchema>;
export type CaptionData = z.infer<typeof captionSchema>;

export const FPS = 30;
export const TAIL_SEC = 0.6;

export const DIMENSIONS = {
  landscape: {width: 1920, height: 1080},
  portrait: {width: 1080, height: 1920},
  square: {width: 1080, height: 1080},
} as const;
