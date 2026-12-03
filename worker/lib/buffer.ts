import type { BufferChannelDTO, BufferStatusDTO } from "../../shared/autopilot";
import { decryptJson, encryptJson } from "./crypto";
import { BUFFER_SETTING, safeError } from "./autopilot";
import { errorMessage, now } from "./util";

/**
 * Buffer's current GraphQL API (https://developers.buffer.com). One endpoint, bearer API key.
 * Deliberately no REST api.bufferapp.com calls: that API is deprecated.
 */
export const BUFFER_ENDPOINT = "https://api.buffer.com";

export interface BufferKey {
  apiKey: string;
  organizationIds: string[];
  savedAt: number;
  lastCheckedAt?: number;
  lastError?: string | null;
}

export class BufferError extends Error {
  status: number;
  kind: "auth" | "permission" | "rate_limit" | "graphql" | "network";
  constructor(message: string, status = 0, kind: BufferError["kind"] = "graphql") {
    super(message);
    this.status = status;
    this.kind = kind;
  }
}

export async function readBufferKey(env: Env, workspaceId: string): Promise<{ key: BufferKey; fromSecret: boolean } | null> {
  if (env.BUFFER_API_KEY) {
    return { key: { apiKey: env.BUFFER_API_KEY, organizationIds: [], savedAt: 0 }, fromSecret: true };
  }
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(BUFFER_SETTING(workspaceId)).first<{ value: string }>();
  if (!row) return null;
  try {
    return { key: await decryptJson<BufferKey>(env, row.value), fromSecret: false };
  } catch {
    return null;
  }
}

/** Store the key encrypted with the instance AES key. It is never returned to the browser or logged. */
export async function saveBufferKey(env: Env, workspaceId: string, apiKey: string, organizationIds: string[] = []): Promise<void> {
  const existing = await readBufferKey(env, workspaceId);
  const value = await encryptJson(env, {
    apiKey,
    organizationIds,
    savedAt: existing?.key.savedAt ?? now(),
    lastCheckedAt: existing?.key.lastCheckedAt,
    lastError: null,
  } satisfies BufferKey);
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(BUFFER_SETTING(workspaceId), value)
    .run();
}

export async function clearBufferKey(env: Env, workspaceId: string): Promise<void> {
  await env.DB.prepare("DELETE FROM settings WHERE key = ?").bind(BUFFER_SETTING(workspaceId)).run();
  await env.DB.prepare("DELETE FROM buffer_channels WHERE workspace_id = ?").bind(workspaceId).run();
}

async function markChecked(env: Env, workspaceId: string, key: BufferKey, fromSecret: boolean, error: string | null) {
  if (fromSecret) return;
  try {
    await env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .bind(BUFFER_SETTING(workspaceId), await encryptJson(env, { ...key, lastCheckedAt: now(), lastError: error } satisfies BufferKey))
      .run();
  } catch {
    // Checking status must succeed even when the settings write fails.
  }
}

async function graphql<T>(apiKey: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BUFFER_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ query, variables }),
      // Workers supports only "follow" and "manual" (no "error").
      redirect: "manual",
    });
  } catch (err) {
    throw new BufferError(`Could not reach Buffer: ${errorMessage(err)}`, 0, "network");
  }
  if (res.status === 401 || res.status === 403) {
    throw new BufferError(res.status === 401 ? "Buffer rejected the API key (invalid or revoked)." : "This Buffer key lacks the required permissions.", res.status, res.status === 401 ? "auth" : "permission");
  }
  if (res.status === 429) {
    const retry = Number(res.headers.get("retry-after") ?? 0);
    throw new BufferError(`Buffer rate limit reached${retry ? `, retry in ${retry}s` : ""}.`, 429, "rate_limit");
  }
  const text = await res.text();
  let body: { data?: T; errors?: { message?: string }[] };
  try {
    body = JSON.parse(text);
  } catch {
    throw new BufferError(`Buffer returned an unreadable response (${res.status}).`, res.status, "graphql");
  }
  if (!res.ok && !body.errors) throw new BufferError(`Buffer request failed (${res.status}).`, res.status, "graphql");
  if (body.errors?.length) throw new BufferError(body.errors.map((e) => e.message ?? "GraphQL error").join("; ").slice(0, 500), res.status, "graphql");
  if (!body.data) throw new BufferError("Buffer returned no data.", res.status, "graphql");
  return body.data;
}

