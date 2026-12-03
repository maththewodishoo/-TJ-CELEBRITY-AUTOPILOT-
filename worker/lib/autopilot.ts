import type {
  AiCaptionDTO,
  AutopilotOverviewDTO,
  AutopilotPostDTO,
  AutomationSettingsDTO,
  CelebritySourceDTO,
  ContentStyle,
  DiscoveredPostDTO,
  MediaPermission,
} from "../../shared/autopilot";
import { decryptJson, encryptJson } from "./crypto";
import { insertLinkedMedia, makeThumbnail, publicMediaUrl, safeFilename } from "./media";
import { baseUrl } from "./settings";
import { errorMessage, newId, now, parseJson, sha256Hex } from "./util";

export interface SourceRow {
  id: string;
  workspace_id: string;
  name: string;
  photo_url: string | null;
  x_handle: string | null;
  instagram: string | null;
  tiktok: string | null;
  facebook: string | null;
  youtube: string | null;
  rss_url: string | null;
  other_sources: string;
  verification: string;
  notes: string | null;
  created_at: number;
  updated_at: number;
}

export interface DiscoveredRow {
  id: string;
  workspace_id: string;
  source_id: string;
  platform: string;
  url: string;
  description: string;
  published_at: number | null;
  media_url: string | null;
  media_kind: string | null;
  engagement: string;
  permission: string;
  imported_media_id: string | null;
  dedupe_key: string;
  created_at: number;
  source_name?: string;
}

export interface CaptionRow {
  id: string;
  workspace_id: string;
  media_id: string | null;
  discovered_id: string | null;
  style: string;
  caption: string;
  alternative: string | null;
  description: string | null;
  hashtags: string;
  hook: string | null;
  per_platform: string;
  cta: string | null;
  attribution: string | null;
  provider: string | null;
  model: string | null;
  created_at: number;
}

export interface PostRow {
  id: string;
  workspace_id: string;
  media_id: string | null;
  discovered_id: string | null;
  caption: string;
  hashtags: string;
  channel_ids: string;
  status: string;
  scheduled_at: number | null;
  buffer_post_id: string | null;
  buffer_status: string | null;
  error: string | null;
  attempts: number;
  created_at: number;
  updated_at: number;
}

export const DEFAULT_AUTOMATION: AutomationSettingsDTO = {
  mode: "approval",
  autoPublish: false,
  maxPerDay: 3,
  channelIds: [],
  sourceIds: [],
  captionStyle: "celebrity_fan",
  hoursStart: 9,
  hoursEnd: 21,
  timezone: "UTC",
};

export function sourceDto(row: SourceRow & { discovered_count?: number }): CelebritySourceDTO {
  return {
    id: row.id,
    name: row.name,
    photoUrl: row.photo_url,
    xHandle: row.x_handle,
    instagram: row.instagram,
    tiktok: row.tiktok,
    facebook: row.facebook,
    youtube: row.youtube,
    rssUrl: row.rss_url,
    otherSources: parseJson(row.other_sources, []),
    verification: row.verification === "verified" ? "verified" : "unverified",
    notes: row.notes,
    createdAt: row.created_at,
    discoveredCount: row.discovered_count ?? 0,
  };
}

export function discoveredDto(row: DiscoveredRow): DiscoveredPostDTO {
  const kind = row.media_kind === "image" || row.media_kind === "video" ? row.media_kind : "unknown";
  return {
    id: row.id,
    sourceId: row.source_id,
    sourceName: row.source_name ?? "",
    platform: row.platform,
    url: row.url,
    description: row.description,
    publishedAt: row.published_at,
    mediaUrl: row.media_url,
    mediaKind: kind,
    permission: row.permission as MediaPermission,
    importedMediaId: row.imported_media_id,
    createdAt: row.created_at,
  };
}

export function captionDto(row: CaptionRow): AiCaptionDTO {
  return {
    id: row.id,
    mediaId: row.media_id,
    discoveredId: row.discovered_id,
    style: row.style as ContentStyle,
    caption: row.caption,
    alternative: row.alternative,
    description: row.description,
    hashtags: parseJson(row.hashtags, []),
    hook: row.hook,
    perPlatform: parseJson(row.per_platform, {}),
    cta: row.cta,
    attribution: row.attribution,
    provider: row.provider,
    model: row.model,
    createdAt: row.created_at,
  };
}

