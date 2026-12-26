(() => {
  "use strict";

  const OWNER = "RamX571";
  const REPO = "youtube-automation";
  const BRANCH = "main";
  const WORKFLOW_FILE = "daily-upload.yml";
  const ORIGIN_URL = "https://ramx571.github.io";

  // Default daily cron from .github/workflows/daily-upload.yml: "30 4 * * *" (04:30 UTC)
  const CRON_UTC_HOUR = 4;
  const CRON_UTC_MINUTE = 30;
  const ALLOWED_SOURCES = ["auto", "drive", "local", "url"];
  const SECRET_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

  const CORE_SECRETS = [
    "YT_CLIENT_ID",
    "YT_CLIENT_SECRET",
    "YT_REFRESH_TOKEN",
    "GDRIVE_FOLDER_ID",
    "GDRIVE_POSTED_FOLDER_ID"
  ];

  const ICONS = {
    check: `<svg viewBox="0 0 24 24" class="icon icon-sm" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>`,
    alert: `<svg viewBox="0 0 24 24" class="icon icon-sm" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
    info: `<svg viewBox="0 0 24 24" class="icon icon-sm" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
    plus: `<svg viewBox="0 0 24 24" class="icon icon-sm" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
    trash: `<svg viewBox="0 0 24 24" class="icon icon-sm" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`,
    ext: `<svg viewBox="0 0 24 24" class="icon icon-xs" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`,
    clock: `<svg viewBox="0 0 24 24" class="icon icon-sm" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>`,
    cloud: `<svg viewBox="0 0 24 24" class="icon icon-sm" aria-hidden="true"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>`,
    infinity: `<svg viewBox="0 0 24 24" class="icon icon-sm" aria-hidden="true"><path d="M18.178 8c5.096 0 5.096 8 0 8-5.095 0-7.133-8-12.739-8-4.585 0-4.585 8 0 8 5.606 0 7.644-8 12.74-8z"/></svg>`,
    bolt: `<svg viewBox="0 0 24 24" class="icon icon-sm" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
    video: `<svg viewBox="0 0 24 24" class="icon" aria-hidden="true"><rect x="2" y="5" width="14" height="14" rx="2"/><polygon points="22 8 16 12 22 16 22 8"/></svg>`,
    userPlus: `<svg viewBox="0 0 24 24" class="icon" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>`,
    copy: `<svg viewBox="0 0 24 24" class="icon icon-xs" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
    search: `<svg viewBox="0 0 24 24" class="icon" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`
  };

  const I18N = {
    en: {
      docTitle: "YT Studio — YouTube Channel & Schedule Control",
      gateSubtitle: "Sign in with GitHub to access your connected YouTube channels and upload schedule.",
      tokenLabel: "GitHub Access Token",
      createTokenLink: "Create token ↗",
      rememberTokenLabel: "Keep me signed in on this device",
      signInCta: "Sign In & Auto-Configure",
      permSummary: "Required token permissions",
      permRW: "Read & write",
      permRO: "Read-only",
      permContents: "save channels & read history",
      permActions: "view runs & trigger uploads",
      permSecrets: "check setup status (optional; separate fine-grained perms)",
      permClassicNote: "Classic tokens require repo + workflow scopes.",
      trustNote: "Token stays only in this browser. Connects directly to RamX571/youtube-automation.",
      showTokenAria: "Show token",
      hideTokenAria: "Hide token",
      switchLangAria: "Switch language",
      closeAria: "Close",
      setupAlertAria: "Configuration needed",
      userChipAria: "Signed-in GitHub user",
      filterGroupAria: "Filter videos and runs",
      syncBtn: "Sync",
      setupBtn: "Setup",
      signOutBtn: "Sign Out",
      kpiChannels: "Connected Channels",
      kpiUploads: "Total Uploads",
      kpiNextRun: "Next Auto-Upload",
      kpiLastRun: "Last Action Run",
      channelsTitle: "Connected YouTube Channels",
      channelsSub: "Sign in with Gmail to connect another YouTube channel directly to this studio.",
      addChannelBtn: "Add New Channel",
      videosTitle: "Scheduled & Uploaded Videos",
      testRunBtn: "Test Run",
      uploadNowBtn: "Upload Now",
      filterAll: "All",
      filterScheduled: "Scheduled",
      filterUploaded: "Uploaded",
      filterRuns: "Action Runs",
      searchPlaceholder: "Search videos or runs…",
      clearSearchBtn: "Clear search",
      footerNote: "OAuth tokens & Drive secrets remain encrypted inside GitHub Actions.",
      setupTitle: "OAuth & GitHub Setup",
      setupSub: "Auto-detected configuration from RamX571/youtube-automation",
      googleClientIdLabel: "Google OAuth Client ID (Public)",
      googleClientIdHint: "Never enter Client Secret here. Used when connecting Gmail YouTube channels.",
      originLabel: "Authorized JavaScript Origin",
      copyBtn: "Copy",
      copyCmdAria: "Copy GitHub CLI command",
      secretsSectionLabel: "Detected GitHub Actions Secrets",
      secretsHelperNote: "Gmail sign-in reads channel stats. Background uploads require a matching YT_REFRESH_TOKEN[_N] secret generated with scripts/get_refresh_token.py.",
      manageGhLink: "Manage ↗",
      varsSectionLabel: "Repository Variables",
      noVarsText: "No repository variables loaded.",
      closeBtn: "Close",
      saveClientIdBtn: "Save Client ID",
      uploadModalTitle: "Trigger YouTube Upload",
      uploadModalSub: "Dispatches daily-upload.yml directly on GitHub Actions",
      sourceLabel: "Video Source",
      privacyLabel: "Privacy Status",
      optDrive: "Google Drive",
      optAuto: "Auto",
      optLocal: "Repo Queue (local)",
      optUrl: "Direct Video URL",
      optDefault: "Default (Repo setting)",
      optPrivate: "Private",
      optUnlisted: "Unlisted",
      optPublic: "Public",
      videoUrlLabel: "Direct Video URL (https://)",
      titleOverrideLabel: "Title Override (Optional)",
      titleOverridePlaceholder: "Leave empty to use Drive metadata / filename",
      unlimitedToggleTitle: "Unlimited batch mode",
      unlimitedToggleSub: "Upload all pending videos without daily cap",
      dryRunToggleTitle: "Dry run (safe test)",
      dryRunToggleSub: "Validate OAuth & queue without uploading",
      cancelBtn: "Cancel",
      dispatchBtn: "Dispatch Upload",
      dispatchDryBtn: "Start Test Run",
      connectGmailTitle: "Connect Gmail / YouTube",
      connectGmailSub: "One-time public OAuth Client ID setup",
      oauthPromptPrefix: "Enter your Google OAuth ",
      oauthPromptStrong: "Web Client ID",
      oauthPromptSuffix: " once (saved in this browser). Next, the Google Gmail account picker will open so you can connect any YouTube channel.",
      continueGmailBtn: "Continue with Gmail →",
      removeChannelTitle: "Remove channel?",
      removeBtn: "Remove",
      subsLabel: "Subs",
      videosLabel: "Videos",
      privacyShort: "Privacy",
      activeBadge: "Active",
      setActiveBtn: "Use",
      readyBadge: "Auto-Upload Ready",
      needsPrefix: "Needs",
      connectedWord: "connected",
      ytChannelFallback: "YouTube Channel",
      addTileTitle: "Connect another channel",
      addTileSub: "Sign in with a different Gmail",
      emptyChannelsTitle: "No YouTube channels connected yet",
      emptyChannelsDesc: "Connect a Gmail account to display your YouTube channel, live subscriber count, and sync status.",
      emptyVideosTitle: "No videos recorded yet",
      emptyVideosDesc: "Add videos to your Google Drive pending folder or click Upload Now to start your first run.",
      emptySearchTitle: "No matching results",
      emptySearchDesc: "Try a different keyword or clear the active search filter.",
      noRunsDesc: "No GitHub Actions workflow runs recorded yet.",
      ribbonSchedule: "Daily Schedule",
      ribbonSource: "Upload Source",
      ribbonLimit: "Upload Limit",
      ribbonLogs: "Latest Logs",
      dailyWord: "Daily",
      perDayWord: "/ day",
      unlimitedText: "∞ Unlimited",
      thTitle: "Title / Workflow",
      thStatus: "Status",
      thDate: "Time",
      thMeta: "Details",
      thLink: "Link",
      scheduledStatus: "Scheduled",
      uploadedStatus: "Uploaded",
      untitledVideo: "Untitled video",
      workflowRunFallback: "Workflow Run",
      watchLink: "Watch",
      logsLink: "Logs",
      noRunsYet: "No runs yet",
      viewLogsLink: "View logs ↗",
      secretSet: "Set",
      secretMissing: "Missing",
      secretUnchecked: "Unchecked",
      autoConfiguredToast: "Auto-configured from GitHub!",
      syncedToast: "Synced latest data from GitHub.",
      signedOutToast: "Signed out securely.",
      clientIdSavedToast: "Google OAuth Client ID saved.",
      copiedToast: "Copied to clipboard.",
      copyBlockedToast: "Copy blocked by browser.",
      setActiveToast: "Active channel updated.",
      removedToast: "Channel removed.",
      testDispatchedToast: "Test run started on GitHub Actions.",
      liveDispatchedToast: "Upload dispatched to GitHub Actions!",
      enterTokenErr: "Please enter your GitHub Access Token.",
      signInFailedPrefix: "Sign-in failed:",
      sessionExpiredErr: "Your GitHub token expired or was revoked. Please sign in again.",
      secretInsteadOfIdErr: "That looks like a Client Secret (GOCSPX-…). Enter only the public Client ID ending with .apps.googleusercontent.com.",
      invalidClientIdErr: "Client ID should end with .apps.googleusercontent.com.",
      gisBlockedErr: "Google Sign-In script was blocked or failed to load. Check ad-blockers or network.",
      gisLoadingErr: "Google Sign-In is still loading. Try again in a moment.",
      gmailCanceledToast: "Gmail sign-in was canceled.",
      scopeMissingErr: "Please allow YouTube read access to connect your channel.",
      noYtChannelErr: "No YouTube channel found on this Gmail account.",
      invalidUrlErr: "Enter a valid http/https video URL.",
      corruptChannelsErr: "config/channels.json could not be parsed cleanly. Refusing to overwrite existing file.",
      conflictShaErr: "Channels were updated elsewhere on GitHub. Syncing latest copy — please try again."
    },
    hi: {
      docTitle: "YT Studio — YouTube चैनल और शेड्यूल कंट्रोल",
      gateSubtitle: "अपने कनेक्टेड YouTube चैनल और अपलोड शेड्यूल देखने के लिए GitHub से साइन इन करें।",
      tokenLabel: "GitHub Access Token",
      createTokenLink: "टोकन बनाएं ↗",
      rememberTokenLabel: "इस डिवाइस पर साइन-इन याद रखें",
      signInCta: "साइन इन करें और ऑटो-सेटअप चलाएं",
      permSummary: "टोकन के लिए ज़रूरी परमिशन",
      permRW: "रीड और राइट",
      permRO: "सिर्फ़ रीड",
      permContents: "चैनल सेव व हिस्ट्री पढ़ें",
      permActions: "रन देखें व अपलोड चलाएं",
      permSecrets: "सेटअप स्टेटस जांचें (वैकल्पिक; अलग Fine-grained परमिशन)",
      permClassicNote: "Classic टोकन में repo + workflow स्कोप ज़रूरी हैं।",
      trustNote: "टोकन सिर्फ़ इसी ब्राउज़र में रहता है। सीधा RamX571/youtube-automation से जुड़ता है।",
      showTokenAria: "टोकन दिखाएं",
      hideTokenAria: "टोकन छुपाएं",
      switchLangAria: "भाषा बदलें",
      closeAria: "बंद करें",
      setupAlertAria: "सेटअप ज़रूरी है",
      userChipAria: "साइन-इन GitHub यूज़र",
      filterGroupAria: "वीडियो और रन फ़िल्टर करें",
      syncBtn: "सिंक",
      setupBtn: "सेटअप",
      signOutBtn: "साइन आउट",
      kpiChannels: "कनेक्टेड चैनल",
      kpiUploads: "कुल अपलोड",
      kpiNextRun: "अगला ऑटो-अपलोड",
      kpiLastRun: "आखिरी एक्शन रन",
      channelsTitle: "कनेक्टेड YouTube चैनल",
      channelsSub: "Gmail से साइन इन करके नया YouTube चैनल सीधे इस स्टूडियो में जोड़ें।",
      addChannelBtn: "नया चैनल जोड़ें",
      videosTitle: "शेड्यूल्ड और अपलोड वीडियो",
      testRunBtn: "टेस्ट रन",
      uploadNowBtn: "अभी अपलोड करें",
      filterAll: "सभी",
      filterScheduled: "शेड्यूल्ड",
      filterUploaded: "अपलोड",
      filterRuns: "एक्शन रन",
      searchPlaceholder: "वीडियो या रन खोजें…",
      clearSearchBtn: "खोज हटाएं",
      footerNote: "सभी OAuth टोकन और Drive सीक्रेट GitHub Actions में सुरक्षित एन्क्रिप्टेड रहते हैं।",
      setupTitle: "OAuth और GitHub सेटअप",
      setupSub: "RamX571/youtube-automation से ऑटो-डिटेक्ट किया गया कॉन्फ़िग",
      googleClientIdLabel: "Google OAuth Client ID (पब्लिक)",
      googleClientIdHint: "Client Secret यहाँ कभी न डालें। इसका उपयोग Gmail YouTube चैनल जोड़ने में होता है।",
      originLabel: "Authorized JavaScript Origin",
      copyBtn: "कॉपी",
      copyCmdAria: "GitHub CLI कमांड कॉपी करें",
      secretsSectionLabel: "डिटेक्टेड GitHub Actions Secrets",
      secretsHelperNote: "Gmail साइन-इन चैनल स्टैट्स पढ़ता है। बैकग्राउंड अपलोड के लिए scripts/get_refresh_token.py से बना YT_REFRESH_TOKEN[_N] सीक्रेट चाहिए।",
      manageGhLink: "मैनेज करें ↗",
      varsSectionLabel: "रिपॉज़िटरी Variables",
      noVarsText: "कोई रिपॉज़िटरी वेरिएबल लोड नहीं हुआ।",
      closeBtn: "बंद करें",
      saveClientIdBtn: "Client ID सेव करें",
      uploadModalTitle: "YouTube अपलोड चलाएं",
      uploadModalSub: "GitHub Actions पर सीधे daily-upload.yml चालू करता है",
      sourceLabel: "वीडियो सोर्स",
      privacyLabel: "प्राइवेसी स्टेटस",
      optDrive: "Google Drive",
      optAuto: "ऑटो",
      optLocal: "रिपो क्यू (local)",
      optUrl: "डायरेक्ट वीडियो URL",
      optDefault: "डिफ़ॉल्ट (रिपो सेटिंग)",
      optPrivate: "प्राइवेट",
      optUnlisted: "अनलिस्टेड",
      optPublic: "पब्लिक",
      videoUrlLabel: "डायरेक्ट वीडियो URL (https://)",
      titleOverrideLabel: "टाइटल बदलें (वैकल्पिक)",
      titleOverridePlaceholder: "Drive मेटाडेटा या फ़ाइल नाम रखने के लिए खाली छोड़ें",
      unlimitedToggleTitle: "अनलिमिटेड बैच मोड",
      unlimitedToggleSub: "डेली लिमिट के बिना सभी पेंडिंग वीडियो अपलोड करें",
      dryRunToggleTitle: "ड्राई रन (सुरक्षित टेस्ट)",
      dryRunToggleSub: "बिना अपलोड किए OAuth और क्यू जांचें",
      cancelBtn: "रद्द करें",
      dispatchBtn: "अपलोड शुरू करें",
      dispatchDryBtn: "टेस्ट रन शुरू करें",
      connectGmailTitle: "Gmail / YouTube कनेक्ट करें",
      connectGmailSub: "एक बार पब्लिक OAuth Client ID सेटअप",
      oauthPromptPrefix: "अपनी पब्लिक Google OAuth ",
      oauthPromptStrong: "Web Client ID",
      oauthPromptSuffix: " एक बार डालें (यह सिर्फ़ इस ब्राउज़र में सेव होगी)। इसके बाद Gmail चुनकर कोई भी YouTube चैनल सीधे कनेक्ट करें।",
      continueGmailBtn: "Gmail के साथ आगे बढ़ें →",
      removeChannelTitle: "चैनल हटाएं?",
      removeBtn: "हटाएं",
      subsLabel: "सब्सक्राइबर",
      videosLabel: "वीडियो",
      privacyShort: "प्राइवेसी",
      activeBadge: "एक्टिव",
      setActiveBtn: "चुनें",
      readyBadge: "ऑटो-अपलोड रेडी",
      needsPrefix: "चाहिए:",
      connectedWord: "कनेक्टेड",
      ytChannelFallback: "YouTube चैनल",
      addTileTitle: "दूसरा चैनल जोड़ें",
      addTileSub: "अलग Gmail से साइन इन करें",
      emptyChannelsTitle: "अभी कोई YouTube चैनल नहीं जुड़ा है",
      emptyChannelsDesc: "अपना चैनल, लाइव सब्सक्राइबर और सिंक स्टेटस देखने के लिए Gmail अकाउंट कनेक्ट करें।",
      emptyVideosTitle: "अभी कोई वीडियो रिकॉर्ड नहीं हुआ",
      emptyVideosDesc: "Google Drive पेंडिंग फ़ोल्डर में वीडियो डालें या पहला रन शुरू करने के लिए अभी अपलोड करें दबाएं।",
      emptySearchTitle: "कोई मैचिंग रिज़ल्ट नहीं",
      emptySearchDesc: "दूसरा शब्द आज़माएं या सक्रिय खोज फ़िल्टर साफ़ करें।",
      noRunsDesc: "अभी तक कोई GitHub Actions रन रिकॉर्ड नहीं हुआ है।",
      ribbonSchedule: "डेली शेड्यूल",
      ribbonSource: "अपलोड सोर्स",
      ribbonLimit: "अपलोड लिमिट",
      ribbonLogs: "आखिरी लॉग्स",
      dailyWord: "रोज़",
      perDayWord: "/ दिन",
      unlimitedText: "∞ अनलिमिटेड",
      thTitle: "टाइटल / वर्कफ़्लो",
      thStatus: "स्टेटस",
      thDate: "समय",
      thMeta: "विवरण",
      thLink: "लिंक",
      scheduledStatus: "शेड्यूल्ड",
      uploadedStatus: "अपलोड",
      untitledVideo: "बिना नाम वाला वीडियो",
      workflowRunFallback: "वर्कफ़्लो रन",
      watchLink: "देखें",
      logsLink: "लॉग्स",
      noRunsYet: "अभी कोई रन नहीं",
      viewLogsLink: "लॉग्स देखें ↗",
      secretSet: "सेट",
      secretMissing: "बाकी",
      secretUnchecked: "अजाँचा",
      autoConfiguredToast: "GitHub से सब कुछ ऑटो-सेट हो गया!",
      syncedToast: "GitHub से नया डेटा सिंक हो गया।",
      signedOutToast: "सुरक्षित रूप से साइन आउट हो गया।",
      clientIdSavedToast: "Google OAuth Client ID सेव हो गई।",
      copiedToast: "क्लिपबोर्ड पर कॉपी हो गया।",
      copyBlockedToast: "ब्राउज़र ने कॉपी रोका।",
      setActiveToast: "एक्टिव चैनल अपडेट हो गया।",
      removedToast: "चैनल हटा दिया गया।",
      testDispatchedToast: "GitHub Actions पर टेस्ट रन शुरू हो गया।",
      liveDispatchedToast: "अपलोड GitHub Actions पर भेज दिया गया!",
      enterTokenErr: "कृपया अपना GitHub Access Token डालें।",
      signInFailedPrefix: "साइन-इन विफल:",
      sessionExpiredErr: "आपका GitHub टोकन एक्सपायर या रद्द हो गया है। दोबारा साइन इन करें।",
      secretInsteadOfIdErr: "यह Client Secret (GOCSPX-…) लग रहा है। सिर्फ़ .apps.googleusercontent.com वाली पब्लिक Client ID डालें।",
      invalidClientIdErr: "Client ID .apps.googleusercontent.com पर खत्म होनी चाहिए।",
      gisBlockedErr: "Google Sign-In स्क्रिप्ट ब्लॉक या लोड नहीं हो सकी। ऐड-ब्लॉकर या नेटवर्क जांचें।",
      gisLoadingErr: "Google Sign-In अभी लोड हो रहा है। कृपया कुछ सेकंड बाद दोबारा प्रयास करें।",
      gmailCanceledToast: "Gmail साइन-इन रद्द किया गया।",
      scopeMissingErr: "चैनल कनेक्ट करने के लिए कृपया YouTube रीड परमिशन दें।",
      noYtChannelErr: "इस Gmail अकाउंट पर कोई YouTube चैनल नहीं मिला।",
      invalidUrlErr: "सही http/https वीडियो URL डालें।",
      corruptChannelsErr: "config/channels.json सही से पढ़ा नहीं जा सका। पुराना डेटा सुरक्षित रखने के लिए ओवरराइट रोका गया।",
      conflictShaErr: "GitHub पर चैनल सूची बदल चुकी है। नया डेटा सिंक किया जा रहा है — कृपया दोबारा प्रयास करें।"
    }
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
      // ignore quota / strict private mode errors
    }
  }
  function safeStorageRemove(store, key) {
    try {
      if (store) store.removeItem(key);
    } catch {
      // ignore
    }
  }

  const savedLang = safeStorageGet(window.localStorage, "yt_studio_lang");
  const initialLocalToken = safeStorageGet(window.localStorage, "yt_studio_gh_token");
  const initialSessionToken = safeStorageGet(window.sessionStorage, "yt_studio_gh_token");

  const state = {
    lang: savedLang === "hi" ? "hi" : "en",
    token: initialSessionToken || initialLocalToken,
    rememberToken: Boolean(initialLocalToken),
    googleClientId: safeStorageGet(window.localStorage, "yt_studio_google_cid"),
    user: null,
    channels: [],
    channelsSha: null,
    channelsParseFailed: false,
    uploads: [],
    runs: [],
    secretNames: null,
    repoVars: {},
    settings: {},
    activeChannelId: "",
    filter: "all",
    search: "",
    loading: false,
    connectingOAuth: false,
    sessionGen: 0,
    countdownTimer: null,
    refreshRunsTimer: null,
    focusTimer: null,
    lastFocusedEl: null,
    mouseDownBackdropId: null,
    pendingConfirmFn: null
  };

  const $ = (id) => document.getElementById(id);
  const t = (key) => (I18N[state.lang] && I18N[state.lang][key]) || I18N.en[key] || key;
  const localeCode = () => (state.lang === "hi" ? "hi-IN" : "en-IN");

  function esc(str) {
    return String(str ?? "")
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

  function compact(val) {
    if (val === null || val === undefined || val === "") return "—";
    const num = Number(val);
    if (!Number.isFinite(num)) return "—";
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
    if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
    return num.toLocaleString(localeCode());
  }

  function relativeTime(iso) {
    if (!iso) return "—";
    const ms = new Date(iso).getTime();
    if (!Number.isFinite(ms)) return "—";
    const diffSec = Math.round((ms - Date.now()) / 1000);
    const abs = Math.abs(diffSec);
    try {
      const rtf = new Intl.RelativeTimeFormat(localeCode(), { numeric: "auto", style: "short" });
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

  function formatLocalTime(iso, tz) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    const targetTz = tz || state.repoVars.TIMEZONE || state.settings.timezone || "Asia/Kolkata";
    try {
      return d.toLocaleString(localeCode(), {
        timeZone: targetTz,
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
      });
    } catch {
      return d.toLocaleString(localeCode());
    }
  }

  function formatCronTime(tz) {
    const sample = new Date(Date.UTC(2026, 0, 1, CRON_UTC_HOUR, CRON_UTC_MINUTE, 0));
    const targetTz = tz || state.repoVars.TIMEZONE || state.settings.timezone || "Asia/Kolkata";
    try {
      const timeStr = sample.toLocaleTimeString(localeCode(), {
        timeZone: targetTz,
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
      });
      const shortTz = targetTz === "Asia/Kolkata" ? "IST" : targetTz;
      return `${timeStr} ${shortTz}`;
    } catch {
      return `${String(CRON_UTC_HOUR).padStart(2, "0")}:${String(CRON_UTC_MINUTE).padStart(2, "0")} UTC`;
    }
  }

  function localizeStatus(raw) {
    const v = String(raw || "").toLowerCase();
    if (state.lang !== "hi") return v.replaceAll("_", " ") || "—";
    const map = {
      success: "सफल",
      failure: "विफल",
      cancelled: "रद्द",
      queued: "कतार में",
      in_progress: "चल रहा है",
      completed: "पूर्ण",
      private: "प्राइवेट",
      unlisted: "अनलिस्टेड",
      public: "पब्लिक",
      drive: "Google Drive",
      local: "रिपो क्यू",
      auto: "ऑटो",
      url: "वीडियो URL",
      schedule: "शेड्यूल्ड",
      workflow_dispatch: "मैनुअल"
    };
    return map[v] || v.replaceAll("_", " ") || "—";
  }

  function toast(message, kind = "info") {
    const stack = $("toastStack");
    while (stack.children.length >= 4) {
      stack.firstElementChild.remove();
    }
    const item = document.createElement("div");
    item.className = `toast-item ${kind}`;
    const ico = kind === "ok" ? ICONS.check : kind === "err" ? ICONS.alert : ICONS.info;
    item.innerHTML = `<span class="toast-ico">${ico}</span><span class="toast-msg">${esc(message)}</span><button type="button" class="toast-close" aria-label="${esc(t("closeAria"))}">×</button>`;

    let timer = null;
    const startTimer = () => {
      timer = setTimeout(() => item.remove(), 4400);
    };
    const clearTimer = () => {
      if (timer) clearTimeout(timer);
    };
    item.addEventListener("mouseenter", clearTimer);
    item.addEventListener("mouseleave", startTimer);
    item.querySelector(".toast-close").addEventListener("click", () => {
      clearTimer();
      item.remove();
    });

    stack.appendChild(item);
    startTimer();
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast(t("copiedToast"), "ok");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        toast(t("copiedToast"), "ok");
      } catch {
        toast(t("copyBlockedToast"), "err");
      }
      ta.remove();
    }
  }

  function validateGoogleClientId(raw) {
    const val = String(raw || "").trim();
    if (!val) return { ok: false, error: t("invalidClientIdErr") };
    if (val.startsWith("GOCSPX-")) return { ok: false, error: t("secretInsteadOfIdErr") };
    if (!val.endsWith(".apps.googleusercontent.com")) return { ok: false, error: t("invalidClientIdErr") };
    return { ok: true, value: val };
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

  async function gh(path, options = {}) {
    const headers = {
      Accept: "application/vnd.github+json",
      ...(options.headers || {})
    };
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    const res = await fetch(`https://api.github.com${path}`, { ...options, headers });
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
      err.rateLimitRemaining = res.headers.get("X-RateLimit-Remaining");
      err.rateLimitReset = res.headers.get("X-RateLimit-Reset");
      throw err;
    }
    return res.status === 204 ? null : res.json();
  }

  function handleSessionError(err) {
    if (err && err.status === 401) {
      performSignOut(t("sessionExpiredErr"));
      return true;
    }
    return false;
  }

  /* ==================== LIVE COUNTDOWN ==================== */
  function computeNextCronMs() {
    const now = new Date();
    const target = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), CRON_UTC_HOUR, CRON_UTC_MINUTE, 0)
    );
    if (target.getTime() <= now.getTime()) {
      target.setUTCDate(target.getUTCDate() + 1);
    }
    return target.getTime() - now.getTime();
  }

  function updateCountdown() {
    const el = $("kpiNextRunValue");
    if (!el || $("appView").classList.contains("hidden")) return;
    const ms = computeNextCronMs();
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const h = String(Math.floor(totalSec / 3600)).padStart(2, "0");
    const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, "0");
    const s = String(totalSec % 60).padStart(2, "0");
    el.textContent = `${h}h ${m}m ${s}s`;
  }

  function startCountdown() {
    stopCountdown();
    updateCountdown();
    state.countdownTimer = setInterval(updateCountdown, 1000);
  }

  function stopCountdown() {
    if (state.countdownTimer) {
      clearInterval(state.countdownTimer);
      state.countdownTimer = null;
    }
  }

  /* ==================== AUTO-CONFIGURE FROM GITHUB ==================== */
  async function autoConfigureFromGitHub({ showSkeleton = true } = {}) {
    const gen = state.sessionGen;
    state.loading = true;
    if (showSkeleton) renderSkeletons();

    // 1. Validate GitHub Token
    const user = await gh("/user");
    if (gen !== state.sessionGen) return;
    state.user = user;

    // 2. Fetch repo resources in parallel
    const [channelsRes, uploadsRes, settingsRes, varsRes, secretsRes, runsRes] = await Promise.allSettled([
      gh(`/repos/${OWNER}/${REPO}/contents/config/channels.json`),
      gh(`/repos/${OWNER}/${REPO}/contents/state/uploaded.json`),
      gh(`/repos/${OWNER}/${REPO}/contents/config/settings.json`),
      gh(`/repos/${OWNER}/${REPO}/actions/variables?per_page=100`),
      gh(`/repos/${OWNER}/${REPO}/actions/secrets?per_page=100`),
      gh(`/repos/${OWNER}/${REPO}/actions/runs?per_page=25`)
    ]);
    if (gen !== state.sessionGen) return;

    // Channels (ONLY fall back to workspaces.json on 404; never save SHA if JSON corrupt/truncated)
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
        toast(t("corruptChannelsErr"), "err");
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
          privacy: w.youtube?.privacyStatus || "private",
          refreshTokenSecret:
            w.youtube?.refreshTokenSecret || (idx === 0 ? "YT_REFRESH_TOKEN" : `YT_REFRESH_TOKEN_${idx + 1}`),
          connectedVia: "GitHub Secrets"
        }));
        state.activeChannelId = state.channels[0]?.id || "";
      } catch {
        // leave empty cleanly
      }
    }

    // Uploads
    if (uploadsRes.status === "fulfilled" && uploadsRes.value.encoding === "base64") {
      try {
        const parsed = JSON.parse(b64DecodeUtf8(uploadsRes.value.content));
        state.uploads = isPlainObject(parsed) && Array.isArray(parsed.uploads) ? parsed.uploads.filter(isPlainObject) : [];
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

    // Secrets (key names only)
    if (secretsRes.status === "fulfilled" && Array.isArray(secretsRes.value.secrets)) {
      state.secretNames = new Set(secretsRes.value.secrets.map((s) => s.name));
    } else {
      state.secretNames = null;
    }

    // Workflow runs
    if (runsRes.status === "fulfilled" && Array.isArray(runsRes.value.workflow_runs)) {
      state.runs = runsRes.value.workflow_runs.filter(isPlainObject);
    } else {
      state.runs = [];
    }

    state.loading = false;
    showAppView();
    startCountdown();
    renderAll();
  }

  async function saveChannelsToGitHub(commitMsg) {
    if (state.channelsParseFailed) {
      throw new Error(t("corruptChannelsErr"));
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
      if (res && res.content && res.content.sha) {
        state.channelsSha = res.content.sha;
      }
    } catch (err) {
      if (err.status === 409) {
        toast(t("conflictShaErr"), "err");
        autoConfigureFromGitHub({ showSkeleton: false }).catch(() => {});
      }
      throw err;
    }
  }

  async function refreshRunsOnly() {
    const gen = state.sessionGen;
    try {
      const data = await gh(`/repos/${OWNER}/${REPO}/actions/runs?per_page=25`);
      if (gen !== state.sessionGen) return;
      state.runs = Array.isArray(data.workflow_runs) ? data.workflow_runs.filter(isPlainObject) : [];
      renderKPIs();
      renderRibbon();
      renderRecords();
    } catch (err) {
      handleSessionError(err);
    }
  }

  function resolveSourceMode(raw, fallback = "auto") {
    const clean = String(raw || "").trim().toLowerCase();
    return ALLOWED_SOURCES.includes(clean) ? clean : fallback;
  }

  async function dispatchUpload({ source, videoUrl, title, privacyStatus, unlimited, dryRun }) {
    const safeSource = resolveSourceMode(source || state.repoVars.SOURCE_MODE, "auto");
    const inputs = {
      source: safeSource,
      unlimited: String(Boolean(unlimited)),
      dry_run: String(Boolean(dryRun))
    };
    if (state.activeChannelId) inputs.workspace_id = state.activeChannelId;
    if (videoUrl) inputs.video_url = videoUrl;
    if (title) inputs.title = title;
    if (privacyStatus) inputs.privacy_status = privacyStatus;

    await gh(`/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW_FILE}/dispatches`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: BRANCH, inputs })
    });
    toast(dryRun ? t("testDispatchedToast") : t("liveDispatchedToast"), "ok");
    if (state.refreshRunsTimer) clearTimeout(state.refreshRunsTimer);
    state.refreshRunsTimer = setTimeout(() => {
      state.refreshRunsTimer = null;
      refreshRunsOnly();
    }, 3200);
  }

  /* ==================== DIRECT GMAIL -> YOUTUBE CONNECT ==================== */
  function setConnectButtonsDisabled(disabled) {
    ["addChannelBtn", "gridAddChannelTile", "emptyAddChannelBtn"].forEach((id) => {
      const el = $(id);
      if (el) el.disabled = disabled;
    });
  }

  function startGmailYouTubeConnect(clientIdOverride) {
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
        renderSetupModal();
        openModal("settingsModal");
      }
      return;
    }

    if (window.__GIS_FAILED__) {
      toast(t("gisBlockedErr"), "err");
      return;
    }
    if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
      toast(t("gisLoadingErr"), "err");
      return;
    }

    state.googleClientId = check.value;
    safeStorageSet(window.localStorage, "yt_studio_google_cid", check.value);
    renderHeader();

    state.connectingOAuth = true;
    setConnectButtonsDisabled(true);

    const releaseGuard = () => {
      state.connectingOAuth = false;
      setConnectButtonsDisabled(false);
    };

    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: check.value,
      scope: "https://www.googleapis.com/auth/youtube.readonly",
      prompt: "select_account",
      error_callback: (err) => {
        releaseGuard();
        if (err && err.type === "popup_closed") {
          toast(t("gmailCanceledToast"), "info");
        } else {
          toast(`Google Sign-In error: ${err?.message || err?.type || "popup blocked"}`, "err");
        }
      },
      callback: async (resp) => {
        try {
          if (!resp || resp.error || !resp.access_token) {
            toast(resp?.error_description || t("gmailCanceledToast"), "info");
            return;
          }
          if (resp.scope && !String(resp.scope).includes("youtube.readonly")) {
            toast(t("scopeMissingErr"), "err");
            return;
          }

          const ytRes = await fetch(
            "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true",
            { headers: { Authorization: `Bearer ${resp.access_token}` } }
          );
          if (!ytRes.ok) throw new Error(`YouTube API (${ytRes.status})`);
          const data = await ytRes.json();
          const items = Array.isArray(data.items) ? data.items : [];
          if (!items.length) {
            toast(t("noYtChannelErr"), "err");
            return;
          }

          const prevChannels = [...state.channels];
          const prevActive = state.activeChannelId;

          items.forEach((ch) => {
            const existingIdx = state.channels.findIndex((c) => c.id === ch.id);
            const assignedSecret =
              existingIdx >= 0 && state.channels[existingIdx].refreshTokenSecret
                ? state.channels[existingIdx].refreshTokenSecret
                : allocateNextSlotSecret();

            const entry = {
              id: ch.id,
              name: ch.snippet?.title || t("ytChannelFallback"),
              handle: ch.snippet?.customUrl || "",
              avatar: safeUrl(ch.snippet?.thumbnails?.medium?.url || ch.snippet?.thumbnails?.default?.url || ""),
              subs: ch.statistics?.subscriberCount ?? "0",
              videos: ch.statistics?.videoCount ?? "0",
              views: ch.statistics?.viewCount ?? "0",
              privacy: state.repoVars.YT_PRIVACY_STATUS || "private",
              refreshTokenSecret: assignedSecret,
              connectedVia: "Gmail OAuth",
              connectedAt: new Date().toISOString()
            };
            if (existingIdx >= 0) state.channels[existingIdx] = { ...state.channels[existingIdx], ...entry };
            else state.channels.push(entry);
          });

          if (!state.activeChannelId && state.channels[0]) {
            state.activeChannelId = state.channels[0].id;
          }

          try {
            await saveChannelsToGitHub(`feat: connect YouTube channel ${items[0].snippet?.title || ""}`);
            renderAll();
            toast(`Connected ${items[0].snippet?.title || t("ytChannelFallback")}!`, "ok");
          } catch (saveErr) {
            state.channels = prevChannels;
            state.activeChannelId = prevActive;
            if (!handleSessionError(saveErr)) {
              toast(`Could not save channel: ${saveErr.message}`, "err");
            }
          }
        } catch (err) {
          toast(`Could not connect channel: ${err.message}`, "err");
        } finally {
          releaseGuard();
        }
      }
    });

    client.requestAccessToken();
  }

  /* ==================== VIEW SWITCHING & MODALS ==================== */
  function showGateView(errMsg = "") {
    stopCountdown();
    $("appView").classList.add("hidden");
    $("authGate").classList.remove("hidden");
    if (errMsg) {
      $("loginErrorText").textContent = errMsg;
      $("loginError").classList.remove("hidden");
    } else {
      $("loginError").classList.add("hidden");
    }
  }

  function showAppView() {
    $("authGate").classList.add("hidden");
    $("appView").classList.remove("hidden");
  }

  function performSignOut(gateErr = "") {
    state.sessionGen += 1;
    if (state.refreshRunsTimer) {
      clearTimeout(state.refreshRunsTimer);
      state.refreshRunsTimer = null;
    }
    closeAllModals();
    state.token = "";
    state.user = null;
    state.channels = [];
    state.channelsSha = null;
    state.channelsParseFailed = false;
    state.uploads = [];
    state.runs = [];
    state.secretNames = null;
    state.repoVars = {};
    state.settings = {};
    state.activeChannelId = "";
    state.filter = "all";
    state.search = "";
    state.pendingConfirmFn = null;
    $("searchInput").value = "";
    $("ghTokenInput").value = "";
    $("ghTokenInput").type = "password";
    $("eyeOpenIcon").classList.remove("hidden");
    $("eyeOffIcon").classList.add("hidden");
    $("toggleTokenVisBtn").setAttribute("aria-pressed", "false");
    $("toggleTokenVisBtn").setAttribute("aria-label", t("showTokenAria"));
    persistToken("", false);
    showGateView(gateErr);
    if (!gateErr) toast(t("signedOutToast"), "info");
  }

  function openModal(id) {
    state.lastFocusedEl = document.activeElement;
    const modal = $(id);
    modal.classList.remove("hidden");
    document.body.classList.add("modal-open");
    if (state.focusTimer) clearTimeout(state.focusTimer);
    state.focusTimer = setTimeout(() => {
      const target = modal.querySelector("input:not([type=hidden]), select, button.btn-primary, button.close-btn");
      if (target) target.focus();
    }, 40);
  }

  function closeModal(id) {
    if (state.focusTimer) {
      clearTimeout(state.focusTimer);
      state.focusTimer = null;
    }
    $(id).classList.add("hidden");
    if (id === "confirmModal") state.pendingConfirmFn = null;
    const anyOpen = document.querySelector(".modal-backdrop:not(.hidden)");
    if (!anyOpen) {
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

  /* ==================== RENDERERS ==================== */
  function applyI18n() {
    document.documentElement.lang = state.lang;
    document.title = t("docTitle");

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.dataset.i18n;
      if (key === "trustNote") {
        el.innerHTML = esc(t(key)).replace(
          "RamX571/youtube-automation",
          "<code>RamX571/youtube-automation</code>"
        );
      } else if (key === "permClassicNote") {
        el.innerHTML = esc(t(key))
          .replace("repo", "<code>repo</code>")
          .replace("workflow", "<code>workflow</code>");
      } else if (key === "secretsHelperNote") {
        el.innerHTML = esc(t(key))
          .replace("YT_REFRESH_TOKEN[_N]", "<code>YT_REFRESH_TOKEN[_N]</code>")
          .replace("scripts/get_refresh_token.py", "<code>scripts/get_refresh_token.py</code>");
      } else {
        el.textContent = t(key);
      }
    });

    const promptDesc = $("oauthPromptDesc");
    if (promptDesc) {
      promptDesc.innerHTML = `${esc(t("oauthPromptPrefix"))}<strong>${esc(t("oauthPromptStrong"))}</strong>${esc(t("oauthPromptSuffix"))}`;
    }

    $("langLabel").textContent = state.lang === "en" ? "EN" : "हिं";
    $("gateLangBtn").querySelector("span").textContent = state.lang === "en" ? "EN / हिं" : "हिं / EN";
    $("gateLangBtn").setAttribute("aria-label", t("switchLangAria"));
    $("langBtn").setAttribute("aria-label", t("switchLangAria"));
    $("langBtn").title = t("switchLangAria");
    $("syncBtn").setAttribute("aria-label", t("syncBtn"));
    $("syncBtn").title = t("syncBtn");
    $("settingsBtn").setAttribute("aria-label", t("setupBtn"));
    $("settingsBtn").title = t("setupBtn");
    $("signOutBtn").setAttribute("aria-label", t("signOutBtn"));
    $("signOutBtn").title = t("signOutBtn");
    $("setupAlertDot").setAttribute("aria-label", t("setupAlertAria"));
    $("userChip").setAttribute("aria-label", t("userChipAria"));
    $("searchInput").placeholder = t("searchPlaceholder");
    $("searchInput").setAttribute("aria-label", t("searchPlaceholder"));
    $("uploadTitleInput").placeholder = t("titleOverridePlaceholder");
    document.querySelector(".segmented")?.setAttribute("aria-label", t("filterGroupAria"));
    document.querySelectorAll(".close-btn").forEach((btn) => btn.setAttribute("aria-label", t("closeAria")));

    const isShowing = $("ghTokenInput").type === "text";
    $("toggleTokenVisBtn").setAttribute("aria-label", isShowing ? t("hideTokenAria") : t("showTokenAria"));

    updateDispatchButtonLabel();
  }

  function updateDispatchButtonLabel() {
    const isDry = $("uploadDryRunCheck")?.checked;
    const lbl = $("dispatchBtnLabel");
    if (lbl) lbl.textContent = isDry ? t("dispatchDryBtn") : t("dispatchBtn");
  }

  function renderSkeletons() {
    $("channelsGrid").innerHTML = `
      <div class="skeleton skel-card"></div>
      <div class="skeleton skel-card"></div>
    `;
    $("recordsContainer").innerHTML = `
      <div class="skeleton skel-row"></div>
      <div class="skeleton skel-row"></div>
      <div class="skeleton skel-row"></div>
    `;
  }

  function renderHeader() {
    if (!state.user) return;
    const login = state.user.login || "user";
    $("userLogin").textContent = `@${login}`;
    $("userInitial").textContent = login.charAt(0).toUpperCase();
    const avatarUrl = safeUrl(state.user.avatar_url);
    if (avatarUrl) {
      $("userAvatar").src = avatarUrl;
      $("userAvatar").classList.remove("hidden");
      $("userInitial").classList.add("hidden");
    } else {
      $("userAvatar").classList.add("hidden");
      $("userInitial").classList.remove("hidden");
    }

    const missingCore = state.secretNames ? CORE_SECRETS.some((s) => !state.secretNames.has(s)) : false;
    const missingClientId = !state.googleClientId;
    $("setupAlertDot").classList.toggle("hidden", !(missingCore || missingClientId));
  }

  function renderKPIs() {
    const readyCount = state.channels.filter((ch) =>
      state.secretNames ? state.secretNames.has(ch.refreshTokenSecret) : false
    ).length;

    $("kpiChannelsValue").textContent = String(state.channels.length);
    $("kpiChannelsMeta").textContent = state.secretNames
      ? `${readyCount}/${state.channels.length} ${t("readyBadge")}`
      : `${state.channels.length} ${t("connectedWord")}`;

    $("kpiUploadsValue").textContent = compact(state.uploads.length);
    const defaultPriv = state.repoVars.YT_PRIVACY_STATUS || state.settings.default_privacy_status || "private";
    const dailyLim = state.repoVars.DAILY_LIMIT ?? state.settings.daily_limit ?? 0;
    const limitShort = Number(dailyLim) === 0 ? t("unlimitedText") : `${dailyLim} ${t("perDayWord")}`;
    $("kpiUploadsMeta").textContent = `${localizeStatus(defaultPriv)} • ${limitShort}`;

    updateCountdown();
    const tz = state.repoVars.TIMEZONE || state.settings.timezone || "Asia/Kolkata";
    $("kpiNextRunMeta").textContent = `${t("dailyWord")} ${formatCronTime(tz)}`;

    const latest = state.runs[0];
    if (!latest) {
      $("kpiLastRunValue").innerHTML = `<span class="badge badge-neutral">${esc(t("noRunsYet"))}</span>`;
      $("kpiLastRunMeta").textContent = "GitHub Actions";
    } else {
      const outcome = latest.conclusion || latest.status || "unknown";
      const cls =
        outcome === "success" ? "badge-ok" : outcome === "failure" ? "badge-bad" : outcome === "cancelled" ? "badge-neutral" : "badge-warn";
      $("kpiLastRunValue").innerHTML = `<span class="badge ${cls}"><span class="badge-dot"></span>${esc(localizeStatus(outcome))}</span>`;
      const logUrl = safeUrl(latest.html_url);
      $("kpiLastRunMeta").innerHTML = `${esc(relativeTime(latest.created_at))}${
        logUrl ? ` · <a class="inline-link" href="${esc(logUrl)}" target="_blank" rel="noopener noreferrer">${esc(t("viewLogsLink"))}</a>` : ""
      }`;
    }
  }

  function channelUrl(ch) {
    if (ch.id && /^UC[\w-]{10,}$/.test(ch.id)) return `https://www.youtube.com/channel/${encodeURIComponent(ch.id)}`;
    if (ch.handle && ch.handle.startsWith("@") && !ch.handle.includes("yourchannel")) {
      return `https://www.youtube.com/@${encodeURIComponent(ch.handle.slice(1))}`;
    }
    return "";
  }

  function renderChannels() {
    const grid = $("channelsGrid");
    $("channelCountPill").textContent = String(state.channels.length);

    if (!state.channels.length) {
      grid.innerHTML = `
        <div class="empty-box" style="grid-column:1/-1">
          <div class="empty-ico">${ICONS.userPlus}</div>
          <strong>${esc(t("emptyChannelsTitle"))}</strong>
          <p>${esc(t("emptyChannelsDesc"))}</p>
          <button type="button" class="btn btn-primary" id="emptyAddChannelBtn">${ICONS.plus}<span>${esc(t("addChannelBtn"))}</span></button>
        </div>`;
      $("emptyAddChannelBtn")?.addEventListener("click", () => startGmailYouTubeConnect());
      return;
    }

    const cardsHtml = state.channels
      .map((ch) => {
        const isActive = ch.id === state.activeChannelId;
        const avatar = safeUrl(ch.avatar);
        const ytLink = channelUrl(ch);
        const secName = ch.refreshTokenSecret || "YT_REFRESH_TOKEN";
        const hasSecret = state.secretNames ? state.secretNames.has(secName) : null;

        let badgeHtml;
        if (hasSecret === true) {
          badgeHtml = `<span class="badge badge-ok"><span class="badge-dot"></span>${esc(t("readyBadge"))}</span>`;
        } else if (hasSecret === false) {
          badgeHtml = `<button type="button" class="badge badge-warn badge-btn" data-open-setup="1">${ICONS.alert}<span>${esc(t("needsPrefix"))} ${esc(secName)}</span></button>`;
        } else {
          badgeHtml = `<span class="badge badge-info">${esc(ch.connectedVia || t("connectedWord"))}</span>`;
        }

        const handleLabel = ch.handle || t("ytChannelFallback");
        const handleHtml = ytLink
          ? `<a class="channel-handle" href="${esc(ytLink)}" target="_blank" rel="noopener noreferrer" title="${esc(handleLabel)}">${esc(handleLabel)} ${ICONS.ext}</a>`
          : `<span class="channel-handle">${esc(handleLabel)}</span>`;

        return `
        <article class="channel-card ${isActive ? "is-active" : ""}">
          <div class="channel-head">
            <div class="channel-avatar">
              ${avatar ? `<img src="${esc(avatar)}" alt="${esc(ch.name)}" loading="lazy" />` : esc((ch.name || "Y").charAt(0).toUpperCase())}
            </div>
            <div class="channel-id-block">
              <div class="channel-name" title="${esc(ch.name)}">${esc(ch.name)}</div>
              ${handleHtml}
            </div>
            ${isActive ? `<span class="badge badge-info">${esc(t("activeBadge"))}</span>` : ""}
          </div>

          <div class="channel-metrics tabular">
            <div class="metric-cell">
              <strong>${esc(compact(ch.subs))}</strong>
              <span>${esc(t("subsLabel"))}</span>
            </div>
            <div class="metric-cell">
              <strong>${esc(compact(ch.videos))}</strong>
              <span>${esc(t("videosLabel"))}</span>
            </div>
            <div class="metric-cell">
              <strong>${esc(localizeStatus(ch.privacy || "private"))}</strong>
              <span>${esc(t("privacyShort"))}</span>
            </div>
          </div>

          <div class="channel-foot">
            ${badgeHtml}
            <div class="channel-actions">
              ${!isActive ? `<button type="button" class="btn btn-secondary btn-xs" data-set-active="${esc(ch.id)}">${esc(t("setActiveBtn"))}</button>` : ""}
              <button type="button" class="btn-ghost-icon is-danger" data-remove-ch="${esc(ch.id)}" data-ch-name="${esc(ch.name || "")}" title="${esc(t("removeBtn"))}" aria-label="${esc(t("removeBtn"))} ${esc(ch.name || "")}">${ICONS.trash}</button>
            </div>
          </div>
        </article>`;
      })
      .join("");

    const addTileHtml = `
      <button type="button" class="channel-add-tile" id="gridAddChannelTile">
        <span class="add-circle">${ICONS.plus}</span>
        <strong>${esc(t("addTileTitle"))}</strong>
        <span>${esc(t("addTileSub"))}</span>
      </button>`;

    grid.innerHTML = cardsHtml + addTileHtml;

    $("gridAddChannelTile")?.addEventListener("click", () => startGmailYouTubeConnect());

    grid.querySelectorAll("[data-open-setup]").forEach((btn) => {
      btn.addEventListener("click", () => {
        renderSetupModal();
        openModal("settingsModal");
      });
    });

    grid.querySelectorAll("[data-set-active]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const allUseBtns = grid.querySelectorAll("[data-set-active]");
        allUseBtns.forEach((b) => (b.disabled = true));
        const prev = state.activeChannelId;
        state.activeChannelId = btn.dataset.setActive;
        try {
          await saveChannelsToGitHub(`chore: set active channel ${state.activeChannelId}`);
          renderChannels();
          toast(t("setActiveToast"), "ok");
        } catch (err) {
          state.activeChannelId = prev;
          if (!handleSessionError(err)) {
            toast(`Failed to update channel: ${err.message}`, "err");
          }
          renderChannels();
        }
      });
    });

    grid.querySelectorAll("[data-remove-ch]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.removeCh;
        const name = btn.dataset.chName || t("ytChannelFallback");
        $("confirmText").textContent =
          state.lang === "hi"
            ? `क्या आप वाकई "${name}" को YT Studio से हटाना चाहते हैं? GitHub Secrets पर कोई असर नहीं पड़ेगा।`
            : `Remove "${name}" from YT Studio? Your encrypted GitHub Secrets will remain untouched.`;
        state.pendingConfirmFn = async () => {
          const prevChannels = [...state.channels];
          const prevActive = state.activeChannelId;
          state.channels = state.channels.filter((c) => c.id !== id);
          if (state.activeChannelId === id) {
            state.activeChannelId = state.channels[0]?.id || "";
          }
          try {
            await saveChannelsToGitHub(`chore: remove channel ${name}`);
            renderKPIs();
            renderChannels();
            toast(t("removedToast"), "ok");
          } catch (err) {
            state.channels = prevChannels;
            state.activeChannelId = prevActive;
            if (!handleSessionError(err)) {
              toast(`Remove failed: ${err.message}`, "err");
            }
          }
        };
        openModal("confirmModal");
      });
    });
  }

  function renderRibbon() {
    const tz = state.repoVars.TIMEZONE || state.settings.timezone || "Asia/Kolkata";
    const timeFormatted = formatCronTime(tz);
    const limitVal = state.repoVars.DAILY_LIMIT ?? state.settings.daily_limit ?? 0;
    const limitText = Number(limitVal) === 0 ? t("unlimitedText") : `${limitVal} ${t("perDayWord")}`;
    const source = resolveSourceMode(state.repoVars.SOURCE_MODE || state.settings.source_mode, "drive");
    const latest = state.runs[0];
    const logUrl = latest ? safeUrl(latest.html_url) : "";

    $("scheduleSummary").textContent = `${tz} • ${localizeStatus(source)} • ${limitText}`;

    $("scheduleRibbon").innerHTML = `
      <div class="ribbon-cell">
        <span class="ribbon-ico">${ICONS.clock}</span>
        <div style="min-width:0">
          <div class="ribbon-label">${esc(t("ribbonSchedule"))}</div>
          <div class="ribbon-val tabular">${esc(timeFormatted)}</div>
        </div>
      </div>
      <div class="ribbon-cell">
        <span class="ribbon-ico">${ICONS.cloud}</span>
        <div style="min-width:0">
          <div class="ribbon-label">${esc(t("ribbonSource"))}</div>
          <div class="ribbon-val">${esc(localizeStatus(source))}</div>
        </div>
      </div>
      <div class="ribbon-cell">
        <span class="ribbon-ico">${ICONS.infinity}</span>
        <div style="min-width:0">
          <div class="ribbon-label">${esc(t("ribbonLimit"))}</div>
          <div class="ribbon-val">${esc(limitText)}</div>
        </div>
      </div>
      <div class="ribbon-cell">
        <span class="ribbon-ico">${ICONS.bolt}</span>
        <div style="min-width:0">
          <div class="ribbon-label">${esc(t("ribbonLogs"))}</div>
          <div class="ribbon-val">${
            logUrl
              ? `<a href="${esc(logUrl)}" target="_blank" rel="noopener noreferrer">${esc(localizeStatus(latest.conclusion || latest.status))} ↗</a>`
              : esc(t("noRunsYet"))
          }</div>
        </div>
      </div>
    `;
  }

  function renderRecords() {
    const nowMs = Date.now();
    const mappedUploads = [...state.uploads].reverse().map((u) => {
      const pubMs = u.publish_at ? new Date(u.publish_at).getTime() : NaN;
      const isScheduled = Number.isFinite(pubMs) && pubMs > nowMs;
      return {
        kind: isScheduled ? "scheduled" : "uploaded",
        title: u.title || u.filename || t("untitledVideo"),
        sub: u.channel_name || localizeStatus(u.source || "drive"),
        statusText: isScheduled ? t("scheduledStatus") : t("uploadedStatus"),
        statusCls: isScheduled ? "badge-info" : "badge-ok",
        dateIso: isScheduled ? u.publish_at : u.uploaded_at_utc,
        meta: localizeStatus(u.privacy_status || "private"),
        linkLabel: t("watchLink"),
        linkUrl: safeUrl(u.youtube_url)
      };
    });

    const mappedRuns = state.runs.map((r) => {
      const st = r.conclusion || r.status || "queued";
      const cls = st === "success" ? "badge-ok" : st === "failure" ? "badge-bad" : st === "cancelled" ? "badge-neutral" : "badge-warn";
      return {
        kind: "runs",
        title: r.name || t("workflowRunFallback"),
        sub: `${localizeStatus(r.event || "manual")} · #${r.run_number || ""}`,
        statusText: localizeStatus(st),
        statusCls: cls,
        dateIso: r.created_at,
        meta: r.head_branch || "main",
        linkLabel: t("logsLink"),
        linkUrl: safeUrl(r.html_url)
      };
    });

    const schedList = mappedUploads.filter((x) => x.kind === "scheduled");
    const upList = mappedUploads.filter((x) => x.kind === "uploaded");

    $("countAll").textContent = String(mappedUploads.length);
    $("countScheduled").textContent = String(schedList.length);
    $("countUploaded").textContent = String(upList.length);
    $("countRuns").textContent = String(mappedRuns.length);
    $("videosCountPill").textContent = String(mappedUploads.length);

    document.querySelectorAll(".seg-btn").forEach((b) => {
      const active = b.dataset.filter === state.filter;
      b.classList.toggle("active", active);
      b.setAttribute("aria-pressed", String(active));
    });

    let rows;
    if (state.filter === "scheduled") rows = schedList;
    else if (state.filter === "uploaded") rows = upList;
    else if (state.filter === "runs") rows = mappedRuns;
    else rows = mappedUploads;

    const q = state.search.trim().toLowerCase();
    const isSearching = q.length > 0;
    if (isSearching) {
      rows = rows.filter((item) => `${item.title} ${item.sub} ${item.statusText} ${item.meta}`.toLowerCase().includes(q));
    }

    const wrap = $("recordsContainer");
    if (!rows.length) {
      if (isSearching) {
        wrap.innerHTML = `
          <div class="empty-box">
            <div class="empty-ico">${ICONS.search}</div>
            <strong>${esc(t("emptySearchTitle"))}</strong>
            <p>${esc(t("emptySearchDesc"))}</p>
            <button type="button" class="btn btn-secondary btn-xs" id="clearSearchBtn">${esc(t("clearSearchBtn"))}</button>
          </div>`;
        $("clearSearchBtn")?.addEventListener("click", () => {
          state.search = "";
          $("searchInput").value = "";
          renderRecords();
          $("searchInput").focus();
        });
      } else {
        const emptyTitle = state.filter === "runs" ? t("noRunsYet") : t("emptyVideosTitle");
        const emptyDesc = state.filter === "runs" ? t("noRunsDesc") : t("emptyVideosDesc");
        wrap.innerHTML = `
          <div class="empty-box">
            <div class="empty-ico">${state.filter === "runs" ? ICONS.bolt : ICONS.video}</div>
            <strong>${esc(emptyTitle)}</strong>
            <p>${esc(emptyDesc)}</p>
          </div>`;
      }
      return;
    }

    wrap.innerHTML = `
      <div class="data-table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>${esc(t("thTitle"))}</th>
              <th>${esc(t("thStatus"))}</th>
              <th>${esc(t("thDate"))}</th>
              <th>${esc(t("thMeta"))}</th>
              <th class="col-right">${esc(t("thLink"))}</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map(
                (r) => `
              <tr>
                <td class="cell-title">
                  <span class="cell-primary">${esc(r.title)}</span>
                  <span class="cell-sub">${esc(r.sub)}</span>
                </td>
                <td data-label="${esc(t("thStatus"))}">
                  <span class="badge ${r.statusCls}"><span class="badge-dot"></span>${esc(r.statusText)}</span>
                </td>
                <td data-label="${esc(t("thDate"))}" class="tabular">
                  <div class="cell-stack">
                    <span class="cell-primary" style="font-size:0.81rem">${esc(formatLocalTime(r.dateIso))}</span>
                    <span class="cell-sub">${esc(relativeTime(r.dateIso))}</span>
                  </div>
                </td>
                <td data-label="${esc(t("thMeta"))}">
                  <span class="badge badge-neutral">${esc(r.meta)}</span>
                </td>
                <td data-label="${esc(t("thLink"))}" class="col-right">
                  ${
                    r.linkUrl
                      ? `<a class="row-link" href="${esc(r.linkUrl)}" target="_blank" rel="noopener noreferrer">${esc(r.linkLabel)} ${ICONS.ext}</a>`
                      : "—"
                  }
                </td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>`;
  }

  function renderSetupModal() {
    $("googleClientIdInput").value = state.googleClientId || "";

    const extraSecrets = state.channels
      .map((c) => c.refreshTokenSecret)
      .filter((s) => s && SECRET_NAME_RE.test(s) && !CORE_SECRETS.includes(s));
    const allSecretNames = [...new Set([...CORE_SECRETS, ...extraSecrets])];

    $("secretsList").innerHTML = allSecretNames
      .map((name) => {
        const known = state.secretNames !== null;
        const ok = known ? state.secretNames.has(name) : false;
        const badge = known
          ? ok
            ? `<span class="badge badge-ok"><span class="badge-dot"></span>${esc(t("secretSet"))}</span>`
            : `<span class="badge badge-warn">${esc(t("secretMissing"))}</span>`
          : `<span class="badge badge-neutral">${esc(t("secretUnchecked"))}</span>`;
        const safeCmd = SECRET_NAME_RE.test(name) ? `gh secret set ${name} -R ${OWNER}/${REPO}` : "";
        return `
        <div class="secret-item">
          <code>${esc(name)}</code>
          <div style="display:flex;align-items:center;gap:6px">
            ${badge}
            ${
              safeCmd
                ? `<button type="button" class="btn-ghost-icon" data-copy-cmd="${esc(safeCmd)}" title="${esc(t("copyCmdAria"))}" aria-label="${esc(t("copyCmdAria"))}">${ICONS.copy}</button>`
                : ""
            }
          </div>
        </div>`;
      })
      .join("");

    $("secretsList")
      .querySelectorAll("[data-copy-cmd]")
      .forEach((btn) => {
        btn.addEventListener("click", () => copyText(btn.dataset.copyCmd));
      });

    const varEntries = Object.entries(state.repoVars);
    $("varsWrap").innerHTML = varEntries.length
      ? varEntries
          .map(([k, v]) => `<span class="badge badge-neutral" style="font-family:var(--mono)">${esc(k)}=${esc(v)}</span>`)
          .join("")
      : `<span class="field-hint">${esc(t("noVarsText"))}</span>`;
  }

  function renderAll() {
    applyI18n();
    renderHeader();
    renderKPIs();
    renderChannels();
    renderRibbon();
    renderRecords();
  }

  /* ==================== EVENT WIRING ==================== */
  function bindEvents() {
    // Sync aria-expanded on permissions accordion
    $("permDetails").addEventListener("toggle", () => {
      $("permSummaryBtn").setAttribute("aria-expanded", String($("permDetails").open));
    });

    // Close modals by button or real backdrop mousedown+click
    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll(".modal-backdrop").forEach((bd) => {
      bd.addEventListener("mousedown", (e) => {
        state.mouseDownBackdropId = e.target === bd ? bd.id : null;
      });
      bd.addEventListener("click", (e) => {
        if (e.target === bd && state.mouseDownBackdropId === bd.id) {
          closeModal(bd.id);
        }
        state.mouseDownBackdropId = null;
      });
    });

    // Global keyboard shortcuts
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeAllModals();
        return;
      }
      const anyModalOpen = Boolean(document.querySelector(".modal-backdrop:not(.hidden)"));
      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !anyModalOpen &&
        !$("appView").classList.contains("hidden") &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName || "")
      ) {
        e.preventDefault();
        $("searchInput").focus();
      }
    });

    // Language toggle
    const toggleLang = () => {
      state.lang = state.lang === "en" ? "hi" : "en";
      safeStorageSet(window.localStorage, "yt_studio_lang", state.lang);
      renderAll();
      if (!$("settingsModal").classList.contains("hidden")) renderSetupModal();
    };
    $("langBtn").addEventListener("click", toggleLang);
    $("gateLangBtn").addEventListener("click", toggleLang);

    // Show/Hide PAT toggle
    $("toggleTokenVisBtn").addEventListener("click", () => {
      const inp = $("ghTokenInput");
      const show = inp.type === "password";
      inp.type = show ? "text" : "password";
      $("eyeOpenIcon").classList.toggle("hidden", show);
      $("eyeOffIcon").classList.toggle("hidden", !show);
      $("toggleTokenVisBtn").setAttribute("aria-pressed", String(show));
      $("toggleTokenVisBtn").setAttribute("aria-label", show ? t("hideTokenAria") : t("showTokenAria"));
    });

    // Gate Login Form
    $("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const token = $("ghTokenInput").value.trim();
      if (!token) {
        showGateView(t("enterTokenErr"));
        return;
      }

      const remember = $("rememberTokenCheck").checked;
      const btn = $("loginSubmitBtn");
      btn.disabled = true;
      $("loginSpinner").classList.remove("hidden");
      $("loginError").classList.add("hidden");
      state.token = token;
      state.rememberToken = remember;

      try {
        await autoConfigureFromGitHub({ showSkeleton: true });
        persistToken(token, remember);
        toast(t("autoConfiguredToast"), "ok");
      } catch (err) {
        state.token = "";
        persistToken("", false);
        showGateView(`${t("signInFailedPrefix")} ${err.message}`);
      } finally {
        btn.disabled = false;
        $("loginSpinner").classList.add("hidden");
      }
    });

    // Sign out
    $("signOutBtn").addEventListener("click", () => performSignOut());

    // Sync (keep current data visible while spinning icon)
    $("syncBtn").addEventListener("click", async () => {
      const ico = $("syncIcon");
      ico.classList.add("spin");
      $("syncBtn").disabled = true;
      try {
        await autoConfigureFromGitHub({ showSkeleton: false });
        toast(t("syncedToast"), "ok");
      } catch (err) {
        if (!handleSessionError(err)) {
          toast(`Sync failed: ${err.message}`, "err");
        }
      } finally {
        ico.classList.remove("spin");
        $("syncBtn").disabled = false;
      }
    });

    // Setup modal
    $("settingsBtn").addEventListener("click", () => {
      renderSetupModal();
      openModal("settingsModal");
    });
    $("copyOriginBtn").addEventListener("click", () => copyText(ORIGIN_URL));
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
      renderHeader();
      toast(t("clientIdSavedToast"), "ok");
    });

    // Channel connect
    $("addChannelBtn").addEventListener("click", () => startGmailYouTubeConnect());
    $("oauthPromptForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const raw = $("promptClientIdInput").value.trim();
      const check = validateGoogleClientId(raw);
      if (!check.ok) {
        toast(check.error, "err");
        return;
      }
      closeModal("oauthPromptModal");
      startGmailYouTubeConnect(check.value);
    });

    // Confirm modal execute (keep open with spinner until request completes)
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

    // Segmented filters & search
    document.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.filter = btn.dataset.filter;
        renderRecords();
      });
    });
    $("searchInput").addEventListener("input", (e) => {
      state.search = e.target.value;
      renderRecords();
    });

    // Quick Test Run
    $("dryRunBtn").addEventListener("click", async () => {
      $("dryRunBtn").disabled = true;
      try {
        await dispatchUpload({
          source: resolveSourceMode(state.repoVars.SOURCE_MODE, "auto"),
          unlimited: false,
          dryRun: true
        });
      } catch (err) {
        if (!handleSessionError(err)) {
          toast(`Test run failed: ${err.message}`, "err");
        }
      } finally {
        $("dryRunBtn").disabled = false;
      }
    });

    // Upload modal (cleanly reset transient fields each open)
    $("openUploadModalBtn").addEventListener("click", () => {
      const defaultSource = resolveSourceMode(state.repoVars.SOURCE_MODE, "drive");
      $("uploadSourceSelect").value = defaultSource;
      $("uploadVideoUrlInput").value = "";
      $("uploadTitleInput").value = "";
      $("uploadPrivacySelect").value = "";
      $("uploadUrlField").classList.toggle("hidden", defaultSource !== "url");
      $("uploadDryRunCheck").checked = false;
      $("uploadUnlimitedCheck").checked = true;
      updateDispatchButtonLabel();
      openModal("uploadModal");
    });
    $("uploadSourceSelect").addEventListener("change", (e) => {
      $("uploadUrlField").classList.toggle("hidden", e.target.value !== "url");
    });
    $("uploadDryRunCheck").addEventListener("change", updateDispatchButtonLabel);

    $("uploadForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const source = resolveSourceMode($("uploadSourceSelect").value, "drive");
      const videoUrl = source === "url" ? $("uploadVideoUrlInput").value.trim() : "";
      if (source === "url" && !safeUrl(videoUrl, true)) {
        toast(t("invalidUrlErr"), "err");
        return;
      }
      const btn = $("dispatchSubmitBtn");
      btn.disabled = true;
      $("dispatchSpinner").classList.remove("hidden");
      try {
        await dispatchUpload({
          source,
          videoUrl,
          title: $("uploadTitleInput").value.trim(),
          privacyStatus: $("uploadPrivacySelect").value,
          unlimited: $("uploadUnlimitedCheck").checked,
          dryRun: $("uploadDryRunCheck").checked
        });
        closeModal("uploadModal");
      } catch (err) {
        if (!handleSessionError(err)) {
          toast(`Dispatch failed: ${err.message}`, "err");
        }
      } finally {
        btn.disabled = false;
        $("dispatchSpinner").classList.add("hidden");
      }
    });
  }

  /* ==================== BOOT ==================== */
  async function init() {
    $("rememberTokenCheck").checked = state.rememberToken;
    bindEvents();
    applyI18n();
    if (state.token) {
      showAppView();
      try {
        await autoConfigureFromGitHub({ showSkeleton: true });
      } catch (err) {
        if (err && err.status === 401) {
          performSignOut(t("sessionExpiredErr"));
        } else {
          showGateView(`${t("signInFailedPrefix")} ${err.message}`);
        }
      }
    } else {
      showGateView();
    }
  }

  init();
})();
