import { useState } from "react";
import { useSearchParams } from "react-router";
import { Download, ExternalLink, ShieldCheck } from "lucide-react";
import { ap, fmtTime, type DiscoveredPostDTO, type MediaPermission } from "../../lib/autopilot";
import { Button, Card, Empty, ErrorNote, PageHeader, Pill, inputClass, useLoad } from "../../components/autopilot/ui";

const PERMISSIONS: { value: MediaPermission; label: string; tone: "neutral" | "warn" | "good" | "bad" }[] = [
  { value: "unverified", label: "Unverified", tone: "neutral" },
  { value: "owned", label: "I own it", tone: "good" },
  { value: "permitted", label: "Permission granted", tone: "good" },
  { value: "denied", label: "Not permitted", tone: "bad" },
];

export function DiscoveryPage() {
  const [params] = useSearchParams();
  const [sourceId, setSourceId] = useState(params.get("source") ?? "");
  const [filter, setFilter] = useState("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { data: sources } = useLoad(() => ap.sources());
  const { data, error, reload } = useLoad(
    () =>
      ap.discovered({
        sourceId: sourceId || undefined,
        permission: filter.startsWith("p:") ? filter.slice(2) : undefined,
        media: filter === "media" ? "1" : undefined,
        imported: filter === "imported" ? "1" : undefined,
      }),
    [sourceId, filter],
  );

  const setPermission = async (item: DiscoveredPostDTO, permission: MediaPermission) => {
    setBusy(item.id);
    setNotice(null);
    try {
      await ap.setPermission(item.id, permission);
      reload();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const importMedia = async (item: DiscoveredPostDTO) => {
    setBusy(item.id);
    setNotice(null);
    try {
      await ap.importMedia(item.id);
      setNotice("Authorised media imported into R2.");
      reload();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Content Discovery"
        subtitle="Recent publicly available posts. Discovery is separate from permission: nothing is downloaded until you confirm you own the media or have permission to reuse it."
      />

      <div className="ap-glass flex flex-wrap items-center gap-2 p-3">
        <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} className={`${inputClass} w-auto min-w-40`}>
          <option value="">All sources</option>
          {sources?.items.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <div className="flex flex-wrap gap-1">
          {[{ v: "all", l: "All" }, { v: "media", l: "Has media" }, { v: "imported", l: "Imported" }, { v: "p:owned", l: "Owned" }, { v: "p:permitted", l: "Permitted" }, { v: "p:unverified", l: "Unverified" }].map((f) => (
            <button key={f.v} onClick={() => setFilter(f.v)} className={`rounded-lg px-2.5 py-1.5 text-xs ring-1 ${filter === f.v ? "bg-brand-500/20 text-brand-200 ring-brand-400/40" : "bg-white/5 text-zinc-400 ring-white/10"}`}>{f.l}</button>
          ))}
        </div>
      </div>

      {notice && <p className="ap-glass p-3 text-sm text-sky-200">{notice}</p>}
      {error && <ErrorNote>{error}</ErrorNote>}

      {!data?.items.length ? (
        <Empty>No discovered posts yet. Add a source with a public feed, then press Discover on the Sources page.</Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.items.map((item) => {
            const perm = PERMISSIONS.find((p) => p.value === item.permission) ?? PERMISSIONS[0];
            return (
              <Card key={item.id} className="flex flex-col">
                <div className="mb-2 overflow-hidden rounded-xl bg-black/30">
                  {item.mediaUrl && item.mediaKind === "image" ? (
                    <img src={item.mediaUrl} alt="" loading="lazy" className="h-40 w-full object-cover" />
                  ) : item.mediaUrl ? (
                    <div className="flex h-40 items-center justify-center text-xs text-zinc-400">🎬 Video · {item.mediaKind}</div>
                  ) : (
                    <div className="flex h-24 items-center justify-center text-xs text-zinc-500">Metadata only — no media in feed</div>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-zinc-300">{item.sourceName}</span>
                  <Pill tone={perm.tone}>{perm.label}</Pill>
                </div>
                <p className="mt-2 line-clamp-3 flex-1 text-sm text-zinc-200">{item.description || "No description in the feed."}</p>
                <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-500">
                  <span>{fmtTime(item.publishedAt)}</span>
                  <a href={item.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-brand-300 hover:text-brand-200">Source <ExternalLink className="size-3" /></a>
                </div>
                <div className="mt-3 space-y-2">
                  <select
                    value={item.permission}
                    disabled={busy === item.id}
                    onChange={(e) => setPermission(item, e.target.value as MediaPermission)}
                    className={`${inputClass} py-1.5 text-xs`}
                  >
                    {PERMISSIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                  </select>
                  {item.importedMediaId ? (
                    <Pill tone="good"><ShieldCheck className="size-3" /> Imported to library</Pill>
                  ) : (
                    <Button
                      variant="subtle"
                      className="w-full"
                      disabled={busy === item.id || !item.mediaUrl || (item.permission !== "owned" && item.permission !== "permitted")}
                      onClick={() => importMedia(item)}
                    >
                      <Download className="size-4" /> {busy === item.id ? "Importing…" : "Import authorised media"}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
