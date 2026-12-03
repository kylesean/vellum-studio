/**
 * Runtime Zod schemas mirroring `schemas/{audio,assets,map,cover}.schema.json`.
 * Used by CLI compilers, `auditEpisode()`, and the headless MCP server so invalid
 * configs or path-traversal payloads fail fast before reaching Python or FFmpeg.
 */
import { z } from 'zod';
import { BEAT_ID_RE, validateApiBaseUrl } from './paths';

const SLUG_RE = /^[a-z0-9][a-z0-9_]{0,48}$/;
const SCRATCH_SLUG_RE = /^_?[a-z0-9][a-z0-9_]{0,48}$/;
const ASSET_ID_RE = /^[a-z0-9][a-z0-9_]{0,60}$/;
const HEX_COLOR_RE = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;

const ApiBaseUrlSchema = z
  .string()
  .refine(
    (val) => {
      try {
        validateApiBaseUrl(val);
        return true;
      } catch {
        return false;
      }
    },
    { message: 'baseUrl must be https:// or local loopback http:// (localhost/127.0.0.1/::1)' },
  );

const CueSchema = z.strictObject({
  en: z.string().min(1),
  zh: z.string().min(1),
});

const BeatSchema = z
  .strictObject({
    id: z.string().regex(BEAT_ID_RE, 'Beat id must match ^[a-z0-9][a-z0-9_]{0,39}$').optional(),
    pauseBefore: z.number().min(0).max(1.25).optional(),
    en: z.string().min(1),
    zh: z.string().optional(),
    subEn: z.string().optional(),
    model: z.string().optional(),
    voice: z.string().optional(),
    rate: z.string().optional(),
    pitch: z.string().optional(),
    speed: z.number().min(0.25).max(4.0).optional(),
    language: z.string().optional(),
    ttsProvider: z
      .enum(['edge', 'openai', 'openai-compatible', 'gemini-tts', 'gemini', 'fish-audio', 'fish', 'local'])
      .optional(),
    atempo: z.number().min(0.5).max(2.0).optional(),
    audioFile: z.string().min(1).optional(),
    silent: z.boolean().optional(),
    durationSec: z.number().min(0.4).max(30).optional(),
    cues: z.array(CueSchema).min(1).optional(),
  })
  .refine((b) => Boolean(b.silent) || typeof b.zh === 'string' || (Array.isArray(b.cues) && b.cues.length > 0), {
    message: 'Each beat must specify either `zh` or non-empty `cues` (unless silent: true)',
  });

const SfxSchema = z.strictObject({
  kind: z
    .enum([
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
    ])
    .optional(),
  file: z.string().min(1).optional(),
  beatId: z.string().regex(BEAT_ID_RE, 'SFX beatId must match ^[a-z0-9][a-z0-9_]{0,39}$').optional(),
  anchor: z.enum(['start', 'end']).optional(),
  word: z.string().min(1).optional(),
  occurrence: z.number().int().min(1).max(20).optional(),
  offsetSec: z.number().optional(),
  atSec: z.number().min(0).optional(),
  gain: z.number().min(0).max(2.5).optional(),
  pan: z.number().min(-1).max(1).optional(),
  pitchSemis: z.number().min(-6).max(6).optional(),
});

