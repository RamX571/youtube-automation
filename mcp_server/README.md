# YouTube Automation Remote MCP Server

Is MCP server se aap apni **Gemini**, **Claude**, aur **ChatGPT** apps ko seedha `RamX571/youtube-automation` se connect kar sakte hain (remote HTTPS **Streamable HTTP `/mcp`** ya local `stdio`).

## Dual Mode Architecture

1. **GitHub Actions Bridge Mode (Recommended — Safest)**
   - Sirf `GITHUB_TOKEN` (fine-grained PAT: `Actions: Read & write`, `Contents: Read`) chahiye.
   - Saare YouTube & Google Drive secrets GitHub Actions mein hi safe rehte hain.
   - MCP server status, upload history, channel config, workflow runs padhta hai aur `daily-upload.yml` trigger karta hai (`dry_run=true` default).
2. **Direct YouTube & Drive API Mode (Optional Fallback)**
   - Agar `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN` (aur optional `GDRIVE_FOLDER_ID`) env vars set hon, to MCP directly live YouTube channel stats, recent videos, Google Drive pending queue, aur video metadata updates bhi kar sakta hai.

## Available MCP Tools

| Tool | Type | Description |
| :--- | :---: | :--- |
| `get_automation_status` | Read-only | Mode, channel config, settings, upload totals, recent workflow runs |
| `list_channels` | Read-only | Channels & workspaces config + live stats (if direct API set) |
| `list_uploads` | Read-only | `state/uploaded.json` history (filter by channel/privacy/limit) |
| `list_pending_queue` | Read-only | Local `queue/pending/` + live Drive queue (if direct API set) |
| `list_youtube_videos` | Read-only | Live videos from YouTube API v3 (fallback: `state/uploaded.json`) |
| `list_workflow_runs` | Read-only | Recent `daily-upload.yml` GitHub Actions runs |
| `get_workflow_run` | Read-only | Job/step details for a specific `run_id` |
| `trigger_youtube_upload` | Action | Trigger `daily-upload.yml` (`dry_run=true` by default + duplicate-run guard) |
| `update_video_metadata` | Action | Update title/description/tags/privacy via YouTube Data API v3 |

**Resources:** `youtube://config/channels`, `youtube://config/settings`, `youtube://state/uploads`  
**Health Check:** `GET /health`

---

## Step 1: Deploy to a Live HTTPS URL

Remote MCP connectors in **ChatGPT**, **Claude**, and **Gemini** apps require a public **HTTPS** endpoint (`/mcp`).

### Option A: Google Cloud Run (Recommended)
```bash
gcloud run deploy youtube-automation-mcp \
  --source . \
  --dockerfile mcp_server/Dockerfile \
  --region asia-south1 \
  --allow-unauthenticated \
  --set-env-vars "GITHUB_REPOSITORY=RamX571/youtube-automation,GITHUB_BRANCH=main" \
  --set-env-vars "MCP_AUTH_TOKEN=<STRONG_RANDOM_TOKEN>,GITHUB_TOKEN=<FINE_GRAINED_GH_PAT>"
```
*(Tip: Production mein `--set-secrets` use karein. Endpoint milega: `https://<service-url>/mcp`)*

### Option B: Render / Railway / Fly.io
- Root directory: repo root (`.`)
- Dockerfile path: `mcp_server/Dockerfile`
- Env vars set karein (`mcp_server/.env.example` dekhein):
  - `MCP_AUTH_TOKEN`
  - `GITHUB_TOKEN`
  - `GITHUB_REPOSITORY=RamX571/youtube-automation`
  - *(Optional)* `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN`, `GDRIVE_FOLDER_ID`

### Local Run (Testing / stdio)
```bash
pip install -r mcp_server/requirements.txt

# Remote HTTP mode locally
export MCP_AUTH_TOKEN="$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
export GITHUB_TOKEN="github_pat_..."
python3 -m mcp_server --transport streamable-http --port 8000

# Stdio mode (Claude Desktop / Gemini CLI)
python3 -m mcp_server --transport stdio
```

---

## Step 2: Connect from Gemini, Claude & ChatGPT Apps

Apne deployed URL ko replace karein: `https://<YOUTUBE_MCP_HOST>/mcp`  
*(Agar Facebook MCP bhi connect karna ho to dono ko add kar sakte hain: `https://<FACEBOOK_MCP_HOST>/mcp`)*

### 1. ChatGPT App (Developer Mode / Custom MCP Connector)
1. **Settings → Apps / Connectors → Developer mode** enable karein.
2. **Create Connector / Add MCP Server**:
   - **Name:** `YouTube Automation`
   - **MCP Server URL:** `https://<YOUTUBE_MCP_HOST>/mcp`
   - **Authentication:** Bearer Token / API Key header (`Authorization: Bearer <MCP_AUTH_TOKEN>`)
   - *(Note: If your ChatGPT workspace requires unauthenticated/OAuth connectors, front the Cloud Run URL with an OAuth proxy or Cloudflare Access.)*

### 2. Claude App (claude.ai / Claude Desktop / Claude Code)
- **Claude.ai / Mobile / Desktop Custom Connector:**
  - **Settings → Connectors → Add custom connector**
  - URL: `https://<YOUTUBE_MCP_HOST>/mcp`
  - Header: `Authorization: Bearer <MCP_AUTH_TOKEN>`
- **Claude Code (CLI):**
  ```bash
  claude mcp add --transport http youtube-automation https://<YOUTUBE_MCP_HOST>/mcp \
    --header "Authorization: Bearer <MCP_AUTH_TOKEN>"
  ```
- **Claude Desktop (`claude_desktop_config.json` — local stdio):**
  ```json
  {
    "mcpServers": {
      "youtube-automation": {
        "command": "python3",
        "args": ["-m", "mcp_server", "--transport", "stdio"],
        "cwd": "/path/to/youtube-automation",
        "env": {
          "GITHUB_TOKEN": "github_pat_...",
          "GITHUB_REPOSITORY": "RamX571/youtube-automation"
        }
      }
    }
  }
  ```

### 3. Gemini App / Gemini CLI
- **Gemini CLI (`~/.gemini/settings.json`):**
  ```json
  {
    "mcpServers": {
      "youtube-automation": {
        "httpUrl": "https://<YOUTUBE_MCP_HOST>/mcp",
        "headers": {
          "Authorization": "Bearer <MCP_AUTH_TOKEN>"
        }
      },
      "facebook-automation": {
        "httpUrl": "https://<FACEBOOK_MCP_HOST>/mcp",
        "headers": {
          "Authorization": "Bearer <MCP_AUTH_TOKEN>"
        }
      }
    }
  }
  ```
- **Gemini App / AI Studio / Gemini API (Remote MCP):**
  - Remote MCP Server URL: `https://<YOUTUBE_MCP_HOST>/mcp`
  - Auth Header: `Authorization: Bearer <MCP_AUTH_TOKEN>`

---

## Security Notes
- `MCP_AUTH_TOKEN` HTTP mode mein **required** hai (fail-closed by default).
- Tokens, API keys, aur refresh tokens response errors mein automatically redact hote hain.
- `trigger_youtube_upload` default `dry_run=true` rakhta hai aur overlapping runs ko block karta hai.
- `.env` aur secrets kabhi GitHub par commit mat karein.
