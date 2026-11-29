export default function RadarLoading() {
  return (
    <div aria-label="Loading Job Radar workbench" className="space-y-6">
      <div className="space-y-2 border-b border-[var(--border-subtle)] pb-5">
        <div className="h-4 w-48 animate-pulse rounded bg-[var(--bg-subtle)]" />
        <div className="h-8 w-80 max-w-full animate-pulse rounded bg-[var(--bg-subtle)]" />
        <div className="h-4 w-96 max-w-full animate-pulse rounded bg-[var(--bg-subtle)]" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="h-20 animate-pulse rounded-xl bg-[var(--bg-surface)]" />
        <div className="h-20 animate-pulse rounded-xl bg-[var(--bg-surface)]" />
        <div className="h-20 animate-pulse rounded-xl bg-[var(--bg-surface)]" />
        <div className="h-20 animate-pulse rounded-xl bg-[var(--bg-surface)]" />
      </div>
      <div className="h-64 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
    </div>
  );
}
