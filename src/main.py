"""CLI entry point for automated daily YouTube uploads."""

from __future__ import annotations

import argparse
import logging
import sys
import tempfile
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse

import requests

from .config import VIDEO_EXTENSIONS, Settings, load_settings
from .drive_source import (
    download_drive_file,
    move_drive_file,
    select_pending_drive_videos,
)
from .google_clients import build_drive_client, build_youtube_client, get_oauth_credentials
from .local_source import move_local_item_to_posted, select_pending_local_videos
from .metadata import build_video_metadata, load_sidecar_json
from .state import UploadState, compute_sha256
from .youtube_uploader import upload_thumbnail, upload_video_resumable

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger(__name__)


def _download_from_url(url: str, dest_dir: Path) -> Path:
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"}:
        raise ValueError(f"Only http/https video URLs are allowed, got scheme '{parsed.scheme}'")

    filename = Path(unquote(parsed.path)).name or "video.mp4"
    if Path(filename).suffix.lower() not in VIDEO_EXTENSIONS:
        filename = f"{Path(filename).stem or 'video'}.mp4"

    dest_path = dest_dir / filename
    logger.info("Downloading video from URL to temporary storage...")
    with requests.get(url, stream=True, timeout=60) as resp:
        resp.raise_for_status()
        with dest_path.open("wb") as handle:
            for chunk in resp.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    handle.write(chunk)
    return dest_path


def _process_single_upload(
    *,
    youtube_service: Any,
    settings: Settings,
    state: UploadState,
    source_name: str,
    source_id: str,
    video_path: Path,
    sidecar_json_path: Path | None,
    thumbnail_path: Path | None,
    title_override: str | None,
    description_override: str | None,
    privacy_override: str | None,
    dry_run: bool,
    force: bool,
) -> tuple[bool, str | None]:
    sha256_hex = compute_sha256(video_path)
    if not force and state.has_sha256(sha256_hex):
        logger.info("Skipping '%s': identical file hash already uploaded.", video_path.name)
        return False, None

    sidecar = load_sidecar_json(sidecar_json_path)
    metadata = build_video_metadata(
        video_filename=video_path.name,
        settings=settings,
        sidecar=sidecar,
        title_override=title_override,
        description_override=description_override,
        privacy_override=privacy_override,
    )
    for warning in metadata.warnings:
        logger.warning(warning)

    logger.info(
        "Prepared upload | source=%s | file=%s | title=%r | privacy=%s | publishAt=%s | thumb=%s",
        source_name,
        video_path.name,
        metadata.title,
        metadata.privacy_status,
        metadata.publish_at or "-",
        thumbnail_path.name if thumbnail_path else "-",
    )

    if dry_run:
        logger.info("[DRY RUN] Skipping actual YouTube upload.")
        return False, None

    video_id = upload_video_resumable(youtube_service, video_path, metadata)
    logger.info("Uploaded successfully! https://www.youtube.com/watch?v=%s", video_id)

    if thumbnail_path is not None:
        upload_thumbnail(
            youtube_service,
            video_id,
            thumbnail_path,
            wait_for_processing=metadata.wait_for_processing_for_thumbnail,
            timeout_seconds=settings.wait_for_processing_seconds,
        )

    state.record(
        source=source_name,
        source_id=source_id,
        filename=video_path.name,
        sha256_hex=sha256_hex,
        youtube_video_id=video_id,
        title=metadata.title,
        privacy_status=metadata.privacy_status,
        publish_at=metadata.publish_at,
        workspace_id=settings.workspace_id,
        channel_name=settings.channel_name or None,
    )
    state.save()
    return True, video_id


