#!/usr/bin/env tsx
/**
 * Vellum Studio — Headless MCP Server (stdio)
 *
 * Exposes the entire deterministic 9:16 QHD/2K 60fps visual-essay engine to ANY MCP-capable
 * AI Agent (Antigravity, Claude Code, Codex, Cursor, OpenCode, etc.) via:
 *   - 3 Discovery Resources (`vellum://contract`, `vellum://kit-api`, `vellum://shared-props`)
 *   - 12 Deterministic Tools (doctor, list, init, sync_assets, build_map, build_audio,
 *     write_episode, audit, render_covers, render_preview, inspect_frames, render_master)
 *
 * Note: Connecting this local stdio MCP server grants the client workspace-scoped
 * episode authoring and Remotion rendering capability inside this repository.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { OUTPUTS_DIR, ROOT, episodePath, writeFileAtomic } from '../engine/cli/paths';
import {
  AssetsConfigSchema,
  AudioConfigSchema,
  CoverConfigSchema,
  MapConfigSchema,
  StoryboardSchema,
  validateConfigStrict,
} from '../engine/cli/schemas';
import { listThemePacks, loadThemePackById } from '../engine/cli/themes';
import { parseTimingFile } from '../engine/cli/timing';

const execFileAsync = promisify(execFile);
const NODE_BIN = process.execPath;
const TSX_LOADER = path.join(ROOT, 'node_modules/tsx/dist/loader.mjs');
const VELLUM_CLI = path.join(ROOT, 'bin/vellum.ts');
const MAX_INLINE_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_INLINE_PROMPT_CHARS = 4000;

const SLUG_SCHEMA = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_]{0,48}$/, 'Slug must be lowercase alphanumeric/underscore (e.g. "sugar")');

/** ffmpeg crop is a filtergraph injection surface — accept only literal W:H:X:Y. */
const CROP_SCHEMA = z
  .string()
  .regex(/^\d{1,5}:\d{1,5}:\d{1,5}:\d{1,5}$/, 'crop must be W:H:X:Y using integers only, e.g. 1080:1920:0:0');

