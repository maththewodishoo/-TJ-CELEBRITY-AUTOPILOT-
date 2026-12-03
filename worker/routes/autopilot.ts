import { Hono } from "hono";
import type {
  AgentTaskDTO,
  AiProviderDTO,
  AutopilotOverviewDTO,
  AutopilotPostDTO,
  AutomationSettingsDTO,
  BufferStatusDTO,
  ContentStyle,
  DiagnosticsDTO,
  MediaPermission,
} from "../../shared/autopilot";
import { CONTENT_STYLES } from "../../shared/autopilot";
import { forbidInDemoWorkspace, requirePermission, wsId, type AppEnv } from "../lib/auth";
import {
  type CaptionRow,
  type DiscoveredRow,
  type PostRow,
  type SourceRow,
  captionDto,
  discoveredDto,
  discoverForSource,
  getAiConfig,
  getAutomation,
  importDiscoveredMedia,
  isSafePublicUrl,
  mediaRef,
  overview,
  postDto,
  safeError,
  saveAiConfig,
  saveAutomation,
  sourceDto,
} from "../lib/autopilot";
import { clearBufferKey, readBufferKey, saveBufferKey, syncBuffer } from "../lib/buffer";
import { createCaption, listSources, parseInstruction, publishDraft, runAgent } from "../lib/agent";
import { AiConfigError, testAiProvider } from "../lib/ai";
import { newId, now, parseJson } from "../lib/util";

export const autopilotRoutes = new Hono<AppEnv>();

const write = requirePermission("posts.write");
const read = requirePermission("posts.read");
const noDemo = forbidInDemoWorkspace("Changing autopilot content");

const bad = (c: { json: (v: unknown, s: number) => Response }, message: string, status = 400) => c.json({ error: message }, status);
const str = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const nullable = (v: unknown, max = 500) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/* ---------------------------------- overview ---------------------------------- */

autopilotRoutes.get("/autopilot/overview", read, async (c) => c.json(await overview(c.env, wsId(c)) satisfies AutopilotOverviewDTO));

/* ------------------------------ celebrity sources ------------------------------ */

autopilotRoutes.get("/celebrity-sources", read, async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT s.*, (SELECT COUNT(*) FROM discovered_posts d WHERE d.source_id = s.id) AS discovered_count
       FROM celebrity_sources s WHERE s.workspace_id = ? ORDER BY s.created_at DESC`,
  )
    .bind(wsId(c))
    .all<SourceRow & { discovered_count: number }>();
  return c.json({ items: results.map(sourceDto) });
});

function sourceFields(body: Record<string, unknown>): { error?: string; values?: Omit<SourceRow, "id" | "workspace_id" | "created_at" | "updated_at"> } {
  const name = str(body.name, 120);
  if (!name) return { error: "Celebrity name is required" };
  const rssUrl = nullable(body.rssUrl, 1000);
  if (rssUrl && !isSafePublicUrl(rssUrl)) return { error: "Feed URL must be a public http(s) address" };
  const photoUrl = nullable(body.photoUrl, 1000);
  if (photoUrl && !isSafePublicUrl(photoUrl)) return { error: "Photo URL must be a public http(s) address" };
  const other = Array.isArray(body.otherSources)
    ? body.otherSources
        .filter((x): x is { label: string; url: string } => !!x && typeof x === "object" && typeof (x as { url?: unknown }).url === "string")
        .map((x) => ({ label: str(x.label, 80) || "Source", url: str(x.url, 1000) }))
        .filter((x) => isSafePublicUrl(x.url))
        .slice(0, 10)
    : [];
  return {
    values: {
      name,
      photo_url: photoUrl,
      x_handle: nullable(body.xHandle, 100),
      instagram: nullable(body.instagram, 100),
      tiktok: nullable(body.tiktok, 100),
      facebook: nullable(body.facebook, 100),
      youtube: nullable(body.youtube, 100),
      rss_url: rssUrl,
      other_sources: JSON.stringify(other),
      verification: body.verification === "verified" ? "verified" : "unverified",
      notes: nullable(body.notes, 2000),
    },
  };
}

autopilotRoutes.post("/celebrity-sources", write, noDemo, async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch((): any => ({}));
  const parsed = sourceFields(body);
  if (parsed.error || !parsed.values) return bad(c, parsed.error ?? "Invalid source");
  const id = newId("src_");
  const t = now();
  const v = parsed.values;
  await c.env.DB.prepare(
    `INSERT INTO celebrity_sources (id, workspace_id, name, photo_url, x_handle, instagram, tiktok, facebook, youtube, rss_url, other_sources, verification, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, wsId(c), v.name, v.photo_url, v.x_handle, v.instagram, v.tiktok, v.facebook, v.youtube, v.rss_url, v.other_sources, v.verification, v.notes, t, t)
    .run();
  const row = await c.env.DB.prepare("SELECT * FROM celebrity_sources WHERE id = ? AND workspace_id = ?").bind(id, wsId(c)).first<SourceRow>();
  return c.json(sourceDto(row!), 201);
});

