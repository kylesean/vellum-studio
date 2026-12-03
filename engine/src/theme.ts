/**
 * Vellum Studio — Visual OS color palette, classical print typography tokens,
 * and era-specific Display Font Themes (`classic` | `letterpress` | `editorial` | `lapidary` | `literary` | `folio`).
 */

export const VELLUM_WIDTH = 1080;
export const VELLUM_HEIGHT = 1920;
export const VELLUM_FPS = 60;

export const COVER_4X3 = { width: 1660, height: 1242 } as const;
export const COVER_3X4 = { width: 1242, height: 1660 } as const;

export const C = {
  paper: '#F6EEE1',
  paperWarm: '#F6DDB9',
  ink: '#1E1811',
  inkSoft: '#2A241C',
  muted: '#9A9288',
  labelInk: '#C2AC8E',
  labelDark: '#3B2F22',
  red: '#AF401F',
  redText: '#A8391F',
  navy: '#2C4670',
  navyLight: '#3D5F8C',
  sand: '#D4AA70',
  sandLight: '#E6C69C',
  sandPale: '#ECD2AC',
  road: '#EECA94',
  cream: '#EFE6D3',
  card: '#E5D7BF',
  rule: '#C7B89E',
  mapLand: '#DECDAE',
  mapTeal: '#2C474B',
  mapOlive: '#6D7A4E',
  mapOchre: '#B89352',
  night: '#0E2042',
  nightBlue: '#223A54',
  nightNumeral: '#5A7EBA',
  cliff: '#EADEC6',
  cliffSide: '#D4B48A',
  moon: '#EFE3C8',
} as const;

export interface FontSpec {
  family: string;
  weight: number;
  style: 'normal' | 'italic';
}

export type FontThemeName = 'classic' | 'letterpress' | 'editorial' | 'lapidary' | 'literary' | 'folio';

export interface ThemeFontSet {
  display: FontSpec;
  displayBold: FontSpec;
  caption: FontSpec;
  numeral: FontSpec;
  label: FontSpec;
  labelRegular: FontSpec;
  greek: FontSpec;
  arabic: FontSpec;
  devanagari: FontSpec;
}

export const F: ThemeFontSet = {
  display: { family: 'Vellum Garamond', weight: 800, style: 'italic' },
  displayBold: { family: 'Vellum Garamond', weight: 700, style: 'italic' },
  caption: { family: 'Vellum Garamond', weight: 400, style: 'normal' },
  numeral: { family: 'Vellum Garamond', weight: 600, style: 'normal' },
  label: { family: 'IBM Plex Sans', weight: 600, style: 'normal' },
  labelRegular: { family: 'IBM Plex Sans', weight: 400, style: 'normal' },
  greek: { family: 'Vellum Greek', weight: 400, style: 'normal' },
  arabic: { family: 'Vellum Naskh', weight: 500, style: 'normal' },
  devanagari: { family: 'Noto Serif Devanagari', weight: 600, style: 'normal' },
};

/**
 * Curated historical typography presets:
 * - `classic`     : EB Garamond (Renaissance humanist — default channel workhorse)
 * - `letterpress` : IM Fell English (17th-c. Oxford metal type with organic letterpress edges)
 * - `editorial`   : Playfair Display (high-contrast 18th-c. transitional magazine drama)
 * - `lapidary`    : Cinzel (chiseled classical Roman monumental inscriptions)
 * - `literary`    : Cormorant Garamond (razor-delicate high-fashion / poetic folio)
 * - `folio`       : Newsreader (high-contrast transitional print-editorial serif)
 */
export const FONT_THEMES: Record<FontThemeName, ThemeFontSet> = {
  classic: F,
  letterpress: {
    ...F,
    display: { family: 'Vellum Fell', weight: 400, style: 'italic' },
    displayBold: { family: 'Vellum Fell', weight: 400, style: 'italic' },
    caption: { family: 'Vellum Fell', weight: 400, style: 'normal' },
    numeral: { family: 'Vellum Fell', weight: 400, style: 'normal' },
  },
  editorial: {
    ...F,
    display: { family: 'Vellum Playfair', weight: 700, style: 'italic' },
    displayBold: { family: 'Vellum Playfair', weight: 700, style: 'italic' },
    caption: { family: 'Vellum Garamond', weight: 400, style: 'normal' },
    numeral: { family: 'Vellum Playfair', weight: 600, style: 'normal' },
  },
  lapidary: {
    ...F,
    display: { family: 'Vellum Cinzel', weight: 700, style: 'normal' },
    displayBold: { family: 'Vellum Cinzel', weight: 700, style: 'normal' },
    caption: { family: 'Vellum Garamond', weight: 400, style: 'normal' },
    numeral: { family: 'Vellum Cinzel', weight: 600, style: 'normal' },
  },
  literary: {
    ...F,
    display: { family: 'Vellum Cormorant', weight: 700, style: 'italic' },
    displayBold: { family: 'Vellum Cormorant', weight: 700, style: 'italic' },
    caption: { family: 'Vellum Cormorant', weight: 600, style: 'normal' },
    numeral: { family: 'Vellum Cormorant', weight: 600, style: 'normal' },
  },
  folio: {
    ...F,
    display: { family: 'Vellum Newsreader', weight: 700, style: 'normal' },
    displayBold: { family: 'Vellum Newsreader', weight: 700, style: 'normal' },
    caption: { family: 'Vellum Newsreader', weight: 400, style: 'normal' },
    numeral: { family: 'Vellum Newsreader', weight: 600, style: 'normal' },
  },
};

export const getThemeFonts = (theme: FontThemeName = 'classic'): ThemeFontSet =>
  FONT_THEMES[theme] ?? F;

export const fontCss = (f: FontSpec, size: number): string =>
  `${f.style} ${f.weight} ${size}px "${f.family}"`;

/**
 * Longhand font styles matching `fontCss`. Preferred in React components because
 * updating the `font` shorthand in-place resets `line-height`, `font-variant-*`,
 * and `font-kerning` when React omits unchanged keys from its DOM style patch.
 */
export const fontProps = (
  f: FontSpec,
  size: number,
): { fontFamily: string; fontWeight: number; fontStyle: 'normal' | 'italic'; fontSize: number } => ({
  fontFamily: `"${f.family}"`,
  fontWeight: f.weight,
  fontStyle: f.style,
  fontSize: size,
});