type ToolResult = {
  content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

interface RunResult {
  stdout: string;
  stderr: string;
}

/**
 * Extract compact exported API declarations (JSDoc + interfaces/types/component prop signatures)
 * from engine/src files so `vellum://kit-api` stays concise (~6-10 KB instead of 52 KB raw source).
 */
function extractCompactApi(relName: string, src: string): string {
  if (relName === 'theme.ts' || relName === 'style.ts') {
    return `// ===== engine/src/${relName} =====\n${src.trim()}`;
  }
  const lines = src.split('\n');
  const out: string[] = [`// ===== engine/src/${relName} (compact exported API) =====`];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    // Capture JSDoc immediately preceding an export
    if (line.trimStart().startsWith('/**')) {
      const docStart = i;
      while (i < lines.length && !lines[i].includes('*/')) i++;
      const docEnd = i;
      const nextLine = lines[docEnd + 1] ?? '';
      if (/^export\s+/.test(nextLine.trimStart())) {
        out.push(...lines.slice(docStart, docEnd + 1));
      }
      i = docEnd + 1;
      continue;
    }

    if (/^export\s+(interface|type)\s+/.test(line)) {
      let depth = 0;
      let started = false;
      const start = i;
      while (i < lines.length) {
        const cur = lines[i];
        for (const ch of cur) {
          if (ch === '{') {
            depth++;
            started = true;
          } else if (ch === '}') {
            depth--;
          }
        }
        i++;
        if ((started && depth <= 0) || (!started && cur.trimEnd().endsWith(';'))) break;
      }
      out.push(...lines.slice(start, i), '');
      continue;
    }

    if (/^export\s+const\s+[A-Za-z0-9_]+\s*:\s*React\.FC</.test(line)) {
      // Capture React.FC<{ ... }> props block only, omitting JSX implementation body
      let depth = 0;
      let started = false;
      const start = i;
      while (i < lines.length) {
        const cur = lines[i];
        for (const ch of cur) {
          if (ch === '{') {
            depth++;
            started = true;
          } else if (ch === '}') {
            depth--;
          }
        }
        i++;
        if (started && depth <= 0) break;
      }
      const sig = lines.slice(start, i).join('\n').replace(/\s*=\s*\([\s\S]*$/, ';');
      out.push(sig, '');
      continue;
    }

    if (/^export\s+const\s+/.test(line)) {
      // Keep single-line exports, SPRING config, and typed function signatures without full body
      if (line.includes('= {') && !line.includes('=>')) {
        let depth = 0;
        const start = i;
        while (i < lines.length) {
          for (const ch of lines[i]) {
            if (ch === '{') depth++;
            else if (ch === '}') depth--;
          }
          i++;
          if (depth <= 0) break;
        }
        if (i - start <= 20) {
          out.push(...lines.slice(start, i), '');
        } else {
          out.push(`${line} /* ... */`, '');
        }
        continue;
      }
      // Function signature (possibly multi-line before `=>`)
      const start = i;
      let sigLine = line;
      while (i + 1 < lines.length && !sigLine.includes('=>') && !sigLine.trimEnd().endsWith(';')) {
        i++;
        sigLine += '\n' + lines[i];
      }
      const arrowIdx = sigLine.indexOf('=>');
      if (arrowIdx >= 0) {
        out.push(sigLine.slice(0, arrowIdx + 2).trimEnd() + ' ...;');
      } else {
        out.push(lines.slice(start, i + 1).join('\n'));
      }
      i++;
      continue;
    }

    i++;
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

async function runVellumRaw(args: string[], timeoutMs = 300_000, signal?: AbortSignal): Promise<RunResult> {
  return execFileAsync(NODE_BIN, ['--import', TSX_LOADER, VELLUM_CLI, ...args], {
    cwd: ROOT,
    timeout: timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
    signal,
  });
}

/**
 * Run the CLI. On failure the returned result is an MCP error that still carries
 * the CLI's stdout/stderr, so an agent can see *why* it failed.
 */
async function runVellum(args: string[], timeoutMs = 300_000, signal?: AbortSignal): Promise<ToolResult> {
  try {
    const { stdout, stderr } = await runVellumRaw(args, timeoutMs, signal);
    return { content: [{ type: 'text', text: [stdout, stderr].filter(Boolean).join('\n').trim() }] };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string; code?: string | number; name?: string };
    const detail = [e.stdout, e.stderr].filter(Boolean).join('\n').trim() || e.message || 'unknown error';
    const cancelled = e.name === 'AbortError' || e.code === 'ABORT_ERR';
    const timedOut = e.code === 'ETIMEDOUT' || /timed out/i.test(String(e.message));
    const tag = cancelled ? 'CANCELLED' : timedOut ? 'TIMED OUT' : 'FAILED';
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: `[vellum] ${tag} (pnpm vellum ${args.join(' ')})\n${detail}`,
        },
      ],
    };
  }
}

function attachStructuredJson(result: ToolResult): ToolResult {
  const txt = (result.content[0] as { type: string; text?: string } | undefined)?.text;
  if (!txt) return result;
  try {
    const parsed = JSON.parse(txt) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      result.structuredContent = parsed as Record<string, unknown>;
    }
  } catch {
    // Non-JSON error output; keep text content only
  }
  return result;
}

/**
 * Read an inline output image safely: enforces realpath containment inside `outputs/`
 * (blocking symlink escapes) and a hard byte cap to prevent memory amplification.
 */
async function readImageBase64(filePath: string): Promise<string | null> {
  try {
    const outputsRoot = await fs.realpath(OUTPUTS_DIR);
    const resolved = await fs.realpath(filePath);
    if (resolved !== outputsRoot && !resolved.startsWith(outputsRoot + path.sep)) {
      return null;
    }
    const st = await fs.stat(resolved);
    if (!st.isFile() || st.size <= 0 || st.size > MAX_INLINE_IMAGE_BYTES) {
      return null;
    }
    return (await fs.readFile(resolved)).toString('base64');
  } catch {
    return null;
  }
}

async function withImages(result: ToolResult, files: Array<{ label: string; path: string }>): Promise<ToolResult> {
  if (result.isError) return result;
  const missing: string[] = [];
  for (const f of files) {
    const b64 = await readImageBase64(f.path);
    if (b64) result.content.push({ type: 'image', data: b64, mimeType: 'image/jpeg' });
    else missing.push(f.label);
  }
  if (missing.length) {
    result.content.push({
      type: 'text',
      text: `[vellum] WARNING: expected image(s) not found or unreadable: ${missing.join(', ')}`,
    });
  }
  return result;
}

