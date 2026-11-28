'use client';

import { useEffect } from 'react';
import { brandConfig } from '@/lib/brand';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Root layout error boundary captured:', error);
  }, [error]);

  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center bg-[#F8F9FA] p-6 text-[#111827]">
        <div className="w-full max-w-lg rounded-xl border border-[#DCE1E7] bg-white p-6 shadow-xs">
          <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#B91C1C]">
            {brandConfig.productName} — Recovery Mode
          </p>
          <h1 className="mt-2 text-xl font-bold">Application Error</h1>
          <p className="mt-2 text-sm text-[#374151]">
            {error.message || 'An unexpected error interrupted rendering.'}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={reset}
              className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF]"
            >
              Reload Workspace
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
