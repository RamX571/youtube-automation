"""CLI entry point for automated daily YouTube uploads with FFmpeg 4K upscaling."""

from __future__ import annotations

import argparse
import logging
import sys
import tempfile
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse

import requests

from .channel_sync import sync_channels
from .config import VIDEO_EXTENSIONS, Settings, list_configured_channels, load_settings
from .drive_source import (
    download_drive_file,
    move_drive_file,
    replace_drive_video_with_4k,
    select_pending_drive_videos,
)
from .google_clients import build_drive_client, build_youtube_client, get_oauth_credentials
from .local_source import move_local_item_to_posted, select_pending_local_videos
from .metadata import build_video_metadata, load_sidecar_json
from .state import UploadState, compute_sha256
from .video_upscaler import compute_4k_dimensions, is_already_4k, probe_video, upscale_video_to_4k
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
    publish_at_override: str | None,
    dry_run: bool,
    force: bool,
    original_source_id: str | None = None,
    upscaled_4k: bool = False,
    source_resolution: str | None = None,
    output_resolution: str | None = None,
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
        publish_at_override=publish_at_override,
    )
    for warning in metadata.warnings:
        logger.warning(warning)

    logger.info(
        "Prepared upload | source=%s | file=%s | title=%r | privacy=%s | publishAt=%s | 4k=%s | thumb=%s",
        source_name,
        video_path.name,
        metadata.title,
        metadata.privacy_status,
        metadata.publish_at or "-",
        f"{source_resolution}->{output_resolution}" if upscaled_4k else (output_resolution or "-"),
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
        original_source_id=original_source_id,
        upscaled_4k=upscaled_4k,
        source_resolution=source_resolution,
        output_resolution=output_resolution,
    )
    state.save()
    return True, video_id


def _log_dry_run_upscale_plan(video_path: Path, *, replace_in_drive: bool = False) -> None:
    try:
        src = probe_video(video_path)
    except Exception as exc:
        logger.warning("[DRY RUN] Could not probe '%s' with ffprobe: %s", video_path.name, exc)
        return
    disp_w, disp_h = src.display_width, src.display_height
    if is_already_4k(disp_w, disp_h):
        logger.info("[DRY RUN] '%s' is already 4K (%dx%d); no upscale needed.", video_path.name, disp_w, disp_h)
        return
    target_w, target_h = compute_4k_dimensions(disp_w, disp_h)
    action = (
        f"upload 4K copy as '{video_path.name}' to Drive, trash original, and upload 4K video to YouTube"
        if replace_in_drive
        else "upload 4K video to YouTube"
    )
    logger.info(
        "[DRY RUN] Would upscale '%s' from %dx%d -> %dx%d via FFmpeg, then %s.",
        video_path.name,
        disp_w,
        disp_h,
        target_w,
        target_h,
        action,
    )


