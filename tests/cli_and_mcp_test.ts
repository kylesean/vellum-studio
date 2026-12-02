#!/usr/bin/env tsx
/**
 * End-to-end TypeScript CLI + Headless MCP Server verification suite.
 * Safe both locally (with compiled media) and in clean CI clones (empty public/episodes/).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { composeLockedI2VPrompt, renderComfyWorkflowTemplate, resolveVideoProvider } from '../engine/cli/animate';
import { composeLockedPrompt, detectOffStyleKeywords } from '../engine/cli/art';
import { alignBeatProportional, canRunAudioInPureTS } from '../engine/cli/audio';
import { auditEpisode } from '../engine/cli/audit';
import { ROOT, syncRegistry } from '../engine/cli/registry';
import { FONT_THEMES, getThemeFonts } from '../engine/src/theme';

async function main() {
  // 1. Registry + Pure-TS static audit on both migrated benchmarks
  const reg = syncRegistry();
  assert.ok(fs.existsSync(reg.path), 'episodes.generated.ts must be emitted');
  assert.ok(reg.registered.length >= 2, `expected >=2 registered episodes, got ${reg.registered.join(',')}`);
  for (const slug of ['candidate', 'sugar']) {
    const hasLocalMedia = fs.existsSync(path.join(ROOT, 'public/episodes', slug));
    const res = auditEpisode(slug, { skipTsc: true, checkMedia: hasLocalMedia });
    assert.equal(res.ok, true, `${slug} audit failed: ${res.errors.join('; ')}`);
  }
  assert.equal(canRunAudioInPureTS({ id: 'x', tts: { provider: 'openai' }, asr: { provider: 'groq' }, beats: [] }), true);
  assert.equal(canRunAudioInPureTS({ id: 'x', tts: { provider: 'local' }, asr: { provider: 'none' }, beats: [] }), true);
  assert.equal(canRunAudioInPureTS({ id: 'x', tts: { provider: 'edge' }, asr: { provider: 'faster-whisper' }, beats: [] }), false);
  const words = alignBeatProportional('Every word travels', 0.5, 1.5, 60);
  assert.equal(words.length, 3);
    assert.equal(words[0].w, 'Every');
    assert.deepEqual(Object.keys(FONT_THEMES).sort(), ['classic', 'editorial', 'folio', 'lapidary', 'letterpress', 'literary']);
    assert.equal(getThemeFonts('letterpress').display.family, 'Vellum Fell');
    assert.equal(getThemeFonts('editorial').display.family, 'Vellum Playfair');
    assert.equal(getThemeFonts('folio').display.family, 'Vellum Newsreader');
    assert.ok(detectOffStyleKeywords('watercolor crosshatching').length >= 2);
    assert.ok(composeLockedPrompt({ id: 'x', assets: [] }, { id: 'cup', kind: 'cutout', target: 'x.png', prompt: 'cup' }).includes('#FFFFFF'));
    assert.ok(
      composeLockedPrompt({ id: 'x', theme: 'economist-clean', assets: [] }, { id: 'icon', kind: 'svg_cutout', target: 'x.svg', prompt: 'icon' }).includes('Economist'),
      'ThemePack imagePromptPrefix must apply when manifest.theme is set',
    );
    assert.equal(resolveVideoProvider('auto', {}), 'manual');
    assert.equal(resolveVideoProvider('comfyui', {}), 'comfyui');
    assert.equal(resolveVideoProvider('auto', { COMFYUI_URL: 'http://127.0.0.1:8188' }), 'comfyui');
    assert.equal(resolveVideoProvider('auto', { FAL_KEY: 'k' }), 'fal');
    assert.ok(composeLockedI2VPrompt({ id: 'ship', kind: 'video_sprite', target: 'ship.webm' }).includes('#FFFFFF'));
    const hydrated = renderComfyWorkflowTemplate(
      { '1': { inputs: { text: '{{PROMPT}}', image: '{{IMAGE}}', width: '{{WIDTH}}', seed: '{{SEED}}' } } },
      { prompt: 'walk loop', image: 'ref.png', assetId: 'hero', width: 576, height: 768, length: 124, steps: 4, seed: 42 },
    ) as { '1': { inputs: { text: string; image: string; width: number; seed: number } } };
    assert.equal(hydrated['1'].inputs.text, 'walk loop');
    assert.equal(hydrated['1'].inputs.width, 576);
    assert.equal(hydrated['1'].inputs.seed, 42);
    console.log('[TS OK] syncRegistry + auditEpisode(candidate, sugar) + Zero-Python audio + fontThemes + art/I2V locks -> PASS');

  // 1b. Geo-compliance audit negative test (forbid pruning islands in sensitive waters & political borders)
  const geoProbeDir = path.join(ROOT, 'episodes', '_zz_geo_probe_tmp');
  try {
    fs.mkdirSync(geoProbeDir, { recursive: true });
    fs.writeFileSync(path.join(geoProbeDir, 'Episode.tsx'), 'export const Episode = () => null;\n');
    fs.writeFileSync(
      path.join(geoProbeDir, 'audio.json'),
      JSON.stringify({ id: '_zz_geo_probe_tmp', fps: 60, beats: [{ id: 'b01', en: 'Test beat.', zh: '测试句。' }] }) + '\n',
    );
    fs.writeFileSync(
      path.join(geoProbeDir, 'timing.generated.ts'),
      'export const FPS = 60;\nexport const TOTAL_SECONDS = 2;\nexport const TOTAL_FRAMES = 120;\nexport const BEATS = [] as const;\nexport const SUBTITLES = [];\n',
    );
    fs.writeFileSync(
      path.join(geoProbeDir, 'map.json'),
      JSON.stringify({
        baseFile: 'episodes/_zz_geo_probe_tmp/base.png',
        bbox: { lon0: 100, lon1: 125, lat0: 10, lat1: 35 },
        minIslandArea: 180,
      }),
    );
    const badRes = auditEpisode('_zz_geo_probe_tmp', { skipTsc: true, checkMedia: false });
    assert.equal(badRes.ok, false, 'Expected geo-compliance audit to block island pruning in sensitive waters');
    assert.ok(badRes.errors.some((e) => e.includes('preserveIslands')));

    fs.writeFileSync(
      path.join(geoProbeDir, 'map.json'),
      JSON.stringify({
        source: 'custom/approved_map.geojson',
        baseFile: 'episodes/_zz_geo_probe_tmp/base.png',
        bbox: { lon0: 100, lon1: 125, lat0: 10, lat1: 35 },
        preserveIslands: true,
        zones: [
          {
            name: 'region',
            file: 'episodes/_zz_geo_probe_tmp/region.png',
            color: '#AB6E5C',
            inlandFeather: 6,
            polygons: [[[110, 20], [115, 20], [115, 25], [110, 25]]],
          },
        ],
      }),
    );
    const goodRes = auditEpisode('_zz_geo_probe_tmp', { skipTsc: true, checkMedia: false });
    assert.equal(goodRes.ok, true, `Expected compliant custom map to pass, got: ${goodRes.errors.join('; ')}`);
    console.log('[TS OK] map.json geo-compliance guardrail -> PASS');
  } finally {
    fs.rmSync(geoProbeDir, { recursive: true, force: true });
  }

  // 2. Live stdio MCP server verification
  const transport = new StdioClientTransport({
    command: path.join(ROOT, 'node_modules/.bin/tsx'),
    args: [path.join(ROOT, 'mcp/server.ts')],
    cwd: ROOT,
  });
  const client = new Client({ name: 'vellum-test-client', version: '1.0.0' });
  await client.connect(transport);

  try {
    const tools = await client.listTools();
    const toolNames = tools.tools.map((t) => t.name).sort();
    for (const expected of [
      'vellum_doctor',
      'vellum_list_episodes',
      'vellum_init_episode',
      'vellum_generate_art',
      'vellum_animate_assets',
      'vellum_sync_assets',
      'vellum_build_map',
      'vellum_build_audio',
      'vellum_write_storyboard',
      'vellum_write_episode',
      'vellum_audit',
      'vellum_render_covers',
      'vellum_render_preview',
      'vellum_inspect_frames',
      'vellum_render_master',
    ]) {
      assert.ok(toolNames.includes(expected), `Missing MCP tool: ${expected}`);
    }
    const writeTool = tools.tools.find((t) => t.name === 'vellum_write_episode');
    assert.equal(writeTool?.annotations?.destructiveHint, true, 'vellum_write_episode must declare destructiveHint=true');
    const doctorTool = tools.tools.find((t) => t.name === 'vellum_doctor');
    assert.equal(doctorTool?.annotations?.readOnlyHint, true, 'vellum_doctor must declare readOnlyHint=true');
    console.log(`[MCP OK] tools (${toolNames.length}) + annotations verified: ${toolNames.join(', ')}`);

    const resources = await client.listResources();
    const uris = resources.resources.map((r) => r.uri).sort();
    for (const expected of ['vellum://kit-api', 'vellum://shared-props', 'vellum://contract', 'vellum://themes']) {
      assert.ok(uris.includes(expected), `Missing MCP resource: ${expected}`);
    }
    console.log(`[MCP OK] resources (${uris.length}): ${uris.join(', ')}`);

    const themesRes = await client.readResource({ uri: 'vellum://themes' });
    const themesJson = JSON.parse(String((themesRes.contents[0] as { text?: string }).text || '{}')) as {
      themes: Array<{ id: string }>;
      shotPrimitives: Array<{ type: string }>;
      baseShotOptions?: { particles?: string[]; propMotion?: string[] };
    };
    const themeIds = themesJson.themes.map((t) => t.id);
    assert.ok(themeIds.includes('vellum-classic') && themeIds.includes('economist-clean'), `Missing themes: ${themeIds}`);
    assert.equal(themesJson.shotPrimitives.length, 11, 'Expected 11 curated shot primitives (incl. custom_scene) in vellum://themes');
    assert.ok(themesJson.baseShotOptions?.particles?.includes('seaMist'));
    assert.ok(themesJson.baseShotOptions?.propMotion?.includes('sail'));
    console.log(`[MCP OK] vellum://themes -> ${themeIds.join(', ')} (${themesJson.shotPrimitives.length} shot primitives)`);

    // Verify vellum_write_storyboard rejects unknown theme before touching disk
    const badSbRes = await client.callTool({
      name: 'vellum_write_storyboard',
      arguments: {
        slug: 'zz_bad_sb_tmp',
        storyboard: {
          id: 'zz_bad_sb_tmp',
          theme: 'nonexistent-theme',
          shots: [{ beats: ['b01'], type: 'title_hook', heroWord: 'Test' }],
        },
      },
    });
    assert.equal(badSbRes.isError, true, 'vellum_write_storyboard must reject unknown theme');
    assert.equal(fs.existsSync(path.join(ROOT, 'episodes/zz_bad_sb_tmp')), false, 'bad storyboard must not touch disk');
    console.log('[MCP OK] vellum_write_storyboard rejects unknown theme before disk writes');

    const contractRes = await client.readResource({ uri: 'vellum://contract' });
    assert.ok(
      String((contractRes.contents[0] as { text?: string }).text || '').includes('Vellum Studio'),
      'vellum://contract content missing',
    );

    const kitRes = await client.readResource({ uri: 'vellum://kit-api' });
    const kitText = String((kitRes.contents[0] as { text?: string }).text || '');
    assert.ok(kitText.length < 18_000, `vellum://kit-api should be compact (<18KB), got ${kitText.length} bytes`);
    for (const sym of ['EditorialStage', 'DualSubtitleBar', 'LetterMorph', 'atWord', 'CoverConfig']) {
      assert.ok(kitText.includes(sym), `vellum://kit-api missing symbol ${sym}`);
    }
    console.log(`[MCP OK] vellum://kit-api compact surface (${(kitText.length / 1024).toFixed(1)} KB)`);

    const docRes = await client.callTool({ name: 'vellum_doctor', arguments: {} });
    const docText = (docRes.content as Array<{ type: string; text?: string }>)[0]?.text || '{}';
    const docJson = JSON.parse(docText) as { ok: boolean; checks: Record<string, boolean> };
    assert.equal(docJson.checks.node, true, 'node must be present');
    assert.equal(docJson.checks.ffmpeg, true, 'ffmpeg must be present');
    assert.ok(docRes.structuredContent && typeof docRes.structuredContent === 'object', 'vellum_doctor must return structuredContent');
    console.log(`[MCP OK] vellum_doctor -> ${docJson.ok ? 'READY' : 'PARTIAL (CI)'} (with structuredContent)`);

    const listRes = await client.callTool({ name: 'vellum_list_episodes', arguments: {} });
    const listText = (listRes.content as Array<{ type: string; text?: string }>)[0]?.text || '{}';
    const listJson = JSON.parse(listText) as { episodes: Array<{ slug: string }> };
    const slugs = listJson.episodes.map((e) => e.slug);
    assert.ok(slugs.includes('candidate') && slugs.includes('sugar'), `Expected candidate & sugar, got ${slugs}`);
    assert.ok(listRes.structuredContent && typeof listRes.structuredContent === 'object', 'vellum_list_episodes must return structuredContent');
    console.log(`[MCP OK] vellum_list_episodes -> ${slugs.join(', ')}`);

    const hasSugarMedia = fs.existsSync(path.join(ROOT, 'public/episodes/sugar'));
    if (hasSugarMedia) {
      const auditRes = await client.callTool({
        name: 'vellum_audit',
        arguments: { slug: 'sugar', skipTsc: true },
      });
      const auditJson = JSON.parse(
        (auditRes.content as Array<{ type: string; text?: string }>)[0]?.text || '{}',
      ) as { ok: boolean };
      assert.equal(auditJson.ok, true, 'sugar MCP audit failed');
      console.log('[MCP OK] vellum_audit(sugar) -> PASS');
    }

    const hasSugarVideo =
      fs.existsSync(path.join(ROOT, 'outputs/sugar/preview/sugar_preview_540p30.mp4')) ||
      fs.existsSync(path.join(ROOT, 'outputs/sugar/master/sugar_2k_60fps.mp4'));
    if (hasSugarVideo) {
      const inspRes = await client.callTool({
        name: 'vellum_inspect_frames',
        arguments: { slug: 'sugar', startSec: 45.2, endSec: 46.6, fps: 2.0 },
      });
      const imgBlock = (inspRes.content as Array<{ type: string; mimeType?: string; data?: string }>).find(
        (c) => c.type === 'image',
      );
      assert.ok(imgBlock && imgBlock.mimeType === 'image/jpeg' && (imgBlock.data?.length || 0) > 1000);
      console.log('[MCP OK] vellum_inspect_frames(sugar) -> returned inline JPEG image');
    }

    // Verify MCP rejects traversal configs in vellum_init_episode BEFORE touching disk
    const badInitRes = await client.callTool({
      name: 'vellum_init_episode',
      arguments: {
        slug: 'zz_bad_init_tmp',
        assetsConfig: { id: '../../../../tmp', assets: [] },
      },
    });
    assert.equal(badInitRes.isError, true, 'vellum_init_episode must reject invalid/traversal assetsConfig');
    assert.equal(fs.existsSync(path.join(ROOT, 'episodes/zz_bad_init_tmp')), false, 'bad init must not scaffold dir');
    console.log('[MCP OK] vellum_init_episode rejects traversal assetsConfig before disk writes');

    // Verify transactional rollback on vellum_write_episode when audit fails
    const txSlug = 'zz_tx_probe_tmp';
    const txDir = path.join(ROOT, 'episodes', txSlug);
    const txEpPath = path.join(txDir, 'Episode.tsx');
    const origCode = 'export const Episode = () => null;\n';
    try {
      fs.mkdirSync(txDir, { recursive: true });
      fs.writeFileSync(txEpPath, origCode);
      fs.writeFileSync(
        path.join(txDir, 'audio.json'),
        JSON.stringify({ id: txSlug, fps: 60, beats: [{ id: 'b01', en: 'Ok.', zh: '好。' }] }) + '\n',
      );
      fs.writeFileSync(
        path.join(txDir, 'timing.generated.ts'),
        'export const FPS = 60;\nexport const TOTAL_SECONDS = 2;\nexport const TOTAL_FRAMES = 120;\nexport const AUDIO_FILE = "";\nexport const BEATS = [] as const;\nexport const SUBTITLES = [];\n',
      );
      const badWriteRes = await client.callTool({
        name: 'vellum_write_episode',
        arguments: {
          slug: txSlug,
          tsxCode: 'export const Episode = () => { const bad: number = "not-a-number"; return bad; };\n',
        },
      });
      assert.equal(badWriteRes.isError, true, 'broken Episode.tsx must fail audit');
      const errTxt = (badWriteRes.content as Array<{ type: string; text?: string }>)[0]?.text || '';
      assert.ok(errTxt.includes('ROLLED BACK'), `expected rollback message, got: ${errTxt}`);
      assert.equal(fs.readFileSync(txEpPath, 'utf-8'), origCode, 'Episode.tsx must be restored intact on rollback');
      console.log('[MCP OK] vellum_write_episode rolls back cleanly on failed audit');
    } finally {
      fs.rmSync(txDir, { recursive: true, force: true });
      syncRegistry();
    }

    console.log('=== ALL TS CLI & MCP TESTS PASSED ===');
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error('[TEST FAIL]', err);
  process.exit(1);
});
