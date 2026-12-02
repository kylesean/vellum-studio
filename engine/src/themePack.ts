import type { FontThemeName } from './theme';
import vellumClassic from '../../themes/vellum-classic/theme.json';
import economistClean from '../../themes/economist-clean/theme.json';

export type SubtitleLayoutMode = 'en-zh' | 'zh-en' | 'en' | 'zh' | 'none';

export interface ThemePack {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly fontTheme: FontThemeName;
  readonly palette: {
    readonly paper: string;
    readonly paperWarm: string;
    readonly ink: string;
    readonly inkMuted: string;
    readonly accent: string;
    readonly secondary: string;
    readonly ochre: string;
    readonly night: string;
    readonly nightInk: string;
    readonly nightAccent: string;
  };
  readonly surface: {
    readonly grain: number;
    readonly vignette: number;
  };
  readonly subtitleLayout: SubtitleLayoutMode;
  readonly mapPreset: 'economist_flat' | 'nautical_chart' | 'woodcut_atlas';
  readonly artStyle: {
    readonly imagePromptPrefix: string;
    readonly videoPromptPrefix: string;
    readonly vectorizeDefault: 'vtracer' | 'unlimited-svg' | 'auto';
    readonly spriteFps: number;
  };
  readonly rules: {
    readonly forbidCodeDrawnCharacters: boolean;
    readonly maxDarkCurtainRatio: number;
  };
}

export const BUILTIN_THEME_PACKS: Readonly<Record<string, ThemePack>> = {
  'vellum-classic': vellumClassic as ThemePack,
  'economist-clean': economistClean as ThemePack,
};

export const DEFAULT_THEME_ID = 'vellum-classic';

export function getThemePack(id?: string | null): ThemePack {
  if (id && BUILTIN_THEME_PACKS[id]) return BUILTIN_THEME_PACKS[id];
  return BUILTIN_THEME_PACKS[DEFAULT_THEME_ID];
}
