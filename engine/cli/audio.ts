/**
 * Pure TypeScript Zero-Python Audio Compiler for Vellum Studio.
 *
 * Handles lightweight / cloud / local-recording audio pipelines with ZERO Python dependency:
 *   - TTS providers: `openai` (OpenAI or any compatible Kokoro/Fish/CosyVoice gateway), `local` (human recordings)
 *   - ASR providers: `openai-whisper`, `groq`, `external` (words.external.json), `none` (proportional spacing)
 *   - Foley SFX    : pre-baked `public/shared/sfx/*.wav` (8 core sounds) + custom per-episode `sfx[].file`
 *
 * When `tts.provider === 'edge'` or `asr.provider === 'faster-whisper'`, `bin/vellum.ts`
 * automatically delegates to `engine/python/build_audio.py`.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ROOT,
  episodePath,
  publicPath,
  resolveInside,
  roundFrame,
  safeBeatId,
  validateApiBaseUrl,
} from './paths';
import { AudioConfigSchema, validateConfigStrict } from './schemas';

const LOCAL_AUDIO_EXTS = ['.wav', '.mp3', '.m4a', '.flac', '.ogg'];
const CORE_SFX_KINDS = new Set([
  'whoosh',
  'tick',
  'pop',
  'drop',
  'quill',
  'card',
  'sparkle',
  'chime',
  'snap',
  'mend',
  'stamp',
  'page',
  'scribble',
  'brass',
  'curtain',
]);

function resolveEpOrRootFile(epDir: string, rawPath: string, label: string): string {
  const epCand = resolveInside(epDir, rawPath, label);
  if (fs.existsSync(epCand)) return epCand;
  const rootCand = resolveInside(ROOT, rawPath, label);
  if (fs.existsSync(rootCand)) return rootCand;
  return epCand;
}

export interface AudioConfig {
  id: string;
  fps?: number;
  language?: string;
  voice?: string;
  voiceRate?: string;
  tailSec?: number;
  tts?: {
    provider?: string;
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    voice?: string;
    speed?: number;
    dir?: string;
  };
  asr?: {
    provider?: string;
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    language?: string;
    file?: string;
  };
  beats: Array<{
    id?: string;
    pauseBefore?: number;
    en: string;
    zh?: string;
    subEn?: string;
    voice?: string;
    speed?: number;
    model?: string;
    language?: string;
    audioFile?: string;
    cues?: Array<{ en: string; zh: string }>;
  }>;
  sfx?: Array<{
    kind?: string;
    file?: string;
    atSec?: number;
    beatId?: string;
    anchor?: 'start' | 'end';
    offsetSec?: number;
    gain?: number;
  }>;
}

export function resolveAudioProviders(cfg: AudioConfig): { tts: string; asr: string } {
  const tts = String(cfg.tts?.provider ?? process.env.VELLUM_TTS_PROVIDER ?? 'edge')
    .trim()
    .toLowerCase();
  const asr = String(cfg.asr?.provider ?? process.env.VELLUM_ASR_PROVIDER ?? 'faster-whisper')
    .trim()
    .toLowerCase();
  return { tts, asr };
}

export function canRunAudioInPureTS(cfg: AudioConfig): boolean {
  const { tts, asr } = resolveAudioProviders(cfg);
  const tsTts = tts === 'openai' || tts === 'openai-compatible' || tts === 'local';
  const tsAsr =
    asr === 'openai-whisper' ||
    asr === 'openai' ||
    asr === 'groq' ||
    asr === 'external' ||
    asr === 'none' ||
    asr === 'proportional';
  return tsTts && tsAsr;
}

function runFfmpeg(args: string[]): void {
  const res = spawnSync('ffmpeg', args, { encoding: 'utf-8' });
  if (res.status !== 0) {
    throw new Error(`ffmpeg failed: ${(res.stderr || res.error?.message || '').trim()}`);
  }
}

function probeDuration(filePath: string): number {
  const res = spawnSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', filePath],
    { encoding: 'utf-8' },
  );
  if (res.status !== 0) throw new Error(`ffprobe failed for ${filePath}`);
  return Number(res.stdout.trim());
}

export function alignBeatProportional(text: string, t0: number, dur: number, fps: number) {
  const tokens = text
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!tokens.length) return [];
  const weights = tokens.map((tok) => Math.max(2, tok.replace(/[^\w\u4e00-\u9fff]/g, '').length));
  const totalW = weights.reduce((a, b) => a + b, 0);
  const out: Array<{ w: string; s: number; e: number; f60: number }> = [];
  let acc = 0;
  for (let i = 0; i < tokens.length; i++) {
    const ws = Number((t0 + (acc / totalW) * dur).toFixed(3));
    acc += weights[i];
    const we = Number((t0 + (acc / totalW) * dur).toFixed(3));
    out.push({ w: tokens[i], s: ws, e: we, f60: roundFrame(ws, fps) });
  }
  return out;
}

function resolveOpenAITTSBaseUrl(cfg: AudioConfig): string {
  return validateApiBaseUrl(
    String(
      cfg.tts?.baseUrl || process.env.VELLUM_TTS_BASE_URL || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
    ),
    'tts.baseUrl',
  );
}

async function synthOpenAITTS(
  text: string,
  beat: AudioConfig['beats'][number],
  cfg: AudioConfig,
  outFile: string,
): Promise<void> {
  const baseUrl = resolveOpenAITTSBaseUrl(cfg);
  const apiKey = String(cfg.tts?.apiKey || process.env.VELLUM_TTS_API_KEY || process.env.OPENAI_API_KEY || '');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const resp = await fetch(`${baseUrl}/audio/speech`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: beat.model ?? cfg.tts?.model ?? process.env.VELLUM_TTS_MODEL ?? 'tts-1',
      input: text,
      voice: beat.voice ?? cfg.tts?.voice ?? cfg.voice ?? 'alloy',
      speed: beat.speed ?? cfg.tts?.speed ?? 1.0,
      response_format: 'mp3',
    }),
  });
  if (!resp.ok) {
    throw new Error(`OpenAI-compatible TTS failed (${resp.status}): ${(await resp.text()).slice(0, 300)}`);
  }
  fs.writeFileSync(outFile, Buffer.from(await resp.arrayBuffer()));
}

function resolveLocalBeatAudio(
  epDir: string,
  beat: AudioConfig['beats'][number],
  beatId: string,
  customDir?: string,
): string {
  if (beat.audioFile) {
    const cand = resolveEpOrRootFile(epDir, beat.audioFile, 'beat audioFile');
    if (!fs.existsSync(cand)) throw new Error(`Local beat audioFile not found: ${beat.audioFile}`);
    return cand;
  }
  const cleanId = safeBeatId(beatId);
  const dir = customDir ? resolveInside(epDir, customDir, 'tts.dir') : path.join(epDir, 'raw_audio');
  for (const ext of LOCAL_AUDIO_EXTS) {
    const cand = resolveInside(dir, `${cleanId}${ext}`, 'local beat audio');
    if (fs.existsSync(cand)) return cand;
  }
  throw new Error(`Local TTS expected recording at ${path.relative(ROOT, dir)}/${cleanId}{.wav,.mp3,.m4a,.flac,.ogg}`);
}

async function alignOpenAIWhisper(
  wav16k: string,
  beat: AudioConfig['beats'][number],
  cfg: AudioConfig,
  asrName: string,
  t0: number,
  dur: number,
  fps: number,
) {
  const isGroq = asrName === 'groq';
  const baseUrl = validateApiBaseUrl(
    String(
      cfg.asr?.baseUrl ||
        process.env.VELLUM_ASR_BASE_URL ||
        process.env.OPENAI_BASE_URL ||
        (isGroq ? 'https://api.groq.com/openai/v1' : 'https://api.openai.com/v1'),
    ),
    'asr.baseUrl',
  );
  const apiKey = String(
    cfg.asr?.apiKey ||
      process.env.VELLUM_ASR_API_KEY ||
      (isGroq ? process.env.GROQ_API_KEY : process.env.OPENAI_API_KEY) ||
      '',
  );
  const model = String(
    cfg.asr?.model || process.env.VELLUM_ASR_MODEL || (isGroq ? 'whisper-large-v3-turbo' : 'whisper-1'),
  );
  const lang = beat.language ?? cfg.asr?.language ?? cfg.language ?? 'en';

  const form = new FormData();
  form.append('model', model);
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  if (lang && lang !== 'auto') form.append('language', lang);
  form.append('file', new Blob([fs.readFileSync(wav16k)], { type: 'audio/wav' }), path.basename(wav16k));

  const headers: Record<string, string> = {};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  let resp: Response;
  try {
    resp = await fetch(`${baseUrl}/audio/transcriptions`, { method: 'POST', headers, body: form });
  } catch (err) {
    console.warn(
      `[vellum-audio:ts] ASR network error for beat '${beat.id ?? '?'}' (${err instanceof Error ? err.message : String(err)}) — falling back to proportional alignment`,
    );
    return alignBeatProportional(beat.en, t0, dur, fps);
  }

  if (!resp.ok) {
    const body = (await resp.text()).slice(0, 300);
    if (resp.status === 429 || resp.status >= 500) {
      console.warn(
        `[vellum-audio:ts] ASR HTTP ${resp.status} for beat '${beat.id ?? '?'}' — falling back to proportional alignment`,
      );
      return alignBeatProportional(beat.en, t0, dur, fps);
    }
    throw new Error(`OpenAI-compatible ASR failed (${resp.status}): ${body}`);
  }
  const payload = (await resp.json()) as { words?: Array<{ word?: string; start?: number; end?: number }> };
  if (!payload.words?.length) return alignBeatProportional(beat.en, t0, dur, fps);
  const tEnd = t0 + dur;
  const out: Array<{ w: string; s: number; e: number; f60: number }> = [];
  for (const w of payload.words) {
    const tok = String(w.word ?? '').trim();
    if (!tok) continue;
    const ws = Number(Math.min(tEnd, Math.max(t0, t0 + Number(w.start ?? 0))).toFixed(3));
    const we = Number(Math.min(tEnd, Math.max(ws, t0 + Number(w.end ?? ws - t0))).toFixed(3));
    out.push({ w: tok, s: ws, e: we, f60: roundFrame(ws, fps) });
  }
  return out.length ? out : alignBeatProportional(beat.en, t0, dur, fps);
}

export async function compileAudioTS(slug: string, force = false): Promise<void> {
  const epDir = episodePath(slug);
  const cfgPath = path.join(epDir, 'audio.json');
  const rawCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as unknown;
  const cfg = validateConfigStrict(AudioConfigSchema, rawCfg, 'audio.json') as AudioConfig;
  if (cfg.id !== slug) {
    throw new Error(`audio.json id '${cfg.id}' does not match episode slug '${slug}'`);
  }
  const { tts, asr } = resolveAudioProviders(cfg);
  const fps = Number(cfg.fps ?? 60);
  const tailSec = Number(cfg.tailSec ?? 1.6);

  const audioRel = `episodes/${slug}/audio/soundtrack.mp3`;
  const outMp3 = publicPath(audioRel, 'soundtrack output');
  fs.mkdirSync(path.dirname(outMp3), { recursive: true });
  const outTs = path.join(epDir, 'timing.generated.ts');
  const sigFile = path.join(path.dirname(outMp3), '.audio_ts_sig');

  const ttsModel = cfg.tts?.model ?? process.env.VELLUM_TTS_MODEL ?? 'tts-1';
  const ttsBaseUrl = tts === 'local' ? '' : resolveOpenAITTSBaseUrl(cfg);
  const sig = crypto
    .createHash('sha256')
    .update(JSON.stringify({ cfg, tts, ttsModel, ttsBaseUrl, asr, runner: 'ts' }))
    .digest('hex')
    .slice(0, 16);

  if (
    !force &&
    fs.existsSync(outMp3) &&
    fs.existsSync(outTs) &&
    fs.existsSync(sigFile) &&
    fs.readFileSync(sigFile, 'utf-8').trim() === sig
  ) {
    console.log(`[vellum-audio:ts] up-to-date (${slug}, tts=${tts}, asr=${asr}, sig=${sig})`);
    return;
  }

  let externalWords: Record<string, Array<{ w?: string; word?: string; s?: number; start?: number; e?: number; end?: number }>> | null = null;
  if (asr === 'external') {
    const rel = cfg.asr?.file || 'words.external.json';
    const extPath = resolveInside(epDir, rel, 'asr.file');
    if (!fs.existsSync(extPath)) throw new Error(`External ASR timestamps file not found: ${extPath}`);
    externalWords = JSON.parse(fs.readFileSync(extPath, 'utf-8'));
  }

  const cacheDir = path.join(ROOT, '.cache/tts');
  fs.mkdirSync(cacheDir, { recursive: true });
  console.log(`[vellum-audio:ts] building ${fps}fps timeline for '${slug}' (${cfg.beats.length} beats, tts=${tts}, asr=${asr}, zero-python)`);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vellum_audio_'));
  try {
    let cur = 0;
    const clips: Array<{ t0: number; wav: string }> = [];
    const beatRecords: Array<{ id: string; start: number; end: number; f0: number; f1: number; en: string; zh: string }> = [];
    const allWords: Array<{ w: string; s: number; e: number; f60: number }> = [];
    const subtitles: Array<{ inSec: number; outSec: number; en: string; zh: string }> = [];

    for (let i = 0; i < cfg.beats.length; i++) {
      const idx = i + 1;
      const b = cfg.beats[i];
      const bid = safeBeatId(b.id || `b${String(idx).padStart(2, '0')}`);
      const text = b.en.trim();
      const wavCopy = path.join(tmpDir, `beat_${String(idx).padStart(2, '0')}.wav`);

      if (tts === 'local') {
        const srcAudio = resolveLocalBeatAudio(epDir, b, bid, cfg.tts?.dir);
        runFfmpeg([
          '-y', '-v', 'error', '-i', srcAudio,
          '-af', 'silenceremove=start_periods=1:start_threshold=-42dB:stop_periods=-1:stop_duration=0.14:stop_threshold=-42dB',
          '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', wavCopy,
        ]);
      } else {
        const key = crypto
          .createHash('sha256')
          .update(
            JSON.stringify({
              tts,
              model: b.model ?? ttsModel,
              baseUrl: ttsBaseUrl,
              voice: b.voice ?? cfg.tts?.voice ?? cfg.voice ?? 'alloy',
              speed: b.speed ?? cfg.tts?.speed ?? 1,
              text,
            }),
          )
          .digest('hex')
          .slice(0, 20);
        const cached = path.join(cacheDir, `${key}.wav`);
        if (force || !fs.existsSync(cached)) {
          const raw = path.join(tmpDir, `raw_${idx}.mp3`);
          await synthOpenAITTS(text, b, cfg, raw);
          runFfmpeg([
            '-y', '-v', 'error', '-i', raw,
            '-af', 'silenceremove=start_periods=1:start_threshold=-42dB:stop_periods=-1:stop_duration=0.14:stop_threshold=-42dB',
            '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', cached,
          ]);
        }
        fs.copyFileSync(cached, wavCopy);
      }

      const dur = probeDuration(wavCopy);
      const pause = Number(b.pauseBefore ?? (idx === 1 ? 0.12 : 0.34));
      if (pause > 1.25) throw new Error(`beat ${idx} pauseBefore=${pause}s > 1.25s (avoid dead air)`);
      const t0 = idx === 1 ? pause : cur + pause;
      const t1 = t0 + dur;

      let bWords: Array<{ w: string; s: number; e: number; f60: number }>;
      if (asr === 'none' || asr === 'proportional') {
        bWords = alignBeatProportional(text, t0, dur, fps);
      } else if (asr === 'external' && externalWords) {
        const rawList = externalWords[bid];
        const clipped = rawList
          ? rawList
              .map((item) => {
                const tok = String(item.w ?? item.word ?? '').trim();
                const ws = Number(Math.min(t1, Math.max(t0, t0 + Number(item.s ?? item.start ?? 0))).toFixed(3));
                const we = Number(Math.min(t1, Math.max(ws, t0 + Number(item.e ?? item.end ?? ws - t0))).toFixed(3));
                return { w: tok, s: ws, e: we, f60: roundFrame(ws, fps) };
              })
              .filter((x) => x.w.length > 0)
          : [];
        bWords = clipped.length ? clipped : alignBeatProportional(text, t0, dur, fps);
      } else {
        const w16 = path.join(tmpDir, `w16_${idx}.wav`);
        runFfmpeg(['-y', '-v', 'error', '-i', wavCopy, '-ar', '16000', '-ac', '1', w16]);
        bWords = await alignOpenAIWhisper(w16, { ...b, id: bid }, cfg, asr, t0, dur, fps);
      }
      allWords.push(...bWords);

      const f0 = roundFrame(t0, fps);
      const f1 = roundFrame(t1, fps);
      clips.push({ t0, wav: wavCopy });
      beatRecords.push({ id: bid, start: Number(t0.toFixed(3)), end: Number(t1.toFixed(3)), f0, f1, en: text, zh: b.zh ?? '' });

      if (b.cues?.length) {
        const span = dur / b.cues.length;
        b.cues.forEach((c, ci) => {
          subtitles.push({
            inSec: Number((t0 + ci * span).toFixed(2)),
            outSec: Number((t0 + (ci + 1) * span + (ci === b.cues!.length - 1 ? 0.12 : 0)).toFixed(2)),
            en: c.en,
            zh: c.zh,
          });
        });
      } else {
        subtitles.push({
          inSec: Number(t0.toFixed(2)),
          outSec: Number((t1 + 0.14).toFixed(2)),
          en: b.subEn ?? text,
          zh: b.zh ?? '',
        });
      }
      cur = t1;
    }

    // Prevent overlap when pauseBefore < 0.14s by clamping prior cue tail to next cue's start
    for (let i = 0; i < subtitles.length - 1; i++) {
      if (subtitles[i].outSec > subtitles[i + 1].inSec) {
        subtitles[i].outSec = subtitles[i + 1].inSec;
      }
    }

    const totalSec = Number((cur + tailSec).toFixed(2));
    const totalFrames = roundFrame(totalSec, fps);

    // Resolve Core Foley WAVs from public/shared/sfx/ or custom sfx[].file
    const beatById = new Map(beatRecords.map((b) => [b.id, b]));
    const sfxClips: Array<{ t0: number; wav: string; gain: number }> = [];
    for (const sdef of cfg.sfx ?? []) {
      let wavPath: string;
      if (sdef.file) {
        wavPath = resolveEpOrRootFile(epDir, sdef.file, 'sfx.file');
      } else {
        const kind = sdef.kind || 'tick';
        if (!CORE_SFX_KINDS.has(kind)) {
          throw new Error(`Unknown SFX kind '${kind}' (expected one of: ${[...CORE_SFX_KINDS].sort().join(', ')})`);
        }
        wavPath = path.join(ROOT, 'public/shared/sfx', `${kind}.wav`);
      }
      if (!fs.existsSync(wavPath)) throw new Error(`SFX audio file not found: ${wavPath}`);
      let st: number;
      if (sdef.atSec !== undefined) {
        st = Number(sdef.atSec);
      } else if (sdef.beatId) {
        if (!beatById.has(sdef.beatId)) {
          throw new Error(`SFX references unknown beatId '${sdef.beatId}'`);
        }
        const br = beatById.get(sdef.beatId)!;
        const baseT = sdef.anchor === 'end' ? br.end : br.start;
        st = Math.max(0, baseT + Number(sdef.offsetSec ?? 0));
      } else {
        throw new Error('SFX entry must specify either atSec or beatId');
      }
      sfxClips.push({ t0: st, wav: wavPath, gain: Number(sdef.gain ?? 1.0) });
    }

    const ffArgs: string[] = [
      '-y', '-v', 'error', '-f', 'lavfi', '-t', totalSec.toFixed(2), '-i', 'anullsrc=r=48000:cl=stereo',
    ];
    const fc: string[] = [];
    const mixIns: string[] = ['[0:a]'];
    let inIdx = 1;
    for (const c of clips) {
      ffArgs.push('-i', c.wav);
      const dms = Math.round(c.t0 * 1000);
      fc.push(`[${inIdx}:a]adelay=${dms}|${dms}[v${inIdx}]`);
      mixIns.push(`[v${inIdx}]`);
      inIdx++;
    }
    for (const s of sfxClips) {
      ffArgs.push('-i', s.wav);
      const dms = Math.round(s.t0 * 1000);
      fc.push(`[${inIdx}:a]aformat=channel_layouts=stereo,volume=${s.gain.toFixed(3)},adelay=${dms}|${dms}[s${inIdx}]`);
      mixIns.push(`[s${inIdx}]`);
      inIdx++;
    }
    fc.push(
      `${mixIns.join('')}amix=inputs=${mixIns.length}:duration=first:normalize=0,` +
        `loudnorm=I=-14.0:TP=-1.5:LRA=11,alimiter=limit=-1.5dB:level=false[out]`,
    );
    ffArgs.push('-filter_complex', fc.join(';'), '-map', '[out]', '-ar', '48000', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '192k', outMp3);
    runFfmpeg(ffArgs);

    const tsSrc = `/* AUTO-GENERATED by engine/cli/audio.ts — do not hand-edit. */
import type { WordTimestamp } from '../../engine/src/motion';
import type { DualSubtitleCue } from '../../engine/src/kit';

export const FPS = ${fps} as const;
export const TOTAL_SECONDS = ${totalSec} as const;
export const TOTAL_FRAMES = ${totalFrames} as const;
export const AUDIO_FILE = ${JSON.stringify(audioRel)} as const;

export const BEATS = ${JSON.stringify(beatRecords, null, 2)} as const;

export const WORDS: readonly WordTimestamp[] = ${JSON.stringify(allWords, null, 2)};

export const SUBTITLES: readonly DualSubtitleCue[] = ${JSON.stringify(subtitles, null, 2)};
`;
    fs.writeFileSync(outTs, tsSrc, 'utf-8');
    fs.writeFileSync(sigFile, sig, 'utf-8');
    console.log(`[vellum-audio:ts] emitted ${path.relative(ROOT, outTs)} (${totalSec.toFixed(2)}s = ${totalFrames} frames @${fps}fps)`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
