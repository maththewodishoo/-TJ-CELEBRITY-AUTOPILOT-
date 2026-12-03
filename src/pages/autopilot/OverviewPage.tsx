import { Link, useNavigate } from "react-router";
import { useState } from "react";
import { ArrowRight, CalendarDays, Cpu, Plug, Radar, Sparkles, Wand2 } from "lucide-react";
import { ap, fmtTime } from "../../lib/autopilot";
import { Button, Card, Empty, PageHeader, Pill, Stat, useLoad } from "../../components/autopilot/ui";

const QUICK = [
  "Find 20 recent posts from my saved celebrity sources and prepare captions.",
  "Find 30 authorised videos from my celebrity content library and prepare them for TikTok, Instagram, Facebook and YouTube.",
  "Generate captions for all eligible media.",
  "Schedule these posts across five days.",
];

export function AutopilotOverviewPage() {
  const { data, loading, error } = useLoad(() => ap.overview());
  const { data: recent } = useLoad(() => ap.history());
  const navigate = useNavigate();
  const [instruction, setInstruction] = useState(QUICK[0]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Mission Control"
        subtitle="Discover. Create. Automate. Publish. Every number below is read from your workspace database."
        action={
          <Link to="/agent">
            <Button>
              <Sparkles className="size-4" /> Open AI Agent
            </Button>
          </Link>
        }
      />

      {error && <p className="ap-glass p-4 text-sm text-rose-300">{error}</p>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <Stat label="Discovered posts" value={loading ? "…" : data?.discovered ?? 0} hint={`${data?.sources ?? 0} celebrity sources`} />
        <Stat label="Eligible media" value={data?.eligibleMedia ?? 0} hint="Owned or permitted" tone="neon" />
        <Stat label="Photos imported" value={data?.images ?? 0} hint="Stored in R2" />
        <Stat label="Videos imported" value={data?.videos ?? 0} hint="Stored in R2" />
        <Stat label="Generated captions" value={data?.captions ?? 0} hint="AI content studio" />
        <Stat label="Pending approval" value={data?.pendingApproval ?? 0} tone={(data?.pendingApproval ?? 0) > 0 ? "warn" : undefined} hint="Awaiting your review" />
        <Stat label="Scheduled" value={data?.scheduled ?? 0} hint="Submitted to Buffer" />
        <Stat label="Published" value={data?.published ?? 0} tone="good" hint="Confirmed by Buffer" />
        <Stat label="Failed" value={data?.failed ?? 0} tone={(data?.failed ?? 0) > 0 ? "bad" : undefined} hint="Needs attention" />
        <Stat label="Buffer channels" value={data?.channels ?? 0} hint={data?.bufferState.replace(/_/g, " ") ?? "disconnected"} />
        <Stat label="AI provider" value={data?.aiConfigured ? "Ready" : "Not set"} tone={data?.aiConfigured ? "good" : "warn"} hint={data?.aiConfigured ? "Captions enabled" : "Captions disabled"} />
        <Stat label="Agent tasks" value={data?.agentTasks ?? 0} hint="Persistent history" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Start with natural language" className="lg:col-span-2">
          <textarea
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            rows={3}
            className="w-full rounded-xl border border-white/10 bg-white/[0.04] p-3 text-sm text-white outline-none focus:border-brand-400/60"
            placeholder="Tell the agent what to do…"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {QUICK.map((q) => (
              <button key={q} onClick={() => setInstruction(q)} className="rounded-full bg-white/5 px-2.5 py-1 text-[11px] text-zinc-300 ring-1 ring-white/10 hover:bg-white/10">
                {q.length > 46 ? `${q.slice(0, 46)}…` : q}
              </button>
            ))}
          </div>
          <div className="mt-3 flex justify-end">
            <Button onClick={() => navigate("/agent", { state: { instruction } })}>
              <Sparkles className="size-4" /> Run instruction <ArrowRight className="size-4" />
            </Button>
          </div>
        </Card>

        <Card title="Connections">
          <ul className="space-y-2 text-sm">
            <li className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.03] px-3 py-2.5">
              <span className="flex items-center gap-2 text-zinc-300"><Plug className="size-4 text-sky-300" /> Buffer</span>
              <Link to="/buffer"><Pill tone={data?.bufferState === "connected" ? "good" : "warn"}>{data?.bufferState.replace(/_/g, " ") ?? "…"}</Pill></Link>
            </li>
            <li className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.03] px-3 py-2.5">
              <span className="flex items-center gap-2 text-zinc-300"><Cpu className="size-4 text-violet-300" /> AI provider</span>
              <Link to="/ai-providers"><Pill tone={data?.aiConfigured ? "good" : "warn"}>{data?.aiConfigured ? "configured" : "needs key"}</Pill></Link>
            </li>
            <li className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.03] px-3 py-2.5">
              <span className="flex items-center gap-2 text-zinc-300"><Radar className="size-4 text-emerald-300" /> Sources</span>
              <Link to="/sources"><Pill>{data?.sources ?? 0}</Pill></Link>
            </li>
            <li className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.03] px-3 py-2.5">
              <span className="flex items-center gap-2 text-zinc-300"><Wand2 className="size-4 text-fuchsia-300" /> Studio</span>
              <Link to="/studio"><Pill>{data?.captions ?? 0} captions</Pill></Link>
            </li>
          </ul>
        </Card>
      </div>

      <Card title="Latest publication drafts" action={<Link to="/queue" className="text-xs font-medium text-brand-300 hover:text-brand-200">Open queue →</Link>}>
        {!recent?.items.length ? (
          <Empty>No posts prepared yet. Run the agent to discover content and prepare drafts.</Empty>
        ) : (
          <ul className="divide-y divide-white/5">
            {recent.items.slice(0, 5).map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2.5">
                {p.mediaUrl && p.mediaKind === "image" ? (
                  <img src={p.mediaUrl} alt="" className="size-10 rounded-lg object-cover" />
                ) : (
                  <span className="flex size-10 items-center justify-center rounded-lg bg-white/5 text-zinc-500"><CalendarDays className="size-4" /></span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-zinc-200">{p.caption}</p>
                  <p className="text-xs text-zinc-500">{fmtTime(p.scheduledAt)}</p>
                </div>
                <Pill tone={p.status === "published" ? "good" : p.status === "failed" ? "bad" : p.status === "pending_approval" ? "warn" : "info"}>{p.status.replace(/_/g, " ")}</Pill>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
