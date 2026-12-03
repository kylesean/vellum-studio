#!/usr/bin/env python3
"""Pluggable Audio-First 60fps Word-Timestamp Compiler for Vellum Studio.

Reads `episodes/<slug>/audio.json` and produces:
  1. `public/episodes/<slug>/audio/soundtrack.mp3` (-14 LUFS narration + core foley)
  2. `episodes/<slug>/timing.generated.ts` (typed 60fps `TOTAL_FRAMES`,
     `BEATS`, `WORDS`, `SUBTITLES`, `AUDIO_FILE` for exact `atWord()` choreography)

Pluggable TTS Providers (`audio.json -> tts.provider` or `VELLUM_TTS_PROVIDER`):
  - `edge`   (default): Zero-key Edge-TTS with retry & local WAV cache
  - `openai`          : OpenAI `/v1/audio/speech` or any OpenAI-compatible gateway
                        (Kokoro-FastAPI, Fish Audio, CosyVoice, LiteLLM, etc.)
  - `gemini-tts`      : Google Gemini 2.5 native TTS (`GEMINI_API_KEY`, voice `Charon`)
  - `fish-audio`      : Fish Audio `/v1/tts` (`FISH_AUDIO_API_KEY`, cloned voice via `tts.voice`)
  - `local`           : Human-recorded beat audio in `episodes/<slug>/raw_audio/<beatId>.{wav,mp3,m4a,flac,ogg}`

Pluggable ASR / Alignment Providers (`audio.json -> asr.provider` or `VELLUM_ASR_PROVIDER`):
  - `faster-whisper` (default): Local CTranslate2 Whisper (lazy-imported; configurable model/device/language)
  - `openai-whisper`          : OpenAI / Groq / self-hosted OpenAI-compatible `/audio/transcriptions`
                                (`timestamp_granularities[]=word`, zero local model download)
  - `external`                : Pre-aligned timestamps JSON (`episodes/<slug>/words.external.json` or `asr.file`)
  - `none`                    : Deterministic proportional word-spacing fallback (zero model / zero network)
"""
from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Protocol

import numpy as np
from scipy.io import wavfile

from _safety import (
    EPISODES_DIR,
    ROOT,
    public_path,
    resolve_inside,
    round_frame,
    safe_beat_id,
    safe_slug,
    validate_api_base_url,
)

LOCAL_AUDIO_EXTS = (".wav", ".mp3", ".m4a", ".flac", ".ogg")
CORE_SFX_KINDS = frozenset(
    {
        "whoosh",
        "tick",
        "pop",
        "drop",
        "quill",
        "card",
        "sparkle",
        "chime",
        "snap",
        "mend",
        "stamp",
        "page",
        "scribble",
        "brass",
        "curtain",
    }
)


def _resolve_ep_or_root_file(ep_dir: Path, raw_path: str, label: str) -> Path:
    """Resolve a relative audio/SFX path inside ep_dir (preferred) or ROOT, refusing escapes."""
    ep_cand = resolve_inside(ep_dir, raw_path, label)
    if ep_cand.exists():
        return ep_cand
    root_cand = resolve_inside(ROOT, raw_path, label)
    if root_cand.exists():
        return root_cand
    return ep_cand


# ======================== PLUGGABLE TTS PROVIDERS ========================


class TTSProvider(Protocol):
    name: str

    def synthesize(self, text: str, beat: dict, out_audio: Path) -> None: ...


class EdgeTTSProvider:
    name = "edge"

    def __init__(self, voice: str = "en-US-AndrewNeural", rate: str = "-6%", pitch: str = "+0Hz") -> None:
        self.voice = voice
        self.rate = rate
        self.pitch = pitch

    async def _run(self, text: str, voice: str, rate: str, pitch: str, out_mp3: Path) -> None:
        try:
            import edge_tts
        except ImportError as exc:
            raise RuntimeError(
                "TTS provider 'edge' requires `edge-tts`. Install it or switch to `tts.provider: \"openai\" | \"local\"`."
            ) from exc
        for attempt in range(7):
            try:
                comm = edge_tts.Communicate(text=text, voice=voice, rate=rate, pitch=pitch)
                await asyncio.wait_for(comm.save(str(out_mp3)), timeout=20.0)
                if out_mp3.exists() and out_mp3.stat().st_size > 200:
                    return
            except Exception as e:
                print(f"  [retry {attempt + 1}/7] edge-tts: {e}", file=sys.stderr)
                await asyncio.sleep(2.0 + attempt * 1.5)
        raise RuntimeError(f"Failed Edge-TTS synthesis for: {text!r}")

    def synthesize(self, text: str, beat: dict, out_audio: Path) -> None:
        voice = str(beat.get("voice", self.voice))
        rate = str(beat.get("rate", self.rate))
        pitch = str(beat.get("pitch", self.pitch))
        asyncio.run(self._run(text, voice, rate, pitch, out_audio))


class OpenAICompatibleTTSProvider:
    name = "openai"

    def __init__(
        self,
        *,
        base_url: str,
        api_key: str,
        model: str = "tts-1",
        voice: str = "alloy",
        speed: float = 1.0,
    ) -> None:
        self.base_url = validate_api_base_url(base_url, "tts.baseUrl")
        self.api_key = api_key
        self.model = model
        self.voice = voice
        self.speed = speed

    def synthesize(self, text: str, beat: dict, out_audio: Path) -> None:
        payload = json.dumps(
            {
                "model": str(beat.get("model", self.model)),
                "input": text,
                "voice": str(beat.get("voice", self.voice)),
                "speed": float(beat.get("speed", self.speed)),
                "response_format": "mp3",
            }
        ).encode("utf-8")
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        req = urllib.request.Request(f"{self.base_url}/audio/speech", data=payload, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                out_audio.write_bytes(resp.read())
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="ignore")
            raise RuntimeError(f"OpenAI-compatible TTS failed ({exc.code}): {body[:300]}") from exc


GEMINI_PREBUILT_VOICES = frozenset(
    {
        "Zephyr", "Puck", "Charon", "Kore", "Fenrir", "Leda", "Orus", "Aoede",
        "Callirrhoe", "Autonoe", "Enceladus", "Iapetus", "Umbriel", "Algieba",
        "Despina", "Erinome", "Algenib", "Rasalgethi", "Laomedeia", "Achernar",
        "Alnilam", "Schedar", "Gacrux", "Pulcherrima", "Achird", "Zubenelgenubi",
        "Vindemiatrix", "Sadachbia", "Sadaltager", "Sulafat",
    }
)


