# AGENTS.md — Vellum Studio

Operator contract for any agent (or human) working in this repository.

Vellum Studio is a **deterministic compiler**, not a generative black box: a validated
`storyboard.json` (or a custom `Episode.tsx`) plus a ThemePack goes in, a
`1440×2560 @60fps` film comes out. Your job is to author inputs and read the QA
output; the engine owns every pixel.

> **Standalone project.** Vellum Studio was extracted from a bilingual etymology channel
> and is now independent. The `en-zh` subtitle default, the 9:16 frame, and the parchment
> ThemePack are inherited *defaults* — palette and topic are fully configurable, and nothing
> here is tied to a particular brand or channel. The one hard-coded language limit is the
> subtitle cue schema (`en` + `zh` only).

> **Read this before touching an episode.** The rules below are enforced by
> `engine/cli/audit.ts`. Violating one is not a style disagreement — `audit` will fail,
> or worse, pass and ship a bad frame.

---

## 1. The one thing that matters

`pnpm vellum <cmd>` is the **only** thing that produces output. There is no skill, no
prompt, and no MCP call that renders a frame on its own — the MCP server is a typed
`execFile` wrapper around the same CLI. If you cannot run the CLI, you cannot make a
film.

---

## 2. Hard invariants (enforced by `vellum audit`)

### 2.1 ThemePacks, not hardcoded style

- Pick a pack from `themes/*/theme.json`: `vellum-classic` (warm dip-pen parchment) or
  `economist-clean` (crisp flat editorial). Inspect with `pnpm vellum themes`.
- **Never hardcode `F.*` fonts in a custom `Episode.tsx`.** That is exactly what made
  every early episode look identical. Use `getThemeFonts(...)` or the
  `storyboard.fontTheme` field.
- Type and colour are **independent**: `storyboard.fontTheme` overrides the pack's
  pairing with `classic` / `letterpress` / `editorial` / `lapidary` / `literary` / `folio` while
  keeping the palette and art direction.
- Prefer the **declarative `storyboard.json`** path. Only `pnpm vellum eject <slug>` to
  custom TSX when you genuinely need bespoke physics.

### 2.2 Camera and transition are choices, not defaults

Every shot takes:

- `camera`: `push_in` (default) · `pull_out` · `pan_left` · `pan_right` · `pan_up` ·
  `pan_down` · `none`
- `transition`: `fade` (default) · `whipLeft` · `whipRight` · `whipUp` · `iris` ·
  `inkWipe`

Camera moves are **one-directional and eased** — never an oscillation. A periodic
`sin()` drift is a hand-held shake, not a dolly, and it reads as the whole picture
vibrating. A shot with neither a move nor animated type is what reads as a slide deck.

### 2.3 Asset tier routing

| Kind | Use for | Notes |
|---|---|---|
| `svg_cutout` | flat graphic icons, objects | `vtracer` default, or `unlimited-svg` with visual QC |
| `cutout` | rich illustrated props | PNG with alpha, white-matte decontaminated |
| `scene` | full 9:16 background plates | upper 55% kept clean for type |
| `video_scene` | I2V background loop | optional — may be skipped |
| `video_sprite` | living characters, animals, cloth, flame | 12fps VP9 alpha `.webm` |

Every static illustration inherits its ThemePack's `artStyle.imagePromptPrefix`
automatically in `vellum art`. **Never mark a core static `cutout` / `scene` as
`optional: true`** just to bypass missing art — only I2V upgrades may be optional.

### 2.4 IRON LAW — no code-drawn limbs, no static bobbing

- **Never** draw human or animal limbs/bodies as raw SVG paths.
- **Never** fake walking or sailing by bobbing a static cutout with `Math.sin(t)`.
- Living characters, animals, flames and billowing sails **must** be
  `kind: "video_sprite"`, compiled via `pnpm vellum animate <slug> --provider comfyui`
  (local ComfyUI MiniMax H3, `first_frame === last_frame` for a seamless loop) or a
  cloud I2V provider (`fal` / `kling` / `seedance` / `manual`).

This is also a `ThemePack.rules.forbidCodeDrawnCharacters` setting, and `audit` now
enforces it.

### 2.5 Narrative depth and sound

- Production episodes run **8–18 beats, 20–58s**. `audit` fails below 8 beats or 20s.
- Pure narration plus the 8-sound foley kit: `whoosh` · `card` · `quill` · `tick` ·
  `pop` · `drop` · `sparkle` · `chime`. **Zero BGM.**
