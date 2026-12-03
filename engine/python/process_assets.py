#!/usr/bin/env python3
"""Harness-Agnostic Vellum Studio Asset Library & I2V Animated Plate Compiler.

Decouples episode production from ANY specific image/video harness or API
(supports local ComfyUI Qwen-Image / H3, Midjourney, GPT-Image, Kling, Seedance, Veo, etc.):

Asset kinds supported in `episodes/<slug>/assets.json`:
  - `cutout`       : pure-white-bg image -> lossless flood-fill RGBA `.png`
  - `scene`        : full-bleed 9:16 image -> clean `.jpg`
  - `video_scene`  : full-bleed I2V `.mp4/.webm/.mov` -> normalized muted `.mp4` loop plate
  - `video_sprite` : white-bg I2V animated sprite `.mp4` (e.g. walking camel, sailing ship)
                     -> per-frame lossless flood-fill alpha matting -> transparent VP9 `.webm`!

Outputs:
  1. `outputs/<slug>/review/ASSET_PROMPTS.md` (copy-pasteable 2-Wave Static + I2V prompts)
  2. `episodes/<slug>/assets.generated.ts` (typed presence map so TSX auto-upgrades
     from static fallback to live video plates / optional sprites with zero 404s!)
  3. `outputs/<slug>/review/asset_review_sheet.jpg` (visual review contact sheet)
"""
from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from scipy import ndimage as ndi

from vectorize import vectorize_asset

from _safety import (
    EPISODES_DIR,
    OUTPUTS_DIR,
    ROOT,
    public_path,
    resolve_inside,
    safe_asset_id,
    safe_slug,
)

SHARED_PROPS = ROOT / "public/shared/props"
IMG_EXTS = (".png", ".jpg", ".jpeg", ".webp")
VEC_EXTS = (".svg",)
VID_EXTS = (".mp4", ".webm", ".mov", ".mkv")


def _flood_cutout_rgb(arr: np.ndarray, thresh: int = 238, clear_holes: bool = True) -> np.ndarray:
    """Lossless white-background flood-fill with Porter-Duff inverse-over white-matte decontamination."""
    rgb = arr.astype(np.float32)
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    near_white = (r >= thresh) & (g >= thresh) & (b >= thresh)
    labeled, _ = ndi.label(near_white)
    border_labels = (
        set(np.unique(labeled[0, :]))
        | set(np.unique(labeled[-1, :]))
        | set(np.unique(labeled[:, 0]))
        | set(np.unique(labeled[:, -1]))
    )
    border_labels.discard(0)
    bg = np.isin(labeled, list(border_labels))
    if clear_holes:
        mx = np.maximum(np.maximum(r, g), b)
        mn = np.minimum(np.minimum(r, g), b)
        chroma = mx - mn
        enclosed_white = (~bg) & (mn >= 235) & (chroma <= 10)
        bg = bg | enclosed_white

    dist = ndi.distance_transform_edt(~bg)
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    ink_core = (~bg) & ((dist > 2.2) | (lum < 115.0))
    fringe = (~bg) & (~ink_core)

    out_rgb = rgb.copy()
    alpha = np.where(bg, 0.0, 255.0).astype(np.float32)

    if np.any(ink_core) and np.any(fringe):
        _, nearest_idx = ndi.distance_transform_edt(~ink_core, return_indices=True)
        fg_rgb = rgb[nearest_idx[0], nearest_idx[1]]

        d_obs = 255.0 - rgb
        d_fg = 255.0 - fg_rgb
        denom = np.sum(d_fg * d_fg, axis=2)
        dot = np.sum(d_obs * d_fg, axis=2)
        est_a = np.where(denom > 180.0, np.clip(dot / np.maximum(denom, 1.0), 0.0, 1.0), 1.0)
        est_a = np.where(est_a < 0.08, 0.0, est_a)

        decontam = fringe & (denom > 180.0) & (est_a < 0.96)
        for c in range(3):
            out_rgb[:, :, c] = np.where(decontam, fg_rgb[:, :, c], out_rgb[:, :, c])
        alpha = np.where(fringe, est_a * 255.0, alpha)

    transparent = alpha < 1.0
    for c in range(3):
        out_rgb[:, :, c] = np.where(transparent, 0.0, out_rgb[:, :, c])

    return np.dstack([np.clip(out_rgb, 0, 255).astype(np.uint8), np.clip(alpha, 0, 255).astype(np.uint8)])