class GeminiTTSProvider:
    """Google Gemini 2.5 native TTS (`gemini-2.5-flash-preview-tts`).

    Gemini returns raw 16-bit PCM, so this provider writes a real RIFF WAV. Set
    `GEMINI_API_KEY` (or `GOOGLE_API_KEY`); `GEMINI_TTS_VOICE` defaults to Charon
    (a calm low male narrative voice). An optional `GEMINI_TTS_STYLE` natural
    language directive steers delivery; `VELLUM_HTTPS_PROXY` / `HTTPS_PROXY`
    routes the request through a local proxy when Google is not directly reachable.
    """

    name = "gemini-tts"

    def __init__(
        self,
        *,
        api_key: str,
        model: str = "gemini-2.5-flash-preview-tts",
        voice: str = "Charon",
        style: str = "",
    ) -> None:
        if not api_key:
            raise RuntimeError(
                "Gemini TTS requires GEMINI_API_KEY (or GOOGLE_API_KEY). "
                "Set it in the environment or episodes/<slug>/audio.json -> tts.apiKey."
            )
        self.api_key = api_key
        self.model = model
        self.voice = voice if voice in GEMINI_PREBUILT_VOICES else "Charon"
        self.style = style

    @staticmethod
    def _default_style(text: str) -> str:
        if re.search(r"[\u4e00-\u9fff]", text):
            return (
                "Read the following bilingual Chinese-English educational narration as a calm, "
                "crisp, articulate documentary host with natural breathing pauses and authentic "
                "native English pronunciation for every English phrase:"
            )
        return (
            "Speak clearly and unhurriedly as a warm, articulate museum documentary narrator "
            "and linguistics host, with crisp diction and natural conversational emphasis:"
        )

    @staticmethod
    def _pcm_to_wav(pcm: bytes, sample_rate: int, out_wav: Path) -> None:
        import wave

        with wave.open(str(out_wav), "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sample_rate)
            wf.writeframes(pcm)

    def synthesize(self, text: str, beat: dict, out_audio: Path) -> None:
        voice = str(beat.get("voice") or self.voice)
        if voice not in GEMINI_PREBUILT_VOICES:
            voice = self.voice
        model = str(beat.get("model") or self.model)
        style = str(beat.get("style") or self.style or "").strip() or self._default_style(text)
        prompt_text = f"{style}\n\n{text}" if style else text

        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model}:generateContent"
        )
        payload = {
            "contents": [{"parts": [{"text": prompt_text}]}],
            "generationConfig": {
                "responseModalities": ["AUDIO"],
                "speechConfig": {
                    "voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}
                },
            },
        }
        body = json.dumps(payload).encode("utf-8")
        headers = {"x-goog-api-key": self.api_key, "Content-Type": "application/json"}

        proxy = (
            os.environ.get("VELLUM_HTTPS_PROXY")
            or os.environ.get("HTTPS_PROXY")
            or os.environ.get("https_proxy")
            or ""
        ).strip()
        opener = (
            urllib.request.build_opener(
                urllib.request.ProxyHandler({"http": proxy, "https": proxy})
            )
            if proxy
            else urllib.request.build_opener()
        )

        last_err: Exception | None = None
        for attempt in range(5):
            try:
                req = urllib.request.Request(url, data=body, headers=headers, method="POST")
                with opener.open(req, timeout=180) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                parts = data["candidates"][0]["content"]["parts"]
                inline = next((p["inlineData"] for p in parts if "inlineData" in p), None)
                if not inline or not inline.get("data"):
                    raise RuntimeError(f"Gemini TTS returned no inlineData audio: {str(data)[:240]}")
                import base64

                raw = base64.b64decode(inline["data"])
                mime = str(inline.get("mimeType", "")).lower()
                if "wav" in mime:
                    out_audio.write_bytes(raw)
                else:
                    sr_match = re.search(r"rate=(\d+)", mime)
                    sample_rate = int(sr_match.group(1)) if sr_match else 24000
                    self._pcm_to_wav(raw, sample_rate, out_audio)
                return
            except Exception as exc:  # noqa: BLE001 - provider retry loop
                last_err = exc
                wait = min(35.0, 6.0 * (2**attempt) if "429" in str(exc) else 2.0 * (attempt + 1))
                print(
                    f"  [retry {attempt + 1}/5] gemini-tts ({model}/{voice}) failed: {exc}",
                    file=sys.stderr,
                )
                time.sleep(wait)
        raise RuntimeError(f"Gemini TTS synthesis failed: {last_err}") from last_err


class FishAudioTTSProvider:
    """Fish Audio TTS (`s2.1-pro-free` by default) — the same account that voices the
    Chinese channel. `reference_id` selects a voice from the Fish library; the free
    model has no published daily request cap, so per-beat synthesis (which preserves
    every `pauseBefore` breath) is affordable here.
    """

    name = "fish-audio"

    def __init__(
        self,
        *,
        voice: str = "",
        model: str = "s2.1-pro-free",
        api_key: str = "",
        proxy: str = "",
    ) -> None:
        self.voice = voice
        self.model = model
        self.api_key = api_key
        self.proxy = proxy

    def synthesize(self, text: str, beat: dict, out_audio: Path) -> None:
        api_key = (
            self.api_key or os.environ.get("FISH_AUDIO_API_KEY", "")
        ).strip()
        if not api_key:
            raise RuntimeError("TTS provider 'fish-audio' requires FISH_AUDIO_API_KEY")

        raw_voice = str(beat.get("referenceId") or beat.get("voice") or self.voice or "").strip()
        looks_like_id = bool(raw_voice and re.fullmatch(r"[0-9a-fA-F]{24,64}", raw_voice))
        ref_id = raw_voice if looks_like_id else os.environ.get("FISH_AUDIO_REFERENCE_ID", "").strip()
        model = str(
            beat.get("model") or self.model or os.environ.get("FISH_AUDIO_MODEL") or "s2.1-pro-free"
        ).strip()

        payload: dict = {
            "text": text,
            "format": "wav",
            "sample_rate": 44100,
            "normalize": True,
            "latency": "normal",
        }
        if ref_id:
            payload["reference_id"] = ref_id
        body = json.dumps(payload).encode("utf-8")
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "model": model,
        }

        proxy = (
            self.proxy
            or os.environ.get("VELLUM_HTTPS_PROXY")
            or os.environ.get("HTTPS_PROXY")
            or os.environ.get("https_proxy")
            or ""
        ).strip()
        opener = (
            urllib.request.build_opener(urllib.request.ProxyHandler({"http": proxy, "https": proxy}))
            if proxy
            else urllib.request.build_opener()
        )

        last_err: Exception | None = None
        for attempt in range(5):
            try:
                req = urllib.request.Request(
                    "https://api.fish.audio/v1/tts", data=body, headers=headers, method="POST"
                )
                with opener.open(req, timeout=300) as resp:
                    audio = resp.read()
                if len(audio) < 256 or not audio.startswith(b"RIFF"):
                    raise RuntimeError(f"Fish Audio returned invalid WAV ({len(audio)} bytes)")
                out_audio.write_bytes(audio)
                return
            except Exception as exc:  # noqa: BLE001 - provider retry loop
                last_err = exc
                wait = min(25.0, 2.5 * (2**attempt) if "429" in str(exc) else 1.5 * (attempt + 1))
                print(
                    f"  [retry {attempt + 1}/5] fish-audio ({model}) failed: {exc}",
                    file=sys.stderr,
                )
                time.sleep(wait)
        raise RuntimeError(f"Fish Audio synthesis failed: {last_err}") from last_err


class LocalAudioTTSProvider:
    """Use human-recorded per-beat audio files from `episodes/<slug>/raw_audio/`."""

    name = "local"

    def __init__(self, ep_dir: Path, raw_dir: Path | None = None) -> None:
        self.ep_dir = ep_dir
        self.raw_dir = raw_dir or (ep_dir / "raw_audio")

    def synthesize(self, text: str, beat: dict, out_audio: Path) -> None:
        explicit = beat.get("audioFile")
        if explicit:
            cand = _resolve_ep_or_root_file(self.ep_dir, str(explicit), "beat audioFile")
            if not cand.exists():
                raise FileNotFoundError(f"Local beat audioFile not found: {explicit}")
            out_audio.write_bytes(cand.read_bytes())
            return

        bid = safe_beat_id(str(beat.get("id", "")))
        for ext in LOCAL_AUDIO_EXTS:
            cand = resolve_inside(self.raw_dir, f"{bid}{ext}", "local beat audio")
            if cand.exists():
                out_audio.write_bytes(cand.read_bytes())
                return
        raise FileNotFoundError(
            f"Local TTS mode expected human recording at {self.raw_dir}/{bid}{{.wav,.mp3,.m4a,.flac,.ogg}}"
        )


class SilentTTSProvider:
    """Zero-voice provider for silent or SFX-only typographic visual essays."""

    name = "silent"

    def synthesize(self, text: str, beat: dict, out_audio: Path) -> None:
        return None


