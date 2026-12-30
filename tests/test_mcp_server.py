"""Unit tests for YouTube Automation remote MCP server (offline)."""

from __future__ import annotations

import asyncio
import json
import unittest
from pathlib import Path
from unittest.mock import MagicMock

from mcp_server.github_bridge import GitHubBridge, GitHubBridgeError, redact_secrets

try:
    from starlette.testclient import TestClient

    from mcp_server.direct_api import YouTubeDirectClient
    from mcp_server.server import build_http_app, create_server

    HAS_MCP = True
except ModuleNotFoundError:
    HAS_MCP = False

REPO_ROOT = Path(__file__).resolve().parent.parent


class TestRedaction(unittest.TestCase):
    def test_redacts_tokens(self) -> None:
        raw = (
            "token ghp_abcdefghijklmnopqrstuvwxyz123456 "
            "and ya29.a0AfH6SMBx1234567890abcdef "
            "and 1//0gAbCdEfGhIjKlMnOpQrStUvWxYz "
            "and Authorization: Bearer my-super-secret-value"
        )
        cleaned = redact_secrets(raw, ["my-super-secret-value"])
        self.assertNotIn("ghp_abcdefghijklmnopqrstuvwxyz123456", cleaned)
        self.assertNotIn("ya29.a0AfH6SMBx1234567890abcdef", cleaned)
        self.assertNotIn("1//0gAbCdEfGhIjKlMnOpQrStUvWxYz", cleaned)
        self.assertNotIn("my-super-secret-value", cleaned)


class TestGitHubBridge(unittest.TestCase):
    def test_read_json_falls_back_to_local_repo_without_token(self) -> None:
        bridge = GitHubBridge(token="", repository="RamX571/youtube-automation", repo_root=REPO_ROOT)
        self.assertFalse(bridge.configured)
        data, src = bridge.read_json_file("config/settings.json")
        self.assertEqual(src, "local_repo")
        self.assertIn("timezone", data)

    def test_dispatch_requires_token(self) -> None:
        bridge = GitHubBridge(token="", repository="RamX571/youtube-automation", repo_root=REPO_ROOT)
        with self.assertRaises(GitHubBridgeError):
            bridge.dispatch_workflow()

    def test_dispatch_blocks_concurrent_run(self) -> None:
        bridge = GitHubBridge(token="ghp_test_token_1234567890", repo_root=REPO_ROOT)
        bridge.has_active_run = MagicMock(  # type: ignore[method-assign]
            return_value={"id": 99, "run_number": 12, "status": "in_progress"}
        )
        result = bridge.dispatch_workflow("daily-upload.yml", inputs={"dry_run": True})
        self.assertFalse(result["dispatched"])
        self.assertEqual(result["reason"], "already_running")

    def test_dispatch_posts_normalized_inputs(self) -> None:
        mock_session = MagicMock()
        list_resp = MagicMock(status_code=200)
        list_resp.json.return_value = {"workflow_runs": []}
        dispatch_resp = MagicMock(status_code=204)
        mock_session.request.side_effect = [list_resp, list_resp, list_resp, dispatch_resp]

        bridge = GitHubBridge(
            token="ghp_test_token_1234567890",
            repository="RamX571/youtube-automation",
            branch="main",
            repo_root=REPO_ROOT,
            session=mock_session,
        )
        res = bridge.dispatch_workflow(
            "daily-upload.yml",
            inputs={"source": "drive", "dry_run": True, "upscale_4k": True, "unused": None},
        )
        self.assertTrue(res["dispatched"])
        self.assertEqual(
            res["inputs"],
            {"source": "drive", "dry_run": "true", "upscale_4k": "true"},
        )


