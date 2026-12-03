import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import worker from "../../worker/index";
import { isSafePublicUrl, parseFeed } from "../../worker/lib/autopilot";
import { parseInstruction } from "../../worker/lib/agent";
import { createBufferPost } from "../../worker/lib/buffer";
import { hashPassword } from "../../worker/lib/crypto";
import { ensureSchema } from "../../worker/lib/migrate";
import { ORIGIN, sessionCookie, type Client } from "./helpers";

// Own D1 (AUTOPILOT_DB). Network is mocked: public feed + Buffer GraphQL. No real key or social account is used.

const DB = env.AUTOPILOT_DB;
const E = { ...env, DB, DEMO_MODE: "false", PUBLIC_URL: ORIGIN } as unknown as Env;

async function call(client: Client | null, path: string, opts: { method?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = {};
  if (client?.cookie) headers.cookie = client.cookie;
  if (client?.ws) headers["x-workspace-id"] = client.ws;
  let body: BodyInit | undefined;
  if (opts.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  const ctx = createExecutionContext();
  const res = await worker.fetch!(new Request(`${ORIGIN}${path}`, { method: opts.method ?? (body ? "POST" : "GET"), headers, body }) as any, E, ctx);
  await waitOnExecutionContext(ctx);
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text, headers: res.headers };
}

const run = (sql: string, ...binds: unknown[]) => DB.prepare(sql).bind(...binds).run();

let owner: Client;
let stranger: Client;

const FEED = `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel>
<item><title>Red carpet look</title><link>https://news.example.com/red-carpet</link><description>A celebrated red carpet appearance.</description>
<pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate><media:content url="https://cdn.example.com/photo.jpg" type="image/jpeg"/></item>
<item><title>Backstage video</title><link>https://news.example.com/backstage</link><description>Backstage moments.</description>
<pubDate>Mon, 30 Nov 2026 09:00:00 GMT</pubDate><enclosure url="https://cdn.example.com/clip.mp4" type="video/mp4"/></item>
</channel></rss>`;

beforeAll(async () => {
  await ensureSchema(DB);
  const t = Date.now();
  for (const [id, email] of [
    ["usr_ap_owner", "ap-owner@example.com"],
    ["usr_ap_other", "ap-other@example.com"],
  ] as const) {
    await run(
      "INSERT INTO users (id, email, name, password_hash, role_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'role_instance_member', 'active', ?, ?)",
      id,
      email,
      id,
      await hashPassword("password123"),
      t,
      t,
    );
  }
  await DB.batch([
    DB.prepare("INSERT INTO workspaces (id, name, created_at, updated_at) VALUES ('ws_ap_a', 'A', ?, ?), ('ws_ap_b', 'B', ?, ?)").bind(t, t, t, t),
    DB.prepare(
      "INSERT INTO workspace_members (workspace_id, user_id, role_id, created_at) VALUES ('ws_ap_a', 'usr_ap_owner', 'role_ws_owner', ?), ('ws_ap_b', 'usr_ap_other', 'role_ws_owner', ?)",
    ).bind(t, t),
  ]);
  const login = async (email: string, ws: string): Promise<Client> => {
    const res = await call(null, "/api/auth/login", { body: { email, password: "password123" } });
    expect(res.status, res.text).toBe(200);
    return { cookie: sessionCookie(res.headers)!, ws };
  };
  owner = await login("ap-owner@example.com", "ws_ap_a");
  stranger = await login("ap-other@example.com", "ws_ap_b");
});

afterEach(() => vi.restoreAllMocks());

describe("feed parsing and instruction parsing", () => {
  it("reads RSS items, media kinds and dates", () => {
    const items = parseFeed(FEED);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ url: "https://news.example.com/red-carpet", mediaUrl: "https://cdn.example.com/photo.jpg", mediaKind: "image" });
    expect(items[1]).toMatchObject({ mediaUrl: "https://cdn.example.com/clip.mp4", mediaKind: "video" });
    expect(items[0].publishedAt).toBe(Date.parse("Tue, 01 Dec 2026 10:00:00 GMT"));
  });

  it("rejects private and non-http URLs (SSRF guard)", () => {
    for (const bad of ["http://localhost/feed", "http://127.0.0.1/x", "http://10.0.0.5/", "http://169.254.169.254/", "file:///etc/passwd", "ftp://example.com"]) {
      expect(isSafePublicUrl(bad), bad).toBe(false);
    }
    expect(isSafePublicUrl("https://news.example.com/feed.xml")).toBe(true);
  });

  it("maps natural-language instructions to real intents", () => {
    expect(parseInstruction("Find 20 recent posts from my saved sources and prepare captions")).toMatchObject({ intent: "discover", quantity: 20 });
    expect(parseInstruction("Schedule these posts across five days").intent).toBe("prepare_schedule");
    expect(parseInstruction("Show me all posts awaiting approval").intent).toBe("list_pending");
    expect(parseInstruction("Check whether my Buffer integration is configured").intent).toBe("buffer_status");
    expect(parseInstruction("Generate captions in an emotional storytelling style").intent).toBe("generate_captions");
  });
});

