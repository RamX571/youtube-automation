"""Local queue/pending directory source for repos not using Google Drive."""

from __future__ import annotations

import shutil
from dataclasses import dataclass
from pathlib import Path

from .config import THUMBNAIL_EXTENSIONS, VIDEO_EXTENSIONS
from .state import UploadState


@dataclass
class LocalVideoItem:
    video_path: Path
    sidecar_json_path: Path | None = None
    thumbnail_path: Path | None = None

    @property
    def name(self) -> str:
        return self.video_path.name

    @property
    def source_id(self) -> str:
        return f"local:{self.video_path.name}"


def select_pending_local_videos(pending_dir: Path, state: UploadState) -> list[LocalVideoItem]:
    """List pending videos inside queue/pending/ ordered oldest first (then name)."""
    if not pending_dir.exists():
        return []

    entries = sorted(
        (p for p in pending_dir.iterdir() if p.is_file()),
        key=lambda p: (p.stat().st_mtime, p.name.casefold()),
    )

    json_by_stem: dict[str, Path] = {}
    thumb_by_stem: dict[str, Path] = {}
    videos: list[Path] = []

    for path in entries:
        ext = path.suffix.lower()
        stem = path.stem.casefold()
        if ext == ".json":
            json_by_stem[stem] = path
        elif ext in THUMBNAIL_EXTENSIONS:
            thumb_by_stem[stem] = path
        elif ext in VIDEO_EXTENSIONS:
            videos.append(path)

    pending: list[LocalVideoItem] = []
    for video in videos:
        item = LocalVideoItem(
            video_path=video,
            sidecar_json_path=json_by_stem.get(video.stem.casefold()),
            thumbnail_path=thumb_by_stem.get(video.stem.casefold()),
        )
        if state.has_source_id(item.source_id):
            continue
        pending.append(item)

    return pending


def move_local_item_to_posted(item: LocalVideoItem, posted_dir: Path) -> None:
    """Move a successfully uploaded local video and its sidecars into queue/posted/."""
    posted_dir.mkdir(parents=True, exist_ok=True)
    for path in (item.video_path, item.sidecar_json_path, item.thumbnail_path):
        if path is not None and path.exists():
            shutil.move(str(path), str(posted_dir / path.name))
