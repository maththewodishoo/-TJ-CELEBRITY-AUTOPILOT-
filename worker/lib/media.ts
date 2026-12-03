import type { MediaDTO } from "../../shared/types";
import type { MediaAccess, MediaItem } from "../providers/types";
import { ProviderError } from "../providers/errors";
import { fixedLength } from "../providers/multipart";
import { sign } from "./crypto";
import { newId, now } from "./util";

export interface MediaRow {
  id: string;
  r2_key: string;
  filename: string;
  mime: string;
  size: number;
  kind: "image" | "video";
  width: number | null;
  height: number | null;
  duration: number | null;
  alt: string | null;
  status: string;
  upload_id: string | null;
  created_at: number;
  workspace_id: string | null;
  created_by: string | null;
  /** 1 when the image has a thumbnail at `thumbKey(id)` (migration 0016). */
  has_thumb?: number;
  /**
   * Public URL of a linked (not uploaded) file, migration 0025. Zero-cost deployments without an R2 bucket keep the
   * bytes on the site that hosts them; `r2_key` is then empty and this is the public media URL.
   */
  source_url?: string | null;
}

/** An R2 bucket is bound: uploads, imports and thumbnails are available. */
export const hasMediaStorage = (env: Env): boolean => !!env.MEDIA;

/** Answer of upload endpoints on a zero-cost deployment (no R2 bucket). */
export const NO_MEDIA_STORAGE_MESSAGE =
  "File storage (R2) is not configured on this deployment, so uploads and downloads into the library are disabled. Add media by its public HTTPS URL instead: the file stays on the site that hosts it and Buffer publishes that link.";

/** Longest side of image thumbnails (px). */
export const THUMB_SIZE = 480;
/** R2 key of a media item's thumbnail. A sub-path: `safeFilename` never makes a "/", so it cannot be the file itself. */
export const thumbKey = (id: string) => `${id}/thumb/${THUMB_SIZE}.webp`;
/** Path of the thumbnail under the signed /m/:id/:sig/ prefix. */
const THUMB_PATH = `thumb/${THUMB_SIZE}.webp`;
/** Images bigger than this get no thumbnail (beyond what the Images binding takes as input). */
const THUMB_INPUT_MAX = 70 * 1024 * 1024;

/**
 * Origin of the public R2 custom domain (`MEDIA_PUBLIC_URL`, e.g. https://cdn.example.com), or null when unset.
 * When set, media URLs point straight at R2 (`<origin>/<r2_key>`): views cost no Worker request, D1 or R2 read.
 */
export function mediaCdn(env: Env): string | null {
  const v = env.MEDIA_PUBLIC_URL?.trim().replace(/\/+$/, "");
  return v && /^https?:\/\/[^/]+$/.test(v) ? v : null;
}

const cdnUrl = (cdn: string, key: string) => `${cdn}/${key.split("/").map(encodeURIComponent).join("/")}`;

/** `${base}/m/:id/:sig` — the signed public prefix (always served by the Worker, also when a CDN is set). */
async function signedPrefix(env: Env, base: string, id: string): Promise<string> {
  return `${base}/m/${id}/${await sign(env, `media:${id}`)}`;
}

type UrlRow = Pick<MediaRow, "id" | "filename"> & Partial<Pick<MediaRow, "r2_key" | "status" | "has_thumb" | "source_url">>;

/**
 * Public URL of a media file (platforms pull it, apps show it). The CDN URL only for finished uploads (`status =
 * 'ready'`): unfinished ones get the signed /m/ link, which answers 404 until the upload completes.
 */
export async function publicMediaUrl(env: Env, base: string, row: UrlRow, prefix?: string): Promise<string> {
  // Linked media: the public URL is the external file itself (no upload, no R2 read).
  if (row.source_url) return row.source_url;
  const cdn = mediaCdn(env);
  if (cdn && row.r2_key && row.status === "ready") return cdnUrl(cdn, row.r2_key);
  return `${prefix ?? (await signedPrefix(env, base, row.id))}/${encodeURIComponent(safeFilename(row.filename))}`;
}

/** URL of the image's thumbnail, or null (videos, images uploaded before thumbnails, failed transforms). */
export async function thumbnailUrl(env: Env, base: string, row: UrlRow, prefix?: string): Promise<string | null> {
  // Linked media has no thumbnail: the external file is shown as is.
  if (row.source_url) return null;
  if (!row.has_thumb || row.status !== "ready") return null;
  const cdn = mediaCdn(env);
  if (cdn) return cdnUrl(cdn, thumbKey(row.id));
  return `${prefix ?? (await signedPrefix(env, base, row.id))}/${THUMB_PATH}`;
}

/**
 * Make the WebP thumbnail of a just-stored image (one Images transformation, one R2 read and write). Returns whether it
 * exists; never throws (the upload must not fail because of its thumbnail). GIFs use their first frame.
 */
