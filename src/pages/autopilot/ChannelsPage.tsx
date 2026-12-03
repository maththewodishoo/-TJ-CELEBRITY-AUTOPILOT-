import { Link } from "react-router";
import { CheckCircle2, PauseCircle } from "lucide-react";
import { ap, fmtTime } from "../../lib/autopilot";
import { Button, Card, Empty, ErrorNote, PageHeader, Pill, useLoad } from "../../components/autopilot/ui";

export function ChannelsPage() {
  const { data, error } = useLoad(() => ap.channels());
  const { data: buffer } = useLoad(() => ap.buffer());

  return (
    <div className="space-y-5">
      <PageHeader
        title="Connected Channels"
        subtitle="Channels come from your Buffer account. Each platform supports different media and post types; Buffer enforces those limits."
        action={<Link to="/buffer"><Button variant="subtle">Manage Buffer</Button></Link>}
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      <Card title={`Buffer channels (${data?.items.length ?? 0})`}>
        {!data?.items.length ? (
          <Empty>
            No channels discovered. {buffer?.state === "connected" ? "Press Verify in Buffer Integration to refresh." : "Connect Buffer first."}
          </Empty>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {data.items.map((c) => (
              <li key={c.id} className="flex items-center gap-3 rounded-xl bg-white/[0.03] p-3 ring-1 ring-white/5">
                {c.avatar ? <img src={c.avatar} alt="" className="size-10 rounded-full ring-1 ring-white/10" /> : <span className="flex size-10 items-center justify-center rounded-full bg-white/10 text-xs uppercase">{c.service.slice(0, 2)}</span>}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-zinc-100">{c.name}</p>
                  <p className="text-xs capitalize text-zinc-500">{c.service} · org {c.organizationId.slice(0, 8)}…</p>
                  <p className="text-[11px] text-zinc-600">synced {fmtTime(c.syncedAt)}</p>
                </div>
                {c.isQueuePaused ? <Pill tone="warn"><PauseCircle className="size-3" /> paused</Pill> : <Pill tone="good"><CheckCircle2 className="size-3" /> active</Pill>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
