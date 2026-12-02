/**
 * Pluggable Style-Locked Art Generation Compiler for Vellum Studio (`pnpm vellum art <slug>`).
 *
 * Decouples visual illustration generation from the host AI agent / harness so pure-text
 * agents (Claude Code, Codex CLI, OpenCode, CI pipelines) can still generate 100% style-locked
 * 4-color dip-pen editorial illustrations with ZERO style drift:
 *
 * Supported providers (`VELLUM_IMAGE_PROVIDER` or `assets.json -> image.provider` or `--provider`):
 *   - `openai`   : OpenAI `gpt-image-1` or any OpenAI-compatible `/v1/images/generations` gateway
 *                  (`VELLUM_IMAGE_API_KEY` / `OPENAI_API_KEY`, optional `VELLUM_IMAGE_BASE_URL`)
 *   - `gemini`   : Google Gemini / Imagen REST API (`GEMINI_API_KEY` / `GOOGLE_API_KEY`)
 *   - `fal`      : fal.ai Flux / Recraft REST endpoint (`FAL_KEY`)
 *   - `manual`   : Hard-pause mode for zero-key human-in-the-loop generation via `ASSET_PROMPTS.md`
 *
 * Every generated prompt automatically locks the canonical Vellum 4-color flat dip-pen
 * `VELLUM_STYLE_BIBLE` unless `assets.json` explicitly sets `"customStyle": true`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { episodeDir, publicPath, readJson, validateApiBaseUrl } from './paths';
import { tryLoadThemePackById } from './themes';

export const VELLUM_STYLE_BIBLE =
  'Minimalist medieval illuminated-manuscript Ligne Claire flat vector illustration (Morgan Bible editorial style): ' +
  'clean uniform-weight espresso-brown ink outlines (#241A12), iconic bold geometric simplification, ' +
  'strictly flat 4-color vintage book-print fills (terracotta #B53E24, Prussian navy #2B445E, ' +
  'warm ochre #D8A860, warm cream #F5E9CF), generous negative space, ' +
  'ZERO cluttered micro-details, ZERO tangled rigging, ZERO fussy decorative curls, ZERO gradients, ZERO crosshatching, ZERO drop shadows, ZERO text.';

export const OFF_STYLE_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: 'watercolor wash', re: /\bwatercolor\b/i },
  { label: 'fine crosshatching', re: /\bcrosshatch(?:ing|ed)?\b/i },
  { label: '3D rendering', re: /\b3d\b/i },
  { label: 'photorealistic', re: /\bphotoreal/i },
  { label: 'oil painting', re: /\boil\s+paint/i },
  { label: 'anime', re: /\banime\b/i },
  { label: 'pixel art', re: /\bpixel\s+art\b/i },
  { label: 'neon / cyberpunk', re: /\b(?:neon|cyberpunk)\b/i },
];

export type ImageProviderName = 'auto' | 'openai' | 'gemini' | 'fal' | 'manual';

export interface AssetItemSpec {
  id: string;
  kind: 'cutout' | 'svg_cutout' | 'scene' | 'video_scene' | 'video_sprite';
  target: string;
  aspect?: string;
  optional?: boolean;
  reusable?: boolean;
  prompt?: string;
  clearHoles?: boolean;
}

export interface AssetsManifestSpec {
  id: string;
  theme?: string;
  stylePreamble?: string;
  customStyle?: boolean;
  image?: {
    provider?: ImageProviderName;
    model?: string;
    baseUrl?: string;
  };
  assets: AssetItemSpec[];
}

export interface ArtRunOptions {
  provider?: ImageProviderName;
  only?: string;
  force?: boolean;
  dryRun?: boolean;
}

export interface ArtRunSummary {
  slug: string;
  provider: Exclude<ImageProviderName, 'auto'>;
  generated: string[];
  skippedExisting: string[];
  missingManual: string[];
  prompts: Array<{ id: string; kind: string; aspect: string; prompt: string }>;
}

export function detectOffStyleKeywords(text: string): string[] {
  return OFF_STYLE_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.label);
}

export function resolveImageProvider(
  requested?: ImageProviderName,
  env: NodeJS.ProcessEnv = process.env,
): Exclude<ImageProviderName, 'auto'> {
  const raw = (requested && requested !== 'auto' ? requested : env.VELLUM_IMAGE_PROVIDER || 'auto').toLowerCase();
  if (raw === 'openai' || raw === 'gemini' || raw === 'fal' || raw === 'manual') {
    return raw;
  }
  if (env.VELLUM_IMAGE_API_KEY || env.OPENAI_API_KEY) return 'openai';
  if (env.GEMINI_API_KEY || env.GOOGLE_API_KEY) return 'gemini';
  if (env.FAL_KEY) return 'fal';
  return 'manual';
}

export function composeLockedPrompt(manifest: AssetsManifestSpec, item: AssetItemSpec): string {
  const themePack = tryLoadThemePackById(manifest.theme);
  const baseStyle = manifest.customStyle
    ? (manifest.stylePreamble || themePack?.artStyle.imagePromptPrefix || VELLUM_STYLE_BIBLE).trim()
    : (themePack?.artStyle.imagePromptPrefix || VELLUM_STYLE_BIBLE).trim();
  const userPrompt = (item.prompt || item.id.replace(/_/g, ' ')).trim();
  const suffix =
    item.kind === 'cutout' || item.kind === 'svg_cutout'
      ? 'Pure 100% solid #FFFFFF white background with generous empty white margins on all 4 sides. Strictly NO text, NO frame, NO shadow, NO paper texture.'
      : 'Vertical 9:16 editorial composition with upper 55% clean empty pale cream sky (#F8F1DF) for typography headroom. Strictly NO text, NO border, NO photographic shading.';
  const alreadyHasStyle = userPrompt.toLowerCase().includes('vellum manuscript style');
  const head = alreadyHasStyle ? userPrompt : `${baseStyle} Subject: ${userPrompt}`;
  return `${head} ${suffix}`.replace(/\s+/g, ' ').trim();
}

function aspectToOpenAISize(aspect?: string): string {
  if (aspect === '9:16' || aspect === '3:4') return '1024x1536';
  if (aspect === '16:9' || aspect === '4:3') return '1536x1024';
  return '1024x1024';
}

async function generateViaOpenAI(
  prompt: string,
  aspect: string | undefined,
  cfg: AssetsManifestSpec['image'],
): Promise<Buffer> {
  const apiKey = process.env.VELLUM_IMAGE_API_KEY || process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OpenAI image provider requires VELLUM_IMAGE_API_KEY or OPENAI_API_KEY');
  const baseUrl = (cfg?.baseUrl || process.env.VELLUM_IMAGE_BASE_URL || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  validateApiBaseUrl(baseUrl);
  const model = cfg?.model || process.env.VELLUM_IMAGE_MODEL || 'gpt-image-1';

  const res = await fetch(`${baseUrl}/images/generations`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      prompt,
      size: aspectToOpenAISize(aspect),
      n: 1,
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenAI image API failed (${res.status}): ${await res.text()}`);
  }
  const json = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
  const first = json.data?.[0];
  if (first?.b64_json) return Buffer.from(first.b64_json, 'base64');
  if (first?.url) {
    const imgRes = await fetch(first.url);
    if (!imgRes.ok) throw new Error(`Failed downloading generated image (${imgRes.status})`);
    return Buffer.from(await imgRes.arrayBuffer());
  }
  throw new Error('OpenAI image API returned neither b64_json nor url');
}

async function generateViaGemini(
  prompt: string,
  aspect: string | undefined,
  cfg: AssetsManifestSpec['image'],
): Promise<Buffer> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error('Gemini image provider requires GEMINI_API_KEY or GOOGLE_API_KEY');
  const model = cfg?.model || process.env.VELLUM_GEMINI_IMAGE_MODEL || 'imagen-3.0-generate-002';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:predict?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      instances: [{ prompt }],
      parameters: {
        sampleCount: 1,
        aspectRatio: aspect || '4:3',
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Gemini Imagen API failed (${res.status}): ${await res.text()}`);
  }
  const json = (await res.json()) as { predictions?: Array<{ bytesBase64Encoded?: string }> };
  const b64 = json.predictions?.[0]?.bytesBase64Encoded;
  if (!b64) throw new Error('Gemini Imagen API returned no bytesBase64Encoded');
  return Buffer.from(b64, 'base64');
}

async function generateViaFal(
  prompt: string,
  aspect: string | undefined,
  cfg: AssetsManifestSpec['image'],
): Promise<Buffer> {
  const apiKey = process.env.FAL_KEY;
  if (!apiKey) throw new Error('fal.ai provider requires FAL_KEY');
  const model = cfg?.model || process.env.VELLUM_FAL_MODEL || 'fal-ai/flux/dev';
  const imageSize = aspect === '9:16' ? 'portrait_16_9' : aspect === '4:3' ? 'landscape_4_3' : 'square_hd';
  const res = await fetch(`https://fal.run/${model}`, {
    method: 'POST',
    headers: {
      Authorization: `Key ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ prompt, image_size: imageSize, num_images: 1 }),
  });
  if (!res.ok) throw new Error(`fal.ai API failed (${res.status}): ${await res.text()}`);
  const json = (await res.json()) as { images?: Array<{ url?: string }> };
  const imgUrl = json.images?.[0]?.url;
  if (!imgUrl) throw new Error('fal.ai returned no image url');
  const imgRes = await fetch(imgUrl);
  if (!imgRes.ok) throw new Error(`Failed downloading fal.ai image (${imgRes.status})`);
  return Buffer.from(await imgRes.arrayBuffer());
}

export async function generateEpisodeArt(slug: string, opts: ArtRunOptions = {}): Promise<ArtRunSummary> {
  const epDir = episodeDir(slug);
  const manifestPath = path.join(epDir, 'assets.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing episodes/${slug}/assets.json`);
  }
  const manifest = readJson<AssetsManifestSpec>(manifestPath);
  const provider = resolveImageProvider(opts.provider ?? manifest.image?.provider);
  const rawDir = path.join(epDir, 'raw_art');
  fs.mkdirSync(rawDir, { recursive: true });

  const staticItems = manifest.assets.filter(
    (a) => (a.kind === 'cutout' || a.kind === 'svg_cutout' || a.kind === 'scene') && (!opts.only || a.id === opts.only),
  );

  const summary: ArtRunSummary = {
    slug,
    provider,
    generated: [],
    skippedExisting: [],
    missingManual: [],
    prompts: [],
  };

  for (const item of staticItems) {
    const lockedPrompt = composeLockedPrompt(manifest, item);
    summary.prompts.push({
      id: item.id,
      kind: item.kind,
      aspect: item.aspect || (item.kind === 'scene' ? '9:16' : '4:3'),
      prompt: lockedPrompt,
    });

    const dstPublic = publicPath(item.target, `assets.json target '${item.id}'`);
    const existingRaw = ['.png', '.jpg', '.jpeg', '.webp'].find((ext) =>
      fs.existsSync(path.join(rawDir, `${item.id}${ext}`)),
    );
    if (!opts.force && (existingRaw || fs.existsSync(dstPublic))) {
      summary.skippedExisting.push(item.id);
      continue;
    }

    if (opts.dryRun) continue;

    if (provider === 'manual') {
      summary.missingManual.push(item.id);
      continue;
    }

    let bytes: Buffer;
    if (provider === 'openai') {
      bytes = await generateViaOpenAI(lockedPrompt, item.aspect, manifest.image);
    } else if (provider === 'gemini') {
      bytes = await generateViaGemini(lockedPrompt, item.aspect, manifest.image);
    } else {
      bytes = await generateViaFal(lockedPrompt, item.aspect, manifest.image);
    }
    const ext = item.kind === 'scene' ? '.jpg' : '.png';
    const rawOut = path.join(rawDir, `${item.id}${ext}`);
    fs.writeFileSync(rawOut, bytes);
    summary.generated.push(item.id);
  }

  return summary;
}
