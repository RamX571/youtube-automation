"""Google OAuth 2.0 credential helpers for YouTube Data API v3 and Google Drive API."""

from __future__ import annotations

import os
from typing import Any

TOKEN_URI = "https://oauth2.googleapis.com/token"


def get_oauth_credentials(
    env: dict[str, str] | None = None,
    *,
    client_id_key: str = "YT_CLIENT_ID",
    client_secret_key: str = "YT_CLIENT_SECRET",
    refresh_token_key: str = "YT_REFRESH_TOKEN",
) -> Any:
    """Build and refresh OAuth2 Credentials from environment variables.

    Supports multi-channel workspaces via custom secret key names with safe
    fallback to default YT_CLIENT_ID / YT_CLIENT_SECRET / YT_REFRESH_TOKEN.
    Never prints or embeds credential values in raised exceptions.
    """
    from google.auth.transport.requests import Request
    from google.oauth2.credentials import Credentials

    environ = os.environ if env is None else env
    client_id = str(environ.get(client_id_key) or (environ.get("YT_CLIENT_ID") if client_id_key == "YT_CLIENT_ID" else "") or "").strip()
    client_secret = str(
        environ.get(client_secret_key)
        or (environ.get("YT_CLIENT_SECRET") if client_secret_key == "YT_CLIENT_SECRET" else "")
        or ""
    ).strip()
    refresh_token = str(
        environ.get(refresh_token_key)
        or (environ.get("YT_REFRESH_TOKEN") if refresh_token_key == "YT_REFRESH_TOKEN" else "")
        or ""
    ).strip()

    missing = [
        name
        for name, val in (
            (client_id_key, client_id),
            (client_secret_key, client_secret),
            (refresh_token_key, refresh_token),
        )
        if not val
    ]
    if missing:
        raise RuntimeError(
            f"Missing required OAuth environment variables / GitHub Secrets: {', '.join(missing)}"
        )

    creds = Credentials(
        token=None,
        refresh_token=refresh_token,
        token_uri=TOKEN_URI,
        client_id=client_id,
        client_secret=client_secret,
    )
    creds.refresh(Request())
    return creds


def build_youtube_client(credentials: Any) -> Any:
    """Build an authorized YouTube Data API v3 client."""
    from googleapiclient.discovery import build

    return build("youtube", "v3", credentials=credentials, cache_discovery=False)


def build_drive_client(credentials: Any) -> Any:
    """Build an authorized Google Drive API v3 client."""
    from googleapiclient.discovery import build

    return build("drive", "v3", credentials=credentials, cache_discovery=False)