autopilotRoutes.patch("/celebrity-sources/:id", write, noDemo, async (c) => {
  const existing = await c.env.DB.prepare("SELECT * FROM celebrity_sources WHERE id = ? AND workspace_id = ?").bind(c.req.param("id"), wsId(c)).first<SourceRow>();
  if (!existing) return bad(c, "Source not found", 404);
  const body = await c.req.json<Record<string, unknown>>().catch((): any => ({}));
  const merged = {
    name: body.name ?? existing.name,
    photoUrl: body.photoUrl ?? existing.photo_url,
    xHandle: body.xHandle ?? existing.x_handle,
    instagram: body.instagram ?? existing.instagram,
    tiktok: body.tiktok ?? existing.tiktok,
    facebook: body.facebook ?? existing.facebook,
    youtube: body.youtube ?? existing.youtube,
    rssUrl: body.rssUrl ?? existing.rss_url,
    otherSources: body.otherSources ?? parseJson(existing.other_sources, []),
    verification: body.verification ?? existing.verification,
    notes: body.notes ?? existing.notes,
  };
  const parsed = sourceFields(merged);
  if (parsed.error || !parsed.values) return bad(c, parsed.error ?? "Invalid source");
  const v = parsed.values;
  await c.env.DB.prepare(
    `UPDATE celebrity_sources SET name = ?, photo_url = ?, x_handle = ?, instagram = ?, tiktok = ?, facebook = ?, youtube = ?, rss_url = ?, other_sources = ?, verification = ?, notes = ?, updated_at = ?
     WHERE id = ? AND workspace_id = ?`,
  )
    .bind(v.name, v.photo_url, v.x_handle, v.instagram, v.tiktok, v.facebook, v.youtube, v.rss_url, v.other_sources, v.verification, v.notes, now(), existing.id, wsId(c))
    .run();
  return c.json(sourceDto({ ...existing, ...v }));
});

autopilotRoutes.delete("/celebrity-sources/:id", write, noDemo, async (c) => {
  const res = await c.env.DB.prepare("DELETE FROM celebrity_sources WHERE id = ? AND workspace_id = ?").bind(c.req.param("id"), wsId(c)).run();
  if (!res.meta.changes) return bad(c, "Source not found", 404);
  return c.json({ ok: true });
});

/* --------------------------------- discovery --------------------------------- */

autopilotRoutes.post("/celebrity-sources/:id/discover", write, noDemo, async (c) => {
  const body = await c.req.json<{ limit?: number }>().catch((): any => ({}));
  const source = await c.env.DB.prepare("SELECT * FROM celebrity_sources WHERE id = ? AND workspace_id = ?").bind(c.req.param("id"), wsId(c)).first<SourceRow>();
  if (!source) return bad(c, "Source not found", 404);
  try {
    return c.json(await discoverForSource(c.env, wsId(c), source, Number(body.limit) || 20));
  } catch (err) {
    return bad(c, safeError(err), 502);
  }
});

