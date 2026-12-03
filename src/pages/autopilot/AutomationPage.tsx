import { useEffect, useState } from "react";
import { Save, ShieldCheck, Zap } from "lucide-react";
import { CONTENT_STYLES } from "../../../shared/autopilot";
import { ap, type AutomationSettingsDTO, type ContentStyle } from "../../lib/autopilot";
import { Button, Card, ErrorNote, Field, PageHeader, Pill, inputClass, useLoad } from "../../components/autopilot/ui";

export function AutomationPage() {
  const { data: sources } = useLoad(() => ap.sources());
  const { data: channels } = useLoad(() => ap.channels());
  const { data, error, reload } = useLoad(() => ap.automation());
  const [form, setForm] = useState<AutomationSettingsDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (data) setForm(data);
  }, [data]);

  const save = async () => {
    if (!form) return;
    setBusy(true);
    setNotice(null);
    try {
      const saved = await ap.saveAutomation(form);
      setForm(saved);
      setNotice("Automation settings saved.");
      reload();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!form) return <div className="space-y-5"><PageHeader title="Automation Rules" subtitle="Configure approval mode or automatic publishing." />{error && <ErrorNote>{error}</ErrorNote>}</div>;

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Automation Rules"
        subtitle="Approval is the default. Automatic mode only submits posts you approved and only for media with confirmed reuse permission."
        action={<Pill tone={form.mode === "automatic" ? "warn" : "good"}>{form.mode === "automatic" ? "automatic" : "approval required"}</Pill>}
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <button onClick={() => setForm({ ...form, mode: "approval" })} className={`ap-glass p-4 text-left ring-1 transition ${form.mode === "approval" ? "ring-emerald-400/50" : "ring-transparent"}`}>
          <p className="flex items-center gap-2 font-semibold text-white"><ShieldCheck className="size-4 text-emerald-300" /> Mode A · Approval required</p>
          <p className="mt-1 text-sm text-zinc-400">The agent prepares media, captions and schedules. Nothing reaches Buffer until you approve each post.</p>
        </button>
        <button onClick={() => setForm({ ...form, mode: "automatic" })} className={`ap-glass p-4 text-left ring-1 transition ${form.mode === "automatic" ? "ring-amber-400/50" : "ring-transparent"}`}>
          <p className="flex items-center gap-2 font-semibold text-white"><Zap className="size-4 text-amber-300" /> Mode B · Automatic</p>
          <p className="mt-1 text-sm text-zinc-400">Approved posts are submitted automatically on the schedule. Unresolved permissions are never auto-published.</p>
        </button>
      </div>

      <Card title="Rules">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Maximum posts per day">
            <input type="number" min={1} max={20} value={form.maxPerDay} onChange={(e) => setForm({ ...form, maxPerDay: Number(e.target.value) })} className={inputClass} />
          </Field>
          <Field label="Default writing style">
            <select value={form.captionStyle} onChange={(e) => setForm({ ...form, captionStyle: e.target.value as ContentStyle })} className={inputClass}>
              {CONTENT_STYLES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </Field>
          <Field label="Publishing hours (start)" hint="UTC. Buffer still applies each channel's own schedule rules.">
            <input type="number" min={0} max={23} value={form.hoursStart} onChange={(e) => setForm({ ...form, hoursStart: Number(e.target.value) })} className={inputClass} />
          </Field>
          <Field label="Publishing hours (end)">
            <input type="number" min={0} max={23} value={form.hoursEnd} onChange={(e) => setForm({ ...form, hoursEnd: Number(e.target.value) })} className={inputClass} />
          </Field>
          <Field label="Time zone"><input value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} className={inputClass} placeholder="Europe/London" /></Field>
          <Field label="Automatic publishing">
            <label className="flex items-center gap-2 rounded-xl bg-white/[0.04] px-3 py-2.5 text-sm text-zinc-200 ring-1 ring-white/10">
              <input type="checkbox" checked={form.autoPublish} onChange={(e) => setForm({ ...form, autoPublish: e.target.checked })} className="size-4 accent-brand-500" />
              Submit approved posts without further clicks
            </label>
          </Field>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-zinc-400">Approved sources</p>
            {!sources?.items.length ? <p className="text-xs text-zinc-500">No sources yet.</p> : (
              <div className="flex flex-wrap gap-1.5">
                {sources.items.map((s) => {
                  const on = form.sourceIds.includes(s.id);
                  return <button key={s.id} onClick={() => setForm({ ...form, sourceIds: toggle(form.sourceIds, s.id) })} className={`rounded-lg px-2.5 py-1.5 text-xs ring-1 ${on ? "bg-brand-500/25 text-brand-100 ring-brand-400/50" : "bg-white/5 text-zinc-400 ring-white/10"}`}>{s.name}</button>;
                })}
              </div>
            )}
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-zinc-400">Allowed channels</p>
            {!channels?.items.length ? <p className="text-xs text-zinc-500">No Buffer channels discovered yet.</p> : (
              <div className="flex flex-wrap gap-1.5">
                {channels.items.map((c) => {
                  const on = form.channelIds.includes(c.id);
                  return <button key={c.id} onClick={() => setForm({ ...form, channelIds: toggle(form.channelIds, c.id) })} className={`rounded-lg px-2.5 py-1.5 text-xs ring-1 ${on ? "bg-brand-500/25 text-brand-100 ring-brand-400/50" : "bg-white/5 text-zinc-400 ring-white/10"}`}>{c.service} · {c.name}</button>;
                })}
              </div>
            )}
          </div>
        </div>

        {notice && <p className="mt-4 rounded-xl bg-sky-500/10 p-3 text-sm text-sky-200 ring-1 ring-sky-400/20">{notice}</p>}
        <div className="mt-4 flex justify-end"><Button onClick={save} disabled={busy}><Save className="size-4" /> {busy ? "Saving…" : "Save rules"}</Button></div>
      </Card>
    </div>
  );
}
