"""Upload state persistence for duplicate prevention and daily upload capping."""

from __future__ import annotations

import hashlib
import json
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def _get_zoneinfo(tz_name: str) -> ZoneInfo | timezone:
    try:
        return ZoneInfo(tz_name)
    except ZoneInfoNotFoundError:
        return timezone.utc


def compute_sha256(file_path: Path, chunk_size: int = 1024 * 1024) -> str:
    """Compute SHA-256 hex digest of a file without loading it fully into memory."""
    digest = hashlib.sha256()
    with file_path.open("rb") as handle:
        while True:
            chunk = handle.read(chunk_size)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


class UploadState:
    """JSON-backed ledger tracking every uploaded video."""

    def __init__(self, path: Path, uploads: list[dict[str, Any]] | None = None) -> None:
        self.path = path
        self.uploads: list[dict[str, Any]] = list(uploads or [])

    @classmethod
    def load(cls, path: Path) -> "UploadState":
        if not path.exists():
            return cls(path, [])
        raw = json.loads(path.read_text(encoding="utf-8"))
        uploads = raw.get("uploads", []) if isinstance(raw, dict) else []
        if not isinstance(uploads, list):
            raise ValueError(f"Invalid state file format in {path}")
        return cls(path, uploads)

    def save(self) -> None:
        """Atomically persist state JSON to avoid corruption on interrupted runs."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        payload = {"version": 1, "uploads": self.uploads}
        fd, tmp_name = tempfile.mkstemp(
            prefix=".uploaded-", suffix=".json", dir=str(self.path.parent)
        )
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                json.dump(payload, handle, indent=2, ensure_ascii=False)
                handle.write("\n")
            os.replace(tmp_name, self.path)
        except Exception:
            if os.path.exists(tmp_name):
                os.unlink(tmp_name)
            raise

    def has_source_id(self, source_id: str) -> bool:
        return any(
            entry.get("source_id") == source_id or entry.get("original_source_id") == source_id
            for entry in self.uploads
        )

    def has_sha256(self, sha256_hex: str) -> bool:
        return any(entry.get("sha256") == sha256_hex for entry in self.uploads)

    def uploads_on_date(
        self,
        tz_name: str,
        now_utc: datetime | None = None,
        *,
        workspace_id: str | None = None,
    ) -> int:
        """Count videos uploaded today according to the configured timezone."""
        tz = _get_zoneinfo(tz_name)
        current = (now_utc or datetime.now(timezone.utc)).astimezone(tz)
        today_str = current.strftime("%Y-%m-%d")

        count = 0
        for entry in self.uploads:
            if workspace_id and str(entry.get("workspace_id") or "") != workspace_id:
                continue
            ts = entry.get("uploaded_at_utc")
            if not ts:
                continue
            raw = str(ts).strip()
            normalized = raw[:-1] + "+00:00" if raw.endswith("Z") else raw
            try:
                entry_dt = datetime.fromisoformat(normalized).astimezone(tz)
            except ValueError:
                continue
            if entry_dt.strftime("%Y-%m-%d") == today_str:
                count += 1
        return count

    def record(
        self,
        *,
        source: str,
        source_id: str,
        filename: str,
        sha256_hex: str,
        youtube_video_id: str,
        title: str,
        privacy_status: str,
        publish_at: str | None = None,
        workspace_id: str | None = None,
        channel_name: str | None = None,
        original_source_id: str | None = None,
        upscaled_4k: bool = False,
        source_resolution: str | None = None,
        output_resolution: str | None = None,
        now_utc: datetime | None = None,
    ) -> dict[str, Any]:
        ts = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
        entry: dict[str, Any] = {
            "source": source,
            "source_id": source_id,
            "filename": filename,
            "sha256": sha256_hex,
            "youtube_video_id": youtube_video_id,
            "youtube_url": f"https://www.youtube.com/watch?v={youtube_video_id}",
            "title": title,
            "privacy_status": privacy_status,
            "publish_at": publish_at,
            "uploaded_at_utc": ts.strftime("%Y-%m-%dT%H:%M:%SZ"),
        }
        if workspace_id:
            entry["workspace_id"] = workspace_id
        if channel_name:
            entry["channel_name"] = channel_name
        if original_source_id and original_source_id != source_id:
            entry["original_source_id"] = original_source_id
        if upscaled_4k:
            entry["upscaled_4k"] = True
        if source_resolution:
            entry["source_resolution"] = source_resolution
        if output_resolution:
            entry["output_resolution"] = output_resolution
        self.uploads.append(entry)
        return entry
