"""Resumable YouTube Data API v3 uploader with retry backoff and thumbnail support."""

from __future__ import annotations

import logging
import mimetypes
import random
import time
from pathlib import Path
from typing import Any

from .metadata import VideoMetadata

logger = logging.getLogger(__name__)

CHUNK_SIZE_BYTES = 8 * 1024 * 1024  # 8 MiB (multiple of 256 KiB)
RETRIABLE_STATUS_CODES = {500, 502, 503, 504}
MAX_RETRIES = 5


def _is_retriable_http_error(err: Exception) -> bool:
    resp = getattr(err, "resp", None)
    status = getattr(resp, "status", None)
    return status in RETRIABLE_STATUS_CODES


def upload_video_resumable(
    youtube_service: Any,
    video_path: Path,
    metadata: VideoMetadata,
    *,
    chunk_size: int = CHUNK_SIZE_BYTES,
    max_retries: int = MAX_RETRIES,
    sleep_fn: Any = time.sleep,
) -> str:
    """Upload a video file using resumable upload and return the YouTube video ID."""
    from googleapiclient.errors import HttpError
    from googleapiclient.http import MediaFileUpload

    if not video_path.exists():
        raise FileNotFoundError(f"Video file not found: {video_path}")

    media = MediaFileUpload(
        str(video_path),
        chunksize=chunk_size,
        resumable=True,
        mimetype=mimetypes.guess_type(video_path.name)[0] or "video/*",
    )
    request = youtube_service.videos().insert(
        part="snippet,status",
        body=metadata.to_request_body(),
        media_body=media,
    )

    response: dict[str, Any] | None = None
    retries = 0
    while response is None:
        try:
            status, response = request.next_chunk()
            if status:
                pct = int(status.progress() * 100)
                logger.info("Upload progress: %d%%", pct)
        except HttpError as err:
            if _is_retriable_http_error(err) and retries < max_retries:
                retries += 1
                delay = (2 ** retries) + random.uniform(0, 1)
                logger.warning(
                    "Retriable HTTP error (%s). Retry %d/%d in %.1fs.",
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
                    "Network error (%s). Retry %d/%d in %.1fs.",
                    err.__class__.__name__,
                    retries,
                    max_retries,
                    delay,
                )
                sleep_fn(delay)
                continue
            raise

    video_id = response.get("id")
    if not video_id:
        raise RuntimeError(f"YouTube upload completed without returning a video ID: {response}")
    return str(video_id)


def wait_for_video_processing(
    youtube_service: Any,
    video_id: str,
    timeout_seconds: int = 90,
    poll_interval_seconds: int = 10,
    sleep_fn: Any = time.sleep,
) -> bool:
    """Poll processingDetails until video finishes processing (useful for Short thumbnails)."""
    if timeout_seconds <= 0:
        return False
    elapsed = 0
    while elapsed <= timeout_seconds:
        resp = (
            youtube_service.videos()
            .list(part="processingDetails", id=video_id)
            .execute()
        )
        items = resp.get("items", [])
        if items:
            proc_status = items[0].get("processingDetails", {}).get("processingStatus")
            if proc_status == "succeeded":
                return True
            if proc_status in {"failed", "terminated"}:
                logger.warning("Video processing reported status=%s for %s", proc_status, video_id)
                return False
        if elapsed + poll_interval_seconds > timeout_seconds:
            break
        sleep_fn(poll_interval_seconds)
        elapsed += poll_interval_seconds
    return False


def upload_thumbnail(
    youtube_service: Any,
    video_id: str,
    thumbnail_path: Path,
    *,
    wait_for_processing: bool = False,
    timeout_seconds: int = 90,
) -> bool:
    """Upload a custom JPEG/PNG thumbnail. Returns False on non-fatal API rejection."""
    from googleapiclient.errors import HttpError
    from googleapiclient.http import MediaFileUpload

    if not thumbnail_path.exists():
        logger.warning("Thumbnail file missing: %s", thumbnail_path)
        return False

    ext = thumbnail_path.suffix.lower()
    if ext in {".jpg", ".jpeg"}:
        mime = "image/jpeg"
    elif ext == ".png":
        mime = "image/png"
    else:
        logger.warning("Unsupported thumbnail format '%s'; use JPEG or PNG.", ext)
        return False

    if wait_for_processing:
        wait_for_video_processing(youtube_service, video_id, timeout_seconds=timeout_seconds)

    try:
        youtube_service.thumbnails().set(
            videoId=video_id,
            media_body=MediaFileUpload(str(thumbnail_path), mimetype=mime, resumable=False),
        ).execute()
        logger.info("Custom thumbnail set for video %s", video_id)
        return True
    except HttpError as err:
        logger.warning(
            "Video %s uploaded, but custom thumbnail failed (HTTP %s). "
            "Check channel verification for custom thumbnails.",
            video_id,
            getattr(err.resp, "status", "unknown"),
        )
        return False
