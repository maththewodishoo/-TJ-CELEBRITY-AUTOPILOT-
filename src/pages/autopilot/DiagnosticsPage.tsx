import { Activity, CheckCircle2, XCircle } from "lucide-react";
import { ap } from "../../lib/autopilot";
import { Button, Card, Empty, ErrorNote, PageHeader, Pill, useLoad } from "../../components/autopilot/ui";

export function DiagnosticsPage() {
  const { data, error, loading, reload } = useLoad(() => ap.diagnostics());
  const failures = data?.checks.filter((c) => !c.ok).length ?? 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title="System Diagnostics"
        subtitle="Live checks against this deployment's database, storage and integrations. A failed optional check does not block content preparation."
        action={<Button variant="subtle" onClick={reload}><Activity className="size-4" /> Re-run checks</Button>}
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      {loading ? (
        <Empty>Running checks…</Empty>
      ) : (
        <>
          <div className="ap-glass flex items-center justify-between p-4">
            <span className="text-sm text-zinc-300">Optional integrations needing attention</span>
            <Pill tone={failures ? "warn" : "good"}>{failures ? `${failures} check(s)` : "all checks passed"}</Pill>
          </div>
          <Card>
            <ul className="divide-y divide-white/5">
              {data?.checks.map((c) => (
                <li key={c.id} className="flex items-start gap-3 py-3">
                  {c.ok ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-300" /> : <XCircle className="mt-0.5 size-5 shrink-0 text-amber-300" />}
                  <div>
                    <p className="text-sm font-medium text-zinc-100">{c.label}</p>
                    <p className="text-xs text-zinc-500">{c.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}
