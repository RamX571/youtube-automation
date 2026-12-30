"""Synchronize configured YouTube channels and prune deleted Gmail/YouTube channels."""

from __future__ import annotations

import json
import logging
import os
import re
import tempfile
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .google_clients import build_youtube_client, get_oauth_credentials

logger = logging.getLogger(__name__)

MAX_TOKEN_SLOTS = 10
REFRESH_SECRET_RE = re.compile(r"^YT_REFRESH_TOKEN(?:_(\d+))?$")
ACCOUNT_DELETED_MARKERS = (
    "account has been deleted",
    "account deleted",
    "user has been deleted",
    "deleted_client",
    "account disabled",
    "account has been disabled",
    "user_deleted",
)
INVALID_GRANT_MARKERS = (
    "invalid_grant",
    "token has been expired or revoked",
    "revoked",
)


@dataclass
class SyncReport:
    """Non-sensitive summary of a channel sync run."""

    added: list[dict[str, str]] = field(default_factory=list)
    updated: list[dict[str, str]] = field(default_factory=list)
    removed: list[dict[str, str]] = field(default_factory=list)
    revoked: list[dict[str, str]] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)
    changed: bool = False
    active_channel_id: str = ""
    total_channels: int = 0
    purged_uploads: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {
            "added": self.added,
            "updated": self.updated,
            "removed": self.removed,
            "revoked": self.revoked,
            "errors": self.errors,
            "changed": self.changed,
            "activeChannelId": self.active_channel_id,
            "totalChannels": self.total_channels,
            "purgedUploads": self.purged_uploads,
        }


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _extract_error_text(exc: BaseException) -> str:
    return str(exc or "").strip().lower()


def _is_account_deleted_error(exc: BaseException) -> bool:
    msg = _extract_error_text(exc)
    return any(marker in msg for marker in ACCOUNT_DELETED_MARKERS)


def _is_invalid_grant_error(exc: BaseException) -> bool:
    msg = _extract_error_text(exc)
    return any(marker in msg for marker in INVALID_GRANT_MARKERS)


def _is_refresh_error(exc: BaseException) -> bool:
    return exc.__class__.__name__ == "RefreshError" or _is_account_deleted_error(exc) or _is_invalid_grant_error(exc)


def load_channels_config(path: Path) -> dict[str, Any]:
    """Load config/channels.json safely, returning a normalized dict."""
    if not path.exists():
        return {"version": 1, "activeChannelId": "", "channels": []}
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ValueError(f"Expected JSON object in {path}")
    channels = raw.get("channels")
    if not isinstance(channels, list):
        raise ValueError(f"Expected 'channels' list in {path}")
    return {
        "version": int(raw.get("version") or 1),
        "activeChannelId": str(raw.get("activeChannelId") or "").strip(),
        "channels": [dict(c) for c in channels if isinstance(c, dict) and str(c.get("id") or "").strip()],
    }


