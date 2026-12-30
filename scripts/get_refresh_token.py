#!/usr/bin/env python3
"""One-time local OAuth 2.0 helper to generate YT_REFRESH_TOKEN for GitHub Secrets.

Run this ONCE on your own computer/device after downloading your Desktop App OAuth
client JSON from Google Cloud Console:

    python3 scripts/get_refresh_token.py --client-secrets client_secret.json

IMPORTANT:
- Set your Google Cloud OAuth consent screen Publishing status to "In production"
  so the refresh token does not expire after 7 days (Testing mode expires in 7 days).
- NEVER commit client_secret.json or the printed refresh token into git.
"""

from __future__ import annotations

import argparse
import sys

YOUTUBE_SCOPES = [
    "https://www.googleapis.com/auth/youtube.upload",
    "https://www.googleapis.com/auth/youtube.readonly",
]
DRIVE_READ_WRITE_SCOPE = "https://www.googleapis.com/auth/drive"
DRIVE_READONLY_SCOPE = "https://www.googleapis.com/auth/drive.readonly"


def build_scopes(drive_mode: str) -> list[str]:
    scopes = list(YOUTUBE_SCOPES)
    if drive_mode == "rw":
        scopes.append(DRIVE_READ_WRITE_SCOPE)
    elif drive_mode == "ro":
        scopes.append(DRIVE_READONLY_SCOPE)
    return scopes


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Generate a Google OAuth 2.0 refresh token for YouTube (+ optional Drive)."
    )
    parser.add_argument(
        "--client-secrets",
        required=True,
        help="Path to downloaded Google Cloud OAuth Desktop App client_secret.json",
    )
    parser.add_argument(
        "--drive",
        choices=["rw", "ro", "none"],
        default="rw",
        help=(
            "Google Drive scope: 'rw' (list + download + move to Posted folder, default), "
            "'ro' (list + download only), or 'none' (YouTube only)."
        ),
    )
    parser.add_argument(
        "--slot",
        type=int,
        default=1,
        help="Channel slot number (1 = YT_REFRESH_TOKEN, 2 = YT_REFRESH_TOKEN_2, 3 = YT_REFRESH_TOKEN_3, ...).",
    )
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="Print the authorization URL instead of trying to auto-open a browser.",
    )
    args = parser.parse_args()
    if args.slot < 1:
        print("ERROR: --slot must be >= 1.", file=sys.stderr)
        return 1

    from google_auth_oauthlib.flow import InstalledAppFlow

    scopes = build_scopes(args.drive)
    print("Requesting OAuth scopes:")
    for scope in scopes:
        print(f"  - {scope}")
    print()

    flow = InstalledAppFlow.from_client_secrets_file(args.client_secrets, scopes=scopes)
    creds = flow.run_local_server(
        port=0,
        access_type="offline",
        prompt="consent",
        open_browser=not args.no_browser,
    )

    if not creds.refresh_token:
        print(
            "ERROR: No refresh_token returned. Revoke this app in your Google Account "
            "Security settings and re-run with prompt='consent'.",
            file=sys.stderr,
        )
        return 1

    suffix = "" if args.slot == 1 else f"_{args.slot}"
    refresh_key = f"YT_REFRESH_TOKEN{suffix}"
    drive_key = f"GDRIVE_FOLDER_ID{suffix}"

    print("=" * 68)
    print(f"SUCCESS! Add these values to GitHub Repository Secrets (Slot #{args.slot}):")
    print("  Repo -> Settings -> Secrets and variables -> Actions")
    print("=" * 68)
    if args.slot == 1:
        print(f"YT_CLIENT_ID         = {creds.client_id}")
        print(f"YT_CLIENT_SECRET     = {creds.client_secret}")
    print(f"{refresh_key:<20} = {creds.refresh_token}")
    print(f"{drive_key:<20} = <paste Google Drive folder ID for this channel>")
    print("=" * 68)
    print(
        "Reminder: Do NOT paste these in chat or commit them to git. "
        "Make sure OAuth Consent Screen is set to 'In production' to avoid 7-day expiry.\n"
        f"Next, run the 'Sync YouTube Channels' workflow (or click Add channel in controls.html) "
        f"so the new channel appears automatically and daily uploads start."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
