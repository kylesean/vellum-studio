/**
 * Shared path, slug and argument validation for the Vellum CLI.
 *
 * Every path that is derived from user input (JSON manifests, CLI flags, MCP
 * tool arguments) must go through `publicPath()` / `episodePath()` so that an
 * absolute path or a `..` segment can never escape the intended root.
 */
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(__dirname, '..', '..');

export const PUBLIC_DIR = path.join(ROOT, 'public');
export const EPISODES_DIR = path.join(ROOT, 'episodes');
export const OUTPUTS_DIR = path.join(ROOT, 'outputs');

/** Resolve `target` inside `base`, refusing absolute paths and `..` escapes. */
export function resolveInside(base: string, target: string, label = 'path'): string {
  if (typeof target !== 'string' || target.trim() === '') {
    throw new Error(`${label} must be a non-empty relative path`);
  }
  if (path.isAbsolute(target)) {
    throw new Error(`${label} must be relative, got absolute path '${target}'`);
  }
  const resolved = path.resolve(base, target);
  const rel = path.relative(base, resolved);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`${label} escapes its root: '${target}'`);
  }
  return resolved;
}

/** Resolve a `public/...` relative asset path safely. */
export function publicPath(target: string, label = 'asset target'): string {
  return resolveInside(PUBLIC_DIR, target, label);
}

/** Resolve a file inside `episodes/<slug>/`. */
export function episodePath(slug: string, ...segments: string[]): string {
  return path.join(EPISODES_DIR, safeSlug(slug), ...segments);
}

/**
 * Internal resolver for already-trusted slugs (audit probes, `_`-prefixed
 * scratch dirs). Still refuses traversal, but does not enforce the public
 * slug charset.
 */
export function episodeDir(slug: string): string {
  return resolveInside(EPISODES_DIR, slug, 'episode slug');
}

/** Resolve a file inside `outputs/<slug>/`. */
export function outputPath(slug: string, ...segments: string[]): string {
  return path.join(OUTPUTS_DIR, safeSlug(slug), ...segments);
}

export function pascalCase(slug: string): string {
  return slug
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('');
}

export function safeSlug(slug: string): string {
  if (!/^[a-z0-9][a-z0-9_]{0,48}$/.test(slug)) {
    throw new Error(`Invalid episode slug '${slug}' (use lowercase a-z, 0-9, _)`);
  }
  return slug;
}

export const BEAT_ID_RE = /^[a-z0-9][a-z0-9_]{0,39}$/;

export function safeBeatId(id: string): string {
  if (!BEAT_ID_RE.test(id)) {
    throw new Error(`Invalid beat id '${id}' (expected ^[a-z0-9][a-z0-9_]{0,39}$)`);
  }
  return id;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** Require https:// (or local loopback http://) for TTS/ASR gateways to prevent SSRF & key leakage. */
export function validateApiBaseUrl(rawUrl: string, label = 'baseUrl'): string {
  const cleaned = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!cleaned) throw new Error(`Invalid ${label}: URL must not be empty`);
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new Error(`Invalid ${label} '${rawUrl}': malformed URL`);
  }
  if (!parsed.hostname || parsed.username || parsed.password) {
    throw new Error(`Invalid ${label} '${rawUrl}': missing host or forbidden credentials in URL`);
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol === 'https:') return cleaned;
  if (parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(host)) return cleaned;
  throw new Error(
    `Invalid ${label} '${rawUrl}': only https:// or local loopback http:// (localhost/127.0.0.1/::1) is allowed`,
  );
}

/** Deterministic half-up frame rounding matching Python `_safety.round_frame()`. */
export function roundFrame(seconds: number, fps: number): number {
  return Math.floor(seconds * fps + 0.5);
}

/**
 * Env vars stripped before spawning Remotion/Chromium, `tsc`, and any other
 * subprocess that has no business holding credentials.
 *
 * Matched by PATTERN, not an explicit list: an allow-list silently leaked every
 * provider added after it was written (`FISH_AUDIO_API_KEY`, `FAL_KEY`,
 * `KLING_API_KEY`, … were all reaching the browser subprocess). A suffix match
 * keeps new providers safe by default.
 */
const SECRET_ENV_PATTERNS: readonly RegExp[] = [
  /_API_KEY$/,
  /^OPENAI_API_KEY$/,
  /^OPENAI_BASE_URL$/,
  /^GEMINI_API_KEY$/,
  /^GOOGLE_API_KEY$/,
  /^GROQ_API_KEY$/,
  /^FAL_KEY$/,
  /^KLING_API_KEY$/,
  /^ARK_API_KEY$/,
  /^SEEDANCE_API_KEY$/,
  /^ANTHROPIC_API_KEY$/,
  /_TOKEN$/,
  /_SECRET$/,
  /^FISH_AUDIO_REFERENCE_ID$/,
];

function isSecretEnvKey(key: string): boolean {
  return SECRET_ENV_PATTERNS.some((re) => re.test(key));
}

/** Cross-platform pnpm executable name (`pnpm.cmd` on Windows, `pnpm` on POSIX). */
export function pnpmBin(platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
}

/** Return a copy of process.env with API keys removed (for Remotion / Chromium / tsc subprocesses). */
export function scrubbedEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) {
    if (!isSecretEnvKey(k)) out[k] = v;
  }
  return out;
}

const CROP_RE = /^\d{1,5}:\d{1,5}:\d{1,5}:\d{1,5}$/;

/**
 * ffmpeg crop expressions are a full filtergraph injection surface when
 * interpolated verbatim (`crop=iw:ih:0:0,drawtext=textfile=/etc/passwd`).
 * Only accept the literal `W:H:X:Y` integer form.
 */
export function assertCrop(crop: string): string {
  if (!CROP_RE.test(crop)) {
    throw new Error(`Invalid --crop '${crop}'. Expected W:H:X:Y with integers only, e.g. 1080:1920:0:0`);
  }
  return crop;
}

/** Parse a finite number from a CLI flag, rejecting NaN/Infinity. */
export function parseFiniteNumber(raw: string | undefined, label: string, fallback?: number): number {
  if (raw === undefined || raw === '') {
    if (fallback !== undefined) return fallback;
    throw new Error(`Missing numeric value for ${label}`);
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    throw new Error(`Invalid numeric value for ${label}: '${raw}'`);
  }
  return n;
}

/** Atomically replace `filePath` with `content` (write temp + rename). */
export function writeFileAtomic(filePath: string, content: string | Buffer): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(filePath)}.${process.pid}.tmp`);
  try {
    fs.writeFileSync(tmp, content);
    fs.renameSync(tmp, filePath);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

/** Write only when the bytes changed — keeps Remotion's watcher quiet. */
export function writeFileIfChanged(filePath: string, content: string): boolean {
  try {
    if (fs.readFileSync(filePath, 'utf-8') === content) return false;
  } catch {
    /* missing file — fall through to write */
  }
  writeFileAtomic(filePath, content);
  return true;
}

/** Read + JSON.parse with a readable error that names the offending file. */
export function readJson<T = unknown>(filePath: string): T {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf-8');
  } catch {
    throw new Error(`Cannot read ${path.relative(ROOT, filePath)}`);
  }
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    throw new Error(
      `Invalid JSON in ${path.relative(ROOT, filePath)}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
