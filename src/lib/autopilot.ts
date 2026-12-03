import type {
  AgentTaskDTO,
  AiCaptionDTO,
  AiProviderDTO,
  AutopilotOverviewDTO,
  AutopilotPostDTO,
  AutomationSettingsDTO,
  BufferChannelDTO,
  BufferStatusDTO,
  CelebritySourceDTO,
  CelebritySourceInput,
  ContentStyle,
  DiagnosticsDTO,
  DiscoveredPostDTO,
  MediaPermission,
} from "../../shared/autopilot";
import { request } from "./api";

export type {
  AgentTaskDTO,
  AiCaptionDTO,
  AiProviderDTO,
  AutopilotOverviewDTO,
  AutopilotPostDTO,
  AutomationSettingsDTO,
  BufferChannelDTO,
  BufferStatusDTO,
  CelebritySourceDTO,
  CelebritySourceInput,
  ContentStyle,
  DiagnosticsDTO,
  DiscoveredPostDTO,
  MediaPermission,
};

const get = <T>(path: string) => request<T>("GET", path);
const post = <T>(path: string, body?: unknown) => request<T>("POST", path, body);
const put = <T>(path: string, body: unknown) => request<T>("PUT", path, body);
const patch = <T>(path: string, body: unknown) => request<T>("PATCH", path, body);
const del = <T>(path: string) => request<T>("DELETE", path);

export const ap = {
  overview: () => get<AutopilotOverviewDTO>("/autopilot/overview"),

  sources: () => get<{ items: CelebritySourceDTO[] }>("/celebrity-sources"),
  createSource: (body: CelebritySourceInput) => post<CelebritySourceDTO>("/celebrity-sources", body),
  updateSource: (id: string, body: Partial<CelebritySourceInput>) => patch<CelebritySourceDTO>(`/celebrity-sources/${id}`, body),
  deleteSource: (id: string) => del<{ ok: true }>(`/celebrity-sources/${id}`),
  discoverSource: (id: string, limit: number) =>
    post<{ added: number; scanned: number; message: string }>(`/celebrity-sources/${id}/discover`, { limit }),

  discovered: (params: { sourceId?: string; permission?: string; media?: string; imported?: string } = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return get<{ items: DiscoveredPostDTO[] }>(`/discovered${q.size ? `?${q}` : ""}`);
  },
  setPermission: (id: string, permission: MediaPermission) => patch<DiscoveredPostDTO>(`/discovered/${id}`, { permission }),
  importMedia: (id: string) => post<{ mediaId: string; url: string }>(`/discovered/${id}/import`),

  aiProvider: () => get<AiProviderDTO>("/ai/provider"),
  saveAiProvider: (body: { baseUrl: string; model: string; apiKey?: string }) => put<AiProviderDTO>("/ai/provider", body),
  deleteAiProvider: () => del<AiProviderDTO>("/ai/provider"),
  testAiProvider: () => post<{ ok: true; model: string; reply: string }>("/ai/provider/test"),

  captions: () => get<{ items: AiCaptionDTO[] }>("/ai/captions"),
  generateCaption: (body: { discoveredId?: string; mediaId?: string; style: ContentStyle }) => post<AiCaptionDTO>("/ai/captions", body),
  updateCaption: (id: string, body: { caption?: string; hashtags?: string[] }) => patch<AiCaptionDTO>(`/ai/captions/${id}`, body),
  deleteCaption: (id: string) => del<{ ok: true }>(`/ai/captions/${id}`),

  posts: (status?: string) => get<{ items: AutopilotPostDTO[] }>(`/autopilot/posts${status ? `?status=${encodeURIComponent(status)}` : ""}`),
  createPost: (body: { caption: string; hashtags?: string[]; channelIds?: string[]; mediaId?: string; discoveredId?: string; scheduledAt?: number | null }) =>
    post<AutopilotPostDTO>("/autopilot/posts", body),
  updatePost: (id: string, body: Record<string, unknown>) => patch<AutopilotPostDTO>(`/autopilot/posts/${id}`, body),
  deletePost: (id: string) => del<{ ok: true }>(`/autopilot/posts/${id}`),
  publishPost: (id: string) => post<{ ok: boolean; warning: string | null; post: AutopilotPostDTO }>(`/autopilot/posts/${id}/publish`),
  syncPost: (id: string) => post<{ post: AutopilotPostDTO; bufferStatuses: string[] }>(`/autopilot/posts/${id}/sync`),
  history: (status?: string) => get<{ items: AutopilotPostDTO[] }>(`/autopilot/history${status ? `?status=${encodeURIComponent(status)}` : ""}`),

  buffer: () => get<BufferStatusDTO>("/buffer"),
  saveBufferKey: (apiKey: string) => put<BufferStatusDTO>("/buffer/key", { apiKey }),
  deleteBufferKey: () => del<{ ok: true }>("/buffer/key"),
  verifyBuffer: () => post<BufferStatusDTO>("/buffer/verify"),
  channels: () => get<{ items: BufferChannelDTO[] }>("/buffer/channels"),

  automation: () => get<AutomationSettingsDTO>("/automation"),
  saveAutomation: (body: AutomationSettingsDTO) => put<AutomationSettingsDTO>("/automation", body),

  runAgent: (body: { instruction: string; sourceIds?: string[]; channelIds?: string[] }) => post<AgentTaskDTO>("/agent/run", body),
  agentTasks: () => get<{ items: AgentTaskDTO[] }>("/agent/tasks"),

  diagnostics: () => get<DiagnosticsDTO>("/diagnostics"),
};

export const fmtTime = (t: number | null | undefined) =>
  t ? new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
export const fmtDay = (t: number | null | undefined) => (t ? new Date(t).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : "—");
export const ago = (t: number) => {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
};
