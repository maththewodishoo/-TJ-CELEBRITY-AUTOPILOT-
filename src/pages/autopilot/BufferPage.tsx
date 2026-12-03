import { useState } from "react";
import { Eye, EyeOff, Link2, Plug, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { ap, fmtTime } from "../../lib/autopilot";
import { Button, Card, Empty, ErrorNote, Field, PageHeader, Pill, inputClass, useLoad } from "../../components/autopilot/ui";

const STATE_TONE: Record<string, "good" | "warn" | "bad" | "info"> = {
  connected: "good",
  awaiting_key: "warn",
  disconnected: "warn",
  invalid: "bad",
  permission_error: "bad",
  failed: "bad",
};

export function BufferPage() {
  const { data, error, loading, reload } = useLoad(() => ap.buffer());
  const { data: channels } = useLoad(() => ap.channels());
  const [key, setKey] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const connect = async () => {
    setBusy(true);
    setNotice(null);
    setFailed(null);
    try {
      const status = await ap.saveBufferKey(key);
      setNotice(status.message ?? "Buffer connected.");
      setKey("");
      reload();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setBusy(true);
    setNotice(null);
    setFailed(null);
    try {
      const status = await ap.verifyBuffer();
      setNotice(status.message ?? "Verified.");
      reload();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!confirm("Remove the stored Buffer key and cached channels?")) return;
    setBusy(true);
    try {
      await ap.deleteBufferKey();
      setNotice("Buffer disconnected. Content preparation still works.");
      reload();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Buffer Integration"
        subtitle="Buffer is the publishing and scheduling engine. The app works fully before a key is added; publishing unlocks when Buffer is connected."
        action={data && <Pill tone={STATE_TONE[data.state] ?? "bad"}>{data.state.replace(/_/g, " ")}</Pill>}
      />

      {error && <ErrorNote>{error}</ErrorNote>}
      {loading && <Empty>Checking Buffer connection…</Empty>}

      <Card title="Connection">
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          <Plug className="size-4 text-sky-300" />
          <span className="text-zinc-300">{data?.message ?? "Not checked yet."}</span>
          {data?.lastCheckedAt && <span className="text-xs text-zinc-500">· checked {fmtTime(data.lastCheckedAt)}</span>}
        </div>

        {data?.fromSecret ? (
          <p className="rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-200 ring-1 ring-emerald-400/25">
            <ShieldCheck className="mr-1 inline size-4" /> Key supplied by the <code>BUFFER_API_KEY</code> Worker secret. The key field is disabled.
          </p>
        ) : (
          <div className="space-y-3">
            <Field label="Buffer API key" hint="Stored encrypted server-side. It is never returned to the browser, logged, or written to GitHub.">
              <div className="flex gap-2">
                <input value={key} onChange={(e) => setKey(e.target.value)} type={show ? "text" : "password"} autoComplete="off" spellCheck={false} className={inputClass} placeholder="Paste your Buffer API key" />
                <Button variant="ghost" onClick={() => setShow((s) => !s)} className="!px-3" aria-label={show ? "Hide key" : "Show key"}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</Button>
              </div>
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button onClick={connect} disabled={busy || key.trim().length < 10}><Link2 className="size-4" /> {busy ? "Verifying…" : "Save and verify"}</Button>
              <Button variant="subtle" onClick={verify} disabled={busy}><RefreshCw className="size-4" /> Verify connection</Button>
              {data && data.state !== "disconnected" && <Button variant="danger" onClick={disconnect} disabled={busy}><Trash2 className="size-4" /> Disconnect</Button>}
            </div>
          </div>
        )}
        {failed && <div className="mt-3"><ErrorNote>{failed}</ErrorNote></div>}
        {notice && <p className="mt-3 rounded-xl bg-sky-500/10 p-3 text-sm text-sky-200 ring-1 ring-sky-400/20">{notice}</p>}
      </Card>

      <Card title={`Discovered channels (${channels?.items.length ?? data?.channels.length ?? 0})`}>
        {!(channels?.items.length ?? data?.channels.length) ? (
          <Empty>No channels yet. Add a valid Buffer key and press Verify: organisations and channels are discovered from Buffer, never hard-coded.</Empty>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {(channels?.items ?? data?.channels ?? []).map((c) => (
              <li key={c.id} className="flex items-center gap-3 rounded-xl bg-white/[0.03] p-2.5">
                {c.avatar ? <img src={c.avatar} alt="" className="size-8 rounded-full" /> : <span className="flex size-8 items-center justify-center rounded-full bg-white/10 text-xs">{c.service.slice(0, 2)}</span>}
                <div className="min-w-0 flex-1"><p className="truncate text-sm text-zinc-200">{c.name}</p><p className="text-xs capitalize text-zinc-500">{c.service}</p></div>
                {c.isQueuePaused && <Pill tone="warn">queue paused</Pill>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="How to get a Buffer key">
        <ol className="list-decimal space-y-1 pl-5 text-sm text-zinc-300">
          <li>Open Buffer's API settings: <a href="https://publish.buffer.com/settings/api" target="_blank" rel="noreferrer noopener" className="text-brand-300 underline">publish.buffer.com/settings/api</a>.</li>
          <li>Generate a personal API key. Do not share your Buffer password.</li>
          <li>Paste it above and verify. Channels are then discovered from your Buffer account.</li>
          <li>Alternative: set it once as a Cloudflare secret: <code className="rounded bg-black/40 px-1">npx wrangler secret put BUFFER_API_KEY</code>.</li>
        </ol>
      </Card>
    </div>
  );
}
