"""MCP Server for RamX571/youtube-automation (Remote Streamable HTTP + Local stdio).

Compatible with Gemini, Claude, and ChatGPT remote MCP connectors via stateless
Streamable HTTP (/mcp) with Bearer / X-API-Key authentication.
"""

from __future__ import annotations

import hmac
import json
import os
from pathlib import Path
from typing import Any

from mcp.server.mcpserver import MCPServer
from mcp.server.transport_security import TransportSecuritySettings
from mcp.types import ToolAnnotations
from starlette.middleware.cors import CORSMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from . import __version__
from .direct_api import DirectAPIError, YouTubeDirectClient
from .github_bridge import DEFAULT_WORKFLOW, GitHubBridge, GitHubBridgeError, redact_secrets

REPO_ROOT = Path(__file__).resolve().parent.parent
ALLOWED_SOURCES = {"auto", "drive", "local", "url"}
ALLOWED_PRIVACY = {"", "private", "unlisted", "public"}

READ_ONLY_ANNOTATIONS = ToolAnnotations(
    readOnlyHint=True,
    destructiveHint=False,
    idempotentHint=True,
    openWorldHint=True,
)
DISPATCH_ANNOTATIONS = ToolAnnotations(
    readOnlyHint=False,
    destructiveHint=False,
    idempotentHint=False,
    openWorldHint=True,
)
UPDATE_ANNOTATIONS = ToolAnnotations(
    readOnlyHint=False,
    destructiveHint=False,
    idempotentHint=True,
    openWorldHint=True,
)


def _json_text(payload: Any) -> str:
    return json.dumps(payload, indent=2, ensure_ascii=False)


def _mode_summary(bridge: GitHubBridge, direct: YouTubeDirectClient) -> str:
    gh_ok = bridge.configured
    yt_ok = direct.is_youtube_configured()
    if gh_ok and yt_ok:
        return "dual (github_bridge + direct_api)"
    if gh_ok:
        return "github_bridge"
    if yt_ok:
        return "direct_api"
    return "local_state"


def _parse_csv_env(name: str, default: list[str]) -> list[str]:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return list(default)
    return [item.strip() for item in raw.split(",") if item.strip()]


class BearerAuthMiddleware:
    """Pure ASGI auth middleware supporting Authorization: Bearer and X-API-Key.

    Leaves /health and OPTIONS preflight requests accessible so cloud health checks
    and browser CORS preflights work cleanly.
    """

    def __init__(self, app: ASGIApp, token: str, public_paths: set[str] | None = None) -> None:
        self.app = app
        self.token = token
        self.public_paths = public_paths or {"/health"}

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")
        method = scope.get("method", "").upper()
        if path in self.public_paths or method == "OPTIONS":
            await self.app(scope, receive, send)
            return

        headers = {
            k.decode("latin-1").lower(): v.decode("latin-1")
            for k, v in scope.get("headers", [])
        }
        provided = ""
        auth_header = headers.get("authorization", "")
        if auth_header.lower().startswith("bearer "):
            provided = auth_header[7:].strip()
        if not provided:
            provided = headers.get("x-api-key", "").strip()

        if not provided or not hmac.compare_digest(provided, self.token):
            response = JSONResponse(
                {
                    "error": "unauthorized",
                    "message": "Provide a valid Authorization: Bearer <MCP_AUTH_TOKEN> or X-API-Key header.",
                },
                status_code=401,
                headers={"WWW-Authenticate": "Bearer"},
            )
            await response(scope, receive, send)
            return

        await self.app(scope, receive, send)


