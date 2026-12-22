"""Google Drive queue source for listing, downloading, and archiving pending videos."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .config import THUMBNAIL_EXTENSIONS, VIDEO_EXTENSIONS
from .state import UploadState


def _escape_drive_query_value(value: str) -> str:
    return value.replace("\\", "\\\\").replace("'", "\\'")


@dataclass
class DriveVideoItem:
    file_id: str
    name: str
    mime_type: str
    created_time: str
    size_bytes: int | None
    sidecar_json_id: str | None = None
    sidecar_json_name: str | None = None
    thumbnail_id: str | None = None
    thumbnail_name: str | None = None

    @property
    def source_id(self) -> str:
        return f"gdrive:{self.file_id}"


def list_folder_files(drive_service: Any, folder_id: str) -> list[dict[str, Any]]:
    """Fetch all non-trashed files inside a single Google Drive folder."""
    escaped_id = _escape_drive_query_value(folder_id)
    query = f"'{escaped_id}' in parents and trashed = false"
    files: list[dict[str, Any]] = []
    page_token: str | None = None

    while True:
        resp = (
            drive_service.files()
            .list(
                q=query,
                orderBy="createdTime asc, name asc",
                pageSize=100,
                fields="nextPageToken, files(id, name, mimeType, createdTime, size, parents)",
                supportsAllDrives=True,
                includeItemsFromAllDrives=True,
                pageToken=page_token,
            )
            .execute()
        )
        files.extend(resp.get("files", []))
        page_token = resp.get("nextPageToken")
        if not page_token:
            break

    return files


def select_pending_drive_videos(
    drive_service: Any,
    folder_id: str,
    state: UploadState,
) -> list[DriveVideoItem]:
    """Return unuploaded video items from Drive folder ordered oldest first."""
    all_files = list_folder_files(drive_service, folder_id)

    json_by_stem: dict[str, dict[str, Any]] = {}
    thumb_by_stem: dict[str, dict[str, Any]] = {}
    videos: list[dict[str, Any]] = []

    for item in all_files:
        name = str(item.get("name") or "")
        mime = str(item.get("mimeType") or "")
        ext = Path(name).suffix.lower()
        stem = Path(name).stem.casefold()

        if mime == "application/vnd.google-apps.folder":
            continue
        if ext == ".json":
            json_by_stem[stem] = item
        elif ext in THUMBNAIL_EXTENSIONS:
            thumb_by_stem[stem] = item
        elif mime.startswith("video/") or ext in VIDEO_EXTENSIONS:
            videos.append(item)

    pending: list[DriveVideoItem] = []
    for video in videos:
        file_id = str(video["id"])
        source_id = f"gdrive:{file_id}"
        if state.has_source_id(source_id):
            continue

        name = str(video["name"])
        stem = Path(name).stem.casefold()
        sidecar = json_by_stem.get(stem)
        thumb = thumb_by_stem.get(stem)
        raw_size = video.get("size")

        pending.append(
            DriveVideoItem(
                file_id=file_id,
                name=name,
                mime_type=str(video.get("mimeType") or "video/mp4"),
                created_time=str(video.get("createdTime") or ""),
                size_bytes=int(raw_size) if raw_size is not None else None,
                sidecar_json_id=str(sidecar["id"]) if sidecar else None,
                sidecar_json_name=str(sidecar["name"]) if sidecar else None,
                thumbnail_id=str(thumb["id"]) if thumb else None,
                thumbnail_name=str(thumb["name"]) if thumb else None,
            )
        )

    return pending


def download_drive_file(drive_service: Any, file_id: str, dest_path: Path) -> Path:
    """Download a Google Drive file to dest_path in chunks."""
    from googleapiclient.http import MediaIoBaseDownload

    dest_path.parent.mkdir(parents=True, exist_ok=True)
    request = drive_service.files().get_media(fileId=file_id, supportsAllDrives=True)
    with dest_path.open("wb") as handle:
        downloader = MediaIoBaseDownload(handle, request, chunksize=8 * 1024 * 1024)
        done = False
        while not done:
            _, done = downloader.next_chunk()
    return dest_path


def move_drive_file(
    drive_service: Any,
    file_id: str,
    from_folder_id: str,
    to_folder_id: str,
) -> None:
    """Move a Drive file from the pending folder to the posted folder."""
    drive_service.files().update(
        fileId=file_id,
        addParents=to_folder_id,
        removeParents=from_folder_id,
        fields="id, parents",
        supportsAllDrives=True,
    ).execute()