def resolve_tts_provider(cfg: dict, ep_dir: Path) -> TTSProvider:
    tts_cfg = cfg.get("tts") or {}
    if bool(cfg.get("silent")) or str(cfg.get("mode", "")).strip().lower() in ("visual", "silent", "sfx-only"):
        return SilentTTSProvider()
    provider = str(tts_cfg.get("provider") or os.environ.get("VELLUM_TTS_PROVIDER") or "edge").strip().lower()
    if provider in ("silent", "none", "visual"):
        return SilentTTSProvider()
    if provider == "edge":
        return EdgeTTSProvider(
            voice=str(tts_cfg.get("voice", cfg.get("voice", "en-US-AndrewNeural"))),
            rate=str(tts_cfg.get("rate", cfg.get("voiceRate", "-6%"))),
            pitch=str(tts_cfg.get("pitch", "+0Hz")),
        )
    if provider in ("openai", "openai-compatible"):
        base_url = str(
            tts_cfg.get("baseUrl")
            or os.environ.get("VELLUM_TTS_BASE_URL")
            or os.environ.get("OPENAI_BASE_URL")
            or "https://api.openai.com/v1"
        )
        api_key = str(
            tts_cfg.get("apiKey")
            or os.environ.get("VELLUM_TTS_API_KEY")
            or os.environ.get("OPENAI_API_KEY")
            or ""
        )
        return OpenAICompatibleTTSProvider(
            base_url=base_url,
            api_key=api_key,
            model=str(tts_cfg.get("model", os.environ.get("VELLUM_TTS_MODEL", "tts-1"))),
            voice=str(tts_cfg.get("voice", cfg.get("voice", "alloy"))),
            speed=float(tts_cfg.get("speed", 1.0)),
        )
    if provider in ("gemini", "gemini-tts"):
        return GeminiTTSProvider(
            api_key=str(
                tts_cfg.get("apiKey")
                or os.environ.get("GEMINI_API_KEY")
                or os.environ.get("GOOGLE_API_KEY")
                or ""
            ),
            model=str(
                tts_cfg.get("model")
                or os.environ.get("GEMINI_TTS_MODEL")
                or "gemini-2.5-flash-preview-tts"
            ),
            voice=str(
                tts_cfg.get("voice")
                or os.environ.get("GEMINI_TTS_VOICE")
                or cfg.get("voice")
                or "Charon"
            ),
            style=str(tts_cfg.get("style") or os.environ.get("GEMINI_TTS_STYLE") or ""),
        )
    if provider in ("fish", "fish-audio", "fishaudio"):
        return FishAudioTTSProvider(
            voice=str(tts_cfg.get("referenceId") or tts_cfg.get("voice") or cfg.get("voice") or ""),
            model=str(tts_cfg.get("model") or os.environ.get("FISH_AUDIO_MODEL") or "s2.1-pro-free"),
            api_key=str(tts_cfg.get("apiKey") or ""),
        )
    if provider == "local":
        custom_dir = tts_cfg.get("dir")
        raw_dir = resolve_inside(ep_dir, str(custom_dir), "tts.dir", allow_base=True) if custom_dir else (ep_dir / "raw_audio")
        return LocalAudioTTSProvider(ep_dir=ep_dir, raw_dir=raw_dir)
    raise ValueError(
        f"Unknown TTS provider {provider!r} "
        "(expected: 'edge', 'openai', 'gemini-tts', 'fish-audio', 'local', 'silent')"
    )


# ======================== PLUGGABLE ASR / ALIGNMENT PROVIDERS ========================


def align_beat_proportional(text: str, t0: float, dur: float, fps: int) -> list[dict]:
    """Deterministic zero-model word timing fallback spaced proportionally by character weight."""
    tokens = [tok for tok in re.split(r"\s+", text.strip()) if tok]
    if not tokens:
        return []
    weights = [max(2, len(re.sub(r"[^\w\u4e00-\u9fff]", "", tok))) for tok in tokens]
    total_w = float(sum(weights))
    out: list[dict] = []
    acc = 0.0
    for tok, w in zip(tokens, weights):
        ws = round(t0 + (acc / total_w) * dur, 3)
        acc += w
        we = round(t0 + (acc / total_w) * dur, 3)
        out.append({"w": tok, "s": ws, "e": we, "f60": round_frame(ws, fps)})
    return out


class ASRProvider(Protocol):
    name: str

    def align_beat(self, wav_16k: Path, beat: dict, t0: float, dur: float, fps: int) -> list[dict]: ...


class FasterWhisperASRProvider:
    name = "faster-whisper"

    def __init__(
        self,
        *,
        model_size: str = "small",
        device: str = "cpu",
        compute_type: str = "int8",
        language: str | None = "en",
    ) -> None:
        self.model_size = model_size
        self.device = device
        self.compute_type = compute_type
        self.language = None if language in (None, "", "auto") else language
        self._model = None

    def _load(self):
        if self._model is None:
            try:
                from faster_whisper import WhisperModel
            except ImportError as exc:
                raise RuntimeError(
                    "ASR provider 'faster-whisper' requires `faster-whisper`. "
                    "Install it or set `asr.provider: \"openai-whisper\" | \"external\" | \"none\"`."
                ) from exc
            try:
                self._model = WhisperModel(
                    self.model_size, device=self.device, compute_type=self.compute_type, local_files_only=True
                )
            except Exception:
                self._model = WhisperModel(self.model_size, device=self.device, compute_type=self.compute_type)
        return self._model

    def align_beat(self, wav_16k: Path, beat: dict, t0: float, dur: float, fps: int) -> list[dict]:
        model = self._load()
        _, data = wavfile.read(str(wav_16k))
        lang = beat.get("language", self.language)
        if lang in ("", "auto"):
            lang = None
        segs, _ = model.transcribe(data.astype(np.float32) / 32768.0, word_timestamps=True, language=lang)
        t_end = t0 + dur
        out: list[dict] = []
        for seg in segs:
            for w in seg.words or []:
                tok = w.word.strip()
                if not tok:
                    continue
                ws = round(min(t_end, max(t0, t0 + float(w.start))), 3)
                we = round(min(t_end, max(ws, t0 + float(w.end))), 3)
                out.append({"w": tok, "s": ws, "e": we, "f60": round_frame(ws, fps)})
        return out or align_beat_proportional(str(beat.get("en", "")), t0, dur, fps)


class OpenAIWhisperASRProvider:
    """Calls OpenAI / Groq / any OpenAI-compatible `/audio/transcriptions` endpoint."""

    name = "openai-whisper"

    def __init__(
        self,
        *,
        base_url: str,
        api_key: str,
        model: str = "whisper-1",
        language: str | None = "en",
    ) -> None:
        self.base_url = validate_api_base_url(base_url, "asr.baseUrl")
        self.api_key = api_key
        self.model = model
        self.language = None if language in (None, "", "auto") else language

    def align_beat(self, wav_16k: Path, beat: dict, t0: float, dur: float, fps: int) -> list[dict]:
        boundary = f"----VellumBoundary{uuid.uuid4().hex}"
        parts: list[bytes] = []

        def add_field(name: str, val: str) -> None:
            parts.append(
                f"--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{val}\r\n".encode("utf-8")
            )

        add_field("model", self.model)
        add_field("response_format", "verbose_json")
        add_field("timestamp_granularities[]", "word")
        lang = beat.get("language", self.language)
        if lang and lang != "auto":
            add_field("language", str(lang))

        parts.append(
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{wav_16k.name}\"\r\n"
            f"Content-Type: audio/wav\r\n\r\n".encode("utf-8")
            + wav_16k.read_bytes()
            + b"\r\n"
        )
        parts.append(f"--{boundary}--\r\n".encode("utf-8"))
        body = b"".join(parts)

        headers = {"Content-Type": f"multipart/form-data; boundary={boundary}"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        req = urllib.request.Request(
            f"{self.base_url}/audio/transcriptions", data=body, headers=headers, method="POST"
        )
        try:
            with urllib.request.urlopen(req, timeout=90) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="ignore")
            if exc.code == 429 or exc.code >= 500:
                print(
                    f"  [warn] ASR HTTP {exc.code} for beat '{beat.get('id', '?')}' — "
                    "falling back to proportional alignment so TTS progress is preserved",
                    file=sys.stderr,
                )
                return align_beat_proportional(str(beat.get("en", "")), t0, dur, fps)
            raise RuntimeError(f"OpenAI-compatible ASR failed ({exc.code}): {err_body[:300]}") from exc
        except urllib.error.URLError as exc:
            print(
                f"  [warn] ASR network error ({exc.reason}) for beat '{beat.get('id', '?')}' — "
                "falling back to proportional alignment",
                file=sys.stderr,
            )
            return align_beat_proportional(str(beat.get("en", "")), t0, dur, fps)

        words_raw = payload.get("words") or []
        if not words_raw:
            return align_beat_proportional(str(beat.get("en", "")), t0, dur, fps)
        t_end = t0 + dur
        out: list[dict] = []
        for w in words_raw:
            tok = str(w.get("word", "")).strip()
            if not tok:
                continue
            ws = round(min(t_end, max(t0, t0 + float(w.get("start", 0.0)))), 3)
            we = round(min(t_end, max(ws, t0 + float(w.get("end", ws - t0)))), 3)
            out.append({"w": tok, "s": ws, "e": we, "f60": round_frame(ws, fps)})
        return out or align_beat_proportional(str(beat.get("en", "")), t0, dur, fps)


