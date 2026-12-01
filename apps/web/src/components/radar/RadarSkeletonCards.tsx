'use client';

import { Loader2, Radar } from 'lucide-react';

export function RadarSkeletonCards({
  count = 3,
  scanning = false,
}: {
  count?: number;
  scanning?: boolean;
}) {
  return (
    <div
      aria-busy="true"
      aria-label={scanning ? 'Scanning jobs' : 'Loading jobs'}
      className="space-y-3"
    >
      <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)]">
        {scanning ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent-primary)]" />
        ) : (
          <Radar className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
        )}
        <span>
          {scanning
            ? 'Scanning configured job sources and scoring fit against your profile...'
            : 'Loading your saved job radar...'}
        </span>
      </div>

      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={`radar-skeleton-${idx}`}
          className="space-y-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 shadow-xs"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex-1 space-y-2">
              <div className="h-5 w-3/5 rounded-md bg-[var(--bg-subtle)]/80" />
              <div className="flex flex-wrap items-center gap-2">
                <div className="h-4 w-28 rounded bg-[var(--bg-subtle)]/80" />
                <div className="h-4 w-24 rounded bg-[var(--bg-subtle)]/80" />
                <div className="h-4 w-16 rounded bg-[var(--bg-subtle)]/80" />
              </div>
            </div>
            <div className="h-8 w-24 shrink-0 rounded-lg bg-[var(--bg-subtle)]/80" />
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="flex flex-wrap gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <div className="h-5 w-16 rounded bg-[var(--bg-subtle)]/80" />
              <div className="h-5 w-20 rounded bg-[var(--bg-subtle)]/80" />
              <div className="h-5 w-14 rounded bg-[var(--bg-subtle)]/80" />
            </div>
            <div className="flex flex-wrap gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <div className="h-5 w-20 rounded bg-[var(--bg-subtle)]/80" />
              <div className="h-5 w-16 rounded bg-[var(--bg-subtle)]/80" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
            <div className="h-8 w-32 rounded-lg bg-[var(--bg-subtle)]/80" />
            <div className="h-8 w-20 rounded-lg bg-[var(--bg-subtle)]/80" />
            <div className="h-8 w-24 rounded-lg bg-[var(--bg-subtle)]/80" />
          </div>
        </div>
      ))}
    </div>
  );
}