autopilotRoutes.get("/discovered", read, async (c) => {
  const limit = Math.min(Number(c.req.query("limit")) || 60, 200);
  const sourceId = c.req.query("sourceId");
  const permission = c.req.query("permission");
  const media = c.req.query("media");
  const imported = c.req.query("imported");
  const where = ["d.workspace_id = ?"];
  const bind: unknown[] = [wsId(c)];
  if (sourceId) {
    where.push("d.source_id = ?");
    bind.push(sourceId);
  }
  if (permission) {
    where.push("d.permission = ?");
    bind.push(permission);
  }
  if (media === "1") where.push("d.media_url IS NOT NULL");
  if (imported === "1") where.push("d.imported_media_id IS NOT NULL");
  if (imported === "0") where.push("d.imported_media_id IS NULL");
  const { results } = await c.env.DB.prepare(
    `SELECT d.*, s.name AS source_name FROM discovered_posts d JOIN celebrity_sources s ON s.id = d.source_id
     WHERE ${where.join(" AND ")} ORDER BY COALESCE(d.published_at, d.created_at) DESC LIMIT ?`,
  )
    .bind(...bind, limit)
    .all<DiscoveredRow>();
  return c.json({ items: results.map(discoveredDto) });
});

autopilotRoutes.patch("/discovered/:id", write, noDemo, async (c) => {
  const body = await c.req.json<{ permission?: MediaPermission }>().catch((): any => ({}));
  const permission = body.permission;
  if (!permission || !["unverified", "owned", "permitted", "denied"].includes(permission)) return bad(c, "Invalid permission value");
  const res = await c.env.DB.prepare("UPDATE discovered_posts SET permission = ? WHERE id = ? AND workspace_id = ?").bind(permission, c.req.param("id"), wsId(c)).run();
  if (!res.meta.changes) return bad(c, "Discovered item not found", 404);
  const row = await c.env.DB.prepare(
    "SELECT d.*, s.name AS source_name FROM discovered_posts d JOIN celebrity_sources s ON s.id = d.source_id WHERE d.id = ? AND d.workspace_id = ?",
  )
    .bind(c.req.param("id"), wsId(c))
    .first<DiscoveredRow>();
  return c.json(discoveredDto(row!));
});

autopilotRoutes.post("/discovered/:id/import", write, noDemo, async (c) => {
  const row = await c.env.DB.prepare(
    "SELECT d.*, s.name AS source_name FROM discovered_posts d JOIN celebrity_sources s ON s.id = d.source_id WHERE d.id = ? AND d.workspace_id = ?",
  )
    .bind(c.req.param("id"), wsId(c))
    .first<DiscoveredRow>();
  if (!row) return bad(c, "Discovered item not found", 404);
  try {
    return c.json(await importDiscoveredMedia(c.env, wsId(c), c.var.user.id, row, c.req.url));
  } catch (err) {
    return bad(c, safeError(err), 400);
  }
});

/* ----------------------------------- AI ------------------------------------- */

function aiDto(cfg: { baseUrl: string; model: string; apiKey: string; provider: string } | null): AiProviderDTO {
  return {
    configured: !!cfg,
    baseUrl: cfg?.baseUrl ?? "https://api.openai.com/v1",
    model: cfg?.model ?? "",
    keyHint: cfg ? `••••${cfg.apiKey.slice(-4)}` : null,
    provider: cfg?.provider ?? "",
  };
}

autopilotRoutes.get("/ai/provider", read, async (c) => c.json(aiDto(await getAiConfig(c.env, wsId(c)))));

autopilotRoutes.put("/ai/provider", write, noDemo, async (c) => {
  const body = await c.req.json<{ baseUrl?: string; model?: string; apiKey?: string }>().catch((): any => ({}));
  const existing = await getAiConfig(c.env, wsId(c));
  const baseUrl = str(body.baseUrl, 500) || existing?.baseUrl || "https://api.openai.com/v1";
  const model = str(body.model, 200) || existing?.model || "";
  const apiKey = str(body.apiKey, 500) || existing?.apiKey || "";
  if (!isSafePublicUrl(baseUrl)) return bad(c, "Base URL must be a public http(s) address ending in /v1");
  if (!model) return bad(c, "A model name is required");
  if (!apiKey) return bad(c, "An API key is required");
  const provider = new URL(baseUrl).hostname.replace(/^www\./, "");
  await saveAiConfig(c.env, wsId(c), { baseUrl, model, apiKey, provider });
  return c.json(aiDto({ baseUrl, model, apiKey, provider }));
});