const server = new McpServer(
  {
    name: 'vellum-studio',
    version: '0.1.0',
  },
  {
    instructions:
      'Vellum Studio headless 9:16 60fps editorial visual-essay engine. Recommended declarative loop (best for style consistency): read vellum://themes -> vellum_doctor -> vellum_init_episode (with theme) -> vellum_sync_assets / vellum_animate_assets / vellum_build_map / vellum_build_audio -> vellum_write_storyboard (transactional with automatic audit rollback) -> vellum_render_preview -> vellum_inspect_frames -> vellum_render_master. For custom TSX episodes, use vellum_write_episode instead of vellum_write_storyboard.',
  },
);

/* ======================== MCP RESOURCES (Discovery) ======================== */

server.resource('vellum-contract', 'vellum://contract', async (uri) => {
  // The operator contract, served from AGENTS.md. Named `contract`, not `skill`:
  // a "skill" implies standalone capability, and this document has none — the CLI
  // does. Keeping the name honest stops anyone expecting the resource to render.
  const text = await fs.readFile(path.join(ROOT, 'AGENTS.md'), 'utf-8');
  return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text }] };
});

server.resource('vellum-kit-api', 'vellum://kit-api', async (uri) => {
  const files = ['theme.ts', 'style.ts', 'motion.ts', 'kit.tsx', 'EditorialCover.tsx'];
  const parts: string[] = [
    '// Compact Vellum Visual OS & Motion Kit API surface (read full source under engine/src/ if needed).',
  ];
  for (const f of files) {
    try {
      const content = await fs.readFile(path.join(ROOT, 'engine/src', f), 'utf-8');
      parts.push(extractCompactApi(f, content));
    } catch {
      parts.push(`// ===== engine/src/${f} ===== (missing)`);
    }
  }
  return { contents: [{ uri: uri.href, mimeType: 'text/plain', text: parts.join('\n\n') }] };
});

server.resource('vellum-shared-props', 'vellum://shared-props', async (uri) => {
  const dir = path.join(ROOT, 'public/shared/props');
  let names: string[] = [];
  try {
    names = (await fs.readdir(dir)).filter((n) => n.endsWith('.png')).sort();
  } catch {
    names = [];
  }
  return {
    contents: [
      {
        uri: uri.href,
        mimeType: 'application/json',
        text: JSON.stringify(
          {
            directory: 'public/shared/props/',
            props: names.map((n) => ({ id: n.replace(/\.png$/, ''), staticFile: `shared/props/${n}` })),
          },
          null,
          2,
        ),
      },
    ],
  };
});

