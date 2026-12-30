(() => {
  "use strict";

  const OWNER = "RamX571";
  const REPO = "youtube-automation";
  const BRANCH = "main";
  const WORKFLOW_FILE = "daily-upload.yml";
  const SYNC_WORKFLOW_FILE = "sync-channels.yml";
  const ORIGIN_URL = "https://ramx571.github.io";
  const GITHUB_API_BASE = "https://api.github.com";

  // Matches .github/workflows/daily-upload.yml schedule: "30 4 * * *" (04:30 UTC = 10:00 AM IST)
  const CRON_UTC_HOUR = 4;
  const CRON_UTC_MINUTE = 30;
  const FETCH_TIMEOUT_MS = 18000;
  const LIVE_POLL_INTERVAL_MS = 15000;
  const ALLOWED_SOURCES = ["auto", "drive", "local", "url"];
  const VIDEO_EXTENSIONS = [".mp4", ".mov", ".webm", ".mkv", ".m4v"];
  const SECRET_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

  const CORE_SECRETS = [
    "YT_CLIENT_ID",
    "YT_CLIENT_SECRET",
    "YT_REFRESH_TOKEN",
    "GDRIVE_FOLDER_ID",
    "GDRIVE_POSTED_FOLDER_ID"
  ];

  // Consistent inline line SVG icons (zero emoji)
  const ICONS = {
    check: `<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>`,
    alert: `<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
    info: `<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
    close: `<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
    plus: `<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
    trash: `<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`,
    ext: `<svg class="icon icon-xs" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8"/></svg>`,
    refresh: `<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>`,
    copy: `<svg class="icon icon-xs" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
    video: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="14" height="14" rx="2"/><polygon points="22 8 16 12 22 16 22 8"/></svg>`,
    users: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>`,
    activity: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>`,
    search: `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
    rotate: `<svg class="icon icon-xs" viewBox="0 0 24 24" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>`,
    stop: `<svg class="icon icon-xs" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>`
  };

  function safeStorageGet(store, key) {
    try {
      return store ? store.getItem(key) || "" : "";
    } catch {
      return "";
    }
  }
  function safeStorageSet(store, key, value) {
    try {
      if (store) store.setItem(key, value);
    } catch {
      // ignore private-mode or quota errors
    }
  }
  function safeStorageRemove(store, key) {
    try {
      if (store) store.removeItem(key);
    } catch {
      // ignore
    }
  }

  const initialLocalToken = safeStorageGet(window.localStorage, "yt_studio_gh_token");
  const initialSessionToken = safeStorageGet(window.sessionStorage, "yt_studio_gh_token");

  const state = {
    theme: document.documentElement.getAttribute("data-theme") || "light",
    token: initialSessionToken || initialLocalToken,
    rememberToken: Boolean(initialLocalToken),
    googleClientId: safeStorageGet(window.localStorage, "yt_studio_google_cid"),
    user: null,
    channels: [],
    channelsSha: null,
    channelsParseFailed: false,
    uploads: [],
    uploadsSha: null,
    runs: [],
    localQueueCount: null,
    localQueueError: "",
    secretNames: null,
    repoVars: {},
    settings: {},
    activeChannelId: "",
    videoTab: "all",
    videoSort: "newest",
    runFilter: "all",
    search: "",
    lastSyncedAt: null,
    syncError: "",
    connectingOAuth: false,
    refreshingChannelIds: new Set(),
    // In-memory only: Google OAuth access tokens (never persisted to storage)
    googleTokens: new Map(), // channelId -> { accessToken, expiresAt }
    sessionGen: 0,
    refreshRunsTimer: null,
    livePollTimer: null,
    countdownTimer: null,
    focusTimer: null,
    lastFocusedEl: null,
    mouseDownBackdropId: null,
    pendingConfirmFn: null,
    navObserver: null
  };

  const $ = (id) => document.getElementById(id);

  function esc(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function safeUrl(raw, allowHttp = false) {
    if (!raw) return "";
    try {
      const u = new URL(String(raw));
      if (u.protocol === "https:") return u.href;
      if (allowHttp && u.protocol === "http:") return u.href;
      return "";
    } catch {
      return "";
    }
  }

  function isPlainObject(val) {
    return val !== null && typeof val === "object" && !Array.isArray(val);
  }

  function b64DecodeUtf8(b64) {
    const clean = String(b64 || "").replace(/\s+/g, "");
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function b64EncodeUtf8(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function persistToken(token, remember) {
    safeStorageRemove(window.sessionStorage, "yt_studio_gh_token");
    safeStorageRemove(window.localStorage, "yt_studio_gh_token");
    if (!token) return;
    if (remember) safeStorageSet(window.localStorage, "yt_studio_gh_token", token);
    else safeStorageSet(window.sessionStorage, "yt_studio_gh_token", token);
  }

  async function fetchWithTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } catch (err) {
      if (err && err.name === "AbortError") {
        throw new Error("Request timed out. Please check your connection and retry.");
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  function formatNumber(val) {
    if (val === null || val === undefined || val === "") return "—";
    const num = Number(val);
    if (!Number.isFinite(num)) return "—";
    return num.toLocaleString("en-IN");
  }

  function formatCompact(val) {
    if (val === null || val === undefined || val === "") return "—";
    const num = Number(val);
    if (!Number.isFinite(num)) return "—";
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
    if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
    return num.toLocaleString("en-IN");
  }

  function formatIst(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    try {
      return `${d.toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
      })} IST`;
    } catch {
      return d.toLocaleString("en-IN");
    }
  }

  function formatDuration(startIso, endIso) {
    if (!startIso) return "";
    const start = new Date(startIso).getTime();
    const end = endIso ? new Date(endIso).getTime() : Date.now();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return "";
    const sec = Math.max(0, Math.round((end - start) / 1000));
    if (sec < 60) return `${sec}s`;
    const mins = Math.floor(sec / 60);
    const remSec = sec % 60;
    if (mins < 60) return remSec ? `${mins}m ${remSec}s` : `${mins}m`;
    const hrs = Math.floor(mins / 60);
    const remMin = mins % 60;
    return `${hrs}h ${remMin}m`;
  }

  function relativeTime(iso) {
    if (!iso) return "Never";
    const ms = new Date(iso).getTime();
    if (!Number.isFinite(ms)) return "—";
    const diffSec = Math.round((ms - Date.now()) / 1000);
    const abs = Math.abs(diffSec);
    try {
      const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "short" });
      if (abs < 60) return rtf.format(0, "second");
      const mins = Math.round(diffSec / 60);
      if (Math.abs(mins) < 60) return rtf.format(mins, "minute");
      const hrs = Math.round(diffSec / 3600);
      if (Math.abs(hrs) < 24) return rtf.format(hrs, "hour");
      const days = Math.round(diffSec / 86400);
      return rtf.format(days, "day");
    } catch {
      const mins = Math.round(abs / 60);
      return diffSec < 0 ? `${mins}m ago` : `in ${mins}m`;
    }
  }

  function parseResolution(resStr) {
    const m = String(resStr || "").trim().match(/^(\d+)\s*[xX×]\s*(\d+)$/);
    if (!m) return null;
    const w = Number(m[1]);
    const h = Number(m[2]);
    const longEdge = Math.max(w, h);
    const shortEdge = Math.min(w, h);
    if (longEdge >= 3800 || shortEdge >= 2100) return { label: "4K", is4k: true, raw: `${w}×${h}` };
    if (longEdge >= 2500 || shortEdge >= 1400) return { label: "1440p", is4k: false, raw: `${w}×${h}` };
    if (longEdge >= 1900 || shortEdge >= 1000) return { label: "1080p", is4k: false, raw: `${w}×${h}` };
    if (longEdge >= 1200 || shortEdge >= 700) return { label: "720p", is4k: false, raw: `${w}×${h}` };
    return { label: `${shortEdge}p`, is4k: false, raw: `${w}×${h}` };
  }

  function getIstParts(date) {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).formatToParts(date);
    const map = {};
    parts.forEach((p) => { map[p.type] = p.value; });
    const hr = map.hour === "24" ? "00" : map.hour;
    return `${map.year}-${map.month}-${map.day}T${hr}:${map.minute}`;
  }

  function datetimeLocalToIstIso(val) {
    const clean = String(val || "").trim();
    if (!clean) return "";
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(clean)) return "";
    return `${clean.slice(0, 16)}:00+05:30`;
  }

  function getNextAutoUploadInfo() {
    const now = new Date();
    const target = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), CRON_UTC_HOUR, CRON_UTC_MINUTE, 0)
    );
    if (target.getTime() <= now.getTime()) {
      target.setUTCDate(target.getUTCDate() + 1);
    }
    const diffMin = Math.max(1, Math.round((target.getTime() - now.getTime()) / 60000));
    const hrs = Math.floor(diffMin / 60);
    const mins = diffMin % 60;
    let timeStr = "10:00 AM IST";
    try {
      timeStr = `${target.toLocaleTimeString("en-IN", {
        timeZone: "Asia/Kolkata",
        hour: "numeric",
        minute: "2-digit",
        hour12: true
      })} IST`;
    } catch {
      // keep fallback
    }
    const isToday =
      target.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) ===
      now.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    return {
      label: isToday ? `Today, ${timeStr}` : `Tomorrow, ${timeStr}`,
      shortLabel: timeStr,
      countdown: hrs > 0 ? `In ${hrs}h ${mins}m` : `In ${mins}m`
    };
  }

  /* ---------- Theme ---------- */
  function applyTheme(theme) {
    const next = theme === "dark" ? "dark" : "light";
    state.theme = next;
    document.documentElement.setAttribute("data-theme", next);
    const meta = $("themeColorMeta");
    if (meta) meta.setAttribute("content", next === "dark" ? "#070b14" : "#f5f7fb");
    safeStorageSet(window.localStorage, "yt_studio_theme", next);
    const aria = next === "dark" ? "Switch to light mode" : "Switch to dark mode";
    ["themeBtn", "gateThemeBtn"].forEach((id) => {
      const btn = $(id);
      if (btn) btn.setAttribute("aria-label", aria);
    });
  }

  /* ---------- Network & Sync Banners ---------- */
  function updateOfflineBanner() {
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    $("offlineBanner").classList.toggle("hidden", !offline);
  }

  function showSyncError(message) {
    state.syncError = message || "";
    const banner = $("syncErrorBanner");
    if (!message) {
      banner.classList.add("hidden");
      return;
    }
    $("syncErrorText").textContent = message;
    banner.classList.remove("hidden");
  }

  /* ---------- Loading Skeletons ---------- */
  function renderSkeletons() {
    $("channelsGrid").innerHTML = `
      <div class="skeleton skeleton-card" aria-hidden="true"></div>
      <div class="skeleton skeleton-card" aria-hidden="true"></div>`;
    $("videosContainer").innerHTML = `
      <div class="stack-md">
        <div class="skeleton skeleton-row" aria-hidden="true"></div>
        <div class="skeleton skeleton-row" aria-hidden="true"></div>
      </div>`;
    $("runsContainer").innerHTML = `
      <div class="stack-md">
        <div class="skeleton skeleton-row" aria-hidden="true"></div>
      </div>`;
  }

  /* ---------- Toasts ---------- */
  function toast(message, kind = "info") {
    const stack = $("toastStack");
    while (stack.children.length >= 4) stack.firstElementChild.remove();
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.setAttribute("role", kind === "err" ? "alert" : "status");
    const icon = kind === "ok" ? ICONS.check : kind === "err" ? ICONS.alert : ICONS.info;
    el.innerHTML = `<span class="toast-icon">${icon}</span><span class="toast-msg">${esc(message)}</span><button type="button" class="icon-btn" style="border:none;background:transparent;min-width:36px;min-height:36px;width:36px;height:36px" aria-label="Dismiss notification">${ICONS.close}</button>`;
    let timer = null;
    const arm = () => {
      timer = setTimeout(() => el.remove(), 4800);
    };
    const cancel = () => {
      if (timer) clearTimeout(timer);
    };
    el.addEventListener("mouseenter", cancel);
    el.addEventListener("mouseleave", arm);
    el.querySelector("button").addEventListener("click", () => {
      cancel();
      el.remove();
    });
    stack.appendChild(el);
    arm();
  }

  async function copyText(text, successMsg = "Copied to clipboard.") {
    try {
      await navigator.clipboard.writeText(text);
      toast(successMsg, "ok");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        toast(successMsg, "ok");
      } catch {
        toast("Could not copy automatically.", "err");
      }
      ta.remove();
    }
  }

  /* ---------- GitHub API (token sent ONLY to api.github.com) ---------- */
  async function gh(path, options = {}) {
    if (!path.startsWith("/")) {
      throw new Error("Invalid GitHub API path.");
    }
    const url = `${GITHUB_API_BASE}${path}`;
    const headers = {
      Accept: "application/vnd.github+json",
      ...(options.headers || {})
    };
    if (state.token) {
      headers.Authorization = `Bearer ${state.token}`;
    }
    const res = await fetchWithTimeout(url, { ...options, headers });
    if (!res.ok) {
      let msg = `GitHub API error (${res.status})`;
      try {
        const body = await res.json();
        if (body && body.message) msg = body.message;
      } catch {
        // ignore JSON parse failure
      }
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return res.status === 204 ? null : res.json();
  }

  function handleSessionError(err) {
    if (err && err.status === 401) {
      performSignOut("Your GitHub token expired or was revoked. Please sign in again.");
      return true;
    }
    return false;
  }

  /* ---------- Validation & Helpers ---------- */
  function validateGoogleClientId(raw) {
    const val = String(raw || "").trim();
    if (!val) return { ok: false, error: "Enter a Google OAuth Client ID." };
    if (val.startsWith("GOCSPX-")) {
      return {
        ok: false,
        error: "That looks like a Client Secret. Paste only the public Client ID ending with .apps.googleusercontent.com."
      };
    }
    if (!val.endsWith(".apps.googleusercontent.com")) {
      return { ok: false, error: "Client ID must end with .apps.googleusercontent.com." };
    }
    return { ok: true, value: val };
  }

  function slotNumberFromSecret(secretName) {
    const name = String(secretName || "");
    if (!name || name === "YT_REFRESH_TOKEN") return 1;
    const m = name.match(/^YT_REFRESH_TOKEN_(\d+)$/);
    return m ? Number(m[1]) : 1;
  }

  function driveSecretFromRefresh(secretName) {
    const slot = slotNumberFromSecret(secretName);
    return slot <= 1 ? "GDRIVE_FOLDER_ID" : `GDRIVE_FOLDER_ID_${slot}`;
  }

  function allocateNextSlotSecret() {
    const used = new Set();
    state.channels.forEach((ch) => {
      const name = String(ch.refreshTokenSecret || "");
      if (name === "YT_REFRESH_TOKEN") used.add(1);
      const m = name.match(/^YT_REFRESH_TOKEN_(\d+)$/);
      if (m) used.add(Number(m[1]));
    });
    let slot = 1;
    while (used.has(slot)) slot += 1;
    return slot === 1 ? "YT_REFRESH_TOKEN" : `YT_REFRESH_TOKEN_${slot}`;
  }

  function resolveSourceMode(raw, fallback = "auto") {
    const clean = String(raw || "").trim().toLowerCase();
    return ALLOWED_SOURCES.includes(clean) ? clean : fallback;
  }

  function hasLiveGoogleToken(channelId) {
    const entry = state.googleTokens.get(channelId);
    return Boolean(entry && entry.accessToken && entry.expiresAt > Date.now() + 15000);
  }

  function getChannelUrl(ch) {
    if (ch.id && /^UC[\w-]{10,}$/.test(ch.id)) {
      return `https://www.youtube.com/channel/${encodeURIComponent(ch.id)}`;
    }
    if (ch.handle && ch.handle.startsWith("@") && !ch.handle.includes("yourchannel")) {
      return `https://www.youtube.com/@${encodeURIComponent(ch.handle.slice(1))}`;
    }
    return "";
  }

  function isRunActive(run) {
    const st = String(run?.status || "").toLowerCase();
    return st === "queued" || st === "in_progress" || st === "waiting" || st === "requested";
  }

  /* ---------- YouTube Data API: Full Uploads Playlist + Total Likes ---------- */
  async function fetchYouTubeChannelWithLikes(accessToken) {
    const authHeader = { Authorization: `Bearer ${accessToken}` };

    const chRes = await fetchWithTimeout(
      "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&mine=true",
      { headers: authHeader }
    );
    if (!chRes.ok) {
      const err = new Error(`YouTube channels API error (${chRes.status})`);
      err.status = chRes.status;
      throw err;
    }
    const chData = await chRes.json();
    const items = Array.isArray(chData.items) ? chData.items : [];
    if (!items.length) {
      throw new Error("No YouTube channel found for this Google account.");
    }

    const uploadedIdSet = new Set(
      state.uploads.map((u) => String(u.youtube_video_id || "")).filter(Boolean)
    );

    const results = [];
    for (const ch of items) {
      const uploadsPlaylistId = ch.contentDetails?.relatedPlaylists?.uploads || "";
      let totalLikes = null;
      const videoStats = {};

      if (uploadsPlaylistId) {
        const videoIds = [];
        let pageToken = "";
        let guard = 0;

        while (guard < 200) {
          guard += 1;
          const url = new URL("https://www.googleapis.com/youtube/v3/playlistItems");
          url.searchParams.set("part", "contentDetails");
          url.searchParams.set("playlistId", uploadsPlaylistId);
          url.searchParams.set("maxResults", "50");
          if (pageToken) url.searchParams.set("pageToken", pageToken);

          const plRes = await fetchWithTimeout(url.toString(), { headers: authHeader });
          if (!plRes.ok) {
            if (plRes.status === 404) {
              totalLikes = 0;
              break;
            }
            const err = new Error(`YouTube playlistItems API error (${plRes.status})`);
            err.status = plRes.status;
            throw err;
          }
          const plData = await plRes.json();
          (plData.items || []).forEach((it) => {
            const vid = it.contentDetails?.videoId;
            if (vid) videoIds.push(String(vid));
          });
          pageToken = plData.nextPageToken || "";
          if (!pageToken) break;
        }

        if (totalLikes === null) {
          let sum = 0;
          for (let i = 0; i < videoIds.length; i += 50) {
            const batch = videoIds.slice(i, i + 50);
            const vUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
            vUrl.searchParams.set("part", "statistics,snippet");
            vUrl.searchParams.set("id", batch.join(","));

            const vRes = await fetchWithTimeout(vUrl.toString(), { headers: authHeader });
            if (!vRes.ok) {
              const err = new Error(`YouTube videos API error (${vRes.status})`);
              err.status = vRes.status;
              throw err;
            }
            const vData = await vRes.json();
            (vData.items || []).forEach((v) => {
              const rawLikes = v.statistics?.likeCount;
              const likesNum = rawLikes !== undefined && rawLikes !== null ? Number(rawLikes) : 0;
              if (Number.isFinite(likesNum)) sum += likesNum;

              if (uploadedIdSet.has(v.id)) {
                videoStats[v.id] = {
                  likes: Number.isFinite(likesNum) ? likesNum : null,
                  thumbnail: safeUrl(
                    v.snippet?.thumbnails?.medium?.url || v.snippet?.thumbnails?.default?.url || ""
                  )
                };
              }
            });
          }
          totalLikes = sum;
        }
      }

      results.push({
        id: ch.id,
        name: ch.snippet?.title || "YouTube Channel",
        handle: ch.snippet?.customUrl || "",
        avatar: safeUrl(ch.snippet?.thumbnails?.medium?.url || ch.snippet?.thumbnails?.default?.url || ""),
        subs: ch.statistics?.subscriberCount ?? null,
        videos: ch.statistics?.videoCount ?? null,
        views: ch.statistics?.viewCount ?? null,
        totalLikes,
        uploadsPlaylistId,
        lastSyncedAt: new Date().toISOString(),
        videoStats: Object.keys(videoStats).length ? videoStats : undefined
      });
    }

    return results;
  }

  /* ---------- GitHub Data Loading & Persistence ---------- */
  async function loadFromGitHub() {
    const gen = state.sessionGen;
    const user = await gh("/user");
    if (gen !== state.sessionGen) return;
    state.user = user;

    const [channelsRes, uploadsRes, settingsRes, varsRes, secretsRes, runsRes, queueRes] =
      await Promise.allSettled([
        gh(`/repos/${OWNER}/${REPO}/contents/config/channels.json`),
        gh(`/repos/${OWNER}/${REPO}/contents/state/uploaded.json`),
        gh(`/repos/${OWNER}/${REPO}/contents/config/settings.json`),
        gh(`/repos/${OWNER}/${REPO}/actions/variables?per_page=100`),
        gh(`/repos/${OWNER}/${REPO}/actions/secrets?per_page=100`),
        gh(`/repos/${OWNER}/${REPO}/actions/runs?per_page=30`),
        gh(`/repos/${OWNER}/${REPO}/contents/queue/pending`)
      ]);
    if (gen !== state.sessionGen) return;

    // Channels
    state.channelsParseFailed = false;
    state.channelsSha = null;
    state.channels = [];
    state.activeChannelId = "";

    if (channelsRes.status === "fulfilled") {
      const file = channelsRes.value;
      if (file.encoding === "base64" && typeof file.content === "string") {
        try {
          const parsed = JSON.parse(b64DecodeUtf8(file.content));
          if (isPlainObject(parsed) && Array.isArray(parsed.channels)) {
            state.channels = parsed.channels.filter(isPlainObject);
            state.activeChannelId =
              typeof parsed.activeChannelId === "string" && parsed.activeChannelId
                ? parsed.activeChannelId
                : state.channels[0]?.id || "";
            state.channelsSha = file.sha || null;
          } else {
            state.channelsParseFailed = true;
          }
        } catch {
          state.channelsParseFailed = true;
        }
      } else {
        state.channelsParseFailed = true;
      }
      if (state.channelsParseFailed) {
        toast("Could not parse config/channels.json. Overwrite protection is active.", "err");
      }
    } else if (channelsRes.reason && channelsRes.reason.status === 404) {
      try {
        const wsFile = await gh(`/repos/${OWNER}/${REPO}/contents/config/workspaces.json`);
        if (gen !== state.sessionGen) return;
        const wsData = JSON.parse(b64DecodeUtf8(wsFile.content));
        const list = isPlainObject(wsData) && Array.isArray(wsData.workspaces) ? wsData.workspaces : [];
        state.channels = list.filter(isPlainObject).map((w, idx) => ({
          id: w.youtube?.channelId || w.id || `ch-${idx + 1}`,
          name: w.youtube?.channelName || w.name || `Channel ${idx + 1}`,
          handle: w.youtube?.channelHandle || "",
          avatar: "",
          subs: null,
          videos: null,
          views: null,
          totalLikes: null,
          lastSyncedAt: null,
          privacy: w.youtube?.privacyStatus || "private",
          refreshTokenSecret:
            w.youtube?.refreshTokenSecret || (idx === 0 ? "YT_REFRESH_TOKEN" : `YT_REFRESH_TOKEN_${idx + 1}`),
          connectedVia: "GitHub Secrets"
        }));
        state.activeChannelId = state.channels[0]?.id || "";
      } catch {
        // leave empty
      }
    }

    // Uploads / scheduled entries
    state.uploadsSha = null;
    if (uploadsRes.status === "fulfilled" && uploadsRes.value.encoding === "base64") {
      try {
        const parsed = JSON.parse(b64DecodeUtf8(uploadsRes.value.content));
        state.uploads =
          isPlainObject(parsed) && Array.isArray(parsed.uploads) ? parsed.uploads.filter(isPlainObject) : [];
        state.uploadsSha = uploadsRes.value.sha || null;
      } catch {
        state.uploads = [];
      }
    } else {
      state.uploads = [];
    }

    // Settings
    if (settingsRes.status === "fulfilled" && settingsRes.value.encoding === "base64") {
      try {
        const parsed = JSON.parse(b64DecodeUtf8(settingsRes.value.content));
        state.settings = isPlainObject(parsed) ? parsed : {};
      } catch {
        state.settings = {};
      }
    } else {
      state.settings = {};
    }

    // Variables
    state.repoVars = {};
    if (varsRes.status === "fulfilled" && Array.isArray(varsRes.value.variables)) {
      varsRes.value.variables.forEach((item) => {
        if (item && typeof item.name === "string") state.repoVars[item.name] = String(item.value ?? "");
      });
    }

    // Secret names (values are never exposed by GitHub)
    if (secretsRes.status === "fulfilled" && Array.isArray(secretsRes.value.secrets)) {
      state.secretNames = new Set(secretsRes.value.secrets.map((s) => s.name));
    } else {
      state.secretNames = null;
    }

    // Runs
    if (runsRes.status === "fulfilled" && Array.isArray(runsRes.value.workflow_runs)) {
      state.runs = runsRes.value.workflow_runs.filter(isPlainObject);
    } else {
      state.runs = [];
    }

    // Local queue/pending/ count
    state.localQueueCount = null;
    state.localQueueError = "";
    if (queueRes.status === "fulfilled" && Array.isArray(queueRes.value)) {
      state.localQueueCount = queueRes.value.filter((entry) => {
        if (!entry || entry.type !== "file") return false;
        const name = String(entry.name || "").toLowerCase();
        return VIDEO_EXTENSIONS.some((ext) => name.endsWith(ext));
      }).length;
    } else if (queueRes.reason && queueRes.reason.status === 404) {
      state.localQueueCount = 0;
    } else {
      state.localQueueError = "Could not inspect queue/pending/.";
    }

    state.lastSyncedAt = new Date().toISOString();
    showSyncError("");
    syncLivePolling();
  }

  async function saveChannelsToGitHub(commitMsg) {
    if (state.channelsParseFailed) {
      throw new Error("Refusing to overwrite unreadable config/channels.json.");
    }
    const payload = {
      version: 1,
      activeChannelId: state.activeChannelId || state.channels[0]?.id || "",
      channels: state.channels
    };
    const body = {
      message: commitMsg,
      content: b64EncodeUtf8(JSON.stringify(payload, null, 2) + "\n"),
      branch: BRANCH
    };
    if (state.channelsSha) body.sha = state.channelsSha;

    try {
      const res = await gh(`/repos/${OWNER}/${REPO}/contents/config/channels.json`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      if (res && res.content && res.content.sha) state.channelsSha = res.content.sha;
    } catch (err) {
      if (err.status === 409) {
        toast("Channels changed on GitHub. Syncing latest copy — please try again.", "err");
        loadFromGitHub().then(renderAll).catch(() => {});
      }
      throw err;
    }
  }

  function getActiveUploads() {
    if (!state.channels.length) return [];
    const activeIds = new Set(state.channels.map((c) => String(c.id || "").trim()).filter(Boolean));
    return state.uploads.filter((u) => {
      const wid = String(u.workspace_id || "").trim();
      return !wid || activeIds.has(wid);
    });
  }

  async function saveUploadsToGitHub(commitMsg) {
    if (!state.uploadsSha) return;
    const payload = {
      version: 1,
      uploads: state.uploads
    };
    const res = await gh(`/repos/${OWNER}/${REPO}/contents/state/uploaded.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: commitMsg,
        content: b64EncodeUtf8(JSON.stringify(payload, null, 2) + "\n"),
        sha: state.uploadsSha,
        branch: BRANCH
      })
    });
    if (res && res.content && res.content.sha) state.uploadsSha = res.content.sha;
  }

  async function purgeUploadsForChannelIds(removedIds, commitMsg) {
    const idSet = new Set([...removedIds].map((id) => String(id || "").trim()).filter(Boolean));
    if (!idSet.size) return 0;
    const prevUploads = state.uploads.slice();
    const nextUploads = state.uploads.filter((u) => !idSet.has(String(u.workspace_id || "").trim()));
    const removedCount = prevUploads.length - nextUploads.length;
    if (!removedCount) return 0;
    state.uploads = nextUploads;
    try {
      await saveUploadsToGitHub(commitMsg);
      return removedCount;
    } catch (err) {
      state.uploads = prevUploads;
      throw err;
    }
  }

  async function refreshRunsOnly() {
    if (!state.token || document.hidden) return;
    const gen = state.sessionGen;
    try {
      const data = await gh(`/repos/${OWNER}/${REPO}/actions/runs?per_page=30`);
      if (gen !== state.sessionGen) return;
      const hadActive = state.runs.some(isRunActive);
      state.runs = Array.isArray(data.workflow_runs) ? data.workflow_runs.filter(isPlainObject) : [];
      state.lastSyncedAt = new Date().toISOString();
      const nowActive = state.runs.some(isRunActive);
      renderHomeMetrics();
      renderLiveBanner();
      renderRuns();
      renderSyncTimestamp();
      syncLivePolling();

      // If an active run just finished, reload uploads/state too
      if (hadActive && !nowActive) {
        await loadFromGitHub();
        renderAll();
        toast("Workflow finished. Dashboard synced with latest uploads.", "ok");
      }
    } catch (err) {
      handleSessionError(err);
    }
  }

  function syncLivePolling() {
    const hasActive = Boolean(state.token) && state.runs.some(isRunActive);
    if (hasActive && !state.livePollTimer) {
      state.livePollTimer = setInterval(refreshRunsOnly, LIVE_POLL_INTERVAL_MS);
    } else if (!hasActive && state.livePollTimer) {
      clearInterval(state.livePollTimer);
      state.livePollTimer = null;
    }
  }

  function startCountdownTimer() {
    if (state.countdownTimer) clearInterval(state.countdownTimer);
    state.countdownTimer = setInterval(() => {
      if (!state.token || $("appView").classList.contains("hidden")) return;
      renderNextUploadMetric();
      renderSyncTimestamp();
    }, 60000);
  }

  function stopTimers() {
    if (state.refreshRunsTimer) {
      clearTimeout(state.refreshRunsTimer);
      state.refreshRunsTimer = null;
    }
    if (state.livePollTimer) {
      clearInterval(state.livePollTimer);
      state.livePollTimer = null;
    }
    if (state.countdownTimer) {
      clearInterval(state.countdownTimer);
      state.countdownTimer = null;
    }
  }

  async function verifyAndPruneChannels(accessToken) {
    const checkable = state.channels
      .map((c) => String(c.id || "").trim())
      .filter((id) => /^UC[\w-]{10,}$/.test(id));
    if (!checkable.length) return [];

    const foundIds = new Set();
    const authHeader = { Authorization: `Bearer ${accessToken}` };
    for (let i = 0; i < checkable.length; i += 50) {
      const batch = checkable.slice(i, i + 50);
      const url = new URL("https://www.googleapis.com/youtube/v3/channels");
      url.searchParams.set("part", "id");
      url.searchParams.set("id", batch.join(","));
      const res = await fetchWithTimeout(url.toString(), { headers: authHeader });
      if (!res.ok) return []; // Never prune on API/network failure
      const data = await res.json();
      (Array.isArray(data.items) ? data.items : []).forEach((it) => {
        if (it && it.id) foundIds.add(String(it.id));
      });
    }

    const removed = state.channels.filter((c) => checkable.includes(c.id) && !foundIds.has(c.id));
    if (!removed.length) return [];
    const removedIds = new Set(removed.map((c) => c.id));
    state.channels = state.channels.filter((c) => !removedIds.has(c.id));
    removedIds.forEach((id) => state.googleTokens.delete(id));
    if (removedIds.has(state.activeChannelId)) {
      state.activeChannelId = state.channels[0]?.id || "";
    }
    return removed;
  }

  async function refreshChannelStatsFromToken(channelId) {
    const tokenInfo = state.googleTokens.get(channelId);
    if (!tokenInfo || tokenInfo.expiresAt <= Date.now() + 15000) {
      state.googleTokens.delete(channelId);
      renderChannels();
      return false;
    }

    state.refreshingChannelIds.add(channelId);
    renderChannels();

    const prevChannels = state.channels.map((c) => ({ ...c }));
    const prevActive = state.activeChannelId;
    try {
      const fetched = await fetchYouTubeChannelWithLikes(tokenInfo.accessToken);
      const fetchedIds = new Set(fetched.map((it) => it.id));
      fetched.forEach((item) => {
        const idx = state.channels.findIndex((c) => c.id === item.id);
        if (idx >= 0) {
          const existing = state.channels[idx];
          const mergedStats = { ...(isPlainObject(existing.videoStats) ? existing.videoStats : {}), ...(item.videoStats || {}) };
          state.channels[idx] = {
            ...existing,
            ...item,
            authStatus: "ok",
            videoStats: Object.keys(mergedStats).length ? mergedStats : undefined
          };
          delete state.channels[idx].authError;
        }
      });

      const deleted = await verifyAndPruneChannels(tokenInfo.accessToken);
      if (!fetchedIds.has(channelId) && state.channels.some((c) => c.id === channelId)) {
        const target = state.channels.find((c) => c.id === channelId);
        if (target) deleted.push(target);
        state.channels = state.channels.filter((c) => c.id !== channelId);
        state.googleTokens.delete(channelId);
        if (state.activeChannelId === channelId) state.activeChannelId = state.channels[0]?.id || "";
      }

      const msg = deleted.length
        ? `chore: prune ${deleted.length} deleted YouTube channel(s)`
        : "chore: sync YouTube channel stats and likes";
      await saveChannelsToGitHub(msg);
      if (deleted.length) {
        await purgeUploadsForChannelIds(
          deleted.map((c) => c.id),
          `chore: purge uploads for ${deleted.length} deleted channel(s)`
        ).catch(() => {});
      }
      renderAll();
      if (deleted.length) {
        toast(`Removed deleted channel(s) and cleared their data: ${deleted.map((c) => c.name || c.id).join(", ")}.`, "info");
      } else {
        toast("Channel stats and total likes updated.", "ok");
      }
      return true;
    } catch (err) {
      if (/No YouTube channel found/i.test(String(err.message || "")) || err.status === 404) {
        const gone = state.channels.find((c) => c.id === channelId);
        state.channels = state.channels.filter((c) => c.id !== channelId);
        state.googleTokens.delete(channelId);
        if (state.activeChannelId === channelId) state.activeChannelId = state.channels[0]?.id || "";
        try {
          await saveChannelsToGitHub(`chore: remove deleted YouTube channel ${gone?.name || channelId}`);
          await purgeUploadsForChannelIds(
            [channelId],
            `chore: purge uploads for deleted channel ${gone?.name || channelId}`
          ).catch(() => {});
          renderAll();
          toast(`Removed deleted channel "${gone?.name || channelId}" and cleared its data.`, "info");
          return true;
        } catch (saveErr) {
          state.channels = prevChannels;
          state.activeChannelId = prevActive;
          if (!handleSessionError(saveErr)) toast(`Could not remove deleted channel: ${saveErr.message}`, "err");
          return false;
        }
      }
      state.channels = prevChannels;
      state.activeChannelId = prevActive;
      if (err.status === 401) {
        state.googleTokens.delete(channelId);
        toast("Google access token expired. Click Reconnect to refresh.", "info");
      } else if (!handleSessionError(err)) {
        toast(`Could not refresh YouTube stats: ${err.message}`, "err");
      }
      renderChannels();
      return false;
    } finally {
      state.refreshingChannelIds.delete(channelId);
      renderChannels();
    }
  }

  /* ---------- Google OAuth Connect / Reconnect ---------- */
  function startGoogleConnect(clientIdOverride, loginHint = "") {
    if (state.connectingOAuth) return;
    const rawCid = (clientIdOverride !== undefined ? clientIdOverride : state.googleClientId || "").trim();
    if (!rawCid) {
      $("promptClientIdInput").value = "";
      openModal("oauthPromptModal");
      return;
    }
    const check = validateGoogleClientId(rawCid);
    if (!check.ok) {
      toast(check.error, "err");
      if (clientIdOverride === undefined) {
        renderSettingsModal();
        openModal("settingsModal");
      }
      return;
    }
    if (window.__GIS_FAILED__) {
      toast("Google Sign-In script failed to load. Check ad-blockers or network.", "err");
      return;
    }
    if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
      toast("Google Sign-In is still loading. Try again in a moment.", "err");
      return;
    }

    state.googleClientId = check.value;
    safeStorageSet(window.localStorage, "yt_studio_google_cid", check.value);
    renderTopbar();

    state.connectingOAuth = true;
    setConnectButtonsDisabled(true);
    const release = () => {
      state.connectingOAuth = false;
      setConnectButtonsDisabled(false);
    };

    const config = {
      client_id: check.value,
      scope: "https://www.googleapis.com/auth/youtube.readonly",
      prompt: "select_account",
      error_callback: (err) => {
        release();
        if (err && err.type === "popup_closed") {
          toast("Google sign-in was canceled.", "info");
        } else {
          toast(`Google sign-in error: ${err?.message || err?.type || "popup blocked"}`, "err");
        }
      },
      callback: async (resp) => {
        try {
          if (!resp || resp.error || !resp.access_token) {
            toast(resp?.error_description || "Google sign-in was canceled.", "info");
            return;
          }
          if (resp.scope && !String(resp.scope).includes("youtube.readonly")) {
            toast("Allow YouTube read access to load channel stats and likes.", "err");
            return;
          }

          toast("Fetching channel stats and total likes across all uploads...", "info");
          const fetched = await fetchYouTubeChannelWithLikes(resp.access_token);
          const expiresInSec = Math.max(60, Number(resp.expires_in || 3600));
          const expiresAt = Date.now() + expiresInSec * 1000;

          const prevChannels = state.channels.map((c) => ({ ...c }));
          const prevActive = state.activeChannelId;
          const newlyAdded = [];

          fetched.forEach((item) => {
            state.googleTokens.set(item.id, { accessToken: resp.access_token, expiresAt });
            const idx = state.channels.findIndex((c) => c.id === item.id);
            const refreshSecret =
              idx >= 0 && state.channels[idx].refreshTokenSecret
                ? state.channels[idx].refreshTokenSecret
                : allocateNextSlotSecret();

            const mergedStats =
              idx >= 0
                ? { ...(isPlainObject(state.channels[idx].videoStats) ? state.channels[idx].videoStats : {}), ...(item.videoStats || {}) }
                : item.videoStats;

            const record = {
              ...(idx >= 0 ? state.channels[idx] : {}),
              id: item.id,
              name: item.name,
              handle: item.handle,
              avatar: item.avatar,
              subs: item.subs,
              videos: item.videos,
              views: item.views,
              totalLikes: item.totalLikes,
              uploadsPlaylistId: item.uploadsPlaylistId,
              lastSyncedAt: item.lastSyncedAt,
              privacy: idx >= 0 ? state.channels[idx].privacy || "private" : state.repoVars.YT_PRIVACY_STATUS || "private",
              refreshTokenSecret: refreshSecret,
              connectedVia: "Gmail OAuth",
              authStatus: "ok",
              connectedAt: idx >= 0 ? state.channels[idx].connectedAt || item.lastSyncedAt : item.lastSyncedAt,
              videoStats: mergedStats && Object.keys(mergedStats).length ? mergedStats : undefined
            };
            delete record.authError;
            if (idx >= 0) {
              state.channels[idx] = record;
            } else {
              state.channels.push(record);
              newlyAdded.push(record);
            }
          });

          const deleted = await verifyAndPruneChannels(resp.access_token);

          if (!state.activeChannelId && state.channels[0]) {
            state.activeChannelId = state.channels[0].id;
          }

          try {
            const msg = deleted.length
              ? `feat: connect ${fetched[0].name} and prune ${deleted.length} deleted channel(s)`
              : `feat: connect YouTube channel ${fetched[0].name}`;
            await saveChannelsToGitHub(msg);
            renderAll();
            if (deleted.length) {
              toast(`Connected ${fetched[0].name}. Removed deleted: ${deleted.map((c) => c.name || c.id).join(", ")}.`, "ok");
            } else {
              toast(`Connected ${fetched[0].name} and saved stats.`, "ok");
            }
            if (newlyAdded.length) {
              openChannelSetupModal(newlyAdded[0].id);
            }
          } catch (saveErr) {
            state.channels = prevChannels;
            state.activeChannelId = prevActive;
            if (!handleSessionError(saveErr)) {
              toast(`Could not save channel to GitHub: ${saveErr.message}`, "err");
            }
          }
        } catch (err) {
          toast(`YouTube sync failed: ${err.message}`, "err");
        } finally {
          release();
        }
      }
    };
    if (loginHint) config.hint = loginHint;

    const client = window.google.accounts.oauth2.initTokenClient(config);
    client.requestAccessToken();
  }

  function setConnectButtonsDisabled(disabled) {
    ["addChannelBtn", "gridAddChannelTile", "emptyAddChannelBtn"].forEach((id) => {
      const el = $(id);
      if (el) el.disabled = disabled;
    });
  }

  async function dispatchChannelSyncWorkflow(pruneRevoked = false) {
    await gh(`/repos/${OWNER}/${REPO}/actions/workflows/${SYNC_WORKFLOW_FILE}/dispatches`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ref: BRANCH,
        inputs: {
          prune_revoked: String(Boolean(pruneRevoked)),
          dry_run: "false"
        }
      })
    });
    toast(
      pruneRevoked
        ? "Channel sync & deleted-channel pruning started on GitHub Actions."
        : "Channel sync started on GitHub Actions.",
      "ok"
    );
    if (state.refreshRunsTimer) clearTimeout(state.refreshRunsTimer);
    state.refreshRunsTimer = setTimeout(() => {
      state.refreshRunsTimer = null;
      refreshRunsOnly();
    }, 3000);
  }

  function openChannelSetupModal(channelId) {
    const ch = state.channels.find((c) => c.id === channelId);
    if (!ch) return;
    state.setupChannelId = ch.id;
    const refreshKey = ch.refreshTokenSecret || "YT_REFRESH_TOKEN";
    const slot = slotNumberFromSecret(refreshKey);
    const driveKey = driveSecretFromRefresh(refreshKey);
    const refreshOk = state.secretNames ? state.secretNames.has(refreshKey) : null;
    const driveSecretOk = state.secretNames ? state.secretNames.has(driveKey) : null;
    const driveReady = Boolean(driveSecretOk || ch.driveFolderId);

    $("channelSetupTitle").textContent = `Enable automation — ${ch.name || ch.id}`;
    $("channelSetupSub").textContent = `Slot #${slot} configuration for daily uploads & 4K upscaling.`;
    $("setupDriveFolderInput").value = ch.driveFolderId || "";
    $("channelSetupCliCmd").textContent = `python3 scripts/get_refresh_token.py --client-secrets client_secret.json --slot ${slot}`;

    const badgeFor = (ok, labelSet = "Set", labelMiss = "Missing") =>
      ok === true
        ? `<span class="badge badge-ok">${labelSet}</span>`
        : ok === false
        ? `<span class="badge badge-warn">${labelMiss}</span>`
        : `<span class="badge badge-neutral">Unknown</span>`;

    $("channelSetupSecrets").innerHTML = `
      <div class="secret-row">
        <code>${esc(refreshKey)}</code>
        <div class="secret-actions">
          ${badgeFor(refreshOk)}
          <button type="button" class="icon-btn" style="width:36px;min-height:36px" data-copy-setup-cmd="gh secret set ${esc(refreshKey)} -R ${OWNER}/${REPO}" aria-label="Copy command for ${esc(refreshKey)}">${ICONS.copy}</button>
        </div>
      </div>
      <div class="secret-row">
        <code>${esc(driveKey)}</code>
        <div class="secret-actions">
          ${badgeFor(ch.driveFolderId ? true : driveSecretOk, ch.driveFolderId ? "Folder saved" : "Set", "Optional / Missing")}
          <button type="button" class="icon-btn" style="width:36px;min-height:36px" data-copy-setup-cmd="gh secret set ${esc(driveKey)} -R ${OWNER}/${REPO}" aria-label="Copy command for ${esc(driveKey)}">${ICONS.copy}</button>
        </div>
      </div>`;
    $("channelSetupSecrets")
      .querySelectorAll("[data-copy-setup-cmd]")
      .forEach((btn) =>
        btn.addEventListener("click", () => copyText(btn.dataset.copySetupCmd, "CLI command copied."))
      );

    openModal("channelSetupModal");
  }

  /* ---------- Workflow Dispatch & Controls ---------- */
  async function dispatchWorkflow(opts) {
    const safeSource = resolveSourceMode(opts.source || state.repoVars.SOURCE_MODE, "auto");
    const targetWs = opts.workspaceId || state.activeChannelId;
    const isAll = targetWs === "all";
    const inputs = {
      source: safeSource,
      upscale_4k: String(opts.upscale4k !== false),
      unlimited: String(Boolean(opts.unlimited)),
      dry_run: String(Boolean(opts.dryRun)),
      force: String(Boolean(opts.force)),
      all_channels: String(isAll)
    };
    if (targetWs && !isAll) inputs.workspace_id = targetWs;
    if (opts.videoUrl) inputs.video_url = opts.videoUrl;
    if (opts.folderId) inputs.folder_id = opts.folderId;
    if (opts.title) inputs.title = opts.title;
    if (opts.privacyStatus) inputs.privacy_status = opts.privacyStatus;
    if (opts.publishAt) inputs.publish_at = opts.publishAt;

    await gh(`/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW_FILE}/dispatches`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: BRANCH, inputs })
    });
    toast(
      opts.dryRun
        ? "Test run dispatched on GitHub Actions."
        : isAll
        ? "Multi-channel upload workflow dispatched."
        : "Upload workflow dispatched.",
      "ok"
    );
    if (state.refreshRunsTimer) clearTimeout(state.refreshRunsTimer);
    state.refreshRunsTimer = setTimeout(() => {
      state.refreshRunsTimer = null;
      refreshRunsOnly();
    }, 3000);
  }

  async function rerunWorkflow(runId) {
    await gh(`/repos/${OWNER}/${REPO}/actions/runs/${encodeURIComponent(runId)}/rerun`, {
      method: "POST"
    });
    toast("Re-run triggered on GitHub Actions.", "ok");
    setTimeout(refreshRunsOnly, 2500);
  }

  async function cancelWorkflow(runId) {
    await gh(`/repos/${OWNER}/${REPO}/actions/runs/${encodeURIComponent(runId)}/cancel`, {
      method: "POST"
    });
    toast("Cancellation requested for workflow run.", "info");
    setTimeout(refreshRunsOnly, 2500);
  }

  function exportDiagnostics() {
    const { uploaded, scheduled } = splitUploads();
    const safeReport = {
      generatedAt: new Date().toISOString(),
      repository: `${OWNER}/${REPO}`,
      branch: BRANCH,
      channelsCount: state.channels.length,
      activeChannelId: state.activeChannelId,
      channels: state.channels.map((c) => ({
        id: c.id,
        name: c.name,
        handle: c.handle,
        subs: c.subs,
        videos: c.videos,
        views: c.views,
        totalLikes: c.totalLikes,
        lastSyncedAt: c.lastSyncedAt,
        refreshTokenSecret: c.refreshTokenSecret
      })),
      uploadsSummary: {
        total: getActiveUploads().length,
        uploaded: uploaded.length,
        scheduled: scheduled.length,
        upscaledOr4k: getActiveUploads().filter((u) => parseResolution(u.output_resolution)?.is4k).length
      },
      configuredSecretNames: state.secretNames ? [...state.secretNames].sort() : "unavailable",
      repoVariables: state.repoVars,
      recentRuns: state.runs.slice(0, 10).map((r) => ({
        id: r.id,
        run_number: r.run_number,
        name: r.name,
        event: r.event,
        status: r.status,
        conclusion: r.conclusion,
        created_at: r.created_at,
        duration: formatDuration(r.created_at, r.updated_at)
      }))
    };
    const blob = new Blob([JSON.stringify(safeReport, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `yt-studio-diagnostics-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast("Exported safe diagnostics JSON.", "ok");
  }

  /* ---------- Views & Modals ---------- */
  function showGate(errMsg = "") {
    stopTimers();
    $("appView").classList.add("hidden");
    $("authGate").classList.remove("hidden");
    if (errMsg) {
      $("loginErrorText").textContent = errMsg;
      $("loginError").classList.remove("hidden");
    } else {
      $("loginError").classList.add("hidden");
    }
  }

  function showApp() {
    $("authGate").classList.add("hidden");
    $("appView").classList.remove("hidden");
    startCountdownTimer();
    setupSectionObserver();
  }

  function performSignOut(gateErr = "") {
    state.sessionGen += 1;
    stopTimers();
    closeAllModals();
    state.token = "";
    state.user = null;
    state.channels = [];
    state.channelsSha = null;
    state.channelsParseFailed = false;
    state.uploads = [];
    state.runs = [];
    state.localQueueCount = null;
    state.localQueueError = "";
    state.secretNames = null;
    state.repoVars = {};
    state.settings = {};
    state.activeChannelId = "";
    state.videoTab = "all";
    state.videoSort = "newest";
    state.runFilter = "all";
    state.search = "";
    state.lastSyncedAt = null;
    state.syncError = "";
    state.googleTokens.clear();
    state.refreshingChannelIds.clear();
    state.pendingConfirmFn = null;
    $("searchInput").value = "";
    $("videoSortSelect").value = "newest";
    $("runFilterSelect").value = "all";
    updateSearchAffordances();
    $("ghTokenInput").value = "";
    $("ghTokenInput").type = "password";
    $("eyeOpenIcon").classList.remove("hidden");
    $("eyeOffIcon").classList.add("hidden");
    $("toggleTokenVisBtn").setAttribute("aria-pressed", "false");
    $("toggleTokenVisBtn").setAttribute("aria-label", "Show token");
    showSyncError("");
    $("liveRunBanner").classList.add("hidden");
    persistToken("", false);
    showGate(gateErr);
    if (!gateErr) toast("Signed out.", "info");
  }

  function getFocusableElements(container) {
    return [...container.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )].filter((el) => el.offsetParent !== null);
  }

  function openModal(id) {
    state.lastFocusedEl = document.activeElement;
    const modal = $(id);
    modal.classList.remove("hidden");
    document.body.classList.add("modal-open");
    if (state.focusTimer) clearTimeout(state.focusTimer);
    state.focusTimer = setTimeout(() => {
      const target = modal.querySelector("input:not([type=hidden]):not([disabled]), select:not([disabled]), button.btn-primary, button.btn-red, button.icon-btn");
      if (target) target.focus();
    }, 30);
  }

  function closeModal(id) {
    if (state.focusTimer) {
      clearTimeout(state.focusTimer);
      state.focusTimer = null;
    }
    $(id).classList.add("hidden");
    if (id === "confirmModal") state.pendingConfirmFn = null;
    if (!document.querySelector(".modal-backdrop:not(.hidden)")) {
      document.body.classList.remove("modal-open");
      if (state.lastFocusedEl && typeof state.lastFocusedEl.focus === "function") {
        state.lastFocusedEl.focus();
      }
      state.lastFocusedEl = null;
    }
  }

  function closeAllModals() {
    if (state.focusTimer) {
      clearTimeout(state.focusTimer);
      state.focusTimer = null;
    }
    document.querySelectorAll(".modal-backdrop").forEach((el) => el.classList.add("hidden"));
    state.pendingConfirmFn = null;
    document.body.classList.remove("modal-open");
  }

  function setupSectionObserver() {
    if (state.navObserver) state.navObserver.disconnect();
    if (!("IntersectionObserver" in window)) return;
    const navLinks = [...document.querySelectorAll(".topbar-nav .nav-link")];
    const sections = navLinks.map((l) => $(l.dataset.nav)).filter(Boolean);
    if (!sections.length) return;
    state.navObserver = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (!visible) return;
        navLinks.forEach((l) => l.classList.toggle("active", l.dataset.nav === visible.target.id));
      },
      { rootMargin: "-20% 0px -60% 0px", threshold: [0.1, 0.35, 0.6] }
    );
    sections.forEach((s) => state.navObserver.observe(s));
  }

  /* ---------- Render Functions ---------- */
  function renderTopbar() {
    if (!state.user) return;
    const login = state.user.login || "user";
    const initial = login.charAt(0).toUpperCase();
    const avatar = safeUrl(state.user.avatar_url);

    [
      ["userLoginDesktop", "userAvatarDesktop", "userInitialDesktop"],
      ["userLoginMobile", "userAvatarMobile", "userInitialMobile"]
    ].forEach(([loginId, imgId, initId]) => {
      $(loginId).textContent = `@${login}`;
      $(initId).textContent = initial;
      if (avatar) {
        $(imgId).src = avatar;
        $(imgId).classList.remove("hidden");
        $(initId).classList.add("hidden");
      } else {
        $(imgId).classList.add("hidden");
        $(initId).classList.remove("hidden");
      }
    });

    const missingCore = state.secretNames ? CORE_SECRETS.some((s) => !state.secretNames.has(s)) : false;
    const missingClientId = !state.googleClientId;
    $("setupAlertDot").classList.toggle("hidden", !(missingCore || missingClientId));
  }

  function renderSyncTimestamp() {
    const el = $("lastSyncedLabel");
    if (!el) return;
    if (!state.lastSyncedAt) {
      el.textContent = "";
      return;
    }
    el.textContent = `Last synced ${relativeTime(state.lastSyncedAt)} (${formatIst(state.lastSyncedAt)})`;
  }

  function renderLiveBanner() {
    const active = state.runs.find(isRunActive);
    const banner = $("liveRunBanner");
    if (!active) {
      banner.classList.add("hidden");
      return;
    }
    const statusLabel = String(active.status || "running").replaceAll("_", " ");
    const cap = statusLabel.charAt(0).toUpperCase() + statusLabel.slice(1);
    $("liveRunTitle").textContent = `${active.name || "Workflow"} — ${cap} (#${active.run_number || "—"})`;
    $("liveRunMeta").textContent = `Started ${relativeTime(active.created_at)} · Auto-refreshing every 15 seconds`;
    const logsUrl = safeUrl(active.html_url);
    $("liveRunLogsLink").href = logsUrl || `https://github.com/${OWNER}/${REPO}/actions`;
    banner.classList.remove("hidden");
  }

  function splitUploads() {
    const now = Date.now();
    const uploaded = [];
    const scheduled = [];
    getActiveUploads().forEach((u) => {
      const pubMs = u.publish_at ? new Date(u.publish_at).getTime() : NaN;
      if (Number.isFinite(pubMs) && pubMs > now) scheduled.push(u);
      else uploaded.push(u);
    });
    return { uploaded, scheduled };
  }

  function renderNextUploadMetric() {
    const nextInfo = getNextAutoUploadInfo();
    $("kpiNextUpload").textContent = nextInfo.shortLabel;
    $("kpiNextUploadNote").textContent = `${nextInfo.label} (${nextInfo.countdown})`;
  }

  function renderHomeMetrics() {
    const activeUploads = getActiveUploads();
    const { uploaded, scheduled } = splitUploads();
    const count4k = activeUploads.filter((u) => parseResolution(u.output_resolution)?.is4k).length;

    // 1. Videos uploaded
    $("kpiUploaded").textContent = formatNumber(uploaded.length);
    $("kpiUploadedNote").textContent =
      uploaded.length === 0
        ? count4k > 0
          ? `${count4k} scheduled in 4K`
          : "No completed uploads yet"
        : count4k > 0
        ? `${count4k} of ${activeUploads.length} total in 4K`
        : "Recorded in upload log";

    // 2. Videos scheduled
    $("kpiScheduled").textContent = formatNumber(scheduled.length);
    if (scheduled.length === 0) {
      $("kpiScheduledNote").textContent = "No future publish dates";
    } else {
      const nextSched = [...scheduled].sort(
        (a, b) => new Date(a.publish_at).getTime() - new Date(b.publish_at).getTime()
      )[0];
      $("kpiScheduledNote").textContent = `Next: ${relativeTime(nextSched.publish_at)}`;
    }

    // 3. Pending in queue
    const sourceMode = resolveSourceMode(
      state.repoVars.SOURCE_MODE || state.settings.source_mode,
      "auto"
    );
    const hasDriveSecret = state.secretNames ? state.secretNames.has("GDRIVE_FOLDER_ID") : true;
    if (sourceMode === "drive" || (sourceMode === "auto" && hasDriveSecret)) {
      $("kpiPending").textContent = "Drive";
      $("kpiPendingNote").textContent = "Managed via Google Drive folder";
    } else if (state.localQueueCount !== null) {
      $("kpiPending").textContent = formatNumber(state.localQueueCount);
      $("kpiPendingNote").textContent = "Files in local pending queue";
    } else {
      $("kpiPending").textContent = "—";
      $("kpiPendingNote").textContent = state.localQueueError || "Queue unavailable";
    }

    // 4. Connected channels
    $("kpiChannels").textContent = formatNumber(state.channels.length);
    const readyCount = state.secretNames
      ? state.channels.filter((ch) => state.secretNames.has(ch.refreshTokenSecret)).length
      : null;
    if (!state.channels.length) {
      $("kpiChannelsNote").textContent = "Add a channel via Gmail";
    } else if (readyCount !== null) {
      $("kpiChannelsNote").textContent = `${readyCount} of ${state.channels.length} ready for auto-upload`;
    } else {
      $("kpiChannelsNote").textContent = "Secret check unavailable";
    }

    // 5. Total subscribers
    const subsChannels = state.channels.filter(
      (c) => c.subs !== null && c.subs !== undefined && c.subs !== "" && Number.isFinite(Number(c.subs))
    );
    if (!subsChannels.length) {
      $("kpiSubscribers").textContent = "—";
      $("kpiSubscribersNote").textContent = state.channels.length
        ? "Reconnect channel to load subscribers"
        : "Connect a channel first";
    } else {
      const totalSubs = subsChannels.reduce((acc, c) => acc + Number(c.subs), 0);
      $("kpiSubscribers").textContent = formatNumber(totalSubs);
      $("kpiSubscribersNote").textContent =
        subsChannels.length < state.channels.length
          ? `Across ${subsChannels.length} of ${state.channels.length} synced channels`
          : `Across ${subsChannels.length} ${subsChannels.length === 1 ? "channel" : "channels"}`;
    }

    // 6. Next auto-upload (IST)
    renderNextUploadMetric();

    // 7. Last workflow run
    const latest = state.runs[0];
    if (!latest) {
      $("kpiLastRun").innerHTML = "—";
      $("kpiLastRunNote").textContent = "No workflow runs yet";
    } else {
      const outcome = String(latest.conclusion || latest.status || "unknown").toLowerCase();
      const cls =
        outcome === "success"
          ? "badge-ok"
          : outcome === "failure"
          ? "badge-danger"
          : outcome === "cancelled"
          ? "badge-neutral"
          : "badge-blue";
      const label = outcome.replaceAll("_", " ");
      const capLabel = label.charAt(0).toUpperCase() + label.slice(1);
      const dur = formatDuration(latest.created_at, latest.updated_at);
      const logUrl = safeUrl(latest.html_url);
      $("kpiLastRun").innerHTML = `<span class="badge ${cls}"><span class="badge-dot" aria-hidden="true"></span>${esc(capLabel)}</span>`;
      $("kpiLastRunNote").innerHTML = `${esc(relativeTime(latest.created_at))}${dur ? ` · ${esc(dur)}` : ""}${
        logUrl
          ? ` · <a class="text-link" style="min-height:auto" href="${esc(logUrl)}" target="_blank" rel="noopener noreferrer">Logs ${ICONS.ext}</a>`
          : ""
      }`;
    }

    renderSyncTimestamp();
    renderLiveBanner();
  }

  function renderChannels() {
    const grid = $("channelsGrid");
    $("channelCountPill").textContent = String(state.channels.length);

    if (!state.channels.length) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1">
          <div class="empty-icon">${ICONS.users}</div>
          <strong>No channels connected yet</strong>
          <p>Sign in with Gmail to load your channel avatar, subscribers, views, and total likes across all uploads.</p>
          <button type="button" class="btn btn-primary" id="emptyAddChannelBtn">${ICONS.plus}<span>Add channel</span></button>
        </div>`;
      $("emptyAddChannelBtn")?.addEventListener("click", () => startGoogleConnect());
      return;
    }

    const cards = state.channels
      .map((ch) => {
        const isActive = ch.id === state.activeChannelId;
        const avatar = safeUrl(ch.avatar);
        const ytUrl = getChannelUrl(ch);
        const secretName = ch.refreshTokenSecret || "YT_REFRESH_TOKEN";
        const secretSet = state.secretNames ? state.secretNames.has(secretName) : null;
        const liveToken = hasLiveGoogleToken(ch.id);
        const isRefreshing = state.refreshingChannelIds.has(ch.id);

        const statusBadge =
          secretSet === true
            ? `<span class="badge badge-ok">Auto-upload ready</span>`
            : secretSet === false
            ? `<button type="button" class="badge-btn" data-open-settings="1">Missing ${esc(secretName)}</button>`
            : `<span class="badge badge-neutral">Secret status unknown</span>`;

        const syncedText = ch.lastSyncedAt
          ? `Synced ${relativeTime(ch.lastSyncedAt)}`
          : ch.connectedAt
          ? `Connected ${relativeTime(ch.connectedAt)}`
          : "Never synced";

        const viewsMissingTitle = ch.views === null || ch.views === undefined ? ` title="Reconnect to load views"` : "";
        const likesMissingTitle =
          ch.totalLikes === null || ch.totalLikes === undefined ? ` title="Reconnect to load total likes"` : "";
        const subsMissingTitle = ch.subs === null || ch.subs === undefined ? ` title="Reconnect to load subscribers"` : "";
        const vidsMissingTitle = ch.videos === null || ch.videos === undefined ? ` title="Reconnect to load video count"` : "";

        const shortId = String(ch.id || "").length > 14 ? `${String(ch.id).slice(0, 10)}…` : String(ch.id || "");

        const refreshOrReconnectBtn = liveToken
          ? `<button type="button" class="btn btn-secondary btn-span-full" data-refresh-ch="${esc(ch.id)}" ${isRefreshing ? "disabled" : ""}>${
              isRefreshing ? `<span class="spinner" aria-hidden="true"></span><span>Syncing</span>` : `${ICONS.refresh}<span>Refresh stats</span>`
            }</button>`
          : `<button type="button" class="btn btn-secondary btn-span-full" data-reconnect-ch="${esc(ch.id)}">${ICONS.refresh}<span>Reconnect to refresh</span></button>`;

        return `
        <article class="glass-card channel-card ${isActive ? "is-active" : ""}">
          <div class="channel-head">
            <div class="channel-avatar">
              ${avatar ? `<img src="${esc(avatar)}" alt="${esc(ch.name)}" loading="lazy" />` : esc((ch.name || "Y").charAt(0).toUpperCase())}
            </div>
            <div class="channel-identity">
              <div class="channel-name" title="${esc(ch.name)}">${esc(ch.name)}</div>
              <span class="channel-handle">${esc(ch.handle || "YouTube channel")}</span>
            </div>
            ${isActive ? `<span class="badge badge-blue">Active</span>` : ""}
          </div>

          <div class="channel-stats-grid tabular">
            <div class="channel-stat-box"${subsMissingTitle}>
              <strong>${esc(formatNumber(ch.subs))}</strong>
              <span>Subscribers</span>
            </div>
            <div class="channel-stat-box"${vidsMissingTitle}>
              <strong>${esc(formatNumber(ch.videos))}</strong>
              <span>Videos</span>
            </div>
            <div class="channel-stat-box"${viewsMissingTitle}>
              <strong>${esc(formatCompact(ch.views))}</strong>
              <span>Views</span>
            </div>
            <div class="channel-stat-box"${likesMissingTitle}>
              <strong>${esc(formatNumber(ch.totalLikes))}</strong>
              <span>Total likes</span>
            </div>
          </div>

          <div class="channel-sync-row">
            <div class="channel-sync-meta">
              <span>${esc(syncedText)}</span>
              ${ch.id ? `<button type="button" class="channel-id-copy" data-copy-id="${esc(ch.id)}" title="Copy channel ID">${ICONS.copy}<span>${esc(shortId)}</span></button>` : ""}
            </div>
            ${statusBadge}
          </div>

          <div class="channel-actions">
            ${refreshOrReconnectBtn}
            <button type="button" class="btn btn-secondary" data-setup-ch="${esc(ch.id)}"><span>Setup</span></button>
            ${
              ytUrl
                ? `<a class="btn btn-secondary" href="${esc(ytUrl)}" target="_blank" rel="noopener noreferrer"><span>Open</span>${ICONS.ext}</a>`
                : ""
            }
            ${!isActive ? `<button type="button" class="btn btn-secondary" data-set-active="${esc(ch.id)}">Set active</button>` : ""}
            <button type="button" class="btn btn-danger ${!isActive ? "btn-span-full" : ""}" data-remove-ch="${esc(ch.id)}" data-ch-name="${esc(ch.name || "this channel")}" aria-label="Remove ${esc(ch.name || "channel")}">${ICONS.trash}<span>Remove</span></button>
          </div>
        </article>`;
      })
      .join("");

    const addTile = `
      <button type="button" class="add-channel-tile" id="gridAddChannelTile">
        ${ICONS.plus}
        <strong>Add another channel</strong>
        <span>Connect via Gmail OAuth</span>
      </button>`;

    grid.innerHTML = cards + addTile;

    $("gridAddChannelTile")?.addEventListener("click", () => startGoogleConnect());
    grid.querySelectorAll("[data-copy-id]").forEach((btn) =>
      btn.addEventListener("click", () => copyText(btn.dataset.copyId, "Channel ID copied."))
    );
    grid.querySelectorAll("[data-open-settings]").forEach((btn) =>
      btn.addEventListener("click", () => {
        renderSettingsModal();
        openModal("settingsModal");
      })
    );
    grid.querySelectorAll("[data-setup-ch]").forEach((btn) =>
      btn.addEventListener("click", () => openChannelSetupModal(btn.dataset.setupCh))
    );
    grid.querySelectorAll("[data-reconnect-ch]").forEach((btn) =>
      btn.addEventListener("click", () => startGoogleConnect())
    );
    grid.querySelectorAll("[data-refresh-ch]").forEach((btn) =>
      btn.addEventListener("click", () => refreshChannelStatsFromToken(btn.dataset.refreshCh))
    );
    grid.querySelectorAll("[data-set-active]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        grid.querySelectorAll("[data-set-active]").forEach((b) => (b.disabled = true));
        const prev = state.activeChannelId;
        state.activeChannelId = btn.dataset.setActive;
        try {
          await saveChannelsToGitHub(`chore: set active channel ${state.activeChannelId}`);
          renderChannels();
          toast("Active channel updated.", "ok");
        } catch (err) {
          state.activeChannelId = prev;
          if (!handleSessionError(err)) toast(`Could not update active channel: ${err.message}`, "err");
          renderChannels();
        }
      })
    );
    grid.querySelectorAll("[data-remove-ch]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const id = btn.dataset.removeCh;
        const name = btn.dataset.chName || "this channel";
        $("confirmTitle").textContent = "Remove channel & clear data?";
        $("confirmActionLabel").textContent = "Remove & clear";
        $("confirmText").textContent = `Remove "${name}" and delete all of its uploaded/scheduled video data from the dashboard and logs? Your encrypted GitHub Secrets will not be changed.`;
        state.pendingConfirmFn = async () => {
          const prevChannels = state.channels.map((c) => ({ ...c }));
          const prevActive = state.activeChannelId;
          state.channels = state.channels.filter((c) => c.id !== id);
          state.googleTokens.delete(id);
          if (state.activeChannelId === id) state.activeChannelId = state.channels[0]?.id || "";
          try {
            await saveChannelsToGitHub(`chore: remove channel ${name}`);
            await purgeUploadsForChannelIds(
              [id],
              `chore: purge uploads for removed channel ${name}`
            ).catch(() => {});
            renderAll();
            toast(`Removed ${name} and cleared all its data.`, "ok");
          } catch (err) {
            state.channels = prevChannels;
            state.activeChannelId = prevActive;
            if (!handleSessionError(err)) toast(`Could not remove channel: ${err.message}`, "err");
          }
        };
        openModal("confirmModal");
      })
    );
  }

  function findVideoStats(videoId) {
    if (!videoId) return null;
    for (const ch of state.channels) {
      if (isPlainObject(ch.videoStats) && isPlainObject(ch.videoStats[videoId])) {
        return ch.videoStats[videoId];
      }
    }
    return null;
  }

  function findChannelName(entry) {
    if (entry.channel_name) return entry.channel_name;
    if (entry.workspace_id) {
      const ch = state.channels.find((c) => c.id === entry.workspace_id);
      if (ch) return ch.name;
    }
    return state.channels[0]?.name || "—";
  }

  function updateSearchAffordances() {
    const hasVal = Boolean($("searchInput").value.trim());
    $("clearSearchBtn").classList.toggle("hidden", !hasVal);
    $("searchKbd").classList.toggle("hidden", hasVal);
  }

  function sortVideos(list) {
    const mode = state.videoSort;
    const copy = [...list];
    if (mode === "oldest") {
      return copy.sort((a, b) => new Date(a.uploaded_at_utc || a.publish_at || 0).getTime() - new Date(b.uploaded_at_utc || b.publish_at || 0).getTime());
    }
    if (mode === "likes") {
      return copy.sort((a, b) => {
        const la = Number(findVideoStats(a.youtube_video_id)?.likes ?? -1);
        const lb = Number(findVideoStats(b.youtube_video_id)?.likes ?? -1);
        return lb - la;
      });
    }
    if (mode === "title") {
      return copy.sort((a, b) => String(a.title || a.filename || "").localeCompare(String(b.title || b.filename || "")));
    }
    // newest (default)
    return copy.sort((a, b) => new Date(b.uploaded_at_utc || b.publish_at || 0).getTime() - new Date(a.uploaded_at_utc || a.publish_at || 0).getTime());
  }

  function renderVideos() {
    const { uploaded, scheduled } = splitUploads();
    const all = getActiveUploads();

    $("videosCountPill").textContent = String(all.length);
    $("tabCountAll").textContent = String(all.length);
    $("tabCountUploaded").textContent = String(uploaded.length);
    $("tabCountScheduled").textContent = String(scheduled.length);

    document.querySelectorAll(".seg-btn").forEach((btn) => {
      const active = btn.dataset.tab === state.videoTab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });

    const sourceList =
      state.videoTab === "uploaded"
        ? uploaded
        : state.videoTab === "scheduled"
        ? scheduled
        : all;

    const q = state.search.trim().toLowerCase();
    const filtered = q
      ? sourceList.filter((u) =>
          `${u.title || ""} ${u.filename || ""} ${findChannelName(u)} ${u.privacy_status || ""} ${u.source || ""} ${u.output_resolution || ""}`
            .toLowerCase()
            .includes(q)
        )
      : sourceList;

    const sorted = sortVideos(filtered);

    const wrap = $("videosContainer");
    if (!sorted.length) {
      wrap.innerHTML = q
        ? `
          <div class="empty-state">
            <div class="empty-icon">${ICONS.search}</div>
            <strong>No matching videos</strong>
            <p>No videos match "${esc(state.search)}". Clear your search to view all entries.</p>
            <button type="button" class="btn btn-secondary" id="clearVideoSearchBtn">Clear search</button>
          </div>`
        : `
          <div class="empty-state">
            <div class="empty-icon">${ICONS.video}</div>
            <strong>No ${state.videoTab === "all" ? "uploaded or scheduled" : state.videoTab} videos yet</strong>
            <p>Videos uploaded through GitHub Actions will appear here automatically with 4K badges, thumbnails, and likes.</p>
          </div>`;
      $("clearVideoSearchBtn")?.addEventListener("click", clearSearch);
      return;
    }

    const now = Date.now();
    wrap.innerHTML = `
      <div class="video-list">
        ${sorted
          .map((u) => {
            const vid = String(u.youtube_video_id || "").trim();
            const pubMs = u.publish_at ? new Date(u.publish_at).getTime() : NaN;
            const isScheduled = Number.isFinite(pubMs) && pubMs > now;
            const stats = findVideoStats(vid);
            const thumbUrl = safeUrl(
              stats?.thumbnail || (vid && /^[A-Za-z0-9_-]{8,15}$/.test(vid) ? `https://i.ytimg.com/vi/${vid}/mqdefault.jpg` : "")
            );
            const likesVal = stats && stats.likes !== null && stats.likes !== undefined ? formatNumber(stats.likes) : "—";
            const likesTitle = likesVal === "—" ? ` title="Sync channel via Gmail to load likes"` : "";
            const dateStr = formatIst(isScheduled ? u.publish_at : u.uploaded_at_utc);
            const watchUrl = safeUrl(u.youtube_url || (vid ? `https://www.youtube.com/watch?v=${encodeURIComponent(vid)}` : ""));
            const channelName = findChannelName(u);

            const outRes = parseResolution(u.output_resolution);
            const srcRes = parseResolution(u.source_resolution);
            const resBadge = outRes
              ? outRes.is4k && srcRes && !srcRes.is4k
                ? `<span class="badge badge-4k" title="${esc(srcRes.raw)} → ${esc(outRes.raw)}">${esc(srcRes.label)} → 4K</span>`
                : outRes.is4k
                ? `<span class="badge badge-4k" title="${esc(outRes.raw)}">4K</span>`
                : `<span class="badge badge-neutral" title="${esc(outRes.raw)}">${esc(outRes.label)}</span>`
              : "";
            const privacyBadge = u.privacy_status
              ? `<span class="badge badge-neutral">${esc(String(u.privacy_status).charAt(0).toUpperCase() + String(u.privacy_status).slice(1))}</span>`
              : "";
            const sourceBadge = u.source
              ? `<span class="badge badge-blue">${esc(String(u.source).toUpperCase())}</span>`
              : "";

            return `
            <article class="video-item">
              <div class="video-thumb">
                ${
                  thumbUrl
                    ? `<img src="${esc(thumbUrl)}" alt="" loading="lazy" data-thumb-fallback="1" />`
                    : ICONS.video
                }
                ${outRes?.is4k ? `<span class="thumb-res-badge" aria-label="4K resolution">4K</span>` : ""}
              </div>
              <div class="video-body">
                <div class="video-title-wrap">
                  <div class="video-title">${esc(u.title || u.filename || "Untitled video")}</div>
                  <div class="video-badges-row">
                    <span class="badge ${isScheduled ? "badge-blue" : "badge-ok"}">${isScheduled ? "Scheduled" : "Uploaded"}</span>
                    ${resBadge}
                    ${privacyBadge}
                    ${sourceBadge}
                  </div>
                </div>
                <div class="video-meta-grid tabular">
                  <div>
                    <div>Channel</div>
                    <strong>${esc(channelName)}</strong>
                  </div>
                  <div${likesTitle}>
                    <div>Likes</div>
                    <strong>${esc(likesVal)}</strong>
                  </div>
                  <div>
                    <div>${isScheduled ? "Scheduled for" : "Uploaded"}</div>
                    <strong>${esc(dateStr)}</strong>
                  </div>
                </div>
                <div class="video-footer">
                  ${
                    watchUrl
                      ? `<button type="button" class="icon-btn" style="width:38px;min-height:38px" data-copy-video="${esc(watchUrl)}" aria-label="Copy video URL" title="Copy YouTube link">${ICONS.copy}</button>
                         <a class="btn btn-secondary btn-sm" href="${esc(watchUrl)}" target="_blank" rel="noopener noreferrer"><span>Open</span>${ICONS.ext}</a>`
                      : ""
                  }
                </div>
              </div>
            </article>`;
          })
          .join("")}
      </div>`;

    wrap.querySelectorAll("img[data-thumb-fallback]").forEach((img) => {
      img.addEventListener("error", () => {
        const parent = img.parentElement;
        if (parent) {
          const badge = parent.querySelector(".thumb-res-badge");
          parent.innerHTML = ICONS.video + (badge ? badge.outerHTML : "");
        }
      });
    });
    wrap.querySelectorAll("[data-copy-video]").forEach((btn) =>
      btn.addEventListener("click", () => copyText(btn.dataset.copyVideo, "YouTube link copied."))
    );
  }

  function renderRuns() {
    const q = state.search.trim().toLowerCase();
    const filterMode = state.runFilter;

    let list = state.runs;
    if (filterMode === "workflow_dispatch" || filterMode === "schedule") {
      list = list.filter((r) => r.event === filterMode);
    } else if (filterMode === "failure") {
      list = list.filter((r) => String(r.conclusion || "").toLowerCase() === "failure");
    }

    const filtered = q
      ? list.filter((r) =>
          `${r.name || ""} ${r.event || ""} ${r.conclusion || r.status || ""} ${r.head_branch || ""} ${r.actor?.login || ""}`
            .toLowerCase()
            .includes(q)
        )
      : list;

    $("runsCountPill").textContent = String(state.runs.length);
    const wrap = $("runsContainer");

    if (!filtered.length) {
      wrap.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">${ICONS.activity}</div>
          <strong>${q || filterMode !== "all" ? "No matching workflow runs" : "No workflow runs recorded yet"}</strong>
          <p>${q || filterMode !== "all" ? "Adjust your filter or search to display other runs." : "Trigger a test run or wait for the daily 10:00 AM IST schedule."}</p>
        </div>`;
      return;
    }

    wrap.innerHTML = `
      <div class="runs-list">
        ${filtered
          .slice(0, 20)
          .map((r) => {
            const active = isRunActive(r);
            const rawStatus = String(r.conclusion || r.status || "queued").toLowerCase();
            const cls =
              rawStatus === "success"
                ? "badge-ok"
                : rawStatus === "failure"
                ? "badge-danger"
                : rawStatus === "cancelled"
                ? "badge-neutral"
                : "badge-blue";
            const statusText = rawStatus.replaceAll("_", " ");
            const capStatus = statusText.charAt(0).toUpperCase() + statusText.slice(1);
            const logUrl = safeUrl(r.html_url);
            const dur = formatDuration(r.created_at, active ? null : r.updated_at);
            const actor = r.actor?.login ? `@${r.actor.login}` : "";
            const eventLabel = r.event === "schedule" ? "Scheduled" : r.event === "workflow_dispatch" ? "Manual" : r.event || "Run";

            return `
            <article class="run-item ${active ? "is-running" : ""}">
              <div class="run-main">
                <div class="run-title-row">
                  <div class="run-title">${esc(r.name || "Workflow run")}</div>
                  <span class="badge ${r.event === "schedule" ? "badge-blue" : "badge-neutral"}">${esc(eventLabel)}</span>
                </div>
                <div class="run-sub tabular">
                  #${esc(r.run_number || "—")} · ${esc(r.head_branch || "main")}${actor ? ` · ${esc(actor)}` : ""}${dur ? ` · ${esc(dur)}` : ""} · ${esc(formatIst(r.created_at))}
                </div>
              </div>
              <div class="run-right">
                <span class="badge ${cls}"><span class="badge-dot" aria-hidden="true"></span>${esc(capStatus)}</span>
                <div class="run-actions">
                  ${
                    active
                      ? `<button type="button" class="btn btn-danger btn-sm" data-cancel-run="${esc(r.id)}" data-run-num="${esc(r.run_number || "")}">${ICONS.stop}<span>Cancel</span></button>`
                      : rawStatus === "failure"
                      ? `<button type="button" class="btn btn-secondary btn-sm" data-rerun-id="${esc(r.id)}">${ICONS.rotate}<span>Re-run</span></button>`
                      : ""
                  }
                  ${
                    logUrl
                      ? `<a class="btn btn-secondary btn-sm" href="${esc(logUrl)}" target="_blank" rel="noopener noreferrer"><span>Logs</span>${ICONS.ext}</a>`
                      : ""
                  }
                </div>
              </div>
            </article>`;
          })
          .join("")}
      </div>`;

    wrap.querySelectorAll("[data-rerun-id]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        try {
          await rerunWorkflow(btn.dataset.rerunId);
        } catch (err) {
          if (!handleSessionError(err)) toast(`Re-run failed: ${err.message}`, "err");
          btn.disabled = false;
        }
      })
    );

    wrap.querySelectorAll("[data-cancel-run]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const runId = btn.dataset.cancelRun;
        const num = btn.dataset.runNum;
        $("confirmTitle").textContent = "Cancel workflow run?";
        $("confirmActionLabel").textContent = "Cancel run";
        $("confirmText").textContent = `Request cancellation for workflow run${num ? ` #${num}` : ""}? Any video currently uploading may stop midway.`;
        state.pendingConfirmFn = async () => {
          try {
            await cancelWorkflow(runId);
          } catch (err) {
            if (!handleSessionError(err)) toast(`Cancel failed: ${err.message}`, "err");
          }
        };
        openModal("confirmModal");
      })
    );
  }

  function renderSettingsModal() {
    $("googleClientIdInput").value = state.googleClientId || "";

    const extraSecrets = state.channels
      .map((c) => c.refreshTokenSecret)
      .filter((s) => s && SECRET_NAME_RE.test(s) && !CORE_SECRETS.includes(s));
    const secretNames = [...new Set([...CORE_SECRETS, ...extraSecrets])];

    $("secretsList").innerHTML = secretNames
      .map((name) => {
        const known = state.secretNames !== null;
        const ok = known ? state.secretNames.has(name) : false;
        const badge = known
          ? ok
            ? `<span class="badge badge-ok">Set</span>`
            : `<span class="badge badge-warn">Missing</span>`
          : `<span class="badge badge-neutral">Unavailable</span>`;
        const cmd = SECRET_NAME_RE.test(name) ? `gh secret set ${name} -R ${OWNER}/${REPO}` : "";
        return `
        <div class="secret-row">
          <code>${esc(name)}</code>
          <div class="secret-actions">
            ${badge}
            ${
              cmd
                ? `<button type="button" class="icon-btn" style="width:36px;min-height:36px" data-copy-cmd="${esc(cmd)}" aria-label="Copy command for ${esc(name)}">${ICONS.copy}</button>`
                : ""
            }
          </div>
        </div>`;
      })
      .join("");

    $("secretsList")
      .querySelectorAll("[data-copy-cmd]")
      .forEach((btn) => btn.addEventListener("click", () => copyText(btn.dataset.copyCmd, "CLI command copied.")));

    const combined = {
      ...state.settings,
      ...state.repoVars
    };
    const displayKeys = [
      "SOURCE_MODE",
      "UPSCALE_4K",
      "UPSCALE_PRESET",
      "UPSCALE_CRF",
      "DRIVE_REPLACE_ORIGINAL",
      "TIMEZONE",
      "YT_PRIVACY_STATUS",
      "DAILY_LIMIT"
    ];
    const entries = Object.entries(state.repoVars);
    const pills = entries.length
      ? entries.map(([k, v]) => `<span class="badge badge-blue" style="font-family:var(--font-mono)">${esc(k)}=${esc(v)}</span>`)
      : [];

    if (!pills.length && Object.keys(combined).length) {
      displayKeys.forEach((k) => {
        const lower = k.toLowerCase();
        if (state.settings[lower] !== undefined) {
          pills.push(`<span class="badge badge-neutral" style="font-family:var(--font-mono)">${esc(lower)}=${esc(state.settings[lower])}</span>`);
        }
      });
    }

    $("varsWrap").innerHTML = pills.length
      ? pills.join("")
      : `<span class="field-hint">No repository variables returned (needs Variables read permission).</span>`;
  }

  function renderUploadModalOptions() {
    const sel = $("uploadWorkspaceSelect");
    if (!state.channels.length) {
      sel.innerHTML = `<option value="">Default active channel</option>`;
    } else {
      const allOpt =
        state.channels.length > 1
          ? `<option value="all">All connected channels (${state.channels.length})</option>`
          : "";
      sel.innerHTML =
        allOpt +
        state.channels
          .map(
            (ch) =>
              `<option value="${esc(ch.id)}" ${ch.id === state.activeChannelId ? "selected" : ""}>${esc(ch.name)}${
                ch.handle ? ` (${esc(ch.handle)})` : ""
              }</option>`
          )
          .join("");
    }
  }

  function updateUploadSourceFields() {
    const src = $("uploadSourceSelect").value;
    $("uploadUrlField").classList.toggle("hidden", src !== "url");
    $("uploadFolderField").classList.toggle("hidden", src !== "drive" && src !== "auto");
  }

  function updatePublishAtHint() {
    const val = $("uploadPublishAtInput").value;
    const hint = $("uploadPublishAtHint");
    if (!val) {
      hint.innerHTML = `Formatted as ISO-8601 with <code>+05:30</code> (Asia/Kolkata) timezone.`;
      return;
    }
    const iso = datetimeLocalToIstIso(val);
    hint.innerHTML = iso ? `Will send <code>${esc(iso)}</code> to GitHub Actions.` : `Enter a valid date and time.`;
  }

  function updateDispatchLabel() {
    $("dispatchBtnLabel").textContent = $("uploadDryRunCheck").checked ? "Start test run" : "Dispatch upload";
  }

  function clearSearch() {
    state.search = "";
    $("searchInput").value = "";
    updateSearchAffordances();
    renderVideos();
    renderRuns();
  }

  function renderAll() {
    renderTopbar();
    renderHomeMetrics();
    renderChannels();
    renderVideos();
    renderRuns();
  }

  /* ---------- Event Wiring ---------- */
  function bindEvents() {
    // Online / offline listeners
    window.addEventListener("online", () => {
      updateOfflineBanner();
      toast("Connection restored.", "ok");
    });
    window.addEventListener("offline", updateOfflineBanner);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && state.token && state.runs.some(isRunActive)) {
        refreshRunsOnly();
      }
    });

    // Theme toggles
    const toggleTheme = () => applyTheme(state.theme === "dark" ? "light" : "dark");
    $("gateThemeBtn").addEventListener("click", toggleTheme);
    $("themeBtn").addEventListener("click", toggleTheme);

    // Permissions accordion aria-expanded
    $("permDetails").addEventListener("toggle", () => {
      $("permSummaryBtn").setAttribute("aria-expanded", String($("permDetails").open));
    });

    // Modals close (buttons + true backdrop press)
    document.querySelectorAll("[data-close]").forEach((btn) =>
      btn.addEventListener("click", () => closeModal(btn.dataset.close))
    );
    document.querySelectorAll(".modal-backdrop").forEach((bd) => {
      bd.addEventListener("mousedown", (e) => {
        state.mouseDownBackdropId = e.target === bd ? bd.id : null;
      });
      bd.addEventListener("click", (e) => {
        if (e.target === bd && state.mouseDownBackdropId === bd.id) closeModal(bd.id);
        state.mouseDownBackdropId = null;
      });
    });

    // Global keyboard handling: Escape, /, and Modal Focus Trap
    window.addEventListener("keydown", (e) => {
      const openModalEl = document.querySelector(".modal-backdrop:not(.hidden)");
      if (e.key === "Escape") {
        if (openModalEl) closeAllModals();
        return;
      }
      if (e.key === "Tab" && openModalEl) {
        const focusables = getFocusableElements(openModalEl);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !openModalEl &&
        !$("appView").classList.contains("hidden") &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName || "")
      ) {
        e.preventDefault();
        $("searchInput").focus();
      }
    });

    // Show/hide GitHub token
    $("toggleTokenVisBtn").addEventListener("click", () => {
      const inp = $("ghTokenInput");
      const show = inp.type === "password";
      inp.type = show ? "text" : "password";
      $("eyeOpenIcon").classList.toggle("hidden", show);
      $("eyeOffIcon").classList.toggle("hidden", !show);
      $("toggleTokenVisBtn").setAttribute("aria-pressed", String(show));
      $("toggleTokenVisBtn").setAttribute("aria-label", show ? "Hide token" : "Show token");
    });

    // Sign in form
    $("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const token = $("ghTokenInput").value.trim();
      if (!token) {
        showGate("Enter your GitHub access token.");
        $("ghTokenInput").focus();
        return;
      }

      const remember = $("rememberTokenCheck").checked;
      $("loginSubmitBtn").disabled = true;
      $("loginSubmitLabel").textContent = "Signing in...";
      $("loginSpinner").classList.remove("hidden");
      $("loginError").classList.add("hidden");
      state.token = token;
      state.rememberToken = remember;

      try {
        await loadFromGitHub();
        persistToken(token, remember);
        showApp();
        renderAll();
        toast("Signed in and synced from GitHub.", "ok");
        handlePendingUrlAction();
      } catch (err) {
        state.token = "";
        persistToken("", false);
        showGate(`Sign-in failed: ${err.message}`);
      } finally {
        $("loginSubmitBtn").disabled = false;
        $("loginSubmitLabel").textContent = "Sign in";
        $("loginSpinner").classList.add("hidden");
      }
    });

    // Sign out
    $("signOutBtn").addEventListener("click", () => performSignOut());

    // Sync button & retry button
    const doFullSync = async () => {
      const ico = $("syncIcon");
      ico.classList.add("is-spinning");
      $("syncBtn").disabled = true;
      try {
        await loadFromGitHub();
        let refreshedAny = false;
        for (const ch of state.channels) {
          if (hasLiveGoogleToken(ch.id)) {
            await refreshChannelStatsFromToken(ch.id);
            refreshedAny = true;
          }
        }
        renderAll();
        const expired = state.channels.some((ch) => !hasLiveGoogleToken(ch.id));
        if (!refreshedAny && expired && state.channels.length) {
          toast("GitHub synced. Saved YouTube stats shown — reconnect a channel to refresh likes.", "info");
        } else {
          toast("Synced latest data.", "ok");
        }
      } catch (err) {
        if (!handleSessionError(err)) {
          showSyncError(`Sync failed: ${err.message}`);
          toast(`Sync failed: ${err.message}`, "err");
        }
      } finally {
        ico.classList.remove("is-spinning");
        $("syncBtn").disabled = false;
      }
    };
    $("syncBtn").addEventListener("click", doFullSync);
    $("retrySyncBtn").addEventListener("click", doFullSync);

    // Settings modal
    $("settingsBtn").addEventListener("click", () => {
      renderSettingsModal();
      openModal("settingsModal");
    });
    $("copyOriginBtn").addEventListener("click", () => copyText(ORIGIN_URL, "Authorized origin copied."));
    $("exportDiagBtn").addEventListener("click", exportDiagnostics);
    $("settingsForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const raw = $("googleClientIdInput").value.trim();
      if (raw) {
        const check = validateGoogleClientId(raw);
        if (!check.ok) {
          toast(check.error, "err");
          return;
        }
        state.googleClientId = check.value;
        safeStorageSet(window.localStorage, "yt_studio_google_cid", check.value);
      } else {
        state.googleClientId = "";
        safeStorageRemove(window.localStorage, "yt_studio_google_cid");
      }
      closeModal("settingsModal");
      renderTopbar();
      toast("Settings saved.", "ok");
    });

    // Add channel / Sync & prune / Channel Setup modal
    $("addChannelBtn").addEventListener("click", () => startGoogleConnect());
    $("syncChannelsBtn")?.addEventListener("click", () => {
      $("confirmTitle").textContent = "Sync & prune deleted channels?";
      $("confirmActionLabel").textContent = "Run sync & prune";
      $("confirmText").textContent =
        "Checks every connected YouTube channel via GitHub Actions, discovers any newly added YT_REFRESH_TOKEN secrets, and removes channels whose Gmail account or YouTube channel was deleted.";
      state.pendingConfirmFn = async () => {
        try {
          await dispatchChannelSyncWorkflow(true);
        } catch (err) {
          if (!handleSessionError(err)) toast(`Sync dispatch failed: ${err.message}`, "err");
        }
      };
      openModal("confirmModal");
    });
    $("copySetupCliBtn")?.addEventListener("click", () => {
      copyText($("channelSetupCliCmd").textContent, "CLI command copied.");
    });
    $("channelSetupSyncBtn")?.addEventListener("click", async () => {
      try {
        await dispatchChannelSyncWorkflow(false);
        closeModal("channelSetupModal");
      } catch (err) {
        if (!handleSessionError(err)) toast(`Sync dispatch failed: ${err.message}`, "err");
      }
    });
    $("channelSetupForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const ch = state.channels.find((c) => c.id === state.setupChannelId);
      if (!ch) {
        closeModal("channelSetupModal");
        return;
      }
      const prevFolder = ch.driveFolderId || "";
      const nextFolder = $("setupDriveFolderInput").value.trim();
      if (nextFolder) ch.driveFolderId = nextFolder;
      else delete ch.driveFolderId;
      try {
        await saveChannelsToGitHub(`chore: update Drive folder for ${ch.name || ch.id}`);
        renderChannels();
        closeModal("channelSetupModal");
        toast("Channel Drive folder saved.", "ok");
      } catch (err) {
        if (prevFolder) ch.driveFolderId = prevFolder;
        else delete ch.driveFolderId;
        if (!handleSessionError(err)) toast(`Could not save folder ID: ${err.message}`, "err");
      }
    });
    $("oauthPromptForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const check = validateGoogleClientId($("promptClientIdInput").value);
      if (!check.ok) {
        toast(check.error, "err");
        return;
      }
      closeModal("oauthPromptModal");
      startGoogleConnect(check.value);
    });

    // Confirm modal
    $("confirmActionBtn").addEventListener("click", async () => {
      const fn = state.pendingConfirmFn;
      if (typeof fn !== "function") {
        closeModal("confirmModal");
        return;
      }
      $("confirmActionBtn").disabled = true;
      $("confirmSpinner").classList.remove("hidden");
      try {
        await fn();
      } finally {
        $("confirmActionBtn").disabled = false;
        $("confirmSpinner").classList.add("hidden");
        state.pendingConfirmFn = null;
        closeModal("confirmModal");
      }
    });

    // Videos tabs, sort, search & clear
    document.querySelectorAll(".seg-btn").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.videoTab = btn.dataset.tab;
        renderVideos();
      })
    );
    $("videoSortSelect").addEventListener("change", (e) => {
      state.videoSort = e.target.value;
      renderVideos();
    });
    $("runFilterSelect").addEventListener("change", (e) => {
      state.runFilter = e.target.value;
      renderRuns();
    });
    $("searchInput").addEventListener("input", (e) => {
      state.search = e.target.value;
      updateSearchAffordances();
      renderVideos();
      renderRuns();
    });
    $("clearSearchBtn").addEventListener("click", clearSearch);

    // Quick Test run
    $("dryRunBtn").addEventListener("click", async () => {
      $("dryRunBtn").disabled = true;
      try {
        await dispatchWorkflow({
          workspaceId: state.activeChannelId,
          source: resolveSourceMode(state.repoVars.SOURCE_MODE, "auto"),
          upscale4k: true,
          unlimited: false,
          dryRun: true,
          force: false
        });
      } catch (err) {
        if (!handleSessionError(err)) toast(`Test run failed: ${err.message}`, "err");
      } finally {
        $("dryRunBtn").disabled = false;
      }
    });

    // Upload modal
    $("openUploadModalBtn").addEventListener("click", () => {
      renderUploadModalOptions();
      const defaultSource = resolveSourceMode(state.repoVars.SOURCE_MODE, "drive");
      $("uploadSourceSelect").value = defaultSource;
      updateUploadSourceFields();
      $("uploadVideoUrlInput").value = "";
      $("uploadFolderIdInput").value = "";
      $("uploadPublishAtInput").value = "";
      updatePublishAtHint();
      $("uploadTitleInput").value = "";
      $("uploadPrivacySelect").value = "";
      $("uploadUpscale4kCheck").checked = true;
      $("uploadUnlimitedCheck").checked = true;
      $("uploadDryRunCheck").checked = false;
      $("uploadForceCheck").checked = false;
      updateDispatchLabel();
      openModal("uploadModal");
    });
    $("uploadSourceSelect").addEventListener("change", updateUploadSourceFields);
    $("uploadPublishAtInput").addEventListener("input", updatePublishAtHint);
    document.querySelectorAll("[data-schedule-preset]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const mode = btn.dataset.schedulePreset;
        if (mode === "clear") {
          $("uploadPublishAtInput").value = "";
        } else if (mode === "plus2h") {
          const d = new Date(Date.now() + 2 * 60 * 60 * 1000);
          $("uploadPublishAtInput").value = getIstParts(d);
        } else if (mode === "tomorrow10") {
          const tmrw = new Date(Date.now() + 24 * 60 * 60 * 1000);
          const datePart = getIstParts(tmrw).slice(0, 10);
          $("uploadPublishAtInput").value = `${datePart}T10:00`;
        }
        updatePublishAtHint();
      })
    );
    $("uploadDryRunCheck").addEventListener("change", updateDispatchLabel);

    $("uploadForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const source = resolveSourceMode($("uploadSourceSelect").value, "drive");
      const videoUrl = source === "url" ? $("uploadVideoUrlInput").value.trim() : "";
      if (source === "url" && !safeUrl(videoUrl, true)) {
        toast("Enter a valid http:// or https:// video URL.", "err");
        return;
      }
      const publishRaw = $("uploadPublishAtInput").value;
      const publishAt = publishRaw ? datetimeLocalToIstIso(publishRaw) : "";
      if (publishRaw && !publishAt) {
        toast("Enter a valid schedule date and time.", "err");
        return;
      }
      const folderId = source === "drive" || source === "auto" ? $("uploadFolderIdInput").value.trim() : "";

      $("dispatchSubmitBtn").disabled = true;
      $("dispatchSpinner").classList.remove("hidden");
      try {
        await dispatchWorkflow({
          workspaceId: $("uploadWorkspaceSelect").value || state.activeChannelId,
          source,
          videoUrl,
          folderId,
          title: $("uploadTitleInput").value.trim(),
          privacyStatus: $("uploadPrivacySelect").value,
          publishAt,
          upscale4k: $("uploadUpscale4kCheck").checked,
          unlimited: $("uploadUnlimitedCheck").checked,
          dryRun: $("uploadDryRunCheck").checked,
          force: $("uploadForceCheck").checked
        });
        closeModal("uploadModal");
      } catch (err) {
        if (!handleSessionError(err)) toast(`Dispatch failed: ${err.message}`, "err");
      } finally {
        $("dispatchSubmitBtn").disabled = false;
        $("dispatchSpinner").classList.add("hidden");
      }
    });
  }

  function handlePendingUrlAction() {
    let params;
    try {
      params = new URLSearchParams(window.location.search || "");
    } catch {
      return;
    }
    const action = (params.get("action") || "").trim().toLowerCase();
    const channelId = (params.get("channel") || "").trim();
    if (!action) return;

    try {
      const cleanUrl = window.location.pathname + (window.location.hash || "");
      window.history.replaceState({}, document.title, cleanUrl);
    } catch {
      // ignore history errors
    }

    if (action === "add-channel") {
      $("channelsSection")?.scrollIntoView({ behavior: "smooth", block: "start" });
      setTimeout(() => startGoogleConnect(), 180);
    } else if (action === "sync") {
      $("channelsSection")?.scrollIntoView({ behavior: "smooth", block: "start" });
      setTimeout(() => $("syncChannelsBtn")?.click(), 180);
    } else if (action === "upload") {
      $("openUploadModalBtn")?.click();
      if (channelId) {
        const sel = $("uploadWorkspaceSelect");
        if (sel && [...sel.options].some((o) => o.value === channelId)) sel.value = channelId;
      }
    } else if (action === "remove" && channelId) {
      $("channelsSection")?.scrollIntoView({ behavior: "smooth", block: "start" });
      const targetBtn = [...document.querySelectorAll("[data-remove-ch]")].find(
        (b) => b.dataset.removeCh === channelId
      );
      if (targetBtn) setTimeout(() => targetBtn.click(), 180);
    }
  }

  /* ---------- Boot ---------- */
  async function init() {
    applyTheme(state.theme);
    updateOfflineBanner();
    $("rememberTokenCheck").checked = state.rememberToken;
    bindEvents();

    if (state.token) {
      showApp();
      renderSkeletons();
      try {
        await loadFromGitHub();
        renderAll();
        handlePendingUrlAction();
      } catch (err) {
        if (err && err.status === 401) {
          performSignOut("Your GitHub token expired or was revoked. Please sign in again.");
        } else {
          showGate(`Could not reach GitHub: ${err.message}`);
        }
      }
    } else {
      showGate();
    }
  }

  init();
})();