VELLUM_PRINT_PALETTE: tuple[tuple[int, int, int], ...] = (
    (36, 26, 18),
    (152, 56, 32),
    (40, 64, 88),
    (176, 144, 88),
    (238, 230, 217),
    (240, 218, 182),
)


def quantize_vellum_print(
    rgba: np.ndarray,
    *,
    ink_thicken_px: int = 0,
    palette: tuple[tuple[int, int, int], ...] = VELLUM_PRINT_PALETTE,
) -> np.ndarray:
    """Lock opaque foreground pixels onto the 6-tone flat print palette."""
    out = rgba.copy()
    fg = out[:, :, 3] >= 24
    if not np.any(fg):
        return out

    rgb = out[:, :, :3].astype(np.float32)
    pal = np.array(palette, dtype=np.float32)
    weights = np.array([0.30, 0.59, 0.11], dtype=np.float32)

    fg_rgb = rgb[fg]
    diff = fg_rgb[:, None, :] - pal[None, :, :]
    dist2 = np.sum((diff * diff) * weights[None, None, :], axis=2)
    nearest = np.argmin(dist2, axis=1)

    idx_map = np.full(out.shape[:2], -1, dtype=np.int16)
    idx_map[fg] = nearest.astype(np.int16)

    smoothed = ndi.median_filter(idx_map, size=3)
    interior = (out[:, :, 3] >= 220) & (idx_map > 0) & (smoothed >= 0)
    idx_map[interior] = smoothed[interior]

    if ink_thicken_px > 0:
        ink_mask = idx_map == 0
        dilated_ink = ndi.binary_dilation(ink_mask, iterations=int(ink_thicken_px)) & (out[:, :, 3] >= 128)
        idx_map[dilated_ink] = 0

    quant_rgb = np.array(palette, dtype=np.uint8)
    valid = idx_map >= 0
    out_rgb = out[:, :, :3]
    out_rgb[valid] = quant_rgb[idx_map[valid]]
    out[:, :, :3] = out_rgb
    return out


def cutout_white(
    src: Path,
    dst: Path,
    thresh: int = 242,
    pad: int = 12,
    crop: bool = True,
    clear_holes: bool = True,
    palette_lock: bool = False,
    ink_thicken_px: int = 0,
) -> tuple[int, int]:
    """Lossless boundary flood-fill cutout on pure solid white (#FFFFFF) with enclosed-hole & fringe removal."""
    im = Image.open(src).convert("RGBA")
    arr_rgba = np.array(im, dtype=np.uint8)
    if (arr_rgba[:, :, 3] < 240).mean() > 0.05:
        rgba = arr_rgba
    else:
        rgba = _flood_cutout_rgb(arr_rgba[:, :, :3], thresh=thresh, clear_holes=clear_holes)

    if palette_lock or ink_thicken_px > 0:
        rgba = quantize_vellum_print(rgba, ink_thicken_px=int(ink_thicken_px))

    h, w, _ = rgba.shape
    if crop:
        ys, xs = np.where(rgba[:, :, 3] > 16)
        if len(xs) > 0 and len(ys) > 0:
            y0, y1 = max(0, int(ys.min()) - pad), min(h, int(ys.max()) + pad + 1)
            x0, x1 = max(0, int(xs.min()) - pad), min(w, int(xs.max()) + pad + 1)
            rgba = rgba[y0:y1, x0:x1]

    dst.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgba, "RGBA").save(dst)
    return int(rgba.shape[1]), int(rgba.shape[0])