autopilotRoutes.delete("/ai/provider", write, noDemo, async (c) => {
  await c.env.DB.prepare("DELETE FROM settings WHERE key = ?").bind(`autopilot_ai:${wsId(c)}`).run();
  return c.json(aiDto(null));
});

autopilotRoutes.post("/ai/provider/test", write, async (c) => {
  const cfg = await getAiConfig(c.env, wsId(c));
  if (!cfg) return bad(c, "Configure an AI provider first", 400);
  try {
    return c.json(await testAiProvider(cfg));
  } catch (err) {
    return bad(c, err instanceof AiConfigError ? err.message : safeError(err), 502);
  }
});

autopilotRoutes.get("/ai/captions", read, async (c) => {
  const limit = Math.min(Number(c.req.query("limit")) || 60, 200);
  const { results } = await c.env.DB.prepare("SELECT * FROM ai_captions WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?")
    .bind(wsId(c), limit)
    .all<CaptionRow>();
  return c.json({ items: results.map(captionDto) });
});

autopilotRoutes.post("/ai/captions", write, noDemo, async (c) => {
  const body = await c.req.json<{ discoveredId?: string; mediaId?: string; style?: ContentStyle }>().catch((): any => ({}));
  const style = CONTENT_STYLES.some((s) => s.id === body.style) ? body.style! : "celebrity_fan";
  const cfg = await getAiConfig(c.env, wsId(c));
  if (!cfg) return bad(c, "No AI provider configured. Add one in AI Providers; nothing was generated.", 400);
  let discovered: DiscoveredRow | null = null;
  if (body.discoveredId) {
    discovered = await c.env.DB.prepare(
      "SELECT d.*, s.name AS source_name FROM discovered_posts d JOIN celebrity_sources s ON s.id = d.source_id WHERE d.id = ? AND d.workspace_id = ?",
    )
      .bind(body.discoveredId, wsId(c))
      .first<DiscoveredRow>();
    if (!discovered) return bad(c, "Discovered item not found", 404);
  } else if (body.mediaId) {
    const row = await c.env.DB.prepare("SELECT kind, alt FROM media WHERE id = ? AND workspace_id = ?").bind(body.mediaId, wsId(c)).first<{ kind: string; alt: string | null }>();
    if (!row) return bad(c, "Media not found", 404);
    discovered = {
      id: "",
      workspace_id: wsId(c),
      source_id: "",
      platform: "upload",
      url: "",
      description: row.alt ?? "",
      published_at: null,
      media_url: null,
      media_kind: row.kind,
      engagement: "{}",
      permission: "owned",
      imported_media_id: body.mediaId,
      dedupe_key: "",
      created_at: now(),
      source_name: "Uploaded media",
    };
  } else return bad(c, "Provide discoveredId or mediaId");
  try {
    const dto = await createCaption(c.env, wsId(c), cfg, {
      mediaId: discovered.imported_media_id,
      discoveredId: discovered.id || null,
      style: style as ContentStyle,
      celebrityName: discovered.source_name || "celebrity",
      sourceUrl: discovered.url || "",
      description: discovered.description,
      mediaKind: discovered.media_kind === "video" ? "video" : discovered.media_kind === "image" ? "image" : "unknown",
    });
    return c.json(dto, 201);
  } catch (err) {
    return bad(c, safeError(err), 502);
  }
});

