'use client';

import { ArrowUpRight, Lock, LogIn } from 'lucide-react';
import { requestOpenAuthModal } from '@/lib/api';
import { brandConfig, safeHttpHref } from '@/lib/brand';
import type { EntitlementError } from '@/lib/entitlements';

interface EntitlementNoticeProps {
  error: EntitlementError;
}

export function EntitlementNotice({ error }: EntitlementNoticeProps) {
  const targetUrl = safeHttpHref(error.upgradeUrl || brandConfig.upgradeUrl);
  const isAuthRequired = error.code === 'AUTH_REQUIRED';
  const heading = isAuthRequired
    ? 'Authentication Required'
    : 'Plan Entitlement Required';

  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-xl border border-[var(--warning)]/35 bg-[var(--warning-bg)] p-4 text-sm text-[var(--warning)] sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-2.5">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="space-y-0.5">
          <p className="font-semibold">{heading}</p>
          <p className="text-xs leading-relaxed">{error.message}</p>
        </div>
      </div>

      {isAuthRequired ? (
        <button
          type="button"
          onClick={() => requestOpenAuthModal()}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
        >
          <LogIn className="h-3.5 w-3.5" />
          <span>Sign In</span>
        </button>
      ) : targetUrl ? (
        <a
          href={targetUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
        >
          <span>Manage Access</span>
          <ArrowUpRight className="h-3.5 w-3.5" />
        </a>
      ) : null}
    </div>
  );
}
