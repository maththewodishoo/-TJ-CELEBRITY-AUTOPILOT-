import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { Check, ChevronDown, Loader2, Sparkles, X } from "lucide-react";
import { ago, ap, type AgentTaskDTO } from "../../lib/autopilot";
import { Button, Card, Empty, ErrorNote, PageHeader, Pill, inputClass, useLoad } from "../../components/autopilot/ui";

const SAMPLES = [
  "Find 20 authorised photographs from my saved celebrity sources.",
  "Discover 15 recent videos from my selected accounts.",
  "Generate captions for all eligible media.",
  "Prepare 20 posts for publication and schedule them across five days.",
  "Show me all posts awaiting approval.",
  "Check whether my Buffer integration is configured.",
  "Show me failed publishing attempts.",
];

function StepIcon({ status }: { status: string }) {
  if (status === "ok") return <Check className="size-3.5 text-emerald-300" />;
  if (status === "warn") return <span className="size-3.5 rounded-full bg-amber-400/70" />;
  if (status === "failed") return <X className="size-3.5 text-rose-300" />;
  return <span className="size-3.5 rounded-full bg-sky-400/70" />;
}

export function AgentPage() {
  const location = useLocation();
  const initial = (location.state as { instruction?: string } | null)?.instruction ?? SAMPLES[0];
  const [instruction, setInstruction] = useState(initial);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [task, setTask] = useState<AgentTaskDTO | null>(null);
  const { data, reload } = useLoad(() => ap.agentTasks());
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    if (!task || task.status === "running") return;
    reload();
  }, [task, reload]);

  const run = async () => {
    setRunning(true);
    setError(null);
    setTask(null);
    try {
      const t = await ap.runAgent({ instruction });
      setTask(t);
      setExpanded(t.id);
      if (t.status === "failed") setError(t.error ?? "The task failed.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="AI Automation Agent" subtitle="Type an instruction. The agent runs real discovery, captioning and scheduling steps and records every step. It never claims success without doing the work." />

      <Card>
        <div className="flex flex-col gap-3 sm:flex-row">
          <textarea
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            rows={3}
            className={`${inputClass} min-h-24 flex-1 resize-y`}
            placeholder="e.g. Find 20 authorised photographs from my saved sources and prepare them for five days."
          />
          <div className="flex sm:flex-col sm:justify-end">
            <Button onClick={run} disabled={running || !instruction.trim()} className="w-full sm:w-auto">
              {running ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
              {running ? "Working…" : "Run task"}
            </Button>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {SAMPLES.map((s) => (
            <button key={s} onClick={() => setInstruction(s)} className="rounded-full bg-white/5 px-2.5 py-1 text-[11px] text-zinc-300 ring-1 ring-white/10 hover:bg-white/10">
              {s}
            </button>
          ))}
        </div>
        {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
      </Card>

      {task && (
        <Card title={`Task result · ${task.intent.replace(/_/g, " ")}`} action={<Pill tone={task.status === "done" ? "good" : "bad"}>{task.status}</Pill>}>
          <ol className="space-y-2.5">
            {task.steps.map((s, i) => (
              <li key={i} className="flex gap-2.5">
                <span className="mt-0.5"><StepIcon status={s.status} /></span>
                <div className="min-w-0">
                  <p className="text-sm text-zinc-200">{s.label}</p>
                  {s.detail && <p className="text-xs text-zinc-500">{s.detail}</p>}
                </div>
              </li>
            ))}
          </ol>
          {task.result && <p className="mt-4 whitespace-pre-wrap rounded-xl bg-white/[0.04] p-3 text-sm text-zinc-200">{task.result}</p>}
        </Card>
      )}

      <Card title="Task history">
        {!data?.items.length ? (
          <Empty>No agent tasks yet.</Empty>
        ) : (
          <ul className="divide-y divide-white/5">
            {data.items.map((t) => (
              <li key={t.id}>
                <button onClick={() => setExpanded(expanded === t.id ? null : t.id)} className="flex w-full items-center gap-3 py-3 text-left">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-zinc-200">{t.instruction}</p>
                    <p className="text-xs text-zinc-500">{t.intent.replace(/_/g, " ")} · {ago(t.createdAt)} · {t.steps.length} steps</p>
                  </div>
                  <Pill tone={t.status === "done" ? "good" : t.status === "failed" ? "bad" : "info"}>{t.status}</Pill>
                  <ChevronDown className={`size-4 text-zinc-500 transition ${expanded === t.id ? "rotate-180" : ""}`} />
                </button>
                {expanded === t.id && (
                  <div className="pb-3 pl-1">
                    <ol className="space-y-1.5">
                      {t.steps.map((s, i) => (
                        <li key={i} className="flex gap-2 text-xs text-zinc-400">
                          <StepIcon status={s.status} />
                          <span>
                            <span className="text-zinc-300">{s.label}</span>
                            {s.detail ? ` — ${s.detail}` : ""}
                          </span>
                        </li>
                      ))}
                    </ol>
                    {t.result && <p className="mt-2 whitespace-pre-wrap rounded-xl bg-white/[0.04] p-2.5 text-xs text-zinc-300">{t.result}</p>}
                    {t.error && <p className="mt-2 text-xs text-rose-300">{t.error}</p>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
