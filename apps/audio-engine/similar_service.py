"""YouTube Music radio-mix recommendations, matching Downtify's algorithm."""
from __future__ import annotations

from typing import Any
from ytmusicapi import YTMusic

_client: YTMusic | None = None


def _ytm() -> YTMusic:
    global _client
    if _client is None:
        _client = YTMusic()
    return _client


def _duration(value: Any) -> int:
    if isinstance(value, int):
        return value
    if not isinstance(value, str):
        return 0
    try:
        parts = [int(part) for part in value.split(":")]
    except ValueError:
        return 0
    if len(parts) == 2:
        return parts[0] * 60 + parts[1]
    if len(parts) == 3:
        return parts[0] * 3600 + parts[1] * 60 + parts[2]
    return 0


def _song_row(entry: Any, position: int, total: int) -> dict[str, Any] | None:
    if not isinstance(entry, dict):
        return None
    video_id = str(entry.get("videoId") or "").strip()
    title = str(entry.get("title") or "").strip()
    artists = [
        str(item.get("name") or "").strip()
        for item in entry.get("artists") or []
        if isinstance(item, dict) and str(item.get("name") or "").strip()
    ]
    if not video_id or not title or not artists:
        return None
    thumbnails = entry.get("thumbnail") or []
    cover = str(thumbnails[-1].get("url") or "") if thumbnails else ""
    album = entry.get("album") if isinstance(entry.get("album"), dict) else {}
    return {
        "song_id": video_id,
        "name": title,
        "artists": artists,
        "album_name": str(album.get("name") or ""),
        "cover_url": cover,
        "duration": _duration(entry.get("length")),
        "url": f"https://music.youtube.com/watch?v={video_id}",
        "explicit": False,
        "source": "youtube",
        "match": round(max(0.0, 1.0 - position / max(total, 1)), 4),
    }


def similar_tracks(artist: str, track: str, limit: int = 20) -> dict[str, Any]:
    artist = str(artist or "").strip()
    track = str(track or "").strip()
    if not artist and not track:
        raise ValueError("artist or track is required")
    limit = max(1, min(50, int(limit or 20)))
    query = f"{artist} {track}".strip()
    hits = _ytm().search(query, filter="songs", limit=5) or []
    if not hits:
        raise ValueError(f"No match on YouTube Music for {query}")
    seed_id = ""
    if artist and track:
        wanted = artist.casefold()
        for hit in hits:
            names = [
                str(item.get("name") or "").casefold()
                for item in hit.get("artists") or []
                if isinstance(item, dict)
            ]
            if any(wanted in name or name in wanted for name in names):
                seed_id = str(hit.get("videoId") or "").strip()
                if seed_id:
                    break
    if not seed_id:
        seed_id = str(hits[0].get("videoId") or "").strip()
    if not seed_id:
        raise ValueError(f"No match on YouTube Music for {query}")
    if not artist or not track:
        seed = next((row for row in hits if row.get("videoId") == seed_id), hits[0])
        seed_artists = [
            str(item.get("name") or "").strip()
            for item in seed.get("artists") or []
            if isinstance(item, dict) and item.get("name")
        ]
        artist = artist or (seed_artists[0] if seed_artists else "")
        track = track or str(seed.get("title") or "").strip()
    mix = _ytm().get_watch_playlist(seed_id, limit=limit + 1, radio=True)
    entries = mix.get("tracks") if isinstance(mix, dict) else None
    if not isinstance(entries, list):
        raise ValueError("YouTube Music answered with an unreadable reply")
    rows: list[dict[str, Any]] = []
    seen = {seed_id}
    for entry in entries:
        row = _song_row(entry, len(rows), limit)
        if row is None or row["song_id"] in seen:
            continue
        seen.add(row["song_id"])
        rows.append(row)
        if len(rows) >= limit:
            break
    return {"artist": artist, "track": track, "source": "youtube", "tracks": rows}
