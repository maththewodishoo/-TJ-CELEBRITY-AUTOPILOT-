import { useEffect, useState } from "react";
import { CheckCircle2, Cpu, Eye, EyeOff, Save, Trash2 } from "lucide-react";
import { ap } from "../../lib/autopilot";
import { Button, Card, ErrorNote, Field, PageHeader, Pill, inputClass, useLoad } from "../../components/autopilot/ui";

const PRESETS = [
  { label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { label: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
  { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "meta-llama/llama-3.1-8b-instruct:free" },
  { label: "Together", baseUrl: "https://api.together.xyz/v1", model: "meta-llama/Llama-3.3-70B-Instruct-Turbo" },
  { label: "Ollama (self-hosted)", baseUrl: "https://your-ollama.example.com/v1", model: "llama3.1" },
];

export function AiProvidersPage() {
  const { data, error, reload } = useLoad(() => ap.aiProvider());
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    setBaseUrl(data.baseUrl);
    setModel(data.model);
  }, [data]);

  const save = async () => {
    setBusy(true);
    setFailed(null);
    setNotice(null);
    try {
      const saved = await ap.saveAiProvider({ baseUrl, model, apiKey: apiKey || undefined });
      setNotice(`Saved ${saved.provider} · ${saved.model}. The key is stored encrypted.`);
      setApiKey("");
      reload();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setFailed(null);
    setNotice(null);
    try {
      const r = await ap.testAiProvider();
      setNotice(`Provider responded using ${r.model}: “${r.reply}”`);
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!confirm("Remove the AI provider configuration?")) return;
    await ap.deleteAiProvider().catch(() => undefined);
    setApiKey("");
    reload();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="AI Providers"
        subtitle="Any OpenAI-compatible chat-completions provider. Keys are encrypted server-side; the browser only sees a masked hint."
        action={<Pill tone={data?.configured ? "good" : "warn"}>{data?.configured ? "configured" : "not configured"}</Pill>}
      />
      {error && <ErrorNote>{error}</ErrorNote>}

      <Card title="Provider">
        <div className="mb-3 flex flex-wrap gap-1.5">
          {PRESETS.map((p) => (
            <button key={p.label} onClick={() => { setBaseUrl(p.baseUrl); setModel(p.model); }} className="rounded-full bg-white/5 px-2.5 py-1 text-[11px] text-zinc-300 ring-1 ring-white/10 hover:bg-white/10">{p.label}</button>
          ))}
        </div>
        <div className="space-y-3">
          <Field label="Base URL" hint="Must be a public https address that exposes /chat/completions.">
            <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className={inputClass} placeholder="https://api.openai.com/v1" />
          </Field>
          <Field label="Model"><input value={model} onChange={(e) => setModel(e.target.value)} className={inputClass} placeholder="gpt-4o-mini" /></Field>
          <Field label="API key" hint={data?.keyHint ? `Current key ends in ${data.keyHint}. Leave blank to keep it.` : "Stored encrypted with the instance key; never logged or sent to the browser."}>
            <div className="flex gap-2">
              <input value={apiKey} onChange={(e) => setApiKey(e.target.value)} type={show ? "text" : "password"} autoComplete="off" spellCheck={false} className={inputClass} placeholder={data?.configured ? "Leave blank to keep the saved key" : "Paste provider API key"} />
              <Button variant="ghost" onClick={() => setShow((s) => !s)} className="!px-3">{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</Button>
            </div>
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button onClick={save} disabled={busy || !model.trim()}><Save className="size-4" /> {busy ? "Saving…" : "Save provider"}</Button>
            <Button variant="subtle" onClick={test} disabled={busy || !data?.configured}><Cpu className="size-4" /> Test connection</Button>
            {data?.configured && <Button variant="danger" onClick={remove} disabled={busy}><Trash2 className="size-4" /> Remove</Button>}
          </div>
        </div>
        {failed && <div className="mt-3"><ErrorNote>{failed}</ErrorNote></div>}
        {notice && <p className="mt-3 flex items-start gap-2 rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-200 ring-1 ring-emerald-400/25"><CheckCircle2 className="mt-0.5 size-4 shrink-0" /> {notice}</p>}
      </Card>

      <Card title="Notes">
        <ul className="list-disc space-y-1 pl-5 text-sm text-zinc-400">
          <li>The dashboard opens without any AI key. Caption generation stays disabled and clearly labelled.</li>
          <li>If a provider fails, the error is shown. No placeholder caption is ever stored.</li>
          <li>Free tiers: Groq and OpenRouter offer free models; pick one of those presets to start without a paid plan.</li>
        </ul>
      </Card>
    </div>
  );
}
