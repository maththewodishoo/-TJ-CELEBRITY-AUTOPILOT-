import { useState } from "react";
import { Link } from "react-router";
import { BadgeCheck, Plus, Radar, Trash2, UserRound, Pencil } from "lucide-react";
import { ap, type CelebritySourceDTO, type CelebritySourceInput } from "../../lib/autopilot";
import { Button, Card, Empty, ErrorNote, Field, Modal, PageHeader, Pill, inputClass, useLoad } from "../../components/autopilot/ui";

const BLANK: CelebritySourceInput = {
  name: "",
  photoUrl: "",
  xHandle: "",
  instagram: "",
  tiktok: "",
  facebook: "",
  youtube: "",
  rssUrl: "",
  verification: "unverified",
  notes: "",
};

export function SourcesPage() {
  const { data, error, loading, reload } = useLoad(() => ap.sources());
  const [editing, setEditing] = useState<CelebritySourceDTO | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<CelebritySourceInput>(BLANK);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [limit, setLimit] = useState(20);

  const startAdd = () => {
    setEditing(null);
    setForm(BLANK);
    setFormError(null);
    setOpen(true);
  };
  const startEdit = (s: CelebritySourceDTO) => {
    setEditing(s);
    setForm({
      name: s.name,
      photoUrl: s.photoUrl ?? "",
      xHandle: s.xHandle ?? "",
      instagram: s.instagram ?? "",
      tiktok: s.tiktok ?? "",
      facebook: s.facebook ?? "",
      youtube: s.youtube ?? "",
      rssUrl: s.rssUrl ?? "",
      verification: s.verification,
      notes: s.notes ?? "",
    });
    setFormError(null);
    setOpen(true);
  };

  const save = async () => {
    setBusy(true);
    setFormError(null);
    try {
      if (editing) await ap.updateSource(editing.id, form);
      else await ap.createSource(form);
      setOpen(false);
      reload();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (s: CelebritySourceDTO) => {
    if (!confirm(`Delete ${s.name} and its discovered items?`)) return;
    try {
      await ap.deleteSource(s.id);
      reload();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    }
  };

  const discover = async (s: CelebritySourceDTO) => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await ap.discoverSource(s.id, limit);
      setNotice(`${s.name}: ${r.message}`);
      reload();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const set = (k: keyof CelebritySourceInput, v: string) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Celebrity Sources"
        subtitle="Saved celebrity profiles and their permitted public feeds. Discovery reads public RSS/Atom only — no logins or anti-bot systems are bypassed."
        action={<Button onClick={startAdd}><Plus className="size-4" /> Add source</Button>}
      />

      <div className="ap-glass flex flex-wrap items-center gap-3 p-3 text-sm text-zinc-300">
        <Radar className="size-4 text-sky-300" />
        <span>Discovery quantity</span>
        <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} className="rounded-lg border border-white/10 bg-zinc-900 px-2 py-1.5 text-sm">
          {[10, 20, 30, 50, 100].map((n) => <option key={n} value={n}>{n} posts</option>)}
        </select>
        <span className="text-xs text-zinc-500">Metadata is stored first; media is only downloaded after you confirm reuse permission.</span>
      </div>

      {error && <ErrorNote>{error}</ErrorNote>}
      {notice && <p className="ap-glass p-3 text-sm text-sky-200">{notice}</p>}

      {loading ? (
        <Empty>Loading sources…</Empty>
      ) : !data?.items.length ? (
        <Empty>
          No celebrity sources yet. Add one with a public RSS/Atom feed URL (a news feed, an official blog, or another permitted public source).
        </Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.items.map((s) => (
            <Card key={s.id} className="flex flex-col">
              <div className="flex items-start gap-3">
                {s.photoUrl ? (
                  <img src={s.photoUrl} alt="" className="size-12 rounded-xl object-cover ring-1 ring-white/10" />
                ) : (
                  <span className="flex size-12 items-center justify-center rounded-xl bg-white/5 text-zinc-500 ring-1 ring-white/10"><UserRound className="size-5" /></span>
                )}
                <div className="min-w-0 flex-1">
                  <h3 className="truncate font-semibold text-white">{s.name}</h3>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <Pill tone={s.verification === "verified" ? "good" : "neutral"}>
                      {s.verification === "verified" && <BadgeCheck className="size-3" />} {s.verification}
                    </Pill>
                    <Pill>{s.discoveredCount ?? 0} discovered</Pill>
                  </div>
                </div>
                <div className="flex gap-1">
                  <button onClick={() => startEdit(s)} className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10" aria-label="Edit"><Pencil className="size-4" /></button>
                  <button onClick={() => remove(s)} className="rounded-lg p-1.5 text-zinc-400 hover:bg-rose-500/20 hover:text-rose-300" aria-label="Delete"><Trash2 className="size-4" /></button>
                </div>
              </div>
              <div className="mt-3 space-y-1 text-xs text-zinc-400">
                {s.rssUrl && <p className="truncate">Feed: {s.rssUrl}</p>}
                <p className="truncate">{[s.xHandle && `X ${s.xHandle}`, s.instagram && `IG ${s.instagram}`, s.tiktok && `TikTok ${s.tiktok}`, s.youtube && `YouTube ${s.youtube}`].filter(Boolean).join(" · ") || "No social handles recorded"}</p>
                {s.notes && <p className="line-clamp-2 text-zinc-500">{s.notes}</p>}
              </div>
              <div className="mt-3 flex gap-2">
                <Button variant="subtle" disabled={busy || !s.rssUrl} onClick={() => discover(s)} className="flex-1">
                  <Radar className="size-4" /> Discover
                </Button>
                <Link to={`/discovery?source=${s.id}`} className="flex-1">
                  <Button variant="ghost" className="w-full">View content</Button>
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? `Edit ${editing.name}` : "Add celebrity source"}>
        <div className="space-y-3">
          <Field label="Celebrity name"><input className={inputClass} value={form.name ?? ""} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Taylor Swift" /></Field>
          <Field label="Profile photograph URL"><input className={inputClass} value={form.photoUrl ?? ""} onChange={(e) => set("photoUrl", e.target.value)} placeholder="https://…" /></Field>
          <Field label="Public feed URL (RSS / Atom)" hint="Discovery uses this. Only public feeds; media is not downloaded automatically.">
            <input className={inputClass} value={form.rssUrl ?? ""} onChange={(e) => set("rssUrl", e.target.value)} placeholder="https://example.com/celebrity/feed.xml" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="X (Twitter)"><input className={inputClass} value={form.xHandle ?? ""} onChange={(e) => set("xHandle", e.target.value)} placeholder="@handle" /></Field>
            <Field label="Instagram"><input className={inputClass} value={form.instagram ?? ""} onChange={(e) => set("instagram", e.target.value)} placeholder="@handle" /></Field>
            <Field label="TikTok"><input className={inputClass} value={form.tiktok ?? ""} onChange={(e) => set("tiktok", e.target.value)} placeholder="@handle" /></Field>
            <Field label="Facebook"><input className={inputClass} value={form.facebook ?? ""} onChange={(e) => set("facebook", e.target.value)} placeholder="page" /></Field>
            <Field label="YouTube"><input className={inputClass} value={form.youtube ?? ""} onChange={(e) => set("youtube", e.target.value)} placeholder="channel" /></Field>
            <Field label="Verification">
              <select className={inputClass} value={form.verification} onChange={(e) => set("verification", e.target.value)}>
                <option value="unverified">Unverified</option>
                <option value="verified">Verified</option>
              </select>
            </Field>
          </div>
          <Field label="Notes"><textarea className={inputClass} rows={2} value={form.notes ?? ""} onChange={(e) => set("notes", e.target.value)} placeholder="Permissions, contacts, categories…" /></Field>
          {formError && <ErrorNote>{formError}</ErrorNote>}
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={save} disabled={busy || !form.name?.trim()}>{busy ? "Saving…" : "Save source"}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
