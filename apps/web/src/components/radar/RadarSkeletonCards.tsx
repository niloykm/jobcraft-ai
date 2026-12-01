'use client';

export function RadarSkeletonCards({ count = 3 }: { count?: number }) {
  return (
    <div
      aria-busy="true"
      aria-label="Scanning jobs"
      className="space-y-3"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={`radar-skeleton-${idx}`}
          className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex-1 space-y-2">
              <div className="h-5 w-3/5 animate-pulse rounded-md bg-[var(--bg-subtle)]" />
              <div className="flex flex-wrap items-center gap-2">
                <div className="h-4 w-28 animate-pulse rounded bg-[var(--bg-subtle)]" />
                <div className="h-4 w-24 animate-pulse rounded bg-[var(--bg-subtle)]" />
                <div className="h-4 w-16 animate-pulse rounded bg-[var(--bg-subtle)]" />
              </div>
            </div>
            <div className="h-8 w-24 shrink-0 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            <div className="flex flex-wrap gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
              <div className="h-5 w-16 animate-pulse rounded bg-[var(--bg-subtle)]" />
              <div className="h-5 w-20 animate-pulse rounded bg-[var(--bg-subtle)]" />
              <div className="h-5 w-14 animate-pulse rounded bg-[var(--bg-subtle)]" />
            </div>
            <div className="flex flex-wrap gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
              <div className="h-5 w-20 animate-pulse rounded bg-[var(--bg-subtle)]" />
              <div className="h-5 w-16 animate-pulse rounded bg-[var(--bg-subtle)]" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
            <div className="h-8 w-32 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
            <div className="h-8 w-20 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
            <div className="h-8 w-24 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
          </div>
        </div>
      ))}
    </div>
  );
}
