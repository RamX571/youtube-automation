"""Optional direct YouTube Data API v3 & Google Drive API fallback.

Activated automatically when YT_CLIENT_ID, YT_CLIENT_SECRET, and YT_REFRESH_TOKEN
(or workspace-specific secret env vars) are present in the MCP server environment.
Reuses existing repository helpers in src/.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any

from .github_bridge import redact_secrets

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


class DirectAPIError(RuntimeError):
    """Error raised when a direct YouTube or Drive API call fails."""


class YouTubeDirectClient:
    """Thin wrapper over src.google_clients & src.drive_source for MCP tools."""

    def __init__(self, *, repo_root: Path | None = None, env: dict[str, str] | None = None) -> None:
        self.repo_root = repo_root or REPO_ROOT
        self.env = os.environ if env is None else env

    def _secrets(self) -> list[str]:
        vals = []
        for k, v in self.env.items():
            if any(token in k.upper() for token in ("SECRET", "TOKEN", "API_KEY")):
                if v and len(v) >= 8:
                    vals.append(v)
        return vals

    def is_youtube_configured(self, workspace_id: str | None = None) -> bool:
        from src.config import load_settings

        settings = load_settings(repo_root=self.repo_root, workspace_id=workspace_id, env=dict(self.env))
        cid = (self.env.get(settings.client_id_secret) or self.env.get("YT_CLIENT_ID") or "").strip()
        csec = (
            self.env.get(settings.client_secret_secret)
            or self.env.get("YT_CLIENT_SECRET")
            or ""
        ).strip()
        rtok = (
            self.env.get(settings.refresh_token_secret)
            or self.env.get("YT_REFRESH_TOKEN")
            or ""
        ).strip()
        return bool(cid and csec and rtok)

    def is_drive_configured(self, workspace_id: str | None = None) -> bool:
        from src.config import load_settings

        settings = load_settings(repo_root=self.repo_root, workspace_id=workspace_id, env=dict(self.env))
        return bool(self.is_youtube_configured(workspace_id) and settings.gdrive_folder_id)

    def _get_credentials(self, workspace_id: str | None = None) -> tuple[Any, Any]:
        from src.config import load_settings
        from src.google_clients import get_oauth_credentials

        settings = load_settings(repo_root=self.repo_root, workspace_id=workspace_id, env=dict(self.env))
        creds = get_oauth_credentials(
            dict(self.env),
            client_id_key=settings.client_id_secret,
            client_secret_key=settings.client_secret_secret,
            refresh_token_key=settings.refresh_token_secret,
        )
        return creds, settings

    def get_channel_info(self, workspace_id: str | None = None) -> dict[str, Any]:
        """Fetch live channel stats via YouTube Data API v3 channels.list(mine=True)."""
        try:
            from src.google_clients import build_youtube_client

            creds, _ = self._get_credentials(workspace_id)
            yt = build_youtube_client(creds)
            resp = (
                yt.channels()
                .list(part="snippet,statistics,contentDetails", mine=True)
                .execute()
            )
            items = resp.get("items", [])
            if not items:
                raise DirectAPIError("No YouTube channel found for the configured OAuth token.")
            ch = items[0]
            snippet = ch.get("snippet", {})
            stats = ch.get("statistics", {})
            uploads_playlist = (
                ch.get("contentDetails", {})
                .get("relatedPlaylists", {})
                .get("uploads")
            )
            return {
                "channel_id": ch.get("id"),
                "title": snippet.get("title"),
                "custom_url": snippet.get("customUrl"),
                "subscribers": stats.get("subscriberCount"),
                "views": stats.get("viewCount"),
                "video_count": stats.get("videoCount"),
                "uploads_playlist_id": uploads_playlist,
            }
        except DirectAPIError:
            raise
        except Exception as exc:
            raise DirectAPIError(
                f"YouTube API channels.list failed: {redact_secrets(str(exc), self._secrets())}"
            ) from None

    def list_recent_videos(
        self,
        *,
        max_results: int = 10,
        workspace_id: str | None = None,
    ) -> list[dict[str, Any]]:
        """List recent uploaded videos from the authenticated channel."""
        try:
            from src.google_clients import build_youtube_client

            creds, _ = self._get_credentials(workspace_id)
            yt = build_youtube_client(creds)
            ch_resp = yt.channels().list(part="contentDetails", mine=True).execute()
            items = ch_resp.get("items", [])
            if not items:
                return []
            playlist_id = (
                items[0].get("contentDetails", {}).get("relatedPlaylists", {}).get("uploads")
            )
            if not playlist_id:
                return []

            limit = max(1, min(int(max_results), 50))
            pl_resp = (
                yt.playlistItems()
                .list(part="contentDetails", playlistId=playlist_id, maxResults=limit)
                .execute()
            )
            video_ids = [
                it.get("contentDetails", {}).get("videoId")
                for it in pl_resp.get("items", [])
                if it.get("contentDetails", {}).get("videoId")
            ]
            if not video_ids:
                return []

            v_resp = (
                yt.videos()
                .list(part="snippet,status,statistics", id=",".join(video_ids))
                .execute()
            )
            results = []
            for vid in v_resp.get("items", []):
                sn = vid.get("snippet", {})
                st = vid.get("status", {})
                stat = vid.get("statistics", {})
                results.append(
                    {
                        "video_id": vid.get("id"),
                        "url": f"https://www.youtube.com/watch?v={vid.get('id')}",
                        "title": sn.get("title"),
                        "published_at": sn.get("publishedAt"),
                        "privacy_status": st.get("privacyStatus"),
                        "publish_at": st.get("publishAt"),
                        "views": stat.get("viewCount"),
                        "likes": stat.get("likeCount"),
                        "comments": stat.get("commentCount"),
                    }
                )
            return results
        except Exception as exc:
            raise DirectAPIError(
                f"YouTube API list_recent_videos failed: {redact_secrets(str(exc), self._secrets())}"
            ) from None

    def list_drive_pending(
        self,
        *,
        limit: int = 25,
        workspace_id: str | None = None,
    ) -> list[dict[str, Any]]:
        """List pending videos waiting in the configured Google Drive folder."""
        try:
            from src.drive_source import select_pending_drive_videos
            from src.google_clients import build_drive_client
            from src.state import UploadState

            creds, settings = self._get_credentials(workspace_id)
            if not settings.gdrive_folder_id:
                raise DirectAPIError("GDRIVE_FOLDER_ID is not configured.")
            drive = build_drive_client(creds)
            state = UploadState.load(settings.state_path)
            pending = select_pending_drive_videos(
                drive,
                settings.gdrive_folder_id,
                state,
                exclude_folder_ids={settings.gdrive_posted_folder_id}
                if settings.gdrive_posted_folder_id
                else None,
            )
            cap = max(1, min(int(limit), 100))
            return [
                {
                    "drive_file_id": item.file_id,
                    "name": item.name,
                    "folder_path": item.folder_path,
                    "mime_type": item.mime_type,
                    "size_bytes": item.size_bytes,
                    "has_sidecar_json": item.sidecar_json_id is not None,
                    "has_thumbnail": item.thumbnail_id is not None,
                    "created_time": item.created_time,
                }
                for item in pending[:cap]
            ]
        except DirectAPIError:
            raise
        except Exception as exc:
            raise DirectAPIError(
                f"Drive API pending listing failed: {redact_secrets(str(exc), self._secrets())}"
            ) from None

    def update_video_metadata(
        self,
        *,
        video_id: str,
        title: str | None = None,
        description: str | None = None,
        tags: list[str] | None = None,
        privacy_status: str | None = None,
        workspace_id: str | None = None,
    ) -> dict[str, Any]:
        """Update an existing YouTube video's title, description, tags, or privacy status."""
        if privacy_status and privacy_status not in {"public", "unlisted", "private"}:
            raise DirectAPIError("privacy_status must be one of: public, unlisted, private")
        try:
            from src.google_clients import build_youtube_client

            creds, _ = self._get_credentials(workspace_id)
            yt = build_youtube_client(creds)

            current_resp = yt.videos().list(part="snippet,status", id=video_id).execute()
            items = current_resp.get("items", [])
            if not items:
                raise DirectAPIError(f"Video '{video_id}' not found.")

            item = items[0]
            snippet = dict(item.get("snippet", {}))
            status = dict(item.get("status", {}))
            parts: list[str] = []

            if title is not None or description is not None or tags is not None:
                if title is not None:
                    snippet["title"] = title[:100]
                if description is not None:
                    snippet["description"] = description
                if tags is not None:
                    snippet["tags"] = tags
                parts.append("snippet")

            if privacy_status is not None:
                status["privacyStatus"] = privacy_status
                parts.append("status")

            if not parts:
                raise DirectAPIError(
                    "Provide at least one field to update: title, description, tags, or privacy_status."
                )

            body: dict[str, Any] = {"id": video_id}
            if "snippet" in parts:
                body["snippet"] = {
                    "title": snippet.get("title", ""),
                    "description": snippet.get("description", ""),
                    "categoryId": snippet.get("categoryId", "22"),
                }
                if "tags" in snippet:
                    body["snippet"]["tags"] = snippet["tags"]
                if "defaultLanguage" in snippet:
                    body["snippet"]["defaultLanguage"] = snippet["defaultLanguage"]
            if "status" in parts:
                body["status"] = {"privacyStatus": status["privacyStatus"]}

            updated = yt.videos().update(part=",".join(parts), body=body).execute()
            return {
                "video_id": updated.get("id", video_id),
                "url": f"https://www.youtube.com/watch?v={video_id}",
                "updated_parts": parts,
                "title": updated.get("snippet", {}).get("title"),
                "privacy_status": updated.get("status", {}).get("privacyStatus"),
            }
        except DirectAPIError:
            raise
        except Exception as exc:
            raise DirectAPIError(
                f"YouTube API videos.update failed: {redact_secrets(str(exc), self._secrets())}"
            ) from None
