import { cn } from "../lib/format";

/** TJ Celebrity Content Autopilot mark: a spark over a signal ring (navy + neon gradient). */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn("size-8", className)} aria-hidden>
      <defs>
        <linearGradient id="ap-logo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4d7cff" />
          <stop offset="0.55" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#d946ef" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="#080e24" />
      <rect x="1" y="1" width="62" height="62" rx="15" fill="none" stroke="url(#ap-logo)" strokeOpacity="0.55" />
      <circle cx="32" cy="32" r="16.5" fill="none" stroke="url(#ap-logo)" strokeWidth="2" strokeOpacity="0.55" />
      <circle cx="32" cy="32" r="9.5" fill="none" stroke="url(#ap-logo)" strokeWidth="2" />
      <path d="M32 14.5 35.6 28.4 49.5 32 35.6 35.6 32 49.5 28.4 35.6 14.5 32 28.4 28.4Z" fill="url(#ap-logo)" />
    </svg>
  );
}

export function Wordmark({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn("flex min-w-0 items-center gap-2.5", className)}>
      <Logo className="size-8 shrink-0" />
      <span className="min-w-0 leading-tight">
        <span className="block truncate text-[15px] font-semibold tracking-tight text-white">
          TJ <span className="ap-text-neon">Autopilot</span>
        </span>
        {!compact && <span className="block truncate text-[10px] font-medium uppercase tracking-[0.16em] text-zinc-500">Celebrity Content</span>}
      </span>
    </span>
  );
}