export function postDto(row: PostRow, media?: { url: string | null; kind: string | null }): AutopilotPostDTO {
  return {
    id: row.id,
    mediaId: row.media_id,
    discoveredId: row.discovered_id,
    caption: row.caption,
    hashtags: parseJson(row.hashtags, []),
    channelIds: parseJson(row.channel_ids, []),
    status: row.status as AutopilotPostDTO["status"],
    scheduledAt: row.scheduled_at,
    bufferPostId: row.buffer_post_id,
    bufferStatus: row.buffer_status,
    error: row.error,
    attempts: row.attempts,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    mediaUrl: media?.url ?? null,
    mediaKind: media?.kind ?? null,
  };
}

/** Block obvious SSRF targets: only public http(s) hosts, never loopback / private / link-local literals. */
export function isSafePublicUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  const host = u.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host === "0.0.0.0") return false;
  if (host.startsWith("[") || /^[0-9.]+$/.test(host)) {
    if (host.includes(":")) return false;
    const parts = host.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return false;
  }
  return true;
}

export function stripHtml(input: string): string {
  return decodeEntities(
    input
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

function tag(xml: string, names: string[]): string | null {
  for (const name of names) {
    const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, "i");
    const m = xml.match(re);
    if (m) return m[1].trim();
  }
  return null;
}

function attr(tagText: string | null, name: string): string | null {
  if (!tagText) return null;
  const m = tagText.match(new RegExp(`${name}\\s*=\\s*["']([^"']+)["']`, "i"));
  return m ? decodeEntities(m[1]) : null;
}

function firstTag(xml: string, re: RegExp): string | null {
  const m = xml.match(re);
  return m ? m[0] : null;
}

export interface FeedItem {
  url: string;
  description: string;
  publishedAt: number | null;
  mediaUrl: string | null;
  mediaKind: "image" | "video" | "unknown";
}

/** Parse RSS 2.0 / Atom, taking the best available media reference. Works without any third-party API. */
export function parseFeed(xml: string): FeedItem[] {
  const blocks = [...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)].map((m) => m[2]);
  const items: FeedItem[] = [];
  for (const block of blocks) {
    const linkTag = firstTag(block, /<link\b[^>]*\/?>/i);
    let url = attr(linkTag, "href");
    if (!url) url = tag(block, ["link"]);
    if (!url) {
      const guid = tag(block, ["guid", "id"]);
      if (guid && /^https?:\/\//i.test(guid)) url = guid;
    }
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const title = stripHtml(tag(block, ["title"]) ?? "");
    const summary = stripHtml(tag(block, ["description", "summary", "content:encoded", "content"]) ?? "");
    const dateText = tag(block, ["pubDate", "published", "updated", "dc:date"]);
    const parsed = dateText ? Date.parse(dateText) : NaN;
    const mediaTag = firstTag(block, /<media:(content|thumbnail)\b[^>]*\/?>/i);
    const enclosure = firstTag(block, /<enclosure\b[^>]*\/?>/i);
    const enclosureType = attr(enclosure, "type");
    const enclosureUrl = attr(enclosure, "url");
    let mediaUrl = attr(mediaTag, "url");
    let mediaKind: FeedItem["mediaKind"] = "unknown";
    const mediaType = attr(mediaTag, "type") ?? enclosureType ?? "";
    if (mediaUrl && !isSafePublicUrl(mediaUrl)) mediaUrl = null;
    if (!mediaUrl && enclosureUrl && isSafePublicUrl(enclosureUrl)) {
      mediaUrl = enclosureUrl;
      if (/^image\//i.test(enclosureType ?? "")) mediaKind = "image";
      if (/^video\//i.test(enclosureType ?? "")) mediaKind = "video";
    }
    if (mediaUrl) {
      if (mediaKind === "unknown") {
        if (/^video\//i.test(mediaType) || /\.(mp4|mov|webm|m4v)(\?|$)/i.test(mediaUrl)) mediaKind = "video";
        else if (/^image\//i.test(mediaType) || /\.(jpe?g|png|gif|webp|avif)(\?|$)/i.test(mediaUrl)) mediaKind = "image";
      }
    } else {
      const img = block.match(/<img\b[^>]*src\s*=\s*["']([^"']+)["']/i);
      if (img && isSafePublicUrl(decodeEntities(img[1]))) {
        mediaUrl = decodeEntities(img[1]);
        mediaKind = "image";
      }
    }
    const description = [title, summary].filter(Boolean).join(title && summary && title !== summary ? " — " : "").slice(0, 1200);
    items.push({ url, description, publishedAt: Number.isFinite(parsed) ? parsed : null, mediaUrl, mediaKind });
  }
  return items;
}

export async function fetchFeed(url: string): Promise<FeedItem[]> {
  if (!isSafePublicUrl(url)) throw new Error("Feed URL must be a public http(s) address");
  const res = await fetch(url, {
    headers: { "user-agent": "TJ-Celebrity-Autopilot/1.0 (+content discovery)", accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*" },
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`Feed responded ${res.status}`);
  const text = await res.text();
  if (text.length > 4_000_000) throw new Error("Feed is too large");
  return parseFeed(text);
}

/**
 * Discover recent items from a source's configured public feed. Only RSS/Atom feeds are fetched: no login,
 * anti-bot or platform restriction is bypassed, and media is not downloaded here.
 */
export async function discoverForSource(
  env: Env,
  workspaceId: string,
  source: SourceRow,
  limit: number,
): Promise<{ added: number; scanned: number; message: string }> {
  if (!source.rss_url) {
    throw new Error("This source has no public feed URL. Add an RSS/Atom feed URL to discover posts.");
  }
  const items = await fetchFeed(source.rss_url);
  const capped = items.slice(0, Math.max(1, Math.min(limit, 100)));
  let added = 0;
  const t = now();
  for (const item of capped) {
    const key = await sha256Hex(`${source.id}:${item.url}`);
    const res = await env.DB.prepare(
      `INSERT OR IGNORE INTO discovered_posts
        (id, workspace_id, source_id, platform, url, description, published_at, media_url, media_kind, engagement, permission, imported_media_id, dedupe_key, created_at)
       VALUES (?, ?, ?, 'rss', ?, ?, ?, ?, ?, '{}', 'unverified', NULL, ?, ?)`,
    )
      .bind(newId("dsc_"), workspaceId, source.id, item.url, item.description, item.publishedAt, item.mediaUrl, item.mediaKind, key, t)
      .run();
    if (res.meta.changes) added++;
  }
  return { added, scanned: capped.length, message: `Scanned ${capped.length} feed items, added ${added} new.` };
}

const MAX_IMAGE = 25 * 1024 * 1024;
const MAX_VIDEO = 120 * 1024 * 1024;
const ALLOWED_MEDIA = /^(image\/(jpeg|png|gif|webp|avif|heic|heif)|video\/(mp4|quicktime|webm|x-m4v|mpeg))$/;

/**
 * Make authorised media available to the queue. With R2 the file is downloaded and stored; without it (zero-cost mode)
 * the media is linked: no bytes are copied, the row points at the original public URL. Both keep the permission check.
 */
export async function importDiscoveredMedia(
  env: Env,
  workspaceId: string,
  userId: string,
  row: DiscoveredRow,
  requestUrl: string,
): Promise<{ mediaId: string; url: string; mode: "copy" | "link" }> {
  if (row.imported_media_id) {
    const existing = await env.DB.prepare("SELECT id, source_url FROM media WHERE id = ? AND workspace_id = ?")
      .bind(row.imported_media_id, workspaceId)
      .first<{ id: string; source_url: string | null }>();
    if (existing) {
      const media = await mediaRef(env, workspaceId, row.imported_media_id, requestUrl);
      if (media) return { mediaId: existing.id, url: media.url, mode: existing.source_url ? "link" : "copy" };
    }
  }
  if (row.permission !== "owned" && row.permission !== "permitted") {
    throw new Error("Reuse permission is not confirmed. Mark this item as owned or permitted first.");
  }
  if (!row.media_url) throw new Error("This item has no media URL to import (metadata only).");
  if (!isSafePublicUrl(row.media_url)) throw new Error("Media URL is not a public http(s) address");
  // Zero-cost mode (no R2 bucket): link the public file instead of downloading it. Nothing is uploaded.
  if (!env.MEDIA) {
    const linked = await insertLinkedMedia(env, {
      workspaceId,
      userId,
      url: row.media_url,
      filename: row.media_url.split("?")[0].split("/").pop() || null,
      alt: row.description.slice(0, 300) || null,
      source: "autopilot",
    });
    await env.DB.prepare("UPDATE discovered_posts SET imported_media_id = ? WHERE id = ? AND workspace_id = ?").bind(linked.id, row.id, workspaceId).run();
    return { mediaId: linked.id, url: linked.url, mode: "link" };
  }
  const res = await fetch(row.media_url, { redirect: "follow", headers: { "user-agent": "TJ-Celebrity-Autopilot/1.0" } });
  if (!res.ok) throw new Error(`Media download failed (${res.status})`);
  const mime = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!ALLOWED_MEDIA.test(mime)) throw new Error(`Unsupported media type: ${mime || "unknown"}`);
  const kind = mime.startsWith("video/") ? "video" : "image";
  const length = Number(res.headers.get("content-length") ?? 0);
  const max = kind === "video" ? MAX_VIDEO : MAX_IMAGE;
  if (length > max) throw new Error(`File is too large (${Math.round(length / 1024 / 1024)} MB, limit ${Math.round(max / 1024 / 1024)} MB)`);
  const buffer = await res.arrayBuffer();
  if (!buffer.byteLength || buffer.byteLength > max) throw new Error("File is empty or too large");
  const id = newId("md_");
  const filename = safeFilename(row.media_url.split("?")[0].split("/").pop() || (kind === "video" ? "video.mp4" : "photo.jpg"));
  const key = `autopilot/${workspaceId}/${id}/${filename}`;
  await env.MEDIA.put(key, buffer, { httpMetadata: { contentType: mime } });
  const thumb = await makeThumbnail(env, { id, key, mime, size: buffer.byteLength, width: null, height: null });
  const t = now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO media (id, r2_key, filename, mime, size, kind, width, height, duration, alt, status, upload_id, created_at, workspace_id, created_by, source, has_thumb)
       VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, 'ready', NULL, ?, ?, ?, 'autopilot', ?)`,
    ).bind(id, key, filename, mime, buffer.byteLength, kind, row.description.slice(0, 300) || null, t, workspaceId, userId, thumb ? 1 : 0),
    env.DB.prepare("UPDATE discovered_posts SET imported_media_id = ? WHERE id = ? AND workspace_id = ?").bind(id, row.id, workspaceId),
  ]);
  const media = await mediaRef(env, workspaceId, id, requestUrl);
  return { mediaId: id, url: media?.url ?? "", mode: "copy" };
}

export async function mediaRef(env: Env, workspaceId: string, mediaId: string, requestUrl?: string) {
  const row = await env.DB.prepare("SELECT id, r2_key, source_url, filename, status, kind FROM media WHERE id = ? AND workspace_id = ?")
    .bind(mediaId, workspaceId)
    .first<{ id: string; r2_key: string; source_url: string | null; filename: string; status: string; kind: string }>();
  if (!row) return null;
  const base = await baseUrl(env, requestUrl);
  const url = await publicMediaUrl(env, base, row);
  return { url, kind: row.kind };
}

/* ------------------------------- workspace settings ------------------------------- */

export const AI_SETTING = (workspaceId: string) => `autopilot_ai:${workspaceId}`;
export const BUFFER_SETTING = (workspaceId: string) => `autopilot_buffer:${workspaceId}`;

export interface AiConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  provider: string;
}

export async function getAiConfig(env: Env, workspaceId: string): Promise<AiConfig | null> {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(AI_SETTING(workspaceId)).first<{ value: string }>();
  if (!row) return null;
  try {
    const cfg = await decryptJson<AiConfig>(env, row.value);
    return cfg.apiKey ? cfg : null;
  } catch {
    return null;
  }
}

export async function saveAiConfig(env: Env, workspaceId: string, cfg: AiConfig): Promise<void> {
  const enc = await encryptJson(env, cfg);
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(AI_SETTING(workspaceId), enc)
    .run();
}

export async function getAutomation(env: Env, workspaceId: string): Promise<AutomationSettingsDTO> {
  const row = await env.DB.prepare("SELECT * FROM automation_settings WHERE workspace_id = ?").bind(workspaceId).first<Record<string, unknown>>();
  if (!row) return { ...DEFAULT_AUTOMATION };
  return {
    mode: row.mode === "automatic" ? "automatic" : "approval",
    autoPublish: !!row.auto_publish,
    maxPerDay: Number(row.max_per_day ?? 3),
    channelIds: parseJson(String(row.channel_ids ?? "[]"), []),
    sourceIds: parseJson(String(row.source_ids ?? "[]"), []),
    captionStyle: String(row.caption_style ?? "celebrity_fan") as ContentStyle,
    hoursStart: Number(row.hours_start ?? 9),
    hoursEnd: Number(row.hours_end ?? 21),
    timezone: String(row.timezone ?? "UTC"),
  };
}

export async function saveAutomation(env: Env, workspaceId: string, s: AutomationSettingsDTO): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO automation_settings (workspace_id, mode, auto_publish, max_per_day, channel_ids, source_ids, caption_style, hours_start, hours_end, timezone, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(workspace_id) DO UPDATE SET mode = excluded.mode, auto_publish = excluded.auto_publish, max_per_day = excluded.max_per_day,
       channel_ids = excluded.channel_ids, source_ids = excluded.source_ids, caption_style = excluded.caption_style,
       hours_start = excluded.hours_start, hours_end = excluded.hours_end, timezone = excluded.timezone, updated_at = excluded.updated_at`,
  )
    .bind(
      workspaceId,
      s.mode,
      s.autoPublish ? 1 : 0,
      s.maxPerDay,
      JSON.stringify(s.channelIds),
      JSON.stringify(s.sourceIds),
      s.captionStyle,
      s.hoursStart,
      s.hoursEnd,
      s.timezone,
      now(),
    )
    .run();
}

export async function overview(env: Env, workspaceId: string): Promise<AutopilotOverviewDTO> {
  const q = env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM celebrity_sources WHERE workspace_id = ?) AS sources,
       (SELECT COUNT(*) FROM discovered_posts WHERE workspace_id = ?) AS discovered,
       (SELECT COUNT(*) FROM discovered_posts WHERE workspace_id = ? AND permission IN ('owned','permitted') AND media_url IS NOT NULL) AS eligible_media,
       (SELECT COUNT(*) FROM media WHERE workspace_id = ? AND source = 'autopilot' AND kind = 'image') AS images,
       (SELECT COUNT(*) FROM media WHERE workspace_id = ? AND source = 'autopilot' AND kind = 'video') AS videos,
       (SELECT COUNT(*) FROM ai_captions WHERE workspace_id = ?) AS captions,
       (SELECT COUNT(*) FROM autopilot_posts WHERE workspace_id = ? AND status = 'pending_approval') AS pending_approval,
       (SELECT COUNT(*) FROM autopilot_posts WHERE workspace_id = ? AND status IN ('submitted','scheduled')) AS scheduled,
       (SELECT COUNT(*) FROM autopilot_posts WHERE workspace_id = ? AND status = 'published') AS published,
       (SELECT COUNT(*) FROM autopilot_posts WHERE workspace_id = ? AND status = 'failed') AS failed,
       (SELECT COUNT(*) FROM buffer_channels WHERE workspace_id = ?) AS channels,
       (SELECT COUNT(*) FROM agent_tasks WHERE workspace_id = ?) AS agent_tasks`,
  ).bind(...Array(12).fill(workspaceId));
  const row = await q.first<Record<string, number>>();
  const { bufferStatus } = await import("./buffer");
  const buffer = await bufferStatus(env, workspaceId);
  const ai = await getAiConfig(env, workspaceId);
  return {
    sources: Number(row?.sources ?? 0),
    discovered: Number(row?.discovered ?? 0),
    eligibleMedia: Number(row?.eligible_media ?? 0),
    images: Number(row?.images ?? 0),
    videos: Number(row?.videos ?? 0),
    captions: Number(row?.captions ?? 0),
    pendingApproval: Number(row?.pending_approval ?? 0),
    scheduled: Number(row?.scheduled ?? 0),
    published: Number(row?.published ?? 0),
    failed: Number(row?.failed ?? 0),
    channels: Number(row?.channels ?? 0),
    bufferState: buffer.state,
    aiConfigured: !!ai,
    agentTasks: Number(row?.agent_tasks ?? 0),
  };
}

/** Best-effort description of a workspace error for diagnostics without leaking secrets. */
export const safeError = (err: unknown) => errorMessage(err).slice(0, 500);