- No dead air: gaps over 1.35s between beats fail.
- Subtitles: English ≤10 words, Chinese ≤22 characters per cue.

### 2.6 Borderless maps only

- Compile with `pnpm vellum map <slug>` from `world-atlas/land-50m.json`.
- Political border datasets (`world-atlas/countries-*`) are **rejected** by both the
  compiler and `audit`.
- `preset`: `economist_flat` · `nautical_chart` · `woodcut_atlas`, plus `edgeFadePx`.
- Mode D storybook maps (`coastSmooth > 0`) need crisp `coastWidth >= 3.5` and
  `inlandFeather: 1.8–4.0`.

### 2.7 Covers are part of the deliverable

Declare `episodes/<slug>/cover.json` (`book_folio` · `atlas_poster` · `night_folio`)
so `pnpm vellum covers <slug>` emits `cover_4x3.jpg` (`1660×1242`) and `cover_3x4.jpg`
(`1242×1660`).

### 2.8 Two-pass visual QC before `master`

1. `pnpm vellum preview <slug>` → 540p30 cut + `beat_overview.jpg`.
2. **Look at it.** Inspect `beat_overview.jpg`, `asset_review_sheet.jpg` and both
   covers with vision before rendering the master.

`audit` also reports two heuristics — treat both as blocking:

- **`Motion:` warning** — too much of the cut is near-static (10fps grayscale
  frame-difference). The film reads as a slide deck.
- **`Layout:` warning** — two type bands overlap inside one `<Scene>`.

They are warnings because they are heuristics; they are still right far more often
than they are wrong.

---

## 3. Production loop

| Step | CLI | Output |
|---|---|---|
| 1. Scaffold | `pnpm vellum init <slug> --theme <id>` | `episodes/<slug>/` |
| 2. Audio first | `pnpm vellum audio <slug>` | `-14 LUFS` `soundtrack.mp3` + 60fps `timing.generated.ts` |
| 3. Art & sprites | `pnpm vellum art / animate / assets <slug>` | Theme-locked `raw_art/`, RGBA/SVG cutouts, 12fps VP9 `.webm` |
| 4. Map | `pnpm vellum map <slug>` | Borderless map plates |
| 5. Author & gate | `pnpm vellum audit <slug>` | `storyboard.json` or `Episode.tsx` + QA result |
| 6. QC | `pnpm vellum preview / inspect <slug>` | 540p30 cut + Beat-Anchor Overview + motion strips |
| 7. Ship | `pnpm vellum covers / master <slug>` | 2K60 master + 4:3 & 3:4 covers |

MCP equivalents are the same verbs with a `vellum_` prefix
(`vellum_build_audio`, `vellum_render_preview`, …). Resources:
`vellum://themes` · `vellum://kit-api` · `vellum://shared-props`.

---

## 4. Craft rules that prevent silent failures

- **Measure geometry, never eyeball it.** Read exact PNG pixel coordinates in Python
  before anchoring a prop joint. Layer fluid/chains behind the prop lip.
- **Decontaminate white mattes.** Every white-background cutout and sprite goes
  through inverse-over colour decontamination in `process_assets.py`, so dark ink
  outlines stay clean on dark backdrops.
- **Keep the parchment quiet.** `grain <= 0.08`, `boilFps = 0`, `inkBleed = false`, no
  hard `WebkitTextStroke` sticker outlines.
- **Verify text placement by number.** A 122px display word has a descender reaching
  ~1.08× its size below the box top. Put rules and captions below that, not on it.

---

## 5. Repo conventions

- TypeScript only for anything on the render/CLI/MCP path. Python is confined to the
  isolated media compilers (`engine/python/`).
- New providers go behind the existing `resolve*Provider` seams; add the key to
  `.env.example` and to the pattern list in `scrubbedEnv` if it ends in `_API_KEY`.
- Every behaviour change needs a test in `tests/`. `pnpm test` must stay green.
- **ESLint carries exactly one rule: `@typescript-eslint/no-floating-promises`.** It
  exists because a dropped async rejection (an episode write, an ffmpeg call) fails
  silently in a way `tsc --strict` cannot see. Do not grow the rule set — the type
  checker and the `audit` gates already cover what a normal lint config would catch.
  Prettier is intentionally absent; formatting is consistent by convention.
- `outputs/` and user episode media are gitignored. Only the seed episodes
  (`candidate`, `sugar`) ship with compiled media.