server.resource('vellum-themes', 'vellum://themes', async (uri) => {
  const packs = listThemePacks();
  const shotPrimitives = [
    {
      type: 'title_hook',
      required: ['beats', 'heroWord'],
      optional: ['eyebrow', 'topCaption', 'dark', 'accentSuffix', 'secondaryWord', 'asset', 'videoAsset', 'underline'],
    },
    {
      type: 'glyph_evolution',
      required: ['beats', 'mode (merge|hop|superscript|strike|bracket)'],
      optional: ['eyebrow', 'topCaption', 'dark', 'left', 'right', 'result', 'prefix', 'first', 'second', 'suffix', 'base', 'midDrop', 'sup', 'text', 'root', 'label', 'eraLabel'],
    },
    {
      type: 'pattern_matrix',
      required: ['beats', 'rows (2..6 of {left, right, highlightTail?, hero?})'],
      optional: ['eyebrow', 'topCaption', 'dark'],
    },
    {
      type: 'split_curtain',
      required: ['beats', 'topLabel', 'topWord', 'bottomLabel', 'bottomWord'],
      optional: ['eyebrow', 'topCaption', 'dark', 'topAsset', 'topVideoAsset', 'bottomAsset', 'bottomVideoAsset'],
    },
    {
      type: 'hero_prop_stage',
      required: ['beats'],
      optional: ['eyebrow', 'topCaption', 'dark', 'headline', 'subLabel', 'asset', 'videoAsset', 'assetWidth', 'glideX'],
    },
    {
      type: 'archival_quote',
      required: ['beats', 'quote', 'source'],
      optional: ['eyebrow', 'topCaption', 'dark', 'heroWord'],
    },
    {
      type: 'diagram_stage',
      required: ['beats', 'diagram (semantic_ladder|sundial|constellation|pronunciation_wave|tally_marks|thermometer|equation)'],
      optional: ['eyebrow', 'topCaption', 'dark', 'title', 'steps', 'hourIndex', 'tallyCount', 'stars', 'edges', 'gaugeLevel', 'gaugeInverted', 'gaugeMinLabel', 'gaugeMaxLabel', 'gaugeTicks', 'equationStages'],
    },
    {
      type: 'map_journey',
      required: ['beats', 'mapBase'],
      optional: ['eyebrow', 'topCaption', 'dark', 'mapZones', 'pins', 'route', 'travelerAsset', 'travelerVideoAsset', 'travelerSize'],
    },
    {
      type: 'scene_stage',
      required: ['beats'],
      optional: ['eyebrow', 'topCaption', 'dark', 'headline', 'sceneAsset', 'sceneVideoAsset', 'spriteAsset', 'spriteVideoAsset', 'propMotion', 'parallaxGround', 'spriteWidth', 'spritePath'],
    },
    {
      type: 'closing_callback',
      required: ['beats', 'heroWord'],
      optional: ['eyebrow', 'topCaption', 'dark', 'camera', 'transition', 'particles', 'secondaryWord', 'tagline', 'asset', 'videoAsset', 'propMotion', 'underline'],
    },
    {
      type: 'custom_scene',
      required: ['beats', 'component'],
      optional: ['eyebrow', 'topCaption', 'dark', 'camera', 'transition', 'particles', 'props'],
    },
  ];
  return {
    contents: [
      {
        uri: uri.href,
        mimeType: 'application/json',
        text: JSON.stringify(
          {
            themes: packs,
            baseShotOptions: {
              camera: ['none', 'push_in', 'pull_out', 'pan_left', 'pan_right', 'pan_up', 'pan_down'],
              transition: ['fade', 'whipLeft', 'whipRight', 'whipUp', 'iris', 'inkWipe', 'brickWipe'],
              irisGlyph: 'Optional 1-4 char typographic portal character for GlyphIris reveal',
              particles: ['none', 'dust', 'leaves', 'seaMist', 'sparks'],
              propMotion: ['none', 'float', 'sail', 'trot', 'pendulum', 'breathe'],
            },
            shotPrimitives,
            ironLaw:
              'Never hand-code biological human/animal limbs in SVG or bob static character cutouts. Use kind: "video_sprite" (12fps VP9 alpha via ComfyUI/I2V) for living motion, use propMotion only for inanimate props, and mount custom TSX scenes via custom_scene + CustomScenes.tsx without losing audit protection.',
          },
          null,
          2,
        ),
      },
    ],
  };
});

/* ======================== MCP TOOLS (15 Deterministic Verbs) ======================== */