export function buildAudioSchema(allowScratchSlug = false) {
  return z.strictObject({
    $schema: z.string().optional(),
    id: z.string().regex(allowScratchSlug ? SCRATCH_SLUG_RE : SLUG_RE, 'Invalid episode slug'),
    fps: z.literal(60).optional(),
    language: z.string().optional(),
    voice: z.string().optional(),
    voiceRate: z.string().optional(),
    tailSec: z.number().min(0).max(6).optional(),
    roomTone: z.boolean().optional(),
    roomToneDb: z.number().min(-72).max(-36).optional(),
    silent: z.boolean().optional(),
    mode: z.enum(['narrated', 'visual', 'silent', 'sfx-only']).optional(),
    tts: z
      .strictObject({
        provider: z
          .enum(['edge', 'openai', 'openai-compatible', 'gemini-tts', 'gemini', 'fish-audio', 'fish', 'local', 'silent', 'none', 'visual'])
          .optional(),
        baseUrl: ApiBaseUrlSchema.optional(),
        model: z.string().optional(),
        voice: z.string().optional(),
        rate: z.string().optional(),
        pitch: z.string().optional(),
        speed: z.number().min(0.25).max(4.0).optional(),
        atempo: z.number().min(0.5).max(2.0).optional(),
        style: z.string().optional(),
        referenceId: z.string().optional(),
        apiKey: z.string().optional(),
        dir: z.string().min(1).optional(),
      })
      .optional(),
    asr: z
      .strictObject({
        provider: z
          .enum(['faster-whisper', 'openai-whisper', 'openai', 'groq', 'external', 'none', 'proportional'])
          .optional(),
        baseUrl: ApiBaseUrlSchema.optional(),
        model: z.string().optional(),
        device: z.string().optional(),
        computeType: z.string().optional(),
        language: z.string().optional(),
        file: z.string().min(1).optional(),
      })
      .optional(),
    beats: z.array(BeatSchema).min(1),
    sfx: z.array(SfxSchema).optional(),
  });
}

export const AudioConfigSchema = buildAudioSchema(false);

export function buildAssetsSchema(allowScratchSlug = false) {
  return z.strictObject({
    $schema: z.string().optional(),
    id: z.string().regex(allowScratchSlug ? SCRATCH_SLUG_RE : SLUG_RE, 'Invalid episode slug'),
    theme: z.string().min(1).optional(),
    stylePreamble: z.string().optional(),
    customStyle: z.boolean().optional(),
    image: z
      .strictObject({
        provider: z.enum(['auto', 'openai', 'gemini', 'fal', 'manual']).optional(),
        model: z.string().optional(),
        baseUrl: ApiBaseUrlSchema.optional(),
      })
      .optional(),
    video: z
      .strictObject({
        provider: z.enum(['auto', 'comfyui', 'fal', 'kling', 'seedance', 'manual']).optional(),
        model: z.string().optional(),
        baseUrl: ApiBaseUrlSchema.optional(),
        workflowPath: z.string().min(1).optional(),
        durationSec: z.number().min(2).max(10).optional(),
        steps: z.number().int().min(1).max(30).optional(),
        dwd: z.boolean().optional(),
      })
      .optional(),
    assets: z.array(
      z.strictObject({
        id: z.string().regex(ASSET_ID_RE, 'Asset id must match ^[a-z0-9][a-z0-9_]{0,60}$'),
        kind: z.enum(['cutout', 'svg_cutout', 'scene', 'video_scene', 'video_sprite']),
        target: z.string().min(1),
        aspect: z.string().optional(),
        optional: z.boolean().optional(),
        reusable: z.boolean().optional(),
        crop: z.boolean().optional(),
        clearHoles: z.boolean().optional(),
        pad: z.number().int().min(0).optional(),
        whiteThresh: z.number().int().min(180).max(255).optional(),
        vectorize: z.enum(['vtracer', 'unlimited-svg', 'auto']).optional(),
        usvgTemperature: z.number().min(0).max(1).optional(),
        maxMaePct: z.number().min(0.5).max(30).optional(),
        minIou: z.number().min(0.5).max(1).optional(),
        fps: z.number().int().min(4).max(60).optional(),
        loop: z.boolean().optional(),
        baseFrame: z.string().min(1).optional(),
        paletteLock: z.boolean().optional(),
        inkThickenPx: z.number().int().min(0).max(6).optional(),
        notes: z.string().optional(),
        prompt: z.string().optional(),
      }),
    ),
  });
}

export const AssetsConfigSchema = buildAssetsSchema(false);

