/**
 * Verify final loudness and true-peak compliance via ffmpeg EBU R128 loudnorm.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

export interface BroadcastMetrics {
  inputI: number;
  inputTp: number;
  inputLra: number;
  inputThresh?: number;
  targetOffset?: number;
}

/**
 * Single source of truth for streaming master loudness targets.
 * Encoding applies 0.3 dB true-peak headroom (`encodeTp = -1.8 dBTP`) before lossy
 * AAC encoding so inter-sample peaks never exceed the `-1.5 dBTP` verification ceiling.
 */
export const BROADCAST = {
  targetI: -14,
  /** Ceiling used when verifying published masters. */
  truePeak: -1.5,
  /** Pre-AAC encoder true-peak headroom so AAC inter-sample overshoot stays <= -1.5 dBTP. */
  encodeTruePeak: -1.8,
  toleranceI: 0.3,
} as const;

export function loudnormFilter(targetI: number = BROADCAST.targetI, tp: number = BROADCAST.truePeak): string {
  return `loudnorm=I=${targetI}:TP=${tp}:LRA=11,alimiter=limit=${tp}dB:level=false`;
}

/** Build a precision 2-pass linear loudnorm filter from Pass-1 measurements. */
export function twoPassLoudnormFilter(
  measured: BroadcastMetrics,
  targetI: number = BROADCAST.targetI,
  encodeTp: number = BROADCAST.encodeTruePeak,
): string {
  if (
    Number.isFinite(measured.inputI) &&
    Number.isFinite(measured.inputTp) &&
    Number.isFinite(measured.inputLra) &&
    measured.inputThresh !== undefined &&
    Number.isFinite(measured.inputThresh) &&
    measured.targetOffset !== undefined &&
    Number.isFinite(measured.targetOffset)
  ) {
    return (
      `loudnorm=I=${targetI}:TP=${encodeTp}:LRA=11:` +
      `measured_I=${measured.inputI.toFixed(2)}:measured_TP=${measured.inputTp.toFixed(2)}:` +
      `measured_LRA=${measured.inputLra.toFixed(2)}:measured_thresh=${measured.inputThresh.toFixed(2)}:` +
      `offset=${measured.targetOffset.toFixed(2)}:linear=true,` +
      `alimiter=limit=${encodeTp}dB:level=false`
    );
  }
  return loudnormFilter(targetI, encodeTp);
}

export interface BroadcastResult {
  ok: boolean;
  values: BroadcastMetrics;
}

export function verifyBroadcastFile(
  filePath: string,
  opts: { targetI?: number; maxTruePeak?: number; toleranceI?: number } = {},
): BroadcastResult {
  const targetI = opts.targetI ?? BROADCAST.targetI;
  const maxTruePeak = opts.maxTruePeak ?? BROADCAST.truePeak;
  const toleranceI = opts.toleranceI ?? BROADCAST.toleranceI;

  if (!fs.existsSync(filePath)) {
    throw new Error(`Cannot verify loudness: file not found (${filePath})`);
  }

  const proc = spawnSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-nostats',
      '-i',
      filePath,
      '-map',
      '0:a:0',
      '-af',
      `loudnorm=I=${targetI}:TP=${maxTruePeak}:LRA=11:print_format=json`,
      '-f',
      'null',
      '-',
    ],
    { encoding: 'utf-8' },
  );

  // spawnSync reports a missing binary as status===null + `error`, not as stderr.
  if (proc.error) {
    throw new Error(`ffmpeg could not be executed: ${proc.error.message}`);
  }
  const text = proc.stderr || '';
  if (proc.status !== 0 && !text.includes('input_i')) {
    throw new Error(`ffmpeg loudnorm failed (exit ${proc.status}): ${text.trim().slice(-400)}`);
  }

  const start = text.lastIndexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error(`Could not parse loudnorm JSON output for ${filePath}`);
  }

  const payload = JSON.parse(text.slice(start, end + 1)) as Record<string, string>;
  const values: BroadcastMetrics = {
    inputI: Number(payload.input_i),
    inputTp: Number(payload.input_tp),
    inputLra: Number(payload.input_lra),
    inputThresh: payload.input_thresh !== undefined ? Number(payload.input_thresh) : undefined,
    targetOffset: payload.target_offset !== undefined ? Number(payload.target_offset) : undefined,
  };

  const ok = Math.abs(values.inputI - targetI) <= toleranceI && values.inputTp <= maxTruePeak;

  return { ok, values };
}
