import {loadFont} from '@remotion/google-fonts/TiroDevanagariSanskrit';
import {useEffect, useState} from 'react';
import {cancelRender, continueRender, delayRender} from 'remotion';

const tiro = loadFont('normal', {weights: ['400'], subsets: ['devanagari']});

export const OM = 'ॐ';
export const OM_FONT = tiro.fontFamily;

/** Ink box of the glyph at 100px, relative to an alphabetic-baseline, start-anchored origin. */
export type InkBox = {left: number; right: number; ascent: number; descent: number};

/**
 * Holds the render until Tiro Devanagari Sanskrit has loaded (waitUntilDone can resolve early on a retried
 * request, so the FontFaceSet confirms it), then measures the real ink of the Om so it can be centred
 * optically rather than on the font's line box.
 */
export const useOmFont = (): InkBox | null => {
  const [handle] = useState(() => delayRender('Loading Tiro Devanagari Sanskrit'));
  const [ink, setInk] = useState<InkBox | null>(null);

  useEffect(() => {
    let live = true;
    const spec = `400 100px "${OM_FONT}"`;
    tiro
      .waitUntilDone()
      .then(() => document.fonts.load(spec, OM))
      .then(() => {
        if (!document.fonts.check(spec, OM)) throw new Error(`Font ${OM_FONT} did not load`);
        const ctx = document.createElement('canvas').getContext('2d');
        if (!ctx) throw new Error('No 2D canvas to measure the Om');
        ctx.font = spec;
        const m = ctx.measureText(OM);
        if (live)
          setInk({
            left: m.actualBoundingBoxLeft,
            right: m.actualBoundingBoxRight,
            ascent: m.actualBoundingBoxAscent,
            descent: m.actualBoundingBoxDescent,
          });
        continueRender(handle);
      })
      .catch((err) => cancelRender(err));
    return () => {
      live = false;
    };
  }, [handle]);

  return ink;
};
