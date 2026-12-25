(() => {
  const REPO_OWNER = "RamX571";
  const REPO_NAME = "youtube-automation";

  const KNOWN_SECRETS = [
    { name: "YT_CLIENT_ID", desc: "Google OAuth Client ID", required: true },
    { name: "YT_CLIENT_SECRET", desc: "Google OAuth Client Secret", required: true },
    { name: "YT_REFRESH_TOKEN", desc: "Channel 1 Refresh Token", required: true },
    { name: "GDRIVE_FOLDER_ID", desc: "Drive Pending Videos Folder", required: true },
    { name: "GDRIVE_POSTED_FOLDER_ID", desc: "Drive Posted Videos Folder", required: false },
    { name: "YT_REFRESH_TOKEN_2", desc: "Channel 2 Refresh Token (Optional)", required: false },
    { name: "GDRIVE_FOLDER_ID_2", desc: "Channel 2 Drive Folder (Optional)", required: false }
  ];

  const I18N = {
    en: {
      tabHome: "Home",
      tabChannels: "Channels",
      tabActivity: "Activity",
      signInBtn: "Sign In",
      runBtn: "▶ Run Upload",
      switchBtn: "Switch Channel",
      addSecretBtn: "+ Add Secret",
      statChannels: "Channels",
      statLimit: "Daily Limit",
      statUploads: "Uploads",
      secretsTitle: "GitHub Repo Secrets",
      secretsSub: "Values stay encrypted inside GitHub Actions. Never paste secrets in chat.",
      addOnGhBtn: "+ Add on GitHub ↗",
      channelsTitle: "Workspaces & YouTube Channels",
      channelsSub: "Add multiple channels, switch active workspace, or connect live stats.",
      addWsBtn: "+ New Channel",
      ytConnectTitle: "Connect YouTube Account (Live Stats)",
      ytConnectSub: "Enter your public OAuth Client ID (never Client Secret) to preview channel avatar, subscribers & videos.",
      saveBtn: "Save",
      connectYtBtn: "Connect YouTube",
      runsTitle: "Recent GitHub Actions",
      historyTitle: "Uploaded Videos"
    },
    hi: {
      tabHome: "होम",
      tabChannels: "चैनल",
      tabActivity: "एक्टिविटी",
      signInBtn: "साइन इन",
      runBtn: "▶ अपलोड चलाएं",
      switchBtn: "चैनल बदलें",
      addSecretBtn: "+ सीक्रेट जोड़ें",
      statChannels: "चैनल",
      statLimit: "डेली लिमिट",
      statUploads: "अपलोड्स",
      secretsTitle: "GitHub रिपो Secrets",
      secretsSub: "सीक्रेट वैल्यू GitHub Actions में एन्क्रिप्टेड रहती हैं। चैट में कभी पेस्ट न करें।",
      addOnGhBtn: "+ GitHub पर जोड़ें ↗",
      channelsTitle: "वर्कस्पेस और YouTube चैनल",
      channelsSub: "मल्टीपल चैनल जोड़ें, एक्टिव चैनल बदलें और लाइव स्टैट्स कनेक्ट करें।",
      addWsBtn: "+ नया चैनल",
      ytConnectTitle: "YouTube अकाउंट कनेक्ट करें (लाइव स्टैट्स)",
      ytConnectSub: "पब्लिक OAuth Client ID डालकर (Client Secret नहीं) चैनल अवतार, सब्सक्राइबर्स और वीडियो देखें।",
      saveBtn: "सेव",
      connectYtBtn: "YouTube कनेक्ट करें",
      runsTitle: "हाल के GitHub Actions",
      historyTitle: "अपलोड वीडियो"
    }
  };

  const state = {
    lang: localStorage.getItem("yt_hub_lang") || "en",
    config: {
      version: 1,
      activeWorkspaceId: "ws-default",
      repo: { owner: REPO_OWNER, name: REPO_NAME, branch: "main", workflowFile: "daily-upload.yml" },
      workspaces: [
        {
          id: "ws-default",
          name: "Main Hindi Channel",
          status: "active",
          youtube: {
            channelName: "Main Channel (OAuth Ready)",
            channelHandle: "@yourchannel",
            privacyStatus: "private",
            refreshTokenSecret: "YT_REFRESH_TOKEN"
          },
          drive: { pendingFolderSecret: "GDRIVE_FOLDER_ID" },
          schedule: { humanTime: "Daily 10:00 AM IST", dailyLimit: 0, sourceMode: "drive" }
        }
      ]
    },
    configSha: null,
    uploads: [],
    runs: [],
    secretNames: null,
    token: localStorage.getItem("yt_hub_gh_token") || "",
    user: null,
    googleClientId: localStorage.getItem("yt_hub_google_client_id") || "",
    ytAccounts: JSON.parse(localStorage.getItem("yt_hub_yt_accounts") || "[]")
  };

  const $ = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");

  function toast(msg, isErr = false) {
    const el = $("toast");
    el.textContent = msg;
    el.style.borderColor = isErr ? "var(--danger)" : "var(--cyan)";
    el.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add("hidden"), 3500);
  }

  const b64Decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s+/g, "")), (c) => c.charCodeAt(0)));
  const b64Encode = (str) => btoa(String.fromCharCode(...new TextEncoder().encode(str)));

  async function gh(path, opts = {}) {
    const headers = { Accept: "application/vnd.github+json", ...(opts.headers || {}) };
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    const r = await fetch(`https://api.github.com${path}`, { ...opts, headers });
    if (!r.ok) {
      let msg = `GitHub ${r.status}`;
      try { msg = (await r.json()).message || msg; } catch {}
      throw new Error(msg);
    }
    return r.status === 204 ? null : r.json();
  }

  function activeWs() {
    return state.config.workspaces.find((w) => w.id === state.config.activeWorkspaceId) || state.config.workspaces[0];
  }

  async function loadSnapshots() {
    try {
      const r = await fetch("data/workspaces.json", { cache: "no-store" });
      if (r.ok) state.config = await r.json();
    } catch {}
    try {
      const r = await fetch("data/uploaded.json", { cache: "no-store" });
      if (r.ok) state.uploads = (await r.json()).uploads || [];
    } catch {}
  }

  async function loadGitHub() {
    if (!state.token) return;
    try {
      state.user = await gh("/user");
    } catch (e) {
      state.user = null;
      toast(`Sign-in failed: ${e.message}`, true);
      return;
    }
    try {
      const f = await gh(`/repos/${REPO_OWNER}/${REPO_NAME}/contents/config/workspaces.json`);
      state.configSha = f.sha;
      state.config = JSON.parse(b64Decode(f.content));
    } catch {}
    try {
      const f = await gh(`/repos/${REPO_OWNER}/${REPO_NAME}/contents/state/uploaded.json`);
      state.uploads = JSON.parse(b64Decode(f.content)).uploads || [];
    } catch {}
    try {
      const s = await gh(`/repos/${REPO_OWNER}/${REPO_NAME}/actions/secrets`);
      state.secretNames = new Set((s.secrets || []).map((x) => x.name));
    } catch {
      state.secretNames = null;
    }
    await loadRuns();
  }

  async function loadRuns() {
    if (!state.token) return;
    try {
      const data = await gh(`/repos/${REPO_OWNER}/${REPO_NAME}/actions/runs?per_page=10`);
      state.runs = data.workflow_runs || [];
      renderActivity();
    } catch (e) {
      $("runsWrap").innerHTML = `<p class="muted sm">Could not load runs: ${esc(e.message)}</p>`;
    }
  }

  async function saveConfig(msg) {
    if (!state.user) return toast("Sign in with GitHub first.", true);
    const body = {
      message: msg,
      content: b64Encode(JSON.stringify(state.config, null, 2) + "\n"),
      branch: state.config.repo?.branch || "main"
    };
    if (state.configSha) body.sha = state.configSha;
    const res = await gh(`/repos/${REPO_OWNER}/${REPO_NAME}/contents/config/workspaces.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    state.configSha = res.content.sha;
    toast("Saved to GitHub!");
  }

  async function dispatchUpload(inputs) {
    if (!state.user) return toast("Sign in with GitHub first.", true);
    try {
      await gh(`/repos/${REPO_OWNER}/${REPO_NAME}/actions/workflows/daily-upload.yml/dispatches`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ref: "main", inputs })
      });
      toast("Workflow dispatched!");
      setTimeout(loadRuns, 3000);
    } catch (e) {
      toast(`Failed: ${e.message}`, true);
    }
  }

  function renderI18n() {
    const d = I18N[state.lang] || I18N.en;
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      if (d[el.dataset.i18n]) el.textContent = d[el.dataset.i18n];
    });
    $("langToggle").textContent = state.lang === "en" ? "EN / हिं" : "हिं / EN";
  }

  function renderHome() {
    const ws = activeWs();
    const signedIn = Boolean(state.user);
    document.querySelectorAll(".auth-only").forEach((el) => el.classList.toggle("hidden", !signedIn));

    $("authBtn").textContent = signedIn ? `@${state.user.login}` : I18N[state.lang].signInBtn;
    $("authBtn").className = signedIn ? "btn btn-ghost" : "btn btn-primary";
    $("modePill").innerHTML = `<span class="dot ${signedIn ? "online" : ""}"></span> <span>${signedIn ? "Owner" : "Read-Only"}</span>`;

    if (ws) {
      $("activeName").textContent = ws.name;
      $("activeSub").textContent = `${ws.youtube?.channelName || "Channel"} • ${ws.schedule?.humanTime || "On-demand"}`;
      const lim = Number(ws.schedule?.dailyLimit ?? 0);
      $("limitPill").textContent = lim === 0 ? "∞ Unlimited" : `${lim} / day`;
      $("statLimit").textContent = lim === 0 ? "∞" : String(lim);
    }
    $("statChannels").textContent = String(state.config.workspaces.length);
    $("statUploads").textContent = String(state.uploads.length);

    // Secrets checklist
    $("secretList").innerHTML = KNOWN_SECRETS.map((s) => {
      const hasList = state.secretNames !== null;
      const isSet = hasList ? state.secretNames.has(s.name) : false;
      const rowCls = hasList ? (isSet ? "is-ok" : s.required ? "is-miss" : "") : "";
      const badge = hasList
        ? isSet
          ? `<span class="pill ok">✓ Set</span>`
          : `<span class="pill ${s.required ? "warn" : ""}">${s.required ? "Missing" : "Optional"}</span>`
        : `<button class="btn btn-ghost btn-sm" data-copy-sec="${esc(s.name)}">Copy</button>`;
      return `
        <div class="secret-row ${rowCls}">
          <div>
            <div class="secret-name">${esc(s.name)}</div>
            <div class="secret-desc">${esc(s.desc)}</div>
          </div>
          ${badge}
        </div>`;
    }).join("");

    document.querySelectorAll("[data-copy-sec]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(btn.dataset.copySec);
          toast(`Copied ${btn.dataset.copySec}`);
        } catch {}
      });
    });
  }

  function renderChannels() {
    const signedIn = Boolean(state.user);
    $("wsGrid").innerHTML = state.config.workspaces
      .map((ws) => {
        const isAct = ws.id === state.config.activeWorkspaceId;
        const lim = Number(ws.schedule?.dailyLimit ?? 0) === 0 ? "∞ Unlimited" : `${ws.schedule.dailyLimit}/day`;
        return `
        <div class="ws-card glass-soft ${isAct ? "active" : ""}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <div class="ws-title">${esc(ws.name)}</div>
            ${isAct ? `<span class="pill accent">Active</span>` : ""}
          </div>
          <div class="ws-meta">
            ${esc(ws.youtube?.channelName || "—")} (${esc(ws.youtube?.channelHandle || "")})<br/>
            Token: <code>${esc(ws.youtube?.refreshTokenSecret || "YT_REFRESH_TOKEN")}</code><br/>
            Limit: ${esc(lim)} • Privacy: ${esc(ws.youtube?.privacyStatus || "private")}
          </div>
          ${
            signedIn
              ? `<div class="ws-actions">
                  ${!isAct ? `<button class="btn btn-primary btn-sm" data-act="${esc(ws.id)}">Use</button>` : ""}
                  <button class="btn btn-ghost btn-sm" data-edit="${esc(ws.id)}">Edit</button>
                  ${state.config.workspaces.length > 1 ? `<button class="btn btn-danger btn-sm" data-del="${esc(ws.id)}">Delete</button>` : ""}
                </div>`
              : ""
          }
        </div>`;
      })
      .join("");

    document.querySelectorAll("[data-act]").forEach((b) =>
      b.addEventListener("click", async () => {
        state.config.activeWorkspaceId = b.dataset.act;
        await saveConfig(`chore: switch workspace to ${b.dataset.act}`);
        renderAll();
      })
    );
    document.querySelectorAll("[data-edit]").forEach((b) => b.addEventListener("click", () => openWsModal(b.dataset.edit)));
    document.querySelectorAll("[data-del]").forEach((b) =>
      b.addEventListener("click", async () => {
        state.config.workspaces = state.config.workspaces.filter((w) => w.id !== b.dataset.del);
        if (state.config.activeWorkspaceId === b.dataset.del) {
          state.config.activeWorkspaceId = state.config.workspaces[0]?.id || "";
        }
        await saveConfig(`chore: delete workspace ${b.dataset.del}`);
        renderAll();
      })
    );

    $("googleClientIdInput").value = state.googleClientId;
    $("ytAccountsList").innerHTML = state.ytAccounts.length
      ? state.ytAccounts
          .map(
            (a) => `
          <div class="yt-item">
            ${a.avatar ? `<img src="${esc(a.avatar)}" alt="${esc(a.title)}" />` : ""}
            <div style="flex:1">
              <strong>${esc(a.title)}</strong>
              <div class="muted sm">${esc(a.subs)} subs • ${esc(a.videos)} videos</div>
            </div>
          </div>`
          )
          .join("")
      : "";
  }

  function renderActivity() {
    if (!state.user) {
      $("runsWrap").innerHTML = `<p class="muted sm">Sign in with GitHub to view live Actions runs.</p>`;
    } else if (!state.runs.length) {
      $("runsWrap").innerHTML = `<p class="muted sm">No workflow runs yet.</p>`;
    } else {
      $("runsWrap").innerHTML = `
        <table>
          <thead><tr><th>Workflow</th><th>Status</th><th>Time</th><th>Logs</th></tr></thead>
          <tbody>
            ${state.runs
              .map((r) => {
                const st = r.conclusion || r.status;
                const cls = st === "success" ? "ok" : st === "failure" ? "bad" : "warn";
                return `<tr>
                  <td>${esc(r.name)}</td>
                  <td><span class="pill ${cls}">${esc(st)}</span></td>
                  <td>${esc(new Date(r.created_at).toLocaleString())}</td>
                  <td><a href="${esc(r.html_url)}" target="_blank" rel="noopener noreferrer">Open ↗</a></td>
                </tr>`;
              })
              .join("")}
          </tbody>
        </table>`;
    }

    $("historyBadge").textContent = String(state.uploads.length);
    $("historyWrap").innerHTML = state.uploads.length
      ? `<table>
          <thead><tr><th>Title</th><th>Privacy</th><th>Date</th><th>Link</th></tr></thead>
          <tbody>
            ${[...state.uploads]
              .reverse()
              .map(
                (u) => `<tr>
                  <td>${esc(u.title || u.filename)}</td>
                  <td>${esc(u.privacy_status || "private")}</td>
                  <td>${esc(u.uploaded_at_utc ? new Date(u.uploaded_at_utc).toLocaleDateString() : "—")}</td>
                  <td>${u.youtube_url ? `<a href="${esc(u.youtube_url)}" target="_blank" rel="noopener noreferrer">Watch ↗</a>` : "—"}</td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>`
      : `<p class="muted sm">No uploads recorded yet.</p>`;
  }

  function renderAll() {
    renderI18n();
    renderHome();
    renderChannels();
    renderActivity();
    $("runWsSelect").innerHTML = state.config.workspaces
      .map((w) => `<option value="${esc(w.id)}">${esc(w.name)}</option>`)
      .join("");
  }

  function switchTab(name) {
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
    document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === `panel-${name}`));
  }

  function openWsModal(editId = null) {
    const ws = editId ? state.config.workspaces.find((w) => w.id === editId) : null;
    $("wsModalTitle").textContent = ws ? "Edit Channel" : "Add Channel";
    $("wsIdInput").value = ws?.id || "";
    $("wsNameInput").value = ws?.name || "";
    $("ytChannelNameInput").value = ws?.youtube?.channelName || "";
    $("ytHandleInput").value = ws?.youtube?.channelHandle || "";
    $("ytPrivacyInput").value = ws?.youtube?.privacyStatus || "private";
    $("ytRefreshSecretInput").value = ws?.youtube?.refreshTokenSecret || "YT_REFRESH_TOKEN";
    $("schedLimitInput").value = ws?.schedule?.dailyLimit ?? 0;
    $("drivePendingSecretInput").value = ws?.drive?.pendingFolderSecret || "GDRIVE_FOLDER_ID";
    $("wsModal").classList.remove("hidden");
  }

  function connectGoogleYouTube() {
    const cid = ($("googleClientIdInput").value || state.googleClientId).trim();
    if (!cid) return toast("Enter your public Google OAuth Client ID first.", true);
    if (!window.google?.accounts?.oauth2) return toast("Google script loading, try again.", true);
    state.googleClientId = cid;
    localStorage.setItem("yt_hub_google_client_id", cid);
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: cid,
      scope: "https://www.googleapis.com/auth/youtube.readonly",
      prompt: "select_account",
      callback: async (resp) => {
        if (!resp.access_token) return toast("Sign-in canceled.", true);
        try {
          const d = await (await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true", {
            headers: { Authorization: `Bearer ${resp.access_token}` }
          })).json();
          const ch = d.items?.[0];
          if (!ch) return toast("No YouTube channel found.", true);
          const entry = {
            id: ch.id,
            title: ch.snippet?.title || "Channel",
            avatar: ch.snippet?.thumbnails?.default?.url || "",
            subs: ch.statistics?.subscriberCount ?? "0",
            videos: ch.statistics?.videoCount ?? "0"
          };
          const i = state.ytAccounts.findIndex((x) => x.id === entry.id);
          if (i >= 0) state.ytAccounts[i] = entry;
          else state.ytAccounts.push(entry);
          localStorage.setItem("yt_hub_yt_accounts", JSON.stringify(state.ytAccounts));
          renderChannels();
          toast(`Connected ${entry.title}!`);
        } catch (e) {
          toast(`YouTube error: ${e.message}`, true);
        }
      }
    });
    client.requestAccessToken();
  }

  function bind() {
    document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => switchTab(t.dataset.tab)));
    document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => $(b.dataset.close).classList.add("hidden")));

    $("langToggle").addEventListener("click", () => {
      state.lang = state.lang === "en" ? "hi" : "en";
      localStorage.setItem("yt_hub_lang", state.lang);
      renderI18n();
      renderHome();
    });

    $("goChannelsBtn").addEventListener("click", () => switchTab("channels"));
    $("openSecretModalBtn").addEventListener("click", () => $("secretModal").classList.remove("hidden"));
    $("runBtn").addEventListener("click", () => {
      if (!state.user) return $("authModal").classList.remove("hidden");
      $("runModal").classList.remove("hidden");
    });

    $("authBtn").addEventListener("click", () => {
      if (state.user) {
        state.token = "";
        state.user = null;
        state.secretNames = null;
        state.runs = [];
        localStorage.removeItem("yt_hub_gh_token");
        renderAll();
        toast("Signed out.");
      } else {
        $("authModal").classList.remove("hidden");
      }
    });

    $("saveAuthBtn").addEventListener("click", async () => {
      state.token = $("ghTokenInput").value.trim();
      if (state.token) localStorage.setItem("yt_hub_gh_token", state.token);
      $("authModal").classList.add("hidden");
      await loadGitHub();
      renderAll();
    });

    $("secretSlotSelect").addEventListener("change", (e) => {
      $("secretCmd").textContent = `gh secret set ${e.target.value} -R ${REPO_OWNER}/${REPO_NAME}`;
    });
    $("copySecretCmdBtn").addEventListener("click", async () => {
      await navigator.clipboard.writeText($("secretCmd").textContent);
      toast("Command copied!");
    });
    $("copySecretNameBtn").addEventListener("click", async () => {
      await navigator.clipboard.writeText($("secretSlotSelect").value);
      toast("Secret name copied!");
    });

    $("addWsBtn").addEventListener("click", () => openWsModal());
    $("wsForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const existingId = $("wsIdInput").value.trim();
      const id = existingId || `ws-${Date.now().toString(36)}`;
      const entry = {
        id,
        name: $("wsNameInput").value.trim(),
        status: "active",
        youtube: {
          channelName: $("ytChannelNameInput").value.trim(),
          channelHandle: $("ytHandleInput").value.trim(),
          privacyStatus: $("ytPrivacyInput").value,
          clientIdSecret: "YT_CLIENT_ID",
          clientSecretSecret: "YT_CLIENT_SECRET",
          refreshTokenSecret: $("ytRefreshSecretInput").value.trim() || "YT_REFRESH_TOKEN"
        },
        drive: {
          pendingFolderSecret: $("drivePendingSecretInput").value.trim() || "GDRIVE_FOLDER_ID",
          postedFolderSecret: "GDRIVE_POSTED_FOLDER_ID"
        },
        schedule: {
          enabled: true,
          cron: "30 4 * * *",
          humanTime: "Daily 10:00 AM IST",
          timezone: "Asia/Kolkata",
          dailyLimit: Math.max(0, Number($("schedLimitInput").value || 0)),
          sourceMode: "drive"
        }
      };
      const i = state.config.workspaces.findIndex((w) => w.id === id);
      if (i >= 0) state.config.workspaces[i] = entry;
      else state.config.workspaces.push(entry);
      $("wsModal").classList.add("hidden");
      await saveConfig(`chore: save workspace ${entry.name}`);
      renderAll();
    });

    $("runSourceSelect").addEventListener("change", (e) => {
      $("runUrlWrap").classList.toggle("hidden", e.target.value !== "url");
    });
    $("confirmRunBtn").addEventListener("click", async () => {
      const inputs = {
        workspace_id: $("runWsSelect").value || "",
        source: $("runSourceSelect").value,
        video_url: $("runSourceSelect").value === "url" ? $("runVideoUrlInput").value.trim() : "",
        unlimited: String($("runUnlimitedCheck").checked),
        dry_run: String($("runDryRunCheck").checked)
      };
      $("runModal").classList.add("hidden");
      await dispatchUpload(inputs);
    });

    $("refreshRunsBtn").addEventListener("click", loadRuns);
    $("dryRunBtn").addEventListener("click", () => dispatchUpload({ workspace_id: state.config.activeWorkspaceId, source: "auto", dry_run: "true", unlimited: "false" }));

    $("saveClientIdBtn").addEventListener("click", () => {
      state.googleClientId = $("googleClientIdInput").value.trim();
      localStorage.setItem("yt_hub_google_client_id", state.googleClientId);
      toast("Client ID saved locally.");
    });
    $("googleSignInBtn").addEventListener("click", connectGoogleYouTube);
  }

  (async () => {
    bind();
    await loadSnapshots();
    if (state.token) await loadGitHub();
    renderAll();
  })();
})();
