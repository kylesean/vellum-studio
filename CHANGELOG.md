# Changelog

All notable changes to **Vellum Studio** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-03

### Added
- **Visual OS & 60fps Motion Kit (`engine/src/`)**: Warm parchment-and-ink design system, fixed screen-space grain, zero-jitter `DualSubtitleBar`, memoized `<LetterMorph>`, `<AnimatedPlate>`, `<MapPinLabel>`, `<TrimPath>`, `<ArchivalCard>`, and topic-tailored 4:3 & 3:4 `<EditorialCover>` (`book_folio`, `atlas_poster`, `night_folio`, supporting both Chinese and English-first covers).
- **TypeScript-First CLI (`bin/vellum.ts`)**: `doctor` (including CJK serif font check), `list`, `init`, `assets`, `map`, `audio` (zero-Python TS path for OpenAI/Groq/local + isolated Python DSP/CV compilers), `audit`, `covers`, `preview`, `inspect`, and `master` (QHD `1440×2560` @ 60fps, BT.709 color tags, EBU R128 `-14 LUFS` / `<= -1.5 dBTP` gate).
- **Headless MCP Server (`mcp/server.ts`)**: 15 annotated deterministic tools (with transactional rollback on `vellum_write_episode`, `structuredContent`, and abort cancellation) + 4 discovery resources (`vellum://contract`, compact `vellum://kit-api`, `vellum://shared-props`, `vellum://themes`).
- **Runtime Schema & Security Hardening**: Strict Zod schemas mirroring `schemas/*.schema.json`, full TS + Python path containment (`_safety.py`), SSRF/baseUrl validation, FFmpeg `drawtext` separator escaping, scrubbed secret env for Remotion/`tsc`, and borderless map geo-compliance (`preserveIslands` restoration + antimeridian support).
- **Flagship Seed Episodes**: `candidate` and `sugar` with compiled seed media included under `public/episodes/{candidate,sugar}/`.

### Added (post-initial-draft)
- **Declarative `storyboard.json` compiler** (`engine/src/StoryboardRenderer.tsx`): 10 shot primitives, no TSX required, with `pnpm vellum eject <slug>` to drop to a custom composition.
- **Camera and transition presets on every shot**: `camera` (`push_in` default, `pull_out`, `pan_left/right/up/down`, `none`) and `transition` (`fade` default, `whipLeft/Right/Up`, `iris`, `inkWipe`). Moves are one-directional and eased — never an oscillation. `CameraRig`'s sinusoidal drift now defaults to 0 for this reason.
- **`storyboard.fontTheme`**: type pairing is independent of the ThemePack, exposing all six sets (`classic`, `letterpress`, `editorial`, `lapidary`, `literary`, `folio`). Previously three of them were unreachable from configuration.
- **Two new QA gates in `audit`**: motion-energy measurement on the preview cut (10fps grayscale frame difference) and type-box collision linting per `<Scene>` (`engine/cli/layout.ts`).
- **`ThemePack.rules` are now enforced**: `forbidCodeDrawnCharacters` and `maxDarkCurtainRatio` were previously declared, schema-validated, and read by nothing.
- **ESLint with exactly one rule** (`@typescript-eslint/no-floating-promises`), which immediately caught an unhandled rejection in `bin/vellum.ts`.
- **`fish-audio` TTS provider**, `gemini-tts` native provider, and per-beat `ttsProvider` overrides.
- **`uv.lock`** with hashed pins, and pinned versions in `pyproject.toml`.
- **`.env.example`**, full font licensing (`public/fonts/LICENSES.md`, 17 files), and a self-contained `AGENTS.md` operator contract.

### Changed
- Secret scrubbing for subprocesses is now **pattern-based** (`*_API_KEY`, `*_TOKEN`, `*_SECRET`) instead of an allow-list, which had been leaking keys for every provider added after it was written.
- Removed the hairline rule above `DualSubtitleBar`.
- Per-act camera pushes added to `candidate` (static frames 65% → 38%).

### Removed
- `.agents/skills/vellum-studio/SKILL.md` — restated the audit rules in prose with no execution power. Content folded into `AGENTS.md`; the MCP resource is now `vellum://contract`.
- `hello_vellum`, `quarantine`, `salary`, `storyboard_demo` episodes.
- `soundfile` (declared and doctor-checked, but imported nowhere).
