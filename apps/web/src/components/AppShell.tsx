'use client';

import type { HealthResponse } from '@jobcraft/shared';
import { motion } from 'framer-motion';
import { Briefcase, FileCheck2, FolderGit2 } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { fetchHealth } from '@/lib/api';

const NAV_ITEMS = [
  { href: '/', label: 'Job Intake', mobileLabel: 'Intake', icon: Briefcase },
  {
    href: '/profile',
    label: 'Candidate Grounding',
    mobileLabel: 'Candidate',
    icon: FolderGit2,
  },
  {
    href: '/packets',
    label: 'Application Studio',
    mobileLabel: 'Packets',
    icon: FileCheck2,
  },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [apiOffline, setApiOffline] = useState(false);

  useEffect(() => {
    let active = true;
    fetchHealth()
      .then((data) => {
        if (!active) return;
        setHealth(data);
        setApiOffline(false);
      })
      .catch(() => {
        if (!active) return;
        setApiOffline(true);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="sticky top-0 z-40 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center lg:justify-between sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 rounded-lg py-1 pr-2"
            >
              <span
                aria-hidden="true"
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-primary)] text-white"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="4" y="4" width="16" height="16" rx="2" />
                  <path d="M8 9h8" />
                  <path d="M8 13h5" />
                  <path d="M8 17h3" />
                </svg>
              </span>
              <span className="flex flex-col">
                <span className="text-sm font-bold tracking-tight text-[var(--text-primary)]">
                  JobCraft AI
                </span>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  Intake &amp; Packet Workbench
                </span>
              </span>
            </Link>

            <div className="lg:hidden">
              <StatusBadge health={health} apiOffline={apiOffline} compact />
            </div>
          </div>

          <nav
            aria-label="Primary navigation"
            className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1 sm:flex sm:items-center sm:self-start lg:self-auto"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === '/'
                  ? pathname === '/'
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`relative z-10 flex flex-col items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium whitespace-nowrap sm:flex-row sm:gap-1.5 sm:px-3.5 sm:py-2 sm:text-sm ${
                    active
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="jobcraft-nav-pill"
                      transition={{ type: 'spring', stiffness: 400, damping: 31 }}
                      className="absolute inset-0 -z-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xs"
                    />
                  )}
                  <Icon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                  <span className="sm:hidden">{item.mobileLabel}</span>
                  <span className="hidden sm:inline">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="hidden shrink-0 lg:block">
            <StatusBadge health={health} apiOffline={apiOffline} />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {children}
      </main>

      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-4 text-xs text-[var(--text-muted)] sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            JobCraft AI — Honest ATS alignment &amp; grounded application packets.
          </p>
          <p className="font-mono">
            Supports Pasted JDs, LinkedIn &amp; Facebook Posts + Single-Column ATS
            Exports
          </p>
        </div>
      </footer>
    </div>
  );
}

function StatusBadge({
  health,
  apiOffline,
  compact = false,
}: {
  health: HealthResponse | null;
  apiOffline: boolean;
  compact?: boolean;
}) {
  if (apiOffline) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-2.5 py-1 text-xs font-medium whitespace-nowrap text-[var(--danger)]">
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--danger)]" />
        API offline
      </span>
    );
  }

  if (!health) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium whitespace-nowrap text-[var(--text-muted)]">
        Connecting
      </span>
    );
  }

  if (health.geminiConfigured) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--success)]/25 bg-[var(--success-bg)] px-2.5 py-1 text-xs font-medium whitespace-nowrap text-[var(--success)]">
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" />
        {compact ? 'Gemini AI' : 'Gemini Dual-Tier Ready'}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium whitespace-nowrap text-[var(--text-secondary)]">
      <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)]" />
      {compact ? 'Deterministic' : 'Deterministic Engine'}
    </span>
  );
}
