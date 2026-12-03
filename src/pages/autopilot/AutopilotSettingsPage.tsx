import { Link } from "react-router";
import { ArrowRight, Cpu, Plug, Settings2, Smartphone } from "lucide-react";
import { ap } from "../../lib/autopilot";
import { Card, PageHeader, Pill, useLoad } from "../../components/autopilot/ui";

const LINKS = [
  { to: "/workspace", title: "Workspace settings", detail: "Name, members, timezone and defaults.", icon: Settings2 },
  { to: "/automation", title: "Automation rules", detail: "Approval or automatic mode, limits and channels.", icon: Settings2 },
  { to: "/ai-providers", title: "AI providers", detail: "OpenAI-compatible key, model and connection test.", icon: Cpu },
  { to: "/buffer", title: "Buffer integration", detail: "The primary publishing engine.", icon: Plug },
];

export function AutopilotSettingsPage() {
  const { data } = useLoad(() => ap.overview());
  return (
    <div className="space-y-5">
      <PageHeader title="Settings" subtitle="Configuration for TJ Celebrity Content Autopilot. Everything here is workspace-scoped." />

      <div className="grid gap-3 sm:grid-cols-2">
        {LINKS.map(({ to, title, detail, icon: Icon }) => (
          <Link key={to} to={to} className="ap-glass flex items-center gap-3 p-4 transition hover:bg-white/[0.08]">
            <span className="flex size-10 items-center justify-center rounded-xl ap-neon text-white"><Icon className="size-5" /></span>
            <span className="min-w-0 flex-1"><span className="block font-medium text-white">{title}</span><span className="block text-xs text-zinc-400">{detail}</span></span>
            <ArrowRight className="size-4 text-zinc-500" />
          </Link>
        ))}
      </div>

      <Card title="Status">
        <ul className="space-y-2 text-sm">
          <li className="flex items-center justify-between"><span className="text-zinc-400">Approval mode</span><Pill tone="good">default</Pill></li>
          <li className="flex items-center justify-between"><span className="text-zinc-400">Buffer</span><Pill tone={data?.bufferState === "connected" ? "good" : "warn"}>{data?.bufferState.replace(/_/g, " ") ?? "…"}</Pill></li>
          <li className="flex items-center justify-between"><span className="text-zinc-400">AI provider</span><Pill tone={data?.aiConfigured ? "good" : "warn"}>{data?.aiConfigured ? "configured" : "not configured"}</Pill></li>
        </ul>
      </Card>

      <Card title="Install on iPhone">
        <div className="flex items-start gap-3 text-sm text-zinc-300">
          <Smartphone className="mt-0.5 size-5 shrink-0 text-sky-300" />
          <p>
            Open this site in Safari, tap <span className="font-semibold text-white">Share</span>, then{" "}
            <span className="font-semibold text-white">Add to Home Screen</span>. The app launches full-screen with a dark
            status bar and works from the home screen like a native app.
          </p>
        </div>
      </Card>
    </div>
  );
}
