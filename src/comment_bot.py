"""Automated YouTube comment auto-reply bot using YouTube Data API v3 and Gemini API."""

from __future__ import annotations

import argparse
import json
import logging
import os
import random
import re
import sys
import tempfile
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests

from .config import load_settings
from .google_clients import build_youtube_client, get_oauth_credentials

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger(__name__)

GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
FALLBACK_GEMINI_MODEL = "gemini-3.6-flash"
RETRIABLE_HTTP_STATUSES = {429, 500, 502, 503, 504}
MAX_REPLY_CHARS = 280
ALLOWED_LANGUAGES = {"en", "hinglish", "hi"}

SPAM_PATTERNS = (
    re.compile(r"https?://|www\.", re.IGNORECASE),
    re.compile(r"\bt\.me/|\bwa\.me/|\bbit\.ly/", re.IGNORECASE),
    re.compile(r"\b(sub\s*4\s*sub|sub\s*for\s*sub|follow\s*back|check\s+(out\s+)?my\s+channel)\b", re.IGNORECASE),
    re.compile(r"\b(whatsapp|telegram)\b.*\+?\d{7,}", re.IGNORECASE),
    re.compile(r"\b(free\s+crypto|earn\s+\$?\d+.*day|dm\s+me\s+on\s+insta)\b", re.IGNORECASE),
)

DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
ASCII_LETTER_RE = re.compile(r"[A-Za-z]")


@dataclass(frozen=True)
class CommentCandidate:
    """Single top-level YouTube comment eligible for auto-reply."""

    comment_id: str
    video_id: str
    text: str
    author_channel_id: str
    published_at_utc: str
    total_reply_count: int
    inline_replies: tuple[dict[str, Any], ...] = ()


@dataclass(frozen=True)
class ReplyDecision:
    """Structured decision returned by Gemini for a comment."""

    should_reply: bool
    language: str
    reply: str
    reason: str = ""


