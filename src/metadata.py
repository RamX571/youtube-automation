"""Video metadata cleaning, sidecar JSON loading, and YouTube API payload builder."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .config import ALLOWED_PRIVACY, Settings

MAX_TITLE_CHARS = 100
MAX_DESCRIPTION_BYTES = 5000
MAX_TAGS_TOTAL_CHARS = 500


def strip_forbidden_chars(text: str) -> str:
    """Remove angle brackets prohibited by YouTube Data API metadata validation."""
    return text.replace("<", "").replace(">", "")


def filename_to_title(filename: str) -> str:
    """Convert a video filename into a clean, readable YouTube title."""
    stem = Path(filename).stem
    # Strip optional leading numeric/date ordering prefix like "2026-12-22_" or "01_"
    stem = re.sub(r"^\d{4}-\d{2}-\d{2}[\s_-]+", "", stem)
    stem = re.sub(r"^\d{1,3}[\s._-]+", "", stem)
    cleaned = re.sub(r"[_-]+", " ", stem)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    cleaned = strip_forbidden_chars(cleaned)
    return (cleaned or "Untitled Video")[:MAX_TITLE_CHARS].strip()


def truncate_utf8_bytes(text: str, max_bytes: int = MAX_DESCRIPTION_BYTES) -> str:
    """Truncate text cleanly on a UTF-8 character boundary within max_bytes."""
    encoded = text.encode("utf-8")
    if len(encoded) <= max_bytes:
        return text
    return encoded[:max_bytes].decode("utf-8", errors="ignore").rstrip()


def sanitize_tags(tags: list[str], max_total_chars: int = MAX_TAGS_TOTAL_CHARS) -> list[str]:
    """Deduplicate, sanitize, and bound tags to YouTube's 500-character limit."""
    result: list[str] = []
    seen: set[str] = set()
    used_chars = 0

    for raw in tags:
        tag = strip_forbidden_chars(str(raw)).replace(",", " ")
        tag = re.sub(r"\s+", " ", tag).strip()
        if not tag:
            continue
        key = tag.casefold()
        if key in seen:
            continue
        # YouTube counts quotes around multi-word tags plus comma separator conservatively.
        cost = len(tag) + (2 if " " in tag else 0) + (1 if result else 0)
        if used_chars + cost > max_total_chars:
            break
        seen.add(key)
        result.append(tag)
        used_chars += cost

    return result


def validate_publish_at(publish_at: str | None) -> str | None:
    """Validate ISO 8601 publishAt timestamp and normalize to UTC RFC 3339."""
    if not publish_at or not str(publish_at).strip():
        return None
    raw = str(publish_at).strip()
    normalized = raw[:-1] + "+00:00" if raw.endswith("Z") else raw
    parsed = datetime.fromisoformat(normalized)
    if parsed.tzinfo is None:
        raise ValueError(f"publishAt must include a timezone offset or trailing 'Z': {raw}")
    utc_dt = parsed.astimezone(timezone.utc)
    return utc_dt.strftime("%Y-%m-%dT%H:%M:%SZ")


@dataclass
class VideoMetadata:
    """Validated metadata ready for YouTube videos.insert."""

    title: str
    description: str
    tags: list[str] = field(default_factory=list)
    category_id: str = "22"
    privacy_status: str = "private"
    publish_at: str | None = None
    made_for_kids: bool = False
    contains_synthetic_media: bool | None = None
    default_language: str | None = None
    wait_for_processing_for_thumbnail: bool = False
    warnings: list[str] = field(default_factory=list)

    def to_request_body(self) -> dict[str, Any]:
        """Build the JSON requestBody for YouTube Data API v3 videos.insert."""
        snippet: dict[str, Any] = {
            "title": self.title,
            "description": self.description,
            "categoryId": self.category_id,
        }
        if self.tags:
            snippet["tags"] = self.tags
        if self.default_language:
            snippet["defaultLanguage"] = self.default_language

        status: dict[str, Any] = {
            "privacyStatus": self.privacy_status,
            "selfDeclaredMadeForKids": self.made_for_kids,
        }
        if self.publish_at:
            status["publishAt"] = self.publish_at
        if self.contains_synthetic_media is not None:
            status["containsSyntheticMedia"] = self.contains_synthetic_media

        return {"snippet": snippet, "status": status}