def _resolve_neural_upscaler() -> tuple[str, Path] | None:
    """Locate a CUDA/spandrel Python executable and RealESRGAN_x4plus_anime_6B model if installed."""
    if os.environ.get("CUMIN_NO_NEURAL_UPSCALE") == "1" or os.environ.get("VELLUM_NO_NEURAL_UPSCALE") == "1":
        return None
    model_candidates = [
        Path(p)
        for p in (
            os.environ.get("VELLUM_UPSCALE_MODEL"),
            os.environ.get("CUMIN_UPSCALE_MODEL"),
            "/home/kyle/data/llm/comfyui/models/upscale_models/RealESRGAN_x4plus_anime_6B.pth",
            str(Path.home() / "ComfyUI/models/upscale_models/RealESRGAN_x4plus_anime_6B.pth"),
        )
        if p
    ]
    model_path = next((p for p in model_candidates if p.is_file() and p.stat().st_size > 1_000_000), None)
    if model_path is None:
        return None
    py_candidates = [
        p
        for p in (
            os.environ.get("VELLUM_UPSCALE_PYTHON"),
            os.environ.get("CUMIN_UPSCALE_PYTHON"),
            "/home/kyle/data/llm/comfyui/venv/bin/python",
            str(Path.home() / "ComfyUI/venv/bin/python"),
            sys.executable,
        )
        if p and Path(p).is_file()
    ]
    helper = Path(__file__).resolve().parent / "upscale_frames.py"
    if not helper.is_file():
        return None
    for py in py_candidates:
        probe = subprocess.run([py, "-c", "import torch, spandrel"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if probe.returncode == 0:
            return py, model_path
    return None


def _probe_video_meta(src: Path) -> tuple[int, int, str]:
    out = subprocess.check_output(
        [
            "ffprobe", "-v", "error", "-select_streams", "v:0",
            "-show_entries", "stream=width,height,r_frame_rate",
            "-of", "csv=p=0", str(src),
        ],
        text=True,
    ).strip()
    parts = out.split(",")
    return int(parts[0]), int(parts[1]), parts[2]


def process_video_scene(src: Path, dst: Path, pingpong: bool = True, min_long_edge: int = 1920) -> None:
    """Normalize a full-bleed I2V video plate into a crisp BT.709 H.264 MP4 loop for Remotion."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    enc_args = [
        "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "13",
        "-preset", "slow", "-colorspace", "bt709", "-color_primaries", "bt709",
        "-color_trc", "bt709", "-movflags", "+faststart", str(dst),
    ]
    w, h, fps_str = _probe_video_meta(src)
    upscaler = _resolve_neural_upscaler() if max(w, h) < min_long_edge else None
    if upscaler is not None:
        py_bin, model_path = upscaler
        helper = Path(__file__).resolve().parent / "upscale_frames.py"
        with tempfile.TemporaryDirectory(prefix="vellum_vscene_up_") as td:
            tdp = Path(td)
            raw_dir = tdp / "raw"
            up_dir = tdp / "up"
            raw_dir.mkdir()
            up_dir.mkdir()
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(src), str(raw_dir / "f_%04d.png")], check=True)
            subprocess.run(
                [py_bin, str(helper), "--in-dir", str(raw_dir), "--out-dir", str(up_dir), "--model", str(model_path), "--target-long-edge", str(min_long_edge)],
                check=True,
            )
            if pingpong:
                filt = "[0:v]split=2[f][r];[r]reverse,trim=start_frame=1,setpts=PTS-STARTPTS[rr];[f][rr]concat=n=2:v=1:a=0[out]"
                subprocess.run(
                    ["ffmpeg", "-y", "-v", "error", "-framerate", fps_str, "-i", str(up_dir / "f_%04d.png"), "-filter_complex", filt, "-map", "[out]", *enc_args],
                    check=True,
                )
            else:
                subprocess.run(
                    ["ffmpeg", "-y", "-v", "error", "-framerate", fps_str, "-i", str(up_dir / "f_%04d.png"), *enc_args],
                    check=True,
                )
        return

    up_filter = (
        f"scale='if(lt(max(iw,ih),{min_long_edge}),trunc(iw*{min_long_edge}/max(iw,ih)/2)*2,iw)'"
        f":'if(lt(max(iw,ih),{min_long_edge}),trunc(ih*{min_long_edge}/max(iw,ih)/2)*2,ih)':flags=lanczos,"
        "hqdn3d=1.0:1.0:2.0:2.0,unsharp=5:5:0.75:3:3:0.0"
    )
    if pingpong:
        filt = (
            f"[0:v]{up_filter},split=2[f][r];"
            "[r]reverse,trim=start_frame=1,setpts=PTS-STARTPTS[rr];"
            "[f][rr]concat=n=2:v=1:a=0[out]"
        )
        subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-i", str(src), "-filter_complex", filt, "-map", "[out]", *enc_args],
            check=True,
        )
    else:
        subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-i", str(src), "-vf", up_filter, *enc_args],
            check=True,
        )


def process_video_sprite(
    src: Path,
    dst: Path,
    thresh: int = 232,
    fps: int = 24,
    min_long_edge: int = 960,
) -> None:
    """Convert a white-background I2V sprite clip into a crisp high-res 24fps transparent VP9 (.webm) loop!"""
    dst.parent.mkdir(parents=True, exist_ok=True)
    w, h, _ = _probe_video_meta(src)
    upscaler = _resolve_neural_upscaler() if max(w, h) < min_long_edge else None
    with tempfile.TemporaryDirectory(prefix="vellum_vsprite_") as td:
        tdp = Path(td)
        in_dir = tdp / "in"
        out_dir = tdp / "out"
        in_dir.mkdir()
        out_dir.mkdir()
        if upscaler is not None:
            py_bin, model_path = upscaler
            helper = Path(__file__).resolve().parent / "upscale_frames.py"
            raw_dir = tdp / "raw"
            raw_dir.mkdir()
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(src), "-vf", f"fps={fps}", str(raw_dir / "f_%04d.png")], check=True)
            subprocess.run(
                [py_bin, str(helper), "--in-dir", str(raw_dir), "--out-dir", str(in_dir), "--model", str(model_path), "--target-long-edge", str(min_long_edge)],
                check=True,
            )
        else:
            vf = (
                f"fps={fps},"
                f"scale='if(lt(max(iw,ih),{min_long_edge}),trunc(iw*{min_long_edge}/max(iw,ih)/2)*2,iw)'"
                f":'if(lt(max(iw,ih),{min_long_edge}),trunc(ih*{min_long_edge}/max(iw,ih)/2)*2,ih)':flags=lanczos,"
                "unsharp=5:5:0.65:3:3:0.0"
            )
            subprocess.run(
                ["ffmpeg", "-y", "-v", "error", "-i", str(src), "-vf", vf, str(in_dir / "f_%04d.png")],
                check=True,
            )
        frames = sorted(in_dir.glob("f_*.png"))
        if not frames:
            raise RuntimeError(f"No frames extracted from {src}")
        # Pass 1: matte each frame to disk and compute union bounding box (O(1) RAM, avoids 4K OOM)
        mat_dir = tdp / "mat"
        mat_dir.mkdir()
        min_x, min_y = 10**9, 10**9
        max_x, max_y = 0, 0
        w = h = 0
        mat_paths: list[Path] = []
        for i, fp in enumerate(frames, 1):
            arr = np.array(Image.open(fp).convert("RGB"), dtype=np.uint8)
            rgba = _flood_cutout_rgb(arr, thresh=thresh)
            h, w, _ = rgba.shape
            mp = mat_dir / f"m_{i:04d}.png"
            Image.fromarray(rgba, "RGBA").save(mp)
            mat_paths.append(mp)
            ys, xs = np.where(rgba[:, :, 3] > 20)
            if len(xs) > 0:
                min_x = min(min_x, int(xs.min()))
                max_x = max(max_x, int(xs.max()))
                min_y = min(min_y, int(ys.min()))
                max_y = max(max_y, int(ys.max()))
        if max_x < min_x or max_y < min_y:
            min_x, min_y, max_x, max_y = 0, 0, max(0, w - 1), max(0, h - 1)
        pad = 12
        x0, x1 = max(0, min_x - pad), min(w, max_x + pad + 1)
        y0, y1 = max(0, min_y - pad), min(h, max_y + pad + 1)
        # Ensure even dimensions for VP9
        if (x1 - x0) % 2 == 1:
            x1 = min(w, x1 + 1) if x1 < w else max(0, x0 - 1)
        if (y1 - y0) % 2 == 1:
            y1 = min(h, y1 + 1) if y1 < h else max(0, y0 - 1)
        # Pass 2: crop each matted frame directly to output directory
        for i, mp in enumerate(mat_paths, 1):
            with Image.open(mp) as im:
                im.crop((x0, y0, x1, y1)).save(out_dir / f"f_{i:04d}.png")
        subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error",
                "-framerate", str(fps), "-i", str(out_dir / "f_%04d.png"),
                "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-b:v", "0", "-crf", "12",
                "-deadline", "good", "-cpu-used", "2", "-auto-alt-ref", "0", str(dst),
            ],
            check=True,
        )


def emit_prompt_sheet(slug: str, manifest: dict, ep_dir: Path, out_dir: Path | None = None) -> Path:
    """Write a crystal-clear, dependency-sorted 2-Wave ASSET_PROMPTS.md (zero guesswork!).

    Automatically separates:
      - Wave 1: Pending Static Images (zero prerequisites -> run all in parallel!)
      - Wave 2: Pending I2V Videos (explicitly marks whether the base frame is READY or waiting on Wave 1)
      - Wave 3: Fixed 2-line compile & preview command
      - Collapsed footer: Already-READY assets (out of the way!)
    """
    clean_slug = safe_slug(slug)
    raw_dir = ep_dir / "raw_art"
    raw_dir.mkdir(parents=True, exist_ok=True)
    review_dir = out_dir if out_dir is not None else resolve_inside(OUTPUTS_DIR, f"{clean_slug}/review", "review directory")
    review_dir.mkdir(parents=True, exist_ok=True)
    md_path = review_dir / "ASSET_PROMPTS.md"
    try:
        raw_rel = str(raw_dir.relative_to(ROOT))
    except ValueError:
        raw_rel = str(raw_dir)

    assets = manifest.get("assets", [])
    wave1_static: list[dict] = []
    wave2_video: list[dict] = []
    done_items: list[dict] = []

    for item in assets:
        dst = public_path(item["target"], f"assets.json target for '{item.get('id', '?')}'")
        if dst.exists():
            done_items.append(item)
        elif item.get("kind", "cutout") in ("video_scene", "video_sprite"):
            wave2_video.append(item)
        else:
            wave1_static.append(item)

    lines = [
        f"# `{slug}` 素材生产执行单（按波次顺序执行，零纠结）",
        "",
        f"> **当前进度**：✅ 已入库 **{len(done_items)}** 项 ｜ 🖼 Wave 1 待出静图 **{len(wave1_static)}** 项 ｜ 🎬 Wave 2 待出动态 I2V **{len(wave2_video)}** 项",
        f"> **统一投放目录**：`{raw_rel}/`（本地 ComfyUI `Qwen-Image`/`H3` 或任意云端平台出图后都丢这里）",
        "",
        "---",
        "",
        "## Wave 1：先出静态图（无任何前置依赖，全部可并行一次出完）",
        "",
    ]

    if not wave1_static:
        lines.extend(["✅ **所有静态图已全部就绪！直接跳到 Wave 2。**", ""])
    else:
        for idx, item in enumerate(wave1_static, 1):
            aid = item["id"]
            tag = "可选增强" if item.get("optional") else "必需"
            lines.extend(
                [
                    f"### 1.{idx} `{aid}.png`（{item.get('aspect', '1:1')} · {tag}）",
                    f"- **保存路径**：`{raw_rel}/{aid}.png`（也支持 `.jpg`/`.webp`，**白底不要自己抠图，脚本自动无损抠**）",
                ]
            )
            if item.get("notes"):
                lines.append(f"- **用途**：{item['notes']}")
            lines.extend(["", "```text", item.get("prompt", "").strip(), "```", ""])

    lines.extend(
        [
            "---",
            "",
            "## Wave 2：图生视频 I2V 动态增强（全部可选，不跑也会自动用静图兜底）",
            "",
        ]
    )

    if not wave2_video:
        lines.extend(["✅ **所有 I2V 动态素材已就绪！**", ""])
    else:
        for idx, item in enumerate(wave2_video, 1):
            aid = item["id"]
            kind = item.get("kind")
            base_frame = item.get("baseFrame", "")
            # For video_sprite, prefer white-background raw_art image as I2V first frame!
            base_id = Path(base_frame).stem if base_frame else ""
            raw_cand = next((raw_dir / f"{base_id}{ext}" for ext in IMG_EXTS if (raw_dir / f"{base_id}{ext}").exists()), None)
            if kind == "video_sprite":
                if raw_cand:
                    try:
                        first_frame_display = str(raw_cand.relative_to(ROOT))
                    except ValueError:
                        first_frame_display = str(raw_cand)
                else:
                    first_frame_display = f"{raw_rel}/{base_id}.png"
                frame_ready = raw_cand is not None
                frame_note = "（⚠️ 必须喂**白底原图**，不要喂透明抠图，否则视频背景会变黑）"
            else:
                pub_frame = resolve_inside(ROOT, base_frame, f"baseFrame for '{aid}'") if base_frame else None
                first_frame_display = base_frame
                frame_ready = bool(pub_frame and pub_frame.exists())
                frame_note = ""

            badge = "🟢 首帧已就绪，现在就能直接跑" if frame_ready else f"⏳ 需先完成 Wave 1 的 `{base_id}.png`"
            lines.extend(
                [
                    f"### 2.{idx} `{aid}.mp4`（{item.get('aspect', '9:16')} · {badge}）",
                    f"- **拖入作 I2V 首帧的图片**：`{first_frame_display}` {frame_note}".rstrip(),
                    f"- **生成后保存路径**：`{raw_rel}/{aid}.mp4`（建议 4–5 秒）",
                ]
            )
            if item.get("notes"):
                lines.append(f"- **效果说明**：{item['notes']}")
            lines.extend(["", "```text", item.get("prompt", "").strip(), "```", ""])

    lines.extend(
        [
            "---",
            "",
            "## Wave 3：一键自动入库 & 15 秒预览（放完任何一批素材后直接跑这两行）",
            "",
            "```bash",
            f"pnpm vellum assets {slug}   # 自动白底抠图 / 自动视频逐帧抠透明通道 / 自动更新清单",
            f"pnpm vellum preview {slug}  # 15 秒生成 540p30 审查版",
            f"# 确认定型后出 2K 60fps 终版：",
            f"pnpm vellum master {slug}",
            "```",
            "",
        ]
    )

    if done_items:
        lines.extend(
            [
                "---",
                "",
                f"<details><summary>✅ 已入库素材（共 {len(done_items)} 项，无需重复生成，点开可查原提示词）</summary>",
                "",
            ]
        )
        for item in done_items:
            lines.append(f"- **`{item['id']}`** → `public/{item['target']}`（{item.get('kind')} · {item.get('aspect', '')}）")
        lines.extend(["", "</details>", ""])

    md_path.write_text("\n".join(lines), encoding="utf-8")
    return md_path


def emit_ts_manifest(slug: str, present_map: dict[str, str | None]) -> Path:
    """Emit typed TS asset availability map so episodes seamlessly upgrade when files appear."""
    clean_slug = safe_slug(slug)
    ts_path = resolve_inside(EPISODES_DIR, f"{clean_slug}/assets.generated.ts", "assets manifest output")
    lines = [
        "/* AUTO-GENERATED by engine/python/process_assets.py — do not hand-edit. */",
        "export const ASSETS = {",
    ]
    for k, v in present_map.items():
        val = json.dumps(v) if v is not None else "null"
        lines.append(f"  {json.dumps(k)}: {val},")
    lines.append("} as const;")
    lines.append("")
    ts_path.write_text("\n".join(lines), encoding="utf-8")
    return ts_path


def build_review_sheet(ready_items: list[tuple[str, Path]], out_path: Path) -> None:
    img_items = [(aid, p) for aid, p in ready_items if p.suffix.lower() in IMG_EXTS + VEC_EXTS]
    if not img_items:
        return
    cols = min(4, len(img_items))
    rows = math.ceil(len(img_items) / cols)
    cell_w, cell_h, pad = 420, 440, 24
    sheet = Image.new("RGB", (cols * cell_w + (cols + 1) * pad, rows * cell_h + (rows + 1) * pad), (239, 233, 219))
    draw = ImageDraw.Draw(sheet)

    for idx, (aid, path) in enumerate(img_items):
        r, c = divmod(idx, cols)
        x0 = pad + c * (cell_w + pad)
        y0 = pad + r * (cell_h + pad)
        draw.rectangle([x0, y0, x0 + cell_w, y0 + cell_h], outline=(199, 184, 158), width=2)
        if path.suffix.lower() == ".svg":
            rsvg = shutil.which("rsvg-convert")
            if not rsvg:
                draw.text((x0 + 14, y0 + cell_h // 2), f"[SVG] {aid}", fill=(30, 24, 17))
                continue
            import io as _io
            png_bytes = subprocess.check_output([rsvg, "-w", str(cell_w - 28), str(path)])
            im = Image.open(_io.BytesIO(png_bytes)).convert("RGBA")
        else:
            im = Image.open(path).convert("RGBA")
        im.thumbnail((cell_w - 28, cell_h - 60), Image.Resampling.LANCZOS)
        px = x0 + (cell_w - im.width) // 2
        py = y0 + 14 + (cell_h - 60 - im.height) // 2
        sheet.paste(im, (px, py), im)
        tag = "SVG" if path.suffix.lower() == ".svg" else f"{im.width}x{im.height}"
        draw.text((x0 + 14, y0 + cell_h - 32), f"{aid} ({tag})", fill=(30, 24, 17))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, quality=92)


def process_assets(manifest_path: Path, force: bool = False) -> int:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    slug = safe_slug(manifest["id"])
    ep_dir = resolve_inside(EPISODES_DIR, slug, "episode directory")
    raw_dir = ep_dir / "raw_art"
    raw_dir.mkdir(parents=True, exist_ok=True)
    SHARED_PROPS.mkdir(parents=True, exist_ok=True)

    ready_items: list[tuple[str, Path]] = []
    present_map: dict[str, str | None] = {}
    missing_required: list[str] = []
    missing_optional: list[str] = []

    print(f"[vellum-assets] processing asset manifest for '{slug}'...")
    for item in manifest.get("assets", []):
        aid = safe_asset_id(item["id"])
        kind = item.get("kind", "cutout")
        dst = public_path(item["target"], f"assets.json target for '{aid}'")
        reusable = bool(item.get("reusable", False))
        is_vid = kind in ("video_scene", "video_sprite")
        shared_dst = resolve_inside(SHARED_PROPS, f"{aid}.png", f"shared prop for '{aid}'")

        exts = VID_EXTS if is_vid else IMG_EXTS
        raw_src: Path | None = None
        for ext in exts:
            cand = raw_dir / f"{aid}{ext}"
            if cand.exists():
                raw_src = cand
                break

        if raw_src is not None and (force or not dst.exists() or raw_src.stat().st_mtime > dst.stat().st_mtime):
            vec_mode = item.get("vectorize")
            if kind == "svg_cutout" or (kind == "cutout" and dst.suffix.lower() == ".svg"):
                with tempfile.TemporaryDirectory(prefix="vellum_svgcut_") as td:
                    tmp_png = Path(td) / "cutout.png"
                    w, h = cutout_white(
                        raw_src,
                        tmp_png,
                        thresh=int(item.get("whiteThresh", 242)),
                        pad=int(item.get("pad", 12)),
                        crop=bool(item.get("crop", True)),
                        clear_holes=bool(item.get("clearHoles", True)),
                        palette_lock=bool(item.get("paletteLock", False)),
                        ink_thicken_px=int(item.get("inkThickenPx", 0)),
                    )
                    src_rgba = Image.open(tmp_png).convert("RGBA")
                    vres = vectorize_asset(
                        src_rgba,
                        dst,
                        mode=str(vec_mode or "vtracer"),
                        strip_bg=True,
                        temperature=float(item.get("usvgTemperature", 0.4)),
                        max_mae_pct=float(item.get("maxMaePct", 7.5)),
                        min_iou=float(item.get("minIou", 0.86)),
                    )
                fb = f" [fallback: {vres.fallback_reason}]" if vres.fallback_used else ""
                print(
                    f"  [SVG   ] {aid} -> public/{item['target']} "
                    f"({vres.engine}, {vres.bytes_size / 1024:.1f}KB, MAE={vres.mae_pct}%, IoU={vres.iou}){fb}"
                )
                if reusable:
                    shutil.copy2(dst, resolve_inside(SHARED_PROPS, f"{aid}.svg", f"shared svg prop for '{aid}'"))
            elif kind == "cutout":
                w, h = cutout_white(
                    raw_src,
                    dst,
                    thresh=int(item.get("whiteThresh", 242)),
                    pad=int(item.get("pad", 12)),
                    crop=bool(item.get("crop", True)),
                    clear_holes=bool(item.get("clearHoles", True)),
                    palette_lock=bool(item.get("paletteLock", False)),
                    ink_thicken_px=int(item.get("inkThickenPx", 0)),
                )
                print(f"  [CUTOUT] {aid} -> public/{item['target']} ({w}x{h})")
                if reusable and dst.resolve() != shared_dst.resolve():
                    shutil.copy2(dst, shared_dst)
                if vec_mode:
                    svg_dst = dst.with_suffix(".svg")
                    src_rgba = Image.open(dst).convert("RGBA")
                    vres = vectorize_asset(
                        src_rgba,
                        svg_dst,
                        mode=str(vec_mode),
                        strip_bg=True,
                        temperature=float(item.get("usvgTemperature", 0.4)),
                        max_mae_pct=float(item.get("maxMaePct", 7.5)),
                        min_iou=float(item.get("minIou", 0.86)),
                    )
                    fb = f" [fallback: {vres.fallback_reason}]" if vres.fallback_used else ""
                    print(
                        f"  [  +SVG] {aid} -> public/{Path(item['target']).with_suffix('.svg').as_posix()} "
                        f"({vres.engine}, {vres.bytes_size / 1024:.1f}KB, MAE={vres.mae_pct}%, IoU={vres.iou}){fb}"
                    )
            elif kind == "scene":
                dst.parent.mkdir(parents=True, exist_ok=True)
                im = Image.open(raw_src).convert("RGB")
                im.save(dst, quality=96, subsampling=0)
                print(f"  [SCENE ] {aid} -> public/{item['target']} ({im.width}x{im.height})")
            elif kind == "video_scene":
                process_video_scene(raw_src, dst, pingpong=bool(item.get("pingpong", True)))
                print(f"  [VSCENE] {aid} -> public/{item['target']}")
            elif kind == "video_sprite":
                sprite_fps = int(item.get("fps", 24))
                process_video_sprite(raw_src, dst, thresh=int(item.get("whiteThresh", 232)), fps=sprite_fps)
                print(f"  [VSPRIT] {aid} -> public/{item['target']} (VP9 alpha @{sprite_fps}fps)")
        elif not dst.exists() and reusable and not is_vid:
            cand_shared = (
                resolve_inside(SHARED_PROPS, f"{aid}.svg", f"shared svg prop for '{aid}'")
                if dst.suffix.lower() == ".svg"
                else shared_dst
            )
            if cand_shared.exists():
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(cand_shared, dst)
                print(f"  [SHARED] {aid} <- public/shared/props/{cand_shared.name}")

        if dst.exists():
            ready_items.append((aid, dst))
            present_map[aid] = item["target"]
            if dst.suffix.lower() != ".svg" and dst.with_suffix(".svg").exists():
                present_map[f"{aid}_svg"] = Path(item["target"]).with_suffix(".svg").as_posix()
            if reusable and not is_vid and not shared_dst.exists() and dst.suffix.lower() == ".png":
                shutil.copy2(dst, shared_dst)
            print(f"  [  OK  ] {aid:24s} -> public/{item['target']}")
        else:
            present_map[aid] = None
            ext_hint = ".mp4" if is_vid else ".png"
            if item.get("optional", False):
                missing_optional.append(aid)
                print(f"  [ OPT  ] {aid:24s} -> missing (drop {raw_dir.relative_to(ROOT)}/{aid}{ext_hint})")
            else:
                missing_required.append(aid)
                print(f"  [ MISS ] {aid:24s} -> REQUIRED (drop {raw_dir.relative_to(ROOT)}/{aid}{ext_hint})")

    ts_path = emit_ts_manifest(slug, present_map)
    print(f"[vellum-assets] ts manifest  -> {ts_path.relative_to(ROOT)}")

    review_dir = resolve_inside(OUTPUTS_DIR, f"{slug}/review", "review directory")
    review_dir.mkdir(parents=True, exist_ok=True)

    md_path = emit_prompt_sheet(slug, manifest, ep_dir, out_dir=review_dir)
    print(f"[vellum-assets] prompt sheet -> {md_path.relative_to(ROOT)}")

    sheet_path = review_dir / "asset_review_sheet.jpg"
    build_review_sheet(ready_items, sheet_path)
    if sheet_path.exists():
        print(f"[vellum-assets] review sheet -> {sheet_path.relative_to(ROOT)}")

    if missing_required:
        print(
            f"[vellum-assets] Missing required assets: {', '.join(missing_required)}. "
            f"See {md_path.relative_to(ROOT)} for copy-pasteable prompts.",
            file=sys.stderr,
        )
        return 1
    if missing_optional:
        print(
            f"[vellum-assets] Optional enhancement assets ready for drop-in: {', '.join(missing_optional)} "
            f"(see {md_path.relative_to(ROOT)})."
        )
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", required=True, help="Path to episodes/<slug>/assets.json")
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()
    return process_assets(Path(args.config), force=args.force)


if __name__ == "__main__":
    raise SystemExit(main())
