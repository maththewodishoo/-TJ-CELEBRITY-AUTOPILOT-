import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { ap, fmtTime, type AutopilotPostDTO } from "../../lib/autopilot";
import { Button, Card, Empty, ErrorNote, PageHeader, Pill, useLoad } from "../../components/autopilot/ui";

const TABS = [
  { v: "", l: "Everything" },
  { v: "submitted", l: "Submitted" },
  { v: "scheduled", l: "Scheduled" },
  { v: "published", l: "Published" },
  { v: "failed", l: "Failed" },
];

export function HistoryPage() {
  const [tab, setTab] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { data, error, reload } = useLoad(() => ap.history(tab || undefined), [tab]);

  const sync = async (p: AutopilotPostDTO) => {
    setBusy(p.id);
    setNotice(null);
    try {
      const r = await ap.syncPost(p.id);
      setNotice(`Buffer status: ${r.bufferStatuses.join(", ") || "unknown"} → ${r.post.status}`);
      reload();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Publishing History" subtitle="Every submission with Buffer's own identifier and status. “Published” means Buffer reported the post as sent." />
      <div className="flex flex-wrap gap-1">
        {TABS.map((t) => (
          <button key={t.v} onClick={() => setTab(t.v)} className={`rounded-lg px-3 py-1.5 text-xs ring-1 ${tab === t.v ? "bg-brand-500/20 text-brand-200 ring-brand-400/40" : "bg-white/5 text-zinc-400 ring-white/10"}`}>{t.l}</button>
        ))}
      </div>
      {notice && <p className="ap-glass p-3 text-sm text-sky-200">{notice}</p>}
      {error && <ErrorNote>{error}</ErrorNote>}
      {!data?.items.length ? (
        <Empty>No publishing history in this state.</Empty>
      ) : (
        <div className="space-y-2">
          {data.items.map((p) => (
            <Card key={p.id}>
              <div className="flex flex-wrap items-center gap-2">
                <Pill tone={p.status === "published" ? "good" : p.status === "failed" ? "bad" : "info"}>{p.status.replace(/_/g, " ")}</Pill>
                <span className="text-xs text-zinc-500">{fmtTime(p.updatedAt)}</span>
                {p.bufferStatus && <Pill>{p.bufferStatus}</Pill>}
                <span className="text-xs text-zinc-500">{p.channelIds.length} channel(s)</span>
              </div>
              <p className="mt-2 line-clamp-2 text-sm text-zinc-200">{p.caption}</p>
              {p.bufferPostId && <p className="mt-1 truncate text-[11px] text-zinc-500">Buffer: {p.bufferPostId}</p>}
              {p.error && <p className="mt-1 text-xs text-rose-300">{p.error}</p>}
              {p.bufferPostId && (
                <div className="mt-2"><Button variant="ghost" disabled={busy === p.id} onClick={() => sync(p)}><RefreshCw className="size-4" /> Sync</Button></div>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