class ExternalASRProvider:
    """Loads pre-aligned timestamps from an external JSON file (WhisperX / MFA / ElevenLabs)."""

    name = "external"

    def __init__(self, path: Path) -> None:
        if not path.exists():
            raise FileNotFoundError(f"External ASR timestamps file not found: {path}")
        self.data = json.loads(path.read_text(encoding="utf-8"))

    def align_beat(self, wav_16k: Path, beat: dict, t0: float, dur: float, fps: int) -> list[dict]:
        bid = str(beat.get("id", ""))
        if isinstance(self.data, dict) and bid in self.data:
            raw = self.data[bid]
            t_end = t0 + dur
            out: list[dict] = []
            for item in raw:
                tok = str(item.get("w", item.get("word", ""))).strip()
                if not tok:
                    continue
                ws = round(min(t_end, max(t0, t0 + float(item.get("s", item.get("start", 0.0))))), 3)
                we = round(min(t_end, max(ws, t0 + float(item.get("e", item.get("end", ws - t0))))), 3)
                out.append({"w": tok, "s": ws, "e": we, "f60": round_frame(ws, fps)})
            return out or align_beat_proportional(str(beat.get("en", "")), t0, dur, fps)
        return align_beat_proportional(str(beat.get("en", "")), t0, dur, fps)


class ProportionalASRProvider:
    name = "none"

    def align_beat(self, wav_16k: Path, beat: dict, t0: float, dur: float, fps: int) -> list[dict]:
        return align_beat_proportional(str(beat.get("en", "")), t0, dur, fps)


def resolve_asr_provider(cfg: dict, ep_dir: Path) -> ASRProvider:
    asr_cfg = cfg.get("asr") or {}
    provider = str(asr_cfg.get("provider") or os.environ.get("VELLUM_ASR_PROVIDER") or "faster-whisper").strip().lower()
    language = str(asr_cfg.get("language") or cfg.get("language") or "en")

    if provider == "faster-whisper":
        return FasterWhisperASRProvider(
            model_size=str(asr_cfg.get("model") or os.environ.get("VELLUM_WHISPER_MODEL") or "small"),
            device=str(asr_cfg.get("device") or os.environ.get("VELLUM_WHISPER_DEVICE") or "cpu"),
            compute_type=str(asr_cfg.get("computeType") or "int8"),
            language=language,
        )
    if provider in ("openai-whisper", "openai", "groq"):
        default_url = "https://api.groq.com/openai/v1" if provider == "groq" else "https://api.openai.com/v1"
        default_model = "whisper-large-v3-turbo" if provider == "groq" else "whisper-1"
        base_url = str(
            asr_cfg.get("baseUrl")
            or os.environ.get("VELLUM_ASR_BASE_URL")
            or os.environ.get("OPENAI_BASE_URL")
            or default_url
        )
        api_key = str(
            asr_cfg.get("apiKey")
            or os.environ.get("VELLUM_ASR_API_KEY")
            or os.environ.get("GROQ_API_KEY" if provider == "groq" else "OPENAI_API_KEY")
            or ""
        )
        return OpenAIWhisperASRProvider(
            base_url=base_url,
            api_key=api_key,
            model=str(asr_cfg.get("model") or os.environ.get("VELLUM_ASR_MODEL") or default_model),
            language=language,
        )
    if provider == "external":
        rel = str(asr_cfg.get("file") or "words.external.json")
        p = resolve_inside(ep_dir, rel, "asr.file")
        return ExternalASRProvider(p)
    if provider in ("none", "proportional"):
        return ProportionalASRProvider()
    raise ValueError(
        f"Unknown ASR provider {provider!r} (expected: 'faster-whisper', 'openai-whisper', 'groq', 'external', 'none')"
    )


# ======================== BUILT-IN ACOUSTIC BOOK & DESK FOLEY LIBRARY ========================


def _stereo_room(mono: np.ndarray, sr: int = 48000, width: float = 0.22, seed: int = 42) -> np.ndarray:
    """Give mono foley natural wood-desk body & subtle L/R early reflections (zero music)."""
    n = len(mono)
    tail = int(sr * 0.045)
    L = np.zeros(n + tail, dtype=np.float32)
    R = np.zeros(n + tail, dtype=np.float32)
    L[:n] += mono
    R[:n] += mono
    d1, d2, d3 = int(sr * 0.011), int(sr * 0.019), int(sr * 0.029)
    L[d1 : d1 + n] += mono * (0.14 * width)
    R[d2 : d2 + n] += mono * (0.14 * width)
    L[d3 : d3 + n] += mono * (0.06 * width)
    R[d1 : d1 + n] += mono * (0.08 * width)
    rng = np.random.default_rng(seed)
    air = rng.standard_normal(n + tail).astype(np.float32) * (float(np.max(np.abs(mono))) * 0.006)
    L += air * 0.5
    R -= air * 0.5
    return np.stack([L[:n], R[:n]], axis=1)


def _bp_noise(n: int, sr: int, center_hz: float, bw_hz: float, rng: np.random.Generator) -> np.ndarray:
    noise = rng.standard_normal(n)
    spec = np.fft.rfft(noise)
    freqs = np.fft.rfftfreq(n, 1.0 / sr)
    bp = np.exp(-0.5 * ((freqs - center_hz) / max(40.0, bw_hz)) ** 2)
    sig = np.fft.irfft(spec * bp, n=n)
    sig /= np.max(np.abs(sig)) + 1e-8
    return sig.astype(np.float32)


