"""Unit tests for daily YouTube automation (runs offline with mocks)."""

from __future__ import annotations

import json
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch

from src.config import Settings, load_settings
from src.drive_source import (
    DriveVideoItem,
    replace_drive_video_with_4k,
    select_pending_drive_videos,
    upload_drive_file,
)
from src.local_source import move_local_item_to_posted, select_pending_local_videos
from src.main import build_parser, run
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
from src.video_upscaler import (
    UpscaleResult,
    VideoProbe,
    build_ffmpeg_command,
    compute_4k_dimensions,
    is_already_4k,
)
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

    def test_drive_source_scans_subfolders_and_uses_thumbnail_fallback(self) -> None:
        folder_map = {
            "root": [
                {"id": "guide", "name": "01_Guide", "mimeType": "application/vnd.google-apps.folder"},
                {"id": "export", "name": "02_Export", "mimeType": "application/vnd.google-apps.folder"},
            ],
            "export": [
                {"id": "v2dir", "name": "Video 02 - Second", "mimeType": "application/vnd.google-apps.folder"},
                {"id": "v1dir", "name": "Video 01 - First", "mimeType": "application/vnd.google-apps.folder"},
            ],
            "v1dir": [
                {"id": "vid1", "name": "first.mp4", "mimeType": "video/mp4", "createdTime": "2026-12-26T01:00:00Z"},
                {"id": "json1", "name": "first.json", "mimeType": "application/json", "createdTime": "2026-12-26T01:01:00Z"},
                {"id": "th1", "name": "thumbnail.png", "mimeType": "image/png", "createdTime": "2026-12-26T01:02:00Z"},
            ],
            "v2dir": [
                {"id": "vid2", "name": "second.mp4", "mimeType": "video/mp4", "createdTime": "2026-12-26T00:00:00Z"},
                {"id": "th2", "name": "thumbnail.jpg", "mimeType": "image/jpeg", "createdTime": "2026-12-26T00:01:00Z"},
            ],
        }
        state = UploadState(Path("/tmp/unused.json"))
        with patch("src.drive_source.list_folder_files", side_effect=lambda svc, fid: folder_map[fid]):
            pending = select_pending_drive_videos(MagicMock(), "root", state, recursive=True)

        self.assertEqual([p.file_id for p in pending], ["vid1", "vid2"])
        self.assertEqual(pending[0].parent_folder_id, "v1dir")
        self.assertEqual(pending[0].sidecar_json_id, "json1")
        self.assertEqual(pending[0].thumbnail_id, "th1")
        self.assertEqual(pending[1].parent_folder_id, "v2dir")
        self.assertEqual(pending[1].thumbnail_id, "th2")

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


