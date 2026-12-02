import { createContext, useContext } from 'react';
import { F, type ThemeFontSet } from './theme';

/**
 * React context carrying the active `ThemeFontSet` resolved by `<EditorialStage fontTheme=...>`.
 * Isolated from `theme.ts` so non-React modules/tests can import `theme.ts` without React.
 */
export const FontThemeContext = createContext<ThemeFontSet>(F);

/** Return the active `ThemeFontSet` from `<EditorialStage>` (defaults to `'classic'`). */
export const useThemeFonts = (): ThemeFontSet => useContext(FontThemeContext);
