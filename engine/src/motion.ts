import { Easing, interpolate, spring } from 'remotion';
import { VELLUM_FPS } from './theme';

/** seconds → frames (defaults to 60fps editorial master clock, half-up matching Python compiler). */
export const sec = (s: number, fps = VELLUM_FPS): number => Math.floor(s * fps + 0.5);

export type Key = [frame: number, value: number];

export const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Studio easing curves — never use raw linear motion for visual transitions. */
export const easeOutCubic = (t: number): number => {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
};

export const easeOutExpo = (t: number): number => {
  const x = clamp01(t);
  return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
};

export const easeInOutCubic = (t: number): number => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

export const easeOutBack = (t: number): number => {
  const x = clamp01(t);
  const c1 = 1.45;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

const EASE = Easing.bezier(0.22, 1, 0.36, 1);

/** Keyframed scalar track (smooth editorial bezier per segment, clamped). */
export const kf = (f: number, keys: Key[], easing: (t: number) => number = EASE): number => {
  if (keys.length === 1) return keys[0][1];
  return interpolate(
    f,
    keys.map((k) => k[0]),
    keys.map((k) => k[1]),
    { easing, extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
  );
};

export const SPRING = {
  /** Smooth editorial settle — zero jitter, organic deceleration. */
  editorial: { damping: 24, stiffness: 170, mass: 0.9 },
  /** Crisp letter/card snap with tiny tactile life. */
  snappy: { damping: 18, stiffness: 220, mass: 0.8 },
  /** Soft deliberate motion for large cards & maps. */
  gentle: { damping: 26, stiffness: 110, mass: 1.0 },
  /** Expressive bounce for periods, pins, and chalk puffs. */
  bounce: { damping: 13, stiffness: 210, mass: 0.85 },
} as const;

export const springAt = (
  f: number,
  start: number,
  config: { damping?: number; stiffness?: number; mass?: number } = SPRING.editorial,
  durationInFrames?: number,
  fps = VELLUM_FPS,
): number =>
  f < start
    ? 0
    : spring({
        frame: f - start,
        fps,
        config: { ...SPRING.editorial, ...config },
        durationInFrames,
      });

/** Raw linear 0→1 progress (use strictly for continuous phase clocks, never UI/text motion). */
export const linearRamp = (f: number, a: number, b: number): number =>
  clamp01((f - a) / Math.max(1, b - a));

/** Smooth cubic-eased 0→1 ramp (default for all visual fades, glides, and trims). */
export const ramp = (f: number, a: number, b: number): number =>
  easeInOutCubic(linearRamp(f, a, b));

/** Custom-eased 0→1 progress between frames a and b. */
export const eased = (
  f: number,
  a: number,
  b: number,
  fn: (t: number) => number = easeOutCubic,
): number => fn(linearRamp(f, a, b));

/** Deterministic hash noise in [0,1). */
export const hash = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export interface WordTimestamp {
  w: string;
  s: number;
  e: number;
  f60: number;
}

const normalizeToken = (raw: string): string =>
  raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/**
 * Audio-First hook: look up the exact 60fps frame of a spoken word from `words.json`.
 * Normalizes Unicode diacritics (e.g. śarkarā -> sarkara), strips punctuation,
 * prefers exact whole-word matches, and only falls back to prefix matching for words >= 4 chars.
 */
export const atWord = (
  words: readonly WordTimestamp[],
  needle: string,
  occurrence = 1,
  fallbackFrame = 0,
): number => {
  const clean = normalizeToken(needle);
  if (!clean) return fallbackFrame;

  // Pass 1: exact normalized whole-word match (prevents 'an' from matching 'and')
  let seen = 0;
  for (const item of words) {
    const w = normalizeToken(item.w);
    if (!w) continue;
    if (w === clean) {
      seen += 1;
      if (seen === occurrence) return item.f60;
    }
  }

  // Pass 2: prefix fallback only for stems >= 4 chars (handles plurals/inflections like vote/votes)
  if (clean.length >= 4) {
    seen = 0;
    for (const item of words) {
      const w = normalizeToken(item.w);
      if (!w) continue;
      if (w.startsWith(clean)) {
        seen += 1;
        if (seen === occurrence) return item.f60;
      }
    }
  }

  return fallbackFrame;
};
