export default function CandidateLoading() {
  return (
    <div
      aria-label="Loading Candidate Grounding workspace"
      className="space-y-6"
    >
      <div className="space-y-2 border-b border-[var(--border-subtle)] pb-6">
        <div className="h-4 w-44 animate-pulse rounded bg-[var(--bg-subtle)]" />
        <div className="h-8 w-80 max-w-full animate-pulse rounded bg-[var(--bg-subtle)]" />
        <div className="h-4 w-96 max-w-full animate-pulse rounded bg-[var(--bg-subtle)]" />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="h-96 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-5" />
        <div className="h-96 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-7" />
      </div>
    </div>
  );
}