export const MapConfigSchema = z.strictObject({
  $schema: z.string().optional(),
  preset: z.enum(['economist_flat', 'nautical_chart', 'woodcut_atlas', 'carved_atlas']).optional(),
  width: z.number().int().min(256).optional(),
  height: z.number().int().min(256).optional(),
  source: z.string().min(1).optional(),
  sourceObject: z.string().min(1).optional(),
  preserveIslands: z.boolean().optional(),
  waterlineRipples: z.boolean().optional(),
  reliefContours: z.boolean().optional(),
  reliefShadeColor: z.string().regex(HEX_COLOR_RE, 'Expected #RGB or #RRGGBB hex color').optional(),
  reliefStrokeColor: z.string().regex(HEX_COLOR_RE, 'Expected #RGB or #RRGGBB hex color').optional(),
  rippleColor: z.string().regex(HEX_COLOR_RE, 'Expected #RGB or #RRGGBB hex color').optional(),
  bbox: z
    .strictObject({
      lon0: z.number().min(-180).max(180),
      lon1: z.number().min(-180).max(180),
      lat0: z.number().min(-85).max(85),
      lat1: z.number().min(-85).max(85),
    })
    .refine((b) => b.lon0 !== b.lon1 && b.lat0 < b.lat1, {
      message: 'bbox requires lon0 !== lon1 (non-zero width; lon0 > lon1 wraps antimeridian) and lat0 < lat1',
    }),
  seaColor: z.string().regex(HEX_COLOR_RE, 'Expected #RGB or #RRGGBB hex color').optional(),
  landColor: z.string().regex(HEX_COLOR_RE, 'Expected #RGB or #RRGGBB hex color').optional(),
  coastSmooth: z.number().min(0).optional(),
  coastVariation: z.number().min(0).max(0.6).optional(),
  edgeFadePx: z.number().min(0).max(600).optional(),
  minIslandArea: z.number().int().min(0).optional(),
  coastStroke: z.string().regex(HEX_COLOR_RE, 'Expected #RGB or #RRGGBB hex color').nullable().optional(),
  coastWidth: z.number().min(0.5).optional(),
  coastOpacity: z.number().min(0).max(1).optional(),
  baseFile: z.string().min(1),
  coastFile: z.string().min(1).optional(),
  zones: z
    .array(
      z.strictObject({
        name: z.string().min(1),
        file: z.string().min(1),
        color: z.string().regex(HEX_COLOR_RE, 'Expected #RGB or #RRGGBB hex color'),
        inlandFeather: z.number().min(0).optional(),
        wobblePx: z.number().min(0).optional(),
        opacity: z.number().min(0).max(1).optional(),
        polygons: z.array(z.array(z.tuple([z.number(), z.number()]))),
      }),
    )
    .optional(),
});

export const CoverConfigSchema = z
  .strictObject({
    $schema: z.string().optional(),
    archetype: z.enum(['book_folio', 'atlas_poster', 'night_folio']),
    fontTheme: z.enum(['classic', 'letterpress', 'editorial', 'lapidary', 'literary', 'folio']).optional(),
    eyebrow: z.string().min(1),
    heroWord: z.string().min(1),
    zhTitle: z.string().min(1).optional(),
    enTitle: z.string().min(1).optional(),
    zhSubtitle: z.string().optional(),
    enSubtitle: z.string().optional(),
    etymologyChain: z.string().optional(),
    heroImage: z.string().min(1),
    companionImage: z.string().min(1).optional(),
    companionPosition: z.enum(['bottom-right', 'bottom-left', 'top-right']).optional(),
    backdropImage: z.string().min(1).optional(),
    backdropOverlay: z.string().optional(),
    backdropTransform: z.string().optional(),
    footerNote: z.string().optional(),
  })
  .refine((c) => Boolean(c.zhTitle || c.enTitle), {
    message: 'cover.json must specify either `zhTitle` or `enTitle`',
  });