server.registerTool(
  'vellum_doctor',
  {
    description: 'Verify Node, pnpm, ffmpeg, Python .venv, fonts (including CJK), and MCP runtime health.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async (extra) => attachStructuredJson(await runVellum(['doctor', '--json'], 60_000, extra.signal)),
);

server.registerTool(
  'vellum_list_episodes',
  {
    description: 'List all episodes, render/cover status, and reusable props in public/shared/props/.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async (extra) => attachStructuredJson(await runVellum(['list', '--json'], 60_000, extra.signal)),
);

server.registerTool(
  'vellum_init_episode',
  {
    description:
      'Scaffold a new episode workspace under episodes/<slug>/ and optionally write schema-validated audio.json, assets.json, map.json, and cover.json in one call.',
    inputSchema: {
      slug: SLUG_SCHEMA,
      title: z.string().optional(),
      theme: z.string().optional().describe('Optional ThemePack id (e.g. "vellum-classic" or "economist-clean") for zero-TSX storyboard.json scaffolding'),
      audioConfig: z.record(z.string(), z.unknown()).optional().describe('Optional complete audio.json object'),
      assetsConfig: z.record(z.string(), z.unknown()).optional().describe('Optional complete assets.json object'),
      mapConfig: z.record(z.string(), z.unknown()).optional().describe('Optional Mode A/C/D map.json object'),
      coverConfig: z.record(z.string(), z.unknown()).optional().describe('Optional topic-tailored 4:3 & 3:4 cover.json object'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async ({ slug, title, theme, audioConfig, assetsConfig, mapConfig, coverConfig }, extra) => {
    try {
      if (audioConfig) {
        const parsed = validateConfigStrict(AudioConfigSchema, audioConfig, 'audioConfig');
        if (parsed.id !== slug) {
          throw new Error(`audioConfig.id '${parsed.id}' must match slug '${slug}'`);
        }
      }
      if (assetsConfig) {
        const parsed = validateConfigStrict(AssetsConfigSchema, assetsConfig, 'assetsConfig');
        if (parsed.id !== slug) {
          throw new Error(`assetsConfig.id '${parsed.id}' must match slug '${slug}'`);
        }
      }
      if (mapConfig) {
        validateConfigStrict(MapConfigSchema, mapConfig, 'mapConfig');
      }
      if (coverConfig) {
        validateConfigStrict(CoverConfigSchema, coverConfig, 'coverConfig');
      }
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `[vellum] Config validation failed: ${err instanceof Error ? err.message : String(err)}` }],
      };
    }

    const cliArgs = ['init', slug];
    if (title) cliArgs.push('--title', title);
    if (theme) cliArgs.push('--theme', theme);
    const result = await runVellum(cliArgs, 120_000, extra.signal);
    if (result.isError) return result;

    const epDir = episodePath(slug);
    const written: string[] = [];
    const configs: Array<[string, unknown]> = [
      ['audio.json', audioConfig],
      ['assets.json', assetsConfig],
      ['map.json', mapConfig],
      ['cover.json', coverConfig],
    ];
    for (const [name, cfg] of configs) {
      if (!cfg) continue;
      writeFileAtomic(path.join(epDir, name), JSON.stringify(cfg, null, 2) + '\n');
      written.push(name);
    }
    const stdout = (result.content[0] as { text: string }).text;
    return {
      content: [
        {
          type: 'text',
          text: `${stdout}\nWritten configs: ${written.length ? written.join(', ') : '(defaults)'}`,
        },
      ],
      structuredContent: {
        slug,
        episodeDir: `episodes/${slug}`,
        writtenConfigs: written,
      },
    };
  },
);

server.registerTool(
  'vellum_sync_assets',
  {
    description:
      'Process raw_art/ (PNG white-bg cutouts, MP4 video_scene, VP9 alpha WebM video_sprite), update assets.generated.ts, and return a concise summary + path to the 2-Wave ASSET_PROMPTS.md sheet.',
    inputSchema: {
      slug: SLUG_SCHEMA,
      force: z.boolean().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async ({ slug, force }, extra) => {
    const args = ['assets', slug];
    if (force) args.push('--force');
    const result = await runVellum(args, 600_000, extra.signal);

    const promptsRel = `outputs/${slug}/review/ASSET_PROMPTS.md`;
    let prompts = '';
    let truncated = false;
    try {
      const full = await fs.readFile(path.join(ROOT, promptsRel), 'utf-8');
      if (full.length > MAX_INLINE_PROMPT_CHARS) {
        prompts = `${full.slice(0, MAX_INLINE_PROMPT_CHARS)}\n\n... (truncated; read full sheet at ${promptsRel})`;
        truncated = true;
      } else {
        prompts = full;
      }
    } catch {
      prompts = '(ASSET_PROMPTS.md not generated)';
    }
    const head = (result.content[0] as { text: string }).text;
    return {
      isError: result.isError,
      content: [{ type: 'text', text: `${head}\n\n--- ${promptsRel} ---\n${prompts}` }],
      structuredContent: {
        slug,
        promptsFile: promptsRel,
        assetsManifest: `episodes/${slug}/assets.generated.ts`,
        truncated,
      },
    };
  },
);

server.registerTool(
  'vellum_build_map',
  {
    description: 'Compile episodes/<slug>/map.json using the borderless Mode A / C / D (storybook coastSmooth) map compiler.',
    inputSchema: { slug: SLUG_SCHEMA },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async ({ slug }, extra) => runVellum(['map', slug], 600_000, extra.signal),
);

server.registerTool(
  'vellum_build_audio',
  {
    description:
      'Synthesize 48kHz -14 LUFS narration + 8-sound core foley + 60fps word timestamps, returning path and structured summary of timing.generated.ts.',
    inputSchema: {
      slug: SLUG_SCHEMA,
      force: z.boolean().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  async ({ slug, force }, extra) => {
    const args = ['audio', slug];
    if (force) args.push('--force');
    const result = await runVellum(args, 900_000, extra.signal);
    if (result.isError) return result;

    const timingRel = `episodes/${slug}/timing.generated.ts`;
    const timingAbs = path.join(ROOT, timingRel);
    let summary: Record<string, unknown> = { slug, timingFile: timingRel };
    let summaryText = `Generated ${timingRel}`;
    try {
      const parsed = parseTimingFile(timingAbs);
      const beatIds = (parsed.beats ?? []).map((b) => b.id);
      summary = {
        slug,
        timingFile: timingRel,
        audioFile: parsed.audioFile ?? null,
        fps: parsed.fps ?? 60,
        totalSeconds: parsed.totalSeconds ?? 0,
        totalFrames: parsed.totalFrames ?? 0,
        beatCount: beatIds.length,
        wordCount: parsed.words?.length ?? 0,
        subtitleCount: parsed.subtitles?.length ?? 0,
        beatIds,
      };
      summaryText = `Compiled ${timingRel}: ${summary.totalSeconds}s (${summary.totalFrames} frames @ ${summary.fps}fps), ${summary.beatCount} beats, ${summary.wordCount} words, ${summary.subtitleCount} subtitles.\nBeat IDs: ${beatIds.join(', ')}`;
    } catch {
      summaryText = `(Could not parse ${timingRel})`;
    }
    const head = (result.content[0] as { text: string }).text;
    return {
      content: [{ type: 'text', text: `${head}\n\n${summaryText}` }],
      structuredContent: summary,
    };
  },
);

server.registerTool(
  'vellum_write_episode',
  {
    description:
      'Transactionally write episodes/<slug>/Episode.tsx (and optional cover.json), sync Root registry, and run the automated QA audit gate. Automatically rolls back to the previous file(s) if audit fails.',
    inputSchema: {
      slug: SLUG_SCHEMA,
      tsxCode: z.string().min(1).describe('Complete TypeScript/React source for episodes/<slug>/Episode.tsx'),
      coverConfig: z.record(z.string(), z.unknown()).optional().describe('Optional updated cover.json for 4:3 & 3:4 covers'),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  },
  async ({ slug, tsxCode, coverConfig }, extra) => {
    if (coverConfig) {
      try {
        validateConfigStrict(CoverConfigSchema, coverConfig, 'coverConfig');
      } catch (err) {
        return {
          isError: true,
          content: [
            { type: 'text', text: `[vellum] coverConfig validation failed: ${err instanceof Error ? err.message : String(err)}` },
          ],
        };
      }
    }

    const epDir = episodePath(slug);
    const epTsxPath = path.join(epDir, 'Episode.tsx');
    const coverPath = path.join(epDir, 'cover.json');

    await fs.mkdir(epDir, { recursive: true });

    let prevTsx: string | null = null;
    try {
      prevTsx = await fs.readFile(epTsxPath, 'utf-8');
    } catch {
      prevTsx = null;
    }

    let prevCover: string | null = null;
    if (coverConfig) {
      try {
        prevCover = await fs.readFile(coverPath, 'utf-8');
      } catch {
        prevCover = null;
      }
    }

    writeFileAtomic(epTsxPath, tsxCode);
    if (coverConfig) {
      writeFileAtomic(coverPath, JSON.stringify(coverConfig, null, 2) + '\n');
    }

    const auditResult = attachStructuredJson(await runVellum(['audit', slug, '--json'], 300_000, extra.signal));
    if (auditResult.isError) {
      if (prevTsx !== null) {
        writeFileAtomic(epTsxPath, prevTsx);
      } else {
        await fs.rm(epTsxPath, { force: true });
      }
      if (coverConfig) {
        if (prevCover !== null) {
          writeFileAtomic(coverPath, prevCover);
        } else {
          await fs.rm(coverPath, { force: true });
        }
      }
      const prevText = (auditResult.content[0] as { text: string } | undefined)?.text ?? '';
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: `[vellum] ROLLED BACK Episode.tsx${coverConfig ? ' + cover.json' : ''} because audit failed (previous files preserved).\n${prevText}`,
          },
        ],
      };
    }

    return auditResult;
  },
);

server.registerTool(
  'vellum_write_storyboard',
  {
    description:
      'Transactionally write a declarative, schema-validated episodes/<slug>/storyboard.json (and optional cover.json), sync Root registry, and run the automated QA audit gate. Zero TSX required; rolls back automatically on failure.',
    inputSchema: {
      slug: SLUG_SCHEMA,
      storyboard: z
        .record(z.string(), z.unknown())
        .describe('Complete declarative StoryboardSchema JSON object ({ id, theme, title?, shots: [...] })'),
      coverConfig: z.record(z.string(), z.unknown()).optional().describe('Optional updated cover.json for 4:3 & 3:4 covers'),
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  },
  async ({ slug, storyboard, coverConfig }, extra) => {
    let validatedStoryboard: ReturnType<typeof StoryboardSchema.parse>;
    try {
      validatedStoryboard = validateConfigStrict(StoryboardSchema, storyboard, 'storyboard');
      if (validatedStoryboard.id !== slug) {
        throw new Error(`storyboard.id '${validatedStoryboard.id}' must match slug '${slug}'`);
      }
      if (!loadThemePackById(validatedStoryboard.theme)) {
        const available = listThemePacks()
          .map((p) => p.id)
          .join(', ');
        throw new Error(`Unknown theme '${validatedStoryboard.theme}' (available: ${available})`);
      }
      if (coverConfig) {
        validateConfigStrict(CoverConfigSchema, coverConfig, 'coverConfig');
      }
    } catch (err) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: `[vellum] storyboard validation failed: ${err instanceof Error ? err.message : String(err)}`,
          },
        ],
      };
    }

    const epDir = episodePath(slug);
    const sbPath = path.join(epDir, 'storyboard.json');
    const coverPath = path.join(epDir, 'cover.json');

    await fs.mkdir(epDir, { recursive: true });

    let prevSb: string | null = null;
    try {
      prevSb = await fs.readFile(sbPath, 'utf-8');
    } catch {
      prevSb = null;
    }

    let prevCover: string | null = null;
    if (coverConfig) {
      try {
        prevCover = await fs.readFile(coverPath, 'utf-8');
      } catch {
        prevCover = null;
      }
    }

    writeFileAtomic(sbPath, JSON.stringify(validatedStoryboard, null, 2) + '\n');
    if (coverConfig) {
      writeFileAtomic(coverPath, JSON.stringify(coverConfig, null, 2) + '\n');
    }

    const auditResult = attachStructuredJson(await runVellum(['audit', slug, '--json'], 300_000, extra.signal));
    if (auditResult.isError) {
      if (prevSb !== null) {
        writeFileAtomic(sbPath, prevSb);
      } else {
        await fs.rm(sbPath, { force: true });
      }
      if (coverConfig) {
        if (prevCover !== null) {
          writeFileAtomic(coverPath, prevCover);
        } else {
          await fs.rm(coverPath, { force: true });
        }
      }
      const prevText = (auditResult.content[0] as { text: string } | undefined)?.text ?? '';
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: `[vellum] ROLLED BACK storyboard.json${coverConfig ? ' + cover.json' : ''} because audit failed (previous files preserved).\n${prevText}`,
          },
        ],
      };
    }

    return auditResult;
  },
);

