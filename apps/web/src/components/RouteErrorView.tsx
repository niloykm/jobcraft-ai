'use client';

import { AlertCircle, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useEffect } from 'react';

interface RouteErrorViewProps {
  error: Error & { digest?: string };
  reset: () => void;
  title?: string;
  backHref?: string;
  backLabel?: string;
}

export function RouteErrorView({
  error,
  reset,
  title = 'Something went wrong',
  backHref = '/',
  backLabel = 'Return to Job Intake',
}: RouteErrorViewProps) {
  useEffect(() => {
    console.error('Route error boundary captured:', error);
  }, [error]);

  return (
    <div className="mx-auto my-8 max-w-xl rounded-xl border border-[var(--danger)]/30 bg-[var(--bg-surface)] p-6 shadow-xs">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--danger-bg)] text-[var(--danger)]">
          <AlertCircle className="h-5 w-5" />
        </span>
        <div className="space-y-2">
          <h1 className="text-lg font-bold text-[var(--text-primary)]">{title}</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {error.message || 'An unexpected error occurred while rendering this view.'}
          </p>
          {error.digest && (
            <p className="font-mono text-xs text-[var(--text-muted)]">
              Reference: {error.digest}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={reset}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Try Again</span>
            </button>
            <Link
              href={backHref}
              className="inline-flex items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
            >
              {backLabel}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
