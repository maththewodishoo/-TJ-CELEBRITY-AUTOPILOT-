import type { ContentStyle } from "../../shared/autopilot";
import { CONTENT_STYLES } from "../../shared/autopilot";
import type { AiConfig } from "./autopilot";
import { errorMessage } from "./util";

export class AiConfigError extends Error {}

export interface CaptionInput {
  style: ContentStyle;
  celebrityName: string;
  sourceUrl: string;
  description: string;
  mediaKind: "image" | "video" | "unknown";
  platformHints?: string[];
}

export interface CaptionDraft {
  caption: string;
  alternative: string;
  description: string;
  hashtags: string[];
  hook: string;
  perPlatform: Record<string, string>;
  cta: string;
  attribution: string;
}

const STYLE_BY_ID = new Map(CONTENT_STYLES.map((s) => [s.id, s]));

/**
 * Generates captions with any OpenAI-compatible chat-completions provider. The prompt forbids invented
 * quotes/events, and the result is validated before it is stored: no silent placeholder content.
 */
export async function generateCaptions(cfg: AiConfig, input: CaptionInput): Promise<CaptionDraft> {
  const style = STYLE_BY_ID.get(input.style) ?? CONTENT_STYLES[0];
  const system = [
    "You write social media captions for an authorised celebrity fan/entertainment account.",
    "Only use facts present in the supplied source description. Never invent quotes, relationships, events, dates or claims.",
    "If the description is thin, keep the caption general and refer followers to the source; do not speculate.",
    "Never imply the celebrity said something they did not say. Do not add medical, legal or defamatory claims.",
    "Return ONLY a JSON object with keys: caption, alternative, description, hashtags (array of strings, without #), hook, perPlatform (object with instagram, tiktok, facebook, youtube, x), cta, attribution.",
    `Writing style: ${style.label}. ${style.guidance}`,
  ].join("\n");
  const user = [
    `Celebrity: ${input.celebrityName}`,
    `Media type: ${input.mediaKind}`,
    `Original source URL (use as attribution): ${input.sourceUrl}`,
    `Source description: ${input.description || "(no description provided)"}`,
    input.platformHints?.length ? `Target platforms: ${input.platformHints.join(", ")}` : "",
    "Keep the main caption under 2200 characters. Hashtags should be relevant, not spammy.",
  ]
    .filter(Boolean)
    .join("\n");

  const base = cfg.baseUrl.replace(/\/+$/, "");
  let res: Response;
  try {
    res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0.7,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch (err) {
    throw new Error(`AI provider unreachable: ${errorMessage(err)}`);
  }
  const text = await res.text();
  if (!res.ok) {
    let detail = text.slice(0, 300);
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } | string };
      detail = typeof parsed.error === "string" ? parsed.error : parsed.error?.message ?? detail;
    } catch {
      // keep raw text
    }
    throw new Error(`AI provider returned ${res.status}: ${detail}`);
  }
  let body: { choices?: { message?: { content?: string } }[] };
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error("AI provider returned an unreadable response.");
  }
  const content = body.choices?.[0]?.message?.content;
  if (!content) throw new Error("AI provider returned no content.");
  const parsed = parseJsonObject(content);
  if (!parsed) throw new Error("AI provider did not return valid JSON captions.");
  return normalize(parsed, input);
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  try {
    const value = JSON.parse(trimmed);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try {
      return JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v.trim() : fallback;
}

function normalize(raw: Record<string, unknown>, input: CaptionInput): CaptionDraft {
  const caption = str(raw.caption);
  if (!caption) throw new Error("AI response had no caption.");
  const hashtagsRaw = Array.isArray(raw.hashtags) ? raw.hashtags : typeof raw.hashtags === "string" ? raw.hashtags.split(/[\s,]+/) : [];
  const hashtags = hashtagsRaw
    .map((h) => str(h).replace(/^#+/, "").replace(/[^\p{L}\p{N}_]/gu, ""))
    .filter(Boolean)
    .slice(0, 20);
  const perPlatformRaw = raw.perPlatform && typeof raw.perPlatform === "object" && !Array.isArray(raw.perPlatform) ? (raw.perPlatform as Record<string, unknown>) : {};
  const perPlatform: Record<string, string> = {};
  for (const key of ["instagram", "tiktok", "facebook", "youtube", "x"]) {
    const value = str(perPlatformRaw[key]);
    if (value) perPlatform[key] = value;
  }
  return {
    caption: caption.slice(0, 3000),
    alternative: str(raw.alternative).slice(0, 3000),
    description: str(raw.description).slice(0, 3000),
    hashtags,
    hook: str(raw.hook).slice(0, 300),
    perPlatform,
    cta: str(raw.cta).slice(0, 300),
    attribution: str(raw.attribution) || input.sourceUrl,
  };
}

/** Minimal real request to check the provider key/model without generating content. */
export async function testAiProvider(cfg: AiConfig): Promise<{ ok: true; model: string; reply: string }> {
  const base = cfg.baseUrl.replace(/\/+$/, "");
  let res: Response;
  try {
    res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({ model: cfg.model, max_tokens: 16, messages: [{ role: "user", content: "Reply with the single word: ready" }] }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new AiConfigError(`AI provider unreachable: ${errorMessage(err)}`);
  }
  const text = await res.text();
  if (!res.ok) throw new AiConfigError(`AI provider returned ${res.status}: ${text.slice(0, 240)}`);
  let body: { choices?: { message?: { content?: string } }[] };
  try {
    body = JSON.parse(text);
  } catch {
    throw new AiConfigError("AI provider returned an unreadable response.");
  }
  return { ok: true, model: cfg.model, reply: (body.choices?.[0]?.message?.content ?? "").slice(0, 80) };
}