class CommentReplyState:
    """Privacy-safe ledger storing only comment IDs and timestamps (never PII or comment text)."""

    def __init__(self, path: Path, items: list[dict[str, Any]] | None = None) -> None:
        self.path = path
        self.items: list[dict[str, Any]] = list(items or [])

    @classmethod
    def load(cls, path: Path) -> "CommentReplyState":
        if not path.exists():
            return cls(path, [])
        raw = json.loads(path.read_text(encoding="utf-8"))
        items = raw.get("items", []) if isinstance(raw, dict) else []
        if not isinstance(items, list):
            raise ValueError(f"Invalid comment state format in {path}")
        return cls(path, items)

    def save(self) -> None:
        """Atomically persist replied_comments.json."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        payload = {"version": 1, "items": self.items}
        fd, tmp_name = tempfile.mkstemp(
            prefix=".replied-", suffix=".json", dir=str(self.path.parent)
        )
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                json.dump(payload, handle, indent=2, ensure_ascii=False)
                handle.write("\n")
            os.replace(tmp_name, self.path)
        except Exception:
            if os.path.exists(tmp_name):
                os.unlink(tmp_name)
            raise

    def has_comment_id(self, comment_id: str) -> bool:
        return any(entry.get("comment_id") == comment_id for entry in self.items)

    def replies_today_utc(self, now_utc: datetime | None = None) -> int:
        current = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
        today_str = current.strftime("%Y-%m-%d")
        count = 0
        for entry in self.items:
            if entry.get("status") != "replied":
                continue
            ts = str(entry.get("processed_at_utc") or "").strip()
            if ts.startswith(today_str):
                count += 1
        return count

    def record(
        self,
        *,
        comment_id: str,
        video_id: str,
        status: str,
        language: str = "",
        reply_id: str | None = None,
        now_utc: datetime | None = None,
    ) -> dict[str, Any]:
        ts = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
        entry: dict[str, Any] = {
            "comment_id": comment_id,
            "video_id": video_id,
            "status": status,
            "processed_at_utc": ts.strftime("%Y-%m-%dT%H:%M:%SZ"),
        }
        if language:
            entry["language"] = language
        if reply_id:
            entry["reply_id"] = reply_id
        self.items.append(entry)
        return entry


def _parse_utc(timestamp: str) -> datetime | None:
    raw = (timestamp or "").strip()
    if not raw:
        return None
    normalized = raw[:-1] + "+00:00" if raw.endswith("Z") else raw
    try:
        parsed = datetime.fromisoformat(normalized)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def is_obvious_spam(text: str) -> bool:
    """Fast local filter blocking spam links, promos, and empty comments before LLM calls."""
    cleaned = (text or "").strip()
    if not cleaned:
        return True
    for pattern in SPAM_PATTERNS:
        if pattern.search(cleaned):
            return True
    return False


def detect_script_hint(text: str) -> str:
    """Provide a lightweight script hint for Gemini language matching."""
    deva_count = len(DEVANAGARI_RE.findall(text or ""))
    has_latin = bool(ASCII_LETTER_RE.search(text or ""))
    if deva_count >= 2 or (deva_count > 0 and not has_latin):
        return "hi"
    return ""


def _sanitize_reply(reply_text: str) -> str:
    text = (reply_text or "").strip()
    if text.startswith('"') and text.endswith('"') and len(text) >= 2:
        text = text[1:-1].strip()
    text = re.sub(r"\s+", " ", text).strip()
    text = text.replace("**", "").replace("__", "")
    # Never allow outbound links in auto-replies.
    if re.search(r"https?://|www\.", text, re.IGNORECASE):
        return ""
    if len(text) > MAX_REPLY_CHARS:
        text = text[:MAX_REPLY_CHARS].rsplit(" ", 1)[0].strip()
    return text


def build_system_instruction(channel_name: str) -> str:
    """Build the creator persona system instruction enforcing exact language matching."""
    label = channel_name.strip() or "this YouTube channel"
    return (
        f"You are replying to viewer comments as the friendly human creator of '{label}' on YouTube.\n"
        "LANGUAGE RULE (STRICT):\n"
        "- If the comment is in English (e.g., 'Great video!', 'Loved the tips'), reply 100% in natural English.\n"
        "- If the comment is in Hinglish (Hindi written in Roman/English letters, e.g., 'Bhai mast video tha!', 'bahut accha'), reply ONLY in natural Hinglish using Roman/English letters (never Devanagari).\n"
        "- If the comment is in Hindi (Devanagari script, e.g., 'बहुत बढ़िया वीडियो है'), reply ONLY in natural Hindi using Devanagari script.\n"
        "- If the comment is only emojis or a number/symbol, reply warmly in short Hinglish or English (1 short line).\n\n"
        "TONE & STYLE:\n"
        "- Warm, genuine, humble, friendly human creator tone that makes a subscriber feel truly appreciated.\n"
        "- 1 to 2 short sentences (roughly 8 to 30 words), crisp and natural — never robotic or overly formal.\n"
        "- React specifically to what the commenter actually said (avoid generic 'Thank you for your valuable comment!').\n"
        "- Use at most 1-2 fitting emojis naturally. No markdown, no hashtags, no URLs, no quotes wrapping the reply.\n"
        "- Do NOT promise things you cannot do (giveaways, DMs, exact upload dates) and do NOT invent facts about the video.\n\n"
        "SAFETY:\n"
        "- Set should_reply=false for spam, self-promotion, abusive/hateful comments, scams, or nonsense.\n"
        "- Keep replies respectful and calm even for mild criticism."
    )


def generate_reply_with_gemini(
    *,
    comment_text: str,
    channel_name: str,
    api_key: str,
    model: str = DEFAULT_GEMINI_MODEL,
    fallback_model: str = FALLBACK_GEMINI_MODEL,
    video_title: str = "",
    session: Any = requests,
    max_retries: int = 2,
    sleep_fn: Any = time.sleep,
) -> ReplyDecision:
    """Call Gemini REST generateContent to produce a language-matched friendly reply."""
    clean_key = (api_key or "").strip()
    if not clean_key:
        raise RuntimeError("Missing GEMINI_API_KEY environment variable / GitHub Secret.")

    script_hint = detect_script_hint(comment_text)
    context_lines = []
    if video_title.strip():
        context_lines.append(f"Video title: {video_title.strip()}")
    if script_hint == "hi":
        context_lines.append("Script hint: Comment uses Devanagari Hindi, so reply strictly in Devanagari Hindi.")
    context_lines.append(f"Viewer comment:\n{comment_text.strip()}")
    user_prompt = "\n\n".join(context_lines)

    payload: dict[str, Any] = {
        "systemInstruction": {
            "parts": [{"text": build_system_instruction(channel_name)}],
        },
        "contents": [
            {
                "role": "user",
                "parts": [{"text": user_prompt}],
            }
        ],
        "generationConfig": {
            "responseMimeType": "application/json",
            "responseSchema": {
                "type": "OBJECT",
                "properties": {
                    "should_reply": {
                        "type": "BOOLEAN",
                        "description": "True for genuine comments worth replying to; false for spam, scams, hate, or abuse.",
                    },
                    "language": {
                        "type": "STRING",
                        "enum": ["en", "hinglish", "hi"],
                        "description": "Detected language/script used for the reply.",
                    },
                    "reply": {
                        "type": "STRING",
                        "description": "Short, warm, human-friendly reply matching the commenter's language/script. Empty if should_reply is false.",
                    },
                },
                "required": ["should_reply", "language", "reply"],
            },
            "maxOutputTokens": 512,
        },
    }
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": clean_key,
    }

    models_to_try = [model]
    if fallback_model and fallback_model != model:
        models_to_try.append(fallback_model)

    last_error: str = "Unknown Gemini API error"
    for candidate_model in models_to_try:
        url = f"{GEMINI_API_BASE}/{candidate_model}:generateContent"
        for attempt in range(max_retries + 1):
            try:
                resp = session.post(url, headers=headers, json=payload, timeout=30)
            except requests.RequestException as exc:
                last_error = f"{exc.__class__.__name__}"
                if attempt < max_retries:
                    sleep_fn((2 ** (attempt + 1)) + random.uniform(0, 0.5))
                    continue
                break

            if resp.status_code in RETRIABLE_HTTP_STATUSES:
                last_error = f"HTTP {resp.status_code} from {candidate_model}"
                if attempt < max_retries:
                    sleep_fn((2 ** (attempt + 1)) + random.uniform(0, 0.5))
                    continue
                break

            if resp.status_code >= 400:
                raise RuntimeError(
                    f"Gemini API rejected request on {candidate_model} (HTTP {resp.status_code}). "
                    "Verify GEMINI_API_KEY and model name."
                )

            data = resp.json()
            candidates = data.get("candidates") or []
            if not candidates:
                return ReplyDecision(should_reply=False, language="", reply="", reason="no_candidate")

            parts = ((candidates[0].get("content") or {}).get("parts")) or []
            raw_text = "".join(str(p.get("text") or "") for p in parts if isinstance(p, dict)).strip()
            if not raw_text:
                return ReplyDecision(should_reply=False, language="", reply="", reason="empty_output")

            parsed = json.loads(raw_text)
            should_reply = bool(parsed.get("should_reply", False))
            language = str(parsed.get("language") or "").strip().lower()
            if language not in ALLOWED_LANGUAGES:
                language = script_hint or "hinglish"
            reply = _sanitize_reply(str(parsed.get("reply") or ""))
            if not should_reply or not reply:
                return ReplyDecision(
                    should_reply=False,
                    language=language,
                    reply="",
                    reason="model_skipped" if not should_reply else "empty_after_sanitize",
                )
            return ReplyDecision(should_reply=True, language=language, reply=reply)

    raise RuntimeError(f"Gemini reply generation failed after retries: {last_error}")


def _thread_already_replied_by_channel(
    youtube_service: Any,
    candidate: CommentCandidate,
    channel_id: str,
) -> bool:
    for reply in candidate.inline_replies:
        author_id = str(((reply.get("snippet") or {}).get("authorChannelId") or {}).get("value") or "")
        if author_id == channel_id:
            return True

    if candidate.total_reply_count > len(candidate.inline_replies):
        page_token: str | None = None
        while True:
            resp = (
                youtube_service.comments()
                .list(
                    part="snippet",
                    parentId=candidate.comment_id,
                    maxResults=100,
                    pageToken=page_token,
                )
                .execute()
            )
            for item in resp.get("items") or []:
                author_id = str(((item.get("snippet") or {}).get("authorChannelId") or {}).get("value") or "")
                if author_id == channel_id:
                    return True
            page_token = resp.get("nextPageToken")
            if not page_token:
                break
    return False


def fetch_recent_channel_comments(
    youtube_service: Any,
    channel_id: str,
    *,
    max_results: int = 50,
    max_age_hours: int = 48,
    now_utc: datetime | None = None,
) -> list[CommentCandidate]:
    """Fetch recent top-level comments across the channel (costs 1 quota unit)."""
    resp = (
        youtube_service.commentThreads()
        .list(
            part="snippet,replies",
            allThreadsRelatedToChannelId=channel_id,
            order="time",
            maxResults=min(max(1, max_results), 100),
            textFormat="plainText",
        )
        .execute()
    )
    now = (now_utc or datetime.now(timezone.utc)).astimezone(timezone.utc)
    candidates: list[CommentCandidate] = []
    for item in resp.get("items") or []:
        top = (item.get("snippet") or {}).get("topLevelComment") or {}
        comment_id = str(top.get("id") or item.get("id") or "").strip()
        snippet = top.get("snippet") or {}
        text = str(snippet.get("textDisplay") or snippet.get("textOriginal") or "").strip()
        video_id = str(snippet.get("videoId") or (item.get("snippet") or {}).get("videoId") or "").strip()
        author_channel_id = str((snippet.get("authorChannelId") or {}).get("value") or "").strip()
        published_at = str(snippet.get("publishedAt") or "").strip()
        total_replies = int((item.get("snippet") or {}).get("totalReplyCount") or 0)
        inline_replies = tuple((item.get("replies") or {}).get("comments") or ())

        if not comment_id or not text:
            continue
        if max_age_hours > 0:
            pub_dt = _parse_utc(published_at)
            if pub_dt is not None:
                age_hours = (now - pub_dt).total_seconds() / 3600.0
                if age_hours > max_age_hours:
                    continue

        candidates.append(
            CommentCandidate(
                comment_id=comment_id,
                video_id=video_id,
                text=text,
                author_channel_id=author_channel_id,
                published_at_utc=published_at,
                total_reply_count=total_replies,
                inline_replies=inline_replies,
            )
        )
    return candidates


def fetch_video_titles(youtube_service: Any, video_ids: set[str]) -> dict[str, str]:
    """Fetch video titles in a single batched videos.list call (1 quota unit)."""
    cleaned = [vid for vid in sorted(video_ids) if vid]
    if not cleaned:
        return {}
    titles: dict[str, str] = {}
    for idx in range(0, len(cleaned), 50):
        batch = cleaned[idx : idx + 50]
        resp = youtube_service.videos().list(part="snippet", id=",".join(batch)).execute()
        for item in resp.get("items") or []:
            vid = str(item.get("id") or "")
            title = str((item.get("snippet") or {}).get("title") or "").strip()
            if vid and title:
                titles[vid] = title
    return titles


def post_comment_reply(youtube_service: Any, parent_comment_id: str, reply_text: str) -> str:
    """Post a reply to a top-level YouTube comment (costs 50 quota units; requires youtube.force-ssl)."""
    try:
        resp = (
            youtube_service.comments()
            .insert(
                part="snippet",
                body={
                    "snippet": {
                        "parentId": parent_comment_id,
                        "textOriginal": reply_text,
                    }
                },
            )
            .execute()
        )
    except Exception as exc:
        status = getattr(getattr(exc, "resp", None), "status", None)
        if status == 403:
            raise RuntimeError(
                "YouTube comments.insert returned HTTP 403. Ensure your OAuth refresh token includes "
                "'https://www.googleapis.com/auth/youtube.force-ssl' (re-run scripts/get_refresh_token.py --comments)."
            ) from exc
        raise
    reply_id = resp.get("id")
    if not reply_id:
        raise RuntimeError(f"YouTube comments.insert completed without returning an ID: {resp}")
    return str(reply_id)


def run(args: argparse.Namespace) -> int:
    settings = load_settings(workspace_id=args.workspace)
    state_path = settings.repo_root / "state" / "replied_comments.json"
    state = CommentReplyState.load(state_path)

    max_replies = args.max_replies if args.max_replies is not None else int(os.environ.get("COMMENT_MAX_PER_RUN") or "10")
    daily_limit = args.daily_limit if args.daily_limit is not None else int(os.environ.get("COMMENT_DAILY_LIMIT") or "50")
    max_age_hours = args.max_age_hours if args.max_age_hours is not None else int(os.environ.get("COMMENT_MAX_AGE_HOURS") or "48")
    reply_delay = max(0.0, float(os.environ.get("COMMENT_REPLY_DELAY_SECONDS") or "3"))
    gemini_model = (os.environ.get("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL).strip()
    gemini_api_key = (os.environ.get("GEMINI_API_KEY") or "").strip()

    replied_today = state.replies_today_utc()
    logger.info(
        "Comment Auto-Reply | workspace=%s | replied_today=%d/%d | max_per_run=%d | max_age_h=%d | model=%s | dry_run=%s",
        settings.workspace_id,
        replied_today,
        daily_limit,
        max_replies,
        max_age_hours,
        gemini_model,
        args.dry_run,
    )

    if daily_limit > 0 and replied_today >= daily_limit:
        logger.info("Daily comment reply limit (%d) reached. Exiting cleanly.", daily_limit)
        return 0

    budget = max_replies
    if daily_limit > 0:
        budget = min(budget, max(0, daily_limit - replied_today))
    if budget <= 0:
        logger.info("No comment reply budget remaining for this run.")
        return 0

    creds = get_oauth_credentials(
        client_id_key=settings.client_id_secret,
        client_secret_key=settings.client_secret_secret,
        refresh_token_key=settings.refresh_token_secret,
    )
    yt = build_youtube_client(creds)

    ch_resp = yt.channels().list(part="id,snippet", mine=True).execute()
    ch_items = ch_resp.get("items") or []
    if not ch_items:
        raise RuntimeError("Authorized Google Account has no YouTube channel linked.")
    channel_id = str(ch_items[0]["id"])
    channel_name = str((ch_items[0].get("snippet") or {}).get("title") or settings.channel_name or "our channel")

    candidates = fetch_recent_channel_comments(
        yt,
        channel_id,
        max_results=50,
        max_age_hours=max_age_hours,
    )
    if not candidates:
        logger.info("No recent comments within the last %d hours.", max_age_hours)
        return 0

    eligible: list[CommentCandidate] = []
    for item in candidates:
        if state.has_comment_id(item.comment_id):
            continue
        if item.author_channel_id == channel_id:
            continue
        if _thread_already_replied_by_channel(yt, item, channel_id):
            state.record(
                comment_id=item.comment_id,
                video_id=item.video_id,
                status="already_replied",
            )
            continue
        if is_obvious_spam(item.text):
            logger.info("Skipping comment %s (spam/empty filter).", item.comment_id)
            state.record(
                comment_id=item.comment_id,
                video_id=item.video_id,
                status="skipped_spam",
            )
            continue
        eligible.append(item)

    if not args.dry_run:
        state.save()

    if not eligible:
        logger.info("All recent comments are already replied to or skipped.")
        return 0

    # Reply oldest unanswered comment first for fairness.
    eligible.reverse()
    video_titles = fetch_video_titles(yt, {c.video_id for c in eligible})

    if not gemini_api_key and not args.dry_run:
        raise RuntimeError(
            "Missing GEMINI_API_KEY secret. Create a key in Google AI Studio and add it as GitHub Secret 'GEMINI_API_KEY'."
        )

    replied_count = 0
    for item in eligible:
        if replied_count >= budget:
            break

        if not gemini_api_key and args.dry_run:
            logger.info(
                "[DRY RUN] Eligible comment %s on video %s (skipping LLM call because GEMINI_API_KEY is unset).",
                item.comment_id,
                item.video_id,
            )
            replied_count += 1
            continue

        decision = generate_reply_with_gemini(
            comment_text=item.text,
            channel_name=channel_name,
            api_key=gemini_api_key,
            model=gemini_model,
            video_title=video_titles.get(item.video_id, ""),
        )
        if not decision.should_reply:
            logger.info(
                "Skipped comment %s (reason=%s, lang=%s).",
                item.comment_id,
                decision.reason,
                decision.language or "-",
            )
            if not args.dry_run:
                state.record(
                    comment_id=item.comment_id,
                    video_id=item.video_id,
                    status="skipped_ai",
                    language=decision.language,
                )
                state.save()
            continue

        if args.dry_run:
            logger.info(
                "[DRY RUN] Would reply to %s (lang=%s, len=%d).",
                item.comment_id,
                decision.language,
                len(decision.reply),
            )
            replied_count += 1
            continue

        if replied_count > 0 and reply_delay > 0:
            time.sleep(reply_delay)

        reply_id = post_comment_reply(yt, item.comment_id, decision.reply)
        logger.info(
            "Replied to comment %s (lang=%s, reply_id=%s).",
            item.comment_id,
            decision.language,
            reply_id,
        )
        state.record(
            comment_id=item.comment_id,
            video_id=item.video_id,
            status="replied",
            language=decision.language,
            reply_id=reply_id,
        )
        state.save()
        replied_count += 1

    logger.info("Finished comment auto-reply run. Replied/previewed: %d", replied_count)
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Automated YouTube comment reply bot powered by Gemini API")
    parser.add_argument("--workspace", default=None, help="Optional workspace or channel ID")
    parser.add_argument("--max-replies", type=int, default=None, help="Maximum replies in this run")
    parser.add_argument("--daily-limit", type=int, default=None, help="Maximum replies per UTC day")
    parser.add_argument("--max-age-hours", type=int, default=None, help="Only reply to comments newer than N hours")
    parser.add_argument("--dry-run", action="store_true", help="Inspect comments without posting replies or writing state")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        return run(args)
    except Exception as exc:
        logger.error("Comment auto-reply run failed: %s", exc)
        return 1


if __name__ == "__main__":
    sys.exit(main())
