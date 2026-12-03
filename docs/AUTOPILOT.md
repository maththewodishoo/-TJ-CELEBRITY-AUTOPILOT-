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
| `PUBLIC_URL` | var | Public origin for links and redirects. |
| `MEDIA_PUBLIC_URL` | var (optional) | R2 custom media domain, only when you bind a bucket. |
| `BUFFER_API_KEY` | secret (optional) | Instance-wide Buffer key. Without it, each workspace stores its own encrypted key. |
| `PREVIEW_HOST` | var (development only) | One public preview hostname allowed by the CSRF same-origin check behind a dev proxy. Never set in production. |

Nothing else is required. AI keys and Buffer keys are per workspace unless `BUFFER_API_KEY` is set.

## Database

`migrations/0024_autopilot.sql` adds `celebrity_sources`, `discovered_posts`, `ai_captions`, `autopilot_posts`,
`buffer_channels`, `automation_settings` and `agent_tasks`. Migrations apply automatically on the first request
(`worker/lib/migrate.ts`); no manual command is required.

## Deploy

Everything deploys to **your own Cloudflare account on the Workers Free plan**. The committed `wrangler.jsonc` binds
**no R2 bucket and no Cloudflare Images** (both need a paid subscription), so deployment never asks for a card or a
subscription: D1, Workflows, Worker requests and the 5-minute cron are all Free-plan products. Media is **linked** from
public HTTPS URLs instead of uploaded (see [Zero-cost mode](#zero-cost-mode-no-r2)). The only things that need you are
the Cloudflare login, an optional Buffer API key and an optional AI provider key.

### Option A — one tap from an iPhone (recommended)

1. Open this link in Safari on the phone (Cloudflare account, free):
   <https://deploy.workers.cloudflare.com/?url=https://github.com/maththewodishoo/-TJ-CELEBRITY-AUTOPILOT->
   The button copies the repository's default branch, `main` (the zero-cost commit `c596804` or newer), so there is no
   branch or commit to pick. The same button is at the top of [README.md](../README.md#deploy-free-no-r2-no-card).
2. Authorise GitHub + Cloudflare when asked. Cloudflare copies the repository to your GitHub, creates the Worker, the
   D1 database and the Workflow, then builds and deploys it. No R2 bucket, Images product or payment method is needed.
3. Wait for **Success**, then tap the `https://postflare.<your-subdomain>.workers.dev` URL it shows.
4. Create the first user (that account becomes the instance admin) and a workspace.
5. Add the app to the iPhone home screen: **Share → Add to Home Screen** (it is an installable PWA).
6. Open **System Diagnostics** — database and storage checks should pass before you add any API key.

The database schema, including `migrations/0024_autopilot.sql`, is applied automatically on the first request.

### Option B — Cloudflare dashboard, connect the GitHub repo

Use this if the button refuses the repository (for example because it is private).

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Import a repository** → pick
   `maththewodishoo/-TJ-CELEBRITY-AUTOPILOT-`, branch `main`.
2. Build command: `npm run build`. Deploy command: `npx wrangler deploy`.
3. Deploy. Wrangler provisions the D1 database (`postflare`) and the Workflow from the bindings in `wrangler.jsonc`,
   because no resource ids are committed. There is no R2 binding to provision.
4. Open the `*.workers.dev` URL, create the admin, run **System Diagnostics**.

### Option C — from a computer with a terminal

```sh
npm ci
npm run typecheck && npm test     # 90 files / 1,342 tests
npm run build
npx wrangler login                 # browser authorization, once
npx wrangler deploy                # provisions D1 + Workflow on first deploy (no R2, no card)
```

`wrangler.local.jsonc` is optional and git-ignored: copy `wrangler.local.example.jsonc` only if you want a custom
domain or `PUBLIC_URL`. Never copy the local `PREVIEW_HOST` value into a production config — it is a development-only
CSRF allowance.

### Zero-cost mode (no R2)

This is the default and the only mode the committed config uses. The app runs entirely on Free-plan products and never
asks for an R2 subscription, Images, or any payment method.

- **Media library:** holds images and videos **linked by public HTTPS URL** (`POST /api/media/link`, or **Media → Link
  media URL**). The file stays on the site that hosts it; D1 stores the URL, filename, type and alt text.
- **Uploads are disabled, honestly:** every upload endpoint (`POST /api/media`, `/api/media/from-url`,
  `/api/media/multipart`, upload links) answers **503** with `no_media_storage` and an explanation. Nothing is stored or
  reported as uploaded.
- **Discovery:** works normally. Importing a discovered item marks it `owned`/`permitted` first (unchanged) and then
  **links** its media URL instead of downloading it; the response reports `"mode": "link"`.
- **Captions, approval queue, scheduling, automation and Buffer publishing:** unchanged. Buffer receives the external
  media URL and fetches the file itself, so no Worker request or R2 read is involved.
- **Thumbnails:** none (no Images binding); the original URL is shown and `thumbUrl` is `null`.
- **Diagnostics** reports `Media storage: Zero-cost mode (no R2 bucket)` and says uploads are disabled.
- **Hosting requirement for linked files:** the URL must stay publicly reachable without cookies or sign-in, and must
  be an `https://` address on a public host. Private/loopback addresses and non-media file types are rejected.

To turn uploads on later (requires an R2 subscription): uncomment the `r2_buckets` and `images` entries at the bottom
of `wrangler.jsonc`, redeploy, then set `PUBLIC_URL` (or a custom media domain in `MEDIA_PUBLIC_URL`). No code change is
needed — the app detects the `MEDIA` binding and switches back to storing files.

### What gets created

| Resource | Config binding | Created by | Free-plan allowance |
| --- | --- | --- | --- |
| Worker + static assets | `ASSETS` | deploy | 100,000 requests/day |
| D1 database `postflare` | `DB` | first deploy (auto) | 5 GB, 5M rows read/day, 100k rows written/day |
| Workflow `postflare-publish` | `PUBLISH_WORKFLOW` | first deploy (auto) | free plan: 3,000 steps/day, 1 GB state |
| Cron `*/5 * * * *` | — | deploy | 1 of the 5 free cron triggers |
| ~~R2 bucket / Images~~ | — | **not bound** | needs a paid subscription: uploads stay off |

Optional, all free: `SECRET_KEY` (secret, recommended before connecting accounts), `PUBLIC_URL` (var, defaults to the
request origin), `MEDIA_PUBLIC_URL` (var), `SETUP_TOKEN` (secret), `BUFFER_API_KEY` (secret), `DEMO_MODE`,
`UPDATE_CHECK`. Set secrets with `npx wrangler secret put NAME`, or in the dashboard under the Worker → **Settings →
Variables and Secrets** — no local computer needed.

### Connect Buffer (the publishing engine)

Only needed when you are ready to publish; the app is fully usable without it.

1. Create an API key at <https://publish.buffer.com/settings/api> (an API key, never your Buffer password). Buffer's
   own free plan is enough to test with one channel.
2. Open **Buffer Integration**, paste the key, press **Save**, then **Verify**. The key is encrypted with the instance
   AES key in D1 and is never returned to the browser or logged.
3. **Connected Channels** now lists the Buffer channels of every organisation on the key. Pick the ones automation may
   use in **Automation Rules**.
4. Buffer fetches media by URL, so posts with media need a reachable origin: the `workers.dev` URL works as-is
   (`PUBLIC_URL` unset uses the request origin); with a custom domain set `PUBLIC_URL` to it.

Nothing is published until you approve a post in **Publishing Queue** (default **approval** mode), or until you switch
**Automation Rules** to automatic. Unresolved media permissions are never auto-published.

### Connect an AI provider (captions)

**AI Providers** accepts any OpenAI-compatible `/chat/completions` endpoint. Free options are built in as presets:
**Groq** (`llama-3.3-70b-versatile`, free tier) and **OpenRouter** (`meta-llama/llama-3.1-8b-instruct:free`). Paste the
key, **Save provider**, then **Test connection**. Without a key, captioning is disabled and labelled; no placeholder
caption is ever stored, and the rest of the app still works.

### Free-tier notes

- The 100,000 daily Worker requests are shared with Workflows; a personal autopilot uses a tiny fraction.
- Discovery fetches one public RSS/Atom feed per source per run; no scraping, no headless browser, so no extra cost.
- No R2 and no Images binding is configured, so there are no storage charges of any kind.
- Linked media is not counted or stored by Postflare; only the URL row lives in D1 (a few hundred bytes each).
- The media retention sweep ignores linked media (it has nothing to delete) and still cleans up uploads if you bind R2.
- Postflare's optional email sign-in links need Workers Paid for arbitrary addresses; they are off by default and not
  needed for this app.

### What still requires your authorisation

- Signing in to Cloudflare and authorising the repository (Option A/B/C above).
- A Buffer API key before real publishing can be verified.
- An AI provider key before real caption generation can be verified.

No credential was available in the build environment, so no deployment or real Buffer publish was performed there. The
deployment configuration itself was verified with a production build and `wrangler deploy --dry-run` (see below).

## Deployment verification (2026-12-03)

- `npm run typecheck` — clean.
- `npm test` — **90 files / 1,342 tests passed**, including the 12 autopilot tests.
- `npm run build` + `npx wrangler deploy --dry-run` — bundle resolves the Free-plan bindings only:
  `PUBLISH_WORKFLOW`, `DB`, `ASSETS` (no `MEDIA`, no `IMAGES`).
- Migrations `0024_autopilot.sql` and `0025_external_media.sql` are in the committed tree and are applied
  automatically by `worker/lib/migrate.ts`.
- No files were deleted relative to the base commit; existing Postflare features are untouched.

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
- Zero-cost mode cannot accept file uploads: without an R2 bucket the media library links public URLs instead. If a
  linked file is deleted or made private by its host, publishing that post fails with a clear error from Buffer.
- No Cloudflare credentials were available here, so no production deployment was performed from this workspace.
