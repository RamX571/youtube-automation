import { num, date, list, byTime, statusOf, safeLink, display } from "./ui.js";

export const site = {
  platform: "youtube",
  title: "Automation Studio",
  noun: "Channels",
  audience: "Subscribers",
  completed: "Uploaded",
  files: { channels: "channels", workspaces: "workspaces", settings: "settings", uploaded: "uploaded" },
  valid: {
    channels: (d) => Array.isArray(d.channels),
    workspaces: (d) => Array.isArray(d.workspaces),
    settings: (d) => typeof d === "object" && !Array.isArray(d),
    uploaded: (d) => Array.isArray(d.uploads),
  },
  workflows: [
    ["Daily upload", "daily-upload.yml", "upload"],
    ["Channel sync & prune", "sync-channels.yml", "sync"],
    ["Dashboard deployment", "deploy-pages.yml", "deploy"],
  ],
};
function workflowTimes(schedule) {
  // The workflow uses UTC. Only render daily fixed-time crons from the public configuration.
  const m = /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(schedule?.cron);
  if (!schedule?.enabled || !m || +m[1] > 59 || +m[2] > 23) return [];
  const next = new Date();
  next.setUTCHours(+m[2], +m[1], 0, 0);
  if (+next <= Date.now()) next.setUTCDate(next.getUTCDate() + 1);
  return Array.from({ length: 7 }, (_, i) => ({
    time: +next + i * 86400000,
    title: "Daily upload workflow",
    name: "GitHub Actions",
    workflow: true,
  }));
}
export function model({ channels, workspaces, settings, uploaded }) {
  const ws = list(workspaces?.workspaces);
  const active = ws.find((w) => w.id === workspaces?.activeWorkspaceId) || ws.find((w) => w.active);
  const runs = workflowTimes(active?.schedule);
  const entries = channels
    ? list(channels.channels)
    : ws
        .filter((w) => w.youtube?.channelId)
        .map((w) => ({
          id: w.youtube.channelId,
          name: w.youtube.channelName,
          handle: w.youtube.channelHandle,
          avatar: w.youtube.avatar,
        }));
  const activeChannelIds = new Set(entries.map((c) => c.id));
  const rawVideos = list(uploaded?.uploads).map((v) => {
    const id = String(v.youtube_video_id || "");
    const published = date(v.publish_at);
    const recorded = date(v.uploaded_at_utc);
    const status = statusOf(v, published, recorded || id ? "Uploaded" : "Unknown");
    const format = String(v.video_type || "").toLowerCase();
    const short =
      ["short", "shorts"].includes(format) ||
      (!format && /(?:#shorts?\b|\bshorts?[_.])/i.test([v.title, v.filename].join(" ")));
    const resolution = String(v.output_resolution || "");
    // Older upload records may reference a workspace instead of its channel.
    const mapped = ws.find((w) => w.id === v.workspace_id)?.youtube?.channelId;
    const channel = entries.find((c) => c.id === v.workspace_id) || entries.find((c) => c.id === mapped);
    return {
      id,
      key: channel?.id || v.workspace_id,
      name: v.channel_name || channel?.name || "—",
      title: v.title || v.filename || id || "Untitled",
      time: published || recorded,
      recorded,
      published,
      status,
      type: short ? "Short" : ["long", "video"].includes(format) ? "Long" : "—",
      privacy: v.privacy_status,
      source: v.source,
      filename: v.filename,
      resolution,
      uhd: Math.max(...resolution.split(/[x×]/i).map(Number)) >= 3800,
      url: /^[\w-]{11}$/.test(id)
        ? "https://www.youtube.com/watch?v=" + id
        : safeLink(v.youtube_url, "youtube.com") || safeLink(v.youtube_url, "youtu.be"),
    };
  });
  // When channels.json is loaded, never show leftover data from deleted channels.
  const videos = channels ? rawVideos.filter((v) => v.key && activeChannelIds.has(v.key)) : rawVideos;
  const count = (key, status) =>
    uploaded ? videos.filter((v) => (key == null || key === v.key) && v.status === status).length : null;
  const usedSlots = new Set();
  for (const c of entries) {
    const s = String(c.refreshTokenSecret || "");
    if (s === "YT_REFRESH_TOKEN") usedSlots.add(1);
    const m = /^YT_REFRESH_TOKEN_(\d+)$/.exec(s);
    if (m) usedSlots.add(Number(m[1]));
  }
  let nextSlot = 1;
  while (usedSlots.has(nextSlot)) nextSlot += 1;
  const nextSuffix = nextSlot === 1 ? "" : "_" + nextSlot;
  // Deleted channels must never be shown.
  const liveEntries = entries.filter((c) => {
    const s = String(c.authStatus || c.status || "").toLowerCase();
    return !c.deleted && !["deleted", "removed", "unavailable", "account_deleted"].includes(s);
  });
  const accounts = liveEntries.map((c) => {
    const current = c.id === channels?.activeChannelId || (!channels && c.id === active?.youtube?.channelId);
    const authStatus = String(c.authStatus || "").toLowerCase();
    const stateLabel =
      authStatus === "revoked"
        ? "Auth expired"
        : authStatus === "missing_secret"
          ? "Missing credentials"
          : current
            ? "Active"
            : "Connected";
    return {
      key: c.id,
      id: c.id,
      name: String(c.name || c.handle || c.id || "—"),
      handle: c.handle,
      avatar:
        safeLink(c.avatar, "yt3.ggpht.com") ||
        safeLink(c.avatar, "yt3.googleusercontent.com") ||
        safeLink(c.avatar, "lh3.googleusercontent.com"),
      url: /^UC[\w-]{22}$/.test(c.id) ? "https://www.youtube.com/channel/" + c.id : "",
      audience: num(c.subs),
      uploaded: count(c.id, "Uploaded"),
      scheduled: count(c.id, "Scheduled"),
      total: num(c.videos),
      likes: num(c.totalLikes),
      state: stateLabel,
      authStatus,
      error: c.authError || "",
      refreshTokenSecret: String(c.refreshTokenSecret || "YT_REFRESH_TOKEN"),
      driveFolderId: String(c.driveFolderId || ""),
      slots: runs.length && authStatus !== "revoked" ? [display(runs[0].time, "time", "Asia/Kolkata")] : [],
      synced: date(c.lastSyncedAt),
      connectedAt: date(c.connectedAt),
    };
  });
  const times = videos
    .filter((v) => v.recorded && !["Error", "Queued"].includes(v.status))
    .sort((a, b) => a.recorded - b.recorded);
  // A publish_at timestamp expresses intent. Only the upload timestamp confirms an upload.
  const points = times.map((v, i) => ({ time: v.recorded, uploaded: i + 1 }));
  const upcoming = videos.filter((v) => v.status === "Scheduled").sort(byTime);
  const updated =
    Math.max(0, ...times.map((v) => v.recorded), ...accounts.map((c) => c.synced || c.connectedAt || 0)) ||
    null;
  return {
    videos,
    accounts,
    upcoming,
    points,
    runs,
    updated,
    settings,
    nextSlot,
    nextRefreshSecret: "YT_REFRESH_TOKEN" + nextSuffix,
    nextDriveSecret: "GDRIVE_FOLDER_ID" + nextSuffix,
    connected: channels || accounts.length ? accounts.length : null,
    uploaded: count(null, "Uploaded"),
    scheduled: count(null, "Scheduled"),
    uhd: uploaded ? videos.filter((v) => v.uhd && v.status === "Uploaded").length : null,
    audience:
      accounts.length && accounts.every((c) => c.audience != null)
        ? accounts.reduce((sum, c) => sum + c.audience, 0)
        : null,
    cadence: {
      upload: active?.schedule?.enabled ? active.schedule.humanTime : "No active schedule",
      sync: "Every 6 hours + before uploads",
      deploy: "On site or data changes",
    },
  };
}
