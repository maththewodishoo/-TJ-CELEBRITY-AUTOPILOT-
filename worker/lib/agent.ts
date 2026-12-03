import type { AgentTaskDTO, ContentStyle } from "../../shared/autopilot";
import { CONTENT_STYLES } from "../../shared/autopilot";
import { generateCaptions } from "./ai";
import {
  type DiscoveredRow,
  type PostRow,
  type SourceRow,
  captionDto,
  discoveredDto,
  discoverForSource,
  getAiConfig,
  getAutomation,
  importDiscoveredMedia,
  mediaRef,
} from "./autopilot";
import { createBufferPost, requireBuffer } from "./buffer";
import { newId, now, parseJson } from "./util";

export type AgentIntent = "discover" | "generate_captions" | "prepare_schedule" | "buffer_status" | "list_pending" | "list_failed" | "help";

export interface ParsedInstruction {
  intent: AgentIntent;
  quantity: number;
  days: number;
  style: ContentStyle;
  schedule: boolean;
}

const num = (m: RegExpMatchArray | null, fallback: number) => (m ? Math.max(1, Math.min(100, Number(m[1]))) : fallback);

/**
 * Deterministic instruction parser. It understands the documented natural-language commands without needing an AI key,
 * so the agent works on a fresh deployment. Unmatched text gets a precise help reply, never a fake success.
 */
export function parseInstruction(text: string): ParsedInstruction {
  const t = text.toLowerCase();
  const quantity = num(t.match(/\b(\d{1,3})\b/), 20);
  const days = num(t.match(/\b(?:over|across|in|within)\s+(\d{1,2})\s+days?\b/) ?? t.match(/\b(\d{1,2})\s+days?\b/), 5);
  const styleMatch = CONTENT_STYLES.find((s) => t.includes(s.label.toLowerCase().split(" ")[0]));
  let style: ContentStyle = styleMatch?.id ?? "celebrity_fan";
  if (t.includes("emotional")) style = "emotional_storytelling";
  else if (t.includes("news")) style = "celebrity_news";
  else if (t.includes("professional")) style = "professional_commentary";
  else if (t.includes("trending") || t.includes("discussion")) style = "trending_discussion";
  else if (t.includes("informative")) style = "informative";

  if (/\b(buffer|connection|channel)\b/.test(t) && /\b(check|status|configured|connect)/.test(t)) return { intent: "buffer_status", quantity, days, style, schedule: false };
  if (/\b(failed|failures|errors)\b/.test(t)) return { intent: "list_failed", quantity, days, style, schedule: false };
  if (/\b(awaiting approval|pending approval|pending)\b/.test(t)) return { intent: "list_pending", quantity, days, style, schedule: false };
  // "prepare captions" is captioning; only scheduling language (or "prepare N posts", "for publication", "across N days") prepares a schedule.
  const wantsSchedule = /\b(schedule|queue)\b/.test(t) || /\bprepare\s+\d+\s+posts?\b/.test(t) || /\bfor publication\b/.test(t) || /\b(?:over|across|within)\s+\d+\s+days?\b/.test(t);
  if (wantsSchedule) return { intent: "prepare_schedule", quantity, days, style, schedule: true };
  if (/\b(find|discover|visit|search|recent|posts|videos|photographs|photos)\b/.test(t)) return { intent: "discover", quantity, days, style, schedule: false };
  if (/\b(captions?|descriptions?|hashtags?|content|copy)\b/.test(t)) return { intent: "generate_captions", quantity, days, style, schedule: false };
  return { intent: "help", quantity, days, style, schedule: false };
}

type Step = { at: number; label: string; status: string; detail?: string };

export interface RunAgentInput {
  instruction: string;
  sourceIds?: string[];
  channelIds?: string[];
}