def create_server(
    *,
    bridge: GitHubBridge | None = None,
    direct: YouTubeDirectClient | None = None,
    repo_root: Path | None = None,
) -> MCPServer:
    """Create and configure the YouTube Automation MCPServer instance."""
    root = repo_root or REPO_ROOT
    gh = bridge or GitHubBridge(repo_root=root)
    yt = direct or YouTubeDirectClient(repo_root=root)

    mcp = MCPServer(
        name="youtube-automation",
        title="YouTube Automation MCP",
        description=(
            "Control and monitor RamX571/youtube-automation (daily YouTube video & Shorts "
            "uploads, 4K FFmpeg upscaling, upload history, Drive queue, and GitHub Actions)."
        ),
        instructions=(
            "Use read-only tools first (get_automation_status, list_channels, list_uploads, "
            "list_workflow_runs) before triggering uploads. "
            "trigger_youtube_upload defaults to dry_run=true for safety; only set dry_run=false "
            "when the user explicitly wants to upload or schedule a real video."
        ),
        version=__version__,
    )

    @mcp.custom_route("/health", methods=["GET"])
    async def health(_request: Request) -> JSONResponse:
        return JSONResponse(
            {
                "status": "ok",
                "service": "youtube-automation-mcp",
                "version": __version__,
                "repository": gh.repository,
                "mode": _mode_summary(gh, yt),
                "auth_required": bool(os.environ.get("MCP_AUTH_TOKEN", "").strip()),
                "github_bridge_configured": gh.configured,
                "direct_youtube_configured": yt.is_youtube_configured(),
                "direct_drive_configured": yt.is_drive_configured(),
            }
        )

    @mcp.tool(
        name="get_automation_status",
        description=(
            "Get overall status of the YouTube automation pipeline: active mode, "
            "channel config, settings, total uploads, latest upload, and recent workflow runs."
        ),
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def get_automation_status() -> str:
        settings, settings_src = gh.read_json_file("config/settings.json", default={})
        channels_cfg, channels_src = gh.read_json_file("config/channels.json", default={})
        uploaded_cfg, uploads_src = gh.read_json_file("state/uploaded.json", default={"uploads": []})

        uploads = uploaded_cfg.get("uploads", []) if isinstance(uploaded_cfg, dict) else []
        latest_upload = uploads[-1] if uploads else None

        recent_runs: list[dict[str, Any]] = []
        runs_note: str | None = None
        if gh.configured:
            try:
                recent_runs = gh.list_workflow_runs(DEFAULT_WORKFLOW, limit=5)
            except GitHubBridgeError as exc:
                runs_note = redact_secrets(str(exc))
        else:
            runs_note = "Set GITHUB_TOKEN to fetch live GitHub Actions workflow runs."

        payload = {
            "repository": gh.repository,
            "branch": gh.branch,
            "mode": _mode_summary(gh, yt),
            "capabilities": {
                "github_bridge": gh.configured,
                "direct_youtube_api": yt.is_youtube_configured(),
                "direct_drive_api": yt.is_drive_configured(),
            },
            "sources": {
                "settings": settings_src,
                "channels": channels_src,
                "uploads": uploads_src,
            },
            "active_channel_id": (channels_cfg or {}).get("activeChannelId"),
            "configured_channels": len((channels_cfg or {}).get("channels", [])),
            "settings_summary": {
                "timezone": (settings or {}).get("timezone"),
                "daily_limit": (settings or {}).get("daily_limit"),
                "default_privacy_status": (settings or {}).get("default_privacy_status"),
                "upscale_4k": (settings or {}).get("upscale_4k"),
                "drive_replace_original": (settings or {}).get("drive_replace_original"),
                "source_mode": (settings or {}).get("source_mode"),
            },
            "uploads_total": len(uploads),
            "latest_upload": latest_upload,
            "recent_workflow_runs": recent_runs,
        }
        if runs_note:
            payload["workflow_runs_note"] = runs_note
        return _json_text(payload)

    @mcp.tool(
        name="list_channels",
        description=(
            "List configured YouTube channels and workspaces (secret names only, never values). "
            "Includes live YouTube channel stats when direct OAuth credentials are configured."
        ),
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def list_channels() -> str:
        channels_cfg, ch_src = gh.read_json_file("config/channels.json", default={})
        workspaces_cfg, ws_src = gh.read_json_file("config/workspaces.json", default={})

        live_channel: dict[str, Any] | None = None
        live_error: str | None = None
        if yt.is_youtube_configured():
            try:
                live_channel = yt.get_channel_info()
            except DirectAPIError as exc:
                live_error = redact_secrets(str(exc))

        result: dict[str, Any] = {
            "sources": {"channels": ch_src, "workspaces": ws_src},
            "active_channel_id": (channels_cfg or {}).get("activeChannelId"),
            "channels": (channels_cfg or {}).get("channels", []),
            "active_workspace_id": (workspaces_cfg or {}).get("activeWorkspaceId"),
            "workspaces": (workspaces_cfg or {}).get("workspaces", []),
            "live_active_channel": live_channel,
        }
        if live_error:
            result["live_error"] = live_error
        return _json_text(result)

    @mcp.tool(
        name="list_uploads",
        description="List uploaded/scheduled videos from state/uploaded.json.",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def list_uploads(
        limit: int = 20,
        channel_name: str = "",
        privacy_status: str = "",
    ) -> str:
        data, src = gh.read_json_file("state/uploaded.json", default={"uploads": []})
        uploads = list((data or {}).get("uploads", []))

        ch_filter = channel_name.strip().lower()
        priv_filter = privacy_status.strip().lower()
        if ch_filter:
            uploads = [
                u for u in uploads if ch_filter in str(u.get("channel_name", "")).lower()
            ]
        if priv_filter:
            uploads = [
                u for u in uploads if str(u.get("privacy_status", "")).lower() == priv_filter
            ]

        cap = max(1, min(int(limit), 100))
        uploads_newest_first = list(reversed(uploads))[:cap]
        return _json_text(
            {
                "source": src,
                "total_matching": len(uploads),
                "returned": len(uploads_newest_first),
                "uploads": uploads_newest_first,
            }
        )

    @mcp.tool(
        name="list_pending_queue",
        description=(
            "List pending videos waiting for upload in Google Drive (when direct Drive OAuth "
            "env vars are set) and/or the local queue/pending directory."
        ),
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def list_pending_queue(limit: int = 25, workspace_id: str = "") -> str:
        pending_dir = root / "queue" / "pending"
        local_files = []
        if pending_dir.exists():
            local_files = sorted(
                f.name for f in pending_dir.iterdir() if f.is_file() and f.name != ".gitkeep"
            )

        payload: dict[str, Any] = {
            "local_queue_files": local_files,
            "drive_pending": None,
        }
        ws = workspace_id.strip() or None
        if yt.is_drive_configured(ws):
            try:
                payload["drive_pending"] = yt.list_drive_pending(limit=limit, workspace_id=ws)
            except DirectAPIError as exc:
                payload["drive_error"] = redact_secrets(str(exc))
        else:
            payload["drive_note"] = (
                "Direct Drive listing requires YT_CLIENT_ID, YT_CLIENT_SECRET, YT_REFRESH_TOKEN, "
                "and GDRIVE_FOLDER_ID in MCP server env. Otherwise use trigger_youtube_upload "
                "with dry_run=true to validate the Drive queue via GitHub Actions."
            )
        return _json_text(payload)

    @mcp.tool(
        name="list_youtube_videos",
        description=(
            "Fetch latest videos/Shorts directly from YouTube Data API v3 when direct OAuth is "
            "configured; otherwise falls back to state/uploaded.json."
        ),
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def list_youtube_videos(max_results: int = 10, workspace_id: str = "") -> str:
        ws = workspace_id.strip() or None
        if yt.is_youtube_configured(ws):
            try:
                videos = yt.list_recent_videos(max_results=max_results, workspace_id=ws)
                return _json_text(
                    {
                        "source": "youtube_data_api_v3",
                        "count": len(videos),
                        "videos": videos,
                    }
                )
            except DirectAPIError as exc:
                return _json_text({"error": redact_secrets(str(exc))})

        data, src = gh.read_json_file("state/uploaded.json", default={"uploads": []})
        uploads = list(reversed((data or {}).get("uploads", [])))[: max(1, min(int(max_results), 50))]
        return _json_text(
            {
                "source": f"fallback:{src}",
                "note": "Direct YouTube OAuth env vars are not set; showing uploaded ledger instead.",
                "count": len(uploads),
                "videos": uploads,
            }
        )

    @mcp.tool(
        name="list_workflow_runs",
        description="List recent GitHub Actions runs for daily-upload.yml.",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def list_workflow_runs(limit: int = 10, status: str = "") -> str:
        try:
            runs = gh.list_workflow_runs(
                DEFAULT_WORKFLOW,
                limit=limit,
                status=status.strip() or None,
            )
            return _json_text(
                {
                    "repository": gh.repository,
                    "workflow": DEFAULT_WORKFLOW,
                    "count": len(runs),
                    "runs": runs,
                }
            )
        except GitHubBridgeError as exc:
            return _json_text({"error": redact_secrets(str(exc))})

    @mcp.tool(
        name="get_workflow_run",
        description="Get detailed status and job steps for a specific GitHub Actions run ID.",
        annotations=READ_ONLY_ANNOTATIONS,
    )
    def get_workflow_run(run_id: int) -> str:
        try:
            return _json_text(gh.get_workflow_run(run_id))
        except GitHubBridgeError as exc:
            return _json_text({"error": redact_secrets(str(exc))})

    @mcp.tool(
        name="trigger_youtube_upload",
        description=(
            "Trigger the daily-upload.yml GitHub Actions pipeline (Google Drive -> FFmpeg 4K "
            "upscale -> replace Drive file -> YouTube upload/schedule). Defaults to dry_run=true "
            "for safety; checks for active overlapping runs before dispatching."
        ),
        annotations=DISPATCH_ANNOTATIONS,
    )
    def trigger_youtube_upload(
        source: str = "drive",
        dry_run: bool = True,
        upscale_4k: bool = True,
        unlimited: bool = False,
        workspace_id: str = "",
        video_url: str = "",
        folder_id: str = "",
        title: str = "",
        privacy_status: str = "",
        publish_at: str = "",
        force: bool = False,
        allow_concurrent: bool = False,
    ) -> str:
        norm_source = source.strip().lower()
        if norm_source not in ALLOWED_SOURCES:
            return _json_text(
                {
                    "error": f"Invalid source '{source}'. Allowed: {sorted(ALLOWED_SOURCES)}"
                }
            )
        norm_privacy = privacy_status.strip().lower()
        if norm_privacy not in ALLOWED_PRIVACY:
            return _json_text(
                {
                    "error": (
                        f"Invalid privacy_status '{privacy_status}'. "
                        "Allowed: '', 'private', 'unlisted', 'public'."
                    )
                }
            )
        if norm_source == "url" and not video_url.strip():
            return _json_text({"error": "video_url is required when source='url'."})

        inputs: dict[str, Any] = {
            "source": norm_source,
            "upscale_4k": bool(upscale_4k),
            "unlimited": bool(unlimited),
            "dry_run": bool(dry_run),
            "force": bool(force),
        }
        if workspace_id.strip():
            inputs["workspace_id"] = workspace_id.strip()
        if video_url.strip():
            inputs["video_url"] = video_url.strip()
        if folder_id.strip():
            inputs["folder_id"] = folder_id.strip()
        if title.strip():
            inputs["title"] = title.strip()
        if norm_privacy:
            inputs["privacy_status"] = norm_privacy
        if publish_at.strip():
            inputs["publish_at"] = publish_at.strip()

        try:
            result = gh.dispatch_workflow(
                DEFAULT_WORKFLOW,
                inputs=inputs,
                allow_concurrent=allow_concurrent,
            )
            return _json_text(result)
        except GitHubBridgeError as exc:
            return _json_text({"error": redact_secrets(str(exc))})

    @mcp.tool(
        name="update_video_metadata",
        description=(
            "Update an existing YouTube video's title, description, tags, or privacy status "
            "directly via YouTube Data API v3 (requires direct OAuth env vars)."
        ),
        annotations=UPDATE_ANNOTATIONS,
    )
    def update_video_metadata(
        video_id: str,
        title: str | None = None,
        description: str | None = None,
        tags: list[str] | None = None,
        privacy_status: str | None = None,
        workspace_id: str = "",
    ) -> str:
        ws = workspace_id.strip() or None
        if not yt.is_youtube_configured(ws):
            return _json_text(
                {
                    "error": (
                        "Direct YouTube OAuth credentials (YT_CLIENT_ID, YT_CLIENT_SECRET, "
                        "YT_REFRESH_TOKEN) are not configured on this MCP server."
                    )
                }
            )
        try:
            updated = yt.update_video_metadata(
                video_id=video_id.strip(),
                title=title,
                description=description,
                tags=tags,
                privacy_status=privacy_status.strip().lower() if privacy_status else None,
                workspace_id=ws,
            )
            return _json_text(updated)
        except DirectAPIError as exc:
            return _json_text({"error": redact_secrets(str(exc))})

    @mcp.resource("youtube://config/channels", mime_type="application/json")
    def resource_channels() -> str:
        data, _ = gh.read_json_file("config/channels.json", default={})
        return _json_text(data)

    @mcp.resource("youtube://config/settings", mime_type="application/json")
    def resource_settings() -> str:
        data, _ = gh.read_json_file("config/settings.json", default={})
        return _json_text(data)

    @mcp.resource("youtube://state/uploads", mime_type="application/json")
    def resource_uploads() -> str:
        data, _ = gh.read_json_file("state/uploaded.json", default={"uploads": []})
        return _json_text(data)

    return mcp


def build_http_app(
    *,
    auth_token: str | None = None,
    allow_unauthenticated: bool = False,
    bridge: GitHubBridge | None = None,
    direct: YouTubeDirectClient | None = None,
    repo_root: Path | None = None,
) -> ASGIApp:
    """Build the stateless Streamable HTTP ASGI app with optional Bearer auth & CORS."""
    token = (auth_token if auth_token is not None else os.environ.get("MCP_AUTH_TOKEN", "")).strip()
    allow_no_auth = allow_unauthenticated or (
        os.environ.get("MCP_ALLOW_UNAUTHENTICATED", "").strip().lower() in {"1", "true", "yes"}
    )
    if not token and not allow_no_auth:
        raise RuntimeError(
            "MCP_AUTH_TOKEN is required for remote HTTP transport. "
            "Generate a strong random token and set MCP_AUTH_TOKEN, or explicitly set "
            "MCP_ALLOW_UNAUTHENTICATED=true only behind an authenticated proxy."
        )

    allowed_hosts_raw = os.environ.get("MCP_ALLOWED_HOSTS", "").strip()
    if allowed_hosts_raw == "*":
        transport_security = TransportSecuritySettings(enable_dns_rebinding_protection=False)
    elif allowed_hosts_raw:
        hosts = _parse_csv_env("MCP_ALLOWED_HOSTS", [])
        origins = _parse_csv_env("MCP_ALLOWED_ORIGINS", [])
        transport_security = TransportSecuritySettings(
            enable_dns_rebinding_protection=True,
            allowed_hosts=hosts,
            allowed_origins=origins,
            validate_origin=bool(origins),
        )
    else:
        # Remote connectors (ChatGPT, Claude, Gemini) call through cloud reverse proxies
        # (Cloud Run, Render, Railway, Fly) with dynamic Host headers. Auth is enforced via
        # MCP_AUTH_TOKEN unless explicitly disabled.
        transport_security = TransportSecuritySettings(enable_dns_rebinding_protection=False)

    mcp = create_server(bridge=bridge, direct=direct, repo_root=repo_root)
    app: ASGIApp = mcp.streamable_http_app(
        streamable_http_path="/mcp",
        stateless_http=True,
        json_response=True,
        transport_security=transport_security,
        host="0.0.0.0",
    )

    cors_origins = _parse_csv_env("MCP_ALLOWED_ORIGINS", ["*"])
    app = CORSMiddleware(
        app,
        allow_origins=cors_origins,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=[
            "Authorization",
            "Content-Type",
            "X-API-Key",
            "Mcp-Session-Id",
            "Mcp-Protocol-Version",
        ],
        expose_headers=["Mcp-Session-Id", "Mcp-Protocol-Version"],
    )

    if token:
        app = BearerAuthMiddleware(app, token=token, public_paths={"/health"})

    return app