export async function listOrganizations(apiKey: string): Promise<{ id: string; name: string }[]> {
  const data = await graphql<{ account?: { organizations?: { id: string; name?: string }[] } }>(
    apiKey,
    `query AutopilotOrganizations { account { organizations { id name } } }`,
  );
  return (data.account?.organizations ?? []).map((o) => ({ id: o.id, name: o.name ?? o.id }));
}

export async function listChannels(apiKey: string, organizationId: string) {
  const data = await graphql<{
    channels?: { id: string; name: string; service: string; avatar?: string; isQueuePaused?: boolean }[];
  }>(
    apiKey,
    `query AutopilotChannels($organizationId: OrganizationId!) {
       channels(input: { organizationId: $organizationId }) {
         id name service avatar isQueuePaused
       }
     }`,
    { organizationId },
  );
  return (data.channels ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    service: c.service,
    avatar: c.avatar ?? null,
    isQueuePaused: !!c.isQueuePaused,
  }));
}

export interface CreateBufferPostInput {
  channelId: string;
  text: string;
  dueAt?: number | null;
  media?: { url: string; kind: "image" | "video" }[];
  /** addToQueue lets Buffer pick its next slot; customScheduled needs dueAt. */
  mode?: "addToQueue" | "customScheduled";
}

export interface CreateBufferPostResult {
  id: string;
  status: string;
  dueAt: string | null;
}

/** One mutation per channel, as Buffer's API requires. */
export async function createBufferPost(apiKey: string, input: CreateBufferPostInput): Promise<CreateBufferPostResult> {
  const assets = (input.media ?? []).map((m) => (m.kind === "video" ? { video: { url: m.url } } : { image: { url: m.url } }));
  const variables = {
    input: {
      channelId: input.channelId,
      text: input.text,
      schedulingType: "automatic",
      mode: input.mode ?? (input.dueAt ? "customScheduled" : "addToQueue"),
      ...(input.dueAt ? { dueAt: new Date(input.dueAt).toISOString() } : {}),
      ...(assets.length ? { assets } : {}),
    },
  };
  const data = await graphql<{
    createPost?: {
      __typename?: string;
      post?: { id: string; status?: string; dueAt?: string | null };
      message?: string;
    };
  }>(
    apiKey,
    `mutation AutopilotCreatePost($input: CreatePostInput!) {
       createPost(input: $input) {
         ... on PostActionSuccess { post { id status dueAt } }
         ... on MutationError { message }
       }
     }`,
    variables,
  );
  const result = data.createPost;
  if (!result?.post?.id) throw new BufferError(result?.message ?? "Buffer did not create the post.", 0, "graphql");
  return { id: result.post.id, status: result.post.status ?? "scheduled", dueAt: result.post.dueAt ?? null };
}

/** Status synchronisation for one Buffer post. */
export async function getBufferPost(apiKey: string, id: string): Promise<{ id: string; status: string; dueAt: string | null } | null> {
  const data = await graphql<{ post?: { id: string; status?: string; dueAt?: string | null } | null }>(
    apiKey,
    `query AutopilotPost($id: PostId!) { post(input: { id: $id }) { id status dueAt } }`,
    { id },
  );
  if (!data.post) return null;
  return { id: data.post.id, status: data.post.status ?? "unknown", dueAt: data.post.dueAt ?? null };
}

export async function channelsFromDb(env: Env, workspaceId: string): Promise<BufferChannelDTO[]> {
  const { results } = await env.DB.prepare("SELECT * FROM buffer_channels WHERE workspace_id = ? ORDER BY service, name")
    .bind(workspaceId)
    .all<{ id: string; organization_id: string; name: string; service: string; avatar: string | null; is_queue_paused: number; synced_at: number }>();
  return results.map((r) => ({
    id: r.id,
    organizationId: r.organization_id,
    name: r.name,
    service: r.service,
    avatar: r.avatar,
    isQueuePaused: !!r.is_queue_paused,
    syncedAt: r.synced_at,
  }));
}

