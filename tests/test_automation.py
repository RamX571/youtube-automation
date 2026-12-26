"""Unit tests for daily YouTube automation (runs offline with mocks)."""

from __future__ import annotations

import json
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import MagicMock

from src.config import Settings, load_settings
from src.drive_source import select_pending_drive_videos
from src.local_source import move_local_item_to_posted, select_pending_local_videos
from src.metadata import (
    MAX_DESCRIPTION_BYTES,
    MAX_TAGS_TOTAL_CHARS,
    MAX_TITLE_CHARS,
    build_video_metadata,
    filename_to_title,
    sanitize_tags,
    truncate_utf8_bytes,
    validate_publish_at,
)
from src.state import UploadState, compute_sha256
from src.youtube_uploader import upload_thumbnail, upload_video_resumable


class TestMetadata(unittest.TestCase):
    def test_filename_to_title_cleans_prefixes_and_separators(self) -> None:
        self.assertEqual(filename_to_title("2026-12-22_my_first-short.mp4"), "my first short")
        self.assertEqual(filename_to_title("01_learn<python>_fast.mov"), "learnpython fast")

    def test_truncate_utf8_bytes_preserves_multibyte_chars(self) -> None:
        hindi = "नमस्ते दुनिया " * 200
        truncated = truncate_utf8_bytes(hindi, MAX_DESCRIPTION_BYTES)
        self.assertLessEqual(len(truncated.encode("utf-8")), MAX_DESCRIPTION_BYTES)
        # Re-encoding verifies no broken surrogate/byte sequence.
        truncated.encode("utf-8").decode("utf-8")

    def test_sanitize_tags_deduplicates_and_bounds(self) -> None:
        tags = ["Hindi", "hindi", "a,b", "<bad>", "x" * 200, "y" * 200, "z" * 200]
        cleaned = sanitize_tags(tags, MAX_TAGS_TOTAL_CHARS)
        self.assertEqual(cleaned[0], "Hindi")
        self.assertNotIn("hindi", cleaned)
        self.assertIn("a b", cleaned)
        self.assertIn("bad", cleaned)
        self.assertLessEqual(len(",".join(cleaned)), MAX_TAGS_TOTAL_CHARS)

    def test_publish_at_forces_private_status(self) -> None:
        settings = Settings(default_privacy_status="public")
        meta = build_video_metadata(
            "demo.mp4",
            settings,
            sidecar={
                "title": "Scheduled Video",
                "publishAt": "2026-12-25T10:30:00+05:30",
                "privacyStatus": "public",
                "containsSyntheticMedia": True,
            },
        )
        self.assertEqual(meta.privacy_status, "private")
        self.assertEqual(meta.publish_at, "2026-12-25T05:00:00Z")
        self.assertTrue(meta.contains_synthetic_media)
        self.assertTrue(any("publishAt" in w for w in meta.warnings))
        body = meta.to_request_body()
        self.assertEqual(body["status"]["publishAt"], "2026-12-25T05:00:00Z")
        self.assertTrue(body["status"]["containsSyntheticMedia"])

    def test_publish_at_rejects_naive_timestamp(self) -> None:
        with self.assertRaises(ValueError):
            validate_publish_at("2026-12-25T10:30:00")

    def test_title_truncated_to_100_chars(self) -> None:
        settings = Settings()
        meta = build_video_metadata("x.mp4", settings, sidecar={"title": "A" * 150})
        self.assertEqual(len(meta.title), MAX_TITLE_CHARS)