server.registerTool(
  'vellum_audit',
  {
    description: 'Run static, schema, asset, subtitle, dead-air, geo-compliance, cover, and TypeScript QA checks on an episode.',
    inputSchema: {
      slug: SLUG_SCHEMA,
      skipTsc: z.boolean().optional(),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async ({ slug, skipTsc }, extra) => {
    const args = ['audit', slug, '--json'];
    if (skipTsc) args.push('--skip-tsc');
    return attachStructuredJson(await runVellum(args, 300_000, extra.signal));
  },
);

server.registerTool(
  'vellum_render_covers',
  {
    description:
      'Render topic-tailored 4:3 (1660x1242) and 3:4 (1242x1660) editorial cover pack into outputs/<slug>/master/ and return inline images for visual review.',
    inputSchema: {
      slug: SLUG_SCHEMA,
      includeImages: z.boolean().optional().default(true),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async ({ slug, includeImages }, extra) => {
    const result = await runVellum(['covers', slug], 600_000, extra.signal);
    if (!includeImages) return result;
    return withImages(result, [
      { label: 'cover_4x3.jpg', path: path.join(ROOT, 'outputs', slug, 'master', 'cover_4x3.jpg') },
      { label: 'cover_3x4.jpg', path: path.join(ROOT, 'outputs', slug, 'master', 'cover_3x4.jpg') },
    ]);
  },
);

server.registerTool(
  'vellum_render_preview',
  {
    description:
      'Render fast 540x960 @ 30fps review cut + Adaptive Beat-Anchor Overview QC sheet into outputs/<slug>/preview/.',
    inputSchema: {
      slug: SLUG_SCHEMA,
      includeOverviewImage: z.boolean().optional().default(true),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async ({ slug, includeOverviewImage }, extra) => {
    const result = await runVellum(['preview', slug], 900_000, extra.signal);
    if (!includeOverviewImage) return result;
    return withImages(result, [
      { label: `${slug}_beat_overview.jpg`, path: path.join(ROOT, 'outputs', slug, 'preview', `${slug}_beat_overview.jpg`) },
    ]);
  },
);

server.registerTool(
  'vellum_inspect_frames',
  {
    description:
      'Extract a targeted high-fps motion strip or cropped region from preview/master over [startSec, endSec] for surgical multimodal QC.',
    inputSchema: {
      slug: SLUG_SCHEMA,
      startSec: z.number().min(0),
      endSec: z.number().min(0),
      fps: z.number().min(0.5).max(12).optional().default(3),
      crop: CROP_SCHEMA.optional().describe('Optional ffmpeg crop W:H:X:Y (integers only)'),
      source: z.enum(['auto', 'preview', 'master']).optional().default('auto'),
      includeImage: z.boolean().optional().default(true),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async ({ slug, startSec, endSec, fps, crop, source, includeImage }, extra) => {
    const args = ['inspect', slug, '--start', String(startSec), '--end', String(endSec), '--fps', String(fps), '--source', source];
    if (crop) args.push('--crop', crop);
    const result = await runVellum(args, 600_000, extra.signal);
    if (!includeImage) return result;

    // Mirrors `motionStripOutputPath()` in engine/cli/inspect.ts.
    const end = endSec <= startSec ? startSec + 1.0 : endSec;
    const tag = `${startSec.toFixed(1)}_${end.toFixed(1)}`.replace(/\./g, 'p');
    return withImages(result, [
      { label: `inspect_${tag}.jpg`, path: path.join(ROOT, 'outputs', slug, 'preview', `inspect_${tag}.jpg`) },
    ]);
  },
);

server.registerTool(
  'vellum_generate_art',
  {
    description:
      'Generate style-locked 4-color dip-pen illustrations via pluggable image provider (openai/gemini/fal/manual) directly into episodes/<slug>/raw_art/ and run lossless cutout matting. Use in text-only harnesses so core illustrations are NEVER skipped.',
    inputSchema: {
      slug: SLUG_SCHEMA,
      provider: z.enum(['auto', 'openai', 'gemini', 'fal', 'manual']).optional().default('auto'),
      only: z.string().optional(),
      force: z.boolean().optional(),
      dryRun: z.boolean().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  async ({ slug, provider, only, force, dryRun }, extra) => {
    const args = ['art', slug, '--provider', provider, '--json'];
    if (only) args.push('--only', only);
    if (force) args.push('--force');
    if (dryRun) args.push('--dry-run');
    return runVellum(args, 600_000, extra.signal);
  },
);

server.registerTool(
  'vellum_animate_assets',
  {
    description:
      'Generate locked-camera 2D I2V animated loops (`video_scene`) and transparent 12fps VP9 `.webm` sprites (`video_sprite`) via pluggable provider (comfyui/fal/kling/seedance/manual) and sync into `<AnimatedPlate>`.',
    inputSchema: {
      slug: SLUG_SCHEMA,
      provider: z.enum(['auto', 'comfyui', 'fal', 'kling', 'seedance', 'manual']).optional().default('auto'),
      only: z.string().optional(),
      force: z.boolean().optional(),
      dryRun: z.boolean().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  async ({ slug, provider, only, force, dryRun }, extra) => {
    const args = ['animate', slug, '--provider', provider, '--json'];
    if (only) args.push('--only', only);
    if (force) args.push('--force');
    if (dryRun) args.push('--dry-run');
    return runVellum(args, 900_000, extra.signal);
  },
);

server.registerTool(
  'vellum_render_master',
  {
    description:
      'Render final 1440x2560 (QHD / 2K portrait) @ 60fps streaming master with EBU R128 loudness verification (-14 LUFS / <= -1.5 dBTP) plus 4:3 & 3:4 editorial covers.',
    inputSchema: {
      slug: SLUG_SCHEMA,
      skipPreviewCheck: z.boolean().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async ({ slug, skipPreviewCheck }, extra) => {
    const args = ['master', slug];
    if (skipPreviewCheck) args.push('--skip-preview-check');
    return runVellum(args, 1_800_000, extra.signal);
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[vellum-mcp] fatal:', err);
  process.exit(1);
});