def run(args: argparse.Namespace) -> int:
    settings = load_settings(workspace_id=args.workspace)
    state = UploadState.load(settings.state_path)
    max_uploads = args.max_uploads if args.max_uploads is not None else settings.max_uploads_per_run
    source_mode = settings.resolve_source_mode(override=args.source, video_url=args.video_url)

    today_count = state.uploads_on_date(settings.timezone)
    limit_label = "unlimited" if settings.is_unlimited_daily else str(settings.daily_limit)
    logger.info(
        "YouTube Automation | workspace=%s | mode=%s | timezone=%s | uploaded_today=%d/%s | dry_run=%s",
        settings.workspace_id,
        source_mode,
        settings.timezone,
        today_count,
        limit_label,
        args.dry_run,
    )

    if not args.force and not settings.is_unlimited_daily and today_count >= settings.daily_limit:
        logger.info(
            "Daily limit (%d) already reached for %s. Nothing to upload today.",
            settings.daily_limit,
            settings.timezone,
        )
        return 0

    if args.force or settings.is_unlimited_daily:
        remaining_today = None
    else:
        remaining_today = max(0, settings.daily_limit - today_count)

    per_run_cap = None if max_uploads == 0 else max_uploads
    if remaining_today is None and per_run_cap is None:
        budget: int | None = None  # Completely unlimited batch upload
    elif remaining_today is None:
        budget = per_run_cap
    elif per_run_cap is None:
        budget = remaining_today
    else:
        budget = min(per_run_cap, remaining_today)

    youtube_service = None
    drive_service = None

    if not args.dry_run or source_mode == "drive":
        creds = get_oauth_credentials(
            client_id_key=settings.client_id_secret,
            client_secret_key=settings.client_secret_secret,
            refresh_token_key=settings.refresh_token_secret,
        )
        if not args.dry_run:
            youtube_service = build_youtube_client(creds)
        if source_mode == "drive":
            drive_service = build_drive_client(creds)

    uploaded_count = 0

    if source_mode == "url":
        with tempfile.TemporaryDirectory(prefix="yt-url-") as tmp:
            video_path = _download_from_url(args.video_url, Path(tmp))
            did_upload, _ = _process_single_upload(
                youtube_service=youtube_service,
                settings=settings,
                state=state,
                source_name="url",
                source_id=f"url:{args.video_url}",
                video_path=video_path,
                sidecar_json_path=None,
                thumbnail_path=None,
                title_override=args.title,
                description_override=args.description,
                privacy_override=args.privacy_status,
                dry_run=args.dry_run,
                force=args.force,
            )
            if did_upload:
                uploaded_count += 1
        return 0

    if source_mode == "drive":
        if not settings.gdrive_folder_id:
            raise RuntimeError("SOURCE_MODE=drive requires GDRIVE_FOLDER_ID to be set.")
        pending = select_pending_drive_videos(drive_service, settings.gdrive_folder_id, state)
        if not pending:
            logger.info("No pending videos found in Google Drive folder. Exiting cleanly.")
            return 0

        for item in pending:
            if budget is not None and uploaded_count >= budget:
                break
            with tempfile.TemporaryDirectory(prefix="yt-drive-") as tmp:
                tmp_dir = Path(tmp)
                video_path = download_drive_file(drive_service, item.file_id, tmp_dir / item.name)
                json_path = (
                    download_drive_file(
                        drive_service, item.sidecar_json_id, tmp_dir / item.sidecar_json_name
                    )
                    if item.sidecar_json_id and item.sidecar_json_name
                    else None
                )
                thumb_path = (
                    download_drive_file(
                        drive_service, item.thumbnail_id, tmp_dir / item.thumbnail_name
                    )
                    if item.thumbnail_id and item.thumbnail_name
                    else None
                )

                did_upload, _ = _process_single_upload(
                    youtube_service=youtube_service,
                    settings=settings,
                    state=state,
                    source_name="drive",
                    source_id=item.source_id,
                    video_path=video_path,
                    sidecar_json_path=json_path,
                    thumbnail_path=thumb_path,
                    title_override=args.title,
                    description_override=args.description,
                    privacy_override=args.privacy_status,
                    dry_run=args.dry_run,
                    force=args.force,
                )
                if did_upload:
                    uploaded_count += 1
                    if settings.gdrive_posted_folder_id:
                        for fid in (item.file_id, item.sidecar_json_id, item.thumbnail_id):
                            if not fid:
                                continue
                            try:
                                move_drive_file(
                                    drive_service,
                                    fid,
                                    settings.gdrive_folder_id,
                                    settings.gdrive_posted_folder_id,
                                )
                            except Exception as exc:
                                logger.warning(
                                    "Could not move Drive file %s to posted folder: %s",
                                    fid,
                                    exc,
                                )
        logger.info("Finished Drive run. Videos uploaded: %d", uploaded_count)
        return 0

    # Local queue/pending/ source
    pending_local = select_pending_local_videos(settings.queue_pending_dir, state)
    if not pending_local:
        logger.info("No pending videos found in %s. Exiting cleanly.", settings.queue_pending_dir)
        return 0

    for item in pending_local:
        if budget is not None and uploaded_count >= budget:
            break
        did_upload, _ = _process_single_upload(
            youtube_service=youtube_service,
            settings=settings,
            state=state,
            source_name="local",
            source_id=item.source_id,
            video_path=item.video_path,
            sidecar_json_path=item.sidecar_json_path,
            thumbnail_path=item.thumbnail_path,
            title_override=args.title,
            description_override=args.description,
            privacy_override=args.privacy_status,
            dry_run=args.dry_run,
            force=args.force,
        )
        if did_upload:
            uploaded_count += 1
            if settings.move_local_posted_files:
                move_local_item_to_posted(item, settings.queue_posted_dir)

    logger.info("Finished local run. Videos uploaded: %d", uploaded_count)
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Automated multi-channel YouTube video uploader")
    parser.add_argument(
        "--workspace",
        default=None,
        help="Optional workspace ID from config/workspaces.json",
    )
    parser.add_argument("--source", choices=["auto", "drive", "local", "url"], default=None)
    parser.add_argument("--video-url", default=None, help="Direct http/https video URL to upload")
    parser.add_argument("--title", default=None, help="Optional title override")
    parser.add_argument("--description", default=None, help="Optional description override")
    parser.add_argument(
        "--privacy-status",
        choices=["public", "unlisted", "private"],
        default=None,
        help="Optional privacy status override",
    )
    parser.add_argument("--max-uploads", type=int, default=None, help="Max uploads for this run")
    parser.add_argument("--dry-run", action="store_true", help="Validate without uploading")
    parser.add_argument(
        "--force",
        action="store_true",
        help="Ignore daily limit and duplicate file hash check",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        return run(args)
    except Exception as exc:
        logger.error("Upload run failed: %s", exc)
        return 1


if __name__ == "__main__":
    sys.exit(main())
