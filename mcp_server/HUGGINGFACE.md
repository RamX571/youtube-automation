# Hugging Face Spaces Free Deploy Guide (YouTube Automation MCP)

Deploy `RamX571/youtube-automation` MCP server **100% free (no credit card)** on **Hugging Face Spaces (Docker)**.

## Space Frontmatter (`README.md` in your Space)
```yaml
---
title: YouTube Automation MCP
emoji: "\U0001F3AC"
colorFrom: red
colorTo: gray
sdk: docker
app_port: 8080
pinned: false
---
```

## Required Encrypted Space Secrets
Set under **Space → Settings → Variables and secrets → New secret**:
- `MCP_AUTH_TOKEN` — strong random Bearer token (e.g. `python3 -c "import secrets; print(secrets.token_urlsafe(32))"`)
- `GITHUB_TOKEN` — fine-grained GitHub PAT (`Actions: Read & write`, `Contents: Read` on `RamX571/youtube-automation`)

## Space Variables
- `GITHUB_REPOSITORY` = `RamX571/youtube-automation`
- `GITHUB_BRANCH` = `main`
- `PORT` = `8080`

## Live Remote MCP URL
```text
https://<hf-username>-youtube-automation-mcp.hf.space/mcp
```
Health check:
```text
https://<hf-username>-youtube-automation-mcp.hf.space/health
```
Use header `Authorization: Bearer <MCP_AUTH_TOKEN>` in **Gemini**, **Claude**, and **ChatGPT** apps!

## Files Needed at Space Root
Copy `mcp_server/Dockerfile` to `Dockerfile` at the Space root, along with `requirements.txt`, `config/`, `state/`, `src/`, `mcp_server/`, and the Space `README.md` frontmatter above.
*(Note: Keep the Space **Private** or **Public** — either way `/mcp` is protected by `MCP_AUTH_TOKEN`; for ChatGPT/Claude/Gemini remote connectors to reach the URL without an HF token, use a **Public** Space with strong `MCP_AUTH_TOKEN`!)*