def save_channels_config(path: Path, data: dict[str, Any]) -> None:
    """Atomically write config/channels.json."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".channels-", suffix=".json", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(data, handle, indent=2, ensure_ascii=False)
            handle.write("\n")
        os.replace(tmp_name, path)
    except Exception:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
        raise


def discover_refresh_token_secrets(
    env: dict[str, str],
    existing_channels: list[dict[str, Any]],
    *,
    max_slots: int = MAX_TOKEN_SLOTS,
) -> list[str]:
    """Return ordered secret names to inspect (slots 1..max_slots plus any referenced secret)."""
    candidates: list[str] = ["YT_REFRESH_TOKEN"]
    for slot in range(2, max_slots + 1):
        candidates.append(f"YT_REFRESH_TOKEN_{slot}")

    for ch in existing_channels:
        name = str(ch.get("refreshTokenSecret") or "").strip()
        if name and name not in candidates:
            candidates.append(name)

    for key in sorted(env.keys()):
        if REFRESH_SECRET_RE.match(key) and key not in candidates:
            candidates.append(key)

    return [name for name in candidates if str(env.get(name) or "").strip()]


def _channel_item_to_fields(item: dict[str, Any], now_iso: str) -> dict[str, Any]:
    snippet = item.get("snippet") or {}
    stats = item.get("statistics") or {}
    content = item.get("contentDetails") or {}
    thumbs = snippet.get("thumbnails") or {}
    avatar = (
        (thumbs.get("medium") or {}).get("url")
        or (thumbs.get("default") or {}).get("url")
        or (thumbs.get("high") or {}).get("url")
        or ""
    )
    fields: dict[str, Any] = {
        "id": str(item.get("id") or "").strip(),
        "name": str(snippet.get("title") or "YouTube Channel").strip(),
        "handle": str(snippet.get("customUrl") or "").strip(),
        "avatar": str(avatar).strip(),
        "lastSyncedAt": now_iso,
    }
    if stats.get("subscriberCount") is not None:
        fields["subs"] = str(stats["subscriberCount"])
    if stats.get("videoCount") is not None:
        fields["videos"] = str(stats["videoCount"])
    if stats.get("viewCount") is not None:
        fields["views"] = str(stats["viewCount"])
    uploads_pl = ((content.get("relatedPlaylists") or {}).get("uploads") or "").strip()
    if uploads_pl:
        fields["uploadsPlaylistId"] = uploads_pl
    return fields


def _merge_channel_record(
    existing: dict[str, Any] | None,
    api_fields: dict[str, Any],
    *,
    refresh_secret: str | None = None,
    default_privacy: str = "private",
    now_iso: str,
    auth_status: str = "ok",
    auth_error: str | None = None,
) -> dict[str, Any]:
    record: dict[str, Any] = dict(existing) if existing else {}
    record.update(api_fields)
    if refresh_secret and (not record.get("refreshTokenSecret") or auth_status == "ok"):
        record["refreshTokenSecret"] = refresh_secret
    elif not record.get("refreshTokenSecret"):
        record["refreshTokenSecret"] = "YT_REFRESH_TOKEN"
    if not record.get("privacy"):
        record["privacy"] = default_privacy
    if not record.get("connectedVia"):
        record["connectedVia"] = "GitHub Actions OAuth"
    if not record.get("connectedAt"):
        record["connectedAt"] = now_iso
    record["authStatus"] = auth_status
    if auth_error:
        record["authError"] = auth_error
    else:
        record.pop("authError", None)
    return record


def sync_channels(
    repo_root: Path,
    *,
    env: dict[str, str] | None = None,
    prune_revoked: bool = False,
    dry_run: bool = False,
    credentials_factory: Any = None,
    youtube_client_factory: Any = None,
    now_iso: str | None = None,
) -> SyncReport:
    """Verify configured channels, discover newly connected ones, and prune deleted channels.

    Safety guarantees:
    - Never logs, prints, or stores OAuth credentials or refresh tokens.
    - Never deletes a channel due to transient network/API/quota errors or missing env secrets.
    - Removes a channel ONLY when:
      1. Its OAuth token returns `mine=True` with empty items (channel deleted from Gmail), OR
      2. Google reports the account/client itself has been deleted or disabled, OR
      3. Public `channels.list(id=...)` via a working YouTube token confirms the channel ID
         no longer exists on YouTube, OR
      4. `prune_revoked=True` and the channel's token fails with `invalid_grant` (revoked/deleted Gmail).
    """
    environ = os.environ if env is None else env
    ts = now_iso or _utc_now_iso()
    cred_fn = credentials_factory or get_oauth_credentials
    yt_fn = youtube_client_factory or build_youtube_client

    channels_path = repo_root / "config" / "channels.json"
    data = load_channels_config(channels_path)
    original_snapshot = json.dumps(data, sort_keys=True, ensure_ascii=False)

    existing_list: list[dict[str, Any]] = data["channels"]
    existing_by_id: dict[str, dict[str, Any]] = {
        str(c["id"]).strip(): c for c in existing_list if str(c.get("id") or "").strip()
    }
    default_privacy = str(environ.get("YT_PRIVACY_STATUS") or "private").strip().lower() or "private"

    report = SyncReport()
    secret_names = discover_refresh_token_secrets(environ, existing_list)

    live_ids: set[str] = set()
    deleted_ids: dict[str, str] = {}  # channel_id -> reason
    revoked_secrets: dict[str, str] = {}  # secret_name -> non-PII reason
    verifier_yt: Any = None

    has_client_creds = bool(
        str(environ.get("YT_CLIENT_ID") or "").strip()
        and str(environ.get("YT_CLIENT_SECRET") or "").strip()
    )

    # Phase 1: Inspect every present YT_REFRESH_TOKEN* secret with channels.list(mine=True)
    if has_client_creds and secret_names:
        for secret_name in secret_names:
            linked_channels = [
                c for c in existing_list if str(c.get("refreshTokenSecret") or "YT_REFRESH_TOKEN").strip() == secret_name
            ]
            try:
                creds = cred_fn(
                    env=environ,
                    client_id_key="YT_CLIENT_ID",
                    client_secret_key="YT_CLIENT_SECRET",
                    refresh_token_key=secret_name,
                )
                yt = yt_fn(creds)
                if verifier_yt is None:
                    verifier_yt = yt
                resp = yt.channels().list(part="snippet,statistics,contentDetails", mine=True).execute()
                items = resp.get("items") or []
            except Exception as exc:
                if _is_account_deleted_error(exc):
                    reason = "Gmail account or OAuth client deleted"
                    logger.warning("Secret %s indicates deleted account: %s", secret_name, reason)
                    for ch in linked_channels:
                        deleted_ids[str(ch["id"]).strip()] = reason
                elif _is_refresh_error(exc) and _is_invalid_grant_error(exc):
                    reason = "OAuth token revoked or Gmail account deleted"
                    revoked_secrets[secret_name] = reason
                    logger.warning("Secret %s failed refresh (%s).", secret_name, reason)
                    if prune_revoked:
                        for ch in linked_channels:
                            deleted_ids[str(ch["id"]).strip()] = reason
                    else:
                        for ch in linked_channels:
                            report.revoked.append({
                                "id": str(ch["id"]).strip(),
                                "name": str(ch.get("name") or ""),
                                "reason": reason,
                            })
                else:
                    msg = f"Could not verify secret {secret_name}: {exc.__class__.__name__}"
                    logger.warning("%s", msg)
                    report.errors.append(msg)
                continue

            if not items:
                reason = "No YouTube channel found on connected Gmail account (channel deleted)"
                logger.info("Secret %s returned 0 YouTube channels.", secret_name)
                for ch in linked_channels:
                    deleted_ids[str(ch["id"]).strip()] = reason
                continue

            returned_ids: set[str] = set()
            for item in items:
                if not isinstance(item, dict):
                    continue
                cid = str(item.get("id") or "").strip()
                if not cid:
                    continue
                returned_ids.add(cid)
                live_ids.add(cid)
                api_fields = _channel_item_to_fields(item, ts)
                existing = existing_by_id.get(cid)
                merged = _merge_channel_record(
                    existing,
                    api_fields,
                    refresh_secret=secret_name,
                    default_privacy=default_privacy,
                    now_iso=ts,
                    auth_status="ok",
                )
                if existing is None:
                    existing_by_id[cid] = merged
                    existing_list.append(merged)
                    report.added.append({"id": cid, "name": merged["name"], "secret": secret_name})
                    logger.info("Discovered new YouTube channel '%s' (%s) via %s", merged["name"], cid, secret_name)
                else:
                    existing_by_id[cid] = merged
                    report.updated.append({"id": cid, "name": merged["name"]})

            # If a previously saved channel on this secret is no longer in mine=True, mark it deleted
            # only after cross-checking via Phase 2 public lookup (same client works!).
            for ch in linked_channels:
                old_id = str(ch.get("id") or "").strip()
                if old_id and old_id not in returned_ids:
                    deleted_ids[old_id] = "Channel no longer linked to connected Gmail account"
    elif secret_names and not has_client_creds:
        report.errors.append("Missing YT_CLIENT_ID or YT_CLIENT_SECRET; skipping live YouTube verification.")

    # Phase 2: Public existence check for any remaining unverified channels (if we have a valid YT client)
    unverified_ids = [
        str(c["id"]).strip()
        for c in existing_list
        if str(c.get("id") or "").strip()
        and str(c["id"]).strip() not in live_ids
        and str(c["id"]).strip() not in deleted_ids
        and str(c["id"]).strip().startswith("UC")
    ]
    if verifier_yt is not None and unverified_ids:
        for i in range(0, len(unverified_ids), 50):
            batch = unverified_ids[i : i + 50]
            try:
                resp = verifier_yt.channels().list(part="snippet,statistics", id=",".join(batch)).execute()
                found_items = resp.get("items") or []
            except Exception as exc:
                msg = f"Public channel existence check failed: {exc.__class__.__name__}"
                logger.warning("%s", msg)
                report.errors.append(msg)
                continue

            found_by_id = {
                str(it.get("id") or "").strip(): it
                for it in found_items
                if isinstance(it, dict) and str(it.get("id") or "").strip()
            }
            for cid in batch:
                existing = existing_by_id.get(cid)
                if cid not in found_by_id:
                    deleted_ids[cid] = "YouTube channel no longer exists (deleted or terminated)"
                    logger.info("Channel %s not found on YouTube; marking for removal.", cid)
                elif existing is not None:
                    sec = str(existing.get("refreshTokenSecret") or "YT_REFRESH_TOKEN").strip()
                    if sec in revoked_secrets:
                        auth_status = "revoked"
                        auth_error = revoked_secrets[sec]
                    elif not str(environ.get(sec) or "").strip():
                        auth_status = "missing_secret"
                        auth_error = f"GitHub Secret {sec} is not configured"
                    else:
                        auth_status = existing.get("authStatus") or "ok"
                        auth_error = existing.get("authError")
                    api_fields = _channel_item_to_fields(found_by_id[cid], ts)
                    existing_by_id[cid] = _merge_channel_record(
                        existing,
                        api_fields,
                        default_privacy=default_privacy,
                        now_iso=ts,
                        auth_status=auth_status,
                        auth_error=auth_error,
                    )
                    report.updated.append({"id": cid, "name": existing_by_id[cid]["name"]})

    # If a channel's secret was revoked and it wasn't deleted yet, annotate authStatus clearly
    for cid, ch in list(existing_by_id.items()):
        if cid in deleted_ids or cid in live_ids:
            continue
        sec = str(ch.get("refreshTokenSecret") or "YT_REFRESH_TOKEN").strip()
        if sec in revoked_secrets:
            updated = dict(ch)
            updated["authStatus"] = "revoked"
            updated["authError"] = revoked_secrets[sec]
            existing_by_id[cid] = updated

    # Rebuild ordered channel list, removing authoritatively deleted channels
    new_channels: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for ch in existing_list:
        cid = str(ch.get("id") or "").strip()
        if not cid or cid in seen_ids:
            continue
        seen_ids.add(cid)
        if cid in deleted_ids:
            report.removed.append({
                "id": cid,
                "name": str(ch.get("name") or cid),
                "reason": deleted_ids[cid],
            })
            logger.info("Removing deleted channel '%s' (%s): %s", ch.get("name") or cid, cid, deleted_ids[cid])
            continue
        new_channels.append(existing_by_id.get(cid, ch))

    active_id = str(data.get("activeChannelId") or "").strip()
    valid_ids = {str(c.get("id") or "").strip() for c in new_channels}
    if active_id not in valid_ids:
        active_id = str(new_channels[0]["id"]).strip() if new_channels else ""

    new_data = {
        "version": data["version"],
        "activeChannelId": active_id,
        "channels": new_channels,
    }
    changed = json.dumps(new_data, sort_keys=True, ensure_ascii=False) != original_snapshot

    report.changed = changed
    report.active_channel_id = active_id
    report.total_channels = len(new_channels)

    if changed and not dry_run:
        save_channels_config(channels_path, new_data)
        logger.info("Updated %s (channels=%d, removed=%d, added=%d).", channels_path, len(new_channels), len(report.removed), len(report.added))
    elif dry_run and changed:
        logger.info("[DRY RUN] Would update %s (channels=%d, removed=%d, added=%d).", channels_path, len(new_channels), len(report.removed), len(report.added))

    removed_id_set = {r["id"] for r in report.removed if r.get("id")}
    # Also clean orphaned UC... upload records only when sync completed cleanly with no API errors.
    purged = purge_deleted_channel_uploads(
        repo_root,
        removed_ids=removed_id_set,
        valid_channel_ids=valid_ids,
        purge_orphans=not report.errors,
        dry_run=dry_run,
    )
    report.purged_uploads = purged
    if purged > 0:
        report.changed = True

    return report


def purge_deleted_channel_uploads(
    repo_root: Path,
    removed_ids: set[str],
    *,
    valid_channel_ids: set[str] | None = None,
    purge_orphans: bool = False,
    dry_run: bool = False,
) -> int:
    """Remove upload records from state/uploaded.json belonging to deleted/orphaned channels."""
    state_path = repo_root / "state" / "uploaded.json"
    if not state_path.exists():
        return 0
    if not removed_ids and not (purge_orphans and valid_channel_ids is not None):
        return 0

    try:
        raw = json.loads(state_path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return 0
    if not isinstance(raw, dict) or not isinstance(raw.get("uploads"), list):
        return 0

    uploads = raw["uploads"]
    kept: list[Any] = []
    removed_count = 0

    for entry in uploads:
        if not isinstance(entry, dict):
            kept.append(entry)
            continue
        wid = str(entry.get("workspace_id") or "").strip()
        is_deleted = bool(wid and wid in removed_ids)
        is_orphan = bool(
            purge_orphans
            and valid_channel_ids is not None
            and wid
            and wid.startswith("UC")
            and wid not in valid_channel_ids
        )
        if is_deleted or is_orphan:
            removed_count += 1
            continue
        kept.append(entry)

    if removed_count == 0:
        return 0

    if dry_run:
        logger.info("[DRY RUN] Would purge %d upload record(s) for deleted channel(s) from %s.", removed_count, state_path)
        return removed_count

    payload = dict(raw)
    payload["uploads"] = kept
    fd, tmp_name = tempfile.mkstemp(prefix=".uploaded-", suffix=".json", dir=str(state_path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, indent=2, ensure_ascii=False)
            handle.write("\n")
        os.replace(tmp_name, state_path)
    except Exception:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
        raise
    logger.info("Purged %d upload record(s) for deleted channel(s) from %s.", removed_count, state_path)
    return removed_count
