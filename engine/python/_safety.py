"""Shared path containment, identifier validation, URL safety, and frame-rounding helpers."""
from __future__ import annotations

import math
import re
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[2]
PUBLIC_DIR = ROOT / "public"
EPISODES_DIR = ROOT / "episodes"
OUTPUTS_DIR = ROOT / "outputs"

SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9_]{0,48}$")
BEAT_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_]{0,39}$")
ASSET_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_]{0,60}$")

_LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}


def safe_slug(slug: object) -> str:
    if not isinstance(slug, str) or not SLUG_RE.match(slug):
        raise ValueError(f"Invalid episode slug {slug!r} (expected lowercase a-z, 0-9, _)")
    return slug


def safe_beat_id(bid: object) -> str:
    if not isinstance(bid, str) or not BEAT_ID_RE.match(bid):
        raise ValueError(f"Invalid beat id {bid!r} (expected ^[a-z0-9][a-z0-9_]{{0,39}}$)")
    return bid


def safe_asset_id(aid: object) -> str:
    if not isinstance(aid, str) or not ASSET_ID_RE.match(aid):
        raise ValueError(f"Invalid asset id {aid!r} (expected ^[a-z0-9][a-z0-9_]{{0,60}}$)")
    return aid


def resolve_inside(base: Path, target: object, label: str = "path", *, allow_base: bool = False) -> Path:
    """Resolve a relative `target` inside `base`, refusing absolute paths, `..` escapes, and NUL bytes."""
    if not isinstance(target, str) or not target.strip():
        raise ValueError(f"Invalid {label}: path must be a non-empty string")
    if "\x00" in target:
        raise ValueError(f"Invalid {label}: NUL byte is forbidden")
    raw = Path(target)
    if raw.is_absolute() or target.startswith(("/", "\\")) or re.match(r"^[A-Za-z]:", target):
        raise ValueError(f"Invalid {label} {target!r}: absolute paths are not allowed")

    base_res = base.resolve()
    full = (base_res / raw).resolve()
    if not full.is_relative_to(base_res):
        raise ValueError(f"Invalid {label} {target!r}: path escapes {base_res}")
    if not allow_base and full == base_res:
        raise ValueError(f"Invalid {label} {target!r}: path must point inside {base_res}")
    return full


def public_path(target: object, label: str = "public output path") -> Path:
    return resolve_inside(PUBLIC_DIR, target, label)


def validate_api_base_url(url: object, label: str = "baseUrl") -> str:
    """Require https:// (or loopback http:// for local TTS/ASR gateways) to prevent SSRF & key exfiltration."""
    if not isinstance(url, str) or not url.strip():
        raise ValueError(f"Invalid {label}: must be a non-empty URL")
    cleaned = url.strip().rstrip("/")
    parsed = urlparse(cleaned)
    host = (parsed.hostname or "").lower()
    if not host or parsed.username or parsed.password:
        raise ValueError(f"Invalid {label} {url!r}: missing host or forbidden credentials in URL")
    if parsed.scheme == "https":
        return cleaned
    if parsed.scheme == "http" and host in _LOOPBACK_HOSTS:
        return cleaned
    raise ValueError(
        f"Invalid {label} {url!r}: only https:// or local loopback http:// (localhost/127.0.0.1/::1) is allowed"
    )


def round_frame(seconds: float, fps: int) -> int:
    """Deterministic half-up rounding matching TypeScript `Math.floor(seconds * fps + 0.5)`."""
    return int(math.floor(seconds * fps + 0.5))
