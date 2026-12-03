# TJ Celebrity Content Autopilot

Discover. Create. Automate. Publish.

This is a Postflare fork with an autopilot layer on top of the existing scheduler. The autopilot owns celebrity
sources, permitted-feed discovery, authorised media import, AI captions, approval/automatic modes, agent task history
and Buffer publishing. Existing Postflare features (accounts, composer, calendar, analytics, media library, API, MCP)
still work and are unchanged.

## What works without credentials

- Dashboard numbers (all read from D1).
- Celebrity source management and public RSS/Atom discovery.
- Reuse-permission tracking; media is never downloaded before permission is confirmed.
- Authorised media import to R2.
- Caption editing, draft preparation, approval queue, calendar and automation settings.
- Agent tasks and their persistent step history.
- System diagnostics.

AI caption generation requires an OpenAI-compatible provider. Publishing requires a Buffer API key. Neither is needed
to open or use the rest of the app.

## Buffer

Buffer's current GraphQL API is used (not the deprecated REST API): `POST https://api.buffer.com` with
`Authorization: Bearer <key>`. The app sends:

- `query { account { organizations { id name } } }`
- `channels(input: { organizationId }) { id name service avatar isQueuePaused }`
- `createPost(input: { channelId, text, schedulingType: automatic, mode: addToQueue|customScheduled, dueAt, assets })`
  with `assets: [{ image: { url } }]` or `[{ video: { url } }]`, one mutation per channel.
- `post(input: { id }) { id status dueAt }` for status sync.

Post statuses are mapped from Buffer (`draft`, `scheduled`, `sending`, `sent`, `error`, `needs_approval`). A post is
only marked **published** when Buffer reports `sent`.

### Connect

1. Sign in, open **Buffer Integration**.
2. Create a key at <https://publish.buffer.com/settings/api> (never a Buffer password) and paste it.
3. The key is encrypted with the instance AES key in D1 and is never returned to the browser or logged.
4. Press **Verify**: organisations and channels are discovered from Buffer and cached.

Alternative: set the key once as a Worker secret (it then takes precedence and the UI field is disabled):

```sh
npx wrangler secret put BUFFER_API_KEY
```

Media delivery: Buffer fetches media by URL. Set `PUBLIC_URL` to the deployed origin (signed `/m/...` links) or
`MEDIA_PUBLIC_URL` to an R2 custom domain. Posts with private/unreachable media are rejected before submission.

## AI provider

Any OpenAI-compatible chat-completions endpoint works. Open **AI Providers**, choose a preset or enter a base URL and
model, paste the key and press **Test connection**. The key is encrypted at rest and only a masked hint is returned.
When no provider is configured, captioning is disabled and clearly labelled; no placeholder captions are stored.

## Automation

- **Approval** (default): the agent prepares posts as `pending_approval`; you approve, then submit to Buffer.
- **Automatic**: approved posts due on their schedule are submitted by the existing 5-minute cron, capped by
  `maxPerDay` and at most 3 per workspace per tick.

Unresolved permissions are never auto-published (publishing requires authorised, imported media).

## Environment and secrets

| Name | Type | Purpose |
| --- | --- | --- |
| `SECRET_KEY` | secret (optional) | Encrypts platform tokens, AI keys and the Buffer key. Generated in D1 when absent. |
| `PUBLIC_URL` | var | Public origin for signed media links and redirects. Required for Buffer media in production. |
| `MEDIA_PUBLIC_URL` | var (optional) | R2 custom media domain, used instead of signed Worker links. |
| `BUFFER_API_KEY` | secret (optional) | Instance-wide Buffer key. Without it, each workspace stores its own encrypted key. |
| `PREVIEW_HOST` | var (development only) | One public preview hostname allowed by the CSRF same-origin check behind a dev proxy. Never set in production. |

Nothing else is required. AI keys and Buffer keys are per workspace unless `BUFFER_API_KEY` is set.

## Database

`migrations/0024_autopilot.sql` adds `celebrity_sources`, `discovered_posts`, `ai_captions`, `autopilot_posts`,
`buffer_channels`, `automation_settings` and `agent_tasks`. Migrations apply automatically on the first request
(`worker/lib/migrate.ts`); no manual command is required.

## Deploy

```sh
npm ci
npm run typecheck
npm run build
npx wrangler login          # local machine, browser
npx wrangler d1 create postflare
npx wrangler r2 bucket create postflare-media
# put the returned database_id in wrangler.local.jsonc (copy wrangler.local.example.jsonc)
npx wrangler deploy
npx wrangler secret put PUBLIC_URL   # or set it under vars
```

The generic `wrangler.jsonc` stays account-agnostic (no ids). Deploys need the owner's Cloudflare account; nothing in
this repository deploys itself to an unrelated account.

## Discovery, permission and copyright

Discovery fetches only public RSS/Atom feeds configured on a source. It does not log in, scrape behind anti-bot
protections or bypass access controls. Feed items are stored as metadata (URL, description, date, media URL) with
`permission = unverified`. Media is downloaded **only** after the operator marks the item `owned` or `permitted`, and
only the operator can do that. Denied or unverified items keep their original URL and metadata but are never imported
or published.

## Known limitations

- Discovery is feed-based. No unofficial Instagram/TikTok/X scraping is implemented (by design).
- Video duration is not probed in the Worker (no ffprobe); imports validate MIME type and size instead.
- Buffer's platform-specific post types (reels, stories, YouTube metadata) are not exposed yet; text + one media asset
  per post is supported.
- Buffer compatibility is verified against the documented GraphQL schema and mocked responses. A real account has not
  been connected from this environment.
- Agent intent parsing is deterministic (rule-based). It handles the documented commands and reports unknown
  instructions instead of guessing.
- No Cloudflare credentials were available here, so no production deployment was performed from this workspace.