def _run_single_workspace(args: argparse.Namespace, *, workspace_override: str | None = None, per_channel_limit: bool = False) -> int:
    settings = load_settings(workspace_id=workspace_override if workspace_override is not None else args.workspace)
    state = UploadState.load(settings.state_path)
    max_uploads = args.max_uploads if args.max_uploads is not None else settings.max_uploads_per_run
    source_mode = settings.resolve_source_mode(override=args.source, video_url=args.video_url)
    upscale_enabled = settings.upscale_4k if args.upscale_4k is None else args.upscale_4k

    today_count = state.uploads_on_date(
        settings.timezone,
        workspace_id=settings.workspace_id if per_channel_limit else None,
    )
    limit_label = "unlimited" if settings.is_unlimited_daily else str(settings.daily_limit)
    logger.info(
        "YouTube Automation | workspace=%s | channel=%s | mode=%s | timezone=%s | uploaded_today=%d/%s | upscale_4k=%s | dry_run=%s",
        settings.workspace_id,
        settings.channel_name or "-",
        source_mode,
        settings.timezone,
        today_count,
        limit_label,
        upscale_enabled,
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
            tmp_dir = Path(tmp)
            video_path = _download_from_url(args.video_url, tmp_dir)
            upload_path = video_path
            upscaled_4k = False
            src_res = None
            out_res = None
            if upscale_enabled:
                if args.dry_run:
                    _log_dry_run_upscale_plan(video_path)
                else:
                    res = upscale_video_to_4k(
                        video_path,
                        tmp_dir / "4k" / video_path.name,
                        preset=settings.upscale_preset,
                        crf=settings.upscale_crf,
                    )
                    upload_path = res.output_path
                    upscaled_4k = res.upscaled
                    src_res = res.source_resolution
                    out_res = res.output_resolution

            did_upload, _ = _process_single_upload(
                youtube_service=youtube_service,
                settings=settings,
                state=state,
                source_name="url",
                source_id=f"url:{args.video_url}",
                video_path=upload_path,
                sidecar_json_path=None,
                thumbnail_path=None,
                title_override=args.title,
                description_override=args.description,
                privacy_override=args.privacy_status,
                publish_at_override=args.publish_at,
                dry_run=args.dry_run,
                force=args.force,
                upscaled_4k=upscaled_4k,
                source_resolution=src_res,
                output_resolution=out_res,
            )
            if did_upload:
                uploaded_count += 1
        return 0

    if source_mode == "drive":
        root_folder_id = (args.gdrive_folder_id or settings.gdrive_folder_id or "").strip()
        if not root_folder_id:
            raise RuntimeError("SOURCE_MODE=drive requires GDRIVE_FOLDER_ID (or --gdrive-folder-id) to be set.")
        logger.info(
            "Scanning Google Drive folder=%s (override=%s, recursive=True)",
            root_folder_id,
            bool(args.gdrive_folder_id),
        )
        pending = select_pending_drive_videos(
            drive_service,
            root_folder_id,
            state,
            recursive=True,
            exclude_folder_ids={settings.gdrive_posted_folder_id} if settings.gdrive_posted_folder_id else None,
        )
        if not pending:
            logger.info(
                "No pending videos found in Google Drive folder %s. "
                "If videos exist there, verify the folder is shared with the connected YouTube OAuth account "
                "and the refresh token uses full 'https://www.googleapis.com/auth/drive' scope (not drive.file).",
                root_folder_id,
            )
            return 0

        for item in pending:
            if budget is not None and uploaded_count >= budget:
                break
            target_folder_id = item.parent_folder_id or root_folder_id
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

                upload_path = video_path
                effective_file_id = item.file_id
                effective_source_id = item.source_id
                original_source_id: str | None = None
                upscaled_4k = False
                src_res: str | None = None
                out_res: str | None = None

                if upscale_enabled:
                    if args.dry_run:
                        _log_dry_run_upscale_plan(
                            video_path,
                            replace_in_drive=settings.drive_replace_original,
                        )
                    else:
                        # Fail fast on malformed sidecar JSON or publishAt before spending time on 4K encoding.
                        build_video_metadata(
                            video_filename=item.name,
                            settings=settings,
                            sidecar=load_sidecar_json(json_path),
                            title_override=args.title,
                            description_override=args.description,
                            privacy_override=args.privacy_status,
                            publish_at_override=args.publish_at,
                        )
                        res = upscale_video_to_4k(
                            video_path,
                            tmp_dir / "4k" / item.name,
                            preset=settings.upscale_preset,
                            crf=settings.upscale_crf,
                        )
                        upload_path = res.output_path
                        upscaled_4k = res.upscaled
                        src_res = res.source_resolution
                        out_res = res.output_resolution

                        if res.upscaled and settings.drive_replace_original:
                            replaced = replace_drive_video_with_4k(
                                drive_service,
                                folder_id=target_folder_id,
                                old_file_id=item.file_id,
                                name=item.name,
                                local_4k_path=res.output_path,
                                mime_type=item.mime_type,
                            )
                            effective_file_id = str(replaced["id"])
                            effective_source_id = f"gdrive:{effective_file_id}"
                            original_source_id = item.source_id

                did_upload, _ = _process_single_upload(
                    youtube_service=youtube_service,
                    settings=settings,
                    state=state,
                    source_name="drive",
                    source_id=effective_source_id,
                    video_path=upload_path,
                    sidecar_json_path=json_path,
                    thumbnail_path=thumb_path,
                    title_override=args.title,
                    description_override=args.description,
                    privacy_override=args.privacy_status,
                    publish_at_override=args.publish_at,
                    dry_run=args.dry_run,
                    force=args.force,
                    original_source_id=original_source_id,
                    upscaled_4k=upscaled_4k,
                    source_resolution=src_res,
                    output_resolution=out_res,
                )
                if did_upload:
                    uploaded_count += 1
                    # Keep nested package folders (e.g. 02_Export/Video 01) intact in place;
                    # only move files when using the flat root pending folder.
                    if settings.gdrive_posted_folder_id and target_folder_id == root_folder_id:
                        for fid in (effective_file_id, item.sidecar_json_id, item.thumbnail_id):
                            if not fid:
                                continue
                            try:
                                move_drive_file(
                                    drive_service,
                                    fid,
                                    target_folder_id,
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
        with tempfile.TemporaryDirectory(prefix="yt-local-") as tmp:
            tmp_dir = Path(tmp)
            upload_path = item.video_path
            upscaled_4k = False
            src_res = None
            out_res = None
            if upscale_enabled:
                if args.dry_run:
                    _log_dry_run_upscale_plan(item.video_path)
                else:
                    res = upscale_video_to_4k(
                        item.video_path,
                        tmp_dir / "4k" / item.name,
                        preset=settings.upscale_preset,
                        crf=settings.upscale_crf,
                    )
                    upload_path = res.output_path
                    upscaled_4k = res.upscaled
                    src_res = res.source_resolution
                    out_res = res.output_resolution

            did_upload, _ = _process_single_upload(
                youtube_service=youtube_service,
                settings=settings,
                state=state,
                source_name="local",
                source_id=item.source_id,
                video_path=upload_path,
                sidecar_json_path=item.sidecar_json_path,
                thumbnail_path=item.thumbnail_path,
                title_override=args.title,
                description_override=args.description,
                privacy_override=args.privacy_status,
                publish_at_override=args.publish_at,
                dry_run=args.dry_run,
                force=args.force,
                upscaled_4k=upscaled_4k,
                source_resolution=src_res,
                output_resolution=out_res,
            )
            if did_upload:
                uploaded_count += 1
                if settings.move_local_posted_files:
                    move_local_item_to_posted(item, settings.queue_posted_dir)

    logger.info("Finished local run. Videos uploaded: %d", uploaded_count)
    return 0


def run_all_channels(args: argparse.Namespace) -> int:
    """Sync channels (pruning deleted ones) and run upload automation for every ready channel."""
    repo_root = Path(__file__).resolve().parent.parent
    if not getattr(args, "skip_sync", False):
        try:
            report = sync_channels(
                repo_root,
                prune_revoked=bool(getattr(args, "prune_revoked", False)),
                dry_run=bool(args.dry_run),
            )
            logger.info(
                "Pre-upload channel sync | total=%d | added=%d | removed=%d | revoked=%d",
                report.total_channels,
                len(report.added),
                len(report.removed),
                len(report.revoked),
            )
        except Exception as exc:
            logger.warning("Pre-upload channel sync failed (continuing with saved config): %s", exc)

    channels = list_configured_channels(repo_root)
    if not channels:
        logger.info("No live channels configured after sync. Nothing to upload.")
        return 0

    succeeded = 0
    skipped = 0
    failed = 0

    for ch in channels:
        ch_id = str(ch.get("id") or "").strip()
        ch_name = str(ch.get("name") or ch_id).strip()
        if str(ch.get("authStatus") or "").strip().lower() == "revoked":
            logger.warning("Skipping '%s' (%s): Gmail OAuth token revoked or deleted.", ch_name, ch_id)
            skipped += 1
            continue

        logger.info("=== Processing channel '%s' (%s) ===", ch_name, ch_id)
        try:
            settings = load_settings(repo_root=repo_root, workspace_id=ch_id)
            # Check Drive folder presence before failing when Drive mode is requested.
            import os as _os

            has_refresh = bool(
                str(_os.environ.get(settings.refresh_token_secret) or "").strip()
                or (
                    settings.refresh_token_secret == "YT_REFRESH_TOKEN"
                    and str(_os.environ.get("YT_REFRESH_TOKEN") or "").strip()
                )
            )
            if not has_refresh:
                logger.warning(
                    "Skipping '%s' (%s): GitHub Secret %s is not set.",
                    ch_name,
                    ch_id,
                    settings.refresh_token_secret,
                )
                skipped += 1
                continue

            effective_source = settings.resolve_source_mode(override=args.source, video_url=args.video_url)
            if effective_source == "drive" and not (args.gdrive_folder_id or settings.gdrive_folder_id):
                logger.warning(
                    "Skipping '%s' (%s): Drive folder (%s or driveFolderId) is not configured yet.",
                    ch_name,
                    ch_id,
                    settings.gdrive_folder_secret,
                )
                skipped += 1
                continue

            rc = _run_single_workspace(args, workspace_override=ch_id, per_channel_limit=True)
            if rc == 0:
                succeeded += 1
            else:
                failed += 1
        except Exception as exc:
            failed += 1
            logger.error("Channel '%s' (%s) failed: %s", ch_name, ch_id, exc)

    logger.info(
        "Multi-channel run complete | succeeded=%d | skipped=%d | failed=%d",
        succeeded,
        skipped,
        failed,
    )
    if failed > 0 and succeeded == 0:
        return 1
    return 0


def run(args: argparse.Namespace) -> int:
    workspace = str(getattr(args, "workspace", "") or "").strip()
    if getattr(args, "sync_channels", False) and not getattr(args, "all_channels", False) and workspace.lower() != "all":
        try:
            repo_root = Path(__file__).resolve().parent.parent
            sync_channels(
                repo_root,
                prune_revoked=bool(getattr(args, "prune_revoked", False)),
                dry_run=bool(args.dry_run),
            )
        except Exception as exc:
            logger.warning("Channel sync failed (continuing): %s", exc)

    if getattr(args, "all_channels", False) or workspace.lower() == "all":
        return run_all_channels(args)
    return _run_single_workspace(args)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Automated multi-channel YouTube video uploader")
    parser.add_argument(
        "--workspace",
        default=None,
        help="Optional workspace ID from config/workspaces.json, channel ID from config/channels.json, or 'all'",
    )
    parser.add_argument(
        "--all-channels",
        action="store_true",
        help="Sync all connected channels (pruning deleted ones) and run upload automation across every ready channel",
    )
    parser.add_argument(
        "--sync-channels",
        action="store_true",
        help="Run channel sync and deleted-channel pruning before uploading",
    )
    parser.add_argument(
        "--skip-sync",
        action="store_true",
        help="Skip pre-upload channel sync when running with --all-channels",
    )
    parser.add_argument(
        "--prune-revoked",
        action="store_true",
        help="Also remove channels whose OAuth token fails with invalid_grant during sync",
    )
    parser.add_argument("--source", choices=["auto", "drive", "local", "url"], default=None)
    parser.add_argument(
        "--gdrive-folder-id",
        default=None,
        help="Optional Google Drive folder ID override (scans subfolders recursively)",
    )
    parser.add_argument("--video-url", default=None, help="Direct http/https video URL to upload")
    parser.add_argument("--title", default=None, help="Optional title override")
    parser.add_argument("--description", default=None, help="Optional description override")
    parser.add_argument(
        "--privacy-status",
        choices=["public", "unlisted", "private"],
        default=None,
        help="Optional privacy status override",
    )
    parser.add_argument(
        "--publish-at",
        default=None,
        help="Optional ISO 8601 schedule time with timezone offset (e.g. 2026-12-28T10:00:00+05:30)",
    )
    parser.add_argument(
        "--upscale-4k",
        dest="upscale_4k",
        action=argparse.BooleanOptionalAction,
        default=None,
        help="Enable/disable FFmpeg 4K upscaling before Drive replace and YouTube upload",
    )
    parser.add_argument("--max-uploads", type=int, default=None, help="Max uploads for this run")
    parser.add_argument("--dry-run", action="store_true", help="Validate without uploading or modifying Drive")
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
