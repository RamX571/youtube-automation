"""Configuration loading and validation for daily YouTube automation."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

ALLOWED_PRIVACY = {"public", "unlisted", "private"}
ALLOWED_SOURCES = {"auto", "drive", "local", "url"}
VIDEO_EXTENSIONS = {".mp4", ".mov", ".webm", ".mkv", ".m4v"}
THUMBNAIL_EXTENSIONS = {".jpg", ".jpeg", ".png"}


def _parse_int(value: str | int | None, default: int, minimum: int = 0) -> int:
    if value is None or str(value).strip() == "":
        return default
    parsed = int(str(value).strip())
    if parsed < minimum:
        raise ValueError(f"Expected integer >= {minimum}, got {parsed}")
    return parsed


def _parse_bool(value: Any, default: bool = False) -> bool:
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    text = str(value).strip().lower()
    if text in {"1", "true", "yes", "y", "on"}:
        return True
    if text in {"0", "false", "no", "n", "off"}:
        return False
    return default


@dataclass
class Settings:
    """Resolved runtime configuration combining settings.json, workspaces.json, and env vars."""

    timezone: str = "Asia/Kolkata"
    daily_limit: int = 0
    max_uploads_per_run: int = 0
    source_mode: str = "auto"
    default_privacy_status: str = "private"
    default_category_id: str = "22"
    default_language: str = "hi"
    default_made_for_kids: bool = False
    default_contains_synthetic_media: bool | None = None
    default_tags: list[str] = field(default_factory=list)
    description_footer: str = ""
    auto_append_shorts_hashtag: bool = False
    wait_for_processing_seconds: int = 90
    move_local_posted_files: bool = True
    upscale_4k: bool = True
    upscale_preset: str = "faster"
    upscale_crf: int = 18
    drive_replace_original: bool = True

    gdrive_folder_id: str = ""
    gdrive_posted_folder_id: str = ""

    # Multi-workspace / multi-channel support
    workspace_id: str = "ws-default"
    channel_name: str = ""
    client_id_secret: str = "YT_CLIENT_ID"
    client_secret_secret: str = "YT_CLIENT_SECRET"
    refresh_token_secret: str = "YT_REFRESH_TOKEN"
    gdrive_folder_secret: str = "GDRIVE_FOLDER_ID"
    gdrive_posted_folder_secret: str = "GDRIVE_POSTED_FOLDER_ID"

    repo_root: Path = field(default_factory=lambda: Path.cwd())

    @property
    def state_path(self) -> Path:
        return self.repo_root / "state" / "uploaded.json"

    @property
    def queue_pending_dir(self) -> Path:
        return self.repo_root / "queue" / "pending"

    @property
    def queue_posted_dir(self) -> Path:
        return self.repo_root / "queue" / "posted"

    @property
    def is_unlimited_daily(self) -> bool:
        return self.daily_limit == 0

    def resolve_source_mode(self, override: str | None = None, video_url: str | None = None) -> str:
        if video_url:
            return "url"
        mode = (override or self.source_mode or "auto").strip().lower()
        if mode not in ALLOWED_SOURCES:
            raise ValueError(f"Invalid source mode '{mode}'. Choose from: {sorted(ALLOWED_SOURCES)}")
        if mode == "auto":
            return "drive" if self.gdrive_folder_id else "local"
        return mode


def load_active_workspace(
    repo_root: Path,
    workspace_id: str | None = None,
) -> dict[str, Any] | None:
    """Load active channel from config/channels.json or workspace from config/workspaces.json."""
    target_id = (workspace_id or "").strip()

    channels_file = repo_root / "config" / "channels.json"
    if channels_file.exists():
        try:
            ch_data = json.loads(channels_file.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            ch_data = None
        channels = ch_data.get("channels") if isinstance(ch_data, dict) else None
        if isinstance(channels, list) and channels:
            chosen_id = target_id or str(ch_data.get("activeChannelId") or "").strip()
            selected = None
            if chosen_id:
                for ch in channels:
                    if isinstance(ch, dict) and ch.get("id") == chosen_id:
                        selected = ch
                        break
            if selected is None and isinstance(channels[0], dict):
                selected = channels[0]
            if selected is not None:
                refresh_secret = str(selected.get("refreshTokenSecret") or "YT_REFRESH_TOKEN").strip()
                suffix = refresh_secret.removeprefix("YT_REFRESH_TOKEN") if refresh_secret.startswith("YT_REFRESH_TOKEN") else ""
                return {
                    "id": str(selected.get("id") or "ch-default"),
                    "youtube": {
                        "channelName": str(selected.get("name") or ""),
                        "channelId": str(selected.get("id") or ""),
                        "privacyStatus": str(selected.get("privacy") or ""),
                        "refreshTokenSecret": refresh_secret,
                    },
                    "drive": {
                        "pendingFolderId": str(selected.get("driveFolderId") or "").strip(),
                        "postedFolderId": str(selected.get("postedFolderId") or "").strip(),
                        "pendingFolderSecret": f"GDRIVE_FOLDER_ID{suffix}",
                        "postedFolderSecret": f"GDRIVE_POSTED_FOLDER_ID{suffix}",
                    },
                    "schedule": {},
                }

    ws_file = repo_root / "config" / "workspaces.json"
    if not ws_file.exists():
        return None
    try:
        data = json.loads(ws_file.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return None
    workspaces = data.get("workspaces") or []
    if not isinstance(workspaces, list) or not workspaces:
        return None
    ws_target_id = target_id or str(data.get("activeWorkspaceId") or "").strip()
    if ws_target_id:
        for ws in workspaces:
            if isinstance(ws, dict) and ws.get("id") == ws_target_id:
                return ws
    return workspaces[0] if isinstance(workspaces[0], dict) else None


def list_configured_channels(repo_root: Path) -> list[dict[str, Any]]:
    """Return ordered list of all configured channels (or workspaces fallback)."""
    channels_file = repo_root / "config" / "channels.json"
    if channels_file.exists():
        try:
            ch_data = json.loads(channels_file.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            ch_data = None
        if isinstance(ch_data, dict) and isinstance(ch_data.get("channels"), list):
            return [
                c for c in ch_data["channels"] if isinstance(c, dict) and str(c.get("id") or "").strip()
            ]

    ws_file = repo_root / "config" / "workspaces.json"
    if not ws_file.exists():
        return []
    try:
        data = json.loads(ws_file.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return []
    workspaces = data.get("workspaces") or []
    if not isinstance(workspaces, list):
        return []
    result: list[dict[str, Any]] = []
    for ws in workspaces:
        if not isinstance(ws, dict) or not str(ws.get("id") or "").strip():
            continue
        ws_yt = ws.get("youtube") or {}
        result.append({
            "id": str(ws["id"]).strip(),
            "name": str(ws_yt.get("channelName") or ws.get("name") or ws["id"]).strip(),
            "refreshTokenSecret": str(ws_yt.get("refreshTokenSecret") or "YT_REFRESH_TOKEN").strip(),
        })
    return result


def load_settings(
    config_path: Path | None = None,
    repo_root: Path | None = None,
    env: dict[str, str] | None = None,
    workspace_id: str | None = None,
) -> Settings:
    """Load settings from JSON config file, active workspace, and environment variable overrides."""
    environ = os.environ if env is None else env
    root = repo_root or Path(__file__).resolve().parent.parent
    cfg_file = config_path or (root / "config" / "settings.json")

    raw: dict[str, Any] = {}
    if cfg_file.exists():
        raw = json.loads(cfg_file.read_text(encoding="utf-8"))

    ws = load_active_workspace(root, workspace_id or environ.get("WORKSPACE_ID"))
    ws_yt = (ws or {}).get("youtube") or {}
    ws_drive = (ws or {}).get("drive") or {}
    ws_sched = (ws or {}).get("schedule") or {}

    privacy = str(
        environ.get("YT_PRIVACY_STATUS")
        or ws_yt.get("privacyStatus")
        or raw.get("default_privacy_status")
        or "private"
    ).strip().lower()
    if privacy not in ALLOWED_PRIVACY:
        raise ValueError(
            f"Invalid privacy status '{privacy}'. Must be one of: {sorted(ALLOWED_PRIVACY)}"
        )

    source_mode = str(
        environ.get("SOURCE_MODE")
        or ws_sched.get("sourceMode")
        or raw.get("source_mode")
        or "auto"
    ).strip().lower()
    if source_mode not in ALLOWED_SOURCES:
        raise ValueError(
            f"Invalid source_mode '{source_mode}'. Must be one of: {sorted(ALLOWED_SOURCES)}"
        )

    synthetic_raw = raw.get("default_contains_synthetic_media")
    env_synthetic = environ.get("YT_CONTAINS_SYNTHETIC_MEDIA", "").strip()
    if env_synthetic:
        contains_synthetic: bool | None = _parse_bool(env_synthetic)
    elif synthetic_raw is None:
        contains_synthetic = None
    else:
        contains_synthetic = _parse_bool(synthetic_raw)

    default_tags_raw = raw.get("default_tags") or []
    default_tags = [str(tag).strip() for tag in default_tags_raw if str(tag).strip()]

    client_id_secret = str(ws_yt.get("clientIdSecret") or "YT_CLIENT_ID").strip()
    client_secret_secret = str(ws_yt.get("clientSecretSecret") or "YT_CLIENT_SECRET").strip()
    refresh_token_secret = str(ws_yt.get("refreshTokenSecret") or "YT_REFRESH_TOKEN").strip()
    gdrive_folder_secret = str(ws_drive.get("pendingFolderSecret") or "GDRIVE_FOLDER_ID").strip()
    gdrive_posted_folder_secret = str(
        ws_drive.get("postedFolderSecret") or "GDRIVE_POSTED_FOLDER_ID"
    ).strip()

    gdrive_folder_id = str(
        environ.get(gdrive_folder_secret)
        or ws_drive.get("pendingFolderId")
        or (environ.get("GDRIVE_FOLDER_ID") if gdrive_folder_secret == "GDRIVE_FOLDER_ID" else "")
        or ""
    ).strip()
    gdrive_posted_folder_id = str(
        environ.get(gdrive_posted_folder_secret)
        or ws_drive.get("postedFolderId")
        or (environ.get("GDRIVE_POSTED_FOLDER_ID") if gdrive_posted_folder_secret == "GDRIVE_POSTED_FOLDER_ID" else "")
        or ""
    ).strip()

    raw_daily_default = ws_sched.get("dailyLimit")
    if raw_daily_default is None:
        raw_daily_default = raw.get("daily_limit", 0)

    upscale_preset = str(
        environ.get("UPSCALE_PRESET") or raw.get("upscale_preset") or "faster"
    ).strip().lower()
    upscale_crf = _parse_int(environ.get("UPSCALE_CRF"), int(raw.get("upscale_crf", 18)), 0)
    if upscale_crf > 51:
        raise ValueError(f"Expected UPSCALE_CRF <= 51, got {upscale_crf}")

    return Settings(
        timezone=str(
            environ.get("TIMEZONE")
            or ws_sched.get("timezone")
            or raw.get("timezone")
            or "Asia/Kolkata"
        ).strip(),
        daily_limit=_parse_int(environ.get("DAILY_LIMIT"), int(raw_daily_default), 0),
        max_uploads_per_run=_parse_int(
            environ.get("MAX_UPLOADS_PER_RUN"), int(raw.get("max_uploads_per_run", 0)), 0
        ),
        source_mode=source_mode,
        default_privacy_status=privacy,
        default_category_id=str(
            environ.get("YT_CATEGORY_ID")
            or ws_yt.get("categoryId")
            or raw.get("default_category_id")
            or "22"
        ).strip(),
        default_language=str(
            ws_yt.get("defaultLanguage") or raw.get("default_language") or "hi"
        ).strip(),
        default_made_for_kids=_parse_bool(raw.get("default_made_for_kids"), False),
        default_contains_synthetic_media=contains_synthetic,
        default_tags=default_tags,
        description_footer=str(raw.get("description_footer") or ""),
        auto_append_shorts_hashtag=_parse_bool(raw.get("auto_append_shorts_hashtag"), False),
        wait_for_processing_seconds=_parse_int(
            None, int(raw.get("wait_for_processing_seconds", 90)), 0
        ),
        move_local_posted_files=_parse_bool(raw.get("move_local_posted_files"), True),
        upscale_4k=_parse_bool(environ.get("UPSCALE_4K"), _parse_bool(raw.get("upscale_4k"), True)),
        upscale_preset=upscale_preset,
        upscale_crf=upscale_crf,
        drive_replace_original=_parse_bool(
            environ.get("DRIVE_REPLACE_ORIGINAL"),
            _parse_bool(raw.get("drive_replace_original"), True),
        ),
        gdrive_folder_id=gdrive_folder_id,
        gdrive_posted_folder_id=gdrive_posted_folder_id,
        workspace_id=str((ws or {}).get("id") or "ws-default"),
        channel_name=str(ws_yt.get("channelName") or ""),
        client_id_secret=client_id_secret,
        client_secret_secret=client_secret_secret,
        refresh_token_secret=refresh_token_secret,
        gdrive_folder_secret=gdrive_folder_secret,
        gdrive_posted_folder_secret=gdrive_posted_folder_secret,
        repo_root=root,
    )
