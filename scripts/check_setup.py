#!/usr/bin/env python3
"""Diagnostic script verifying OAuth credentials, YouTube channel, and optional Drive folder."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.config import load_settings
from src.drive_source import select_pending_drive_videos
from src.google_clients import build_drive_client, build_youtube_client, get_oauth_credentials
from src.local_source import select_pending_local_videos
from src.state import UploadState


def main() -> int:
    settings = load_settings(repo_root=ROOT)
    state = UploadState.load(settings.state_path)
    mode = settings.resolve_source_mode()
    print(f"Resolved source mode : {mode}")
    print(f"Timezone             : {settings.timezone}")
    print(f"Daily limit          : {settings.daily_limit}")
    print(f"Uploaded today       : {state.uploads_on_date(settings.timezone)}")
    print(f"Default privacy      : {settings.default_privacy_status}")
    print(f"Total tracked uploads: {len(state.uploads)}")

    creds = get_oauth_credentials()
    print("OAuth token refresh  : OK")

    yt = build_youtube_client(creds)
    ch_resp = yt.channels().list(part="snippet,statistics", mine=True).execute()
    items = ch_resp.get("items", [])
    if not items:
        print("ERROR: Authorized Google Account has no YouTube channel linked.", file=sys.stderr)
        return 1
    channel = items[0]
    title = channel.get("snippet", {}).get("title", "Unknown")
    cid = channel.get("id", "Unknown")
    print(f"YouTube channel      : {title} ({cid})")

    if mode == "drive":
        drive = build_drive_client(creds)
        pending = select_pending_drive_videos(drive, settings.gdrive_folder_id, state)
        print(f"Drive pending videos : {len(pending)}")
        if pending:
            print(f"Next in queue        : {pending[0].name}")
    elif mode == "local":
        pending_local = select_pending_local_videos(settings.queue_pending_dir, state)
        print(f"Local pending videos : {len(pending_local)}")
        if pending_local:
            print(f"Next in queue        : {pending_local[0].name}")

    print("Setup check passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
