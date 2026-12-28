from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import similar_service
import stream_service
from server import app


class FakeYtMusic:
    def __init__(self):
        self.radio_args = None

    def search(self, query, filter=None, limit=None):
        return [
            {"videoId": "abcdefghijk", "title": "Believe", "artists": [{"name": "Cher"}]},
            {"videoId": "lmnopqrstuv", "title": "Believe cover", "artists": [{"name": "Other"}]},
        ]

    def get_watch_playlist(self, videoId=None, limit=25, radio=False):
        self.radio_args = (videoId, limit, radio)
        return {"tracks": [
            {"videoId": videoId, "title": "Believe", "artists": [{"name": "Cher"}]},
            {"videoId": "lmnopqrstuv", "title": "Song Two", "artists": [{"name": "Artist Two"}],
             "length": "3:42", "thumbnail": [{"url": "https://img.test/cover.jpg"}]},
        ]}


class StreamServiceTests(unittest.TestCase):
    def test_rejects_non_youtube_video_ids(self):
        for value in ("", "short", "https://youtube.com/watch?v=abcdefghijk", "abcdefghij!"):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    stream_service.clean_video_id(value)

    def test_accepts_valid_youtube_video_id(self):
        self.assertEqual(stream_service.clean_video_id("abcdefghijk"), "abcdefghijk")

    def test_downloads_once_and_reuses_cache(self):
        with tempfile.TemporaryDirectory() as tmp:
            with patch.dict(os.environ, {"DATA_DIR": tmp}):
                class FakeDownloader:
                    calls = 0
                    def __init__(self, options):
                        self.options = options
                    def __enter__(self):
                        return self
                    def __exit__(self, *_):
                        return False
                    def extract_info(self, url, download=False):
                        type(self).calls += 1
                        Path(self.options["outtmpl"].replace("%(ext)s", "m4a")).write_bytes(b"audio")
                        return {"id": "abcdefghijk"}

                with patch.object(stream_service.yt_dlp, "YoutubeDL", FakeDownloader):
                    first = stream_service.cached_audio("abcdefghijk")
                    second = stream_service.cached_audio("abcdefghijk")
                self.assertEqual(first, second)
                self.assertEqual(first.read_bytes(), b"audio")
                self.assertEqual(FakeDownloader.calls, 1)

    def test_media_types(self):
        self.assertEqual(stream_service.media_type(Path("a.m4a")), "audio/mp4")
        self.assertEqual(stream_service.media_type(Path("a.mp3")), "audio/mpeg")


class SimilarTracksTests(unittest.TestCase):
    def test_uses_youtube_music_radio_and_excludes_seed(self):
        client = FakeYtMusic()
        with patch.object(similar_service, "_ytm", return_value=client):
            result = similar_service.similar_tracks("Cher", "Believe", limit=20)
        self.assertEqual(client.radio_args, ("abcdefghijk", 21, True))
        self.assertEqual(result["source"], "youtube")
        self.assertEqual([row["song_id"] for row in result["tracks"]], ["lmnopqrstuv"])
        self.assertEqual(result["tracks"][0]["duration"], 222)
        self.assertEqual(result["tracks"][0]["match"], 1.0)

    def test_requires_artist_or_track(self):
        with self.assertRaises(ValueError):
            similar_service.similar_tracks("", "")


class AudioEngineStreamingRoutesTests(unittest.TestCase):
    def test_streaming_routes_are_registered(self):
        if app is None:
            self.skipTest("FastAPI is not installed")
        paths = app.openapi()["paths"]
        self.assertIn("/stream", paths)
        self.assertIn("/stream/file", paths)
        self.assertIn("/stream/prefetch", paths)
        self.assertIn("/similar/tracks", paths)


if __name__ == "__main__":
    unittest.main()
