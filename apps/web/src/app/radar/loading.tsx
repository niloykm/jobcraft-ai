import { RadarSkeletonCards } from '@/components/radar/RadarSkeletonCards';

export default function RadarLoading() {
  return (
    <div aria-label="Loading Job Radar workbench" className="space-y-5">
      <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <div className="h-8 w-44 animate-pulse rounded bg-[var(--bg-subtle)]" />
          <div className="h-4 w-80 max-w-full animate-pulse rounded bg-[var(--bg-subtle)]" />
        </div>
        <div className="flex gap-2">
          <div className="h-8 w-28 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
          <div className="h-8 w-28 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
        </div>
      </div>

      <div className="h-44 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />

      <RadarSkeletonCards count={3} />
    </div>
  );
}
