#!/usr/bin/env python3
"""CLI script to sync connected YouTube channels and prune deleted Gmail/YouTube channels."""

from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.channel_sync import sync_channels

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Verify connected YouTube channels, discover new ones, and prune deleted channels."
    )
    parser.add_argument(
        "--prune-revoked",
        action="store_true",
        help="Also remove channels whose OAuth refresh token fails with invalid_grant (revoked or deleted Gmail).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Report changes without modifying config/channels.json.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        dest="emit_json",
        help="Print sync summary as JSON to stdout.",
    )
    args = parser.parse_args(argv)

    report = sync_channels(
        ROOT,
        prune_revoked=args.prune_revoked,
        dry_run=args.dry_run,
    )
    if args.emit_json:
        print(json.dumps(report.to_dict(), indent=2, ensure_ascii=False))
    else:
        print(
            f"Channel sync done | total={report.total_channels} | added={len(report.added)} "
            f"| updated={len(report.updated)} | removed={len(report.removed)} "
            f"| purged_uploads={report.purged_uploads} | revoked={len(report.revoked)} | changed={report.changed}"
        )
        for item in report.removed:
            print(f"  REMOVED: {item['name']} ({item['id']}) — {item['reason']}")
        for item in report.added:
            print(f"  ADDED  : {item['name']} ({item['id']}) via {item['secret']}")
        for item in report.revoked:
            print(f"  REVOKED: {item['name']} ({item['id']}) — {item['reason']}")
        for err in report.errors:
            print(f"  WARN   : {err}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