export async function makeThumbnail(
  env: Env,
  m: { id: string; key: string; mime: string; size: number; width?: number | null; height?: number | null },
): Promise<boolean> {
  if (!env.MEDIA || !m.mime.startsWith("image/") || !env.IMAGES || m.size > THUMB_INPUT_MAX) return false;
  // Already small: the file itself is the thumbnail (saves a transformation).
  if (m.width && m.height && Math.max(m.width, m.height) <= THUMB_SIZE && m.size <= 256 * 1024) return false;
  try {
    const obj = await env.MEDIA.get(m.key);
    if (!obj) return false;
    const result = await env.IMAGES.input(obj.body)
      .transform({ width: THUMB_SIZE, height: THUMB_SIZE, fit: "scale-down" })
      .output({ format: "image/webp", quality: 80, anim: false });
    const bytes = await result.response().arrayBuffer();
    if (!bytes.byteLength) return false;
    await env.MEDIA.put(thumbKey(m.id), bytes, { httpMetadata: { contentType: "image/webp" } });
    return true;
  } catch (err) {
    console.warn(`thumbnail of ${m.id} failed`, err);
    return false;
  }
}

/** R2 keys of media rows (file + thumbnail) to delete. Linked media has no key: nothing is deleted there. */
export function mediaKeys(rows: Array<{ id: string; r2_key: string; has_thumb?: number | null }>): string[] {
  return rows.flatMap((r) => {
    if (!r.r2_key) return [];
    return r.has_thumb ? [r.r2_key, thumbKey(r.id)] : [r.r2_key];
  });
}

/** Mime types a linked media URL can point at (by file extension). */
const EXTERNAL_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  heic: "image/heic",
  heif: "image/heif",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  m4v: "video/x-m4v",
  mpg: "video/mpeg",
  mpeg: "video/mpeg",
};

function extensionOf(url: string): string {
  try {
    const path = new URL(url).pathname.toLowerCase();
    const dot = path.lastIndexOf(".");
    return dot === -1 ? "" : path.slice(dot + 1);
  } catch {
    return "";
  }
}

/**
 * A linked media URL must be a public HTTPS address: no credentials, no loopback / private / link-local host (it is
 * handed to Buffer and to the platforms, which fetch it themselves).
 */
export function isExternalMediaUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || host === "0.0.0.0") return false;
  if (host.startsWith("[")) return false;
  if (/^[0-9.]+$/.test(host)) {
    const parts = host.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return false;
  }
  return true;
}

/**
 * Add a media row that links a public HTTPS file instead of storing it (zero-cost mode). No bytes are copied: the
 * size is unknown (0) and there is no thumbnail. Throws with a user-facing message when the URL or type is unusable.
 */
export async function insertLinkedMedia(
  env: Env,
  opts: { workspaceId: string; userId: string | null; url: string; filename?: string | null; alt?: string | null; source?: string },
): Promise<{ id: string; row: MediaRow; url: string }> {
  const url = opts.url.trim();
  if (url.length > 2000) throw new Error("Media URL is too long");
  if (!isExternalMediaUrl(url)) throw new Error("Media URL must be a public HTTPS address (no sign-in, no private network host)");
  const mime = EXTERNAL_MIME[extensionOf(url)];
  if (!mime) throw new Error("Unsupported media type: link a JPEG, PNG, GIF, WebP, AVIF, MP4, MOV or WebM file");
  const kind = mime.startsWith("video/") ? "video" : "image";
  const fallback = kind === "video" ? "video.mp4" : "photo.jpg";
  let name = opts.filename?.trim() || "";
  if (!name) {
    try {
      name = decodeURIComponent(new URL(url).pathname.split("/").pop() || "");
    } catch {
      name = "";
    }
  }
  const filename = safeFilename(name || fallback);
  const id = newId("med_");
  const t = now();
  await env.DB.prepare(
    `INSERT INTO media (id, r2_key, source_url, filename, mime, size, kind, width, height, duration, alt, status, upload_id, created_at, workspace_id, created_by, source, has_thumb)
     VALUES (?, '', ?, ?, ?, 0, ?, NULL, NULL, NULL, ?, 'ready', NULL, ?, ?, ?, ?, 0)`,
  )
    .bind(id, url, filename, mime, kind, opts.alt?.slice(0, 5000) ?? null, t, opts.workspaceId, opts.userId, opts.source ?? "external")
    .run();
  const row = await env.DB.prepare("SELECT * FROM media WHERE id = ?").bind(id).first<MediaRow>();
  if (!row) throw new Error("The linked media could not be saved");
  return { id, row, url };
}

export function safeFilename(name: string): string {
  return name.replace(/[^\w.\-]+/g, "_").slice(-120) || "file";
}

