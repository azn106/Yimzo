"""Internal YouTube audio streaming cache for the Yimzo audio engine.

Only validated YouTube video IDs are accepted. Downloads are server-side and
cached under DATA_DIR/cache/stream; callers never supply filesystem paths.
"""
from __future__ import annotations

import asyncio
import os
import re
import threading
from pathlib import Path
from typing import Any

import yt_dlp

_VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
_LOCKS: dict[str, threading.Lock] = {}
_LOCKS_GUARD = threading.Lock()
_FORMAT = "bestaudio[ext=m4a]/bestaudio/best"


def clean_video_id(value: Any) -> str:
    candidate = str(value or "").strip()
    if not _VIDEO_ID.fullmatch(candidate):
        raise ValueError("video_id must be a valid 11-character YouTube video ID")
    return candidate


def cache_dir() -> Path:
    root = Path(os.environ.get("DATA_DIR", "/data")) / "cache" / "stream"
    root.mkdir(parents=True, exist_ok=True)
    return root


def _lock_for(video_id: str) -> threading.Lock:
    with _LOCKS_GUARD:
        return _LOCKS.setdefault(video_id, threading.Lock())


def _options(video_id: str, output: str | None = None) -> dict[str, Any]:
    opts: dict[str, Any] = {
        "format": _FORMAT,
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "socket_timeout": 30,
        "retries": 2,
        "extractor_retries": 2,
    }
    cookies = os.environ.get("YOUTUBE_COOKIES_FILE", "").strip()
    if cookies and Path(cookies).is_file():
        opts["cookiefile"] = cookies
    pot_url = os.environ.get("YTDLP_POT_PROVIDER_URL", "").strip()
    if pot_url:
        opts["extractor_args"] = {"youtubepot-bgutilhttp": {"base_url": [pot_url]}}
    if output:
        opts["outtmpl"] = output
        opts["noplaylist"] = True
    return opts


def resolve_audio(video_id: str) -> dict[str, str]:
    vid = clean_video_id(video_id)
    url = f"https://www.youtube.com/watch?v={vid}"
    with yt_dlp.YoutubeDL(_options(vid)) as ydl:
        info = ydl.extract_info(url, download=False)
    if not isinstance(info, dict) or not info.get("url"):
        raise RuntimeError("YouTube did not return a playable audio URL")
    return {"url": str(info["url"]), "ext": str(info.get("ext") or "")}


def cached_audio(video_id: str) -> Path:
    vid = clean_video_id(video_id)
    folder = cache_dir()
    for path in folder.glob(f"{vid}.*"):
        if path.is_file() and path.suffix != ".part" and path.stat().st_size > 0:
            return path
    with _lock_for(vid):
        for path in folder.glob(f"{vid}.*"):
            if path.is_file() and path.suffix != ".part" and path.stat().st_size > 0:
                return path
        template = str(folder / f"{vid}.%(ext)s")
        with yt_dlp.YoutubeDL(_options(vid, template)) as ydl:
            ydl.extract_info(f"https://www.youtube.com/watch?v={vid}", download=True)
        for path in folder.glob(f"{vid}.*"):
            if path.is_file() and path.suffix != ".part" and path.stat().st_size > 0:
                return path
    raise RuntimeError("Audio download completed without a cached file")


def media_type(path: Path) -> str:
    return {
        ".m4a": "audio/mp4",
        ".mp3": "audio/mpeg",
        ".webm": "audio/webm",
        ".opus": "audio/ogg",
        ".ogg": "audio/ogg",
        ".flac": "audio/flac",
        ".wav": "audio/wav",
    }.get(path.suffix.lower(), "application/octet-stream")


async def get_cached_audio(video_id: str) -> Path:
    return await asyncio.to_thread(cached_audio, clean_video_id(video_id))
