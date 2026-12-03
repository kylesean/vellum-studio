#!/usr/bin/env python3
"""Unit & integration tests for Vellum Studio deterministic Python compilers."""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine/python"))

from _safety import resolve_inside, round_frame, safe_beat_id, safe_slug, validate_api_base_url
from build_audio import (
    align_beat_proportional,
    resolve_asr_provider,
    resolve_tts_provider,
    synth_micro_sfx,
)
from build_map import _decode_topojson, build_map, hex_to_rgb, load_land_polygons, project_pt
from process_assets import VELLUM_PRINT_PALETTE, cutout_white, emit_prompt_sheet, process_assets, quantize_vellum_print


class TestVellumPipeline(unittest.TestCase):
    def test_cutout_white_preserves_opaque_subject_and_clears_background(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            src = Path(td) / "raw.png"
            dst = Path(td) / "cut.png"
            # Pure white 120x120 canvas with a 40x40 brick-red square centered
            arr = np.full((120, 120, 3), 255, dtype=np.uint8)
            arr[40:80, 40:80] = (184, 57, 32)
            Image.fromarray(arr, "RGB").save(src)
            w, h = cutout_white(src, dst, pad=6, crop=True)
            self.assertGreaterEqual(w, 40)
            self.assertGreaterEqual(h, 40)
            out = np.array(Image.open(dst).convert("RGBA"))
            # Corners must be fully transparent; center must be fully opaque
            self.assertEqual(int(out[0, 0, 3]), 0)
            self.assertEqual(int(out[out.shape[0] // 2, out.shape[1] // 2, 3]), 255)

    def test_emit_prompt_sheet_separates_waves_and_hides_ready_items(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            ep_dir = Path(td) / "demo"
            manifest = {
                "id": "demo",
                "assets": [
                    {"id": "done_prop", "kind": "cutout", "target": "shared/props/wooden_spoon.png", "prompt": "spoon"},
                    {"id": "missing_static", "kind": "cutout", "target": "episodes/demo/props/missing_static.png", "prompt": "static prompt"},
                    {"id": "missing_i2v", "kind": "video_sprite", "baseFrame": "episodes/demo/props/missing_static.png", "target": "episodes/demo/props/missing_i2v.webm", "prompt": "i2v prompt"},
                ],
            }
            md_path = emit_prompt_sheet("demo", manifest, ep_dir, out_dir=Path(td) / "review")
            md = md_path.read_text("utf-8")
            self.assertIn("## Wave 1", md)
            self.assertIn("missing_static.png", md)
            self.assertIn("## Wave 2", md)
            self.assertIn("missing_i2v.mp4", md)
            self.assertIn("<details>", md)
            self.assertIn("done_prop", md)

    def test_mode_d_storybook_map_generates_base_coast_and_zone(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            rel_prefix = Path(td).relative_to("/")
            # Build small 320x240 test map directly inside .cache/test_map under public/
            pub_tmp = ROOT / "public/_test_map_tmp"
            try:
                cfg = {
                    "width": 320,
                    "height": 240,
                    "bbox": {"lon0": -10, "lon1": 25, "lat0": 34, "lat1": 60},
                    "seaColor": "#F6EEE1",
                    "landColor": "#E3D6C0",
                    "coastSmooth": 3.0,
                    "coastStroke": "#241811",
                    "coastWidth": 3.0,
                    "baseFile": "_test_map_tmp/base.png",
                    "coastFile": "_test_map_tmp/coast.png",
                    "zones": [
                        {
                            "name": "italy",
                            "file": "_test_map_tmp/italy.png",
                            "color": "#AB6E5C",
                            "inlandFeather": 2.0,
                            "polygons": [[[7, 46], [14, 46], [18, 39], [16, 36], [8, 38]]],
                        }
                    ],
                }
                build_map(cfg)
                self.assertTrue((pub_tmp / "base.png").exists())
                self.assertTrue((pub_tmp / "coast.png").exists())
                self.assertTrue((pub_tmp / "italy.png").exists())
                coast = np.array(Image.open(pub_tmp / "coast.png").convert("RGBA"))
                # Coast must be sparse outline, NOT solid opaque block!
                opaque_ratio = (coast[:, :, 3] > 128).mean()
                self.assertGreater(opaque_ratio, 0.005)
                self.assertLess(opaque_ratio, 0.35)
            finally:
                if pub_tmp.exists():
                    import shutil
                    shutil.rmtree(pub_tmp)

    def test_pluggable_tts_and_asr_providers(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            ep_dir = Path(td)
            self.assertEqual(resolve_tts_provider({"tts": {"provider": "edge"}}, ep_dir).name, "edge")
            self.assertEqual(resolve_tts_provider({"tts": {"provider": "openai"}}, ep_dir).name, "openai")
            self.assertEqual(resolve_tts_provider({"tts": {"provider": "local"}}, ep_dir).name, "local")

            self.assertEqual(resolve_asr_provider({"asr": {"provider": "faster-whisper"}}, ep_dir).name, "faster-whisper")
            self.assertEqual(resolve_asr_provider({"asr": {"provider": "openai-whisper"}}, ep_dir).name, "openai-whisper")
            self.assertEqual(resolve_asr_provider({"asr": {"provider": "groq"}}, ep_dir).name, "openai-whisper")
            self.assertEqual(resolve_asr_provider({"asr": {"provider": "none"}}, ep_dir).name, "none")

            # Proportional alignment fallback
            words = align_beat_proportional("Sugar traveled west", t0=1.0, dur=1.5, fps=60)
            self.assertEqual([w["w"] for w in words], ["Sugar", "traveled", "west"])
            self.assertAlmostEqual(words[0]["s"], 1.0, places=2)
            self.assertAlmostEqual(words[-1]["e"], 2.5, places=2)

            # External JSON ASR provider
            ext_file = ep_dir / "words.external.json"
            ext_file.write_text(
                json.dumps({"b01": [{"w": "hello", "s": 0.1, "e": 0.5}]}),
                encoding="utf-8",
            )
            ext_asr = resolve_asr_provider({"asr": {"provider": "external"}}, ep_dir)
            aligned = ext_asr.align_beat(ep_dir / "unused.wav", {"id": "b01", "en": "hello"}, t0=2.0, dur=1.0, fps=60)
            self.assertEqual(aligned[0]["w"], "hello")
            self.assertAlmostEqual(aligned[0]["s"], 2.1, places=3)

    def test_map_custom_geojson_source_and_geo_compliance_guard(self) -> None:
        with self.assertRaises(ValueError):
            load_land_polygons(source="world-atlas/countries-50m.json")
        # Absolute and traversal sources must be rejected
        with self.assertRaises(ValueError):
            load_land_polygons(source="/etc/passwd")
        with self.assertRaises(ValueError):
            load_land_polygons(source="../../etc/passwd")
        # Missing sourceObject or political object name in TopoJSON must fail loudly
        fake_topo = {
            "type": "Topology",
            "arcs": [[[0, 0], [1, 0], [1, 1], [0, 0]]],
            "objects": {"countries": {"type": "Polygon", "arcs": [[0]]}},
        }
        with self.assertRaises(ValueError):
            _decode_topojson(fake_topo, obj_name="land")
        with self.assertRaises(ValueError):
            _decode_topojson(fake_topo, obj_name="countries")

        src_dir = ROOT / "episodes/_test_map_src_tmp"
        try:
            src_dir.mkdir(parents=True, exist_ok=True)
            gj_path = src_dir / "custom_island.geojson"
            gj_path.write_text(
                json.dumps(
                    {
                        "type": "FeatureCollection",
                        "features": [
                            {
                                "type": "Feature",
                                "geometry": {
                                    "type": "Polygon",
                                    "coordinates": [[[10.0, 40.0], [16.0, 40.0], [16.0, 45.0], [10.0, 45.0], [10.0, 40.0]]],
                                },
                                "properties": {},
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )
            polys = load_land_polygons(source="episodes/_test_map_src_tmp/custom_island.geojson")
            self.assertEqual(len(polys), 1)
            self.assertEqual(len(polys[0][0]), 5)
        finally:
            if src_dir.exists():
                import shutil
                shutil.rmtree(src_dir)

    def test_preserve_islands_survives_heavy_coast_smooth(self) -> None:
        """A small island that Gaussian blur alone would erase must survive when preserveIslands=True."""
        src_dir = ROOT / "episodes/_test_island_src_tmp"
        pub_tmp = ROOT / "public/_test_island_out_tmp"
        try:
            src_dir.mkdir(parents=True, exist_ok=True)
            # Tiny ~10px island centered in a 200x200 map (bbox 0..20 lon, 0..20 lat)
            gj_path = src_dir / "tiny_island.geojson"
            gj_path.write_text(
                json.dumps(
                    {
                        "type": "FeatureCollection",
                        "features": [
                            {
                                "type": "Feature",
                                "geometry": {
                                    "type": "Polygon",
                                    "coordinates": [[[9.75, 9.75], [10.25, 9.75], [10.25, 10.25], [9.75, 10.25], [9.75, 9.75]]],
                                },
                                "properties": {},
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )
            cfg = {
                "width": 200,
                "height": 200,
                "source": "episodes/_test_island_src_tmp/tiny_island.geojson",
                "bbox": {"lon0": 0.0, "lon1": 20.0, "lat0": 0.0, "lat1": 20.0},
                "seaColor": "#000000",
                "landColor": "#FFFFFF",
                "coastSmooth": 3.0,  # sigma = 6.0 at 2x supersampling — would erase a 10px disk without restoration
                "preserveIslands": True,
                "baseFile": "_test_island_out_tmp/base.png",
            }
            build_map(cfg)
            arr = np.array(Image.open(pub_tmp / "base.png").convert("RGB"))
            # Center pixel at (100, 100) must still be land (bright), NOT erased to black sea
            self.assertGreater(int(arr[100, 100, 0]), 128, "preserveIslands=True must preserve small islands under coastSmooth")
        finally:
            import shutil
            if src_dir.exists():
                shutil.rmtree(src_dir)
            if pub_tmp.exists():
                shutil.rmtree(pub_tmp)

    def test_python_security_safety_and_parity(self) -> None:
        # Path traversal & slug / beat id / URL validation
        with self.assertRaises(ValueError):
            safe_slug("../../.ssh")
        with self.assertRaises(ValueError):
            safe_beat_id("a,drawtext=textfile=/etc/passwd")
        with self.assertRaises(ValueError):
            resolve_inside(ROOT / "public", "/etc/passwd", "target")
        with self.assertRaises(ValueError):
            resolve_inside(ROOT / "public", "../../evil.txt", "target")
        with self.assertRaises(ValueError):
            validate_api_base_url("http://evil.example.com/v1")
        with self.assertRaises(ValueError):
            validate_api_base_url("file:///etc/passwd")
        self.assertEqual(validate_api_base_url("https://api.openai.com/v1/"), "https://api.openai.com/v1")
        self.assertEqual(validate_api_base_url("http://127.0.0.1:8000/v1"), "http://127.0.0.1:8000/v1")

        # process_assets rejects traversal manifest id / target
        with tempfile.TemporaryDirectory() as td:
            bad_manifest = Path(td) / "assets.json"
            bad_manifest.write_text(
                json.dumps({"id": "../../../../tmp", "assets": [{"id": "x", "kind": "cutout", "target": "/tmp/evil.png"}]}),
                encoding="utf-8",
            )
            with self.assertRaises(ValueError):
                process_assets(bad_manifest)

        # build_map rejects traversal baseFile and 3-digit hex works
        self.assertEqual(hex_to_rgb("#FFF"), (255, 255, 255))
        with self.assertRaises(ValueError):
            build_map({"bbox": {"lon0": 0, "lon1": 10, "lat0": 0, "lat1": 10}, "baseFile": "/tmp/evil.png"})

        # Half-up rounding parity with TypeScript roundFrame()
        self.assertEqual(round_frame(0.025, 60), 2)
        self.assertEqual(round_frame(0.075, 60), 5)
        self.assertEqual(round_frame(0.125, 60), 8)

        # Unknown SFX kind raises ValueError instead of silently becoming chime
        with tempfile.TemporaryDirectory() as td:
            with self.assertRaises(ValueError):
                synth_micro_sfx("nonexistent_sfx", Path(td) / "x.wav")

        # Cross-antimeridian (dateline) projection: lon0=170, lon1=-170 -> span=20 deg
        dateline_bbox = {"lon0": 170.0, "lon1": -170.0, "lat0": -20.0, "lat1": 20.0}
        x_west, _ = project_pt(175.0, 0.0, dateline_bbox, 400, 400)
        x_east, _ = project_pt(-175.0, 0.0, dateline_bbox, 400, 400)
        self.assertAlmostEqual(x_west, 100.0, places=3)
        self.assertAlmostEqual(x_east, 300.0, places=3)
        with self.assertRaises(ValueError):
            build_map({"bbox": {"lon0": 10.0, "lon1": 10.0, "lat0": 0.0, "lat1": 10.0}, "baseFile": "_t/b.png"})

        # Silent visual mode resolves cleanly, palette quantization snaps to Vellum print tones,
        # and carved_atlas generates coastline ripples + interior contours
        with tempfile.TemporaryDirectory() as td:
            self.assertEqual(resolve_tts_provider({"silent": True}, Path(td)).name, "silent")
            self.assertEqual(resolve_tts_provider({"tts": {"provider": "silent"}}, Path(td)).name, "silent")
            sample = np.full((32, 32, 4), 255, dtype=np.uint8)
            sample[8:24, 8:24, :3] = (170, 50, 30)
            q = quantize_vellum_print(sample, ink_thicken_px=1)
            fg_cols = {tuple(int(c) for c in px) for px in q[q[:, :, 3] >= 24][:, :3]}
            self.assertTrue(fg_cols.issubset(set(VELLUM_PRINT_PALETTE)))

            pub_carved = ROOT / "public/_test_carved_tmp"
            pub_carved.mkdir(parents=True, exist_ok=True)
            gj = pub_carved / "isle.geojson"
            gj.write_text(
                json.dumps(
                    {
                        "type": "FeatureCollection",
                        "features": [
                            {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [[[10, 40], [16, 40], [16, 46], [10, 46], [10, 40]]]}, "properties": {}}
                        ],
                    }
                ),
                encoding="utf-8",
            )
            try:
                build_map(
                    {
                        "preset": "carved_atlas",
                        "source": "public/_test_carved_tmp/isle.geojson",
                        "bbox": {"lon0": 6, "lon1": 20, "lat0": 36, "lat1": 50},
                        "width": 240,
                        "height": 320,
                        "baseFile": "_test_carved_tmp/base.png",
                    }
                )
                self.assertTrue((pub_carved / "base.png").exists())
            finally:
                if pub_carved.exists():
                    import shutil
                    shutil.rmtree(pub_carved, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