def synth_micro_sfx(kind: str, out_wav: Path, sr: int = 48000) -> None:
    """Built-in Book & Desk Core + Extended Foley Library (48kHz stereo, procedural, zero music)."""
    if kind not in CORE_SFX_KINDS:
        raise ValueError(f"Unknown core SFX kind {kind!r} (expected one of: {', '.join(sorted(CORE_SFX_KINDS))})")
    rng = np.random.default_rng(abs(hash(kind)) % (2**31 - 1) or 42)

    if kind == "whoosh":
        dur = 0.44
        n = int(sr * dur)
        t = np.linspace(0.0, dur, n, endpoint=False)
        body = _bp_noise(n, sr, 950.0, 520.0, rng)
        air = _bp_noise(n, sr, 2600.0, 1100.0, rng)
        env = (np.sin(np.pi * (t / dur)) ** 1.45) * np.exp(-0.9 * t / dur)
        mono = ((body * 0.65 + air * 0.45) * env * 0.17).astype(np.float32)
        stereo = _stereo_room(mono, sr, width=0.55, seed=101)
        pan_curve = np.linspace(0.85, 1.15, n, dtype=np.float32)
        stereo[:, 0] *= 2.0 - pan_curve
        stereo[:, 1] *= pan_curve
    elif kind == "tick":
        dur = 0.09
        n = int(sr * dur)
        t = np.linspace(0.0, dur, n, endpoint=False)
        wood = 0.68 * np.sin(2 * np.pi * 390.0 * t) * np.exp(-t / 0.011) + 0.35 * np.sin(2 * np.pi * 920.0 * t) * np.exp(-t / 0.008)
        crisp = _bp_noise(n, sr, 2400.0, 950.0, rng) * 0.48 * np.exp(-t / 0.006)
        env = 1.0 - np.exp(-t / 0.0009)
        mono = ((wood + crisp) * env * 0.22).astype(np.float32)
        stereo = _stereo_room(mono, sr, width=0.35, seed=102)
    elif kind == "pop":
        dur = 0.12
        n = int(sr * dur)
        t = np.linspace(0.0, dur, n, endpoint=False)
        f_inst = 210.0 + 340.0 * (1.0 - np.exp(-t / 0.018))
        phase = 2 * np.pi * np.cumsum(f_inst) / sr
        wood = 0.25 * np.sin(2 * np.pi * 165.0 * t) * np.exp(-t / 0.025)
        air = _bp_noise(n, sr, 1800.0, 700.0, rng) * 0.18 * np.exp(-t / 0.012)
        env = np.exp(-t / 0.024) * (1.0 - np.exp(-t / 0.0022))
        mono = ((np.sin(phase) * env + wood + air) * 0.21).astype(np.float32)
        stereo = _stereo_room(mono, sr, width=0.30, seed=103)
    elif kind == "drop":
        dur = 0.20
        n = int(sr * dur)
        t = np.linspace(0.0, dur, n, endpoint=False)
        f_inst = 94.0 + 195.0 * np.exp(-t / 0.018)
        phase = 2 * np.pi * np.cumsum(f_inst) / sr
        impact = np.exp(-t / 0.036) * (1.0 - np.exp(-t / 0.0015))
        wood_tap = _bp_noise(n, sr, 820.0, 380.0, rng) * 0.36 * np.exp(-t / 0.011)
        t2 = np.maximum(0.0, t - 0.048)
        bounce = (t >= 0.048) * 0.22 * np.sin(2 * np.pi * 142.0 * t2) * np.exp(-t2 / 0.018)
        mono = ((np.sin(phase) * impact + wood_tap + bounce) * 0.26).astype(np.float32)
        stereo = _stereo_room(mono, sr, width=0.40, seed=104)
    elif kind == "quill":
        dur = 0.38
        n = int(sr * dur)
        t = np.linspace(0.0, dur, n, endpoint=False)
        fibers = _bp_noise(n, sr, 3400.0, 1450.0, rng) * 0.72 + _bp_noise(n, sr, 1450.0, 620.0, rng) * 0.35
        stroke1 = np.exp(-0.5 * ((t - 0.10) / 0.055) ** 2) * (0.7 + 0.3 * np.sin(2 * np.pi * 55.0 * t))
        stroke2 = np.exp(-0.5 * ((t - 0.25) / 0.062) ** 2) * (0.65 + 0.35 * np.cos(2 * np.pi * 48.0 * t))
        lift = (t >= 0.31) * _bp_noise(n, sr, 2200.0, 700.0, rng) * 0.18 * np.exp(-np.maximum(0.0, t - 0.31) / 0.015)
        mono = ((fibers * (stroke1 + 0.78 * stroke2) + lift) * 0.14).astype(np.float32)
        stereo = _stereo_room(mono, sr, width=0.45, seed=105)
    elif kind == "card":
        dur = 0.24
        n = int(sr * dur)
        t = np.linspace(0.0, dur, n, endpoint=False)
        slide = _bp_noise(n, sr, 1650.0, 880.0, rng)
        slide_env = np.sin(np.pi * np.clip(t / 0.16, 0, 1)) ** 1.35
        snap_t = np.maximum(0.0, t - 0.10)
        seat_thump = (t >= 0.10) * (
            0.55 * np.sin(2 * np.pi * 145.0 * snap_t) * np.exp(-snap_t / 0.022)
            + 0.45 * _bp_noise(n, sr, 1100.0, 420.0, rng) * np.exp(-snap_t / 0.014)
        )
        mono = ((slide * slide_env * 0.13) + (seat_thump * 0.17)).astype(np.float32)
        stereo = _stereo_room(mono, sr, width=0.42, seed=106)
    elif kind == "sparkle":
        dur = 0.76
        n = int(sr * dur)
        t = np.linspace(0.0, dur, n, endpoint=False)
        t_a = np.maximum(0.0, t - 0.045)
        t_e = np.maximum(0.0, t - 0.095)
        tone = (
            0.46 * np.sin(2 * np.pi * 587.33 * t) * np.exp(-t / 0.28)
            + 0.40 * (t >= 0.045) * np.sin(2 * np.pi * 880.0 * t_a) * np.exp(-t_a / 0.26)
            + 0.28 * (t >= 0.095) * np.sin(2 * np.pi * 1318.5 * t_e) * np.exp(-t_e / 0.24)
        )
        attack = 1.0 - np.exp(-t / 0.018)
        shimmer = _bp_noise(n, sr, 4600.0, 1200.0, rng) * 0.03 * np.exp(-t / 0.14)
        mono = ((tone * attack + shimmer) * 0.15).astype(np.float32)
        stereo = _stereo_room(mono, sr, width=0.65, seed=107)
    elif kind == "chime":
        dur = 1.50
        n = int(sr * dur)
        t = np.linspace(0.0, dur, n, endpoint=False)
        hammer = _bp_noise(n, sr, 480.0, 220.0, rng) * 0.22 * np.exp(-t / 0.016)
        tone = (
            0.78 * np.sin(2 * np.pi * 293.66 * t) * np.exp(-t / 0.56)
            + 0.36 * np.sin(2 * np.pi * 440.0 * t) * np.exp(-t / 0.42)
            + 0.18 * np.sin(2 * np.pi * 587.33 * t) * np.exp(-t / 0.28)
            + 0.08 * np.sin(2 * np.pi * 739.99 * t) * np.exp(-t / 0.20)
        )
        attack = 1.0 - np.exp(-t / 0.010)
        mono = ((tone * attack + hammer) * 0.22).astype(np.float32)
        stereo = _stereo_room(mono, sr, width=0.68, seed=108)
    elif kind == "snap":
        dur = 0.16
        n = int(sr * dur)
        t = np.linspace(0.0, dur, n, endpoint=False)
        t2 = np.maximum(0.0, t - 0.018)
        c1 = _bp_noise(n, sr, 2600.0, 1100.0, rng) * np.exp(-t / 0.008)
        c2 = (t >= 0.018) * _bp_noise(n, sr, 1850.0, 820.0, rng) * 0.65 * np.exp(-t2 / 0.012)
        wood = 0.45 * np.sin(2 * np.pi * 310.0 * t) * np.exp(-t / 0.018)
        mono = ((c1 * 0.6 + c2 * 0.5 + wood) * 0.24).astype(np.float32)
        stereo = _stereo_room(mono, sr, width=0.52, seed=109)
    elif kind == "mend":
        dur = 0.26
        n = int(sr * dur)
        t = np.linspace(0.0, dur, n, endpoint=False)
        click_t = np.maximum(0.0, t - 0.045)
        slide = _bp_noise(n, sr, 1200.0, 500.0, rng) * np.exp(-0.5 * ((t - 0.03) / 0.025) ** 2) * 0.35
        lock = (t >= 0.045) * (
            0.75 * np.sin(2 * np.pi * 240.0 * click_t) * np.exp(-click_t / 0.042)
            + 0.32 * np.sin(2 * np.pi * 480.0 * click_t) * np.exp(-click_t / 0.022)
            + 0.28 * _bp_noise(n, sr, 1900.0, 650.0, rng) * np.exp(-click_t / 0.010)
        )
        mono = ((slide + lock) * 0.23).astype(np.float32)
        stereo = _stereo_room(mono, sr, width=0.45, seed=110)
    elif kind == "stamp":
        dur = 0.28
        n = int(sr * dur)
        t = np.linspace(0.0, dur, n, endpoint=False)
        thump = np.sin(2 * np.pi * (68.0 + 115.0 * np.exp(-t / 0.016)) * t) * np.exp(-t / 0.042)
        ink_smack = _bp_noise(n, sr, 950.0, 480.0, rng) * 0.42 * np.exp(-t / 0.014)
        t_rel = np.maximum(0.0, t - 0.085)
        release = (t >= 0.085) * _bp_noise(n, sr, 2400.0, 820.0, rng) * 0.25 * np.exp(-t_rel / 0.022)
        mono = ((thump + ink_smack + release) * 0.27).astype(np.float32)
        stereo = _stereo_room(mono, sr, width=0.38, seed=111)
    elif kind == "page":
        dur = 0.46
        n = int(sr * dur)
        t = np.linspace(0.0, dur, n, endpoint=False)
        flick = _bp_noise(n, sr, 2900.0, 1000.0, rng) * np.exp(-0.5 * ((t - 0.07) / 0.035) ** 2) * 0.45
        turn = _bp_noise(n, sr, 1300.0, 650.0, rng) * np.exp(-0.5 * ((t - 0.20) / 0.085) ** 2) * 0.75
        settle = _bp_noise(n, sr, 620.0, 300.0, rng) * np.exp(-0.5 * ((t - 0.34) / 0.045) ** 2) * 0.40
        mono = ((flick + turn + settle) * 0.19).astype(np.float32)
        stereo = _stereo_room(mono, sr, width=0.58, seed=112)
    elif kind == "scribble":
        dur = 0.56
        n = int(sr * dur)
        t = np.linspace(0.0, dur, n, endpoint=False)
        tex = _bp_noise(n, sr, 3200.0, 1350.0, rng) * 0.72 + _bp_noise(n, sr, 1500.0, 600.0, rng) * 0.38
        env = (
            0.85 * np.exp(-0.5 * ((t - 0.09) / 0.045) ** 2)
            + 1.00 * np.exp(-0.5 * ((t - 0.25) / 0.055) ** 2)
            + 0.75 * np.exp(-0.5 * ((t - 0.42) / 0.048) ** 2)
        ) * (0.72 + 0.28 * np.sin(2 * np.pi * 52.0 * t))
        mono = (tex * env * 0.14).astype(np.float32)
        stereo = _stereo_room(mono, sr, width=0.45, seed=113)
    elif kind == "brass":
        dur = 0.58
        n = int(sr * dur)
        t = np.linspace(0.0, dur, n, endpoint=False)
        pivot = _bp_noise(n, sr, 2800.0, 900.0, rng) * 0.25 * np.exp(-t / 0.010)
        bell = (
            0.62 * np.sin(2 * np.pi * 784.0 * t) * np.exp(-t / 0.22)
            + 0.38 * np.sin(2 * np.pi * 1568.0 * t) * np.exp(-t / 0.14)
            + 0.22 * np.sin(2 * np.pi * 2349.0 * t) * np.exp(-t / 0.09)
        ) * (1.0 - np.exp(-t / 0.005))
        mono = ((bell + pivot) * 0.18).astype(np.float32)
        stereo = _stereo_room(mono, sr, width=0.55, seed=114)
    else:  # curtain
        dur = 0.52
        n = int(sr * dur)
        t = np.linspace(0.0, dur, n, endpoint=False)
        cloth = _bp_noise(n, sr, 520.0, 320.0, rng) * 0.8 + _bp_noise(n, sr, 1350.0, 620.0, rng) * 0.42
        env = np.sin(np.pi * (t / dur)) ** 1.3 * np.exp(-0.75 * t / dur)
        thud_t = np.maximum(0.0, t - 0.34)
        drop_end = (t >= 0.34) * 0.28 * np.sin(2 * np.pi * 88.0 * thud_t) * np.exp(-thud_t / 0.032)
        mono = ((cloth * env + drop_end) * 0.20).astype(np.float32)
        stereo = _stereo_room(mono, sr, width=0.60, seed=115)

    wavfile.write(str(out_wav), sr, np.clip(stereo * 32767.0, -32767, 32767).astype(np.int16))


