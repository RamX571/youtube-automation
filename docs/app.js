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
        description: "Primary automated YouTube Shorts & video workspace",
        status: "active",
        active: true,
        youtube: {
          channelName: "Main Channel (OAuth Ready)",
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
          dailyLimit: 0,
          sourceMode: "drive"
        },
        connectedVia: "GitHub Actions OAuth 2.0",
        notes: "All 5 primary GitHub Secrets are configured."
      }
    ]
  };

  const I18N = {
    en: {
      brandSub: "Liquid Glass Studio",
      navOverview: "Overview",
      navWorkspaces: "Workspaces",
      navChannels: "Channel Sign-In",
      navSchedule: "Schedule & Limits",
      navActions: "GitHub Actions",
      navHistory: "Upload History",
      publicSiteTag: "Public Site",
      readOnlyLabel: "Read-Only Mode",
      authHintDefault: "Sign in with GitHub PAT to switch channels, create workspaces & trigger uploads.",
      signInGhBtn: "Sign In with GitHub",
      activeWsLabel: "Workspace",
      newWsBtn: "+ Workspace",
      runActionBtn: "▶ Run Action",
      viewerBadge: "Viewer Mode",
      viewerText: "Read-only access is active: inspect workspaces, schedules, and upload history. Owner can sign in with GitHub to switch channels, add unlimited workspaces, and run Actions.",
      ownerSignInBtn: "Owner Sign In",
      switchChannelBtn: "Switch / Manage Channels",
      connectYtBtn: "◎ Connect YouTube Account",
      runUnlimitedBtn: "∞ Run Batch Upload",
      statSubs: "Subscribers",
      statVideos: "YT Videos",
      statViews: "Views",
      kpiActiveWs: "Active Workspace",
      kpiTotalWs: "Workspaces & Channels",
      kpiUploadMode: "Upload Limit Mode",
      kpiTotalUploads: "Total Uploads",
      activeMappingTitle: "Active Channel & Drive Mapping",
      editBtn: "Edit",
      secretsTitle: "GitHub Actions Secrets Status",
      openSecretsBtn: "Secrets ↗",
      secretsDesc: "Only secret key names are shown here — secret values stay encrypted inside GitHub Actions and never touch this public website.",
      wsSectionTitle: "Multi-Workspace & Channel Manager",
      wsSectionDesc: "Create unlimited workspaces, map each YouTube channel & Google Drive account, and switch the active channel with one click.",
      addWsBtn: "+ Add Workspace / Channel",
      ytSignInTitle: "Live YouTube Channel Sign-In (Multi-Account)",
      ytSignInDesc: "Sign in with multiple Google / YouTube accounts directly in your browser using your public OAuth Client ID (never enter your Client Secret here!) to view live subscribers, views, video count & avatar.",
      googleClientIdLabel: "Google OAuth Client ID (Public — ends with .apps.googleusercontent.com)",
      saveBtn: "Save",
      addGoogleAccountBtn: "+ Sign In YouTube Channel",
      clearSessionsBtn: "Clear Local Sessions",
      noYtSessions: "No live browser YouTube sessions yet. Enter your OAuth Client ID above and click “Sign In YouTube Channel”.",
      ghSecretHelperTitle: "GitHub Actions Multi-Channel Token Setup",
      ghSecretHelperDesc: "GitHub Actions runs uploads 24/7 in the cloud using encrypted Secrets. For each extra YouTube channel you add, generate a refresh token and save it under the workspace's Secret name:",
      selectSlotLabel: "Select Channel Secret Slot",
      copyBtn: "Copy",
      schedTitle: "Scheduled Jobs & Upload Limits",
      actionsTitle: "Live GitHub Actions Runs",
      historyTitle: "Uploaded Video History",
      titles: {
        overview: ["Studio Overview", "Connected live to your GitHub repo & YouTube multi-channel workspaces."],
        workspaces: ["Workspaces & Channels", "Create unlimited workspaces and switch active YouTube channel anytime."],
        channels: ["YouTube Channel Sign-In", "Connect multiple YouTube accounts and manage OAuth Secret slots."],
        schedule: ["Schedule & Limits", "Review cron timings, sources, and unlimited upload configurations."],
        runs: ["GitHub Actions Control", "Monitor workflow runs and dispatch single or unlimited batch uploads."],
        history: ["Upload History", "Complete ledger of videos uploaded by your automation hub."]
      }
    },
    hi: {
      brandSub: "लिक्विड ग्लास स्टूडियो",
      navOverview: "ओवरव्यू",
      navWorkspaces: "वर्कस्पेस",
      navChannels: "चैनल साइन-इन",
      navSchedule: "शेड्यूल और लिमिट",
      navActions: "GitHub Actions",
      navHistory: "अपलोड हिस्ट्री",
      publicSiteTag: "पब्लिक साइट",
      readOnlyLabel: "रीड-ओनली मोड",
      authHintDefault: "चैनल बदलने, वर्कस्पेस बनाने और वीडियो अपलोड करने के लिए GitHub PAT से साइन इन करें।",
      signInGhBtn: "GitHub से साइन इन करें",
      activeWsLabel: "वर्कस्पेस",
      newWsBtn: "+ नया वर्कस्पेस",
      runActionBtn: "▶ एक्शन चलाएं",
      viewerBadge: "रीड-ओनली मोड",
      viewerText: "अभी सब लोग सिर्फ देख सकते हैं। चैनल बदलने, अनलिमिटेड वर्कस्पेस बनाने और एक्शन चलाने के लिए Owner GitHub से साइन इन करें।",
      ownerSignInBtn: "ओनर साइन इन",
      switchChannelBtn: "चैनल बदलें / मैनेज करें",
      connectYtBtn: "◎ YouTube चैनल कनेक्ट करें",
      runUnlimitedBtn: "∞ अनलिमिटेड बैच अपलोड",
      statSubs: "सब्सक्राइबर्स",
      statVideos: "YT वीडियो",
      statViews: "कुल व्यूज़",
      kpiActiveWs: "एक्टिव वर्कस्पेस",
      kpiTotalWs: "वर्कस्पेस और चैनल",
      kpiUploadMode: "अपलोड लिमिट मोड",
      kpiTotalUploads: "कुल अपलोड",
      activeMappingTitle: "एक्टिव चैनल और Drive मैपिंग",
      editBtn: "एडिट",
      secretsTitle: "GitHub Secrets स्टेटस",
      openSecretsBtn: "Secrets ↗",
      secretsDesc: "यहाँ सिर्फ सीक्रेट के नाम दिखते हैं — असली सीक्रेट वैल्यू सुरक्षित रूप से GitHub Actions में ही रहती हैं।",
      wsSectionTitle: "मल्टी-वर्कस्पेस और चैनल मैनेजर",
      wsSectionDesc: "अनलिमिटेड वर्कस्पेस बनाएं, अलग-अलग YouTube चैनल और Google Drive अकाउंट जोड़ें, और एक क्लिक में चैनल बदलें।",
      addWsBtn: "+ वर्कस्पेस / चैनल जोड़ें",
      ytSignInTitle: "लाइव YouTube चैनल साइन-इन (मल्टी-अकाउंट)",
      ytSignInDesc: "अपनी पब्लिक Google OAuth Client ID डालकर (Client Secret कभी नहीं!) एक से ज़्यादा YouTube चैनल साइन इन करें और लाइव सब्सक्राइबर, व्यूज़ व अवतार देखें।",
      googleClientIdLabel: "Google OAuth Client ID (पब्लिक — .apps.googleusercontent.com)",
      saveBtn: "सेव करें",
      addGoogleAccountBtn: "+ YouTube चैनल साइन इन करें",
      clearSessionsBtn: "लोकल सेशन हटाएं",
      noYtSessions: "अभी कोई लाइव YouTube सेशन नहीं जुड़ा है। ऊपर Client ID डालकर साइन इन करें।",
      ghSecretHelperTitle: "GitHub Actions मल्टी-चैनल टोकन सेटअप",
      ghSecretHelperDesc: "24/7 ऑटो अपलोड के लिए हर अतिरिक्त YouTube चैनल का Refresh Token जनरेट करें और GitHub Secrets में सेव करें:",
      selectSlotLabel: "चैनल सीक्रेट स्लॉट चुनें",
      copyBtn: "कॉपी",
      schedTitle: "शेड्यूल्ड जॉब्स और अपलोड लिमिट",
      actionsTitle: "लाइव GitHub Actions रन",
      historyTitle: "अपलोड वीडियो हिस्ट्री",
      titles: {
        overview: ["स्टूडियो ओवरव्यू", "आपके GitHub रिपो और मल्टी-चैनल YouTube वर्कस्पेस से लाइव कनेक्टेड।"],
        workspaces: ["वर्कस्पेस और चैनल", "अनलिमिटेड वर्कस्पेस बनाएं और एक्टिव YouTube चैनल तुरंत बदलें।"],
        channels: ["YouTube चैनल साइन-इन", "एक से ज़्यादा YouTube अकाउंट जोड़ें और OAuth स्लॉट मैनेज करें।"],
        schedule: ["शेड्यूल और लिमिट", "क्रॉन टाइम, सोर्स मोड और अनलिमिटेड अपलोड सेटिंग्स देखें।"],
        runs: ["GitHub Actions कंट्रोल", "वर्कफ़्लो रन देखें और सिंगल या अनलिमिटेड बैच अपलोड चलाएं।"],
        history: ["अपलोड हिस्ट्री", "ऑटोमेशन से अपलोड हुए सभी वीडियो का पूरा रिकॉर्ड।"]
      }
    }
  };

  const state = {
    lang: localStorage.getItem("yt_hub_lang") || "en",
    activeTab: "overview",
    config: structuredClone(DEFAULT_DATA),
    configSha: null,
    uploads: [],
    runs: [],
    secretNames: null,
    googleClientId: localStorage.getItem("yt_hub_google_client_id") || "",
    ytAccounts: JSON.parse(localStorage.getItem("yt_hub_yt_accounts") || "[]"),
    auth: {
      token: localStorage.getItem("yt_hub_gh_token") || "",
      owner: localStorage.getItem("yt_hub_gh_owner") || "RamX571",
      repo: localStorage.getItem("yt_hub_gh_repo") || "youtube-automation",
      dashRepo: localStorage.getItem("yt_hub_gh_dash_repo") || "youtube-automation-dashboard",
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

  function formatCompact(num) {
    const n = Number(num);
    if (!Number.isFinite(n)) return "—";
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return String(n);
  }

  function showToast(msg, isError = false) {
    const el = $("toast");
    el.textContent = msg;
    el.style.borderColor = isError ? "var(--danger)" : "var(--cyan)";
    el.classList.remove("hidden");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add("hidden"), 4200);
  }

  /* ==================== 3D Liquid Glass Canvas Engine ==================== */
  function init3DScene() {
    const canvas = $("scene3d");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    window.addEventListener("pointermove", (e) => {
      pointer.tx = (e.clientX / width - 0.5) * 2;
      pointer.ty = (e.clientY / height - 0.5) * 2;
    }, { passive: true });

    function resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener("resize", resize);

    const orbs = [
      { x: -0.34, y: -0.22, z: 0.7, r: 92, hue: "34, 211, 238", speed: 0.00055, phase: 0.2 },
      { x: 0.36, y: -0.18, z: 0.9, r: 120, hue: "139, 92, 246", speed: 0.00042, phase: 1.8 },
      { x: 0.24, y: 0.34, z: 0.55, r: 78, hue: "236, 72, 153", speed: 0.00068, phase: 3.1 },
      { x: -0.28, y: 0.32, z: 0.48, r: 64, hue: "245, 158, 11", speed: 0.00075, phase: 4.4 }
    ];

    const particles = Array.from({ length: 48 }, (_, i) => ({
      x: Math.random() * 2 - 1,
      y: Math.random() * 2 - 1,
      z: 0.25 + Math.random() * 0.9,
      r: 1 + Math.random() * 2.1,
      vy: 0.00018 + Math.random() * 0.00028,
      hue: i % 3 === 0 ? "34, 211, 238" : i % 3 === 1 ? "236, 72, 153" : "255, 255, 255"
    }));

    function drawGlassOrb(cx, cy, r, rgb) {
      // Soft halo
      const halo = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r * 1.45);
      halo.addColorStop(0, `rgba(${rgb}, 0.16)`);
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.45, 0, Math.PI * 2);
      ctx.fill();

      // Refractive glass body
      const body = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.38, r * 0.06, cx, cy, r);
      body.addColorStop(0, "rgba(255, 255, 255, 0.30)");
      body.addColorStop(0.28, `rgba(${rgb}, 0.18)`);
      body.addColorStop(0.75, `rgba(${rgb}, 0.06)`);
      body.addColorStop(1, `rgba(${rgb}, 0.24)`);
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      // Fresnel rim
      ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Specular crescent highlight
      ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
      ctx.beginPath();
      ctx.ellipse(cx - r * 0.34, cy - r * 0.36, r * 0.24, r * 0.11, -0.6, 0, Math.PI * 2);
      ctx.fill();
    }

    function frame(t) {
      pointer.x += (pointer.tx - pointer.x) * 0.04;
      pointer.y += (pointer.ty - pointer.y) * 0.04;
      ctx.clearRect(0, 0, width, height);

      // Draw ambient depth particles
      particles.forEach((p) => {
        p.y -= p.vy;
        if (p.y < -1.1) {
          p.y = 1.1;
          p.x = Math.random() * 2 - 1;
        }
        const px = width * 0.5 + (p.x * width * 0.55) - pointer.x * 28 * p.z;
        const py = height * 0.5 + (p.y * height * 0.55) - pointer.y * 22 * p.z;
        ctx.fillStyle = `rgba(${p.hue}, ${0.14 + p.z * 0.32})`;
        ctx.beginPath();
        ctx.arc(px, py, p.r * p.z, 0, Math.PI * 2);
        ctx.fill();
      });

      // Draw floating 3D liquid glass spheres
      orbs.forEach((o) => {
        const floatY = Math.sin(t * o.speed + o.phase) * 28;
        const floatX = Math.cos(t * o.speed * 0.7 + o.phase) * 20;
        const cx = width * (0.5 + o.x) + floatX - pointer.x * 46 * o.z;
        const cy = height * (0.5 + o.y) + floatY - pointer.y * 34 * o.z;
        const scale = Math.min(width, height) / 920;
        drawGlassOrb(cx, cy, o.r * Math.max(0.65, scale), o.hue);
      });

      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  /* ==================== Interactive 3D Card Tilt ==================== */
  function attachTiltListeners() {
    document.querySelectorAll(".tilt-card").forEach((card) => {
      if (card.dataset.tiltBound) return;
      card.dataset.tiltBound = "1";
      card.addEventListener("pointermove", (e) => {
        if (window.innerWidth < 860) return;
        const rect = card.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const px = x / rect.width;
        const py = y / rect.height;
        const rx = (0.5 - py) * 7;
        const ry = (px - 0.5) * 7;
        card.style.setProperty("--mx", `${px * 100}%`);
        card.style.setProperty("--my", `${py * 100}%`);
        card.style.transform = `perspective(1000px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateZ(4px)`;
      });
      card.addEventListener("pointerleave", () => {
        card.style.transform = "";
      });
    });
  }

  /* ==================== GitHub API Helpers ==================== */
  async function ghFetch(path, options = {}) {
    const url = `https://api.github.com${path}`;
    const headers = {
      Accept: "application/vnd.github+json",
      ...(options.headers || {})
    };
    if (state.auth.token) headers.Authorization = `Bearer ${state.auth.token}`;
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
      state.auth.user = await ghFetch("/user");
    } catch (err) {
      state.auth.user = null;
      showToast(`GitHub sign-in failed: ${err.message}`, true);
      return;
    }

    try {
      const file = await ghFetch(`/repos/${owner}/${repo}/contents/config/workspaces.json`);
      state.configSha = file.sha;
      state.config = JSON.parse(b64DecodeUtf8(file.content));
    } catch (err) {
      console.warn("Could not load config/workspaces.json:", err.message);
    }

    try {
      const file = await ghFetch(`/repos/${owner}/${repo}/contents/state/uploaded.json`);
      const data = JSON.parse(b64DecodeUtf8(file.content));
      state.uploads = Array.isArray(data.uploads) ? data.uploads : [];
    } catch (err) {
      console.warn("Could not load state/uploaded.json:", err.message);
    }

    try {
      const sec = await ghFetch(`/repos/${owner}/${repo}/actions/secrets`);
      state.secretNames = new Set((sec.secrets || []).map((s) => s.name));
    } catch {
      state.secretNames = null;
    }

    await refreshWorkflowRuns();
  }

  async function refreshWorkflowRuns() {
    if (!state.auth.token) return;
    const { owner, repo } = state.auth;
    try {
      const data = await ghFetch(`/repos/${owner}/${repo}/actions/runs?per_page=15`);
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
    const jsonText = JSON.stringify(state.config, null, 2) + "\n";
    const payload = {
      message: commitMessage,
      content: b64EncodeUtf8(jsonText),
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

  async function syncToPublicDashboardRepo() {
    if (!state.auth.user) {
      showToast("Sign in with GitHub first to sync public website data.", true);
      return;
    }
    const { owner, dashRepo } = state.auth;
    try {
      let existingSha = null;
      try {
        const file = await ghFetch(`/repos/${owner}/${dashRepo}/contents/data/workspaces.json`);
        existingSha = file.sha;
      } catch {}
      const payload = {
        message: "chore: sync workspaces snapshot from studio",
        content: b64EncodeUtf8(JSON.stringify(state.config, null, 2) + "\n"),
        branch: "main"
      };
      if (existingSha) payload.sha = existingSha;
      await ghFetch(`/repos/${owner}/${dashRepo}/contents/data/workspaces.json`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      showToast(`Synced to public site (${owner}/${dashRepo})!`);
    } catch (err) {
      showToast(`Sync failed: ${err.message}`, true);
    }
  }

  async function dispatchWorkflow(inputs) {
    if (!state.auth.user) {
      showToast("Sign in with GitHub first.", true);
      return;
    }
    const { owner, repo } = state.auth;
    const wf = state.config.repo?.workflowFile || "daily-upload.yml";
    const ref = state.config.repo?.branch || "main";
    try {
      await ghFetch(`/repos/${owner}/${repo}/actions/workflows/${wf}/dispatches`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ref, inputs })
      });
      showToast("GitHub Action dispatched! Refreshing runs…");
      setTimeout(refreshWorkflowRuns, 3200);
    } catch (err) {
      showToast(`Dispatch failed: ${err.message}`, true);
    }
  }

  /* ==================== Live Multi-Channel Google OAuth ==================== */
  function startGoogleYouTubeSignIn() {
    const clientId = (state.googleClientId || $("googleClientIdInput").value || "").trim();
    if (!clientId) {
      showToast("Enter your public Google OAuth Client ID first.", true);
      $("googleClientIdInput").focus();
      return;
    }
    if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
      showToast("Google Identity script is still loading. Try again in 2 seconds.", true);
      return;
    }
    state.googleClientId = clientId;
    localStorage.setItem("yt_hub_google_client_id", clientId);

    const tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: "https://www.googleapis.com/auth/youtube.readonly",
      prompt: "select_account",
      callback: async (resp) => {
        if (resp.error || !resp.access_token) {
          showToast(`Google sign-in canceled or failed: ${resp.error || "no token"}`, true);
          return;
        }
        try {
          const ytResp = await fetch(
            "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true",
            { headers: { Authorization: `Bearer ${resp.access_token}` } }
          );
          if (!ytResp.ok) throw new Error(`YouTube API (${ytResp.status})`);
          const data = await ytResp.json();
          const items = data.items || [];
          if (!items.length) {
            showToast("No YouTube channel found for this Google account.", true);
            return;
          }
          items.forEach((ch) => {
            const entry = {
              id: ch.id,
              title: ch.snippet?.title || "YouTube Channel",
              handle: ch.snippet?.customUrl || "",
              avatar: ch.snippet?.thumbnails?.default?.url || "",
              subs: ch.statistics?.subscriberCount ?? "0",
              videos: ch.statistics?.videoCount ?? "0",
              views: ch.statistics?.viewCount ?? "0",
              connectedAt: new Date().toISOString()
            };
            const idx = state.ytAccounts.findIndex((a) => a.id === entry.id);
            if (idx >= 0) state.ytAccounts[idx] = entry;
            else state.ytAccounts.push(entry);
          });
          localStorage.setItem("yt_hub_yt_accounts", JSON.stringify(state.ytAccounts));
          renderAll();
          showToast(`Connected ${items[0].snippet?.title || "YouTube channel"}!`);
        } catch (err) {
          showToast(`Failed to read YouTube channel: ${err.message}`, true);
        }
      }
    });
    tokenClient.requestAccessToken();
  }

  /* ==================== Rendering Helpers ==================== */
  function getActiveWorkspace() {
    return (
      state.config.workspaces.find((w) => w.id === state.config.activeWorkspaceId) ||
      state.config.workspaces[0] ||
      null
    );
  }

  function limitLabel(limitVal) {
    const n = Number(limitVal);
    return !Number.isFinite(n) || n === 0 ? "∞ Unlimited" : `${n} / day`;
  }

  function statusBadge(status) {
    if (status === "active" || status === "success") {
      return `<span class="badge badge-success">${escapeHtml(status)}</span>`;
    }
    if (status === "needs_secrets" || status === "queued" || status === "in_progress") {
      return `<span class="badge badge-warning">${escapeHtml(status.replaceAll("_", " "))}</span>`;
    }
    if (status === "failure") {
      return `<span class="badge badge-danger">${escapeHtml(status)}</span>`;
    }
    return `<span class="badge">${escapeHtml(status || "paused")}</span>`;
  }

  function applyI18n() {
    const dict = I18N[state.lang] || I18N.en;
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.dataset.i18n;
      if (dict[key]) el.textContent = dict[key];
    });
    const pair = dict.titles[state.activeTab] || dict.titles.overview;
    $("pageTitle").textContent = pair[0];
    $("pageSubtitle").textContent = pair[1];
    $("langBadge").textContent = state.lang === "en" ? "EN / हिं" : "हिं / EN";
  }

  function renderAuthUI() {
    const signedIn = Boolean(state.auth.user);
    $("repoChipText").textContent = `${state.auth.owner}/${state.auth.repo}`;
    $("repoChip").href = `https://github.com/${state.auth.owner}/${state.auth.repo}`;
    $("openSecretsLink").href = `https://github.com/${state.auth.owner}/${state.auth.repo}/settings/secrets/actions`;
    $("openActionsLink").href = `https://github.com/${state.auth.owner}/${state.auth.repo}/actions`;

    document.querySelectorAll(".auth-only").forEach((el) => {
      el.classList.toggle("hidden", !signedIn);
    });
    $("viewerBanner").classList.toggle("hidden", signedIn);

    if (signedIn) {
      $("authDot").className = "indicator online";
      $("authLabel").textContent = `@${state.auth.user.login}`;
      $("authHint").textContent = "Owner connected. Changes commit directly to GitHub.";
      $("authBtn").textContent = "Sign Out";
      $("authBtn").className = "btn btn-glass btn-full";
    } else {
      $("authDot").className = "indicator offline";
      $("authLabel").textContent = I18N[state.lang].readOnlyLabel;
      $("authHint").textContent = I18N[state.lang].authHintDefault;
      $("authBtn").textContent = I18N[state.lang].signInGhBtn;
      $("authBtn").className = "btn btn-liquid btn-full";
    }
  }

  function renderHero() {
    const ws = getActiveWorkspace();
    if (!ws) return;
    $("heroWsName").textContent = ws.name;
    $("heroWsDesc").textContent = ws.description || `${ws.youtube?.channelName || "Channel"} • ${ws.schedule?.humanTime || "Scheduled"}`;
    const isUnlim = Number(ws.schedule?.dailyLimit ?? 0) === 0;
    $("heroLimitBadge").textContent = isUnlim ? "∞ Unlimited Upload Mode" : `Cap: ${ws.schedule.dailyLimit} / day`;
    $("heroConnectionBadge").textContent = state.auth.user ? "GitHub Live Synced" : "GitHub Snapshot Ready";

    const matchedYt =
      state.ytAccounts.find((a) => ws.youtube?.channelId && a.id === ws.youtube.channelId) ||
      state.ytAccounts[0] ||
      null;

    const avatarEl = $("heroChannelAvatar");
    if (matchedYt && matchedYt.avatar) {
      avatarEl.innerHTML = `<img src="${escapeHtml(matchedYt.avatar)}" alt="${escapeHtml(matchedYt.title)}" />`;
      $("heroStatSubs").textContent = formatCompact(matchedYt.subs);
      $("heroStatVideos").textContent = formatCompact(matchedYt.videos);
      $("heroStatViews").textContent = formatCompact(matchedYt.views);
    } else {
      avatarEl.textContent = "▶";
      $("heroStatSubs").textContent = "—";
      $("heroStatVideos").textContent = "—";
      $("heroStatViews").textContent = "—";
    }
  }

  function renderWorkspaceSelectors() {
    const html = state.config.workspaces
      .map(
        (ws) =>
          `<option value="${escapeHtml(ws.id)}" ${ws.id === state.config.activeWorkspaceId ? "selected" : ""}>${escapeHtml(ws.name)}</option>`
      )
      .join("");
    $("activeWsSelect").innerHTML = html;
    if ($("runWorkspaceSelect")) $("runWorkspaceSelect").innerHTML = html;
    $("navWsCount").textContent = String(state.config.workspaces.length);
  }

  function renderKPIs() {
    const ws = getActiveWorkspace();
    $("kpiActiveWs").textContent = ws ? ws.name : "—";
    $("kpiActiveChannel").textContent = ws ? `${ws.youtube?.channelName || "—"} (${ws.youtube?.privacyStatus || "private"})` : "—";
    $("kpiTotalWs").textContent = String(state.config.workspaces.length);
    $("kpiTotalAccounts").textContent = `${state.ytAccounts.length} live YT session(s)`;
    $("kpiSchedule").textContent = ws ? limitLabel(ws.schedule?.dailyLimit ?? 0) : "∞ Unlimited";
    $("kpiDailyCap").textContent = ws ? (ws.schedule?.humanTime || "On-demand") : "—";
    $("kpiUploads").textContent = String(state.uploads.length);
    if (state.runs.length) {
      const r = state.runs[0];
      $("kpiLastRun").textContent = `Last run: ${r.conclusion || r.status}`;
    } else {
      $("kpiLastRun").textContent = state.auth.user ? "No runs loaded yet" : "Sign in for live runs";
    }
  }

  function renderActiveMapping() {
    const ws = getActiveWorkspace();
    if (!ws) return;
    const items = [
      ["YouTube Channel", ws.youtube?.channelName || "—"],
      ["Handle", ws.youtube?.channelHandle || "—"],
      ["Privacy / Category", `${ws.youtube?.privacyStatus || "private"} / Cat ${ws.youtube?.categoryId || "22"}`],
      ["Language", ws.youtube?.defaultLanguage || "hi"],
      ["Google Drive Account", ws.drive?.accountEmail || "—"],
      ["Upload Source", ws.schedule?.sourceMode || "drive"],
      ["Schedule (Cron UTC)", `${ws.schedule?.humanTime || "—"} (${ws.schedule?.cron || "—"})`],
      ["Daily Limit", limitLabel(ws.schedule?.dailyLimit ?? 0)]
    ];
    $("activeMappingGrid").innerHTML = items
      .map(
        ([label, val]) =>
          `<div class="mapping-item"><div class="mapping-label">${escapeHtml(label)}</div><div class="mapping-val">${escapeHtml(val)}</div></div>`
      )
      .join("");
  }

  function renderSecrets() {
    const ws = getActiveWorkspace();
    if (!ws) return;
    const keys = [
      ws.youtube?.clientIdSecret || "YT_CLIENT_ID",
      ws.youtube?.clientSecretSecret || "YT_CLIENT_SECRET",
      ws.youtube?.refreshTokenSecret || "YT_REFRESH_TOKEN",
      ws.drive?.pendingFolderSecret || "GDRIVE_FOLDER_ID",
      ws.drive?.postedFolderSecret || "GDRIVE_POSTED_FOLDER_ID"
    ].filter(Boolean);

    $("secretsGrid").innerHTML = keys
      .map((name) => {
        const known = state.secretNames !== null;
        const ok = known ? state.secretNames.has(name) : false;
        const cls = known ? (ok ? "ok" : "missing") : "";
        const label = known ? (ok ? "✓ set" : "missing") : "secret";
        return `<div class="secret-pill ${cls}"><span>${escapeHtml(name)}</span><span>${label}</span></div>`;
      })
      .join("");
  }

  function renderWorkspaces() {
    const signedIn = Boolean(state.auth.user);
    $("workspacesGrid").innerHTML = state.config.workspaces
      .map((ws) => {
        const isActive = ws.id === state.config.activeWorkspaceId;
        return `
        <article class="ws-card glass-panel tilt-card ${isActive ? "is-active" : ""}">
          <div class="card-glare"></div>
          <div class="ws-head">
            <div>
              <h3 class="ws-title">${escapeHtml(ws.name)}</h3>
              <div class="muted" style="margin:0">${escapeHtml(ws.description || "")}</div>
            </div>
            ${isActive ? `<span class="badge badge-info">Active</span>` : statusBadge(ws.status)}
          </div>
          <div class="ws-meta-list">
            <div><span>Channel</span><strong>${escapeHtml(ws.youtube?.channelName || "—")}</strong></div>
            <div><span>Handle</span><strong>${escapeHtml(ws.youtube?.channelHandle || "—")}</strong></div>
            <div><span>Token Secret</span><code>${escapeHtml(ws.youtube?.refreshTokenSecret || "YT_REFRESH_TOKEN")}</code></div>
            <div><span>Drive</span><strong>${escapeHtml(ws.drive?.accountEmail || "—")}</strong></div>
            <div><span>Upload Limit</span><strong>${escapeHtml(limitLabel(ws.schedule?.dailyLimit ?? 0))}</strong></div>
            <div><span>Schedule</span><strong>${escapeHtml(ws.schedule?.humanTime || "—")}</strong></div>
          </div>
          <div class="ws-actions">
            ${
              signedIn
                ? `${!isActive ? `<button class="btn btn-sm btn-liquid" data-switch="${escapeHtml(ws.id)}">Set Active</button>` : ""}
                   <button class="btn btn-sm btn-glass" data-edit="${escapeHtml(ws.id)}">Edit</button>
                   <button class="btn btn-sm btn-glass" data-run-ws="${escapeHtml(ws.id)}">▶ Run</button>
                   ${state.config.workspaces.length > 1 ? `<button class="btn btn-sm btn-danger" data-delete="${escapeHtml(ws.id)}">Delete</button>` : ""}`
                : `<span class="muted" style="margin:0;font-size:0.76rem">Sign in with GitHub to switch or edit.</span>`
            }
          </div>
        </article>`;
      })
      .join("");

    document.querySelectorAll("[data-switch]").forEach((btn) => {
      btn.addEventListener("click", () => switchActiveWorkspace(btn.dataset.switch));
    });
    document.querySelectorAll("[data-edit]").forEach((btn) => {
      btn.addEventListener("click", () => openWorkspaceModal(btn.dataset.edit));
    });
    document.querySelectorAll("[data-run-ws]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $("runWorkspaceSelect").value = btn.dataset.runWs;
        $("runModal").classList.remove("hidden");
      });
    });
    document.querySelectorAll("[data-delete]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.delete;
        state.config.workspaces = state.config.workspaces.filter((w) => w.id !== id);
        if (state.config.activeWorkspaceId === id) {
          state.config.activeWorkspaceId = state.config.workspaces[0]?.id || "";
        }
        await saveWorkspacesToGitHub(`chore: remove workspace ${id}`);
        renderAll();
      });
    });

    attachTiltListeners();
  }

  function renderYtAccounts() {
    $("googleClientIdInput").value = state.googleClientId || "";
    const container = $("ytAccountsList");
    if (!state.ytAccounts.length) {
      container.innerHTML = `<p class="muted pad-sm">${escapeHtml(I18N[state.lang].noYtSessions)}</p>`;
      return;
    }
    container.innerHTML = state.ytAccounts
      .map(
        (acc) => `
        <div class="yt-account-card">
          ${
            acc.avatar
              ? `<img src="${escapeHtml(acc.avatar)}" alt="${escapeHtml(acc.title)}" />`
              : `<div class="yt-account-fallback">${escapeHtml((acc.title || "Y")[0])}</div>`
          }
          <div class="yt-account-info">
            <strong>${escapeHtml(acc.title)} ${acc.handle ? `<small style="color:var(--cyan)">${escapeHtml(acc.handle)}</small>` : ""}</strong>
            <span>${formatCompact(acc.subs)} subs • ${formatCompact(acc.videos)} videos • ${formatCompact(acc.views)} views</span>
          </div>
          <button class="btn btn-sm btn-glass" data-link-yt="${escapeHtml(acc.id)}">Use in Active WS</button>
        </div>`
      )
      .join("");

    document.querySelectorAll("[data-link-yt]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const acc = state.ytAccounts.find((a) => a.id === btn.dataset.linkYt);
        const ws = getActiveWorkspace();
        if (!acc || !ws) return;
        ws.youtube.channelName = acc.title;
        ws.youtube.channelHandle = acc.handle || ws.youtube.channelHandle;
        ws.youtube.channelId = acc.id;
        renderAll();
        if (state.auth.user) {
          await saveWorkspacesToGitHub(`chore: link YouTube channel ${acc.title} to ${ws.id}`);
        } else {
          showToast("Channel preview linked locally! Sign in with GitHub to save to repo.");
        }
      });
    });
  }

  function renderSecretSlotHelper() {
    const slot = $("secretSlotSelect").value || "1";
    const suffix = slot === "1" ? "" : `_${slot}`;
    const ytName = `YT_REFRESH_TOKEN${suffix}`;
    const dpName = `GDRIVE_FOLDER_ID${suffix}`;
    const dpoName = `GDRIVE_POSTED_FOLDER_ID${suffix}`;
    $("slotYtName").textContent = ytName;
    $("slotDrivePending").textContent = dpName;
    $("slotDrivePosted").textContent = dpoName;
    $("oauthCmdPreview").textContent = `python3 scripts/get_refresh_token.py --client-secrets client_secret.json`;
  }

  function renderScheduleTable() {
    $("scheduleTableBody").innerHTML = state.config.workspaces
      .map(
        (ws) => `
        <tr>
          <td><strong>${escapeHtml(ws.name)}</strong></td>
          <td>${escapeHtml(ws.youtube?.channelName || "—")}</td>
          <td><code>${escapeHtml(ws.schedule?.sourceMode || "drive")}</code></td>
          <td>${escapeHtml(ws.schedule?.humanTime || "—")} <small style="color:var(--text-muted);white-space:nowrap">(${escapeHtml(ws.schedule?.cron || "—")})</small></td>
          <td><span class="badge">${escapeHtml(ws.youtube?.privacyStatus || "private")}</span></td>
          <td style="white-space:nowrap"><strong>${escapeHtml(limitLabel(ws.schedule?.dailyLimit ?? 0))}</strong></td>
          <td>${ws.id === state.config.activeWorkspaceId ? `<span class="badge badge-info">Active</span>` : statusBadge(ws.status)}</td>
        </tr>`
      )
      .join("");
  }

  function renderRuns() {
    if (!state.auth.user) {
      $("runsContainer").innerHTML = `<p class="muted pad">Sign in with GitHub PAT to inspect live workflow runs and dispatch uploads directly from this studio.</p>`;
      return;
    }
    if (!state.runs.length) {
      $("runsContainer").innerHTML = `<p class="muted pad">No workflow runs found yet.</p>`;
      return;
    }
    $("runsContainer").innerHTML = `
      <table>
        <thead>
          <tr><th>Workflow</th><th>Status</th><th>Trigger</th><th>Started</th><th>Link</th></tr>
        </thead>
        <tbody>
          ${state.runs
            .map(
              (r) => `
            <tr>
              <td><strong>${escapeHtml(r.name || "Workflow")}</strong></td>
              <td>${statusBadge(r.conclusion || r.status)}</td>
              <td>${escapeHtml(r.event)}</td>
              <td>${escapeHtml(new Date(r.created_at).toLocaleString())}</td>
              <td><a href="${escapeHtml(r.html_url)}" target="_blank" rel="noopener noreferrer">View Logs ↗</a></td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>`;
  }

  function renderHistory() {
    const q = ($("historySearchInput")?.value || "").trim().toLowerCase();
    const filtered = state.uploads.filter((u) => {
      if (!q) return true;
      return `${u.title || ""} ${u.channel_name || ""} ${u.workspace_id || ""}`.toLowerCase().includes(q);
    });
    $("historyCountBadge").textContent = `${filtered.length} video${filtered.length === 1 ? "" : "s"}`;
    if (!filtered.length) {
      $("historyContainer").innerHTML = `<p class="muted pad">No uploaded videos recorded yet. Run your first upload or Dry-Run from GitHub Actions!</p>`;
      return;
    }
    $("historyContainer").innerHTML = `
      <table>
        <thead>
          <tr><th>Title</th><th>Channel / WS</th><th>Source</th><th>Privacy</th><th>Uploaded</th><th>Watch</th></tr>
        </thead>
        <tbody>
          ${[...filtered]
            .reverse()
            .map(
              (u) => `
            <tr>
              <td><strong>${escapeHtml(u.title || u.filename || "Untitled")}</strong></td>
              <td>${escapeHtml(u.channel_name || u.workspace_id || "Main")}</td>
              <td>${escapeHtml(u.source || "—")}</td>
              <td><span class="badge">${escapeHtml(u.privacy_status || "private")}</span></td>
              <td>${escapeHtml(u.uploaded_at_utc ? new Date(u.uploaded_at_utc).toLocaleString() : "—")}</td>
              <td>${u.youtube_url ? `<a href="${escapeHtml(u.youtube_url)}" target="_blank" rel="noopener noreferrer">Open ↗</a>` : "—"}</td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>`;
  }

  function renderAll() {
    applyI18n();
    renderAuthUI();
    renderWorkspaceSelectors();
    renderHero();
    renderKPIs();
    renderActiveMapping();
    renderSecrets();
    renderWorkspaces();
    renderYtAccounts();
    renderSecretSlotHelper();
    renderScheduleTable();
    renderRuns();
    renderHistory();
  }

  /* ==================== Workspace Actions ==================== */
  async function switchActiveWorkspace(wsId) {
    if (!wsId || wsId === state.config.activeWorkspaceId) return;
    const target = state.config.workspaces.find((w) => w.id === wsId);
    if (!target) return;
    if (!state.auth.user) {
      state.config.activeWorkspaceId = wsId;
      renderAll();
      showToast(`Previewing "${target.name}" (sign in with GitHub to persist change).`);
      return;
    }
    state.config.activeWorkspaceId = wsId;
    state.config.workspaces.forEach((w) => (w.active = w.id === wsId));
    try {
      await saveWorkspacesToGitHub(`chore: switch active workspace to ${wsId}`);
      renderAll();
    } catch (err) {
      showToast(`Failed to switch workspace: ${err.message}`, true);
    }
  }

  function openWorkspaceModal(editId = null) {
    const ws = editId ? state.config.workspaces.find((w) => w.id === editId) : null;
    $("wsModalTitle").textContent = ws ? `Edit Workspace: ${ws.name}` : "Add Workspace / YouTube Channel";
    $("wsIdInput").value = ws?.id || "";
    $("wsNameInput").value = ws?.name || "";
    $("wsStatusInput").value = ws?.status || "active";
    $("wsDescInput").value = ws?.description || "";
    $("ytChannelNameInput").value = ws?.youtube?.channelName || "";
    $("ytHandleInput").value = ws?.youtube?.channelHandle || "";
    $("ytChannelIdInput").value = ws?.youtube?.channelId || "";
    $("ytPrivacyInput").value = ws?.youtube?.privacyStatus || "private";
    $("ytCategoryInput").value = ws?.youtube?.categoryId || "22";
    $("ytLangInput").value = ws?.youtube?.defaultLanguage || "hi";
    $("ytClientIdSecretInput").value = ws?.youtube?.clientIdSecret || "YT_CLIENT_ID";
    $("ytClientSecretNameInput").value = ws?.youtube?.clientSecretSecret || "YT_CLIENT_SECRET";
    $("ytRefreshSecretInput").value = ws?.youtube?.refreshTokenSecret || "YT_REFRESH_TOKEN";
    $("driveEmailInput").value = ws?.drive?.accountEmail || "";
    $("drivePendingIdInput").value = ws?.drive?.pendingFolderId || "";
    $("drivePostedIdInput").value = ws?.drive?.postedFolderId || "";
    $("drivePendingSecretInput").value = ws?.drive?.pendingFolderSecret || "GDRIVE_FOLDER_ID";
    $("drivePostedSecretInput").value = ws?.drive?.postedFolderSecret || "GDRIVE_POSTED_FOLDER_ID";
    $("schedHumanInput").value = ws?.schedule?.humanTime || "Daily 10:00 AM IST";
    $("schedCronInput").value = ws?.schedule?.cron || "30 4 * * *";
    $("schedSourceInput").value = ws?.schedule?.sourceMode || "drive";
    $("schedLimitInput").value = ws?.schedule?.dailyLimit ?? 0;
    $("wsModal").classList.remove("hidden");
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tab}`));
    applyI18n();
    $("sidebar").classList.remove("open");
  }

  /* ==================== Event Binding ==================== */
  function bindEvents() {
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    $("mobileMenuBtn").addEventListener("click", () => $("sidebar").classList.toggle("open"));

    $("langToggle").addEventListener("click", () => {
      state.lang = state.lang === "en" ? "hi" : "en";
      localStorage.setItem("yt_hub_lang", state.lang);
      renderAll();
    });

    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => $(btn.dataset.close).classList.add("hidden"));
    });

    $("heroSwitchBtn").addEventListener("click", () => switchTab("workspaces"));
    $("heroSignInYtBtn").addEventListener("click", () => switchTab("channels"));
    $("heroRunBatchBtn").addEventListener("click", () => {
      $("runUnlimitedCheck").checked = true;
      $("runModal").classList.remove("hidden");
    });

    const openAuth = () => {
      $("ghOwnerInput").value = state.auth.owner;
      $("ghRepoInput").value = state.auth.repo;
      $("ghDashRepoInput").value = state.auth.dashRepo;
      $("ghTokenInput").value = state.auth.token;
      $("authModal").classList.remove("hidden");
    };

    $("authBtn").addEventListener("click", () => {
      if (state.auth.user) {
        state.auth.token = "";
        state.auth.user = null;
        state.secretNames = null;
        state.runs = [];
        localStorage.removeItem("yt_hub_gh_token");
        renderAll();
        showToast("Signed out of GitHub.");
      } else {
        openAuth();
      }
    });
    $("bannerSignInBtn").addEventListener("click", openAuth);

    $("saveAuthBtn").addEventListener("click", async () => {
      state.auth.owner = $("ghOwnerInput").value.trim() || "RamX571";
      state.auth.repo = $("ghRepoInput").value.trim() || "youtube-automation";
      state.auth.dashRepo = $("ghDashRepoInput").value.trim() || "youtube-automation-dashboard";
      state.auth.token = $("ghTokenInput").value.trim();
      localStorage.setItem("yt_hub_gh_owner", state.auth.owner);
      localStorage.setItem("yt_hub_gh_repo", state.auth.repo);
      localStorage.setItem("yt_hub_gh_dash_repo", state.auth.dashRepo);
      if (state.auth.token) localStorage.setItem("yt_hub_gh_token", state.auth.token);
      $("authModal").classList.add("hidden");
      await loadFromGitHub();
      renderAll();
    });

    $("activeWsSelect").addEventListener("change", (e) => switchActiveWorkspace(e.target.value));
    $("addWsTopBtn").addEventListener("click", () => openWorkspaceModal());
    $("addWsBtn").addEventListener("click", () => openWorkspaceModal());
    $("editActiveWsBtn").addEventListener("click", () => {
      const ws = getActiveWorkspace();
      if (ws) openWorkspaceModal(ws.id);
    });
    $("syncMirrorBtn").addEventListener("click", syncToPublicDashboardRepo);

    $("wsForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const existingId = $("wsIdInput").value.trim();
      const id = existingId || `ws-${Date.now().toString(36)}`;
      const entry = {
        id,
        name: $("wsNameInput").value.trim(),
        description: $("wsDescInput").value.trim(),
        status: $("wsStatusInput").value,
        active: id === state.config.activeWorkspaceId,
        youtube: {
          channelName: $("ytChannelNameInput").value.trim(),
          channelHandle: $("ytHandleInput").value.trim(),
          channelId: $("ytChannelIdInput").value.trim(),
          categoryId: $("ytCategoryInput").value.trim() || "22",
          privacyStatus: $("ytPrivacyInput").value,
          defaultLanguage: $("ytLangInput").value.trim() || "hi",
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
          dailyLimit: Math.max(0, Number($("schedLimitInput").value || 0)),
          sourceMode: $("schedSourceInput").value
        },
        connectedVia: "GitHub Actions OAuth 2.0"
      };
      const idx = state.config.workspaces.findIndex((w) => w.id === id);
      if (idx >= 0) state.config.workspaces[idx] = entry;
      else state.config.workspaces.push(entry);

      $("wsModal").classList.add("hidden");
      try {
        await saveWorkspacesToGitHub(`chore: ${existingId ? "update" : "add"} workspace ${entry.name}`);
        renderAll();
      } catch (err) {
        showToast(`Save failed: ${err.message}`, true);
      }
    });

    $("runSourceSelect").addEventListener("change", (e) => {
      $("runUrlRow").classList.toggle("hidden", e.target.value !== "url");
    });

    $("runWorkflowTopBtn").addEventListener("click", () => $("runModal").classList.remove("hidden"));
    $("confirmRunBtn").addEventListener("click", async () => {
      const inputs = {
        workspace_id: $("runWorkspaceSelect").value || "",
        source: $("runSourceSelect").value,
        privacy_status: $("runPrivacySelect").value,
        title: $("runTitleInput").value.trim(),
        video_url: $("runSourceSelect").value === "url" ? $("runVideoUrlInput").value.trim() : "",
        unlimited: String($("runUnlimitedCheck").checked),
        dry_run: String($("runDryRunCheck").checked)
      };
      $("runModal").classList.add("hidden");
      await dispatchWorkflow(inputs);
    });

    $("refreshRunsBtn").addEventListener("click", refreshWorkflowRuns);
    $("triggerDryRunBtn").addEventListener("click", () =>
      dispatchWorkflow({ workspace_id: state.config.activeWorkspaceId, source: "auto", dry_run: "true", unlimited: "false" })
    );
    $("triggerUnlimitedBtn").addEventListener("click", () =>
      dispatchWorkflow({ workspace_id: state.config.activeWorkspaceId, source: "drive", dry_run: "false", unlimited: "true" })
    );

    $("saveGoogleClientIdBtn").addEventListener("click", () => {
      state.googleClientId = $("googleClientIdInput").value.trim();
      localStorage.setItem("yt_hub_google_client_id", state.googleClientId);
      showToast("Google OAuth Client ID saved locally.");
    });
    $("googleSignInBtn").addEventListener("click", startGoogleYouTubeSignIn);
    $("clearYtSessionsBtn").addEventListener("click", () => {
      state.ytAccounts = [];
      localStorage.removeItem("yt_hub_yt_accounts");
      renderAll();
      showToast("Cleared local YouTube browser sessions.");
    });

    $("secretSlotSelect").addEventListener("change", renderSecretSlotHelper);
    $("copyOauthCmdBtn").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText($("oauthCmdPreview").textContent);
        showToast("Command copied to clipboard!");
      } catch {
        showToast("Could not copy automatically.", true);
      }
    });

    $("historySearchInput").addEventListener("input", renderHistory);
  }

  /* ==================== Init ==================== */
  async function init() {
    init3DScene();
    bindEvents();
    await loadLocalSnapshots();
    if (state.auth.token) {
      await loadFromGitHub();
    }
    renderAll();
    attachTiltListeners();
  }

  init();
})();