autopilotRoutes.patch("/ai/captions/:id", write, noDemo, async (c) => {
  const body = await c.req.json<{ caption?: string; hashtags?: string[] }>().catch((): any => ({}));
  const existing = await c.env.DB.prepare("SELECT * FROM ai_captions WHERE id = ? AND workspace_id = ?").bind(c.req.param("id"), wsId(c)).first<CaptionRow>();
  if (!existing) return bad(c, "Caption not found", 404);
  const caption = str(body.caption, 3000) || existing.caption;
  const hashtags = Array.isArray(body.hashtags) ? JSON.stringify(body.hashtags.map((h: unknown) => String(h).replace(/^#+/, "").trim()).filter(Boolean).slice(0, 20)) : existing.hashtags;
  await c.env.DB.prepare("UPDATE ai_captions SET caption = ?, hashtags = ? WHERE id = ? AND workspace_id = ?").bind(caption, hashtags, existing.id, wsId(c)).run();
  return c.json(captionDto({ ...existing, caption, hashtags }));
});

autopilotRoutes.delete("/ai/captions/:id", write, noDemo, async (c) => {
  await c.env.DB.prepare("DELETE FROM ai_captions WHERE id = ? AND workspace_id = ?").bind(c.req.param("id"), wsId(c)).run();
  return c.json({ ok: true });
});

/* ------------------------------- publishing queue ------------------------------- */

async function postRows(env: Env, workspaceId: string, requestUrl: string, status?: string, limit = 100): Promise<AutopilotPostDTO[]> {
  const { results } = await env.DB.prepare(
    `SELECT * FROM autopilot_posts WHERE workspace_id = ? ${status ? "AND status = ?" : ""} ORDER BY COALESCE(scheduled_at, created_at) ASC LIMIT ?`,
  )
    .bind(...(status ? [workspaceId, status, limit] : [workspaceId, limit]))
    .all<PostRow>();
  const out: AutopilotPostDTO[] = [];
  for (const row of results) {
    const media = row.media_id ? await mediaRef(env, workspaceId, row.media_id, requestUrl) : null;
    out.push(postDto(row, media ? { url: media.url, kind: media.kind } : undefined));
  }
  return out;
}

autopilotRoutes.get("/autopilot/posts", read, async (c) => c.json({ items: await postRows(c.env, wsId(c), c.req.url, c.req.query("status")) }));

autopilotRoutes.post("/autopilot/posts", write, noDemo, async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch((): any => ({}));
  const caption = str(body.caption, 4000);
  if (!caption) return bad(c, "A caption is required");
  const captionRow = body.captionId
    ? await c.env.DB.prepare("SELECT * FROM ai_captions WHERE id = ? AND workspace_id = ?").bind(str(body.captionId), wsId(c)).first<CaptionRow>()
    : null;
  const channelIds = Array.isArray(body.channelIds) ? body.channelIds.map(String).slice(0, 20) : [];
  const scheduledAt = body.scheduledAt ? Number(body.scheduledAt) : null;
  if (scheduledAt !== null && (!Number.isFinite(scheduledAt) || scheduledAt < now() - 60_000)) return bad(c, "Scheduled time must be in the future");
  const id = newId("apl_");
  const t = now();
  const hashtags = Array.isArray(body.hashtags) ? body.hashtags.map((h: unknown) => String(h).replace(/^#+/, "").trim()).filter(Boolean).slice(0, 20) : parseJson(captionRow?.hashtags ?? "[]", []);
  await c.env.DB.prepare(
    `INSERT INTO autopilot_posts (id, workspace_id, media_id, discovered_id, caption, hashtags, channel_ids, status, scheduled_at, buffer_post_id, buffer_status, error, attempts, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_approval', ?, NULL, NULL, NULL, 0, ?, ?)`,
  )
    .bind(
      id,
      wsId(c),
      str(body.mediaId) || captionRow?.media_id || null,
      str(body.discoveredId) || captionRow?.discovered_id || null,
      caption,
      JSON.stringify(hashtags),
      JSON.stringify(channelIds),
      scheduledAt,
      t,
      t,
    )
    .run();
  const row = await c.env.DB.prepare("SELECT * FROM autopilot_posts WHERE id = ?").bind(id).first<PostRow>();
  return c.json(postDto(row!), 201);
});

autopilotRoutes.patch("/autopilot/posts/:id", write, noDemo, async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch((): any => ({}));
  const existing = await c.env.DB.prepare("SELECT * FROM autopilot_posts WHERE id = ? AND workspace_id = ?").bind(c.req.param("id"), wsId(c)).first<PostRow>();
  if (!existing) return bad(c, "Post not found", 404);
  if (["submitted", "scheduled", "published"].includes(existing.status) && body.status !== "approved") return bad(c, "This post is already with Buffer; edit it in Buffer.", 409);
  const caption = str(body.caption, 4000) || existing.caption;
  const hashtags = Array.isArray(body.hashtags) ? JSON.stringify(body.hashtags.map((h: unknown) => String(h).replace(/^#+/, "").trim()).filter(Boolean).slice(0, 20)) : existing.hashtags;
  const channelIds = Array.isArray(body.channelIds) ? JSON.stringify(body.channelIds.map(String).slice(0, 20)) : existing.channel_ids;
  const scheduledAt = body.scheduledAt === null ? null : body.scheduledAt !== undefined ? Number(body.scheduledAt) : existing.scheduled_at;
  const status = typeof body.status === "string" && ["draft", "pending_approval", "approved"].includes(body.status) ? body.status : existing.status;
  await c.env.DB.prepare(
    "UPDATE autopilot_posts SET caption = ?, hashtags = ?, channel_ids = ?, scheduled_at = ?, status = ?, error = NULL, updated_at = ? WHERE id = ? AND workspace_id = ?",
  )
    .bind(caption, hashtags, channelIds, scheduledAt, status, now(), existing.id, wsId(c))
    .run();
  const row = await c.env.DB.prepare("SELECT * FROM autopilot_posts WHERE id = ?").bind(existing.id).first<PostRow>();
  return c.json(postDto(row!));
});

autopilotRoutes.delete("/autopilot/posts/:id", write, noDemo, async (c) => {
  const existing = await c.env.DB.prepare("SELECT status FROM autopilot_posts WHERE id = ? AND workspace_id = ?").bind(c.req.param("id"), wsId(c)).first<{ status: string }>();
  if (!existing) return bad(c, "Post not found", 404);
  if (["submitted", "scheduled", "published"].includes(existing.status)) return bad(c, "This post is with Buffer; delete it in Buffer.", 409);
  await c.env.DB.prepare("DELETE FROM autopilot_posts WHERE id = ? AND workspace_id = ?").bind(c.req.param("id"), wsId(c)).run();
  return c.json({ ok: true });
});

autopilotRoutes.post("/autopilot/posts/:id/publish", write, noDemo, async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM autopilot_posts WHERE id = ? AND workspace_id = ?").bind(c.req.param("id"), wsId(c)).first<PostRow>();
  if (!row) return bad(c, "Post not found", 404);
  if (row.status !== "approved") return bad(c, "Approve this post before publishing.", 409);
  const result = await publishDraft(c.env, wsId(c), row, c.req.url).catch((err) => ({ ok: false, error: safeError(err) }));
  const fresh = await c.env.DB.prepare("SELECT * FROM autopilot_posts WHERE id = ?").bind(row.id).first<PostRow>();
  if (!result.ok) return c.json({ error: result.error ?? "Publishing failed", post: postDto(fresh!) }, 502);
  return c.json({ ok: true, warning: result.error ?? null, post: postDto(fresh!) });
});

autopilotRoutes.post("/autopilot/posts/:id/sync", write, async (c) => {
  const row = await c.env.DB.prepare("SELECT * FROM autopilot_posts WHERE id = ? AND workspace_id = ?").bind(c.req.param("id"), wsId(c)).first<PostRow>();
  if (!row) return bad(c, "Post not found", 404);
  if (!row.buffer_post_id) return bad(c, "This post has not been submitted to Buffer yet.", 409);
  const stored = await readBufferKey(c.env, wsId(c));
  if (!stored) return bad(c, "Buffer is not connected.", 400);
  const { getBufferPost } = await import("../lib/buffer");
  try {
    const ids = row.buffer_post_id.split(",").filter(Boolean);
    const statuses: string[] = [];
    for (const id of ids) {
      const remote = await getBufferPost(stored.key.apiKey, id);
      if (remote) statuses.push(remote.status);
    }
    const aggregate = statuses.includes("error")
      ? "failed"
      : statuses.length && statuses.every((s) => s === "sent")
        ? "published"
        : statuses.includes("sending")
          ? "publishing"
          : statuses.includes("scheduled")
            ? "scheduled"
            : row.status;
    await c.env.DB.prepare("UPDATE autopilot_posts SET status = ?, buffer_status = ?, error = ?, updated_at = ? WHERE id = ? AND workspace_id = ?")
      .bind(aggregate, statuses.join(","), aggregate === "failed" ? "Buffer reported an error; open Buffer for details." : null, now(), row.id, wsId(c))
      .run();
    const fresh = await c.env.DB.prepare("SELECT * FROM autopilot_posts WHERE id = ?").bind(row.id).first<PostRow>();
    return c.json({ post: postDto(fresh!), bufferStatuses: statuses });
  } catch (err) {
    return bad(c, safeError(err), 502);
  }
});

/* ---------------------------------- Buffer ---------------------------------- */

autopilotRoutes.get("/buffer", read, async (c) => {
  const { bufferStatus } = await import("../lib/buffer");
  const status = await bufferStatus(c.env, wsId(c));
  return c.json(status satisfies BufferStatusDTO);
});

autopilotRoutes.put("/buffer/key", write, noDemo, async (c) => {
  const body = await c.req.json<{ apiKey?: string }>().catch((): any => ({}));
  const apiKey = str(body.apiKey, 500);
  if (!apiKey || apiKey.length < 10) return bad(c, "Enter a valid Buffer API key");
  if (c.env.BUFFER_API_KEY) return bad(c, "This deployment already has a BUFFER_API_KEY secret; remove it to manage the key here.", 409);
  await saveBufferKey(c.env, wsId(c), apiKey);
  const { status } = await syncBuffer(c.env, wsId(c));
  return c.json(status, status.state === "connected" ? 200 : 400);
});

autopilotRoutes.delete("/buffer/key", write, noDemo, async (c) => {
  await clearBufferKey(c.env, wsId(c));
  return c.json({ ok: true });
});

autopilotRoutes.post("/buffer/verify", write, async (c) => {
  const { status } = await syncBuffer(c.env, wsId(c));
  return c.json(status, status.state === "connected" ? 200 : 400);
});

autopilotRoutes.get("/buffer/channels", read, async (c) => c.json({ items: (await import("../lib/buffer")).channelsFromDb(c.env, wsId(c)) }));

/* -------------------------------- automation -------------------------------- */

autopilotRoutes.get("/automation", read, async (c) => c.json(await getAutomation(c.env, wsId(c))));

autopilotRoutes.put("/automation", write, noDemo, async (c) => {
  const body = await c.req.json<Partial<AutomationSettingsDTO>>().catch((): any => ({}));
  const current = await getAutomation(c.env, wsId(c));
  const next: AutomationSettingsDTO = {
    mode: body.mode === "automatic" ? "automatic" : "approval",
    autoPublish: !!body.autoPublish,
    maxPerDay: Math.max(1, Math.min(Number(body.maxPerDay) || current.maxPerDay, 20)),
    channelIds: Array.isArray(body.channelIds) ? body.channelIds.map(String).slice(0, 30) : current.channelIds,
    sourceIds: Array.isArray(body.sourceIds) ? body.sourceIds.map(String).slice(0, 100) : current.sourceIds,
    captionStyle: CONTENT_STYLES.some((s) => s.id === body.captionStyle) ? (body.captionStyle as ContentStyle) : current.captionStyle,
    hoursStart: Math.max(0, Math.min(Number(body.hoursStart ?? current.hoursStart), 23)),
    hoursEnd: Math.max(0, Math.min(Number(body.hoursEnd ?? current.hoursEnd), 23)),
    timezone: str(body.timezone, 60) || current.timezone,
  };
  await saveAutomation(c.env, wsId(c), next);
  return c.json(next);
});

/* ----------------------------------- agent ---------------------------------- */

autopilotRoutes.post("/agent/run", write, async (c) => {
  const body = await c.req.json<{ instruction?: string; sourceIds?: string[]; channelIds?: string[] }>().catch((): any => ({}));
  const instruction = str(body.instruction, 2000);
  if (!instruction) return bad(c, "Type an instruction");
  const task = await runAgent(c.env, wsId(c), c.var.user.id, c.req.url, {
    instruction,
    sourceIds: Array.isArray(body.sourceIds) ? body.sourceIds.map(String) : undefined,
    channelIds: Array.isArray(body.channelIds) ? body.channelIds.map(String) : undefined,
  });
  return c.json(task, task.status === "failed" ? 422 : 200);
});

autopilotRoutes.post("/agent/parse", read, async (c) => {
  const body = await c.req.json<{ instruction?: string }>().catch((): any => ({}));
  return c.json(parseInstruction(str(body.instruction, 2000)));
});

autopilotRoutes.get("/agent/tasks", read, async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM agent_tasks WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 30")
    .bind(wsId(c))
    .all<{ id: string; instruction: string; intent: string; status: AgentTaskDTO["status"]; steps: string; result: string | null; error: string | null; created_at: number; updated_at: number }>();
  return c.json({
    items: results.map((r) => ({
      id: r.id,
      instruction: r.instruction,
      intent: r.intent,
      status: r.status,
      steps: parseJson(r.steps, []),
      result: r.result,
      error: r.error,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })) satisfies AgentTaskDTO[],
  });
});

/* --------------------------------- diagnostics -------------------------------- */

autopilotRoutes.get("/diagnostics", read, async (c) => {
  const workspaceId = wsId(c);
  const checks: DiagnosticsDTO["checks"] = [];
  try {
    const row = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM celebrity_sources WHERE workspace_id = ?").bind(workspaceId).first<{ n: number }>();
    checks.push({ id: "d1", label: "Cloudflare D1 database", ok: true, detail: `Reachable; ${row?.n ?? 0} celebrity source(s).` });
  } catch (err) {
    checks.push({ id: "d1", label: "Cloudflare D1 database", ok: false, detail: safeError(err) });
  }
  checks.push({
    id: "storage",
    label: "Media storage",
    ok: true,
    detail: c.env.MEDIA
      ? "R2 bucket configured: uploads, URL imports and thumbnails are available."
      : "Zero-cost mode (no R2 bucket): uploads are disabled. Media is linked from public HTTPS URLs and published from there.",
  });
  const ai = await getAiConfig(c.env, workspaceId);
  checks.push({ id: "ai", label: "AI content provider", ok: !!ai, detail: ai ? `${ai.provider} · ${ai.model}` : "Not configured. Captions stay disabled until a key is added." });
  const buffer = await readBufferKey(c.env, workspaceId);
  const { bufferStatus } = await import("../lib/buffer");
  const status = await bufferStatus(c.env, workspaceId);
  checks.push({
    id: "buffer",
    label: "Buffer publishing",
    ok: status.state === "connected",
    detail: buffer ? `${status.state.replace(/_/g, " ")}${status.message ? ` — ${status.message}` : ""}` : "No Buffer key yet. Content preparation still works.",
  });
  const sources = await listSources(c.env, workspaceId, []);
  const withFeeds = sources.filter((s) => s.rss_url).length;
  checks.push({
    id: "sources",
    label: "Discovery sources",
    ok: withFeeds > 0,
    detail: withFeeds ? `${withFeeds} of ${sources.length} source(s) have a public feed URL.` : "Add an RSS/Atom feed URL to a celebrity source to discover posts.",
  });
  checks.push({
    id: "media",
    label: "Buffer media delivery",
    ok: !!(c.env.MEDIA_PUBLIC_URL || c.env.PUBLIC_URL || !c.env.MEDIA),
    detail: !c.env.MEDIA
      ? "Linked media is served from its own public URL, so Buffer fetches it without going through this Worker."
      : c.env.MEDIA_PUBLIC_URL
        ? "MEDIA_PUBLIC_URL is set: Buffer can fetch media directly from R2."
        : c.env.PUBLIC_URL
          ? "PUBLIC_URL is set: signed media links will be used."
          : "Set PUBLIC_URL (or MEDIA_PUBLIC_URL) so Buffer can fetch media URLs.",
  });
  return c.json({ checks } satisfies DiagnosticsDTO);
});

/* ------------------------------ recent activity ------------------------------ */

autopilotRoutes.get("/autopilot/history", read, async (c) => {
  const status = c.req.query("status");
  return c.json({ items: await postRows(c.env, wsId(c), c.req.url, status, 200) });
});
