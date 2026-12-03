/** DTOs shared by the autopilot Worker routes and the React app. */

export type SourceVerification = "unverified" | "verified";
export type MediaPermission = "unverified" | "owned" | "permitted" | "denied";
export type AutopilotPostStatus =
  | "draft"
  | "pending_approval"
  | "approved"
  | "submitting"
  | "submitted"
  | "scheduled"
  | "publishing"
  | "published"
  | "failed";

export type ContentStyle =
  | "celebrity_fan"
  | "entertainment_update"
  | "celebrity_news"
  | "emotional_storytelling"
  | "informative"
  | "trending_discussion"
  | "professional_commentary";

export const CONTENT_STYLES: { id: ContentStyle; label: string; guidance: string }[] = [
  { id: "celebrity_fan", label: "Celebrity fan community", guidance: "Warm, excited fan voice. Celebrate the star, invite other fans to react." },
  { id: "entertainment_update", label: "Entertainment updates", guidance: "Crisp newsroom update. Lead with the newest fact, keep it factual." },
  { id: "celebrity_news", label: "Celebrity news", guidance: "Neutral entertainment reporting. Attribute the source, avoid speculation." },
  { id: "emotional_storytelling", label: "Emotional storytelling", guidance: "A short, sincere story arc. Do not invent quotes or events." },
  { id: "informative", label: "Informative content", guidance: "Explain what happened and why it matters, plainly." },
  { id: "trending_discussion", label: "Trending discussions", guidance: "Pose an engaging question that starts a respectful conversation." },
  { id: "professional_commentary", label: "Professional entertainment commentary", guidance: "Measured industry commentary, no gossip or unverified claims." },
];

export interface CelebritySourceDTO {
  id: string;
  name: string;
  photoUrl: string | null;
  xHandle: string | null;
  instagram: string | null;
  tiktok: string | null;
  facebook: string | null;
  youtube: string | null;
  rssUrl: string | null;
  otherSources: { label: string; url: string }[];
  verification: SourceVerification;
  notes: string | null;
  createdAt: number;
  discoveredCount?: number;
}

export interface CelebritySourceInput {
  name: string;
  photoUrl?: string | null;
  xHandle?: string | null;
  instagram?: string | null;
  tiktok?: string | null;
  facebook?: string | null;
  youtube?: string | null;
  rssUrl?: string | null;
  otherSources?: { label: string; url: string }[];
  verification?: SourceVerification;
  notes?: string | null;
}

export interface DiscoveredPostDTO {
  id: string;
  sourceId: string;
  sourceName: string;
  platform: string;
  url: string;
  description: string;
  publishedAt: number | null;
  mediaUrl: string | null;
  mediaKind: "image" | "video" | "unknown";
  permission: MediaPermission;
  importedMediaId: string | null;
  createdAt: number;
}

export interface AiCaptionDTO {
  id: string;
  mediaId: string | null;
  discoveredId: string | null;
  style: ContentStyle;
  caption: string;
  alternative: string | null;
  description: string | null;
  hashtags: string[];
  hook: string | null;
  perPlatform: Record<string, string>;
  cta: string | null;
  attribution: string | null;
  provider: string | null;
  model: string | null;
  createdAt: number;
}

export interface AutopilotPostDTO {
  id: string;
  mediaId: string | null;
  discoveredId: string | null;
  caption: string;
  hashtags: string[];
  channelIds: string[];
  status: AutopilotPostStatus;
  scheduledAt: number | null;
  bufferPostId: string | null;
  bufferStatus: string | null;
  error: string | null;
  attempts: number;
  createdAt: number;
  updatedAt: number;
  mediaUrl?: string | null;
  mediaKind?: string | null;
}

export interface BufferChannelDTO {
  id: string;
  organizationId: string;
  name: string;
  service: string;
  avatar: string | null;
  isQueuePaused: boolean;
  syncedAt: number;
}

export interface BufferStatusDTO {
  state: "disconnected" | "awaiting_key" | "connected" | "invalid" | "permission_error" | "failed";
  /** True when the key came from the BUFFER_API_KEY Worker secret rather than the encrypted workspace setting. */
  fromSecret: boolean;
  message: string | null;
  organizations: { id: string; name: string }[];
  channels: BufferChannelDTO[];
  lastCheckedAt: number | null;
}

export interface AutomationSettingsDTO {
  mode: "approval" | "automatic";
  autoPublish: boolean;
  maxPerDay: number;
  channelIds: string[];
  sourceIds: string[];
  captionStyle: ContentStyle;
  hoursStart: number;
  hoursEnd: number;
  timezone: string;
}

export interface AiProviderDTO {
  configured: boolean;
  baseUrl: string;
  model: string;
  /** Never the key itself. */
  keyHint: string | null;
  provider: string;
}

export interface AgentTaskDTO {
  id: string;
  instruction: string;
  intent: string;
  status: "running" | "done" | "failed";
  steps: { at: number; label: string; status: string; detail?: string }[];
  result: string | null;
  error: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface AutopilotOverviewDTO {
  sources: number;
  discovered: number;
  eligibleMedia: number;
  images: number;
  videos: number;
  captions: number;
  pendingApproval: number;
  scheduled: number;
  published: number;
  failed: number;
  channels: number;
  bufferState: BufferStatusDTO["state"];
  aiConfigured: boolean;
  agentTasks: number;
}

export interface DiagnosticsDTO {
  checks: { id: string; label: string; ok: boolean; detail: string }[];
}
