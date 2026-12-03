#!/usr/bin/env python3
"""Pluggable Borderless Editorial Map Compiler for Vellum Studio (Mode A / C / D).

Geo-Compliance & Pluggable Data Sources:
  - Default source: `node_modules/world-atlas/land-50m.json` (Natural Earth 1:50m
    physical land-only coastline topology, ZERO political country borders).
  - Custom pluggable sources via `map.json -> "source"`:
      * Any custom GeoJSON (`.geojson` / `.json` FeatureCollection / Polygon / MultiPolygon)
      * Any custom TopoJSON (`.topojson` / `.json` with `type: "Topology"` + optional `sourceObject`)
    Use this to plug in regionally approved official basemaps or custom vector plates.
  - Political border datasets (`*countries*`) are strictly rejected.
  - `preserveIslands: true` (or `minIslandArea: 0`) disables small-island pruning so
    archipelagos and coastal islets are never silently dropped during Mode D smoothing.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from _safety import ROOT, public_path, resolve_inside

_FORBIDDEN_GEO_TOKENS = ("countries", "admin_0", "borders")


def merc_y(lat: float) -> float:
    return math.log(math.tan(math.pi / 4.0 + math.radians(lat) / 2.0))


def _decode_topojson(topo: dict, obj_name: str = "land") -> list[list[list[tuple[float, float]]]]:
    transform = topo.get("transform")
    if transform:
        sx, sy = transform["scale"]
        ox, oy = transform["translate"]
    else:
        sx, sy = 1.0, 1.0
        ox, oy = 0.0, 0.0

    decoded_arcs: list[list[tuple[float, float]]] = []
    for arc in topo["arcs"]:
        if transform:
            x = y = 0
            pts: list[tuple[float, float]] = []
            for dx, dy in arc:
                x += dx
                y += dy
                pts.append((ox + x * sx, oy + y * sy))
        else:
            pts = [(float(pt[0]), float(pt[1])) for pt in arc]
        decoded_arcs.append(pts)

    def ring_pts(indices: list[int]) -> list[tuple[float, float]]:
        out: list[tuple[float, float]] = []
        for idx in indices:
            seg = decoded_arcs[~idx][::-1] if idx < 0 else decoded_arcs[idx]
            if out and seg and out[-1] == seg[0]:
                out.extend(seg[1:])
            else:
                out.extend(seg)
        return out

    objects = topo.get("objects", {})
    if not isinstance(objects, dict) or not objects:
        raise ValueError("TopoJSON contains no 'objects'")
    if obj_name not in objects:
        available = ", ".join(sorted(objects.keys()))
        raise ValueError(f"TopoJSON object '{obj_name}' not found (available: {available})")
    if any(tok in obj_name.lower() for tok in _FORBIDDEN_GEO_TOKENS):
        raise ValueError(
            f"Geo-compliance violation: political border object '{obj_name}' is forbidden. "
            "Use physical borderless land-only topology (e.g. 'land')."
        )
    obj = objects[obj_name]
    geoms = obj.get("geometries") or [obj]
    polys: list[list[list[tuple[float, float]]]] = []
    for g in geoms:
        gtype = g["type"]
        if gtype == "Polygon":
            polys.append([ring_pts(r) for r in g["arcs"]])
        elif gtype == "MultiPolygon":
            for poly in g["arcs"]:
                polys.append([ring_pts(r) for r in poly])
    return polys


def _decode_geojson(gj: dict) -> list[list[list[tuple[float, float]]]]:
    polys: list[list[list[tuple[float, float]]]] = []

    def visit(geom: dict | None) -> None:
        if not geom:
            return
        gtype = geom.get("type")
        if gtype == "FeatureCollection":
            for feat in geom.get("features", []):
                visit(feat.get("geometry"))
        elif gtype == "Feature":
            visit(geom.get("geometry"))
        elif gtype == "GeometryCollection":
            for sub in geom.get("geometries", []):
                visit(sub)
        elif gtype == "Polygon":
            rings = [[(float(pt[0]), float(pt[1])) for pt in ring] for ring in geom.get("coordinates", [])]
            if rings:
                polys.append(rings)
        elif gtype == "MultiPolygon":
            for poly in geom.get("coordinates", []):
                rings = [[(float(pt[0]), float(pt[1])) for pt in ring] for ring in poly]
                if rings:
                    polys.append(rings)

    visit(gj)
    return polys


def load_land_polygons(
    source: str | None = None,
    source_object: str = "land",
) -> list[list[list[tuple[float, float]]]]:
    src = source or "node_modules/world-atlas/land-50m.json"
    if any(tok in src.lower() for tok in _FORBIDDEN_GEO_TOKENS):
        raise ValueError(
            f"Geo-compliance violation: political border source '{src}' is forbidden. "
            "Use physical borderless land-only data (e.g. world-atlas/land-50m.json or an approved custom GeoJSON)."
        )

    cand = resolve_inside(ROOT, src, "map.json source")
    if not cand.exists():
        nm_cand = resolve_inside(ROOT / "node_modules", src, "map.json source")
        if nm_cand.exists():
            cand = nm_cand
    if not cand.exists():
        raise FileNotFoundError(f"Map vector source not found: {src}")

    data = json.loads(cand.read_text(encoding="utf-8"))
    if data.get("type") == "Topology":
        return _decode_topojson(data, obj_name=source_object)
    return _decode_geojson(data)


def hex_to_rgb(h: str) -> tuple[int, int, int]:
    s = h.strip().lstrip("#")
    if len(s) == 3:
        s = "".join(ch * 2 for ch in s)
    if len(s) != 6:
        raise ValueError(f"Invalid hex color {h!r} (expected #RGB or #RRGGBB)")
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))


def _validate_bbox(bbox: dict) -> None:
    lon0, lon1 = float(bbox["lon0"]), float(bbox["lon1"])
    lat0, lat1 = float(bbox["lat0"]), float(bbox["lat1"])
    if not (-180.0 <= lon0 <= 180.0 and -180.0 <= lon1 <= 180.0) or lon0 == lon1:
        raise ValueError(
            f"Invalid map bbox longitude range: lon0={lon0}, lon1={lon1} "
            "(require -180..180 and lon0 != lon1; lon0 > lon1 crosses antimeridian)"
        )
    if not (-85.0 <= lat0 < lat1 <= 85.0):
        raise ValueError(f"Invalid map bbox latitude range: lat0={lat0}, lat1={lat1} (require -85 <= lat0 < lat1 <= 85)")


def project_pt(lon: float, lat: float, bbox: dict, w: int, h: int) -> tuple[float, float]:
    lon0, lon1 = float(bbox["lon0"]), float(bbox["lon1"])
    if lon1 > lon0:
        lon_span = lon1 - lon0
        lon_adj = lon
    else:
        # Cross-antimeridian (dateline) projection: e.g. lon0=170, lon1=-170 -> [170, 190]
        lon_span = (lon1 + 360.0) - lon0
        lon_adj = lon + 360.0 if lon < 0.0 else lon
    my0, my1 = merc_y(bbox["lat0"]), merc_y(bbox["lat1"])
    x = (lon_adj - lon0) / lon_span * w
    y = (my1 - merc_y(lat)) / (my1 - my0) * h
    return (x, y)


def _overlaps_sensitive_archipelago(bbox: dict) -> bool:
    """Detect East/South China Sea & coastal island zones where pruning small islands is unsafe."""
    lat_hit = float(bbox["lat0"]) < 32.0 and float(bbox["lat1"]) > 3.0
    if not lat_hit:
        return False
    lon0, lon1 = float(bbox["lon0"]), float(bbox["lon1"])
    if lon1 > lon0:
        return lon1 > 105.0 and lon0 < 126.0
    # Cross-dateline bbox covers [lon0, 180] U [-180, lon1]
    return (180.0 > 105.0 and lon0 < 126.0) or (lon1 > 105.0 and -180.0 < 126.0)


def _organic_poly(pts: list[tuple[float, float]], wobble_px: float = 16.0, seed: int = 7) -> list[tuple[float, float]]:
    """Subdivide and apply gentle organic curve wobble so inland zone edges never look knife-cut."""
    if len(pts) < 3 or wobble_px <= 0.1:
        return pts
    out: list[tuple[float, float]] = []
    n = len(pts)
    for i in range(n):
        x0, y0 = pts[i]
        x1, y1 = pts[(i + 1) % n]
        dist = math.hypot(x1 - x0, y1 - y0)
        steps = max(2, int(dist / 36.0))
        nx = -(y1 - y0) / (dist or 1.0)
        ny = (x1 - x0) / (dist or 1.0)
        for s in range(steps):
            t = s / steps
            bx = x0 + (x1 - x0) * t
            by = y0 + (y1 - y0) * t
            env = math.sin(t * math.pi)
            wave = (
                0.60 * math.sin((i * 3.1 + t * 5.2) + seed)
                + 0.40 * math.cos((i * 5.7 + t * 11.3) + seed * 1.7)
            ) * wobble_px * env
            out.append((bx + nx * wave, by + ny * wave))
    return out


MAP_PRESETS: dict[str, dict] = {
    "economist_flat": {
        "seaColor": "#F6EEE1",
        "landColor": "#E5D7BC",
        "coastStroke": None,
        "coastSmooth": 1.4,
        "edgeFadePx": 96.0,
    },
    "nautical_chart": {
        "seaColor": "#F4ECDD",
        "landColor": "#E2D1B0",
        "coastStroke": "#6D5B47",
        "coastWidth": 1.3,
        "coastOpacity": 0.62,
        "coastSmooth": 0.6,
        "edgeFadePx": 48.0,
    },
    "woodcut_atlas": {
        "seaColor": "#F6EEE1",
        "landColor": "#DFCFAF",
        "coastStroke": "#241811",
        "coastWidth": 3.4,
        "coastOpacity": 0.90,
        "coastSmooth": 2.4,
        "coastVariation": 0.25,
        "edgeFadePx": 0.0,
    },
    "carved_atlas": {
        "seaColor": "#EEE6D9",
        "landColor": "#E3D3B3",
        "coastStroke": "#3D3026",
        "coastWidth": 2.2,
        "coastOpacity": 0.85,
        "coastSmooth": 1.1,
        "coastVariation": 0.15,
        "waterlineRipples": True,
        "reliefContours": True,
        "edgeFadePx": 36.0,
    },
}


def _edge_fade_mask(w: int, h: int, fade_px: float) -> np.ndarray:
    if fade_px <= 1.0:
        return np.ones((h, w), dtype=np.float32)
    fx = min(fade_px, w * 0.42)
    fy = min(fade_px, h * 0.42)
    xs = np.arange(w, dtype=np.float32)
    ys = np.arange(h, dtype=np.float32)
    wx = np.minimum(np.clip(xs / fx, 0.0, 1.0), np.clip((w - 1 - xs) / fx, 0.0, 1.0))
    wy = np.minimum(np.clip(ys / fy, 0.0, 1.0), np.clip((h - 1 - ys) / fy, 0.0, 1.0))
    wx = wx * wx * (3.0 - 2.0 * wx)
    wy = wy * wy * (3.0 - 2.0 * wy)
    return wy[:, None] * wx[None, :]


def build_map(cfg: dict) -> None:
    preset_name = cfg.get("preset")
    if preset_name and preset_name in MAP_PRESETS:
        merged = dict(MAP_PRESETS[preset_name])
        merged.update(cfg)
        cfg = merged

    w, h = int(cfg.get("width", 1080)), int(cfg.get("height", 1920))
    ss = 2  # 2x supersampling for crisp vector-grade coastlines
    W, H = w * ss, h * ss
    bbox = cfg["bbox"]
    _validate_bbox(bbox)
    sea_rgb = hex_to_rgb(cfg.get("seaColor", "#F6EEE1"))
    land_rgb = hex_to_rgb(cfg.get("landColor", "#DFCFAF"))
    edge_fade = _edge_fade_mask(w, h, float(cfg.get("edgeFadePx", 0.0)))

    # Pre-validate all output paths before heavy rasterization
    base_out = public_path(cfg["baseFile"], "map.json baseFile")
    coast_file = cfg.get("coastFile")
    coast_out = public_path(coast_file, "map.json coastFile") if coast_file else None
    zone_outs = [public_path(z["file"], f"map.json zone '{z.get('name', i)}'") for i, z in enumerate(cfg.get("zones", []))]

    polys = load_land_polygons(
        source=cfg.get("source"),
        source_object=str(cfg.get("sourceObject", "land")),
    )

    # 1. Rasterize supersampled crisp land mask (with holes)
    land_mask_hi = Image.new("L", (W, H), 0)
    draw_land = ImageDraw.Draw(land_mask_hi)
    for rings in polys:
        outer = [project_pt(lon, lat, bbox, W, H) for lon, lat in rings[0]]
        if len(outer) >= 3:
            xs = [p[0] for p in outer]
            ys = [p[1] for p in outer]
            if max(xs) < -20 or min(xs) > W + 20 or max(ys) < -20 or min(ys) > H + 20:
                continue
            draw_land.polygon(outer, fill=255)
            for hole in rings[1:]:
                hpts = [project_pt(lon, lat, bbox, W, H) for lon, lat in hole]
                if len(hpts) >= 3:
                    draw_land.polygon(hpts, fill=0)

    # Optional Mode D storybook coastline simplification (rounded, fluid picture-book contours)
    coast_smooth = float(cfg.get("coastSmooth", 0.0))
    preserve_islands = bool(cfg.get("preserveIslands", False))
    if not preserve_islands and _overlaps_sensitive_archipelago(bbox):
        print(
            "[editorial-map] GEO-SAFE: bbox overlaps sensitive coastal archipelago zone — "
            "auto-enabling preserveIslands=True so no islands are pruned.",
            file=sys.stderr,
        )
        preserve_islands = True

    if coast_smooth > 0.2:
        from scipy import ndimage as ndi

        arr_hi = np.array(land_mask_hi, dtype=np.float32) / 255.0
        orig_bin = arr_hi >= 0.5
        blurred = ndi.gaussian_filter(arr_hi, sigma=coast_smooth * ss)
        clean_bin = blurred >= 0.48
        if preserve_islands:
            # Restore any original land component erased by Gaussian smoothing so no island is ever lost
            orig_lbl, n_orig = ndi.label(orig_bin)
            if n_orig > 0:
                surviving = np.unique(orig_lbl[clean_bin])
                surviving = surviving[surviving > 0]
                erased = (orig_lbl > 0) & (~np.isin(orig_lbl, surviving))
                if np.any(erased):
                    clean_bin = clean_bin | erased
        else:
            min_island = int(cfg.get("minIslandArea", 140)) * (ss * ss)
            if min_island > 0:
                lbl, n_lbl = ndi.label(clean_bin)
                if n_lbl > 0:
                    sizes = np.bincount(lbl.ravel())
                    keep = sizes >= min_island
                    keep[0] = False
                    clean_bin = keep[lbl]
        aa_hi = ndi.gaussian_filter(clean_bin.astype(np.float32), sigma=1.1)
        land_mask_hi = Image.fromarray(np.clip(aa_hi * 255.0, 0, 255).astype(np.uint8), mode="L")

    land_mask = land_mask_hi.resize((w, h), Image.Resampling.LANCZOS)
    land_alpha = (np.array(land_mask, dtype=np.float32) / 255.0) * edge_fade

    # 2. Compose clean bare-paper (Mode A) or powder-blue typographic (Mode C) base plate
    base_arr = np.zeros((h, w, 3), dtype=np.float32)
    for c in range(3):
        base_arr[:, :, c] = sea_rgb[c] * (1.0 - land_alpha) + land_rgb[c] * land_alpha

    # Optional engraved relief contours + copperplate coastal waterline ripples
    use_ripples = bool(cfg.get("waterlineRipples", False))
    use_relief = bool(cfg.get("reliefContours", False))
    coast_hex = cfg.get("coastStroke")
    coast_width = float(cfg.get("coastWidth", 1.8))
    coast_opacity = float(cfg.get("coastOpacity", 0.72))
    if coast_hex or use_ripples or use_relief:
        from scipy import ndimage as ndi

        land_bin = np.array(land_mask_hi, dtype=np.uint8) > 127
        dist_out = ndi.distance_transform_edt(~land_bin)
        dist_in = ndi.distance_transform_edt(land_bin)

        if use_relief:
            relief_step = float(cfg.get("reliefStepPx", 22.0)) * ss
            ridge_tint = np.clip((dist_in / (relief_step * 2.2)), 0.0, 1.0)
            ridge_lo = Image.fromarray((ridge_tint * 255.0).astype(np.uint8), mode="L").resize(
                (w, h), Image.Resampling.LANCZOS
            )
            ridge_a = (np.array(ridge_lo, dtype=np.float32) / 255.0) * land_alpha * 0.14
            carved_rgb = hex_to_rgb(cfg.get("reliefShadeColor", "#C8B38C"))
            for c in range(3):
                base_arr[:, :, c] = base_arr[:, :, c] * (1.0 - ridge_a) + carved_rgb[c] * ridge_a

            ring_band = np.zeros((H, W), dtype=np.float32)
            for ring_px in (14.0, 32.0):
                d_target = ring_px * ss
                ring_band = np.maximum(ring_band, np.clip(1.0 - np.abs(dist_in - d_target) / (1.3 * ss), 0.0, 1.0))
            ring_lo = Image.fromarray((ring_band * 255.0).astype(np.uint8), mode="L").resize(
                (w, h), Image.Resampling.LANCZOS
            )
            ring_a = (np.array(ring_lo, dtype=np.float32) / 255.0) * land_alpha * 0.18
            ink_contour_rgb = hex_to_rgb(cfg.get("reliefStrokeColor", "#6D5B47"))
            for c in range(3):
                base_arr[:, :, c] = base_arr[:, :, c] * (1.0 - ring_a) + ink_contour_rgb[c] * ring_a

        if use_ripples:
            ripple_rgb = hex_to_rgb(cfg.get("rippleColor", coast_hex or "#5D4E3D"))
            offsets_and_alpha = cfg.get("rippleOffsets") or [(8.0, 0.30), (18.0, 0.19), (30.0, 0.10)]
            sea_fade = (1.0 - land_alpha) * edge_fade
            ripple_acc = np.zeros((H, W), dtype=np.float32)
            for dist_px, r_op in offsets_and_alpha:
                d_target = float(dist_px) * ss
                band = np.clip(1.0 - np.abs(dist_out - d_target) / (1.25 * ss), 0.0, 1.0) * float(r_op)
                ripple_acc = np.maximum(ripple_acc, band)
            ripple_lo = Image.fromarray(np.clip(ripple_acc * 255.0, 0, 255).astype(np.uint8), mode="L").resize(
                (w, h), Image.Resampling.LANCZOS
            )
            ripple_a = (np.array(ripple_lo, dtype=np.float32) / 255.0) * sea_fade
            for c in range(3):
                base_arr[:, :, c] = base_arr[:, :, c] * (1.0 - ripple_a) + ripple_rgb[c] * ripple_a

    if coast_hex:
        c_rgb = hex_to_rgb(coast_hex)
        half_w = (coast_width * ss) * 0.5
        coast_var = float(cfg.get("coastVariation", 0.0))
        if coast_var > 0.01:
            yy = np.linspace(0.0, 22.0, H, dtype=np.float32)[:, None]
            xx = np.linspace(0.0, 22.0 * (W / max(1, H)), W, dtype=np.float32)[None, :]
            nib_mod = (
                0.55 * np.sin(xx * 1.3 + yy * 0.9)
                + 0.45 * np.cos(xx * 2.1 - yy * 1.7 + 1.2)
            )
            half_w_map = half_w * (1.0 + coast_var * nib_mod)
        else:
            half_w_map = half_w
        dist_edge = np.maximum(dist_out, dist_in)
        edge_hi = np.clip((half_w_map + 0.9 - dist_edge) / 1.8, 0.0, 1.0)
        edge_img = Image.fromarray((edge_hi * 255.0).astype(np.uint8), mode="L").resize(
            (w, h), Image.Resampling.LANCZOS
        )
        edge_a = (np.array(edge_img, dtype=np.float32) / 255.0) * coast_opacity

        if coast_out is not None:
            c_rgba = np.zeros((h, w, 4), dtype=np.uint8)
            c_rgba[:, :, 0] = c_rgb[0]
            c_rgba[:, :, 1] = c_rgb[1]
            c_rgba[:, :, 2] = c_rgb[2]
            c_rgba[:, :, 3] = np.clip(edge_a * 255.0, 0, 255).astype(np.uint8)
            coast_out.parent.mkdir(parents=True, exist_ok=True)
            Image.fromarray(c_rgba, mode="RGBA").save(coast_out)
            print(f"[editorial-map] coast -> {coast_out.relative_to(ROOT)} (width={coast_width}px, {coast_hex})")
        else:
            for c in range(3):
                base_arr[:, :, c] = base_arr[:, :, c] * (1.0 - edge_a) + c_rgb[c] * edge_a

    base_out.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(base_arr, 0, 255).astype(np.uint8), mode="RGB").save(base_out)
    print(f"[editorial-map] base -> {base_out.relative_to(ROOT)} ({w}x{h})")

    # 3. Build each linguistic/cultural zone overlay clipped razor-sharp to land_mask
    for z_idx, z in enumerate(cfg.get("zones", [])):
        z_rgb = hex_to_rgb(z["color"])
        inland_blur = float(z.get("inlandFeather", 22.0))
        wobble = float(z.get("wobblePx", 18.0)) * ss
        z_mask_hi = Image.new("L", (W, H), 0)
        z_draw = ImageDraw.Draw(z_mask_hi)
        for poly in z["polygons"]:
            pts = [project_pt(lon, lat, bbox, W, H) for lon, lat in poly]
            if len(pts) >= 3:
                pts = _organic_poly(pts, wobble_px=wobble, seed=13 + z_idx * 7)
                z_draw.polygon(pts, fill=255)
        z_mask = z_mask_hi.resize((w, h), Image.Resampling.LANCZOS)
        if inland_blur > 0.5:
            z_mask = z_mask.filter(ImageFilter.GaussianBlur(radius=inland_blur))
        z_alpha = (np.array(z_mask, dtype=np.float32) / 255.0) * land_alpha * float(z.get("opacity", 0.94))

        rgba = np.zeros((h, w, 4), dtype=np.uint8)
        rgba[:, :, 0] = z_rgb[0]
        rgba[:, :, 1] = z_rgb[1]
        rgba[:, :, 2] = z_rgb[2]
        rgba[:, :, 3] = np.clip(z_alpha * 255.0, 0, 255).astype(np.uint8)

        z_out = zone_outs[z_idx]
        z_out.parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(rgba, mode="RGBA").save(z_out)
        print(f"[editorial-map] zone -> {z_out.relative_to(ROOT)} ({z['color']})")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", required=True)
    args = ap.parse_args()
    cfg = json.loads(Path(args.config).read_text(encoding="utf-8"))
    build_map(cfg)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
