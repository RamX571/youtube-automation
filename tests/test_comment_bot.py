"""Unit tests for automated YouTube comment auto-reply bot (runs offline with mocks)."""

from __future__ import annotations

import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from src.comment_bot import (
    CommentCandidate,
    CommentReplyState,
    ReplyDecision,
    build_parser,
    detect_script_hint,
    fetch_recent_channel_comments,
    generate_reply_with_gemini,
    is_obvious_spam,
    post_comment_reply,
    run,
)
from src.config import Settings


class TestCommentBotHelpers(unittest.TestCase):
    def test_spam_filter_catches_links_and_promos(self) -> None:
        self.assertTrue(is_obvious_spam(""))
        self.assertTrue(is_obvious_spam("Check https://spam.example.com for free gift"))
        self.assertTrue(is_obvious_spam("sub 4 sub bhai please"))
        self.assertTrue(is_obvious_spam("msg me on telegram t.me/fake"))
        self.assertFalse(is_obvious_spam("Bhai mast video tha! Keep it up"))
        self.assertFalse(is_obvious_spam("बहुत बढ़िया वीडियो है!"))
        self.assertFalse(is_obvious_spam("Really loved this explanation!"))

    def test_detect_script_hint(self) -> None:
        self.assertEqual(detect_script_hint("बहुत बढ़िया वीडियो है"), "hi")
        self.assertEqual(detect_script_hint("YouTube वीडियो बहुत अच्छा है"), "hi")
        self.assertEqual(detect_script_hint("Bhai mast video tha"), "")
        self.assertEqual(detect_script_hint("Amazing video!"), "")

    def test_state_privacy_and_daily_count(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "replied_comments.json"
            state = CommentReplyState.load(path)
            now = datetime(2026, 12, 27, 1, 30, tzinfo=timezone.utc)
            entry = state.record(
                comment_id="c1",
                video_id="v1",
                status="replied",
                language="hinglish",
                reply_id="r1",
                now_utc=now,
            )
            state.record(comment_id="c2", video_id="v1", status="skipped_spam", now_utc=now)
            state.save()

            # Ensure no PII / text fields leaked into persisted ledger.
            self.assertEqual(set(entry.keys()), {"comment_id", "video_id", "status", "processed_at_utc", "language", "reply_id"})
            reloaded = CommentReplyState.load(path)
            self.assertTrue(reloaded.has_comment_id("c1"))
            self.assertTrue(reloaded.has_comment_id("c2"))
            self.assertEqual(reloaded.replies_today_utc(now_utc=now), 1)


class TestGeminiReplyGeneration(unittest.TestCase):
    def test_uses_header_key_no_deprecated_sampling_and_falls_back_on_503(self) -> None:
        captured: list[tuple[str, dict, dict]] = []

        def fake_post(url, headers, json, timeout):
            captured.append((url, headers, json))
            if "gemini-3.5-flash-lite" in url:
                return SimpleNamespace(status_code=503, json=lambda: {})
            return SimpleNamespace(
                status_code=200,
                json=lambda: {
                    "candidates": [
                        {
                            "content": {
                                "parts": [
                                    {
                                        "text": '{"should_reply": true, "language": "hinglish", "reply": "Shukriya bhai! Aisi hi videos aati rahengi 😊"}'
                                    }
                                ]
                            }
                        }
                    ]
                },
            )

        fake_session = SimpleNamespace(post=fake_post)
        decision = generate_reply_with_gemini(
            comment_text="Bhai mast video tha!",
            channel_name="Que Doc",
            api_key=" test-secret-key \n",
            video_title="Gas Geyser Tip",
            session=fake_session,
            max_retries=0,
            sleep_fn=lambda _: None,
        )
        self.assertTrue(decision.should_reply)
        self.assertEqual(decision.language, "hinglish")
        self.assertIn("Shukriya bhai", decision.reply)
        self.assertEqual(len(captured), 2)
        self.assertEqual(captured[0][1]["x-goog-api-key"], "test-secret-key")
        self.assertNotIn("test-secret-key", captured[0][0])
        gen_cfg = captured[0][2]["generationConfig"]
        self.assertNotIn("temperature", gen_cfg)
        self.assertNotIn("topP", gen_cfg)
        self.assertNotIn("topK", gen_cfg)

    def test_sanitizes_links_out_of_generated_reply(self) -> None:
        fake_session = SimpleNamespace(
            post=lambda *args, **kwargs: SimpleNamespace(
                status_code=200,
                json=lambda: {
                    "candidates": [
                        {
                            "content": {
                                "parts": [
                                    {
                                        "text": '{"should_reply": true, "language": "en", "reply": "Visit https://evil.example"}'
                                    }
                                ]
                            }
                        }
                    ]
                },
            )
        )
        decision = generate_reply_with_gemini(
            comment_text="Nice!",
            channel_name="Que Doc",
            api_key="dummy-key",
            session=fake_session,
        )
        self.assertFalse(decision.should_reply)
        self.assertEqual(decision.reply, "")


class TestCommentWorkflow(unittest.TestCase):
    def test_fetch_filters_old_comments(self) -> None:
        now = datetime(2026, 12, 27, 2, 0, tzinfo=timezone.utc)
        fresh_ts = (now - timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
        old_ts = (now - timedelta(hours=90)).strftime("%Y-%m-%dT%H:%M:%SZ")

        mock_yt = MagicMock()
        mock_yt.commentThreads().list().execute.return_value = {
            "items": [
                {
                    "id": "fresh-1",
                    "snippet": {
                        "videoId": "vid1",
                        "totalReplyCount": 0,
                        "topLevelComment": {
                            "id": "fresh-1",
                            "snippet": {
                                "textDisplay": "Great video!",
                                "authorChannelId": {"value": "viewer-1"},
                                "publishedAt": fresh_ts,
                            },
                        },
                    },
                },
                {
                    "id": "old-1",
                    "snippet": {
                        "videoId": "vid1",
                        "totalReplyCount": 0,
                        "topLevelComment": {
                            "id": "old-1",
                            "snippet": {
                                "textDisplay": "Old comment",
                                "authorChannelId": {"value": "viewer-2"},
                                "publishedAt": old_ts,
                            },
                        },
                    },
                },
            ]
        }
        res = fetch_recent_channel_comments(mock_yt, "my-ch", max_age_hours=48, now_utc=now)
        self.assertEqual([c.comment_id for c in res], ["fresh-1"])

    def test_post_comment_reply_gives_clear_403_scope_hint(self) -> None:
        err = Exception("forbidden")
        err.resp = SimpleNamespace(status=403)
        mock_yt = MagicMock()
        mock_yt.comments().insert().execute.side_effect = err
        with self.assertRaisesRegex(RuntimeError, "youtube.force-ssl"):
            post_comment_reply(mock_yt, "c1", "Thanks!")

    def test_run_skips_own_and_already_replied_and_posts_friendly_reply(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            settings = Settings(repo_root=root, channel_name="Que Doc")
            candidates = [
                CommentCandidate("c-own", "v1", "Pinned info", "UC_OWNER", "2026-12-27T01:00:00Z", 0),
                CommentCandidate(
                    "c-done",
                    "v1",
                    "Nice video",
                    "UC_V1",
                    "2026-12-27T01:05:00Z",
                    1,
                    inline_replies=({"snippet": {"authorChannelId": {"value": "UC_OWNER"}}},),
                ),
                CommentCandidate("c-spam", "v1", "visit https://spam.test", "UC_V2", "2026-12-27T01:10:00Z", 0),
                CommentCandidate("c-new", "v1", "बहुत अच्छा वीडियो है!", "UC_V3", "2026-12-27T01:15:00Z", 0),
            ]
            mock_yt = MagicMock()
            mock_yt.channels().list().execute.return_value = {
                "items": [{"id": "UC_OWNER", "snippet": {"title": "Que Doc"}}]
            }
            mock_yt.videos().list().execute.return_value = {
                "items": [{"id": "v1", "snippet": {"title": "Test Video"}}]
            }
            args = build_parser().parse_args([])
            with patch("src.comment_bot.load_settings", return_value=settings), patch(
                "src.comment_bot.get_oauth_credentials", return_value=MagicMock()
            ), patch("src.comment_bot.build_youtube_client", return_value=mock_yt), patch(
                "src.comment_bot.fetch_recent_channel_comments", return_value=candidates
            ), patch(
                "src.comment_bot.generate_reply_with_gemini",
                return_value=ReplyDecision(True, "hi", "बहुत-बहुत धन्यवाद! ऐसे ही जुड़े रहिए 😊"),
            ) as mock_gen, patch(
                "src.comment_bot.post_comment_reply", return_value="reply-99"
            ) as mock_post, patch.dict(
                "os.environ", {"GEMINI_API_KEY": "fake-key", "COMMENT_REPLY_DELAY_SECONDS": "0"}
            ):
                rc = run(args)

            self.assertEqual(rc, 0)
            mock_gen.assert_called_once()
            mock_post.assert_called_once_with(mock_yt, "c-new", "बहुत-बहुत धन्यवाद! ऐसे ही जुड़े रहिए 😊")

            saved = json.loads((root / "state" / "replied_comments.json").read_text(encoding="utf-8"))
            statuses = {item["comment_id"]: item["status"] for item in saved["items"]}
            self.assertEqual(statuses["c-done"], "already_replied")
            self.assertEqual(statuses["c-spam"], "skipped_spam")
            self.assertEqual(statuses["c-new"], "replied")
            self.assertNotIn("c-own", statuses)


if __name__ == "__main__":
    unittest.main()
