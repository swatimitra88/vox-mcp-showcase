import {loadFont} from '@remotion/google-fonts/Inter';
import {useEffect, useState} from 'react';
import {cancelRender, continueRender, delayRender} from 'remotion';

// latin-ext covers IAST/transliteration diacritics (ā ī ś ṛ ṣ ṇ).
const inter = loadFont('normal', {weights: ['600', '800'], subsets: ['latin', 'latin-ext']});

export const fontFamily = inter.fontFamily;

// Text measurement (fitText) caches results, so it must not run before the font has loaded.
// waitUntilDone() can resolve early when a font request is retried, so confirm with the FontFaceSet too.
export const useFontReady = (): boolean => {
  const [handle] = useState(() => delayRender('Loading Inter font'));
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const spec = `800 76px "${fontFamily}"`;
    inter
      .waitUntilDone()
      .then(() => document.fonts.load(spec))
      .then(() => {
        if (!document.fonts.check(spec)) {
          throw new Error(`Font ${fontFamily} 800 did not load`);
        }
        setReady(true);
        continueRender(handle);
      })
      .catch((err) => cancelRender(err));
  }, [handle]);

  return ready;
};
