import { useEffect, useState } from 'react';
import { continueRender, delayRender, staticFile } from 'remotion';

const SPECS: Array<{ family: string; file: string; weight: string; style: string }> = [
  // Core Renaissance humanist serif (EB Garamond)
  { family: 'Vellum Garamond', file: 'fonts/EBGaramond-Regular.woff2', weight: '400', style: 'normal' },
  { family: 'Vellum Garamond', file: 'fonts/EBGaramond-SemiBold.woff2', weight: '600', style: 'normal' },
  { family: 'Vellum Garamond', file: 'fonts/EBGaramond-BoldItalic.woff2', weight: '700', style: 'italic' },
  { family: 'Vellum Garamond', file: 'fonts/EBGaramond-ExtraBoldItalic.woff2', weight: '800', style: 'italic' },
  // 17th-century Oxford metal letterpress type (IM Fell English)
  { family: 'Vellum Fell', file: 'fonts/IMFellEnglish-Regular.ttf', weight: '400', style: 'normal' },
  { family: 'Vellum Fell', file: 'fonts/IMFellEnglish-Italic.ttf', weight: '400', style: 'italic' },
  // High-contrast 18th-century editorial serif (Playfair Display)
  { family: 'Vellum Playfair', file: 'fonts/PlayfairDisplay-SemiBold.ttf', weight: '600', style: 'normal' },
  { family: 'Vellum Playfair', file: 'fonts/PlayfairDisplay-BoldItalic.ttf', weight: '700', style: 'italic' },
  // Monumental Roman lapidary (Cinzel)
  { family: 'Vellum Cinzel', file: 'fonts/Cinzel-SemiBold.ttf', weight: '600', style: 'normal' },
  { family: 'Vellum Cinzel', file: 'fonts/Cinzel-Bold.ttf', weight: '700', style: 'normal' },
  // Literary high-fashion folio serif (Cormorant Garamond)
  { family: 'Vellum Cormorant', file: 'fonts/CormorantGaramond-SemiBold.ttf', weight: '600', style: 'normal' },
  { family: 'Vellum Cormorant', file: 'fonts/CormorantGaramond-BoldItalic.ttf', weight: '700', style: 'italic' },
  // High-contrast transitional editorial serif (Newsreader)
  { family: 'Vellum Newsreader', file: 'fonts/Newsreader-Regular.woff2', weight: '400', style: 'normal' },
  { family: 'Vellum Newsreader', file: 'fonts/Newsreader-Italic.woff2', weight: '400', style: 'italic' },
  { family: 'Vellum Newsreader', file: 'fonts/Newsreader-SemiBold.woff2', weight: '600', style: 'normal' },
  { family: 'Vellum Newsreader', file: 'fonts/Newsreader-Bold.woff2', weight: '700', style: 'normal' },
  // Utility & Greek
  { family: 'IBM Plex Sans', file: 'fonts/IBMPlexSans-Regular.woff2', weight: '400', style: 'normal' },
  { family: 'IBM Plex Sans', file: 'fonts/IBMPlexSans-SemiBold.woff2', weight: '600', style: 'normal' },
  { family: 'Vellum Greek', file: 'fonts/GFSDidot-Regular.ttf', weight: '400', style: 'normal' },
  // Arabic (packed so Arabic script renders deterministically on every host)
  { family: 'Vellum Naskh', file: 'fonts/NotoNaskhArabic-Medium.ttf', weight: '500', style: 'normal' },
  { family: 'Vellum Naskh', file: 'fonts/NotoNaskhArabic-Bold.ttf', weight: '700', style: 'normal' },
];

let promise: Promise<void> | null = null;
let loaded = false;

const loadAll = (): Promise<void> => {
  if (!promise) {
    promise = Promise.all(
      SPECS.map(async (s) => {
        try {
          const format = s.file.endsWith('.ttf') ? 'truetype' : 'woff2';
          const face = new FontFace(s.family, `url(${staticFile(s.file)}) format('${format}')`, {
            weight: s.weight,
            style: s.style,
          });
          const f = await face.load();
          (document.fonts as unknown as { add: (x: FontFace) => void }).add(f);
        } catch {
          // Non-fatal fallback for minimal environments missing optional era fonts
        }
      }),
    ).then(() => {
      loaded = true;
    });
  }
  return promise;
};

export const useVellumFonts = (): boolean => {
  const [ready, setReady] = useState(loaded);
  const [handle] = useState<number | null>(() => (loaded ? null : delayRender('vellum fonts')));
  useEffect(() => {
    if (ready) {
      if (handle !== null) continueRender(handle);
      return;
    }
    loadAll()
      .then(() => setReady(true))
      .catch(() => setReady(true));
  }, [ready, handle]);
  return ready;
};
