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
    """Resolved runtime configuration combining settings.json and env vars."""

    timezone: str = "Asia/Kolkata"
    daily_limit: int = 1
    max_uploads_per_run: int = 1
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

    gdrive_folder_id: str = ""
    gdrive_posted_folder_id: str = ""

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

    def resolve_source_mode(self, override: str | None = None, video_url: str | None = None) -> str:
        if video_url:
            return "url"
        mode = (override or self.source_mode or "auto").strip().lower()
        if mode not in ALLOWED_SOURCES:
            raise ValueError(f"Invalid source mode '{mode}'. Choose from: {sorted(ALLOWED_SOURCES)}")
        if mode == "auto":
            return "drive" if self.gdrive_folder_id else "local"
        return mode


def load_settings(
    config_path: Path | None = None,
    repo_root: Path | None = None,
    env: dict[str, str] | None = None,
) -> Settings:
    """Load settings from JSON config file and apply environment variable overrides."""
    environ = os.environ if env is None else env
    root = repo_root or Path(__file__).resolve().parent.parent
    cfg_file = config_path or (root / "config" / "settings.json")

    raw: dict[str, Any] = {}
    if cfg_file.exists():
        raw = json.loads(cfg_file.read_text(encoding="utf-8"))

    privacy = str(
        environ.get("YT_PRIVACY_STATUS") or raw.get("default_privacy_status") or "private"
    ).strip().lower()
    if privacy not in ALLOWED_PRIVACY:
        raise ValueError(
            f"Invalid privacy status '{privacy}'. Must be one of: {sorted(ALLOWED_PRIVACY)}"
        )

    source_mode = str(
        environ.get("SOURCE_MODE") or raw.get("source_mode") or "auto"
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

    return Settings(
        timezone=str(environ.get("TIMEZONE") or raw.get("timezone") or "Asia/Kolkata").strip(),
        daily_limit=_parse_int(environ.get("DAILY_LIMIT"), int(raw.get("daily_limit", 1)), 1),
        max_uploads_per_run=_parse_int(
            environ.get("MAX_UPLOADS_PER_RUN"), int(raw.get("max_uploads_per_run", 1)), 1
        ),
        source_mode=source_mode,
        default_privacy_status=privacy,
        default_category_id=str(
            environ.get("YT_CATEGORY_ID") or raw.get("default_category_id") or "22"
        ).strip(),
        default_language=str(raw.get("default_language") or "hi").strip(),
        default_made_for_kids=_parse_bool(raw.get("default_made_for_kids"), False),
        default_contains_synthetic_media=contains_synthetic,
        default_tags=default_tags,
        description_footer=str(raw.get("description_footer") or ""),
        auto_append_shorts_hashtag=_parse_bool(raw.get("auto_append_shorts_hashtag"), False),
        wait_for_processing_seconds=_parse_int(
            None, int(raw.get("wait_for_processing_seconds", 90)), 0
        ),
        move_local_posted_files=_parse_bool(raw.get("move_local_posted_files"), True),
        gdrive_folder_id=str(environ.get("GDRIVE_FOLDER_ID") or "").strip(),
        gdrive_posted_folder_id=str(environ.get("GDRIVE_POSTED_FOLDER_ID") or "").strip(),
        repo_root=root,
    )
