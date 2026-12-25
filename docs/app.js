(() => {
  const OWNER = "RamX571";
  const REPO = "youtube-automation";
  const BRANCH = "main";
  const WORKFLOW_FILE = "daily-upload.yml";

  const EXPECTED_SECRETS = [
    "YT_CLIENT_ID",
    "YT_CLIENT_SECRET",
    "YT_REFRESH_TOKEN",
    "GDRIVE_FOLDER_ID",
    "GDRIVE_POSTED_FOLDER_ID"
  ];

  const I18N = {
    en: {
      channelsTitle: "Connected YouTube Channels",
      channelsSub: "Click Add New Channel to sign in with Gmail and connect that account's YouTube channel directly.",
      addChannelBtn: "+ Add New Channel",
      videosTitle: "Scheduled & Uploaded Videos",
      testRunBtn: "Test Run",
      runNowBtn: "▶ Upload Now",
      setupTitle: "Auto-Config & Secrets Status"
    },
    hi: {
      channelsTitle: "कनेक्टेड YouTube चैनल",
      channelsSub: "Add New Channel पर क्लिक करके Gmail से साइन इन करें — उस Gmail का YouTube चैनल सीधे कनेक्ट हो जाएगा।",
      addChannelBtn: "+ नया चैनल जोड़ें",
      videosTitle: "शेड्यूल्ड और अपलोड वीडियो",
      testRunBtn: "टेस्ट रन",
      runNowBtn: "▶ अभी अपलोड करें",
      setupTitle: "ऑटो-कॉन्फ़िग और Secrets स्टेटस"
    }
  };

  const state = {
    lang: localStorage.getItem("yt_studio_lang") || "en",
    token: localStorage.getItem("yt_studio_gh_token") || "",
    googleClientId: localStorage.getItem("yt_studio_google_cid") || "",
    user: null,
    channels: [],
    channelsSha: null,
    uploads: [],
    runs: [],
    secretNames: null,
    repoVars: {},
    settings: {},
    activeChannelId: ""
  };

  const $ = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");

  const b64Decode = (b64) =>
    new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s+/g, "")), (c) => c.charCodeAt(0)));
  const b64Encode = (str) => btoa(String.fromCharCode(...new TextEncoder().encode(str)));

  function toast(msg, isErr = false) {
    const el = $("toast");
    el.textContent = msg;
    el.style.borderColor = isErr ? "var(--red)" : "var(--cyan)";
    el.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add("hidden"), 3800);
  }

  function compact(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return "—";
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
    if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
    return String(num);
  }

  async function gh(path, opts = {}) {
    const headers = { Accept: "application/vnd.github+json", ...(opts.headers || {}) };
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    const r = await fetch(`https://api.github.com${path}`, { ...opts, headers });
    if (!r.ok) {
      let msg = `GitHub API error (${r.status})`;
      try { msg = (await r.json()).message || msg; } catch {}
      throw new Error(msg);
    }
    return r.status === 204 ? null : r.json();
  }

  /* ==================== AUTO-CONFIGURE FROM GITHUB ==================== */
  async function autoConfigureFromGitHub() {
    // 1. Verify GitHub token
    const user = await gh("/user");
    state.user = user;

    // 2. Load channels (prefer config/channels.json, fallback to config/workspaces.json)
    state.channels = [];
    state.channelsSha = null;
    try {
      const f = await gh(`/repos/${OWNER}/${REPO}/contents/config/channels.json`);
      state.channelsSha = f.sha;
      const data = JSON.parse(b64Decode(f.content));
      state.channels = Array.isArray(data.channels) ? data.channels : [];
      state.activeChannelId = data.activeChannelId || state.channels[0]?.id || "";
    } catch {
      // Auto-migrate existing repo config if present
      try {
        const f = await gh(`/repos/${OWNER}/${REPO}/contents/config/workspaces.json`);
        const wsData = JSON.parse(b64Decode(f.content));
        const list = Array.isArray(wsData.workspaces) ? wsData.workspaces : [];
        state.channels = list.map((w, idx) => ({
          id: w.youtube?.channelId || `ch-${idx + 1}`,
          name: w.youtube?.channelName || w.name || `Channel ${idx + 1}`,
          handle: w.youtube?.channelHandle || "",
          avatar: "",
          subs: null,
          videos: null,
          privacy: w.youtube?.privacyStatus || "private",
          refreshTokenSecret: w.youtube?.refreshTokenSecret || (idx === 0 ? "YT_REFRESH_TOKEN" : `YT_REFRESH_TOKEN_${idx + 1}`),
          connectedVia: "GitHub Secrets"
        }));
        state.activeChannelId = state.channels[0]?.id || "";
      } catch {}
    }

    // 3. Load uploaded / scheduled videos ledger
    try {
      const f = await gh(`/repos/${OWNER}/${REPO}/contents/state/uploaded.json`);
      state.uploads = JSON.parse(b64Decode(f.content)).uploads || [];
    } catch {
      state.uploads = [];
    }

    // 4. Load settings.json
    try {
      const f = await gh(`/repos/${OWNER}/${REPO}/contents/config/settings.json`);
      state.settings = JSON.parse(b64Decode(f.content));
    } catch {
      state.settings = {};
    }

    // 5. Auto-detect GitHub Actions Variables
    try {
      const v = await gh(`/repos/${OWNER}/${REPO}/actions/variables`);
      const map = {};
      (v.variables || []).forEach((item) => { map[item.name] = item.value; });
      state.repoVars = map;
    } catch {
      state.repoVars = {};
    }

    // 6. Auto-detect GitHub Secrets names (values are always encrypted by GitHub)
    try {
      const s = await gh(`/repos/${OWNER}/${REPO}/actions/secrets`);
      state.secretNames = new Set((s.secrets || []).map((x) => x.name));
    } catch {
      state.secretNames = null;
    }

    // 7. Load recent GitHub Actions runs
    try {
      const r = await gh(`/repos/${OWNER}/${REPO}/actions/runs?per_page=10`);
      state.runs = r.workflow_runs || [];
    } catch {
      state.runs = [];
    }

    showAppView();
    renderAll();
  }

  async function saveChannelsToGitHub(commitMsg) {
    const payloadData = {
      version: 1,
      activeChannelId: state.activeChannelId || state.channels[0]?.id || "",
      channels: state.channels
    };
    const body = {
      message: commitMsg,
      content: b64Encode(JSON.stringify(payloadData, null, 2) + "\n"),
      branch: BRANCH
    };
    if (state.channelsSha) body.sha = state.channelsSha;

    const res = await gh(`/repos/${OWNER}/${REPO}/contents/config/channels.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    state.channelsSha = res.content.sha;
  }

  async function triggerUpload({ dryRun = false } = {}) {
    try {
      await gh(`/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW_FILE}/dispatches`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ref: BRANCH,
          inputs: {
            source: state.repoVars.SOURCE_MODE || "auto",
            dry_run: String(dryRun),
            unlimited: "true"
          }
        })
      });
      toast(dryRun ? "Test run started on GitHub Actions!" : "Upload started on GitHub Actions!");
      setTimeout(async () => {
        try {
          const r = await gh(`/repos/${OWNER}/${REPO}/actions/runs?per_page=10`);
          state.runs = r.workflow_runs || [];
          renderVideosAndSchedule();
        } catch {}
      }, 3000);
    } catch (e) {
      toast(`Failed to trigger: ${e.message}`, true);
    }
  }

  /* ==================== DIRECT GMAIL → YOUTUBE CHANNEL SIGN-IN ==================== */
  function startGmailYouTubeConnect(clientIdOverride) {
    const cid = (clientIdOverride || state.googleClientId || "").trim();
    if (!cid) {
      $("promptClientIdInput").value = state.googleClientId || "";
      $("oauthPromptModal").classList.remove("hidden");
      return;
    }
    if (!window.google?.accounts?.oauth2) {
      toast("Google Sign-In is still loading. Try again in 2 seconds.", true);
      return;
    }

    state.googleClientId = cid;
    localStorage.setItem("yt_studio_google_cid", cid);

    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: cid,
      scope: "https://www.googleapis.com/auth/youtube.readonly",
      prompt: "select_account",
      callback: async (resp) => {
        if (resp.error || !resp.access_token) {
          toast("Gmail sign-in was canceled.", true);
          return;
        }
        try {
          const ytRes = await fetch(
            "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true",
            { headers: { Authorization: `Bearer ${resp.access_token}` } }
          );
          if (!ytRes.ok) throw new Error(`YouTube API (${ytRes.status})`);
          const data = await ytRes.json();
          const items = data.items || [];
          if (!items.length) {
            toast("No YouTube channel found on this Gmail account.", true);
            return;
          }

          items.forEach((ch) => {
            const slotNum = state.channels.length + 1;
            const entry = {
              id: ch.id,
              name: ch.snippet?.title || "YouTube Channel",
              handle: ch.snippet?.customUrl || "",
              avatar: ch.snippet?.thumbnails?.default?.url || "",
              subs: ch.statistics?.subscriberCount ?? "0",
              videos: ch.statistics?.videoCount ?? "0",
              privacy: state.repoVars.YT_PRIVACY_STATUS || "private",
              refreshTokenSecret: slotNum === 1 ? "YT_REFRESH_TOKEN" : `YT_REFRESH_TOKEN_${slotNum}`,
              connectedVia: "Gmail OAuth",
              connectedAt: new Date().toISOString()
            };
            const idx = state.channels.findIndex((c) => c.id === entry.id);
            if (idx >= 0) state.channels[idx] = { ...state.channels[idx], ...entry };
            else state.channels.push(entry);
          });

          if (!state.activeChannelId && state.channels[0]) {
            state.activeChannelId = state.channels[0].id;
          }

          await saveChannelsToGitHub(`feat: connect YouTube channel ${items[0].snippet?.title || ""}`);
          renderAll();
          toast(`Connected ${items[0].snippet?.title || "channel"}!`);
        } catch (err) {
          toast(`Could not connect channel: ${err.message}`, true);
        }
      }
    });

    client.requestAccessToken();
  }

  /* ==================== UI SWITCHING & RENDER ==================== */
  function showGateView(errMsg = "") {
    $("appView").classList.add("hidden");
    $("authGate").classList.remove("hidden");
    if (errMsg) {
      $("loginError").textContent = errMsg;
      $("loginError").classList.remove("hidden");
    } else {
      $("loginError").classList.add("hidden");
    }
  }

  function showAppView() {
    $("authGate").classList.add("hidden");
    $("appView").classList.remove("hidden");
  }

  function applyI18n() {
    const d = I18N[state.lang] || I18N.en;
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      if (d[el.dataset.i18n]) el.textContent = d[el.dataset.i18n];
    });
    $("langBtn").textContent = state.lang === "en" ? "EN / हिं" : "हिं / EN";
    $("gateLangBtn").textContent = state.lang === "en" ? "EN / हिं" : "हिं / EN";
  }

  function renderHeader() {
    if (!state.user) return;
    $("userLogin").textContent = `@${state.user.login}`;
    if (state.user.avatar_url) {
      $("userAvatar").src = state.user.avatar_url;
      $("userAvatar").classList.remove("hidden");
    }
  }

  function renderChannels() {
    const grid = $("channelsGrid");
    if (!state.channels.length) {
      grid.innerHTML = `<div class="empty-state">No YouTube channels connected yet. Click <strong>+ Add New Channel</strong> to sign in with Gmail.</div>`;
      return;
    }

    grid.innerHTML = state.channels
      .map((ch) => {
        const isPrimary = ch.id === state.activeChannelId;
        const secretReady = state.secretNames ? state.secretNames.has(ch.refreshTokenSecret) : null;
        const statusBadge =
          secretReady === true
            ? `<span class="badge ok">Auto-Upload Ready</span>`
            : secretReady === false
            ? `<span class="badge warn">Needs ${esc(ch.refreshTokenSecret)}</span>`
            : `<span class="badge info">${esc(ch.connectedVia || "Connected")}</span>`;

        return `
        <article class="channel-card ${isPrimary ? "is-primary" : ""}">
          <div class="channel-top">
            <div class="channel-avatar">
              ${ch.avatar ? `<img src="${esc(ch.avatar)}" alt="${esc(ch.name)}" />` : esc((ch.name || "Y")[0].toUpperCase())}
            </div>
            <div class="channel-info">
              <div class="channel-name">${esc(ch.name)}</div>
              <div class="channel-handle">${esc(ch.handle || "YouTube Channel")}</div>
            </div>
            ${isPrimary ? `<span class="badge info">Active</span>` : ""}
          </div>

          <div class="channel-stats">
            <span><strong>${compact(ch.subs)}</strong> subs</span>
            <span><strong>${compact(ch.videos)}</strong> videos</span>
            <span><strong>${esc(ch.privacy || "private")}</strong></span>
          </div>

          <div class="channel-foot">
            ${statusBadge}
            <div class="btn-row">
              ${!isPrimary ? `<button class="btn btn-ghost btn-sm" data-set-active="${esc(ch.id)}">Use</button>` : ""}
              <button class="btn btn-danger btn-sm" data-remove-ch="${esc(ch.id)}">Remove</button>
            </div>
          </div>
        </article>`;
      })
      .join("");

    grid.querySelectorAll("[data-set-active]").forEach((b) =>
      b.addEventListener("click", async () => {
        state.activeChannelId = b.dataset.setActive;
        await saveChannelsToGitHub(`chore: set active channel ${state.activeChannelId}`);
        renderChannels();
        toast("Active channel updated!");
      })
    );

    grid.querySelectorAll("[data-remove-ch]").forEach((b) =>
      b.addEventListener("click", async () => {
        const id = b.dataset.removeCh;
        state.channels = state.channels.filter((c) => c.id !== id);
        if (state.activeChannelId === id) {
          state.activeChannelId = state.channels[0]?.id || "";
        }
        await saveChannelsToGitHub(`chore: remove channel ${id}`);
        renderChannels();
        toast("Channel removed.");
      })
    );
  }

  function renderVideosAndSchedule() {
    const tz = state.repoVars.TIMEZONE || state.settings.timezone || "Asia/Kolkata";
    const dailyLimit = state.repoVars.DAILY_LIMIT ?? state.settings.daily_limit ?? 0;
    const limitText = Number(dailyLimit) === 0 ? "∞ Unlimited" : `${dailyLimit} / day`;
    const source = state.repoVars.SOURCE_MODE || state.settings.source_mode || "drive";
    const lastRun = state.runs[0];
    const lastRunText = lastRun ? `${lastRun.conclusion || lastRun.status} • ${new Date(lastRun.created_at).toLocaleString()}` : "No runs yet";

    $("scheduleSummary").textContent = `Daily auto-schedule • ${tz} • ${limitText}`;

    $("scheduleStrip").innerHTML = `
      <div class="sched-item">
        <div class="sched-label">Next Schedule</div>
        <div class="sched-val">Daily 10:00 AM IST</div>
      </div>
      <div class="sched-item">
        <div class="sched-label">Upload Source</div>
        <div class="sched-val">${esc(source)}</div>
      </div>
      <div class="sched-item">
        <div class="sched-label">Upload Limit</div>
        <div class="sched-val">${esc(limitText)}</div>
      </div>
      <div class="sched-item">
        <div class="sched-label">Last Action Run</div>
        <div class="sched-val" style="font-size:0.84rem">${esc(lastRunText)}</div>
      </div>
    `;

    // Combine scheduled videos + uploaded videos cleanly
    const scheduled = state.uploads.filter((u) => u.publish_at && new Date(u.publish_at) > new Date());
    const recent = [...state.uploads].reverse();

    if (!recent.length) {
      $("videosTableWrap").innerHTML = `<div class="empty-state">No scheduled or uploaded videos yet. Videos added to your Google Drive pending folder will upload automatically on schedule.</div>`;
      return;
    }

    $("videosTableWrap").innerHTML = `
      <table>
        <thead>
          <tr>
            <th>Video Title</th>
            <th>Status</th>
            <th>Schedule / Uploaded</th>
            <th>Privacy</th>
            <th>Link</th>
          </tr>
        </thead>
        <tbody>
          ${recent
            .map((u) => {
              const isScheduled = scheduled.includes(u);
              const dt = isScheduled ? new Date(u.publish_at).toLocaleString() : u.uploaded_at_utc ? new Date(u.uploaded_at_utc).toLocaleString() : "—";
              return `<tr>
                <td><strong>${esc(u.title || u.filename || "Untitled")}</strong></td>
                <td><span class="badge ${isScheduled ? "info" : "ok"}">${isScheduled ? "Scheduled" : "Uploaded"}</span></td>
                <td>${esc(dt)}</td>
                <td><span class="badge">${esc(u.privacy_status || "private")}</span></td>
                <td>${u.youtube_url ? `<a href="${esc(u.youtube_url)}" target="_blank" rel="noopener noreferrer">Watch ↗</a>` : "—"}</td>
              </tr>`;
            })
            .join("")}
        </tbody>
      </table>`;
  }

  function renderSecretsCompact() {
    $("googleClientIdInput").value = state.googleClientId || "";
    $("secretsCompact").innerHTML = EXPECTED_SECRETS.map((name) => {
      const ok = state.secretNames ? state.secretNames.has(name) : null;
      const cls = ok === true ? "ok" : ok === false ? "warn" : "";
      const icon = ok === true ? "✓" : ok === false ? "!" : "•";
      return `<span class="badge ${cls}">${icon} ${esc(name)}</span>`;
    }).join("");
  }

  function renderAll() {
    applyI18n();
    renderHeader();
    renderChannels();
    renderVideosAndSchedule();
    renderSecretsCompact();
  }

  /* ==================== EVENTS ==================== */
  function bindEvents() {
    document.querySelectorAll("[data-close]").forEach((b) =>
      b.addEventListener("click", () => $(b.dataset.close).classList.add("hidden"))
    );

    const toggleLang = () => {
      state.lang = state.lang === "en" ? "hi" : "en";
      localStorage.setItem("yt_studio_lang", state.lang);
      applyI18n();
    };
    $("langBtn").addEventListener("click", toggleLang);
    $("gateLangBtn").addEventListener("click", toggleLang);

    $("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const token = $("ghTokenInput").value.trim();
      if (!token) return;
      const btn = $("loginSubmitBtn");
      btn.disabled = true;
      btn.textContent = "Connecting…";
      $("loginError").classList.add("hidden");
      state.token = token;
      try {
        await autoConfigureFromGitHub();
        localStorage.setItem("yt_studio_gh_token", token);
        toast("Auto-configured from GitHub!");
      } catch (err) {
        state.token = "";
        localStorage.removeItem("yt_studio_gh_token");
        showGateView(`Sign-in failed: ${err.message}`);
      } finally {
        btn.disabled = false;
        btn.textContent = "Sign In & Auto-Configure";
      }
    });

    $("signOutBtn").addEventListener("click", () => {
      state.token = "";
      state.user = null;
      state.channels = [];
      state.uploads = [];
      state.runs = [];
      state.secretNames = null;
      localStorage.removeItem("yt_studio_gh_token");
      $("ghTokenInput").value = "";
      showGateView();
    });

    $("syncBtn").addEventListener("click", async () => {
      try {
        await autoConfigureFromGitHub();
        toast("Synced from GitHub!");
      } catch (err) {
        toast(`Sync failed: ${err.message}`, true);
      }
    });

    $("settingsBtn").addEventListener("click", () => {
      renderSecretsCompact();
      $("settingsModal").classList.remove("hidden");
    });

    $("saveSettingsBtn").addEventListener("click", () => {
      state.googleClientId = $("googleClientIdInput").value.trim();
      localStorage.setItem("yt_studio_google_cid", state.googleClientId);
      $("settingsModal").classList.add("hidden");
      toast("OAuth Client ID saved.");
    });

    $("addChannelBtn").addEventListener("click", () => startGmailYouTubeConnect());
    $("continueGoogleSignInBtn").addEventListener("click", () => {
      const cid = $("promptClientIdInput").value.trim();
      if (!cid) return toast("Please enter a Google OAuth Client ID.", true);
      $("oauthPromptModal").classList.add("hidden");
      startGmailYouTubeConnect(cid);
    });

    $("dryRunBtn").addEventListener("click", () => triggerUpload({ dryRun: true }));
    $("runNowBtn").addEventListener("click", () => triggerUpload({ dryRun: false }));
  }

  /* ==================== BOOT ==================== */
  async function init() {
    bindEvents();
    applyI18n();
    if (state.token) {
      try {
        await autoConfigureFromGitHub();
      } catch {
        state.token = "";
        localStorage.removeItem("yt_studio_gh_token");
        showGateView();
      }
    } else {
      showGateView();
    }
  }

  init();
})();