def load_sidecar_json(path: Path | None) -> dict[str, Any]:
    """Read optional sidecar JSON metadata file."""
    if path is None or not path.exists():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError(f"Sidecar metadata must be a JSON object: {path}")
    return data


def build_video_metadata(
    video_filename: str,
    settings: Settings,
    sidecar: dict[str, Any] | None = None,
    title_override: str | None = None,
    description_override: str | None = None,
    privacy_override: str | None = None,
    publish_at_override: str | None = None,
) -> VideoMetadata:
    """Merge filename defaults, settings.json, sidecar JSON, and CLI overrides."""
    data = sidecar or {}
    warnings: list[str] = []

    raw_title = (
        title_override
        or data.get("title")
        or filename_to_title(video_filename)
    )
    title = strip_forbidden_chars(str(raw_title)).strip()
    if settings.auto_append_shorts_hashtag and "#shorts" not in title.lower():
        if len(title) + len(" #Shorts") <= MAX_TITLE_CHARS:
            title = f"{title} #Shorts"
    if len(title) > MAX_TITLE_CHARS:
        warnings.append(f"Title exceeded {MAX_TITLE_CHARS} chars and was truncated.")
        title = title[:MAX_TITLE_CHARS].strip()
    if not title:
        title = "Untitled Video"

    raw_desc = (
        description_override
        if description_override is not None and description_override != ""
        else str(data.get("description") or "")
    )
    if settings.description_footer:
        if raw_desc.strip():
            raw_desc = f"{raw_desc.rstrip()}\n\n{settings.description_footer.strip()}"
        else:
            raw_desc = settings.description_footer.strip()
    description = truncate_utf8_bytes(strip_forbidden_chars(raw_desc), MAX_DESCRIPTION_BYTES)

    sidecar_tags = data.get("tags") or []
    if isinstance(sidecar_tags, str):
        sidecar_tags = [t.strip() for t in sidecar_tags.split(",")]
    merged_tags = sanitize_tags([*settings.default_tags, *list(sidecar_tags)])

    category_id = str(data.get("categoryId") or settings.default_category_id).strip()
    privacy = str(
        privacy_override or data.get("privacyStatus") or settings.default_privacy_status
    ).strip().lower()
    if privacy not in ALLOWED_PRIVACY:
        raise ValueError(
            f"Invalid privacyStatus '{privacy}'. Must be one of: {sorted(ALLOWED_PRIVACY)}"
        )

    publish_at = validate_publish_at(publish_at_override or data.get("publishAt"))
    if publish_at and privacy != "private":
        warnings.append(
            f"publishAt requires privacyStatus='private'; overriding '{privacy}' to 'private'."
        )
        privacy = "private"

    made_for_kids = (
        bool(data["madeForKids"])
        if "madeForKids" in data and data["madeForKids"] is not None
        else settings.default_made_for_kids
    )

    if "containsSyntheticMedia" in data and data["containsSyntheticMedia"] is not None:
        contains_synthetic: bool | None = bool(data["containsSyntheticMedia"])
    else:
        contains_synthetic = settings.default_contains_synthetic_media

    default_language = str(data.get("defaultLanguage") or settings.default_language or "").strip() or None
    wait_for_thumb = bool(data.get("waitForProcessingForThumbnail", False))

    return VideoMetadata(
        title=title,
        description=description,
        tags=merged_tags,
        category_id=category_id,
        privacy_status=privacy,
        publish_at=publish_at,
        made_for_kids=made_for_kids,
        contains_synthetic_media=contains_synthetic,
        default_language=default_language,
        wait_for_processing_for_thumbnail=wait_for_thumb,
        warnings=warnings,
    )