describe("sources and discovery", () => {
  let sourceId = "";

  it("creates a source scoped to the workspace", async () => {
    const res = await call(owner, "/api/celebrity-sources", {
      body: { name: "Test Celebrity", rssUrl: "https://news.example.com/feed.xml", verification: "verified" },
    });
    expect(res.status, res.text).toBe(201);
    sourceId = res.json.id;
    expect(res.json.name).toBe("Test Celebrity");
    const other = await call(stranger, "/api/celebrity-sources");
    expect(other.json.items).toHaveLength(0);
  });

  it("discovers feed items without downloading media", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(FEED, { headers: { "content-type": "application/xml" } }));
    const res = await call(owner, `/api/celebrity-sources/${sourceId}/discover`, { body: { limit: 20 } });
    expect(res.status, res.text).toBe(200);
    expect(res.json).toMatchObject({ added: 2, scanned: 2 });
    const list = await call(owner, "/api/discovered");
    expect(list.json.items).toHaveLength(2);
    expect(list.json.items.every((i: any) => i.permission === "unverified" && !i.importedMediaId)).toBe(true);
  });

  it("refuses to import media without confirmed reuse permission", async () => {
    const list = await call(owner, "/api/discovered");
    const res = await call(owner, `/api/discovered/${list.json.items[0].id}/import`, { method: "POST" });
    expect(res.status).toBe(400);
    expect(res.json.error).toMatch(/permission/i);
  });

  it("cannot touch another workspace's source", async () => {
    const res = await call(stranger, `/api/celebrity-sources/${sourceId}/discover`, { body: { limit: 5 } });
    expect(res.status).toBe(404);
  });

  it("reports real overview counts", async () => {
    const res = await call(owner, "/api/autopilot/overview");
    expect(res.status, res.text).toBe(200);
    expect(res.json).toMatchObject({ sources: 1, discovered: 2, eligibleMedia: 0, bufferState: "disconnected" });
  });
});

describe("Buffer GraphQL payloads", () => {
  it("sends Buffer's documented createPost input and parses the union", async () => {
    const calls: any[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const req = new Request(input as any, init);
      calls.push({ auth: req.headers.get("authorization"), body: await req.json() });
      return Response.json({ data: { createPost: { post: { id: "buf_1", status: "scheduled", dueAt: "2026-12-10T10:00:00.000Z" } } } });
    });
    const r = await createBufferPost("buf-key-test", {
      channelId: "chan_1",
      text: "Hello from the autopilot",
      dueAt: Date.UTC(2026, 11, 10, 10),
      media: [{ url: "https://cdn.example.com/photo.jpg", kind: "image" }],
      mode: "customScheduled",
    });
    expect(r).toEqual({ id: "buf_1", status: "scheduled", dueAt: "2026-12-10T10:00:00.000Z" });
    expect(calls[0].auth).toBe("Bearer buf-key-test");
    const inputSent = calls[0].body.variables.input;
    expect(inputSent).toMatchObject({ channelId: "chan_1", schedulingType: "automatic", mode: "customScheduled" });
    expect(inputSent.assets).toEqual([{ image: { url: "https://cdn.example.com/photo.jpg" } }]);
    expect(calls[0].body.query).toContain("PostActionSuccess");
  });

  it("reports an invalid key without storing anything", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("unauthorized", { status: 401 }));
    const res = await call(owner, "/api/buffer/key", { method: "PUT", body: { apiKey: "invalid-key-12345" } });
    expect(res.status).toBe(400);
    expect(res.json.state).toBe("invalid");
    const status = await call(owner, "/api/buffer");
    expect(status.json.state).not.toBe("connected");
  });
});

describe("agent", () => {
  it("records a real task and never fabricates a caption without an AI provider", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("photo.jpg")) return new Response(new Uint8Array(600).fill(2), { headers: { "content-type": "image/jpeg" } });
      if (url.endsWith("clip.mp4")) return new Response(new Uint8Array(600).fill(3), { headers: { "content-type": "video/mp4" } });
      return new Response(FEED, { headers: { "content-type": "application/xml" } });
    });
    // Authorise and import one item, so the agent reaches the caption step instead of stopping at permissions.
    const list = await call(owner, "/api/discovered");
    const item = list.json.items.find((i: any) => i.mediaKind === "image");
    await call(owner, `/api/discovered/${item.id}`, { method: "PATCH", body: { permission: "permitted" } });
    const imported = await call(owner, `/api/discovered/${item.id}/import`, { method: "POST" });
    expect(imported.status, imported.text).toBe(200);
    const res = await call(owner, "/api/agent/run", { body: { instruction: "Find 5 recent posts from my saved sources" } });
    expect(res.status, res.text).toBe(200);
    expect(res.json.intent).toBe("discover");
    expect(res.json.status).toBe("done");
    expect(res.json.steps.some((s: any) => /AI provider not configured/.test(s.label))).toBe(true);
    expect(res.json.result).toMatch(/needs an AI provider|authorised/i);
    const tasks = await call(owner, "/api/agent/tasks");
    expect(tasks.json.items[0].instruction).toContain("Find 5 recent posts");
  });

  it("lists pending approvals from the database", async () => {
    const res = await call(owner, "/api/agent/run", { body: { instruction: "Show me all posts awaiting approval" } });
    expect(res.status).toBe(200);
    expect(res.json.result).toMatch(/no posts awaiting approval/i);
  });
});