def _append_beat_cues(b: dict, text: str, t0: float, t1: float, b_words: list[dict], subtitles: list[dict]) -> None:
    """Emit subtitle cue(s) aligned to Whisper word boundaries instead of blind equal splits."""
    raw_cues = b.get("cues")
    if not raw_cues:
        subtitles.append({"inSec": round(t0, 2), "outSec": round(t1 + 0.14, 2), "en": b.get("subEn", text), "zh": b.get("zh", "")})
        return
    n = len(raw_cues)
    counts = [max(1, len(re.findall(r"[A-Za-z0-9']+", str(c.get("en", ""))))) for c in raw_cues]
    total_wc = max(1, sum(counts))
    use_words = len(b_words) >= n
    cur_t = t0
    acc_w = 0
    for ci, c in enumerate(raw_cues):
        in_sec = round(cur_t, 2)
        if ci == n - 1:
            out_sec = round(t1 + 0.12, 2)
        elif use_words:
            acc_w += counts[ci]
            split_idx = min(len(b_words) - 1, max(0, int(round((acc_w / total_wc) * len(b_words))) - 1))
            nxt_idx = min(len(b_words) - 1, split_idx + 1)
            boundary = (float(b_words[split_idx]["e"]) + float(b_words[nxt_idx]["s"])) / 2.0
            boundary = max(cur_t + 0.35, min(t1 - 0.35 * (n - 1 - ci), boundary))
            out_sec = round(boundary, 2)
            cur_t = boundary
        else:
            boundary = cur_t + (t1 - t0) * (counts[ci] / total_wc)
            out_sec = round(boundary, 2)
            cur_t = boundary
        subtitles.append({"inSec": in_sec, "outSec": max(round(in_sec + 0.25, 2), out_sec), "en": c["en"], "zh": c["zh"]})