export const ThemePackSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,48}$/),
  name: z.string().min(1),
  description: z.string().min(1),
  fontTheme: z.enum(['classic', 'letterpress', 'editorial', 'lapidary', 'literary', 'folio']),
  palette: z.strictObject({
    paper: z.string().regex(HEX_COLOR_RE),
    paperWarm: z.string().regex(HEX_COLOR_RE),
    ink: z.string().regex(HEX_COLOR_RE),
    inkMuted: z.string().regex(HEX_COLOR_RE),
    accent: z.string().regex(HEX_COLOR_RE),
    secondary: z.string().regex(HEX_COLOR_RE),
    ochre: z.string().regex(HEX_COLOR_RE),
    night: z.string().regex(HEX_COLOR_RE),
    nightInk: z.string().regex(HEX_COLOR_RE),
    nightAccent: z.string().regex(HEX_COLOR_RE),
  }),
  surface: z.strictObject({
    grain: z.number().min(0).max(0.25),
    vignette: z.number().min(0).max(0.35),
  }),
  subtitleLayout: z.enum(['en-zh', 'zh-en', 'en', 'zh', 'none']),
  mapPreset: z.enum(['economist_flat', 'nautical_chart', 'woodcut_atlas', 'carved_atlas']),
  artStyle: z.strictObject({
    imagePromptPrefix: z.string().min(10),
    videoPromptPrefix: z.string().min(10),
    vectorizeDefault: z.enum(['vtracer', 'unlimited-svg', 'auto']),
    spriteFps: z.number().int().min(6).max(30),
  }),
  rules: z.strictObject({
    forbidCodeDrawnCharacters: z.boolean(),
    maxDarkCurtainRatio: z.number().min(0).max(1),
  }),
});

/**
 * Camera move presets. Deliberately an enum, not free coordinates: a weak model
 * should pick a move, not author a dolly. Each preset is a one-directional,
 * eased travel — never an oscillation.
 */
export const CAMERA_PRESETS = ['none', 'push_in', 'pull_out', 'pan_left', 'pan_right', 'pan_up', 'pan_down'] as const;
export type CameraPreset = (typeof CAMERA_PRESETS)[number];

/** Shot-to-shot transition presets, mapped onto `MotionTransition` enter kinds. */
export const TRANSITION_PRESETS = ['fade', 'whipLeft', 'whipRight', 'whipUp', 'iris', 'inkWipe', 'brickWipe'] as const;
export type TransitionPreset = (typeof TRANSITION_PRESETS)[number];

/** Ambient atmospheric secondary-motion presets, mapped onto `AmbientParticles`. */
export const PARTICLE_PRESETS = ['none', 'dust', 'leaves', 'seaMist', 'sparks'] as const;
export type ParticlePreset = (typeof PARTICLE_PRESETS)[number];

/** 12fps cel-step prop motion presets for inanimate props (`LivingProp`). */
export const PROP_MOTION_PRESETS = ['none', 'float', 'sail', 'trot', 'pendulum', 'breathe'] as const;
export type PropMotionPreset = (typeof PROP_MOTION_PRESETS)[number];

const BaseShotFields = {
  beats: z.array(z.string().regex(BEAT_ID_RE)).min(1),
  topCaption: z.string().optional(),
  eyebrow: z.string().optional(),
  dark: z.boolean().optional(),
  /** Virtual-camera move for this shot. Default `push_in`. */
  camera: z.enum(CAMERA_PRESETS).optional(),
  /** How this shot enters. Default `fade`. */
  transition: z.enum(TRANSITION_PRESETS).optional(),
  /** Optional portal glyph for typographic iris entrance (`GlyphIris`). */
  irisGlyph: z.string().min(1).max(4).optional(),
  /** Optional atmospheric secondary-motion particles (`AmbientParticles`). Default `none`. */
  particles: z.enum(PARTICLE_PRESETS).optional(),
};

