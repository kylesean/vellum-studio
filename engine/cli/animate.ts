/**
 * Pluggable Locked-Camera 2D Image-to-Video (I2V) Compiler for Vellum Studio (`pnpm vellum animate <slug>`).
 *
 * Animates declared `video_scene` (full-bleed looping plate) and `video_sprite` (white-bg
 * transparent VP9 .webm sprite) entries in `episodes/<slug>/assets.json` using each entry's
 * static `baseFrame` image, then hands the resulting `.mp4` directly to `process_assets.py`
 * for lossless H.264 / per-frame alpha VP9 matting into `<AnimatedPlate>`.
 *
 * Supported providers (`VELLUM_VIDEO_PROVIDER` or `assets.json -> video.provider` or `--provider`):
 *   - `fal`      : fal.ai I2V models (Kling / Wan2.1 / Hailuo) via `FAL_KEY`
 *   - `kling`    : Kling AI / OpenAI-compatible I2V endpoint via `KLING_API_KEY`
 *   - `seedance` : Volcengine Ark / Seedance I2V API via `ARK_API_KEY` or `SEEDANCE_API_KEY`
 *   - `manual`   : Zero-key copy-paste prompt sheet mode (never fails static fallback episodes)
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, episodeDir, publicPath, readJson, resolveInside, validateApiBaseUrl } from './paths';
import { tryLoadThemePackById } from './themes';

export type VideoProviderName = 'auto' | 'comfyui' | 'fal' | 'kling' | 'seedance' | 'manual';

export const LOCKED_2D_SCENE_PREAMBLE =
  'Static locked tripod camera, strictly flat 2D hand-drawn medieval book illustration animation ' +
  '(ZERO 3D camera motion, ZERO zoom or pan, ZERO lighting shift, preserve crisp espresso-brown #241811 ink outlines and flat vintage fills).';

export const LOCKED_2D_SPRITE_PREAMBLE =
  'Static locked camera on a 100% pure solid white (#FFFFFF) background with ZERO ground shadow and ZERO camera motion, ' +
  'strictly flat 2D hand-drawn dip-pen book illustration looping smoothly in place with crisp dark-brown ink outlines.';

export interface VideoAssetItem {
  id: string;
  kind: 'cutout' | 'svg_cutout' | 'scene' | 'video_scene' | 'video_sprite';
  target: string;
  aspect?: string;
  baseFrame?: string;
  optional?: boolean;
  loop?: boolean;
  fps?: number;
  prompt?: string;
}

export interface VideoManifestSpec {
  id: string;
  theme?: string;
  video?: {
    provider?: VideoProviderName;
    model?: string;
    baseUrl?: string;
    workflowPath?: string;
    durationSec?: number;
    steps?: number;
    dwd?: boolean;
  };
  assets: VideoAssetItem[];
}

export interface AnimateOptions {
  provider?: VideoProviderName;
  only?: string;
  force?: boolean;
  dryRun?: boolean;
}

export interface AnimateSummary {
  slug: string;
  provider: Exclude<VideoProviderName, 'auto'>;
  generated: string[];
  skippedExisting: string[];
  pendingManual: Array<{ id: string; kind: string; baseFrame: string; rawDropPath: string; prompt: string }>;
}

export function resolveVideoProvider(
  requested?: VideoProviderName,
  env: NodeJS.ProcessEnv = process.env,
): Exclude<VideoProviderName, 'auto'> {
  const raw = (requested && requested !== 'auto' ? requested : env.VELLUM_VIDEO_PROVIDER || 'auto').toLowerCase();
  if (raw === 'comfyui' || raw === 'fal' || raw === 'kling' || raw === 'seedance' || raw === 'manual') {
    return raw;
  }
  if (env.COMFYUI_URL) return 'comfyui';
  if (env.FAL_KEY) return 'fal';
  if (env.KLING_API_KEY) return 'kling';
  if (env.ARK_API_KEY || env.SEEDANCE_API_KEY) return 'seedance';
  return 'manual';
}

async function isComfyUIHealthy(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/system_stats`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

function snapH3Frames(seconds: number): number {
  const n = Math.max(5, Math.round(seconds * 24));
  return n + (((5 - (n % 17)) % 17) + 17) % 17;
}

function h3DimensionsForAspect(aspect?: string): [number, number] {
  const a = (aspect || '3:4').trim();
  if (a === '4:3') return [768, 576];
  if (a === '1:1') return [640, 640];
  if (a === '9:16') return [448, 800];
  if (a === '16:9') return [800, 448];
  return [576, 768];
}

export interface ComfyWorkflowVars {
  prompt: string;
  image: string;
  assetId: string;
  width: number;
  height: number;
  length: number;
  steps: number;
  seed: number;
}

/**
 * Recursively hydrate a community ComfyUI API workflow JSON template.
 * Exact string tokens (`"{{WIDTH}}"`, `"{{SEED}}"`, etc.) become typed numbers,
 * while inline occurrences inside longer strings are interpolated cleanly.
 */