export async function mediaDto(env: Env, base: string, row: MediaRow): Promise<MediaDTO> {
  // One signature for both URLs (none when both are CDN URLs).
  const prefix = mediaCdn(env) && row.status === "ready" ? undefined : await signedPrefix(env, base, row.id);
  return {
    id: row.id,
    filename: row.filename,
    mime: row.mime,
    size: row.size,
    kind: row.kind,
    width: row.width,
    height: row.height,
    duration: row.duration,
    alt: row.alt,
    url: await publicMediaUrl(env, base, row, prefix),
    thumbUrl: await thumbnailUrl(env, base, row, prefix),
    external: !!row.source_url,
    createdAt: row.created_at,
  };
}

export async function loadMediaItems(env: Env, base: string, ids: string[]): Promise<MediaItem[]> {
  if (!ids.length) return [];
  const placeholders = ids.map(() => "?").join(",");
  const { results } = await env.DB.prepare(`SELECT * FROM media WHERE id IN (${placeholders})`)
    .bind(...ids)
    .all<MediaRow>();
  const byId = new Map(results.map((r) => [r.id, r]));
  const items: MediaItem[] = [];
  for (const id of ids) {
    const row = byId.get(id);
    // Definite, pre-send failures: the post fails (not retried, nothing reached the platform).
    if (!row) throw new ProviderError(`Media ${id} not found (it was deleted)`, "invalid");
    if (row.status !== "ready") throw new ProviderError(`Media ${row.filename} has not finished uploading`, "invalid");
    items.push({
      id: row.id,
      kind: row.kind,
      mime: row.mime,
      filename: row.filename,
      size: row.size,
      width: row.width,
      height: row.height,
      duration: row.duration,
      alt: row.alt,
      url: await publicMediaUrl(env, base, row),
      r2Key: row.r2_key,
    });
  }
  return items;
}

/** What providers read from media: R2 objects and downloaded linked files both fit. */
interface MediaObject {
  body: ReadableStream<Uint8Array> | null;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** Fetch a linked (external) media file, with a Range request when the provider needs one. */
async function fetchLinked(item: MediaItem, range?: { offset: number; length: number }): Promise<Response> {
  const headers: Record<string, string> = {};
  if (range) headers.range = `bytes=${range.offset}-${range.offset + Math.max(0, range.length) - 1}`;
  const res = await fetch(item.url, { headers, redirect: "follow" });
  if (!res.ok || !res.body) {
    throw new ProviderError(`Linked media ${item.filename} could not be fetched from its host (${res.status})`, "invalid");
  }
  return res;
}

export function mediaAccess(env: Env): MediaAccess {
  const keyFor = async (item: MediaItem) => {
    if (item.r2Key) return item.r2Key;
    const row = await env.DB.prepare("SELECT r2_key, source_url FROM media WHERE id = ?").bind(item.id).first<{ r2_key: string; source_url: string | null }>();
    if (!row) throw new Error(`Media ${item.id} not found`);
    if (!row.r2_key && !row.source_url) throw new ProviderError(`Media ${item.id} has no file`, "invalid");
    return row.r2_key;
  };
  const get = async (item: MediaItem, range?: { offset: number; length: number }): Promise<MediaObject> => {
    // Linked media (zero-cost mode): the bytes stay on the external host; providers download them when they must.
    if (!item.r2Key) {
      const res = await fetchLinked(item, range);
      return { body: res.body, size: item.size, arrayBuffer: () => res.arrayBuffer() };
    }
    if (!env.MEDIA) throw new ProviderError(`Media file ${item.filename} is not available: this deployment has no R2 bucket`, "invalid");
    const obj = await env.MEDIA.get(await keyFor(item), range ? { range } : undefined);
    if (!obj) throw new ProviderError(`Media file ${item.filename} is missing from storage`, "invalid");
    return obj;
  };
  return {
    stream: async (item, range) => (await get(item, range && { offset: range.offset, length: Math.max(0, Math.min(range.length, item.size - range.offset)) })).body!,
    bytes: async (item) => (await get(item)).arrayBuffer(),
    rangeStream: async (item, offset, length) => {
      const len = Math.max(0, Math.min(length, item.size - offset));
      if (!item.r2Key) {
        const res = await fetchLinked(item, { offset, length: len });
        if (res.status === 206) return fixedLength(res.body!, len);
        // The host ignored the Range header: slice the download instead.
        return new Response((await res.arrayBuffer()).slice(offset, offset + len)).body!;
      }
      return fixedLength((await get(item, { offset, length: len })).body!, len);
    },
    range: async (item, offset, length) => (await get(item, { offset, length })).arrayBuffer(),
    blob: async (item) => new Blob([await (await get(item)).arrayBuffer()], { type: item.mime }),
    image: async (item, opts) => {
      if (!env.IMAGES) throw new ProviderError("Image processing is not available on this deployment (no Images binding)", "invalid");
      const format = opts.format ?? "image/jpeg";
      const result = await env.IMAGES.input((await get(item)).body!)
        .transform({ width: opts.maxWidth, height: opts.maxHeight, fit: "scale-down" })
        .output({ format, quality: opts.quality ?? 85 });
      return new Blob([await result.response().arrayBuffer()], { type: format });
    },
  };
}