export const ShotSchema = z.discriminatedUnion('type', [
  z.strictObject({
    ...BaseShotFields,
    type: z.literal('title_hook'),
    heroWord: z.string().min(1),
    accentSuffix: z.string().optional(),
    secondaryWord: z.string().optional(),
    asset: z.string().min(1).optional(),
    videoAsset: z.string().min(1).optional(),
    propMotion: z.enum(PROP_MOTION_PRESETS).optional(),
    underline: z.boolean().optional(),
  }),
  z.strictObject({
    ...BaseShotFields,
    type: z.literal('glyph_evolution'),
    mode: z.enum(['merge', 'hop', 'superscript', 'strike', 'bracket']),
    left: z.string().optional(),
    right: z.string().optional(),
    result: z.string().optional(),
    prefix: z.string().optional(),
    first: z.string().optional(),
    second: z.string().optional(),
    suffix: z.string().optional(),
    base: z.string().optional(),
    midDrop: z.string().optional(),
    sup: z.string().optional(),
    text: z.string().optional(),
    root: z.string().optional(),
    label: z.string().optional(),
    eraLabel: z.string().optional(),
  }),
  z.strictObject({
    ...BaseShotFields,
    type: z.literal('pattern_matrix'),
    rows: z
      .array(
        z.strictObject({
          left: z.string().min(1),
          right: z.string().min(1),
          highlightTail: z.boolean().optional(),
          hero: z.boolean().optional(),
        }),
      )
      .min(2)
      .max(6),
  }),
  z.strictObject({
    ...BaseShotFields,
    type: z.literal('split_curtain'),
    topLabel: z.string().min(1),
    topWord: z.string().min(1),
    topAsset: z.string().min(1).optional(),
    topVideoAsset: z.string().min(1).optional(),
    bottomLabel: z.string().min(1),
    bottomWord: z.string().min(1),
    bottomAsset: z.string().min(1).optional(),
    bottomVideoAsset: z.string().min(1).optional(),
    propMotion: z.enum(PROP_MOTION_PRESETS).optional(),
  }),
  z.strictObject({
    ...BaseShotFields,
    type: z.literal('hero_prop_stage'),
    headline: z.string().optional(),
    subLabel: z.string().optional(),
    asset: z.string().min(1).optional(),
    videoAsset: z.string().min(1).optional(),
    propMotion: z.enum(PROP_MOTION_PRESETS).optional(),
    assetWidth: z.number().int().min(180).max(960).optional(),
    glideX: z.tuple([z.number(), z.number()]).optional(),
  }),
  z.strictObject({
    ...BaseShotFields,
    type: z.literal('archival_quote'),
    quote: z.string().min(1),
    source: z.string().min(1),
    heroWord: z.string().optional(),
  }),
  z.strictObject({
    ...BaseShotFields,
    type: z.literal('diagram_stage'),
    diagram: z.enum(['semantic_ladder', 'sundial', 'constellation', 'pronunciation_wave', 'tally_marks', 'thermometer', 'equation']),
    title: z.string().optional(),
    steps: z
      .array(z.strictObject({ label: z.string().min(1), era: z.string().optional(), highlight: z.boolean().optional() }))
      .optional(),
    hourIndex: z.number().int().min(0).max(11).optional(),
    tallyCount: z.number().int().min(1).max(100).optional(),
    stars: z.array(z.strictObject({ x: z.number(), y: z.number(), r: z.number().optional(), label: z.string().optional() })).optional(),
    edges: z.array(z.tuple([z.number().int(), z.number().int()])).optional(),
    gaugeLevel: z.number().min(0).max(1).optional(),
    gaugeInverted: z.boolean().optional(),
    gaugeMinLabel: z.string().optional(),
    gaugeMaxLabel: z.string().optional(),
    gaugeTicks: z.array(z.string().min(1)).optional(),
    equationStages: z
      .array(
        z.strictObject({
          offsetFrames: z.number().int().min(0).optional(),
          label: z.string().optional(),
          note: z.string().optional(),
          tokens: z.array(
            z.strictObject({
              id: z.string().min(1),
              text: z.string().min(1),
              accent: z.boolean().optional(),
              strike: z.boolean().optional(),
              sup: z.string().optional(),
            }),
          ).min(1),
        }),
      )
      .min(1)
      .optional(),
  }),
  z.strictObject({
    ...BaseShotFields,
    type: z.literal('map_journey'),
    mapBase: z.string().min(1),
    mapZones: z.array(z.string().min(1)).optional(),
    pins: z
      .array(
        z.strictObject({
          x: z.number().min(0).max(1080),
          y: z.number().min(0).max(1920),
          label: z.string().min(1),
          sub: z.string().optional(),
          accent: z.boolean().optional(),
        }),
      )
      .optional(),
    route: z.array(z.tuple([z.number().min(0).max(1080), z.number().min(0).max(1920)])).min(2).optional(),
    travelerAsset: z.string().min(1).optional(),
    travelerVideoAsset: z.string().min(1).optional(),
    propMotion: z.enum(PROP_MOTION_PRESETS).optional(),
    travelerSize: z.number().int().min(60).max(480).optional(),
  }),
  z.strictObject({
    ...BaseShotFields,
    type: z.literal('scene_stage'),
    headline: z.string().optional(),
    sceneAsset: z.string().min(1).optional(),
    sceneVideoAsset: z.string().min(1).optional(),
    spriteAsset: z.string().min(1).optional(),
    spriteVideoAsset: z.string().min(1).optional(),
    propMotion: z.enum(PROP_MOTION_PRESETS).optional(),
    parallaxGround: z.boolean().optional(),
    spriteWidth: z.number().int().min(120).max(880).optional(),
    spritePath: z
      .strictObject({
        fromX: z.number(),
        fromY: z.number(),
        toX: z.number(),
        toY: z.number(),
        scaleFrom: z.number().min(0.2).max(2.5).optional(),
        scaleTo: z.number().min(0.2).max(2.5).optional(),
      })
      .optional(),
  }),
  z.strictObject({
    ...BaseShotFields,
    type: z.literal('closing_callback'),
    heroWord: z.string().min(1),
    secondaryWord: z.string().optional(),
    tagline: z.string().optional(),
    asset: z.string().min(1).optional(),
    videoAsset: z.string().min(1).optional(),
    propMotion: z.enum(PROP_MOTION_PRESETS).optional(),
    underline: z.boolean().optional(),
  }),
  z.strictObject({
    ...BaseShotFields,
    type: z.literal('custom_scene'),
    /** Named React component exported from `episodes/<slug>/CustomScenes.tsx`. */
    component: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,48}$/),
    props: z.record(z.string(), z.unknown()).optional(),
  }),
]);

