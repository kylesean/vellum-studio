/**
 * Pluggable ThemePack Discovery & Validation (`themes/<id>/theme.json`).
 * Decouples visual aesthetics, prompt locks, map presets, and subtitle layouts
 * from the deterministic rendering core so OSS users can swap or add themes
 * with zero source-code edits.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { ThemePack } from '../src/themePack';
import { ROOT, readJson } from './paths';
import { ThemePackSchema, validateConfigStrict } from './schemas';

export const THEMES_DIR = path.join(ROOT, 'themes');

export function listThemePacks(): ThemePack[] {
  if (!fs.existsSync(THEMES_DIR)) return [];
  const out: ThemePack[] = [];
  for (const name of fs.readdirSync(THEMES_DIR).sort()) {
    const tf = path.join(THEMES_DIR, name, 'theme.json');
    if (!fs.existsSync(tf)) continue;
    const raw = readJson<unknown>(tf);
    const parsed = validateConfigStrict(ThemePackSchema, raw, `themes/${name}/theme.json`);
    out.push(parsed as ThemePack);
  }
  return out;
}

export function loadThemePackById(id = 'vellum-classic'): ThemePack {
  const safeId = id.replace(/[^a-z0-9_-]/gi, '');
  const tf = path.join(THEMES_DIR, safeId, 'theme.json');
  if (!fs.existsSync(tf)) {
    const available = listThemePacks().map((t) => t.id).join(', ') || '(none)';
    throw new Error(`Unknown theme pack '${id}'. Available themes: ${available}`);
  }
  return validateConfigStrict(ThemePackSchema, readJson<unknown>(tf), `themes/${safeId}/theme.json`) as ThemePack;
}

export function tryLoadThemePackById(id?: string): ThemePack | null {
  if (!id) return null;
  try {
    return loadThemePackById(id);
  } catch {
    return null;
  }
}