export function renderComfyWorkflowTemplate(node: unknown, vars: ComfyWorkflowVars): unknown {
  if (typeof node === 'string') {
    const exactNum: Record<string, number> = {
      '{{WIDTH}}': vars.width,
      '{{HEIGHT}}': vars.height,
      '{{LENGTH}}': vars.length,
      '{{STEPS}}': vars.steps,
      '{{SEED}}': vars.seed,
    };
    if (node in exactNum) return exactNum[node];
    return node
      .replaceAll('{{PROMPT}}', vars.prompt)
      .replaceAll('{{IMAGE}}', vars.image)
      .replaceAll('{{ASSET_ID}}', vars.assetId)
      .replaceAll('{{WIDTH}}', String(vars.width))
      .replaceAll('{{HEIGHT}}', String(vars.height))
      .replaceAll('{{LENGTH}}', String(vars.length))
      .replaceAll('{{STEPS}}', String(vars.steps))
      .replaceAll('{{SEED}}', String(vars.seed));
  }
  if (Array.isArray(node)) {
    return node.map((v) => renderComfyWorkflowTemplate(v, vars));
  }
  if (node && typeof node === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      out[k] = renderComfyWorkflowTemplate(v, vars);
    }
    return out;
  }
  return node;
}

async function generateViaComfyUIH3(
  prompt: string,
  baseFramePath: string,
  item: VideoAssetItem,
  cfg: VideoManifestSpec['video'],
): Promise<Buffer> {
  const baseUrl = validateApiBaseUrl(
    cfg?.baseUrl || process.env.COMFYUI_URL || 'http://127.0.0.1:8188',
    'ComfyUI baseUrl',
  ).replace(/\/$/, '');
  const [width, height] = h3DimensionsForAspect(item.aspect);
  const length = snapH3Frames(cfg?.durationSec ?? 5);
  const steps = cfg?.steps ?? 4;
  const dwd = cfg?.dwd ?? true;
  const loopSeamless = item.loop ?? item.kind === 'video_sprite';
  const seed = Math.floor(Math.random() * 1_000_000_000);

  const form = new FormData();
  const imgBuf = fs.readFileSync(baseFramePath);
  const ext = path.extname(baseFramePath).toLowerCase() || '.png';
  const uploadName = `vellum_${item.id}_${Date.now()}${ext}`;
  const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
  form.append('image', new Blob([imgBuf], { type: mime }), uploadName);
  form.append('overwrite', 'true');

  const upRes = await fetch(`${baseUrl}/upload/image`, { method: 'POST', body: form });
  if (!upRes.ok) throw new Error(`ComfyUI /upload/image failed (${upRes.status}): ${await upRes.text()}`);
  const upJson = (await upRes.json()) as { name?: string };
  const comfyImageName = upJson.name || uploadName;

  const customWfRel = cfg?.workflowPath || process.env.COMFYUI_WORKFLOW_PATH;
  let graph: Record<string, unknown>;
  if (customWfRel) {
    const wfAbs = resolveInside(ROOT, customWfRel, 'video.workflowPath');
    if (!fs.existsSync(wfAbs)) {
      throw new Error(`Custom ComfyUI workflowPath not found: ${customWfRel}`);
    }
    const rawTpl = readJson<Record<string, unknown>>(wfAbs);
    graph = renderComfyWorkflowTemplate(rawTpl, {
      prompt,
      image: comfyImageName,
      assetId: item.id,
      width,
      height,
      length,
      steps,
      seed,
    }) as Record<string, unknown>;
  } else {
    const adapterFile = dwd
      ? steps <= 2
        ? 'pi_h3_2step_dwd_adapter_int8_convrot.safetensors'
        : 'pi_h3_4step_dwd_adapter_int8_convrot.safetensors'
      : steps <= 2
        ? 'pi_h3_2step_adapter.safetensors'
        : 'pi_h3_4step_adapter.safetensors';

    const i2vInputs: Record<string, unknown> = {
      clip: ['6', 0],
      vae: ['7', 0],
      prompt,
      width,
      height,
      length,
      first_frame: ['16', 0],
    };
    if (loopSeamless) i2vInputs.last_frame = ['16', 0];

    graph = {
      '1': { class_type: 'UNETLoader', inputs: { unet_name: 'minimax_h3_fl2va_pruned_w6a8.safetensors', weight_dtype: 'default' } },
      '2': { class_type: 'Load LakonLab Adapter', inputs: { model: ['1', 0], adapter_name: adapterFile, adapter_strength: 1.0 } },
      '3': { class_type: 'MiniMaxH3SigmaShift', inputs: { model: ['2', 0], shift_video: 12, shift_audio: 3 } },
      '4': {
        class_type: 'MiniMaxH3SparkAttentionSM89',
        inputs: {
          model: ['3', 0], mode: 'speed', steps: 20, warmup_mode: 'warmup_ratio', warmup_ratio: 0, warmup_steps: 4,
          topk_mode: 'topk_ratio', topk_ratio: 0.2, topk_blocks: 228, dense_layers: 0, min_tokens: 12288,
          strict: true, dense_backend: 'inherit', tail_granularity: 'query', reblock_layout: 'q_reuse_k',
          sparse_scope: 'target-video', producer_chunk: 8192, chunk_path: 'none',
        },
      },
      '5': { class_type: 'pi-Flow Scheduler', inputs: { model: ['4', 0], steps, min_raw_t: 0, max_raw_t: steps > 2 ? 0.96 : 0.93, final_step_size_scale: 0.6 } },
      '6': { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors', type: 'minimax', device: 'default' } },
      '7': { class_type: 'VAELoader', inputs: { vae_name: 'minimax_h3_video_vae_int8_convrot.safetensors' } },
      '8': { class_type: 'VAELoader', inputs: { vae_name: 'minimax_h3_audio_vae_fp32.safetensors' } },
      '15': { class_type: 'LoadImage', inputs: { image: comfyImageName } },
      '16': { class_type: 'ImageScale', inputs: { image: ['15', 0], upscale_method: 'lanczos', width, height, crop: 'center' } },
      '9': { class_type: 'MiniMaxH3ImageToVideo', inputs: i2vInputs },
      '10': { class_type: 'RandomNoise', inputs: { noise_seed: seed } },
      '11': { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
      '12': { class_type: 'BasicGuider', inputs: { model: ['4', 0], conditioning: ['9', 0] } },
      '13': { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['10', 0], guider: ['12', 0], sampler: ['11', 0], sigmas: ['5', 0], latent_image: ['9', 1] } },
      '14': dwd
        ? { class_type: 'DWD Decode', inputs: { samples: ['13', 0] } }
        : { class_type: 'VAEDecodeTiled', inputs: { samples: ['13', 0], vae: ['7', 0], tile_size: 512, overlap: 64, temporal_size: 64, temporal_overlap: 8 } },
      '17': { class_type: 'VAEDecodeAudio', inputs: { samples: ['13', 0], vae: ['8', 0] } },
      '18': { class_type: 'CreateVideo', inputs: { images: ['14', 0], audio: ['17', 0], fps: 24 } },
      '19': { class_type: 'SaveVideo', inputs: { video: ['18', 0], filename_prefix: `video/vellum_${item.id}`, format: 'auto', codec: 'auto' } },
    };
  }

  const subRes = await fetch(`${baseUrl}/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: graph, client_id: 'vellum_studio' }),
  });
  if (!subRes.ok) throw new Error(`ComfyUI /prompt failed (${subRes.status}): ${await subRes.text()}`);
  const subJson = (await subRes.json()) as { prompt_id?: string; node_errors?: Record<string, unknown> };
  if (subJson.node_errors && Object.keys(subJson.node_errors).length > 0) {
    throw new Error(`ComfyUI node_errors: ${JSON.stringify(subJson.node_errors)}`);
  }
  const pid = subJson.prompt_id;
  if (!pid) throw new Error('ComfyUI /prompt did not return prompt_id');

  for (let attempt = 0; attempt < 360; attempt++) {
    await new Promise((r) => setTimeout(r, 3000));
    const hRes = await fetch(`${baseUrl}/history/${encodeURIComponent(pid)}`);
    if (!hRes.ok) continue;
    const hist = (await hRes.json()) as Record<string, {
      status?: { status_str?: string; completed?: boolean; messages?: unknown[] };
      outputs?: Record<
        string,
        {
          images?: Array<{ filename: string; subfolder?: string; type?: string }>;
          videos?: Array<{ filename: string; subfolder?: string; type?: string }>;
          gifs?: Array<{ filename: string; subfolder?: string; type?: string }>;
        }
      >;
    }>;
    const entry = hist[pid];
    if (!entry) continue;
    if (entry.status?.status_str === 'error') {
      throw new Error(`ComfyUI workflow failed: ${JSON.stringify(entry.status.messages).slice(0, 800)}`);
    }
    if (entry.status?.completed) {
      const outputs = entry.outputs || {};
      const preferred = outputs['19'];
      let fileRec = preferred?.videos?.[0] || preferred?.gifs?.[0] || preferred?.images?.[0];
      if (!fileRec) {
        for (const nodeOut of Object.values(outputs)) {
          fileRec = nodeOut?.videos?.[0] || nodeOut?.gifs?.[0] || nodeOut?.images?.[0];
          if (fileRec?.filename) break;
        }
      }
      if (!fileRec?.filename) throw new Error('ComfyUI completed without output video file');
      const q = new URLSearchParams({ filename: fileRec.filename, subfolder: fileRec.subfolder || '', type: fileRec.type || 'output' });
      const dl = await fetch(`${baseUrl}/view?${q.toString()}`);
      if (!dl.ok) throw new Error(`ComfyUI /view download failed (${dl.status})`);
      return Buffer.from(await dl.arrayBuffer());
    }
  }
  throw new Error(`ComfyUI MiniMax H3 task ${pid} timed out`);
}

export function composeLockedI2VPrompt(item: VideoAssetItem, themeId?: string): string {
  const themePrefix = tryLoadThemePackById(themeId)?.artStyle.videoPromptPrefix?.trim();
  const basePreamble = item.kind === 'video_sprite' ? LOCKED_2D_SPRITE_PREAMBLE : LOCKED_2D_SCENE_PREAMBLE;
  const preamble = themePrefix
    ? item.kind === 'video_sprite'
      ? `${themePrefix} 100% pure solid white (#FFFFFF) background with ZERO ground shadow.`
      : themePrefix
    : basePreamble;
  const body = (item.prompt || `Gentle looping 2D animation of ${item.id.replace(/_/g, ' ')}.`).trim();
  if (body.toLowerCase().includes('static locked')) return body;
  return `${preamble} ${body}`.replace(/\s+/g, ' ').trim();
}

function resolveBaseFramePath(baseFrame: string | undefined): string {
  if (!baseFrame) throw new Error('I2V asset is missing required `baseFrame` path');
  const trimmed = baseFrame.replace(/^public\//, '');
  const full = publicPath(trimmed, 'video asset baseFrame');
  if (!fs.existsSync(full)) {
    throw new Error(`I2V baseFrame image not found on disk: public/${trimmed}`);
  }
  return full;
}

function fileToDataUri(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
  const b64 = fs.readFileSync(filePath).toString('base64');
  return `data:${mime};base64,${b64}`;
}

async function generateViaFalI2V(
  prompt: string,
  baseFramePath: string,
  cfg: VideoManifestSpec['video'],
): Promise<Buffer> {
  const apiKey = process.env.FAL_KEY;
  if (!apiKey) throw new Error('fal.ai I2V provider requires FAL_KEY');
  const model = cfg?.model || process.env.VELLUM_FAL_VIDEO_MODEL || 'fal-ai/kling-video/v2.1/standard/image-to-video';
  const duration = String(cfg?.durationSec ?? 5);
  const res = await fetch(`https://fal.run/${model}`, {
    method: 'POST',
    headers: { Authorization: `Key ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt,
      image_url: fileToDataUri(baseFramePath),
      duration,
    }),
  });
  if (!res.ok) throw new Error(`fal.ai I2V failed (${res.status}): ${await res.text()}`);
  const json = (await res.json()) as { video?: { url?: string }; url?: string };
  const vidUrl = json.video?.url || json.url;
  if (!vidUrl) throw new Error('fal.ai I2V response did not include video.url');
  const dl = await fetch(vidUrl);
  if (!dl.ok) throw new Error(`Failed downloading fal.ai video (${dl.status})`);
  return Buffer.from(await dl.arrayBuffer());
}

async function generateViaKlingOrSeedance(
  provider: 'kling' | 'seedance',
  prompt: string,
  baseFramePath: string,
  cfg: VideoManifestSpec['video'],
): Promise<Buffer> {
  const apiKey =
    provider === 'kling'
      ? process.env.KLING_API_KEY
      : process.env.ARK_API_KEY || process.env.SEEDANCE_API_KEY;
  if (!apiKey) {
    throw new Error(`${provider} I2V provider requires ${provider === 'kling' ? 'KLING_API_KEY' : 'ARK_API_KEY / SEEDANCE_API_KEY'}`);
  }
  const defaultBase =
    provider === 'kling'
      ? 'https://api.klingai.com/v1'
      : 'https://ark.cn-beijing.volces.com/api/v3';
  const baseUrl = (cfg?.baseUrl || process.env.VELLUM_VIDEO_BASE_URL || defaultBase).replace(/\/$/, '');
  validateApiBaseUrl(baseUrl);
  const model =
    cfg?.model ||
    process.env.VELLUM_VIDEO_MODEL ||
    (provider === 'kling' ? 'kling-v2-1' : 'doubao-seedance-1-0-pro-250528');

  const endpoint =
    provider === 'kling'
      ? `${baseUrl}/videos/image2video`
      : `${baseUrl}/contents/generations/tasks`;
  const payload =
    provider === 'kling'
      ? { model_name: model, image: fs.readFileSync(baseFramePath).toString('base64'), prompt, duration: String(cfg?.durationSec ?? 5) }
      : {
          model,
          content: [
            { type: 'text', text: `${prompt} --dur ${cfg?.durationSec ?? 5} --camerafixed true` },
            { type: 'image_url', image_url: { url: fileToDataUri(baseFramePath) } },
          ],
        };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`${provider} I2V submit failed (${res.status}): ${await res.text()}`);
  const submit = (await res.json()) as {
    id?: string;
    data?: { task_id?: string; task_result?: { videos?: Array<{ url?: string }> } };
    content?: { video_url?: string };
  };

  const directUrl = submit.content?.video_url || submit.data?.task_result?.videos?.[0]?.url;
  if (directUrl) {
    const dl = await fetch(directUrl);
    if (!dl.ok) throw new Error(`Failed downloading ${provider} video (${dl.status})`);
    return Buffer.from(await dl.arrayBuffer());
  }

  const taskId = submit.id || submit.data?.task_id;
  if (!taskId) throw new Error(`${provider} I2V returned no task_id or direct video_url`);

  const pollUrl =
    provider === 'kling'
      ? `${baseUrl}/videos/image2video/${encodeURIComponent(taskId)}`
      : `${baseUrl}/contents/generations/tasks/${encodeURIComponent(taskId)}`;

  for (let attempt = 0; attempt < 90; attempt++) {
    await new Promise((r) => setTimeout(r, 4000));
    const pRes = await fetch(pollUrl, { headers: { Authorization: `Bearer ${apiKey}` } });
    if (!pRes.ok) continue;
    const st = (await pRes.json()) as {
      status?: string;
      content?: { video_url?: string };
      data?: { task_status?: string; task_result?: { videos?: Array<{ url?: string }> } };
    };
    const status = (st.status || st.data?.task_status || '').toLowerCase();
    const vidUrl = st.content?.video_url || st.data?.task_result?.videos?.[0]?.url;
    if ((status === 'succeeded' || status === 'succeed' || status === 'completed') && vidUrl) {
      const dl = await fetch(vidUrl);
      if (!dl.ok) throw new Error(`Failed downloading ${provider} video (${dl.status})`);
      return Buffer.from(await dl.arrayBuffer());
    }
    if (status === 'failed' || status === 'error') {
      throw new Error(`${provider} I2V task ${taskId} failed`);
    }
  }
  throw new Error(`${provider} I2V task ${taskId} timed out`);
}

export async function animateEpisodeAssets(slug: string, opts: AnimateOptions = {}): Promise<AnimateSummary> {
  const epDir = episodeDir(slug);
  const manifestPath = path.join(epDir, 'assets.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing episodes/${slug}/assets.json`);
  }
  const manifest = readJson<VideoManifestSpec>(manifestPath);
  let provider = resolveVideoProvider(opts.provider ?? manifest.video?.provider);
  if (provider === 'manual' && (!opts.provider || opts.provider === 'auto')) {
    const localComfy = manifest.video?.baseUrl || process.env.COMFYUI_URL || 'http://127.0.0.1:8188';
    if (await isComfyUIHealthy(localComfy)) provider = 'comfyui';
  }
  const rawDir = path.join(epDir, 'raw_art');
  fs.mkdirSync(rawDir, { recursive: true });

  const items = manifest.assets.filter(
    (a) => (a.kind === 'video_scene' || a.kind === 'video_sprite') && (!opts.only || a.id === opts.only),
  );

  const summary: AnimateSummary = {
    slug,
    provider,
    generated: [],
    skippedExisting: [],
    pendingManual: [],
  };

  for (const item of items) {
    const prompt = composeLockedI2VPrompt(item, manifest.theme);
    const dstPublic = publicPath(item.target, `assets.json target '${item.id}'`);
    const rawDrop = path.join(rawDir, `${item.id}.mp4`);
    if (!opts.force && (fs.existsSync(rawDrop) || fs.existsSync(dstPublic))) {
      summary.skippedExisting.push(item.id);
      continue;
    }

    if (opts.dryRun || provider === 'manual') {
      summary.pendingManual.push({
        id: item.id,
        kind: item.kind,
        baseFrame: item.baseFrame || '(missing baseFrame)',
        rawDropPath: path.relative(ROOT, rawDrop),
        prompt,
      });
      continue;
    }

    let baseFrameFull = resolveBaseFramePath(item.baseFrame);
    if (item.kind === 'video_sprite' && item.baseFrame) {
      const stem = path.basename(item.baseFrame, path.extname(item.baseFrame));
      for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
        const rawCand = path.join(rawDir, `${stem}${ext}`);
        if (fs.existsSync(rawCand)) {
          baseFrameFull = rawCand;
          break;
        }
      }
    }
    let bytes: Buffer;
    if (provider === 'comfyui') {
      bytes = await generateViaComfyUIH3(prompt, baseFrameFull, item, manifest.video);
    } else if (provider === 'fal') {
      bytes = await generateViaFalI2V(prompt, baseFrameFull, manifest.video);
    } else {
      bytes = await generateViaKlingOrSeedance(provider, prompt, baseFrameFull, manifest.video);
    }
    fs.writeFileSync(rawDrop, bytes);
    summary.generated.push(item.id);
  }

  return summary;
}