@unittest.skipUnless(HAS_MCP, "mcp package not installed")
class TestYouTubeMCPServer(unittest.TestCase):
    def _make_server(self, *, token: str = "") -> tuple[object, GitHubBridge, YouTubeDirectClient]:
        bridge = GitHubBridge(token=token, repo_root=REPO_ROOT)
        direct = YouTubeDirectClient(repo_root=REPO_ROOT, env={})
        return create_server(bridge=bridge, direct=direct, repo_root=REPO_ROOT), bridge, direct

    def test_tools_and_resources_registered(self) -> None:
        mcp, _, _ = self._make_server()
        tools = asyncio.run(mcp.list_tools())
        tool_names = {t.name for t in tools}
        self.assertIn("get_automation_status", tool_names)
        self.assertIn("list_channels", tool_names)
        self.assertIn("list_uploads", tool_names)
        self.assertIn("list_pending_queue", tool_names)
        self.assertIn("list_youtube_videos", tool_names)
        self.assertIn("list_workflow_runs", tool_names)
        self.assertIn("get_workflow_run", tool_names)
        self.assertIn("trigger_youtube_upload", tool_names)
        self.assertIn("update_video_metadata", tool_names)

        resources = asyncio.run(mcp.list_resources())
        uris = {str(r.uri) for r in resources}
        self.assertIn("youtube://config/channels", uris)
        self.assertIn("youtube://config/settings", uris)
        self.assertIn("youtube://state/uploads", uris)

    @staticmethod
    def _extract_text(result: object) -> str:
        content = getattr(result, "content", result)
        return content[0].text  # type: ignore[index]

    def test_get_automation_status_and_list_uploads(self) -> None:
        mcp, _, _ = self._make_server()
        status_out = asyncio.run(mcp.call_tool("get_automation_status", {}))
        status = json.loads(self._extract_text(status_out))
        self.assertEqual(status["repository"], "RamX571/youtube-automation")
        self.assertEqual(status["mode"], "local_state")
        self.assertGreaterEqual(status["uploads_total"], 1)

        uploads_out = asyncio.run(mcp.call_tool("list_uploads", {"limit": 2}))
        uploads = json.loads(self._extract_text(uploads_out))
        self.assertLessEqual(uploads["returned"], 2)

    def test_trigger_youtube_upload_validation(self) -> None:
        mcp, bridge, _ = self._make_server(token="ghp_test_token_1234567890")
        bridge.dispatch_workflow = MagicMock(  # type: ignore[method-assign]
            return_value={"dispatched": True, "workflow": "daily-upload.yml"}
        )

        bad = asyncio.run(mcp.call_tool("trigger_youtube_upload", {"source": "url"}))
        self.assertIn("video_url is required", self._extract_text(bad))

        good = asyncio.run(
            mcp.call_tool("trigger_youtube_upload", {"source": "drive", "dry_run": True})
        )
        self.assertTrue(json.loads(self._extract_text(good))["dispatched"])

    def test_http_app_requires_auth_token_by_default(self) -> None:
        with self.assertRaises(RuntimeError):
            build_http_app(auth_token="", allow_unauthenticated=False)

    def test_http_health_and_auth_enforcement(self) -> None:
        bridge = GitHubBridge(token="", repo_root=REPO_ROOT)
        direct = YouTubeDirectClient(repo_root=REPO_ROOT, env={})
        app = build_http_app(auth_token="test-mcp-secret", bridge=bridge, direct=direct, repo_root=REPO_ROOT)
        with TestClient(app) as client:
            health = client.get("/health")
            self.assertEqual(health.status_code, 200)
            self.assertEqual(health.json()["status"], "ok")
            self.assertEqual(health.json()["service"], "youtube-automation-mcp")

            unauth = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "initialize"})
            self.assertEqual(unauth.status_code, 401)

            wrong = client.post(
                "/mcp",
                headers={"Authorization": "Bearer wrong-token"},
                json={"jsonrpc": "2.0", "id": 1, "method": "initialize"},
            )
            self.assertEqual(wrong.status_code, 401)

            init_payload = {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": "2025-03-26",
                    "capabilities": {},
                    "clientInfo": {"name": "test-client", "version": "1.0.0"},
                },
            }
            ok = client.post(
                "/mcp",
                headers={
                    "Authorization": "Bearer test-mcp-secret",
                    "Accept": "application/json, text/event-stream",
                },
                json=init_payload,
            )
            self.assertEqual(ok.status_code, 200)
            self.assertIn("youtube-automation", ok.text)

            api_key_ok = client.post(
                "/mcp",
                headers={
                    "X-API-Key": "test-mcp-secret",
                    "Accept": "application/json, text/event-stream",
                },
                json=init_payload,
            )
            self.assertEqual(api_key_ok.status_code, 200)


if __name__ == "__main__":
    unittest.main()
