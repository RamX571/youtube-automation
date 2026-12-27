"""Google Drive queue source for listing, downloading, and archiving pending videos."""

from __future__ import annotations

import logging
import mimetypes
import random
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .config import THUMBNAIL_EXTENSIONS, VIDEO_EXTENSIONS
from .state import UploadState

logger = logging.getLogger(__name__)

DRIVE_UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024  # 8 MiB (multiple of 256 KiB)
RETRIABLE_STATUS_CODES = {429, 500, 502, 503, 504}
MAX_DRIVE_RETRIES = 5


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


def _is_retriable_drive_error(err: Exception) -> bool:
    resp = getattr(err, "resp", None)
    status = getattr(resp, "status", None)
    return status in RETRIABLE_STATUS_CODES


def upload_drive_file(
    drive_service: Any,
    local_path: Path,
    *,
    folder_id: str,
    name: str | None = None,
    mime_type: str | None = None,
    chunk_size: int = DRIVE_UPLOAD_CHUNK_BYTES,
    max_retries: int = MAX_DRIVE_RETRIES,
    sleep_fn: Any = time.sleep,
) -> dict[str, Any]:
    """Upload a file (>10 MB safe) to a Google Drive folder using chunked resumable upload."""
    from googleapiclient.errors import HttpError
    from googleapiclient.http import MediaFileUpload

    if not local_path.exists():
        raise FileNotFoundError(f"Drive upload source file not found: {local_path}")
    local_size = local_path.stat().st_size
    if local_size <= 0:
        raise ValueError(f"Refusing to upload empty file to Google Drive: {local_path}")

    target_name = name or local_path.name
    resolved_mime = mime_type or mimetypes.guess_type(target_name)[0] or "video/mp4"
    body = {"name": target_name, "parents": [folder_id]}
    media = MediaFileUpload(
        str(local_path),
        mimetype=resolved_mime,
        chunksize=chunk_size,
        resumable=True,
    )
    request = drive_service.files().create(
        body=body,
        media_body=media,
        fields="id, name, mimeType, size, parents, webViewLink",
        supportsAllDrives=True,
    )

    response: dict[str, Any] | None = None
    retries = 0
    while response is None:
        try:
            status, response = request.next_chunk()
            if status:
                pct = int(status.progress() * 100)
                logger.info("Drive upload progress (%s): %d%%", target_name, pct)
        except HttpError as err:
            if _is_retriable_drive_error(err) and retries < max_retries:
                retries += 1
                delay = (2 ** retries) + random.uniform(0, 1)
                logger.warning(
                    "Retriable Drive HTTP error (%s). Retry %d/%d in %.1fs.",
                    getattr(err.resp, "status", "unknown"),
                    retries,
                    max_retries,
                    delay,
                )
                sleep_fn(delay)
                continue
            raise
        except OSError as err:
            if retries < max_retries:
                retries += 1
                delay = (2 ** retries) + random.uniform(0, 1)
                logger.warning(
                    "Retriable Drive network error (%s). Retry %d/%d in %.1fs.",
                    err.__class__.__name__,
                    retries,
                    max_retries,
                    delay,
                )
                sleep_fn(delay)
                continue
            raise

    file_id = response.get("id")
    if not file_id:
        raise RuntimeError(f"Drive upload completed without returning a file ID: {response}")

    remote_size_raw = response.get("size")
    if remote_size_raw is not None and int(remote_size_raw) != local_size:
        raise RuntimeError(
            f"Drive uploaded size mismatch for '{target_name}': "
            f"local={local_size} bytes, remote={remote_size_raw} bytes."
        )
    return response


def trash_drive_file(drive_service: Any, file_id: str) -> None:
    """Move a Google Drive file to Trash so it is removed from the folder safely."""
    drive_service.files().update(
        fileId=file_id,
        body={"trashed": True},
        fields="id, trashed",
        supportsAllDrives=True,
    ).execute()


def replace_drive_video_with_4k(
    drive_service: Any,
    *,
    folder_id: str,
    old_file_id: str,
    name: str,
    local_4k_path: Path,
    mime_type: str | None = None,
    chunk_size: int = DRIVE_UPLOAD_CHUNK_BYTES,
    max_retries: int = MAX_DRIVE_RETRIES,
    sleep_fn: Any = time.sleep,
) -> dict[str, Any]:
    """Upload the 4K video with the exact same name, verify it, then trash the old video.

    Uploading before trashing ensures the original file is never lost if the upload fails.
    """
    uploaded = upload_drive_file(
        drive_service,
        local_4k_path,
        folder_id=folder_id,
        name=name,
        mime_type=mime_type,
        chunk_size=chunk_size,
        max_retries=max_retries,
        sleep_fn=sleep_fn,
    )
    new_id = str(uploaded["id"])
    logger.info("Saved 4K video to Drive folder as '%s' (id=%s).", name, new_id)

    try:
        trash_drive_file(drive_service, old_file_id)
        logger.info("Removed old video (id=%s) from Drive folder (moved to Trash).", old_file_id)
        uploaded["old_file_trashed"] = True
    except Exception as exc:
        logger.warning(
            "Saved 4K video '%s' (id=%s), but could not trash old video (id=%s): %s",
            name,
            new_id,
            old_file_id,
            exc,
        )
        uploaded["old_file_trashed"] = False

    return uploaded
