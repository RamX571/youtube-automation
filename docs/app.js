(() => {
  const DEFAULT_DATA = {
    version: 1,
    activeWorkspaceId: "ws-default",
    repo: {
      owner: "RamX571",
      name: "youtube-automation",
      branch: "main",
      workflowFile: "daily-upload.yml"
    },
    workspaces: [
      {
        id: "ws-default",
        name: "Main Hindi Channel",
        description: "Primary automated daily YouTube Shorts & video workspace",
        status: "needs_secrets",
        active: true,
        youtube: {
          channelName: "Primary Channel (connect OAuth)",
          channelHandle: "@yourchannel",
          channelId: "",
          categoryId: "22",
          privacyStatus: "private",
          defaultLanguage: "hi",
          clientIdSecret: "YT_CLIENT_ID",
          clientSecretSecret: "YT_CLIENT_SECRET",
          refreshTokenSecret: "YT_REFRESH_TOKEN"
        },
        drive: {
          accountEmail: "ramkumar97985416@gmail.com",
          pendingFolderId: "",
          postedFolderId: "",
          pendingFolderSecret: "GDRIVE_FOLDER_ID",
          postedFolderSecret: "GDRIVE_POSTED_FOLDER_ID"
        },
        schedule: {
          enabled: true,
          cron: "30 4 * * *",
          humanTime: "Daily 10:00 AM IST",
          timezone: "Asia/Kolkata",
          dailyLimit: 1,
          sourceMode: "drive"
        },
        connectedVia: "GitHub Actions OAuth 2.0"
      }
    ]
  };

  const state = {
    config: structuredClone(DEFAULT_DATA),
    configSha: null,
    uploads: [],
    runs: [],
    secretNames: null,
    auth: {
      token: localStorage.getItem("yt_hub_gh_token") || "",
      owner: localStorage.getItem("yt_hub_gh_owner") || "RamX571",
      repo: localStorage.getItem("yt_hub_gh_repo") || "youtube-automation",
      user: null
    }
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function showToast(msg, isError = false) {
    const el = $("toast");
    el.textContent = msg;
    el.style.borderColor = isError ? "var(--danger)" : "var(--primary)";
    el.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add("hidden"), 4000);
  }

  async function ghFetch(path, options = {}) {
    const url = `https://api.github.com${path}`;
    const headers = {
      Accept: "application/vnd.github+json",
      ...(options.headers || {})
    };
    if (state.auth.token) {
      headers.Authorization = `Bearer ${state.auth.token}`;
    }
    const resp = await fetch(url, { ...options, headers });
    if (!resp.ok) {
      let msg = `GitHub API error (${resp.status})`;
      try {
        const body = await resp.json();
        if (body.message) msg = body.message;
      } catch {}
      throw new Error(msg);
    }
    if (resp.status === 204) return null;
    return resp.json();
  }

  function b64DecodeUtf8(b64) {
    const bin = atob(b64.replace(/\s+/g, ""));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  function b64EncodeUtf8(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    return btoa(bin);
  }

  async function loadLocalSnapshots() {
    try {
      const wsResp = await fetch("data/workspaces.json", { cache: "no-store" });
      if (wsResp.ok) state.config = await wsResp.json();
    } catch {}
    try {
      const upResp = await fetch("data/uploaded.json", { cache: "no-store" });
      if (upResp.ok) {
        const data = await upResp.json();
        state.uploads = Array.isArray(data.uploads) ? data.uploads : [];
      }
    } catch {}
  }

  async function loadFromGitHub() {
    if (!state.auth.token) return;
    const { owner, repo } = state.auth;

    try {
      const user = await ghFetch("/user");
      state.auth.user = user;
    } catch (err) {
      state.auth.user = null;
      showToast(`Sign-in failed: ${err.message}`, true);
      return;
    }

    // Load workspaces.json from repo contents
    try {
      const file = await ghFetch(`/repos/${owner}/${repo}/contents/config/workspaces.json`);
      state.configSha = file.sha;
      state.config = JSON.parse(b64DecodeUtf8(file.content));
    } catch (err) {
      console.warn("Could not load config/workspaces.json:", err.message);
    }

    // Load state/uploaded.json
    try {
      const file = await ghFetch(`/repos/${owner}/${repo}/contents/state/uploaded.json`);
      const data = JSON.parse(b64DecodeUtf8(file.content));
      state.uploads = Array.isArray(data.uploads) ? data.uploads : [];
    } catch (err) {
      console.warn("Could not load state/uploaded.json:", err.message);
    }

    // Load secret names only (optional permission)
    try {
      const sec = await ghFetch(`/repos/${owner}/${repo}/actions/secrets`);
      state.secretNames = new Set((sec.secrets || []).map((s) => s.name));
    } catch {
      state.secretNames = null;
    }

    // Load recent workflow runs
    await refreshWorkflowRuns();
  }

  async function refreshWorkflowRuns() {
    if (!state.auth.token) return;
    const { owner, repo } = state.auth;
    try {
      const data = await ghFetch(`/repos/${owner}/${repo}/actions/runs?per_page=10`);
      state.runs = data.workflow_runs || [];
      renderRuns();
      renderKPIs();
    } catch (err) {
      $("runsContainer").innerHTML = `<p class="muted pad">Unable to load runs: ${escapeHtml(err.message)}</p>`;
    }
  }

  async function saveWorkspacesToGitHub(commitMessage) {
    if (!state.auth.user) {
      showToast("Please sign in with GitHub first.", true);
      return false;
    }
    const { owner, repo } = state.auth;
    const content = b64EncodeUtf8(JSON.stringify(state.config, null, 2) + "\n");
    const payload = {
      message: commitMessage,
      content,
      branch: state.config.repo?.branch || "main"
    };
    if (state.configSha) payload.sha = state.configSha;

    const resp = await ghFetch(`/repos/${owner}/${repo}/contents/config/workspaces.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    state.configSha = resp.content.sha;
    showToast("Saved directly to GitHub repo!");
    return true;
  }

  function getActiveWorkspace() {
    return (
      state.config.workspaces.find((w) => w.id === state.config.activeWorkspaceId) ||
      state.config.workspaces[0] ||
      null
    );
  }

  function statusBadge(status) {
    if (status === "active" || status === "success") {
      return `<span class="badge badge-success">${escapeHtml(status)}</span>`;
    }
    if (status === "needs_secrets" || status === "queued" || status === "in_progress") {
      return `<span class="badge badge-warning">${escapeHtml(status.replace("_", " "))}</span>`;
    }
    if (status === "failure") {
      return `<span class="badge badge-danger">${escapeHtml(status)}</span>`;
    }
    return `<span class="badge">${escapeHtml(status || "paused")}</span>`;
  }

  function renderAuthUI() {
    const signedIn = Boolean(state.auth.user);
    $("repoChip").textContent = `${state.auth.owner}/${state.auth.repo}`;
    $("openSecretsLink").href = `https://github.com/${state.auth.owner}/${state.auth.repo}/settings/secrets/actions`;
    $("openActionsLink").href = `https://github.com/${state.auth.owner}/${state.auth.repo}/actions`;

    document.querySelectorAll(".auth-only").forEach((el) => {
      el.classList.toggle("hidden", !signedIn);
    });
    $("viewerBanner").classList.toggle("hidden", signedIn);

    if (signedIn) {
      $("authDot").className = "indicator online";
      $("authLabel").textContent = `@${state.auth.user.login}`;
      $("authHint").textContent = "Signed in. Changes commit to config/workspaces.json on GitHub.";
      $("authBtn").textContent = "Sign Out";
      $("authBtn").className = "btn btn-secondary btn-full";
    } else {
      $("authDot").className = "indicator offline";
      $("authLabel").textContent = "Read-Only Mode";
      $("authHint").textContent = "Sign in with GitHub PAT to add workspaces, switch channels & run workflows.";
      $("authBtn").textContent = "Sign In with GitHub";
      $("authBtn").className = "btn btn-primary btn-full";
    }
  }

  function renderKPIs() {
    const active = getActiveWorkspace();
    $("kpiActiveWs").textContent = active ? active.name : "None";
    $("kpiActiveChannel").textContent = active ? `${active.youtube?.channelName || "—"} (${active.youtube?.privacyStatus || "private"})` : "—";
    $("kpiTotalWs").textContent = String(state.config.workspaces.length);
    $("kpiTotalAccounts").textContent = `${state.config.workspaces.length} channel/Drive mapping(s)`;
    $("kpiSchedule").textContent = active?.schedule?.humanTime || "Not set";
    $("kpiDailyCap").textContent = active ? `Limit: ${active.schedule?.dailyLimit || 1}/day · ${active.schedule?.sourceMode || "drive"}` : "—";
    $("kpiUploads").textContent = String(state.uploads.length);
    if (state.runs.length) {
      const latest = state.runs[0];
      const st = latest.conclusion || latest.status || "unknown";
      $("kpiLastRun").textContent = `Last run: ${st}`;
    } else {
      $("kpiLastRun").textContent = state.auth.user ? "No runs yet" : "Sign in to view live runs";
    }
  }

  function renderSwitcher() {
    const select = $("activeWsSelect");
    select.innerHTML = state.config.workspaces
      .map((w) => `<option value="${escapeHtml(w.id)}" ${w.id === state.config.activeWorkspaceId ? "selected" : ""}>${escapeHtml(w.name)}</option>`)
      .join("");
    select.disabled = !state.auth.user;
  }

  function renderActiveMapping() {
    const active = getActiveWorkspace();
    if (!active) {
      $("activeMappingGrid").innerHTML = `<p class="muted">No workspace configured.</p>`;
      $("secretsGrid").innerHTML = "";
      return;
    }
    $("activeMappingGrid").innerHTML = `
      <div class="mapping-box">
        <div class="label">YouTube Channel</div>
        <div class="value">${escapeHtml(active.youtube?.channelName)}</div>
        <div class="sub">${escapeHtml(active.youtube?.channelHandle || "")} · Category ${escapeHtml(active.youtube?.categoryId || "22")}</div>
      </div>
      <div class="mapping-box">
        <div class="label">Google Drive Account</div>
        <div class="value">${escapeHtml(active.drive?.accountEmail || "Not specified")}</div>
        <div class="sub">Source: ${escapeHtml(active.schedule?.sourceMode || "drive")}</div>
      </div>
      <div class="mapping-box">
        <div class="label">Privacy &amp; Safety Cap</div>
        <div class="value">${escapeHtml(active.youtube?.privacyStatus || "private")}</div>
        <div class="sub">Daily limit: ${escapeHtml(active.schedule?.dailyLimit || 1)} video/day</div>
      </div>
      <div class="mapping-box">
        <div class="label">Cron Schedule</div>
        <div class="value">${escapeHtml(active.schedule?.humanTime || "Daily 10:00 AM IST")}</div>
        <div class="sub"><code>${escapeHtml(active.schedule?.cron || "30 4 * * *")}</code> (${escapeHtml(active.schedule?.timezone || "Asia/Kolkata")})</div>
      </div>
    `;

    const secretKeys = [
      active.youtube?.clientIdSecret || "YT_CLIENT_ID",
      active.youtube?.clientSecretSecret || "YT_CLIENT_SECRET",
      active.youtube?.refreshTokenSecret || "YT_REFRESH_TOKEN",
      active.drive?.pendingFolderSecret || "GDRIVE_FOLDER_ID",
      active.drive?.postedFolderSecret || "GDRIVE_POSTED_FOLDER_ID"
    ];
    $("secretsGrid").innerHTML = secretKeys
      .map((name) => {
        let badge = `<span class="badge">Check GitHub</span>`;
        if (state.secretNames) {
          badge = state.secretNames.has(name)
            ? `<span class="badge badge-success">Set</span>`
            : `<span class="badge badge-danger">Missing</span>`;
        }
        return `<div class="secret-pill"><span>${escapeHtml(name)}</span>${badge}</div>`;
      })
      .join("");
  }

  function renderWorkspaces() {
    const signedIn = Boolean(state.auth.user);
    $("workspacesGrid").innerHTML = state.config.workspaces
      .map((w) => {
        const isActive = w.id === state.config.activeWorkspaceId;
        return `
          <div class="ws-card ${isActive ? "is-active" : ""}">
            <div class="ws-card-head">
              <div>
                <div class="ws-title">${escapeHtml(w.name)}</div>
                <div class="ws-desc">${escapeHtml(w.description || "")}</div>
              </div>
              <div class="row-actions">
                ${isActive ? `<span class="badge badge-info">Active</span>` : ""}
                ${statusBadge(w.status)}
              </div>
            </div>
            <div class="ws-kv">
              <span>YouTube</span><span>${escapeHtml(w.youtube?.channelName)} (${escapeHtml(w.youtube?.channelHandle || "-")})</span>
              <span>Privacy</span><span>${escapeHtml(w.youtube?.privacyStatus || "private")}</span>
              <span>Drive</span><span>${escapeHtml(w.drive?.accountEmail || "-")}</span>
              <span>Schedule</span><span>${escapeHtml(w.schedule?.humanTime || "-")} (<code>${escapeHtml(w.schedule?.cron || "")}</code>)</span>
              <span>Secret Keys</span><span><code>${escapeHtml(w.youtube?.clientIdSecret)}</code>, <code>${escapeHtml(w.drive?.pendingFolderSecret)}</code></span>
            </div>
            ${
              signedIn
                ? `<div class="ws-actions">
                    ${isActive ? "" : `<button class="btn btn-sm btn-primary" data-set-active="${escapeHtml(w.id)}">Set Active</button>`}
                    <button class="btn btn-sm btn-secondary" data-edit-ws="${escapeHtml(w.id)}">Edit</button>
                    ${state.config.workspaces.length > 1 ? `<button class="btn btn-sm btn-danger" data-delete-ws="${escapeHtml(w.id)}">Delete</button>` : ""}
                  </div>`
                : ""
            }
          </div>
        `;
      })
      .join("");

    document.querySelectorAll("[data-set-active]").forEach((btn) => {
      btn.addEventListener("click", () => switchActiveWorkspace(btn.dataset.setActive));
    });
    document.querySelectorAll("[data-edit-ws]").forEach((btn) => {
      btn.addEventListener("click", () => openWorkspaceModal(btn.dataset.editWs));
    });
    document.querySelectorAll("[data-delete-ws]").forEach((btn) => {
      btn.addEventListener("click", () => deleteWorkspace(btn.dataset.deleteWs));
    });
  }

  function renderScheduleTable() {
    $("scheduleTableBody").innerHTML = state.config.workspaces
      .map(
        (w) => `
      <tr>
        <td><strong>${escapeHtml(w.name)}</strong>${w.id === state.config.activeWorkspaceId ? ' <span class="badge badge-info">Active</span>' : ""}</td>
        <td>${escapeHtml(w.youtube?.channelName)}</td>
        <td><code>${escapeHtml(w.schedule?.sourceMode || "drive")}</code></td>
        <td>${escapeHtml(w.schedule?.humanTime)}<br /><code class="muted">${escapeHtml(w.schedule?.cron)}</code></td>
        <td>${escapeHtml(w.youtube?.privacyStatus || "private")}</td>
        <td>${escapeHtml(w.schedule?.dailyLimit || 1)}/day</td>
        <td>${statusBadge(w.status)}</td>
      </tr>`
      )
      .join("");
  }

  function renderRuns() {
    if (!state.auth.user) {
      $("runsContainer").innerHTML = `<p class="muted pad">Sign in with GitHub PAT to inspect live workflow runs and trigger uploads directly from this page.</p>`;
      return;
    }
    if (!state.runs.length) {
      $("runsContainer").innerHTML = `<p class="muted pad">No GitHub Actions runs found yet.</p>`;
      return;
    }
    $("runsContainer").innerHTML = `
      <table>
        <thead>
          <tr><th>Workflow</th><th>Event</th><th>Status</th><th>Started</th><th>Link</th></tr>
        </thead>
        <tbody>
          ${state.runs
            .map(
              (r) => `
            <tr>
              <td>${escapeHtml(r.name)}</td>
              <td><code>${escapeHtml(r.event)}</code></td>
              <td>${statusBadge(r.conclusion || r.status)}</td>
              <td>${escapeHtml(new Date(r.created_at).toLocaleString())}</td>
              <td><a class="btn btn-sm btn-secondary" href="${escapeHtml(r.html_url)}" target="_blank" rel="noopener noreferrer">View ↗</a></td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>
    `;
  }

  function renderHistory() {
    $("historyCountBadge").textContent = `${state.uploads.length} video${state.uploads.length === 1 ? "" : "s"}`;
    if (!state.uploads.length) {
      $("historyContainer").innerHTML = `<p class="muted pad">No videos uploaded yet. Once your GitHub Secrets are configured and the workflow runs, uploaded videos will appear here automatically.</p>`;
      return;
    }
    $("historyContainer").innerHTML = `
      <table>
        <thead>
          <tr><th>Title</th><th>Privacy</th><th>Source</th><th>Uploaded At</th><th>Video</th></tr>
        </thead>
        <tbody>
          ${state.uploads
            .slice()
            .reverse()
            .map(
              (u) => `
            <tr>
              <td><strong>${escapeHtml(u.title || u.filename)}</strong></td>
              <td>${escapeHtml(u.privacy_status || "-")}</td>
              <td><code>${escapeHtml(u.source || "-")}</code></td>
              <td>${escapeHtml(u.uploaded_at || "-")}</td>
              <td>${u.youtube_video_id ? `<a class="btn btn-sm btn-secondary" href="https://www.youtube.com/watch?v=${escapeHtml(u.youtube_video_id)}" target="_blank" rel="noopener noreferrer">Watch ↗</a>` : "-"}</td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>
    `;
  }

  function renderAll() {
    renderAuthUI();
    renderSwitcher();
    renderKPIs();
    renderActiveMapping();
    renderWorkspaces();
    renderScheduleTable();
    renderRuns();
    renderHistory();
  }

  async function switchActiveWorkspace(id) {
    if (!state.auth.user) return;
    state.config.activeWorkspaceId = id;
    state.config.workspaces.forEach((w) => (w.active = w.id === id));
    renderAll();
    try {
      await saveWorkspacesToGitHub(`chore: switch active workspace to ${id}`);
    } catch (err) {
      showToast(`Failed to save: ${err.message}`, true);
    }
  }

  async function deleteWorkspace(id) {
    if (!state.auth.user) return;
    if (!confirm("Delete this workspace mapping from config/workspaces.json?")) return;
    state.config.workspaces = state.config.workspaces.filter((w) => w.id !== id);
    if (state.config.activeWorkspaceId === id && state.config.workspaces.length) {
      state.config.activeWorkspaceId = state.config.workspaces[0].id;
    }
    renderAll();
    try {
      await saveWorkspacesToGitHub(`chore: remove workspace ${id}`);
    } catch (err) {
      showToast(`Delete failed: ${err.message}`, true);
    }
  }

  function openWorkspaceModal(editId = null) {
    const ws = editId ? state.config.workspaces.find((w) => w.id === editId) : null;
    $("wsModalTitle").textContent = ws ? "Edit Workspace / Account" : "Add Workspace / Account";
    $("wsIdInput").value = ws ? ws.id : "";
    $("wsNameInput").value = ws ? ws.name : "";
    $("wsStatusInput").value = ws ? ws.status : "needs_secrets";
    $("wsDescInput").value = ws ? ws.description || "" : "";
    $("ytChannelNameInput").value = ws ? ws.youtube?.channelName || "" : "";
    $("ytHandleInput").value = ws ? ws.youtube?.channelHandle || "" : "";
    $("ytPrivacyInput").value = ws ? ws.youtube?.privacyStatus || "private" : "private";
    $("ytCategoryInput").value = ws ? ws.youtube?.categoryId || "22" : "22";
    $("ytClientIdSecretInput").value = ws ? ws.youtube?.clientIdSecret || "YT_CLIENT_ID" : "YT_CLIENT_ID";
    $("ytClientSecretNameInput").value = ws ? ws.youtube?.clientSecretSecret || "YT_CLIENT_SECRET" : "YT_CLIENT_SECRET";
    $("ytRefreshSecretInput").value = ws ? ws.youtube?.refreshTokenSecret || "YT_REFRESH_TOKEN" : "YT_REFRESH_TOKEN";
    $("driveEmailInput").value = ws ? ws.drive?.accountEmail || "" : "";
    $("drivePendingIdInput").value = ws ? ws.drive?.pendingFolderId || "" : "";
    $("drivePostedIdInput").value = ws ? ws.drive?.postedFolderId || "" : "";
    $("drivePendingSecretInput").value = ws ? ws.drive?.pendingFolderSecret || "GDRIVE_FOLDER_ID" : "GDRIVE_FOLDER_ID";
    $("drivePostedSecretInput").value = ws ? ws.drive?.postedFolderSecret || "GDRIVE_POSTED_FOLDER_ID" : "GDRIVE_POSTED_FOLDER_ID";
    $("schedHumanInput").value = ws ? ws.schedule?.humanTime || "Daily 10:00 AM IST" : "Daily 10:00 AM IST";
    $("schedCronInput").value = ws ? ws.schedule?.cron || "30 4 * * *" : "30 4 * * *";
    $("schedSourceInput").value = ws ? ws.schedule?.sourceMode || "drive" : "drive";
    $("schedLimitInput").value = ws ? ws.schedule?.dailyLimit || 1 : 1;
    $("wsModal").classList.remove("hidden");
  }

  async function dispatchWorkflow(dryRunOverride = null) {
    if (!state.auth.user) {
      showToast("Please sign in first.", true);
      return;
    }
    const { owner, repo } = state.auth;
    const wf = state.config.repo?.workflowFile || "daily-upload.yml";
    const inputs = {
      source: $("runSourceSelect").value || "drive",
      privacy_status: $("runPrivacySelect").value || "",
      dry_run: String(dryRunOverride !== null ? dryRunOverride : $("runDryRunCheck").checked)
    };
    try {
      await ghFetch(`/repos/${owner}/${repo}/actions/workflows/${wf}/dispatches`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ref: state.config.repo?.branch || "main",
          inputs
        })
      });
      $("runModal").classList.add("hidden");
      showToast("GitHub Action workflow dispatched!");
      setTimeout(refreshWorkflowRuns, 2500);
    } catch (err) {
      showToast(`Dispatch failed: ${err.message}`, true);
    }
  }

  function wireEvents() {
    // Tabs
    const titles = {
      overview: ["Overview", "Track which YouTube channel, Google Drive account, and schedule is active."],
      workspaces: ["Workspaces & Accounts", "Add new accounts, channels, and switch active workspace anytime."],
      schedule: ["Schedule & Queue", "View scheduled GitHub Actions jobs across all workspaces."],
      runs: ["GitHub Actions", "Monitor runs and trigger daily upload workflows directly."],
      history: ["Upload History", "All completed YouTube uploads recorded in state/uploaded.json."]
    };
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const tab = btn.dataset.tab;
        document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tab}`));
        $("pageTitle").textContent = titles[tab][0];
        $("pageSubtitle").textContent = titles[tab][1];
        $("sidebar").classList.remove("open");
      });
    });

    $("mobileMenuBtn").addEventListener("click", () => $("sidebar").classList.toggle("open"));

    // Close modals
    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => $(btn.dataset.close).classList.add("hidden"));
    });

    // Auth buttons
    $("authBtn").addEventListener("click", () => {
      if (state.auth.user) {
        localStorage.removeItem("yt_hub_gh_token");
        state.auth.token = "";
        state.auth.user = null;
        state.secretNames = null;
        state.runs = [];
        renderAll();
        showToast("Signed out.");
      } else {
        $("ghOwnerInput").value = state.auth.owner;
        $("ghRepoInput").value = state.auth.repo;
        $("authModal").classList.remove("hidden");
      }
    });
    $("bannerSignInBtn").addEventListener("click", () => $("authModal").classList.remove("hidden"));

    $("saveAuthBtn").addEventListener("click", async () => {
      const owner = $("ghOwnerInput").value.trim() || "RamX571";
      const repo = $("ghRepoInput").value.trim() || "youtube-automation";
      const token = $("ghTokenInput").value.trim();
      if (!token) return showToast("Please paste a GitHub token.", true);
      state.auth.owner = owner;
      state.auth.repo = repo;
      state.auth.token = token;
      localStorage.setItem("yt_hub_gh_owner", owner);
      localStorage.setItem("yt_hub_gh_repo", repo);
      localStorage.setItem("yt_hub_gh_token", token);
      await loadFromGitHub();
      if (state.auth.user) {
        $("authModal").classList.add("hidden");
        $("ghTokenInput").value = "";
        showToast(`Signed in as @${state.auth.user.login}`);
      }
      renderAll();
    });

    // Workspace controls
    $("activeWsSelect").addEventListener("change", (e) => switchActiveWorkspace(e.target.value));
    $("addWsTopBtn").addEventListener("click", () => openWorkspaceModal());
    $("addWsBtn").addEventListener("click", () => openWorkspaceModal());
    $("editActiveWsBtn").addEventListener("click", () => {
      const active = getActiveWorkspace();
      if (active) openWorkspaceModal(active.id);
    });

    $("wsForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const existingId = $("wsIdInput").value.trim();
      const id = existingId || `ws-${Date.now().toString(36)}`;
      const entry = {
        id,
        name: $("wsNameInput").value.trim(),
        description: $("wsDescInput").value.trim(),
        status: $("wsStatusInput").value,
        active: state.config.activeWorkspaceId === id || !state.config.workspaces.length,
        youtube: {
          channelName: $("ytChannelNameInput").value.trim(),
          channelHandle: $("ytHandleInput").value.trim(),
          channelId: "",
          categoryId: $("ytCategoryInput").value.trim() || "22",
          privacyStatus: $("ytPrivacyInput").value,
          defaultLanguage: "hi",
          clientIdSecret: $("ytClientIdSecretInput").value.trim() || "YT_CLIENT_ID",
          clientSecretSecret: $("ytClientSecretNameInput").value.trim() || "YT_CLIENT_SECRET",
          refreshTokenSecret: $("ytRefreshSecretInput").value.trim() || "YT_REFRESH_TOKEN"
        },
        drive: {
          accountEmail: $("driveEmailInput").value.trim(),
          pendingFolderId: $("drivePendingIdInput").value.trim(),
          postedFolderId: $("drivePostedIdInput").value.trim(),
          pendingFolderSecret: $("drivePendingSecretInput").value.trim() || "GDRIVE_FOLDER_ID",
          postedFolderSecret: $("drivePostedSecretInput").value.trim() || "GDRIVE_POSTED_FOLDER_ID"
        },
        schedule: {
          enabled: true,
          cron: $("schedCronInput").value.trim() || "30 4 * * *",
          humanTime: $("schedHumanInput").value.trim() || "Daily 10:00 AM IST",
          timezone: "Asia/Kolkata",
          dailyLimit: Number($("schedLimitInput").value) || 1,
          sourceMode: $("schedSourceInput").value || "drive"
        },
        connectedVia: "GitHub Actions OAuth 2.0"
      };

      const idx = state.config.workspaces.findIndex((w) => w.id === id);
      if (idx >= 0) {
        state.config.workspaces[idx] = entry;
      } else {
        state.config.workspaces.push(entry);
      }
      if (!state.config.activeWorkspaceId) state.config.activeWorkspaceId = id;

      $("wsModal").classList.add("hidden");
      renderAll();
      try {
        await saveWorkspacesToGitHub(`chore: ${idx >= 0 ? "update" : "add"} workspace ${entry.name}`);
      } catch (err) {
        showToast(`Save failed: ${err.message}`, true);
      }
    });

    // Workflow actions
    $("runWorkflowTopBtn").addEventListener("click", () => $("runModal").classList.remove("hidden"));
    $("confirmRunBtn").addEventListener("click", () => dispatchWorkflow());
    $("triggerDryRunBtn").addEventListener("click", () => dispatchWorkflow(true));
    $("refreshRunsBtn").addEventListener("click", refreshWorkflowRuns);
  }

  async function init() {
    wireEvents();
    await loadLocalSnapshots();
    if (state.auth.token) {
      await loadFromGitHub();
    }
    renderAll();
  }

  init();
})();
