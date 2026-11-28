export default function PacketsLoading() {
  return (
    <div
      aria-label="Loading Application Packets workspace"
      className="space-y-6"
    >
      <div className="space-y-2 border-b border-[var(--border-subtle)] pb-6">
        <div className="h-4 w-48 animate-pulse rounded bg-[var(--bg-subtle)]" />
        <div className="h-8 w-80 max-w-full animate-pulse rounded bg-[var(--bg-subtle)]" />
        <div className="h-4 w-96 max-w-full animate-pulse rounded bg-[var(--bg-subtle)]" />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="h-80 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-4" />
        <div className="h-96 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-8" />
      </div>
    </div>
  );
}
