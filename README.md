# Vellum Studio

[![License: MIT](https://img.shields.io/badge/License-MIT-B83920.svg)](./LICENSE)

**English** · [中文](#中文)

**Vellum Studio** is a standalone **9:16 QHD / 2K portrait (`1440×2560`) 60fps** editorial & picture-book visual-essay engine, featuring a **TypeScript-first CLI**, **topic-tailored 4:3 & 3:4 editorial cover generator**, **2-tier adaptive visual QC**, and a **Headless MCP Server**.

It exists to decouple deterministic rendering, typography, cartography, audio mastering, and alpha matting from any specific AI Agent harness or image/video API — so the same episode renders identically whether it is driven by a human, a script, or an agent.

> **Independent project.** Vellum Studio began life inside a bilingual etymology channel and
> was extracted from it. The 9:16 format, the `en-zh` subtitle default, and the parchment
> ThemePack are inherited *defaults*, not requirements — any palette and any topic works.
> One real limit: the subtitle bar is built for English + Chinese (the cue schema has
> `en` and `zh` fields), so a third language means editing `DualSubtitleBar`.

---

## Showcase

**`sugar`** — Sanskrit **śarkarā** → Persian **shakar** → Arabic **sukkar** → Latin **zucchero** → English **sugar**.

<p align="center">
  <img src="./docs/showcase/sugar_showcase.gif" width="330" alt="sugar — six beats from the episode">
</p>

<p align="center"><sub>Six beats from the 47.6 s film, 1440×2560 @ 60 fps. <b>GIF: silent, 10 s.</b></sub></p>

**Full episode with audio** — GitHub cannot play a repository video inline (it strips `<video>` and
serves release assets as downloads), so the complete cut is linked rather than embedded:

<p align="center">
  <a href="https://github.com/kylesean/vellum-studio/releases/download/v0.1.0/sugar_full_480.mp4"><strong>▶ 480 px, 1.6 MB</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/kylesean/vellum-studio/releases/download/v0.1.0/sugar_2k_60fps.mp4">2K master, 43 MB</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/kylesean/vellum-studio/releases/tag/v0.1.0">All release assets</a>
</p>

> Both files also live in [`docs/showcase/`](./docs/showcase/) for offline clones. The 2K master is
> a build artifact — `pnpm vellum master sugar` reproduces it from the tracked seed media.

| Episode | Genre & Cover Archetype | 4:3 Horizontal (`1660×1242`) | 3:4 Portrait (`1242×1660`) |
| :--- | :--- | :---: | :---: |
| **`candidate`**<br>*(Roman `toga candida`)* | Historical object story<br>`book_folio` | ![candidate 4:3](./docs/showcase/candidate_cover_4x3.jpg) | ![candidate 3:4](./docs/showcase/candidate_cover_3x4.jpg) |
| **`sugar`**<br>*(Sanskrit `śarkarā` → `sugar`)* | Cross-Eurasian word journey<br>`atlas_poster` | ![sugar 4:3](./docs/showcase/sugar_cover_4x3.jpg) | ![sugar 3:4](./docs/showcase/sugar_cover_3x4.jpg) |

Two complete 60fps reference episodes (including compiled seed media in `public/episodes/{candidate,sugar}/`) ship in [`episodes/`](./episodes). Render either one yourself with `pnpm vellum preview <slug>`.

<details>
<summary><strong>Adaptive Beat-Anchor Visual QC — every frame the reviewer actually looks at</strong></summary>

`sugar` (18 spoken beats + settle frame):

![sugar adaptive beat overview](./docs/showcase/sugar_beat_overview.jpg)

`candidate` (13 beats, five acts):

![candidate adaptive beat overview](./docs/showcase/candidate_beat_overview.jpg)

</details>

---

## What it is, and what it looks like

Vellum Studio makes **vertical visual essays** — the kind of short film that argues a point
with images and type rather than narrating over stock footage. Think of a museum wall
label, a well-set magazine spread, or a Penguin Classics page, but moving.

### The style, named precisely

If you have seen this look and want the vocabulary, these are the real terms:

| Layer | Term | What it means here |
|---|---|---|
| Genre | **visual essay / video essay** | an argument told in pictures, not a "topic explainer" |
| Illustration | **editorial illustration** | the kind commissioned for an op-ed page, not children's books |
| Drawing style | **ligne claire** (clear line) | Hergé's *Tintin* school: uniform stroke, no gradients, flat fills |
| Sub-genre | **spot illustration** | The Economist / New Yorker spots: 4 flat spot colours, lots of white |
| Typography | **lapidary / letterpress / editorial serif** | chiselled Roman caps, 17th-c. metal type, high-contrast magazine serif |
| Motion | **limited animation ("on fives")** | 12fps hand-drawn cadence inside a 60fps timeline |
| Text motion | **kinetic typography** | letterform morphs, root-word erosion, rules drawing themselves |
| Cartography | **borderless cartography** | coastlines and landforms only — no political boundaries |
| Format | **9:16 vertical short** | vertical framing; subtitle layout is `en-zh` by default, switchable to `zh-en` / `en` / `zh` / `none` |

In one line: **a ligne-claire editorial-illustration visual essay, in 9:16, with kinetic
type and limited animation.**

Two ThemePacks sit at either end of that line:

- **`vellum-classic`** — medieval parchment, dip-pen espresso ink, 5-colour vintage
  book-print fills. Warm, antiquarian, "illuminated manuscript".
- **`economist-clean`** — warm-white newsprint, graphite ink, vermilion + forest teal.
  Cool, modern, "data-journalism infographic".

### What topics it is built for

The engine assumes **a word, an object, or a place with a story behind it**, and a
narrative arc you can tell in 20–58 seconds. It is at its best when the subject has a
**visual anchor** you can draw as a single flat illustration.

**Strong fit**

| Topic type | Example | Why it works |
|---|---|---|
| **Etymology / word origins** | *salary* ← Latin *salarium*; *algorithm* ← al-Khwārizmī | the word itself becomes the hero type; root-word morphs are native |
| **History of an everyday object** | the Roman *toga candida*; the salt trade | one object carries the whole story; perfect for `hero_prop_stage` |
| **Trade routes & cultural diffusion** | Sanskrit *śarkarā* → *sugar*; tea vs. cha | borderless `map_journey` is built for exactly this |
| **History of science & ideas** | the House of Wisdom; early cartography | `diagram_stage`, `glyph_evolution`, `archival_quote` all fit |
| **Language & writing systems** | alphabet evolution; script families | `glyph_evolution` + `LetterMorph` are the core primitives |
| **Museum / archive explainers** | what a Roman denarius bought | `archival_quote` + `hero_prop_stage` + covers |

**Workable, with care**

- **General science explainers** — only if the concept has a *drawable* shape (a cell, an
  orbit, a lever). Abstract processes have nothing for the camera to move over.
- **Biography** — works as "one object from one life", not as a life story. The engine has
  no code-drawn characters by design (see the iron law in `AGENTS.md`).
- **Economics / finance** — the `pattern_matrix` and `diagram_stage` shots suit it, but
  the parchment register fights modern data. Prefer `economist-clean`.

**Poor fit — pick a different tool**

- **Real people, live action, interviews, 3D, photorealism.** The art pipeline is
  explicitly locked against these (`watercolor`, `crosshatch`, `3d`, `photoreal`,
  `oil paint`, `anime`, `pixel art`, `neon/cyberpunk` are rejected by `audit`).
- **Long-form (>60s), multi-chapter, or narrative fiction.** `audit` hard-fails under 8
  beats or over the pacing budget; there is no scene-to-scene continuity system.
- **Anything needing political borders on a map.** Borderless is a hard requirement, not
  a default.
- **Talking-head, lip-sync, or character acting.** There is no character rig and there
  never will be — sprites come from I2V, matted at 12fps.

---

## Architecture: TypeScript-First Core + 3 Isolated Media Compilers

Everything that drives rendering, CLI workflows, static QA, broadcast loudness verification, adaptive frame inspection, and MCP orchestration is **100% pure TypeScript**:

```text
vellum-studio/
├── bin/vellum.ts                # Pure TypeScript CLI (`pnpm vellum <cmd>`, runs on `node --import tsx`)
├── mcp/server.ts                # Headless stdio MCP Server (15 tools + 4 resources)
├── themes/                      # Pluggable ThemePacks (vellum-classic, economist-clean, or bring your own!)
│   ├── vellum-classic/theme.json
│   └── economist-clean/theme.json
├── engine/
│   ├── src/                     # Remotion Visual OS, 10 Shot Primitives (StoryboardRenderer), Motion Kit & Covers
│   ├── cli/                     # Pure TS modules: registry, themes, audit, inspect, art, animate (ComfyUI/I2V)
│   └── python/                  # Isolated DSP/CV compilers (audio, borderless maps, RGBA/VP9 matting, vectorize)
│       ├── build_audio.py       #   local Edge-TTS & faster-whisper 60fps word timestamps
│       ├── build_map.py         #   scipy borderless Mode A/C/D + economist_flat/nautical/woodcut presets
│       ├── process_assets.py    #   scipy flood-fill RGBA cutouts + 12fps cel VP9 alpha WebM sprite matting
│       └── vectorize.py         #   pluggable vtracer / Unlimited-SVG vectorization with visual QC gate
├── schemas/                     # JSON Schemas (enforced at runtime via Zod in CLI, audit & MCP)
├── episodes/<slug>/             # Declarative `storyboard.json` (zero TSX!) OR ejected custom `Episode.tsx`
│   └── raw_art/                 # Drop-in staging for AI art / I2V clips (gitignored)
├── public/
│   ├── fonts/                   # SIL OFL 1.1 fonts (EB Garamond, GFS Didot, IBM Plex Sans; see LICENSES.md)
│   ├── textures/                # Fixed screen-space parchment grain
│   ├── shared/props/            # 7 reusable transparent dip-pen starter cutouts
│   ├── shared/sfx/              # 8 pre-baked core foley WAVs (< 300 KB)
│   └── episodes/                # Flagship seed media tracked (`candidate`, `sugar`); user episodes gitignored
├── docs/showcase/               # Lightweight README showcase visuals (< 700 KB)
└── outputs/<slug>/              # Unified render, QC & deliverable root (gitignored)
    ├── preview/                 #   540p30 review cut, beat-anchor overview, targeted inspect strips
    ├── review/                  #   2-Wave ASSET_PROMPTS.md & asset_review_sheet.jpg
    └── master/                  #   Final 1440×2560 60fps streaming master (-14 LUFS) + 4:3 & 3:4 covers
```

---

## Key Capabilities

- **Pluggable ThemePacks + Zero-TSX `storyboard.json` Compiler (`themes/` + `engine/src/StoryboardRenderer.tsx`)**: Swap aesthetics cleanly via `themes/<id>/theme.json` (`vellum-classic` or `economist-clean`), and override the type pairing independently with `storyboard.fontTheme` (`classic` / `letterpress` / `editorial` / `lapidary` / `literary` / `folio`) so colour and typography are chosen separately. Even small/weak LLMs produce 100% style-consistent videos by emitting a concise Zod-validated `storyboard.json` over 10 curated Shot primitives (including borderless `map_journey` routes and layered `scene_stage` 12fps sprite scenes) — with one-command `pnpm vellum eject <slug>` whenever you want full custom Remotion TSX. Every shot also takes an optional `camera` preset (`push_in` / `pull_out` / `pan_left` / `pan_right` / `pan_up` / `pan_down` / `none`) and a `transition` preset (`fade` / `whipLeft` / `whipRight` / `whipUp` / `iris` / `inkWipe`), so a slide-deck look is a choice rather than the default.
- **Visual QA Gates (`engine/cli/audit.ts` + `engine/cli/layout.ts`)**: `audit` no longer inspects structure alone. It measures **motion energy** on the preview cut (10fps grayscale frame-difference; warns when too much of the episode is near-static) and lints **type-box collisions** inside each `<Scene>` (catches a rule, caption or eyebrow sitting on the text). Both are warnings, not hard failures, because both are heuristics.
- **Visual OS & 60fps Motion Kit (`engine/src/kit.tsx` + `editorial_diagrams.tsx`)**: Theme-driven palette & paper grain, zero-jitter `DualSubtitleBar` (`en-zh` / `zh-en` / `en` / `zh` / `none`), `<WordReveal>`, `<LetterMorph>`, `<AnimatedPlate>` (MP4 + 12fps transparent VP9 `.webm`), `<ArchivalSlip>`, `<GlyphAnatomy>`, `<SemanticLadder>`, `<SundialArc>`, and `<ConstellationPlot>`.
- **Local ComfyUI + Harness-Agnostic 2-Wave Asset Pipeline (`engine/cli/animate.ts` + `process_assets.py`)**: Native local ComfyUI (`--provider comfyui`, with built-in MiniMax H3 FL2VA seamless loops OR any community workflow JSON via `video.workflowPath` + `{{PROMPT}}`/`{{IMAGE}}` tokens) plus Kling, Seedance, fal.ai, or manual drops — matted at 12fps cel cadence into transparent VP9 `.webm` sprites, plus `svg_cutout` vectorization (`vtracer` / `Unlimited-SVG`).
- **Pluggable Audio-First 60fps Compiler (`engine/python/build_audio.py`)**: Swap TTS (`edge` / `openai` & compatible gateways / `gemini-tts` / `local` human recordings) and ASR (`faster-whisper` / `openai-whisper` / `groq` / `external` JSON / `none` proportional fallback) via `audio.json` or env vars, with multi-language `language` support and a built-in 8-sound procedural Core Foley Library (`-14 LUFS`).
- **Pluggable Borderless Cartography & Geo-Compliance (`engine/python/build_map.py` + `engine/cli/audit.ts`)**: Defaults to Natural Earth physical coastlines (`world-atlas/land-50m.json`, strictly forbidding political `countries-*` files), supports `economist_flat` / `nautical_chart` / `woodcut_atlas` presets + `edgeFadePx` + custom approved GeoJSON/TopoJSON `source` basemaps + `preserveIslands`.
- **Topic-Tailored 4:3 & 3:4 Covers (`engine/src/EditorialCover.tsx`)**: Automatically renders `cover_4x3.jpg` (`1660×1242`) and `cover_3x4.jpg` (`1242×1660`) in `book_folio`, `atlas_poster`, or `night_folio` archetypes with automatic descender-safe underlines.
- **2-Tier Adaptive Visual QC (`engine/cli/inspect.ts`)**: Pure TypeScript + `ffmpeg` inspector replacing fixed 12-frame strips with an **Adaptive Beat-Anchor Overview** (1 midpoint frame per spoken beat + final settle frame) plus targeted `inspect(start, end, fps, crop)` motion strips.
- **Headless MCP Server (`mcp/server.ts`)**: Exposes 15 deterministic tools (including `vellum_write_storyboard`, `vellum_generate_art`, `vellum_animate_assets`) and 4 discovery resources (`vellum://contract`, `vellum://kit-api`, `vellum://shared-props`, `vellum://themes`) over `stdio`.

---

## Prerequisites

Three tiers. **Tier 1 is enough to render the included demo.** Nothing is required
until you want the feature that needs it.

### Tier 1 — required to render anything

| Dependency | Minimum | Why | Check |
|---|---|---|---|
| **Node.js** | 20 (22 recommended) | runs the CLI, Remotion, and MCP server | `node --version` |
| **pnpm** | 9 (10 recommended) | workspace install & script runner | `pnpm --version` |
| **ffmpeg + ffprobe** | any build with `libx264`, `aac`, `loudnorm` | encoding, loudness, frame inspection | `ffmpeg -version` |
| **Remotion's Chromium** | auto-downloaded on first render (~150 MB) | the actual rasterizer | downloaded to `~/.cache/remotion` |

> Remotion downloads a pinned Chromium on first use. On a headless box you may need
> `libnss3`, `libatk1.0-0`, `libgbm1`, `libasound2` and friends — `pnpm exec remotion browser ensure`
> reports what is missing.

### Tier 2 — required only if you use Chinese

| Dependency | Why | Install |
|---|---|---|
| **Noto Serif CJK SC** (or Source Han Serif SC) | Chinese subtitle glyphs and Chinese cover titles; ~15–20 MB so it is not bundled | `sudo apt-get install -y fonts-noto-cjk` |

**Covers are not Chinese-only.** `cover.json` accepts `enTitle` / `enSubtitle` on their own — when
`zhTitle` is omitted the cover renders English-first, with Latin type from the bundled fonts. You
need this tier only for the Chinese line of a cover, or for `zh` subtitles.

`pnpm vellum doctor` reports it as `font_cjk_serif`; a missing CJK font is only a problem for
episodes that actually use Chinese.

### Tier 3 — optional Python media compilers

Only three commands need Python. **Everything else is pure TypeScript.**

| Command | Needs Python? |
|---|---|
| `doctor` `list` `themes` `init` `eject` `audit` `covers` `preview` `inspect` `master` `art` `animate` | **No** |
| `map` (borderless cartography) | Yes — `scipy`, `pillow` |
| `assets` (RGBA/VP9 alpha matting) | Yes — `pillow`, `numpy` |
| `audio` | **Only** for local TTS/ASR (`edge`, `faster-whisper`). With `openai`/`groq`/`local` providers it runs in pure TS. |

```bash
uv venv .venv && uv sync       # uv.lock is the single source of truth
# No uv? Install the same pinned set with pip:
#   python3 -m venv .venv && .venv/bin/pip install \
#     edge-tts==7.4.2 faster-whisper==1.2.1 numpy==2.4.6 pillow==13.0.0 scipy==1.17.1
```

Python packages: `edge-tts` · `faster-whisper` · `numpy` · `pillow` · `scipy`
(plus optional `vtracer` / `unlimited-svg` for `svg_cutout` vectorization).

### Tier 4 — API keys (all optional)

The default pipeline is **zero-key**: `edge` TTS + local `faster-whisper` + borderless
maps from bundled `world-atlas` data. Keys only unlock specific providers:

| Capability | Env var | Provider |
|---|---|---|
| Cloud TTS | `OPENAI_API_KEY` / `GEMINI_API_KEY` / `FISH_AUDIO_API_KEY` | `openai` / `gemini-tts` / `fish-audio` |
| Cloud ASR | `GROQ_API_KEY` | `groq` |
| Cloud illustration | `OPENAI_API_KEY` / `GOOGLE_API_KEY` / `FAL_KEY` | `openai` / `gemini` / `fal` |
| Cloud image-to-video | `FAL_KEY` / `KLING_API_KEY` / `ARK_API_KEY` | `fal` / `kling` / `seedance` |

Local alternatives need no key: **ComfyUI** at `http://127.0.0.1:8188` for image and
I2V generation, and `manual` for dropping your own files into `raw_art/`.
Copy `.env.example` to `.env` for the full annotated list.

---

## Quick Start (Zero Python / Zero API Keys)

```bash
pnpm install
# On Linux, ensure Noto Serif CJK SC is installed for Chinese subtitles & covers:
#   sudo apt-get install -y ffmpeg fonts-noto-cjk

# Render an included reference episode immediately (seed media is tracked):
pnpm vellum audit sugar
pnpm vellum covers sugar    # -> outputs/sugar/master/cover_{4x3,3x4}.jpg
pnpm vellum preview sugar   # -> outputs/sugar/preview/ (540p30 + Beat Overview)
pnpm vellum master sugar    # -> outputs/sugar/master/sugar_2k_60fps.mp4
```

### Full command reference

```bash
pnpm vellum doctor                 # Verify Node, ffmpeg, Python compilers, fonts (incl. CJK) & MCP SDK
pnpm vellum themes                 # List ThemePacks (vellum-classic, economist-clean)
pnpm vellum list                   # Inspect episodes, covers, and shared props
pnpm vellum init my_episode --theme economist-clean   # Scaffold a new declarative episode
pnpm vellum eject my_episode       # Swap a declarative storyboard for a custom Episode.tsx
pnpm vellum map sugar              # Compile borderless Mode D map plates
pnpm vellum art sugar              # Generate style-locked illustrations from assets.json
pnpm vellum animate sugar          # Compile 12fps transparent VP9 sprites (ComfyUI / cloud I2V)
pnpm vellum audio sugar            # Compile 48kHz narration, foley & 60fps timestamps
pnpm vellum assets sugar           # Sync raw_art/ cutouts & emit 2-Wave ASSET_PROMPTS.md
pnpm vellum audit sugar            # Run static/schema/subtitle/asset/motion/layout/tsc QA gate
pnpm vellum covers sugar           # Render 4:3 & 3:4 editorial covers -> outputs/sugar/master/
pnpm vellum preview sugar          # Fast 540p30 preview + Beat-Anchor Overview -> outputs/sugar/preview/
pnpm vellum inspect sugar --start 0.15 --end 2.6 --fps 2.4
pnpm vellum master sugar           # Final 1440×2560 60fps streaming master (-14 LUFS) + 4:3 & 3:4 covers
pnpm typecheck                     # tsc --noEmit (strict)
pnpm lint                          # eslint (one rule: no-floating-promises)
pnpm test                          # lint + TypeScript CLI/MCP suite + Python media compiler tests
```

---

## Connecting Any AI Agent via MCP (`stdio`)

Add this entry to your MCP client configuration (Antigravity, Claude Code, Codex, Cursor, OpenCode). Note the `--silent` flag so `pnpm` does not print a stdout banner that breaks strict JSON-RPC stdio clients (alternatively invoke `node --import tsx /absolute/path/to/vellum-studio/mcp/server.ts` directly):

```json
{
  "mcpServers": {
    "vellum-studio": {
      "command": "pnpm",
      "args": ["--silent", "--dir", "/absolute/path/to/vellum-studio", "mcp"]
    }
  }
}
```

> **Local Trust Model**: Connecting `vellum-studio` over `stdio` grants the MCP client workspace-scoped episode authoring (`vellum_write_episode` writes `episodes/<slug>/Episode.tsx` and renders it via Remotion). Writes are transactional (automatically rolled back if `audit` fails), Remotion/TypeScript subprocesses run with API keys stripped from the environment, and all TS/Python compilers enforce strict schema validation and path containment inside the repository.

### Exposed MCP Tools (15)
`vellum_doctor` · `vellum_list_episodes` · `vellum_init_episode` · `vellum_generate_art` · `vellum_animate_assets` · `vellum_sync_assets` · `vellum_build_map` · `vellum_build_audio` · `vellum_write_storyboard` · `vellum_write_episode` · `vellum_audit` · `vellum_render_covers` · `vellum_render_preview` · `vellum_inspect_frames` · `vellum_render_master`

### Exposed MCP Resources (4)
`vellum://contract` (serves `AGENTS.md`, the operator contract) · `vellum://kit-api` · `vellum://shared-props` · `vellum://themes`

---

## What you need to know about Remotion

Vellum Studio is **built on Remotion** — `remotion@4.0.547` is a direct dependency, and every
frame of every episode is a React component evaluated by `@remotion/renderer`. If you are
writing a custom `Episode.tsx`, you are writing Remotion code, and Remotion's own
documentation is the reference you want.

### Recommended: give your agent the Remotion skills

If you drive this project through an agent (Claude Code, OpenCode, Cursor, Codex, …), install
the Remotion skill set for that agent. They are not required to *build* anything — nothing in
this repository imports or checks for a skill — but they measurably improve what an agent
produces when you ask it to modify motion, timing, or composition code. Remotion publishes an
official agent skill; community skills such as `remotion-video`, `remotion-motion-graphics` and
`remotion-best-practices` also work.

Recommended when you plan to:

- write or restructure a custom `Episode.tsx`,
- add motion the built-in camera presets do not cover,
- debug `useCurrentFrame` / `spring` / `interpolate` timing,
- compose audio against the frame timeline.

Skip them if you only use the declarative `storyboard.json` path — that is pure data entry, and
`AGENTS.md` covers everything you need.

The engine's own conventions — the shot primitives, camera presets, ThemePack rules and QA
gates — live in [`AGENTS.md`](./AGENTS.md), which is plain Markdown and is also served over
MCP as `vellum://contract`.

---

## This is one implementation, not the implementation

**Vellum Studio is a reference implementation of an idea**, not a product with a roadmap:
*drive a deterministic renderer from a code agent, and gate the output with automated QA.*

Everything specific to it is meant to be replaced:

| You can replace | How |
|---|---|
| **The visual style** | Add a ThemePack under `themes/<your-id>/theme.json` — palette, grain, font pairing, art prompt prefix. No engine code changes. |
| **The fonts** | Add files to `public/fonts/`, register them in `engine/src/fonts.ts`, add a pairing in `FONT_THEMES`. |
| **The shot vocabulary** | The 10 shot primitives are one editorial grammar. Fork `StoryboardRenderer.tsx` and write your own. |
| **The audio pipeline** | Swap TTS/ASR behind `resolveAudioProviders`; the foley kit is a default, not a constraint. |
| **The aspect ratio** | `1440×2560` is baked into `theme.ts`. Change it and re-check the layout constants in `style.ts`. |
| **The whole thing** | `pnpm vellum eject <slug>` gives you a plain Remotion composition with no engine abstractions left. |

The interesting part is the **pattern**: schema-validated input → deterministic renderer →
automated visual gates (motion energy, type-box collisions, loudness, geo-compliance) →
preview before master. That pattern transfers to any stack. The parchment-and-ink look is
just the example that came with it.

If you build something better on the same idea, that is the intended outcome.

---

## Honest state of the code

This project was built in a short span of time, and it shows. Expect:

- **Inconsistent abstraction levels.** Some modules are carefully factored; others are one
  long function with a hand-tuned magic number every twenty lines.
- **Heuristic QA gates.** The motion-energy and layout checks are regex/statistics based and
  will both miss real problems and occasionally cry wolf. They are warnings, not proofs.
- **Episode code as a scratchpad.** The two seed episodes are hand-authored Remotion with
  layout numbers tuned by eye against rendered frames.
- **Thin test coverage** outside the CLI/schema/security surface.

It works, it renders, and the QA gates catch the failures that bit me. It is not a codebase to
hold up as an example of software craft. Issues and pull requests that improve any of the
above are genuinely welcome.

---

## Inspiration

The visual direction — the parchment register, the etymology-as-narrative structure, the
word-as-hero-object framing — was inspired by
**[@gloss.atlas](https://www.instagram.com/gloss.atlas/)** on Instagram.

This repository is an independent engineering project. It is not affiliated with, endorsed by,
or sharing assets with that account. If you like the look, go look at the original.

---

## Pluggable Providers & Geo-Compliance

### 1. Swapping TTS & ASR Providers (`episodes/<slug>/audio.json`)

```json
{
  "id": "my_topic",
  "language": "en",
  "tts": {
    "provider": "gemini-tts",
    "model": "gemini-2.5-flash-preview-tts",
    "voice": "Charon",
    "style": "Speak as a calm, low, unhurried documentary narrator.",
    "atempo": 1.15
  },
  "asr": {
    "provider": "groq",
    "model": "whisper-large-v3-turbo",
    "language": "en"
  }
}
```

- **TTS providers**: `edge` (default zero-key) · `openai` (OpenAI or any compatible Kokoro/Fish/CosyVoice gateway via `VELLUM_TTS_BASE_URL` / `VELLUM_TTS_API_KEY`) · `gemini-tts` (Google Gemini 2.5 native TTS via `GEMINI_API_KEY`, voice `Charon` by default, optional `tts.style` delivery directive and `tts.atempo` pitch-preserving time compression) · `local` (human recordings in `episodes/<slug>/raw_audio/<beatId>.wav`). Any single beat may override the provider with `ttsProvider`, so a short top-up (e.g. while a cloud quota is exhausted) never forces a full re-synthesis.
- **ASR providers**: `faster-whisper` (default offline local) · `openai-whisper` / `groq` (zero local model download via `OPENAI_API_KEY` / `GROQ_API_KEY`) · `external` (pre-aligned `words.external.json`) · `none` (instant proportional spacing)

### 2. Custom Basemaps & Regional Geo-Compliance (`episodes/<slug>/map.json`)

- **Default**: Physical borderless coastlines from Natural Earth (`world-atlas/land-50m.json`). Political border datasets (`*countries*`) are rejected by both the map compiler and `pnpm vellum audit`.
- **Custom approved basemaps**: Point `"source"` in `map.json` to any local GeoJSON or TopoJSON file (e.g., an officially approved regional standard map or custom vector plate).
- **Island preservation**: Set `"preserveIslands": true` (auto-enabled in sensitive coastal archipelagos zones) so Mode D contour smoothing never prunes islands.

### 3. Declarative `storyboard.json` (no TSX required)

The recommended authoring path. Ten shot primitives, each with an optional camera and
transition preset. A complete episode:

```json
{
  "id": "tea_routes",
  "theme": "economist-clean",
  "fontTheme": "editorial",
  "subtitleLayout": "en-zh",
  "shots": [
    {
      "type": "title_hook",
      "beats": ["b01_hook"],
      "eyebrow": "WORD ORIGINS",
      "topCaption": "Half the world says tea.\nThe other half says cha.",
      "heroWord": "tea",
      "secondaryWord": "cha",
      "underline": true,
      "camera": "push_in",
      "transition": "fade"
    },
    {
      "type": "split_curtain",
      "beats": ["b02_split"],
      "eyebrow": "TWO ANCIENT ROUTES",
      "topLabel": "BY LAND · SILK ROAD",
      "topWord": "chá",
      "topAsset": "shared/props/arabian_camel.png",
      "bottomLabel": "BY SEA · FUJIAN PORTS",
      "bottomWord": "tê",
      "bottomAsset": "shared/props/venetian_carrack.png",
      "camera": "pan_down",
      "transition": "iris"
    },
    {
      "type": "pattern_matrix",
      "beats": ["b03_matrix"],
      "eyebrow": "GLOBAL LEXICON",
      "rows": [
        { "left": "Persian / Russian", "right": "chāy / чай", "highlightTail": true },
        { "left": "Dutch / French", "right": "thee / thé", "highlightTail": true },
        { "left": "English", "right": "tea", "hero": true }
      ],
      "camera": "pan_up",
      "transition": "fade"
    },
    {
      "type": "closing_callback",
      "beats": ["b04_close"],
      "heroWord": "tea",
      "secondaryWord": "cha",
      "tagline": "Every word remembers the road that carried it.",
      "camera": "pull_out",
      "transition": "inkWipe"
    }
  ]
}
```

Shot types: `title_hook` · `glyph_evolution` · `pattern_matrix` · `split_curtain` ·
`hero_prop_stage` · `archival_quote` · `diagram_stage` · `map_journey` · `scene_stage` ·
`closing_callback`.

Camera presets: `push_in` (default) · `pull_out` · `pan_left` · `pan_right` · `pan_up` ·
`pan_down` · `none`.
Transition presets: `fade` (default) · `whipLeft` · `whipRight` · `whipUp` · `iris` ·
`inkWipe`.

`fontTheme` overrides the pack's type pairing (`classic` · `letterpress` · `editorial` ·
`lapidary` · `literary` · `folio`) without touching its palette — colour and typography are chosen
independently.

When you outgrow the primitives, `pnpm vellum eject <slug>` converts the storyboard into
a full custom `Episode.tsx` with the Remotion motion kit available.

---

## License

[MIT](./LICENSE)

---

# 中文

[English](#vellum-studio) · **中文**

**Vellum Studio** 是一个独立的 **9:16 竖屏 2K（`1440×2560`）60fps** 编辑插画视觉论文引擎，包含 **TypeScript 优先的 CLI**、**按选题定制的 4:3 / 3:4 封面生成器**、**两级自适应视觉 QC**，以及 **Headless MCP 服务**。

它的目的是把确定性渲染、排版、地图制图、音频母带与 alpha 抠像从任何特定的 AI Agent 框架或图像/视频 API 中解耦出来 —— 同一期内容，无论由人、脚本还是 agent 驱动，渲染结果都完全一致。

> **独立项目。** Vellum Studio 最初诞生于一个双语词源频道，随后从中抽离独立。9:16 画幅、默认 `en-zh` 字幕布局、羊皮纸 ThemePack 都是**继承来的默认值，不是强制要求** —— 任何配色与选题都适用。有一个真实限制：字幕条是为中英双语设计的（cue schema 只有 `en` / `zh` 两个字段），要加第三种语言需要改 `DualSubtitleBar`。

## 展示

**`sugar`** —— 梵语 **śarkarā** → 波斯语 **shakar** → 阿拉伯语 **sukkar** → 拉丁语 **zucchero** → 英语 **sugar**。

<p align="center">
  <img src="./docs/showcase/sugar_showcase.gif" width="330" alt="sugar —— 六个镜头">
</p>

<p align="center"><sub>47.6 秒成片中的六个镜头，1440×2560 @ 60fps。<b>GIF：无声，10 秒。</b></sub></p>

**含配音的完整成片** —— GitHub 无法内联播放仓库内的视频（会清洗 `<video>`，release 资产也强制以附件下载），所以完整成片用链接而非内嵌：

<p align="center">
  <a href="https://github.com/kylesean/vellum-studio/releases/download/v0.1.0/sugar_full_480.mp4"><strong>▶ 480px 版，1.6 MB</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/kylesean/vellum-studio/releases/download/v0.1.0/sugar_2k_60fps.mp4">2K 母版，43 MB</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/kylesean/vellum-studio/releases/tag/v0.1.0">全部发布附件</a>
</p>

> 两个文件也保留在 [`docs/showcase/`](./docs/showcase/) 内，供离线克隆使用。2K 母版属于构建产物 —— `pnpm vellum master sugar` 可从已跟踪的种子素材复现。

仓库内含两部完整的 60fps 参考片（`public/episodes/{candidate,sugar}/` 附编译好的种子素材）。用 `pnpm vellum preview <slug>` 可自行渲染。

## 它是什么

Vellum Studio 制作的是**竖屏视觉论文** —— 用画面与文字论证观点，而不是在素材画面上配旁白。可以想象博物馆展签、排版讲究的杂志跨页、企鹅经典版内页，但它们是动的。

### 风格的准确定名

这套风格有公认的术语，不是自创的：

| 层 | 术语 | 在本项目中的含义 |
|---|---|---|
| 体裁 | **visual essay / video essay**（视觉散文） | 用画面论证，而非"科普短视频" |
| 插画 | **editorial illustration**（编辑插画） | 报刊评论版配图，不是童书插画 |
| 画风 | **ligne claire**（清线派） | Hergé《丁丁历险记》开创：等粗单线、无渐变、纯平色块 |
| 细分 | **spot illustration**（点插画） | The Economist / New Yorker 式：4 色专色、大量留白 |
| 字体 | **lapidary / letterpress / editorial serif** | 碑铭体（凿刻罗马大写）、17 世纪铅印体、高对比编辑衬线 |
| 动效 | **limited animation（"on fives"）** | 12fps 手绘节奏嵌进 60fps 时间轴 |
| 文字 | **kinetic typography**（动态字体） | 字母变形、词根侵蚀、线条自绘 |
| 制图 | **borderless cartography**（无国界制图） | 只有海岸线与陆块，无政治边界 |
| 格式 | **9:16 竖屏短片** | 竖屏构图；字幕布局默认 `en-zh`，可切换为 `zh-en` / `en` / `zh` / `none` |

一句话：**Ligne-claire 编辑插画的竖屏视觉散文，带动态字体与有限动画。**

两端各有一套 ThemePack：

- **`vellum-classic`** —— 中世纪羊皮纸、蘸笔浓缩咖啡色墨线、5 色复古书印填色。温暖、古旧、"泥金手抄本"。
- **`economist-clean`** —— 暖白新闻纸、石墨墨线、朱红 + 森林墨绿。冷峻、现代、"数据新闻信息图"。

### 适合什么选题

引擎假定选题是**一个词、一件物品、或一个地方背后的故事**，且能在 20–58 秒内讲完一个叙事弧。最佳状态是：主体有**一个可画成单幅平涂插画的视觉锚点**。

**强适配**

| 选题类型 | 例子 | 为什么合适 |
|---|---|---|
| **词源 / 词语来历** | *salary* ← 拉丁 *salarium*；*algorithm* ← 花拉子米 | 词本身即主视觉；词根变形是原生能力 |
| **日常物品的历史** | 罗马 *toga candida*；盐贸易 | 一物承载全片；`hero_prop_stage` 专为此设计 |
| **贸易路线与文化传播** | 梵语 *śarkarā* → *sugar*；tea vs. cha | 无国界 `map_journey` 正是为此而生 |
| **科学史与思想史** | 智慧宫；早期制图 | `diagram_stage`、`glyph_evolution`、`archival_quote` 全都用得上 |
| **文字系统与语言** | 字母表演变；文字家族 | `glyph_evolution` + `LetterMorph` 是核心原语 |
| **博物馆 / 档案讲解** | 一枚罗马第纳里能买什么 | `archival_quote` + `hero_prop_stage` + 封面 |

**可做，但需谨慎**

- **一般科普** —— 仅当概念有"可画之形"（细胞、轨道、杠杆）。抽象流程没有东西可供镜头移动。
- **传记** —— 只能做"一生中的一件物品"，不能做生平。引擎按设计不绘制人物肢体（见 `AGENTS.md` 的铁律）。
- **经济金融** —— `pattern_matrix` 与 `diagram_stage` 合适，但羊皮纸调性与现代数据冲突，建议用 `economist-clean`。

**不适合 —— 请换工具**

- **真人、实拍、访谈、3D、写实。** 美术管线明确锁定禁止这些（`watercolor`、`crosshatch`、`3d`、`photoreal`、`oil paint`、`anime`、`pixel art`、`neon/cyberpunk` 会被 `audit` 拒绝）。
- **长片（>60s）、多章节、叙事虚构。** `audit` 对少于 8 拍或超出节奏预算直接报错；没有场景间连续性系统。
- **任何需要政治边界的地图。** 无国界是硬性要求，不是默认值。
- **口播、口型同步、角色表演。** 没有也不会有人物绑定 —— 精灵来自 I2V，按 12fps 抠像。

## 前置依赖

分四层。**第一层就足以渲染仓库内的示例片**，其余按需。

### 第一层 —— 渲染必需

| 依赖 | 最低版本 | 用途 |
|---|---|---|
| **Node.js** | 20（推荐 22） | 运行 CLI、Remotion、MCP 服务 |
| **pnpm** | 9（推荐 10） | 依赖与脚本 |
| **ffmpeg + ffprobe** | 需含 `libx264`、`aac`、`loudnorm` | 编码、响度、抽帧 |
| **Remotion Chromium** | 首次渲染自动下载（约 150MB） | 真正的光栅化器 |

### 第二层 —— 只有用中文时才需要

**Noto Serif CJK SC**（或思源宋体）。因体积约 15–20MB 不打包，需系统安装：

```bash
sudo apt-get install -y fonts-noto-cjk      # Debian / Ubuntu
sudo dnf install -y google-noto-serif-cjk-fonts   # Fedora
```

**封面不是只能做中文。** `cover.json` 可以只给 `enTitle` / `enSubtitle` —— 不给 `zhTitle` 时封面就走英文优先版式，字体用仓库内打包的拉丁字体。只有封面的中文行、或 `zh` 字幕，才需要这一层。

`pnpm vellum doctor` 会报告 `font_cjk_serif`；缺 CJK 字体只影响真正用中文的那一期。

### 第三层 —— 可选的 Python 媒体编译器

**只有三个命令需要 Python**，其余全部是纯 TypeScript：

| 命令 | 需要 Python |
|---|---|
| `doctor` `list` `themes` `init` `eject` `audit` `covers` `preview` `inspect` `master` `art` `animate` | **否** |
| `map`（无国界地图） | 是 —— `scipy`、`pillow` |
| `assets`（RGBA / VP9 alpha 抠像） | 是 —— `pillow`、`numpy` |
| `audio` | **仅当**使用本地 `edge` / `faster-whisper`；用 `openai` / `groq` / `local` 时是纯 TS |

```bash
uv venv .venv && uv sync       # uv.lock 是唯一版本真源
```

### 第四层 —— API 密钥（全部可选）

默认管线**零密钥**：`edge` TTS + 本地 `faster-whisper` + 打包的 `world-atlas` 地图数据。密钥只用于解锁特定 provider：

| 能力 | 环境变量 |
|---|---|
| 云端 TTS | `OPENAI_API_KEY` / `GEMINI_API_KEY` / `FISH_AUDIO_API_KEY` |
| 云端 ASR | `GROQ_API_KEY` |
| 云端插画 | `OPENAI_API_KEY` / `GOOGLE_API_KEY` / `FAL_KEY` |
| 云端图生视频 | `FAL_KEY` / `KLING_API_KEY` / `ARK_API_KEY` |

本地替代方案无需密钥：**ComfyUI**（`http://127.0.0.1:8188`）做图像与 I2V 生成；`manual` 手动投放文件到 `raw_art/`。完整注释见 `.env.example`。

## 快速开始（零 Python / 零密钥）

```bash
pnpm install
pnpm vellum audit sugar
pnpm vellum covers sugar
pnpm vellum preview sugar
pnpm vellum master sugar
pnpm test          # lint + TypeScript CLI/MCP 测试 + Python 媒体编译器测试
```

## 关于 Remotion

Vellum Studio **构建在 Remotion 之上** —— `remotion@4.0.547` 是直接依赖，每一期每一帧都是被 `@remotion/renderer` 求值的 React 组件。如果你要写自定义 `Episode.tsx`，你写的就是 Remotion 代码，该查的文档就是 Remotion 官方文档。

### 建议：给你的 agent 装上 Remotion 相关 skill

如果你通过 agent（Claude Code、OpenCode、Cursor、Codex 等）来驱动这个项目，建议为该 agent 安装 Remotion skill 集。它们**不是构建所必需的** —— 本仓库不 import、不 require、也不检查任何 skill —— 但当你要 agent 修改动效、时序或合成代码时，装了明显更好用。Remotion 官方有 agent skill，社区版如 `remotion-video`、`remotion-motion-graphics`、`remotion-best-practices` 也可用。

建议在这些场景安装：

- 要写或重构自定义 `Episode.tsx`
- 要加内置运镜预设覆盖不到的动效
- 要调试 `useCurrentFrame` / `spring` / `interpolate` 的时序
- 要按帧时间轴编排音频

如果只用声明式 `storyboard.json`，可以不装 —— 那本质是填数据，`AGENTS.md` 已经覆盖了需要的一切。

引擎自身的约定 —— 镜头原语、运镜预设、ThemePack 规则与 QA 闸门 —— 都写在 [`AGENTS.md`](./AGENTS.md) 里，纯 Markdown，同时通过 MCP 以 `vellum://contract` 提供。

## 这是一种实现，不是唯一实现

**Vellum Studio 是"用代码 agent 驱动确定性渲染器 + 自动化 QA 闸门"这一思路的一份参考实现**，不是一个有路线图的产品。

它身上所有具体的东西都可以替换：

| 可替换的部分 | 怎么换 |
|---|---|
| **视觉风格** | 在 `themes/<你的id>/theme.json` 加一个 ThemePack —— 配色、颗粒、字体配对、美术提示词前缀。不用改引擎代码。 |
| **字体** | 字体文件放 `public/fonts/`，在 `engine/src/fonts.ts` 注册，在 `FONT_THEMES` 加一组配对。 |
| **镜头语汇** | 10 个镜头原语只是**一种**编辑语法。Fork `StoryboardRenderer.tsx`，写你自己的。 |
| **音频管线** | 在 `resolveAudioProviders` 后面替换 TTS/ASR；8 音效是默认值，不是约束。 |
| **画幅比例** | `1440×2560` 写死在 `theme.ts`。改了之后记得复核 `style.ts` 里的布局常量。 |
| **整个引擎** | `pnpm vellum eject <slug>` 给你一个纯 Remotion 合成，不留任何引擎抽象。 |

真正有意思的是**这个模式本身**：schema 校验的输入 → 确定性渲染器 → 自动视觉闸门（运动能量、文字重叠、响度、地理合规）→ 先预览后母版。这个模式可以搬到任何技术栈上。羊皮纸墨线的外观，只是随附的那个例子。

如果你基于同一思路做出了更好的东西，那正是它想要的结果。

## 关于代码质量，实话实说

这个项目是在很短的时间内做出来的，痕迹很明显。你可能会遇到：

- **抽象层次不一致。** 有些模块拆分得很仔细；有些就是一个长函数，每二十行一个手调出来的魔数。
- **启发式 QA 闸门。** 运动能量和布局检查基于正则与统计，既会漏掉真问题，也会偶尔误报。它们是警告，不是证明。
- **剧集代码像草稿本。** 两部种子片是手写 Remotion，布局数字是对着渲染帧用眼睛调出来的。
- **测试覆盖偏薄**，主要覆盖 CLI / schema / 安全边界。

它能跑、能出片，QA 闸门也确实拦住了咬过我的那些失败。但它不是一个可以拿去当软件工程范本的代码库。欢迎提 issue 和 PR 改进上面任何一点。

## 灵感来源

视觉方向 —— 羊皮纸质感、以词源为叙事结构、把词本身当作主角物品来构图 —— 灵感来自 Instagram 上的 **[@gloss.atlas](https://www.instagram.com/gloss.atlas/)**。

本仓库是一个独立的工程项目，与该账号**没有关联、未获背书、也不共享素材**。如果你喜欢这种视觉，请去看原作。

## 架构

纯 TypeScript 核心 + 三个隔离的 Python 媒体编译器（配音/对齐、无国界地图、抠像与矢量化）。详见英文部分与 [`AGENTS.md`](./AGENTS.md)。

## 许可证

[MIT](./LICENSE)