class TestStateAndConfig(unittest.TestCase):
    def test_load_settings_env_overrides(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cfg_dir = root / "config"
            cfg_dir.mkdir()
            (cfg_dir / "settings.json").write_text(
                json.dumps({"daily_limit": 2, "default_privacy_status": "private"}),
                encoding="utf-8",
            )
            settings = load_settings(
                repo_root=root,
                env={"DAILY_LIMIT": "1", "YT_PRIVACY_STATUS": "public", "GDRIVE_FOLDER_ID": "abc123"},
            )
            self.assertEqual(settings.daily_limit, 1)
            self.assertEqual(settings.default_privacy_status, "public")
            self.assertEqual(settings.resolve_source_mode(), "drive")

    def test_unlimited_and_multi_workspace_config(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cfg_dir = root / "config"
            cfg_dir.mkdir()
            (cfg_dir / "settings.json").write_text(
                json.dumps({"daily_limit": 0, "max_uploads_per_run": 0}),
                encoding="utf-8",
            )
            (cfg_dir / "workspaces.json").write_text(
                json.dumps({
                    "activeWorkspaceId": "ws-2",
                    "workspaces": [
                        {"id": "ws-1", "youtube": {"channelName": "One", "refreshTokenSecret": "YT_REFRESH_TOKEN"}},
                        {
                            "id": "ws-2",
                            "youtube": {
                                "channelName": "Second Channel",
                                "privacyStatus": "unlisted",
                                "refreshTokenSecret": "YT_REFRESH_TOKEN_2",
                            },
                            "drive": {"pendingFolderSecret": "GDRIVE_FOLDER_ID_2"},
                            "schedule": {"dailyLimit": 0, "sourceMode": "drive"},
                        },
                    ],
                }),
                encoding="utf-8",
            )
            settings = load_settings(
                repo_root=root,
                env={"GDRIVE_FOLDER_ID_2": "drive-folder-two"},
            )
            self.assertEqual(settings.workspace_id, "ws-2")
            self.assertEqual(settings.channel_name, "Second Channel")
            self.assertEqual(settings.default_privacy_status, "unlisted")
            self.assertEqual(settings.refresh_token_secret, "YT_REFRESH_TOKEN_2")
            self.assertEqual(settings.gdrive_folder_id, "drive-folder-two")
            self.assertTrue(settings.is_unlimited_daily)
            self.assertEqual(settings.max_uploads_per_run, 0)

    def test_channels_json_active_channel_resolution(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cfg_dir = root / "config"
            cfg_dir.mkdir()
            (cfg_dir / "settings.json").write_text(
                json.dumps({"daily_limit": 0, "source_mode": "drive"}),
                encoding="utf-8",
            )
            (cfg_dir / "channels.json").write_text(
                json.dumps({
                    "version": 1,
                    "activeChannelId": "UC_CH_TWO",
                    "channels": [
                        {"id": "UC_CH_ONE", "name": "Primary", "refreshTokenSecret": "YT_REFRESH_TOKEN"},
                        {
                            "id": "UC_CH_TWO",
                            "name": "Second Live",
                            "privacy": "public",
                            "refreshTokenSecret": "YT_REFRESH_TOKEN_2",
                        },
                    ],
                }),
                encoding="utf-8",
            )
            settings = load_settings(
                repo_root=root,
                env={"GDRIVE_FOLDER_ID_2": "folder-slot-2"},
            )
            self.assertEqual(settings.workspace_id, "UC_CH_TWO")
            self.assertEqual(settings.channel_name, "Second Live")
            self.assertEqual(settings.default_privacy_status, "public")
            self.assertEqual(settings.refresh_token_secret, "YT_REFRESH_TOKEN_2")
            self.assertEqual(settings.gdrive_folder_secret, "GDRIVE_FOLDER_ID_2")
            self.assertEqual(settings.gdrive_folder_id, "folder-slot-2")

    def test_state_persists_and_counts_daily_uploads_in_ist(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            state_path = Path(tmp) / "uploaded.json"
            state = UploadState.load(state_path)
            # 2026-12-21T20:00:00Z == 2026-12-22 01:30:00 IST
            state.record(
                source="drive",
                source_id="gdrive:file1",
                filename="day1.mp4",
                sha256_hex="deadbeef",
                youtube_video_id="vid123",
                title="Day 1",
                privacy_status="private",
                now_utc=datetime(2026, 12, 21, 20, 0, tzinfo=timezone.utc),
            )
            state.save()

            reloaded = UploadState.load(state_path)
            self.assertTrue(reloaded.has_source_id("gdrive:file1"))
            self.assertTrue(reloaded.has_sha256("deadbeef"))
            # Check on 2026-12-22 09:00 IST (03:30 UTC) -> still counts as 1 upload today.
            self.assertEqual(
                reloaded.uploads_on_date(
                    "Asia/Kolkata", now_utc=datetime(2026, 12, 22, 3, 30, tzinfo=timezone.utc)
                ),
                1,
            )
            # Next day in IST -> 0 uploads.
            self.assertEqual(
                reloaded.uploads_on_date(
                    "Asia/Kolkata", now_utc=datetime(2026, 12, 22, 20, 0, tzinfo=timezone.utc)
                ),
                0,
            )

    def test_compute_sha256(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            f = Path(tmp) / "sample.bin"
            f.write_bytes(b"hello youtube")
            h = compute_sha256(f)
            self.assertEqual(len(h), 64)


class TestSources(unittest.TestCase):
    def test_drive_source_matches_sidecars_and_skips_uploaded(self) -> None:
        mock_drive = MagicMock()
        mock_drive.files().list().execute.return_value = {
            "files": [
                {"id": "1", "name": "already.mp4", "mimeType": "video/mp4", "createdTime": "2026-12-01T00:00:00Z"},
                {"id": "2", "name": "clip_one.mp4", "mimeType": "video/mp4", "createdTime": "2026-12-02T00:00:00Z", "size": "1024"},
                {"id": "3", "name": "clip_one.json", "mimeType": "application/json", "createdTime": "2026-12-02T00:00:01Z"},
                {"id": "4", "name": "clip_one.jpg", "mimeType": "image/jpeg", "createdTime": "2026-12-02T00:00:02Z"},
                {"id": "5", "name": "Posted", "mimeType": "application/vnd.google-apps.folder", "createdTime": "2026-12-02T00:00:03Z"},
            ]
        }
        state = UploadState(Path("/tmp/unused.json"), uploads=[{"source_id": "gdrive:1"}])
        pending = select_pending_drive_videos(mock_drive, "folder-xyz", state)
        self.assertEqual(len(pending), 1)
        self.assertEqual(pending[0].file_id, "2")
        self.assertEqual(pending[0].sidecar_json_id, "3")
        self.assertEqual(pending[0].thumbnail_id, "4")

    def test_local_source_selects_and_moves(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            pending_dir = Path(tmp) / "pending"
            posted_dir = Path(tmp) / "posted"
            pending_dir.mkdir()
            (pending_dir / "ep1.mp4").write_bytes(b"video-bytes")
            (pending_dir / "ep1.json").write_text('{"title": "Episode 1"}', encoding="utf-8")
            (pending_dir / "ep1.png").write_bytes(b"png-bytes")

            state = UploadState(Path(tmp) / "uploaded.json")
            pending = select_pending_local_videos(pending_dir, state)
            self.assertEqual(len(pending), 1)
            self.assertEqual(pending[0].name, "ep1.mp4")
            self.assertIsNotNone(pending[0].sidecar_json_path)
            self.assertIsNotNone(pending[0].thumbnail_path)

            move_local_item_to_posted(pending[0], posted_dir)
            self.assertFalse((pending_dir / "ep1.mp4").exists())
            self.assertTrue((posted_dir / "ep1.mp4").exists())
            self.assertTrue((posted_dir / "ep1.json").exists())
            self.assertTrue((posted_dir / "ep1.png").exists())


class TestUploader(unittest.TestCase):
    def test_resumable_upload_retries_transient_os_error(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            video = Path(tmp) / "clip.mp4"
            video.write_bytes(b"0" * 1024)

            mock_req = MagicMock()
            mock_req.next_chunk.side_effect = [
                OSError("temporary network blip"),
                (None, {"id": "abcYOUTUBE"}),
            ]
            mock_yt = MagicMock()
            mock_yt.videos().insert.return_value = mock_req

            sleeps: list[float] = []
            meta = build_video_metadata("clip.mp4", Settings())
            video_id = upload_video_resumable(mock_yt, video, meta, sleep_fn=sleeps.append)
            self.assertEqual(video_id, "abcYOUTUBE")
            self.assertEqual(len(sleeps), 1)

    def test_thumbnail_rejects_unsupported_extension(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            bad = Path(tmp) / "thumb.webp"
            bad.write_bytes(b"fake")
            self.assertFalse(upload_thumbnail(MagicMock(), "vid1", bad))


if __name__ == "__main__":
    unittest.main()
