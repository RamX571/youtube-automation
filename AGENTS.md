# YouTube Automation Project Instructions

## `start` / `स्टार्ट` Automated Workflow

When the user selects this repository as a project and sends **`start`** (or **`स्टार्ट`** / **`run workflow`**):

1. Check recent GitHub Actions status first (never trigger duplicate overlapping runs if one is already running):
   ```bash
   gh run list -R RamX571/youtube-automation --workflow daily-upload.yml --limit 5
   ```
2. Trigger the full automated **Google Drive → FFmpeg 4K Upscale → Replace Old Drive File (same name) → YouTube Schedule & Upload** pipeline via GitHub Actions:
   ```bash
   gh workflow run daily-upload.yml -R RamX571/youtube-automation \
     -f source=drive \
     -f upscale_4k=true \
     -f unlimited=true
   ```
   - If the user specifies a schedule time (e.g., `2026-12-28T10:00:00+05:30`), pass `-f publish_at="<ISO-8601-with-tz>"`.
   - If the user asks for a test/dry run, pass `-f dry_run=true`.
   - If the user asks for only 1 video instead of all pending videos, omit `-f unlimited=true` (or pass `-f unlimited=false`).
3. Wait for the workflow run (or track it cleanly via `gh run view <RUN_ID> -R RamX571/youtube-automation`) and report:
   - Whether each video was upscaled to 4K (`source -> output` resolution, or skipped if already 4K),
   - That the old low-quality Drive video was trashed and the new 4K video was saved with the exact same name,
   - The YouTube video URL, privacy status, and `publishAt` schedule time (if set),
   - Any error or warning cleanly.

## Local Execution Alternative (when OAuth env vars are present)

If `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN` (or the active channel's secret names from `config/channels.json`), and `GDRIVE_FOLDER_ID` are set in the shell environment:

```bash
python3 -m src.main --source drive --upscale-4k
```

Ensure `ffmpeg` and `ffprobe` are installed before running locally.

## Safety Rules
- Never print, echo, log, commit, or ask the user to paste OAuth secrets, refresh tokens, or API keys.
- Never permanently delete Google Drive files (`trash` only, and only **after** the 4K replacement upload is verified).
- Never modify `config/channels.json` or `state/uploaded.json` manually unless the user explicitly requests it.