export async function runAgent(env: Env, workspaceId: string, userId: string, requestUrl: string, input: RunAgentInput): Promise<AgentTaskDTO> {
  const parsed = parseInstruction(input.instruction);
  const id = newId("agt_");
  const started = now();
  const automation = await getAutomation(env, workspaceId);
  const sourceIds = input.sourceIds?.length ? input.sourceIds : automation.sourceIds;
  const steps: Step[] = [];
  const push = (label: string, detail?: string, status = "ok") => {
    steps.push({ at: now(), label, status, detail });
  };

  const finish = async (status: AgentTaskDTO["status"], result: string | null, error: string | null = null) => {
    const t = now();
    await env.DB.prepare(
      `INSERT INTO agent_tasks (id, workspace_id, instruction, intent, status, steps, result, error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(id, workspaceId, input.instruction, parsed.intent, status, JSON.stringify(steps), result, error, started, t)
      .run();
    return {
      id,
      instruction: input.instruction,
      intent: parsed.intent,
      status,
      steps,
      result,
      error,
      createdAt: started,
      updatedAt: t,
    } satisfies AgentTaskDTO;
  };

  try {
    if (parsed.intent === "help") {
      push("Instruction not recognised", "Try: “Find 20 authorised photographs from my saved sources”, “Generate captions for all eligible media”, “Schedule these posts over five days”, “Show me all posts awaiting approval” or “Check whether my Buffer integration is configured”.", "info");
      return finish("done", "I can discover content, generate captions, prepare schedules, report approvals/failures and check Buffer. Please rephrase using one of those actions.");
    }

    if (parsed.intent === "buffer_status") {
      const { bufferStatus } = await import("./buffer");
      const status = await bufferStatus(env, workspaceId);
      push("Checked Buffer connection", `${status.state}: ${status.message ?? ""}`);
      return finish("done", `Buffer is ${status.state.replace(/_/g, " ")}. ${status.message ?? ""}`);
    }

    if (parsed.intent === "list_pending" || parsed.intent === "list_failed") {
      const status = parsed.intent === "list_pending" ? "pending_approval" : "failed";
      const { results } = await env.DB.prepare("SELECT * FROM autopilot_posts WHERE workspace_id = ? AND status = ? ORDER BY created_at DESC LIMIT 50")
        .bind(workspaceId, status)
        .all<PostRow>();
      push(`Read ${results.length} ${status === "failed" ? "failed" : "pending"} post${results.length === 1 ? "" : "s"}`);
      if (!results.length) return finish("done", `There are no ${status === "failed" ? "failed" : "posts awaiting approval"}.`);
      const lines = results.map((r) => `• ${r.caption.slice(0, 90)}${r.caption.length > 90 ? "…" : ""}${r.error ? ` — ${r.error.slice(0, 80)}` : ""}`);
      return finish("done", `${results.length} ${status === "failed" ? "failed" : "awaiting approval"}:\n${lines.join("\n")}`);
    }

    if (parsed.intent === "discover" || parsed.intent === "generate_captions" || parsed.intent === "prepare_schedule") {
      // Step 1: sources
      const sources = await listSources(env, workspaceId, sourceIds);
      if (!sources.length) throw new Error("No celebrity sources yet. Add a source with a public feed URL first.");
      push(`Loaded ${sources.length} source${sources.length === 1 ? "" : "s"}`);

      // Step 2/3: discovery for discover & schedule (captions only reuses existing eligible media)
      if (parsed.intent !== "generate_captions") {
        let added = 0;
        for (const source of sources) {
          try {
            const remaining = Math.max(1, parsed.quantity - added);
            const r = await discoverForSource(env, workspaceId, source, Math.min(remaining, 50));
            added += r.added;
            push(`Discovered from ${source.name}`, r.message);
          } catch (err) {
            push(`Skipped ${source.name}`, err instanceof Error ? err.message : String(err), "warn");
          }
        }
        push(`Discovery complete`, `${added} new item${added === 1 ? "" : "s"} added (metadata only; reuse permission is still required).`);
      }

      // Step 4: eligible, authorised media
      const { results: candidates } = await env.DB.prepare(
        `SELECT * FROM discovered_posts WHERE workspace_id = ? AND permission IN ('owned','permitted') AND media_url IS NOT NULL AND imported_media_id IS NULL ORDER BY created_at DESC LIMIT ?`,
      )
        .bind(workspaceId, parsed.quantity)
        .all<DiscoveredRow>();
      const { results: alreadyImported } = await env.DB.prepare(
        `SELECT * FROM discovered_posts WHERE workspace_id = ? AND imported_media_id IS NOT NULL ORDER BY created_at DESC LIMIT ?`,
      )
        .bind(workspaceId, parsed.quantity)
        .all<DiscoveredRow>();
      if (!candidates.length && !alreadyImported.length) {
        return finish(
          "done",
          `Discovered content is stored, but no item is authorised for reuse yet. Open Content Discovery and mark the media you own or have permission to use, then run this again. Nothing was downloaded.`,
        );
      }

      let imported = 0;
      for (const row of candidates) {
        try {
          await importDiscoveredMedia(env, workspaceId, userId, row, requestUrl);
          imported++;
        } catch (err) {
          push(`Could not import ${row.url}`, err instanceof Error ? err.message : String(err), "warn");
        }
      }
      if (imported) push(`Imported authorised media`, `${imported} file${imported === 1 ? "" : "s"} stored in R2`);
      const pool = [...(await eligibleRows(env, workspaceId, parsed.quantity))];
      push(`Eligible media ready`, `${pool.length} item${pool.length === 1 ? "" : "s"}`);

      // Step 5: captions for eligible media that have none
      const cfg = await getAiConfig(env, workspaceId);
      if (!cfg) {
        push("AI provider not configured", "Captions were skipped. Configure a provider in AI Providers; nothing was fabricated.", "warn");
        return finish("done", `Prepared ${pool.length} authorised item${pool.length === 1 ? "" : "s"}. Caption generation needs an AI provider: open AI Providers to add one.`);
      }
      const style = parsed.style;
      let captions = 0;
      for (const row of pool) {
        const source = sources.find((s) => s.id === row.source_id);
        try {
          await createCaption(env, workspaceId, cfg, {
            mediaId: row.imported_media_id,
            discoveredId: row.id,
            style,
            celebrityName: source?.name ?? "celebrity",
            sourceUrl: row.url,
            description: row.description,
            mediaKind: row.media_kind === "video" ? "video" : row.media_kind === "image" ? "image" : "unknown",
          });
          captions++;
        } catch (err) {
          push("Caption failed", err instanceof Error ? err.message : String(err), "warn");
        }
      }
      push("Generated captions", `${captions} caption${captions === 1 ? "" : "s"} created with ${cfg.provider}/${cfg.model}`);

      if (parsed.intent === "prepare_schedule") {
        const created = await createScheduleDrafts(env, workspaceId, parsed.days, automation.maxPerDay, input.channelIds?.length ? input.channelIds : automation.channelIds);
        push("Prepared publication drafts", `${created} post${created === 1 ? "" : "s"} awaiting approval across ${parsed.days} day${parsed.days === 1 ? "" : "s"}`);
        return finish("done", `Prepared ${created} post${created === 1 ? "" : "s"} for review across ${parsed.days} days. Nothing was submitted to Buffer; approve them in the Publishing Queue (or enable automatic mode).`);
      }
      return finish("done", `Generated ${captions} caption set${captions === 1 ? "" : "s"} for authorised media. Review them in the AI Content Studio and prepare posts for approval.`);
    }

    return finish("done", "Nothing to do.");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!steps.some((s) => s.status === "failed")) push("Task failed", message, "failed");
    return finish("failed", null, message);
  }
}

export async function listSources(env: Env, workspaceId: string, ids: string[]): Promise<SourceRow[]> {
  if (ids.length) {
    const { results } = await env.DB.prepare(
      `SELECT * FROM celebrity_sources WHERE workspace_id = ? AND id IN (${ids.map(() => "?").join(",")})`,
    )
      .bind(workspaceId, ...ids)
      .all<SourceRow>();
    return results;
  }
  const { results } = await env.DB.prepare("SELECT * FROM celebrity_sources WHERE workspace_id = ? ORDER BY created_at").bind(workspaceId).all<SourceRow>();
  return results;
}

export async function eligibleRows(env: Env, workspaceId: string, limit: number): Promise<DiscoveredRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT * FROM discovered_posts WHERE workspace_id = ? AND imported_media_id IS NOT NULL ORDER BY created_at DESC LIMIT ?`,
  )
    .bind(workspaceId, Math.max(1, Math.min(limit, 200)))
    .all<DiscoveredRow>();
  return results;
}

export async function createCaption(
  env: Env,
  workspaceId: string,
  cfg: NonNullable<Awaited<ReturnType<typeof getAiConfig>>>,
  input: {
    mediaId: string | null;
    discoveredId: string | null;
    style: ContentStyle;
    celebrityName: string;
    sourceUrl: string;
    description: string;
    mediaKind: "image" | "video" | "unknown";
  },
) {
  const draft = await generateCaptions(cfg, input);
  const id = newId("cap_");
  await env.DB.prepare(
    `INSERT INTO ai_captions (id, workspace_id, media_id, discovered_id, style, caption, alternative, description, hashtags, hook, per_platform, cta, attribution, provider, model, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      workspaceId,
      input.mediaId,
      input.discoveredId,
      input.style,
      draft.caption,
      draft.alternative || null,
      draft.description || null,
      JSON.stringify(draft.hashtags),
      draft.hook || null,
      JSON.stringify(draft.perPlatform),
      draft.cta || null,
      draft.attribution || input.sourceUrl,
      cfg.provider,
      cfg.model,
      now(),
    )
    .run();
  return captionDto({
    id,
    workspace_id: workspaceId,
    media_id: input.mediaId,
    discovered_id: input.discoveredId,
    style: input.style,
    caption: draft.caption,
    alternative: draft.alternative || null,
    description: draft.description || null,
    hashtags: JSON.stringify(draft.hashtags),
    hook: draft.hook || null,
    per_platform: JSON.stringify(draft.perPlatform),
    cta: draft.cta || null,
    attribution: draft.attribution || input.sourceUrl,
    provider: cfg.provider,
    model: cfg.model,
    created_at: now(),
  });
}

/** Turn the newest caption sets into drafts spread over `days`, respecting maxPerDay. */
export async function createScheduleDrafts(env: Env, workspaceId: string, days: number, maxPerDay: number, channelIds: string[]): Promise<number> {
  const { results: captions } = await env.DB.prepare(
    `SELECT * FROM ai_captions WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 100`,
  )
    .bind(workspaceId)
    .all<Record<string, unknown>>();
  const { results: existing } = await env.DB.prepare(
    `SELECT discovered_id FROM autopilot_posts WHERE workspace_id = ? AND status IN ('draft','pending_approval','approved','submitted','scheduled','published')`,
  )
    .bind(workspaceId)
    .all<{ discovered_id: string | null }>();
  const used = new Set(existing.map((r) => r.discovered_id));
  const perDay = Math.max(1, Math.min(maxPerDay, 20));
  const t = now();
  let created = 0;
  let slot = 0;
  for (const c of captions) {
    const discoveredId = (c.discovered_id as string | null) ?? null;
    if (discoveredId && used.has(discoveredId)) continue;
    if (created >= days * perDay) break;
    const day = Math.floor(slot / perDay);
    const index = slot % perDay;
    // 10:00, 13:00, 16:00, 19:00 UTC for the first four daily slots.
    const hour = [10, 13, 16, 19][index] ?? 10 + index;
    const when = new Date();
    when.setUTCHours(0, 0, 0, 0);
    when.setUTCDate(when.getUTCDate() + day);
    when.setUTCHours(hour, 0, 0, 0);
    const id = newId("apl_");
    await env.DB.prepare(
      `INSERT INTO autopilot_posts (id, workspace_id, media_id, discovered_id, caption, hashtags, channel_ids, status, scheduled_at, buffer_post_id, buffer_status, error, attempts, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_approval', ?, NULL, NULL, NULL, 0, ?, ?)`,
    )
      .bind(id, workspaceId, c.media_id, discoveredId, c.caption, c.hashtags, JSON.stringify(channelIds), when.getTime(), t, t)
      .run();
    if (discoveredId) used.add(discoveredId);
    created++;
    slot++;
  }
  return created;
}

/** Publish an approved draft to every selected Buffer channel. Never marks success without a Buffer post id. */
export async function publishDraft(env: Env, workspaceId: string, row: PostRow, requestUrl?: string): Promise<{ ok: boolean; error?: string }> {
  if (row.buffer_post_id) return { ok: true };
  const channels: string[] = parseJson(row.channel_ids, []);
  if (!channels.length) return { ok: false, error: "No Buffer channel selected for this post." };
  const apiKey = await requireBuffer(env, workspaceId);
  const t = now();
  await env.DB.prepare("UPDATE autopilot_posts SET status = 'submitting', attempts = attempts + 1, error = NULL, updated_at = ? WHERE id = ? AND workspace_id = ?")
    .bind(t, row.id, workspaceId)
    .run();
  let media: { url: string; kind: "image" | "video" } | undefined;
  if (row.media_id) {
    const ref = await mediaRef(env, workspaceId, row.media_id, requestUrl);
    if (!ref) return fail(env, workspaceId, row.id, "Media file is no longer available.");
    media = { url: ref.url, kind: ref.kind === "video" ? "video" : "image" };
  }
  const hashtags: string[] = parseJson(row.hashtags, []);
  const text = [row.caption, hashtags.map((h) => `#${h}`).join(" ")].filter(Boolean).join("\n\n").slice(0, 4000);
  const created: string[] = [];
  const statuses: string[] = [];
  let lastError: string | null = null;
  for (const channelId of channels) {
    try {
      const post = await createBufferPost(apiKey, {
        channelId,
        text,
        dueAt: row.scheduled_at,
        media: media ? [media] : undefined,
        mode: row.scheduled_at ? "customScheduled" : "addToQueue",
      });
      created.push(post.id);
      statuses.push(post.status);
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  if (created.length) {
    // One row holds every Buffer post id (one per channel), so a retry never submits a channel twice.
    const all = [...new Set(created)].join(",");
    await env.DB.prepare("UPDATE autopilot_posts SET buffer_post_id = ?, buffer_status = ?, status = 'scheduled', error = ?, updated_at = ? WHERE id = ? AND workspace_id = ?")
      .bind(all, statuses.join(","), lastError, now(), row.id, workspaceId)
      .run();
    return { ok: true, error: lastError ?? undefined };
  }
  return fail(env, workspaceId, row.id, lastError ?? "Buffer did not accept the post.");
}

async function fail(env: Env, workspaceId: string, id: string, message: string) {
  await env.DB.prepare("UPDATE autopilot_posts SET status = 'failed', error = ?, updated_at = ? WHERE id = ? AND workspace_id = ?")
    .bind(message.slice(0, 500), now(), id, workspaceId)
    .run();
  return { ok: false, error: message };
}

export { discoveredDto };