export const StoryboardSchema = z.strictObject({
  $schema: z.string().optional(),
  id: z.string().regex(SCRATCH_SLUG_RE, 'Invalid episode slug'),
  theme: z.string().min(1).default('vellum-classic'),
  /**
   * Overrides the ThemePack's font pairing without changing its palette or art
   * direction. The engine ships five sets; two ThemePacks can only reference two
   * of them, so without this field `letterpress` / `lapidary` / `literary` were
   * unreachable from configuration and only obtainable by hand-writing TSX.
   */
  fontTheme: z.enum(['classic', 'letterpress', 'editorial', 'lapidary', 'literary', 'folio']).optional(),
  subtitleLayout: z.enum(['en-zh', 'zh-en', 'en', 'zh', 'none']).optional(),
  shots: z.array(ShotSchema).min(1),
});

export type StoryboardSpec = z.infer<typeof StoryboardSchema>;
export type ShotSpec = z.infer<typeof ShotSchema>;

export function formatZodErrors(label: string, err: z.ZodError): string[] {
  return err.issues.map((issue) => {
    const loc = issue.path.length ? issue.path.join('.') : '(root)';
    return `${label} [${loc}]: ${issue.message}`;
  });
}

export function validateConfigStrict<T>(schema: z.ZodType<T>, data: unknown, label: string): T {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new Error(`Invalid ${label}:\n  - ${formatZodErrors(label, parsed.error).join('\n  - ')}`);
  }
  return parsed.data;
}
