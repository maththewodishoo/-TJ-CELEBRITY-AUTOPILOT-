import { useState } from "react";
import { Copy, Sparkles, Trash2, Wand2 } from "lucide-react";
import { CONTENT_STYLES } from "../../../shared/autopilot";
import { ap, fmtTime, type AiCaptionDTO, type ContentStyle, type DiscoveredPostDTO } from "../../lib/autopilot";
import { Button, Card, Empty, ErrorNote, Field, PageHeader, Pill, inputClass, useLoad } from "../../components/autopilot/ui";

export function StudioPage() {
  const [style, setStyle] = useState<ContentStyle>("celebrity_fan");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { data: provider } = useLoad(() => ap.aiProvider());
  const { data: eligible, reload: reloadEligible } = useLoad(() => ap.discovered({ imported: "1" }));
  const { data: captions, error, reload } = useLoad(() => ap.captions());
  const [editing, setEditing] = useState<AiCaptionDTO | null>(null);
  const [draft, setDraft] = useState("");

  const generate = async (item: DiscoveredPostDTO) => {
    setBusy(item.id);
    setNotice(null);
    try {
      await ap.generateCaption({ discoveredId: item.id, style });
      setNotice("Caption generated from the source description.");
      reload();
      reloadEligible();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    setBusy(editing.id);
    try {
      await ap.updateCaption(editing.id, { caption: draft });
      setEditing(null);
      reload();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (c: AiCaptionDTO) => {
    if (!confirm("Delete this caption set?")) return;
    await ap.deleteCaption(c.id).catch(() => undefined);
    reload();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="AI Content Studio"
        subtitle="Captions, hooks, hashtags and platform variants generated from real source descriptions. Every caption records its provider and model."
        action={<Pill tone={provider?.configured ? "good" : "warn"}>{provider?.configured ? `${provider.provider} · ${provider.model}` : "AI provider not configured"}</Pill>}
      />

      {!provider?.configured && (
        <p className="ap-glass p-4 text-sm text-amber-200">
          Add an OpenAI-compatible provider in <span className="font-semibold">AI Providers</span> to generate captions. Until then nothing is generated and no placeholder text is created.
        </p>
      )}

      <div className="ap-glass flex flex-wrap items-end gap-3 p-3">
        <Field label="Writing style">
          <select value={style} onChange={(e) => setStyle(e.target.value as ContentStyle)} className={`${inputClass} min-w-56`}>
            {CONTENT_STYLES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </Field>
        <p className="pb-2 text-xs text-zinc-500">Captions never invent quotes or events; thin sources produce general captions that point to the original post.</p>
      </div>

      {notice && <p className="ap-glass p-3 text-sm text-sky-200">{notice}</p>}
      {error && <ErrorNote>{error}</ErrorNote>}

      <Card title={`Eligible media (${eligible?.items.length ?? 0})`}>
        {!eligible?.items.length ? (
          <Empty>No imported media yet. Confirm reuse permission and import media in Content Discovery.</Empty>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {eligible.items.map((item) => (
              <div key={item.id} className="flex items-center gap-2 rounded-xl bg-white/[0.03] p-2">
                {item.mediaUrl && item.mediaKind === "image" ? (
                  <img src={item.mediaUrl} alt="" className="size-12 rounded-lg object-cover" />
                ) : (
                  <span className="flex size-12 items-center justify-center rounded-lg bg-black/30 text-xs text-zinc-500">🎬</span>
                )}
                <p className="min-w-0 flex-1 truncate text-xs text-zinc-300">{item.sourceName} · {item.description.slice(0, 60) || "media"}</p>
                <Button variant="subtle" className="!px-2 !py-1.5" disabled={!provider?.configured || busy === item.id} onClick={() => generate(item)}>
                  <Sparkles className="size-3.5" /> {busy === item.id ? "…" : "Caption"}
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Caption library">
        {!captions?.items.length ? (
          <Empty>No captions yet.</Empty>
        ) : (
          <div className="space-y-3">
            {captions.items.map((c) => (
              <article key={c.id} className="rounded-xl bg-white/[0.03] p-3 ring-1 ring-white/5">
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                  <Pill tone="neon">{CONTENT_STYLES.find((s) => s.id === c.style)?.label ?? c.style}</Pill>
                  <span>{c.provider}/{c.model}</span>
                  <span>· {fmtTime(c.createdAt)}</span>
                  <span className="ml-auto flex gap-1">
                    <button onClick={() => navigator.clipboard?.writeText(c.caption)} className="rounded p-1 hover:bg-white/10" aria-label="Copy caption"><Copy className="size-3.5" /></button>
                    <button onClick={() => { setEditing(c); setDraft(c.caption); }} className="rounded p-1 hover:bg-white/10" aria-label="Edit caption"><Wand2 className="size-3.5" /></button>
                    <button onClick={() => remove(c)} className="rounded p-1 text-rose-300 hover:bg-rose-500/20" aria-label="Delete caption"><Trash2 className="size-3.5" /></button>
                  </span>
                </div>
                {editing?.id === c.id ? (
                  <div className="space-y-2">
                    <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={4} className={inputClass} />
                    <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button onClick={saveEdit} disabled={busy === c.id}>Save</Button></div>
                  </div>
                ) : (
                  <>
                    <p className="whitespace-pre-wrap text-sm text-zinc-200">{c.caption}</p>
                    {c.hook && <p className="mt-1 text-xs text-fuchsia-300">Hook: {c.hook}</p>}
                    {!!c.hashtags.length && <p className="mt-2 text-xs text-sky-300">{c.hashtags.map((h) => `#${h}`).join(" ")}</p>}
                    {Object.keys(c.perPlatform).length > 0 && (
                      <details className="mt-2 text-xs text-zinc-400">
                        <summary className="cursor-pointer text-zinc-500">Platform-specific variants</summary>
                        <div className="mt-1 space-y-1">
                          {Object.entries(c.perPlatform).map(([k, v]) => <p key={k}><span className="font-semibold text-zinc-300">{k}:</span> {v}</p>)}
                        </div>
                      </details>
                    )}
                    {c.attribution && <p className="mt-2 truncate text-[11px] text-zinc-500">Source: {c.attribution}</p>}
                  </>
                )}
              </article>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