class TestVideoUpscaler(unittest.TestCase):
    def test_compute_4k_dimensions_preserves_orientation_and_aspect(self) -> None:
        self.assertEqual(compute_4k_dimensions(1280, 720), (3840, 2160))
        self.assertEqual(compute_4k_dimensions(1920, 1080), (3840, 2160))
        self.assertEqual(compute_4k_dimensions(720, 1280), (2160, 3840))
        self.assertEqual(compute_4k_dimensions(540, 960), (2160, 3840))
        self.assertEqual(compute_4k_dimensions(1080, 1080), (2160, 2160))
        self.assertEqual(compute_4k_dimensions(1920, 800), (3840, 1600))
        self.assertEqual(compute_4k_dimensions(1024, 768), (2880, 2160))

    def test_is_already_4k(self) -> None:
        self.assertTrue(is_already_4k(3840, 2160))
        self.assertTrue(is_already_4k(2160, 3840))
        self.assertTrue(is_already_4k(2160, 2160))
        self.assertFalse(is_already_4k(1920, 1080))
        self.assertFalse(is_already_4k(1080, 1920))
        self.assertFalse(is_already_4k(720, 1280))

    def test_video_probe_display_dims_rotation_and_sar(self) -> None:
        rotated = VideoProbe(width=1280, height=720, rotation=90, has_audio=True, duration_seconds=12.0)
        self.assertEqual((rotated.display_width, rotated.display_height), (720, 1280))
        anamorphic = VideoProbe(
            width=720, height=576, rotation=0, has_audio=False, duration_seconds=5.0, sample_aspect_ratio=(64, 45)
        )
        self.assertEqual((anamorphic.display_width, anamorphic.display_height), (1024, 576))

    def test_build_ffmpeg_command_variants(self) -> None:
        cmd_mp4 = build_ffmpeg_command(
            Path("in.mp4"),
            Path("out.mp4"),
            target_width=2160,
            target_height=3840,
            has_audio=True,
            preset="faster",
            crf=18,
            use_cas=True,
        )
        vf = cmd_mp4[cmd_mp4.index("-vf") + 1]
        self.assertIn("hqdn3d", vf)
        self.assertIn("scale=2160:3840:flags=lanczos", vf)
        self.assertIn("cas=strength=0.35", vf)
        self.assertIn("libx264", cmd_mp4)
        self.assertIn("+faststart", cmd_mp4)
        self.assertIn("aac", cmd_mp4)

        cmd_webm = build_ffmpeg_command(
            Path("in.webm"),
            Path("out.webm"),
            target_width=3840,
            target_height=2160,
            has_audio=False,
            use_cas=False,
        )
        vf_webm = cmd_webm[cmd_webm.index("-vf") + 1]
        self.assertIn("unsharp=", vf_webm)
        self.assertIn("libvpx-vp9", cmd_webm)
        self.assertIn("-an", cmd_webm)

    def test_publish_at_override_precedence(self) -> None:
        settings = Settings(default_privacy_status="public")
        meta = build_video_metadata(
            "demo.mp4",
            settings,
            sidecar={"publishAt": "2026-12-25T10:30:00+05:30"},
            publish_at_override="2026-12-28T18:00:00+05:30",
        )
        self.assertEqual(meta.privacy_status, "private")
        self.assertEqual(meta.publish_at, "2026-12-28T12:30:00Z")

    def test_upscale_env_overrides(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cfg_dir = root / "config"
            cfg_dir.mkdir()
            (cfg_dir / "settings.json").write_text("{}", encoding="utf-8")
            settings = load_settings(
                repo_root=root,
                env={
                    "UPSCALE_4K": "false",
                    "UPSCALE_PRESET": "medium",
                    "UPSCALE_CRF": "20",
                    "DRIVE_REPLACE_ORIGINAL": "false",
                },
            )
            self.assertFalse(settings.upscale_4k)
            self.assertEqual(settings.upscale_preset, "medium")
            self.assertEqual(settings.upscale_crf, 20)
            self.assertFalse(settings.drive_replace_original)


class TestDriveReplaceAndPipeline(unittest.TestCase):
    def test_upload_drive_file_verifies_size_and_retries(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            local_video = Path(tmp) / "clip_4k.mp4"
            local_video.write_bytes(b"1234567890")

            mock_req = MagicMock()
            mock_req.next_chunk.side_effect = [
                OSError("transient blip"),
                (None, {"id": "new4k123", "name": "clip_4k.mp4", "size": "10"}),
            ]
            mock_drive = MagicMock()
            mock_drive.files().create.return_value = mock_req

            sleeps: list[float] = []
            uploaded = upload_drive_file(
                mock_drive,
                local_video,
                folder_id="folder-1",
                name="clip_4k.mp4",
                sleep_fn=sleeps.append,
            )
            self.assertEqual(uploaded["id"], "new4k123")
            self.assertEqual(len(sleeps), 1)

    def test_replace_drive_video_uploads_before_trashing(self) -> None:
        events: list[str] = []
        with tempfile.TemporaryDirectory() as tmp:
            local_4k = Path(tmp) / "short.mp4"
            local_4k.write_bytes(b"4k-bytes")

            mock_drive = MagicMock()

            def fake_upload(*args, **kwargs):
                events.append(f"upload:{kwargs['name']}")
                return {"id": "new-4k-id", "name": kwargs["name"], "size": "8"}

            def fake_trash(service, file_id):
                events.append(f"trash:{file_id}")

            with patch("src.drive_source.upload_drive_file", side_effect=fake_upload), patch(
                "src.drive_source.trash_drive_file", side_effect=fake_trash
            ):
                res = replace_drive_video_with_4k(
                    mock_drive,
                    folder_id="pending-folder",
                    old_file_id="old-low-id",
                    name="short.mp4",
                    local_4k_path=local_4k,
                )

            self.assertEqual(events, ["upload:short.mp4", "trash:old-low-id"])
            self.assertTrue(res["old_file_trashed"])
            self.assertEqual(res["id"], "new-4k-id")

    def test_replace_drive_video_keeps_old_file_when_upload_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            local_4k = Path(tmp) / "short.mp4"
            local_4k.write_bytes(b"4k-bytes")

            with patch("src.drive_source.upload_drive_file", side_effect=RuntimeError("upload failed")), patch(
                "src.drive_source.trash_drive_file"
            ) as mock_trash:
                with self.assertRaises(RuntimeError):
                    replace_drive_video_with_4k(
                        MagicMock(),
                        folder_id="pending-folder",
                        old_file_id="old-low-id",
                        name="short.mp4",
                        local_4k_path=local_4k,
                    )
                mock_trash.assert_not_called()

    def test_replace_drive_video_tolerates_trash_failure(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            local_4k = Path(tmp) / "short.mp4"
            local_4k.write_bytes(b"4k-bytes")

            with patch(
                "src.drive_source.upload_drive_file",
                return_value={"id": "new-4k-id", "name": "short.mp4", "size": "8"},
            ), patch("src.drive_source.trash_drive_file", side_effect=RuntimeError("perm denied")):
                res = replace_drive_video_with_4k(
                    MagicMock(),
                    folder_id="pending-folder",
                    old_file_id="old-low-id",
                    name="short.mp4",
                    local_4k_path=local_4k,
                )
            self.assertFalse(res["old_file_trashed"])
            self.assertEqual(res["id"], "new-4k-id")

    def test_state_tracks_original_and_new_source_id(self) -> None:
        state = UploadState(Path("/tmp/unused.json"))
        state.record(
            source="drive",
            source_id="gdrive:new4k",
            original_source_id="gdrive:oldlow",
            filename="short.mp4",
            sha256_hex="abc",
            youtube_video_id="yt1",
            title="Short",
            privacy_status="private",
            upscaled_4k=True,
            source_resolution="720x1280",
            output_resolution="2160x3840",
        )
        self.assertTrue(state.has_source_id("gdrive:new4k"))
        self.assertTrue(state.has_source_id("gdrive:oldlow"))

    def test_main_drive_pipeline_upscales_replaces_schedules_and_moves_new_id(self) -> None:
        events: list[str] = []
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            settings = Settings(
                source_mode="drive",
                gdrive_folder_id="pending-dir",
                gdrive_posted_folder_id="posted-dir",
                upscale_4k=True,
                drive_replace_original=True,
                repo_root=root,
            )
            item = DriveVideoItem(
                file_id="old-1",
                name="quedoc_short.mp4",
                mime_type="video/mp4",
                created_time="2026-12-26T00:00:00Z",
                size_bytes=1024,
            )

            def fake_download(drive, file_id, dest_path):
                dest_path.parent.mkdir(parents=True, exist_ok=True)
                dest_path.write_bytes(b"low-quality-bytes")
                events.append(f"download:{file_id}")
                return dest_path

            def fake_upscale(in_path, out_path, **kwargs):
                out_path.parent.mkdir(parents=True, exist_ok=True)
                out_path.write_bytes(b"4k-quality-bytes")
                events.append(f"upscale:{in_path.name}")
                return UpscaleResult(
                    output_path=out_path,
                    upscaled=True,
                    source_width=720,
                    source_height=1280,
                    output_width=2160,
                    output_height=3840,
                )

            def fake_replace(drive, *, folder_id, old_file_id, name, local_4k_path, mime_type=None):
                events.append(f"replace:{old_file_id}->{name}")
                return {"id": "new-4k-1", "name": name}

            def fake_yt_upload(yt, video_path, metadata):
                events.append(f"yt_upload:{video_path.read_bytes().decode()}:{metadata.privacy_status}:{metadata.publish_at}")
                return "ytVideo4K"

            def fake_move(drive, file_id, from_id, to_id):
                events.append(f"move:{file_id}:{from_id}->{to_id}")

            args = build_parser().parse_args(
                ["--source", "drive", "--publish-at", "2026-12-28T10:00:00+05:30"]
            )
            with patch("src.main.load_settings", return_value=settings), patch(
                "src.main.get_oauth_credentials", return_value=MagicMock()
            ), patch("src.main.build_youtube_client", return_value=MagicMock()), patch(
                "src.main.build_drive_client", return_value=MagicMock()
            ), patch("src.main.select_pending_drive_videos", return_value=[item]), patch(
                "src.main.download_drive_file", side_effect=fake_download
            ), patch("src.main.upscale_video_to_4k", side_effect=fake_upscale), patch(
                "src.main.replace_drive_video_with_4k", side_effect=fake_replace
            ), patch("src.main.upload_video_resumable", side_effect=fake_yt_upload), patch(
                "src.main.move_drive_file", side_effect=fake_move
            ):
                rc = run(args)

            self.assertEqual(rc, 0)
            self.assertEqual(
                events,
                [
                    "download:old-1",
                    "upscale:quedoc_short.mp4",
                    "replace:old-1->quedoc_short.mp4",
                    "yt_upload:4k-quality-bytes:private:2026-12-28T04:30:00Z",
                    "move:new-4k-1:pending-dir->posted-dir",
                ],
            )
            saved = UploadState.load(settings.state_path)
            self.assertEqual(len(saved.uploads), 1)
            self.assertEqual(saved.uploads[0]["source_id"], "gdrive:new-4k-1")
            self.assertEqual(saved.uploads[0]["original_source_id"], "gdrive:old-1")
            self.assertTrue(saved.uploads[0]["upscaled_4k"])
            self.assertEqual(saved.uploads[0]["output_resolution"], "2160x3840")

    def test_main_drive_dry_run_never_replaces_or_uploads(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            settings = Settings(
                source_mode="drive",
                gdrive_folder_id="pending-dir",
                upscale_4k=True,
                drive_replace_original=True,
                repo_root=root,
            )
            item = DriveVideoItem(
                file_id="old-1",
                name="demo.mp4",
                mime_type="video/mp4",
                created_time="2026-12-26T00:00:00Z",
                size_bytes=1024,
            )

            def fake_download(drive, file_id, dest_path):
                dest_path.parent.mkdir(parents=True, exist_ok=True)
                dest_path.write_bytes(b"low-quality-bytes")
                return dest_path

            args = build_parser().parse_args(["--source", "drive", "--dry-run"])
            with patch("src.main.load_settings", return_value=settings), patch(
                "src.main.get_oauth_credentials", return_value=MagicMock()
            ), patch("src.main.build_drive_client", return_value=MagicMock()), patch(
                "src.main.select_pending_drive_videos", return_value=[item]
            ), patch("src.main.download_drive_file", side_effect=fake_download), patch(
                "src.main.upscale_video_to_4k"
            ) as mock_upscale, patch("src.main.replace_drive_video_with_4k") as mock_replace, patch(
                "src.main.upload_video_resumable"
            ) as mock_yt:
                rc = run(args)

            self.assertEqual(rc, 0)
            mock_upscale.assert_not_called()
            mock_replace.assert_not_called()
            mock_yt.assert_not_called()


class TestChannelSyncAndMultiChannel(unittest.TestCase):
    def _make_fake_yt(self, mine_items=None, id_items=None):
        yt = MagicMock()

        def list_side_effect(**kwargs):
            req = MagicMock()
            if kwargs.get("mine"):
                req.execute.return_value = {"items": list(mine_items or [])}
            elif kwargs.get("id"):
                wanted = set(str(kwargs["id"]).split(","))
                items = [it for it in (id_items or []) if it.get("id") in wanted]
                req.execute.return_value = {"items": items}
            else:
                req.execute.return_value = {"items": []}
            return req

        yt.channels().list.side_effect = list_side_effect
        return yt

    def test_sync_prunes_channel_when_gmail_has_no_channel(self) -> None:
        from src.channel_sync import load_channels_config, sync_channels

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cfg = root / "config"
            cfg.mkdir()
            (cfg / "channels.json").write_text(
                json.dumps({
                    "version": 1,
                    "activeChannelId": "UC_DEL_1",
                    "channels": [
                        {"id": "UC_DEL_1", "name": "Deleted Ch", "refreshTokenSecret": "YT_REFRESH_TOKEN"},
                        {"id": "UC_LIVE_2", "name": "Live Ch", "refreshTokenSecret": "YT_REFRESH_TOKEN_2"},
                    ],
                }),
                encoding="utf-8",
            )
            env = {
                "YT_CLIENT_ID": "cid",
                "YT_CLIENT_SECRET": "csec",
                "YT_REFRESH_TOKEN": "tok1",
                "YT_REFRESH_TOKEN_2": "tok2",
            }
            live_item = {
                "id": "UC_LIVE_2",
                "snippet": {"title": "Live Ch Updated", "customUrl": "@live2"},
                "statistics": {"subscriberCount": "100", "videoCount": "5", "viewCount": "500"},
            }
            clients = {
                "tok1": self._make_fake_yt(mine_items=[], id_items=[live_item]),
                "tok2": self._make_fake_yt(mine_items=[live_item], id_items=[live_item]),
            }
            report = sync_channels(
                root,
                env=env,
                credentials_factory=lambda **kw: env[kw["refresh_token_key"]],
                youtube_client_factory=lambda tok: clients[tok],
                now_iso="2026-12-30T00:00:00Z",
            )
            self.assertTrue(report.changed)
            self.assertEqual([r["id"] for r in report.removed], ["UC_DEL_1"])
            self.assertEqual(report.active_channel_id, "UC_LIVE_2")
            saved = load_channels_config(cfg / "channels.json")
            self.assertEqual([c["id"] for c in saved["channels"]], ["UC_LIVE_2"])
            self.assertEqual(saved["channels"][0]["name"], "Live Ch Updated")

    def test_sync_discovers_new_channel_and_prunes_missing_public_channel(self) -> None:
        from src.channel_sync import load_channels_config, sync_channels

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cfg = root / "config"
            cfg.mkdir()
            (cfg / "channels.json").write_text(
                json.dumps({
                    "version": 1,
                    "activeChannelId": "UC_GONE",
                    "channels": [
                        {"id": "UC_GONE", "name": "Old Deleted", "refreshTokenSecret": "YT_REFRESH_TOKEN_4"},
                    ],
                }),
                encoding="utf-8",
            )
            env = {
                "YT_CLIENT_ID": "cid",
                "YT_CLIENT_SECRET": "csec",
                "YT_REFRESH_TOKEN_3": "tok3",
            }
            new_item = {
                "id": "UC_NEW_3",
                "snippet": {"title": "Brand New Channel", "customUrl": "@brandnew"},
                "statistics": {"subscriberCount": "12", "videoCount": "1", "viewCount": "90"},
            }
            report = sync_channels(
                root,
                env=env,
                credentials_factory=lambda **kw: env[kw["refresh_token_key"]],
                youtube_client_factory=lambda tok: self._make_fake_yt(mine_items=[new_item], id_items=[new_item]),
                now_iso="2026-12-30T00:00:00Z",
            )
            self.assertEqual([a["id"] for a in report.added], ["UC_NEW_3"])
            self.assertEqual([r["id"] for r in report.removed], ["UC_GONE"])
            saved = load_channels_config(cfg / "channels.json")
            self.assertEqual([c["id"] for c in saved["channels"]], ["UC_NEW_3"])
            self.assertEqual(saved["channels"][0]["refreshTokenSecret"], "YT_REFRESH_TOKEN_3")
            self.assertEqual(saved["activeChannelId"], "UC_NEW_3")

    def test_sync_revoked_token_marks_or_prunes(self) -> None:
        from src.channel_sync import load_channels_config, sync_channels

        class FakeRefreshError(Exception):
            pass

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cfg = root / "config"
            cfg.mkdir()
            (cfg / "channels.json").write_text(
                json.dumps({
                    "version": 1,
                    "activeChannelId": "UC_REV",
                    "channels": [
                        {"id": "UC_REV", "name": "Revoked", "refreshTokenSecret": "YT_REFRESH_TOKEN"},
                    ],
                }),
                encoding="utf-8",
            )
            env = {"YT_CLIENT_ID": "cid", "YT_CLIENT_SECRET": "csec", "YT_REFRESH_TOKEN": "tok"}

            def fail_refresh(**kw):
                raise FakeRefreshError("invalid_grant: Token has been expired or revoked.")

            report_keep = sync_channels(
                root,
                env=env,
                prune_revoked=False,
                credentials_factory=fail_refresh,
                now_iso="2026-12-30T00:00:00Z",
            )
            self.assertEqual(len(report_keep.removed), 0)
            self.assertEqual(len(report_keep.revoked), 1)
            self.assertEqual(
                load_channels_config(cfg / "channels.json")["channels"][0]["authStatus"],
                "revoked",
            )

            report_prune = sync_channels(
                root,
                env=env,
                prune_revoked=True,
                credentials_factory=fail_refresh,
                now_iso="2026-12-30T00:00:00Z",
            )
            self.assertEqual([r["id"] for r in report_prune.removed], ["UC_REV"])
            self.assertEqual(load_channels_config(cfg / "channels.json")["channels"], [])

    def test_sync_never_prunes_on_transient_error(self) -> None:
        from src.channel_sync import load_channels_config, sync_channels

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cfg = root / "config"
            cfg.mkdir()
            (cfg / "channels.json").write_text(
                json.dumps({
                    "version": 1,
                    "activeChannelId": "UC_OK",
                    "channels": [{"id": "UC_OK", "name": "Healthy", "refreshTokenSecret": "YT_REFRESH_TOKEN"}],
                }),
                encoding="utf-8",
            )
            env = {"YT_CLIENT_ID": "cid", "YT_CLIENT_SECRET": "csec", "YT_REFRESH_TOKEN": "tok"}
            report = sync_channels(
                root,
                env=env,
                prune_revoked=True,
                credentials_factory=lambda **kw: (_ for _ in ()).throw(ConnectionError("timeout")),
            )
            self.assertEqual(report.removed, [])
            self.assertEqual(len(report.errors), 1)
            self.assertEqual(len(load_channels_config(cfg / "channels.json")["channels"]), 1)

    def test_secondary_channel_does_not_fallback_to_slot1_drive_folder(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cfg = root / "config"
            cfg.mkdir()
            (cfg / "settings.json").write_text(json.dumps({"source_mode": "drive"}), encoding="utf-8")
            (cfg / "channels.json").write_text(
                json.dumps({
                    "version": 1,
                    "activeChannelId": "UC_TWO",
                    "channels": [
                        {"id": "UC_ONE", "name": "One", "refreshTokenSecret": "YT_REFRESH_TOKEN"},
                        {"id": "UC_TWO", "name": "Two", "refreshTokenSecret": "YT_REFRESH_TOKEN_2"},
                    ],
                }),
                encoding="utf-8",
            )
            settings = load_settings(repo_root=root, env={"GDRIVE_FOLDER_ID": "slot1-folder"})
            self.assertEqual(settings.gdrive_folder_id, "")

            # Setting non-secret driveFolderId directly in channels.json works!
            (cfg / "channels.json").write_text(
                json.dumps({
                    "version": 1,
                    "activeChannelId": "UC_TWO",
                    "channels": [
                        {"id": "UC_TWO", "name": "Two", "refreshTokenSecret": "YT_REFRESH_TOKEN_2", "driveFolderId": "custom-drive-2"},
                    ],
                }),
                encoding="utf-8",
            )
            settings2 = load_settings(repo_root=root, env={"GDRIVE_FOLDER_ID": "slot1-folder"})
            self.assertEqual(settings2.gdrive_folder_id, "custom-drive-2")

    def test_uploads_on_date_filters_by_workspace_id(self) -> None:
        state = UploadState(
            Path("/tmp/unused.json"),
            uploads=[
                {"workspace_id": "UC_A", "uploaded_at_utc": "2026-12-29T05:00:00Z"},
                {"workspace_id": "UC_B", "uploaded_at_utc": "2026-12-29T06:00:00Z"},
            ],
        )
        now = datetime(2026, 12, 29, 8, 0, tzinfo=timezone.utc)
        self.assertEqual(state.uploads_on_date("Asia/Kolkata", now_utc=now), 2)
        self.assertEqual(state.uploads_on_date("Asia/Kolkata", now_utc=now, workspace_id="UC_A"), 1)
        self.assertEqual(state.uploads_on_date("Asia/Kolkata", now_utc=now, workspace_id="UC_C"), 0)

    def test_sync_purges_deleted_and_orphaned_channel_uploads(self) -> None:
        from src.channel_sync import sync_channels

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cfg = root / "config"
            st = root / "state"
            cfg.mkdir()
            st.mkdir()
            (cfg / "channels.json").write_text(
                json.dumps({
                    "version": 1,
                    "activeChannelId": "UC_DEL_1",
                    "channels": [
                        {"id": "UC_DEL_1", "name": "Deleted Ch", "refreshTokenSecret": "YT_REFRESH_TOKEN"},
                        {"id": "UC_LIVE_2", "name": "Live Ch", "refreshTokenSecret": "YT_REFRESH_TOKEN_2"},
                    ],
                }),
                encoding="utf-8",
            )
            (st / "uploaded.json").write_text(
                json.dumps({
                    "version": 1,
                    "uploads": [
                        {"workspace_id": "UC_DEL_1", "youtube_video_id": "delVid1", "title": "Gone 1"},
                        {"workspace_id": "UC_ORPHAN_9", "youtube_video_id": "orpVid9", "title": "Orphan 9"},
                        {"workspace_id": "UC_LIVE_2", "youtube_video_id": "liveVid2", "title": "Keep Me"},
                    ],
                }),
                encoding="utf-8",
            )
            env = {
                "YT_CLIENT_ID": "cid",
                "YT_CLIENT_SECRET": "csec",
                "YT_REFRESH_TOKEN": "tok1",
                "YT_REFRESH_TOKEN_2": "tok2",
            }
            live_item = {
                "id": "UC_LIVE_2",
                "snippet": {"title": "Live Ch", "customUrl": "@live2"},
                "statistics": {"subscriberCount": "10", "videoCount": "1", "viewCount": "50"},
            }
            clients = {
                "tok1": self._make_fake_yt(mine_items=[], id_items=[live_item]),
                "tok2": self._make_fake_yt(mine_items=[live_item], id_items=[live_item]),
            }
            report = sync_channels(
                root,
                env=env,
                credentials_factory=lambda **kw: env[kw["refresh_token_key"]],
                youtube_client_factory=lambda tok: clients[tok],
                now_iso="2026-12-30T00:00:00Z",
            )
            self.assertEqual([r["id"] for r in report.removed], ["UC_DEL_1"])
            self.assertEqual(report.purged_uploads, 2)
            remaining = json.loads((st / "uploaded.json").read_text(encoding="utf-8"))["uploads"]
            self.assertEqual([u["youtube_video_id"] for u in remaining], ["liveVid2"])


if __name__ == "__main__":
    unittest.main()