/** Full connection check: verifies the key, discovers organisations and caches channels. */
export async function syncBuffer(env: Env, workspaceId: string): Promise<{ status: BufferStatusDTO; organizations: { id: string; name: string }[] }> {
  const stored = await readBufferKey(env, workspaceId);
  if (!stored) {
    return { organizations: [], status: { state: "awaiting_key", fromSecret: false, message: "Add a Buffer API key to enable publishing.", organizations: [], channels: [], lastCheckedAt: null } };
  }
  const { key, fromSecret } = stored;
  try {
    const organizations = await listOrganizations(key.apiKey);
    const t = now();
    const statements: D1PreparedStatement[] = [];
    for (const org of organizations) {
      const channels = await listChannels(key.apiKey, org.id);
      for (const ch of channels) {
        statements.push(
          env.DB.prepare(
            `INSERT INTO buffer_channels (workspace_id, id, organization_id, name, service, avatar, is_queue_paused, synced_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(workspace_id, id) DO UPDATE SET organization_id = excluded.organization_id, name = excluded.name,
               service = excluded.service, avatar = excluded.avatar, is_queue_paused = excluded.is_queue_paused, synced_at = excluded.synced_at`,
          ).bind(workspaceId, ch.id, org.id, ch.name, ch.service, ch.avatar, ch.isQueuePaused ? 1 : 0, t),
        );
      }
    }
    if (statements.length) await env.DB.batch(statements);
    await markChecked(env, workspaceId, { ...key, organizationIds: organizations.map((o) => o.id) }, fromSecret, null);
    const channels = await channelsFromDb(env, workspaceId);
    return {
      organizations,
      status: {
        state: "connected",
        fromSecret,
        message: `Connected to ${organizations.length} organization${organizations.length === 1 ? "" : "s"} and ${channels.length} channel${channels.length === 1 ? "" : "s"}.`,
        organizations,
        channels,
        lastCheckedAt: t,
      },
    };
  } catch (err) {
    const e = err instanceof BufferError ? err : new BufferError(safeError(err), 0, "network");
    await markChecked(env, workspaceId, key, fromSecret, e.message).catch(() => undefined);
    const state: BufferStatusDTO["state"] = e.kind === "auth" ? "invalid" : e.kind === "permission" ? "permission_error" : "failed";
    return {
      organizations: [],
      status: { state, fromSecret, message: e.message, organizations: [], channels: await channelsFromDb(env, workspaceId), lastCheckedAt: now() },
    };
  }
}

/** Status for the settings page, without making a network call. */
export async function bufferStatus(env: Env, workspaceId: string): Promise<BufferStatusDTO> {
  const stored = await readBufferKey(env, workspaceId);
  if (!stored) {
    return { state: "disconnected", fromSecret: false, message: "Buffer is not connected. Prepare content now and connect later.", organizations: [], channels: [], lastCheckedAt: null };
  }
  const channels = await channelsFromDb(env, workspaceId);
  const lastError = stored.key.lastError ?? null;
  const state: BufferStatusDTO["state"] = lastError ? (/key/i.test(lastError) ? "invalid" : "failed") : channels.length ? "connected" : "awaiting_key";
  return {
    state,
    fromSecret: stored.fromSecret,
    message: lastError ?? (channels.length ? `Connected, ${channels.length} channel${channels.length === 1 ? "" : "s"} available.` : "Key saved. Press Verify to discover channels."),
    organizations: [],
    channels,
    lastCheckedAt: stored.key.lastCheckedAt ?? null,
  };
}

export async function requireBuffer(env: Env, workspaceId: string): Promise<string> {
  const stored = await readBufferKey(env, workspaceId);
  if (!stored) throw new BufferError("Connect Buffer first: add an API key in Buffer Integration.", 400, "auth");
  return stored.key.apiKey;
}
