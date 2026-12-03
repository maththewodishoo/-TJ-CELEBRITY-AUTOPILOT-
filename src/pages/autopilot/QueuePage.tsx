import { useState } from "react";
import { Check, RefreshCw, Send, Trash2 } from "lucide-react";
import { ap, fmtTime, type AutopilotPostDTO } from "../../lib/autopilot";
import { Button, Card, Empty, ErrorNote, Modal, PageHeader, Pill, inputClass, useLoad } from "../../components/autopilot/ui";

const STATUS_TONES: Record<string, "good" | "warn" | "bad" | "info" | "neutral" | "neon"> = {
  published: "good", scheduled: "info", submitted: "info", publishing: "neon", approved: "good", pending_approval: "warn", failed: "bad", draft: "neutral", submitting: "neon",
};

const TABS = [
  { v: "", l: "All" },
  { v: "pending_approval", l: "Awaiting approval" },
  { v: "approved", l: "Approved" },
  { v: "scheduled", l: "With Buffer" },
  { v: "published", l: "Published" },
  { v: "failed", l: "Failed" },
];

export function QueuePage() {
  const [tab, setTab] = useState("pending_approval");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { data, error, reload } = useLoad(() => ap.posts(tab || undefined), [tab]);
  const { data: channels } = useLoad(() => ap.channels());
  const { data: buffer } = useLoad(() => ap.buffer());
  const [editing, setEditing] = useState<AutopilotPostDTO | null>(null);
  const [caption, setCaption] = useState("");
  const [scheduled, setScheduled] = useState("");
  const [selected, setSelected] = useState<string[]>([]);

  const act = async (id: string, fn: () => Promise<unknown>, success: string) => {
    setBusy(id);
    setNotice(null);
    try {
      await fn();
      setNotice(success);
      reload();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const openEdit = (p: AutopilotPostDTO) => {
    setEditing(p);
    setCaption(p.caption);
    setSelected(p.channelIds);
    setScheduled(p.scheduledAt ? new Date(p.scheduledAt - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
  };

  const saveEdit = async () => {
    if (!editing) return;
    await act(
      editing.id,
      () => ap.updatePost(editing.id, { caption, channelIds: selected, scheduledAt: scheduled ? new Date(scheduled).getTime() : null, status: "pending_approval" }),
      "Draft updated.",
    );
    setEditing(null);
  };

  const publish = async (p: AutopilotPostDTO) => {
    if (!p.channelIds.length) {
      setNotice("Choose at least one Buffer channel for this post first (edit the draft).");
      return;
    }
    await act(p.id, () => ap.publishPost(p.id), `Submitted to Buffer for ${p.channelIds.length} channel(s). Status is read back from Buffer.`);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Publishing Queue"
        subtitle="Approve drafts, choose Buffer channels and submit. A post only counts as published after Buffer confirms it."
        action={<Pill tone={buffer?.state === "connected" ? "good" : "warn"}>Buffer: {buffer?.state.replace(/_/g, " ") ?? "…"}</Pill>}
      />

      <div className="flex flex-wrap gap-1">
        {TABS.map((t) => (
          <button key={t.v} onClick={() => setTab(t.v)} className={`rounded-lg px-3 py-1.5 text-xs ring-1 ${tab === t.v ? "bg-brand-500/20 text-brand-200 ring-brand-400/40" : "bg-white/5 text-zinc-400 ring-white/10"}`}>{t.l}</button>
        ))}
      </div>

      {notice && <p className="ap-glass p-3 text-sm text-sky-200">{notice}</p>}
      {error && <ErrorNote>{error}</ErrorNote>}

      {!data?.items.length ? (
        <Empty>No posts in this state. Run the agent with “prepare … across five days”, or create a draft from the Studio.</Empty>
      ) : (
        <div className="space-y-3">
          {data.items.map((p) => (
            <Card key={p.id}>
              <div className="flex gap-3">
                {p.mediaUrl && p.mediaKind === "image" ? (
                  <img src={p.mediaUrl} alt="" className="size-16 shrink-0 rounded-xl object-cover" />
                ) : (
                  <span className="flex size-16 shrink-0 items-center justify-center rounded-xl bg-black/30 text-xs text-zinc-500">{p.mediaKind === "video" ? "🎬" : "—"}</span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone={STATUS_TONES[p.status] ?? "neutral"}>{p.status.replace(/_/g, " ")}</Pill>
                    <span className="text-xs text-zinc-500">{fmtTime(p.scheduledAt)}</span>
                    {p.channelIds.length ? <span className="text-xs text-zinc-500">{p.channelIds.length} channel(s)</span> : <span className="text-xs text-amber-300">No channel selected</span>}
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-zinc-200">{p.caption}</p>
                  {!!p.hashtags.length && <p className="mt-1 text-xs text-sky-300">{p.hashtags.map((h) => `#${h}`).join(" ")}</p>}
                  {p.bufferPostId && <p className="mt-1 truncate text-[11px] text-zinc-500">Buffer id: {p.bufferPostId} · {p.bufferStatus ?? ""}</p>}
                  {p.error && <p className="mt-1 text-xs text-rose-300">{p.error}</p>}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="ghost" onClick={() => openEdit(p)}>Edit</Button>
                {p.status === "pending_approval" && (
                  <Button variant="subtle" disabled={busy === p.id} onClick={() => act(p.id, () => ap.updatePost(p.id, { status: "approved" }), "Approved. It will be submitted when you publish (or automatically in automatic mode).")}>
                    <Check className="size-4" /> Approve
                  </Button>
                )}
                {p.status === "approved" && (
                  <Button disabled={busy === p.id || buffer?.state !== "connected"} onClick={() => publish(p)}>
                    <Send className="size-4" /> {busy === p.id ? "Submitting…" : "Submit to Buffer"}
                  </Button>
                )}
                {p.bufferPostId && (
                  <Button variant="ghost" disabled={busy === p.id} onClick={() => act(p.id, () => ap.syncPost(p.id), "Status synchronised from Buffer.")}>
                    <RefreshCw className="size-4" /> Sync status
                  </Button>
                )}
                <Button variant="danger" disabled={busy === p.id || !!p.bufferPostId} onClick={() => confirm("Delete this draft?") && act(p.id, () => ap.deletePost(p.id), "Draft deleted.")}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} title="Edit draft">
        <div className="space-y-3">
          <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-400">Caption</span>
            <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={6} className={inputClass} />
          </label>
          <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-400">Schedule (your local time)</span>
            <input type="datetime-local" value={scheduled} onChange={(e) => setScheduled(e.target.value)} className={inputClass} />
          </label>
          <div>
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-400">Buffer channels</span>
            {!channels?.items.length ? (
              <p className="text-xs text-amber-300">No channels discovered. Connect Buffer in Buffer Integration.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {channels.items.map((c) => {
                  const on = selected.includes(c.id);
                  return (
                    <button key={c.id} onClick={() => setSelected((s) => (on ? s.filter((x) => x !== c.id) : [...s, c.id]))}
                      className={`rounded-lg px-2.5 py-1.5 text-xs ring-1 ${on ? "bg-brand-500/25 text-brand-100 ring-brand-400/50" : "bg-white/5 text-zinc-400 ring-white/10"}`}>
                      {c.service} · {c.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button onClick={saveEdit} disabled={busy === editing?.id}>Save draft</Button></div>
        </div>
      </Modal>
    </div>
  );
}