def validate_cues(subtitles: list[dict]) -> None:
    for i in range(len(subtitles) - 1):
        if float(subtitles[i]["outSec"]) > float(subtitles[i + 1]["inSec"]):
            subtitles[i]["outSec"] = round(float(subtitles[i + 1]["inSec"]), 2)
    errs: list[str] = []
    for i, c in enumerate(subtitles):
        en = c["en"].strip()
        zh = c["zh"].strip()
        if "\n" in en or "\n" in zh:
            errs.append(f"subtitles[{i}] must be single-line")
        if len(en.split()) > 10:
            errs.append(f"subtitles[{i}] EN too long ({len(en.split())} > 10): {en!r}")
        if len(re.sub(r"\s+", "", zh)) > 22:
            errs.append(f"subtitles[{i}] ZH too long ({len(zh)} > 22): {zh!r}")
    if errs:
        raise SystemExit("[vellum-audio] Subtitle constraint failed:\n  - " + "\n  - ".join(errs))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", required=True)
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()

    cfg_path = Path(args.config).resolve()
    ep_dir = cfg_path.parent
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    slug = safe_slug(cfg["id"])
    fps = int(cfg.get("fps", 60))
    tail_sec = float(cfg.get("tailSec", 1.6))
    beats = cfg["beats"]

    tts = resolve_tts_provider(cfg, ep_dir)
    asr = resolve_asr_provider(cfg, ep_dir)

    audio_rel = f"episodes/{slug}/audio/soundtrack.mp3"
    out_mp3 = public_path(audio_rel, "soundtrack output")
    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    out_ts = resolve_inside(EPISODES_DIR, f"{slug}/timing.generated.ts", "timing output")
    sig_file = out_mp3.parent / ".audio_ts_sig"

    tts_model = getattr(tts, "model", "")
    tts_base_url = getattr(tts, "base_url", "")
    sig_payload = {
        "cfg": cfg,
        "tts": tts.name,
        "ttsModel": tts_model,
        "ttsBaseUrl": tts_base_url,
        "asr": asr.name,
        "beatTts": [str(b.get("ttsProvider") or "") for b in beats],
    }
    sig = hashlib.sha256(json.dumps(sig_payload, sort_keys=True).encode()).hexdigest()[:16]
    if not args.force and out_mp3.exists() and out_ts.exists() and sig_file.exists() and sig_file.read_text().strip() == sig:
        print(f"[vellum-audio] up-to-date ({slug}, tts={tts.name}, asr={asr.name}, sig={sig})")
        return 0

    cache_dir = ROOT / ".cache/tts"
    cache_dir.mkdir(parents=True, exist_ok=True)

    print(f"[vellum-audio] building {fps}fps timeline for '{slug}' ({len(beats)} beats, tts={tts.name}, asr={asr.name})")

    cur = 0.0
    clips: list[tuple[float, Path]] = []
    beat_records: list[dict] = []
    all_words: list[dict] = []
    subtitles: list[dict] = []

    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        for idx, b in enumerate(beats, 1):
            bid = safe_beat_id(b.get("id", f"b{idx:02d}"))
            text = b["en"].strip()
            is_silent_beat = tts.name == "silent" or bool(b.get("silent", False))
            pause = float(b.get("pauseBefore", 0.0 if is_silent_beat else (0.12 if idx == 1 else 0.34)))
            if pause > 1.25 and not is_silent_beat:
                raise SystemExit(f"[vellum-audio] beat {idx} pauseBefore={pause}s > 1.25s (avoid dead air)")

            if is_silent_beat:
                word_count = max(1, len(text.split()))
                dur = float(b.get("durationSec") or max(1.8, round(word_count * 0.42, 2)))
                t0 = pause if idx == 1 else cur + pause
                t1 = t0 + dur
                if text:
                    all_words.extend(align_beat_proportional(text, t0, dur, fps))
                f0 = round_frame(t0, fps)
                f1 = round_frame(t1, fps)
                print(f"  [{bid}] {t0:5.2f}s -> {t1:5.2f}s (f {f0:4d}->{f1:4d}) [visual] | {text}")
                beat_records.append(
                    {
                        "id": bid,
                        "start": round(t0, 3),
                        "end": round(t1, 3),
                        "f0": f0,
                        "f1": f1,
                        "en": text,
                        "zh": str(b.get("zh", "")),
                    }
                )
                if b.get("cues"):
                    n = len(b["cues"])
                    span = dur / n
                    for ci, c in enumerate(b["cues"]):
                        subtitles.append(
                            {
                                "inSec": round(t0 + ci * span, 2),
                                "outSec": round(t0 + (ci + 1) * span + (0.12 if ci == n - 1 else 0.0), 2),
                                "en": c["en"],
                                "zh": c["zh"],
                            }
                        )
                elif b.get("zh"):
                    subtitles.append(
                        {
                            "inSec": round(t0, 2),
                            "outSec": round(t1 + 0.14, 2),
                            "en": b.get("subEn", text),
                            "zh": str(b["zh"]),
                        }
                    )
                cur = t1
                continue

            beat_tts = tts
            beat_provider = str(b.get("ttsProvider") or "").strip().lower()
            if beat_provider and beat_provider != tts.name:
                beat_cfg = dict(cfg)
                beat_cfg["tts"] = {**(cfg.get("tts") or {}), "provider": beat_provider}
                beat_tts = resolve_tts_provider(beat_cfg, ep_dir)
                print(f"  [beat-tts] {bid}: {tts.name} -> {beat_tts.name} ({beat_provider})", file=sys.stderr)
            cache_key_str = json.dumps(
                {
                    "tts": beat_tts.name,
                    "model": b.get("model", getattr(beat_tts, "model", tts_model)),
                    "baseUrl": tts_base_url,
                    "voice": b.get("voice", getattr(beat_tts, "voice", (cfg.get("tts") or {}).get("voice", cfg.get("voice", "")))),
                    "rate": b.get("rate", (cfg.get("tts") or {}).get("rate", cfg.get("voiceRate", ""))),
                    "pitch": b.get("pitch", (cfg.get("tts") or {}).get("pitch", "+0Hz")),
                    "speed": b.get("speed", (cfg.get("tts") or {}).get("speed", 1.0)),
                    "text": text,
                },
                sort_keys=True,
            )
            key = hashlib.sha256(cache_key_str.encode()).hexdigest()[:20]
            cached = cache_dir / f"{key}.wav"
            wav_copy = tmp_dir / f"beat_{idx:02d}.wav"

            if args.force or beat_tts.name == "local" or not cached.exists():
                if beat_tts.name == "edge" and idx > 1:
                    time.sleep(0.55)
                raw = tmp_dir / f"raw_{idx:02d}.audio"
                beat_tts.synthesize(text, b, raw)
                dst_wav = wav_copy if beat_tts.name == "local" else cached
                subprocess.run(
                    [
                        "ffmpeg", "-y", "-v", "error", "-i", str(raw),
                        "-af", "silenceremove=start_periods=1:start_threshold=-42dB:stop_periods=-1:stop_duration=0.14:stop_threshold=-42dB",
                        "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", str(dst_wav),
                    ],
                    check=True,
                )
            if beat_tts.name != "local":
                # Optional pitch-preserving time compression (atempo). Useful when a
                # TTS voice's natural cadence is slower than the edit calls for.
                atempo = float(b.get("atempo") if b.get("atempo") is not None else (cfg.get("tts") or {}).get("atempo") or 1.0)
                if atempo and abs(atempo - 1.0) > 0.005:
                    subprocess.run(
                        [
                            "ffmpeg", "-y", "-v", "error", "-i", str(cached),
                            "-filter:a", f"atempo={atempo:.4f}",
                            "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", str(wav_copy),
                        ],
                        check=True,
                    )
                else:
                    wav_copy.write_bytes(cached.read_bytes())

            dur = float(
                subprocess.check_output(
                    ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(wav_copy)]
                ).decode().strip()
            )
            pause = float(b.get("pauseBefore", 0.12 if idx == 1 else 0.34))
            if pause > 1.25:
                raise SystemExit(f"[vellum-audio] beat {idx} pauseBefore={pause}s > 1.25s (avoid dead air)")
            t0 = pause if idx == 1 else cur + pause
            t1 = t0 + dur

            w16 = tmp_dir / f"w16_{idx:02d}.wav"
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(wav_copy), "-ar", "16000", "-ac", "1", str(w16)], check=True)
            b_words = asr.align_beat(w16, {**b, "id": bid}, t0, dur, fps)
            all_words.extend(b_words)

            f0 = round_frame(t0, fps)
            f1 = round_frame(t1, fps)
            print(f"  [{bid}] {t0:5.2f}s -> {t1:5.2f}s (f {f0:4d}->{f1:4d}) | {text}")
            clips.append((t0, wav_copy))
            beat_records.append(
                {
                    "id": bid,
                    "start": round(t0, 3),
                    "end": round(t1, 3),
                    "f0": f0,
                    "f1": f1,
                    "en": text,
                    "zh": b.get("zh", ""),
                }
            )
            _append_beat_cues(b, text, t0, t1, b_words, subtitles)
            cur = t1

        validate_cues(subtitles)
        total_sec = round(cur + tail_sec, 2)
        total_frames = round_frame(total_sec, fps)

        # Mix voice + built-in core foley (public/shared/sfx/ or custom sdef['file']) at -14 LUFS
        sfx_defs = cfg.get("sfx") or []
        beat_by_id = {br["id"]: br for br in beat_records}
        sfx_clips: list[tuple[float, Path, float, float, float]] = []
        sfx_cache: dict[str, Path] = {}
        kind_counts: dict[str, int] = {}
        auto_semis_cycle = (0.0, 0.38, -0.32, 0.58, -0.45, 0.22)

        def _word_sec(needle: str, br: dict | None, occurrence: int = 1) -> float | None:
            clean = re.sub(r"[^a-z0-9]", "", str(needle).lower())
            if not clean:
                return None
            pool = (
                [w for w in all_words if br["start"] - 0.14 <= float(w["s"]) <= br["end"] + 0.14]
                if br is not None
                else all_words
            )
            for exact_only in (True, False):
                seen = 0
                for item in pool:
                    tok = re.sub(r"[^a-z0-9]", "", str(item.get("w", "")).lower())
                    if (tok == clean) if exact_only else (tok == clean or (len(clean) >= 3 and tok.startswith(clean))):
                        seen += 1
                        if seen == occurrence:
                            return float(item["s"])
            return None

        for sdef in sfx_defs:
            custom_file = sdef.get("file")
            kind = str(sdef.get("kind", "tick"))
            if custom_file:
                cand = _resolve_ep_or_root_file(ep_dir, str(custom_file), "sfx.file")
                if not cand.exists():
                    raise FileNotFoundError(f"Custom SFX file not found: {custom_file}")
                sfx_wav = cand
            else:
                if kind not in CORE_SFX_KINDS:
                    raise ValueError(
                        f"Unknown SFX kind {kind!r} (expected one of: {', '.join(sorted(CORE_SFX_KINDS))})"
                    )
                if kind not in sfx_cache:
                    shared_wav = ROOT / "public/shared/sfx" / f"{kind}.wav"
                    if shared_wav.exists():
                        sfx_cache[kind] = shared_wav
                    else:
                        p_wav = tmp_dir / f"sfx_{kind}.wav"
                        synth_micro_sfx(kind, p_wav)
                        sfx_cache[kind] = p_wav
                sfx_wav = sfx_cache[kind]
            br = None
            if sdef.get("beatId") is not None:
                bid_ref = str(sdef["beatId"])
                if bid_ref not in beat_by_id:
                    raise ValueError(f"SFX references unknown beatId {bid_ref!r}")
                br = beat_by_id[bid_ref]
            if "atSec" in sdef and sdef["atSec"] is not None:
                st = float(sdef["atSec"])
            elif sdef.get("word"):
                wt = _word_sec(str(sdef["word"]), br, int(sdef.get("occurrence", 1)))
                if wt is not None:
                    st = max(0.0, wt + float(sdef.get("offsetSec", 0.0)))
                elif br is not None:
                    base_t = br["end" if sdef.get("anchor", "start") == "end" else "start"]
                    st = max(0.0, float(base_t) + float(sdef.get("offsetSec", 0.0)))
                else:
                    raise ValueError("SFX word trigger could not resolve without beatId or matching word")
            elif br is not None:
                anchor = sdef.get("anchor", "start")
                base_t = br["end" if anchor == "end" else "start"]
                st = max(0.0, float(base_t) + float(sdef.get("offsetSec", 0.0)))
            else:
                raise ValueError("SFX entry must specify either 'atSec', 'word', or 'beatId'")

            occ_idx = kind_counts.get(kind, 0)
            kind_counts[kind] = occ_idx + 1
            if "pitchSemis" in sdef and sdef["pitchSemis"] is not None:
                semis = float(np.clip(float(sdef["pitchSemis"]), -6.0, 6.0))
            elif kind in ("tick", "pop", "drop", "quill", "card", "snap", "scribble"):
                semis = auto_semis_cycle[occ_idx % len(auto_semis_cycle)]
            else:
                semis = 0.0
            pan = float(np.clip(float(sdef.get("pan", 0.0)), -1.0, 1.0))
            sfx_clips.append((st, sfx_wav, float(sdef.get("gain", 1.0)), pan, semis))

        use_room_tone = bool(clips) and cfg.get("roomTone", True) is not False
        if not clips and not sfx_clips:
            subprocess.run(
                [
                    "ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-t", f"{total_sec:.2f}",
                    "-i", "anullsrc=r=48000:cl=stereo", "-ar", "48000", "-ac", "2",
                    "-c:a", "libmp3lame", "-b:a", "192k", str(out_mp3),
                ],
                check=True,
            )
        else:
            if use_room_tone:
                room_db = float(cfg.get("roomToneDb", -53.0))
                base_src = (
                    f"anoisesrc=color=pink:amplitude=0.04:r=48000:s=17,"
                    f"highpass=f=110,lowpass=f=1500,pan=stereo|c0=c0|c1=c0,"
                    f"volume={room_db:.1f}dB,afade=t=in:d=0.18,afade=t=out:st={max(0.0, total_sec - 0.35):.2f}:d=0.35"
                )
            else:
                base_src = "anullsrc=r=48000:cl=stereo"
            cmd = ["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-t", f"{total_sec:.2f}", "-i", base_src]
            fc = []
            mix_ins = ["[0:a]"]
            in_idx = 1
            for t_sec, wav in clips:
                cmd += ["-i", str(wav)]
                dms = int(round(t_sec * 1000))
                fc.append(f"[{in_idx}:a]adelay={dms}|{dms}[v{in_idx}]")
                mix_ins.append(f"[v{in_idx}]")
                in_idx += 1
            for t_sec, wav, gain, pan, semis in sfx_clips:
                cmd += ["-i", str(wav)]
                dms = int(round(t_sec * 1000))
                chain = [f"[{in_idx}:a]aformat=sample_rates=48000:channel_layouts=stereo"]
                if abs(semis) > 0.02:
                    ratio = 2.0 ** (semis / 12.0)
                    sr_p = max(24000, min(96000, int(round(48000 * ratio))))
                    chain.append(f"asetrate={sr_p},aresample=48000")
                if abs(pan) > 0.01:
                    ang = (pan + 1.0) * 0.25 * math.pi
                    gl = math.cos(ang) * math.sqrt(2.0)
                    gr = math.sin(ang) * math.sqrt(2.0)
                    chain.append(f"pan=stereo|c0={gl:.4f}*c0|c1={gr:.4f}*c1")
                chain.append(f"volume={gain:.3f},adelay={dms}|{dms}")
                fc.append(",".join(chain) + f"[s{in_idx}]")
                mix_ins.append(f"[s{in_idx}]")
                in_idx += 1
            if clips:
                # `alimiter` limits SAMPLE peak; broadcast QC measures TRUE peak, which can
                # sit 1-2 dB above it on dense material. -2.5 dB sample peak with a 1 ms
                # attack keeps true peak at or below the -1.0 dBTP delivery ceiling.
                post_fx = "loudnorm=I=-14.0:TP=-1.5:LRA=11,alimiter=limit=-2.5dB:attack=1:release=50:level=false"
            else:
                post_fx = "alimiter=limit=-1.5dB:attack=1:release=50:level=false"
            fc.append(f"{''.join(mix_ins)}amix=inputs={len(mix_ins)}:duration=first:normalize=0,{post_fx}[out]")
            cmd += ["-filter_complex", ";".join(fc), "-map", "[out]", "-ar", "48000", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "192k", str(out_mp3)]
            subprocess.run(cmd, check=True)

    ts_src = f"""/* AUTO-GENERATED by engine/python/build_audio.py — do not hand-edit. */
import type {{ WordTimestamp }} from '../../engine/src/motion';
import type {{ DualSubtitleCue }} from '../../engine/src/kit';

export const FPS = {fps} as const;
export const TOTAL_SECONDS = {total_sec} as const;
export const TOTAL_FRAMES = {total_frames} as const;
export const AUDIO_FILE = {json.dumps(audio_rel)} as const;

export const BEATS = {json.dumps(beat_records, indent=2, ensure_ascii=False)} as const;

export const WORDS: readonly WordTimestamp[] = {json.dumps(all_words, indent=2, ensure_ascii=False)};

export const SUBTITLES: readonly DualSubtitleCue[] = {json.dumps(subtitles, indent=2, ensure_ascii=False)};
"""
    out_ts.write_text(ts_src, encoding="utf-8")
    sig_file.write_text(sig, encoding="utf-8")
    print(f"[vellum-audio] emitted {out_ts.relative_to(ROOT)} ({total_sec:.2f}s = {total_frames} frames @{fps}fps)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
