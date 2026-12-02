# Bundled Font Licenses

Every font in `public/fonts/` is distributed under the **SIL Open Font License, Version 1.1 (OFL-1.1)**.
OFL permits bundling and redistribution with software, including commercially, provided the
font is not sold on its own and this notice is retained.

## Latin & Greek

| Family | Files | Copyright | Upstream |
|---|---|---|---|
| **EB Garamond** | `EBGaramond-Regular.woff2`, `EBGaramond-SemiBold.woff2`, `EBGaramond-BoldItalic.woff2`, `EBGaramond-ExtraBoldItalic.woff2` | © Georg Duffner & Octavio Pardo | https://github.com/octaviopardo/EBGaramond12 |
| **IBM Plex Sans** | `IBMPlexSans-Regular.woff2`, `IBMPlexSans-SemiBold.woff2` | © IBM Corp. | https://github.com/IBM/plex |
| **GFS Didot** | `GFSDidot-Regular.ttf` | © Greek Font Society | https://www.greekfontsociety-gfs.gr/ |
| **Cinzel** | `Cinzel-SemiBold.ttf`, `Cinzel-Bold.ttf` | © Natanael Gama | https://github.com/NDISCOVER/Cinzel |
| **Cormorant Garamond** | `CormorantGaramond-SemiBold.ttf`, `CormorantGaramond-BoldItalic.ttf` | © Christian Thalmann | https://github.com/CatharsisFonts/Cormorant |
| **Playfair Display** | `PlayfairDisplay-SemiBold.ttf`, `PlayfairDisplay-BoldItalic.ttf` | © Claus Eggers Sørensen | https://github.com/clauseggers/Playfair |
| **IM Fell English** | `IMFellEnglish-Regular.ttf`, `IMFellEnglish-Italic.ttf` | © Igino Marini | https://iginomarini.com/fell/ |
| **Newsreader** | `Newsreader-Regular.woff2`, `Newsreader-Italic.woff2`, `Newsreader-SemiBold.woff2`, `Newsreader-Bold.woff2` | © Production Type | https://github.com/productiontype/Newsreader |

## Arabic

| Family | Files | Copyright | Upstream |
|---|---|---|---|
| **Noto Naskh Arabic** | `NotoNaskhArabic-Medium.ttf`, `NotoNaskhArabic-Bold.ttf` | © Google Inc. | https://github.com/notofonts/arabic |

Bundled rather than assumed system-installed so Arabic script renders identically on
every host — Naskh shaping is not available in most default Linux font sets.

## CJK Serif (system-installed, not bundled)

Chinese subtitles and editorial cover titles use `"Noto Serif CJK SC"` / `"Source Han Serif SC"`
(SIL OFL 1.1). A full CJK serif is ~15–20 MB, so it is not vendored: install the system
package and verify with `pnpm vellum doctor` (`font_cjk_serif`).

- Debian/Ubuntu: `sudo apt-get install -y fonts-noto-cjk`
- macOS: bundled with the OS
- Fedora: `sudo dnf install -y google-noto-serif-cjk-fonts`

## Adding a font

1. Confirm it is OFL-1.1 (or a compatible permissive licence) and record it in the table above.
2. Register the file in `engine/src/fonts.ts` under a `Vellum <Name>` family.
3. If it should be selectable as a theme pairing, add it to `FONT_THEMES` in `engine/src/theme.ts`
   and to the `fontTheme` enum in `engine/cli/schemas.ts`.
