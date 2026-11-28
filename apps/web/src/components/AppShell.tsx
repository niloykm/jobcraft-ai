'use client';

import type { HealthResponse } from '@jobcraft/shared';
import { motion } from 'framer-motion';
import {
  Briefcase,
  Check,
  ChevronRight,
  FileCheck2,
  FolderGit2,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import {
  fetchHealth,
  readWorkspaceSummary,
  WORKSPACE_UPDATED_EVENT,
  type WorkspaceSummary,
} from '@/lib/api';
import { brandConfig, safeHttpHref } from '@/lib/brand';

const NAV_ITEMS = [
  { href: '/', label: 'Job Intake', mobileLabel: 'Intake', icon: Briefcase },
  {
    href: '/candidate',
    label: 'Candidate',
    mobileLabel: 'Candidate',
    icon: FolderGit2,
  },
  {
    href: '/packets',
    label: 'Packets',
    mobileLabel: 'Packets',
    icon: FileCheck2,
  },
] as const;

const WORKFLOW_STEPS = [
  {
    stepNumber: 1,
    href: '/',
    title: 'Job Post Intake',
    shortTitle: 'Job Post Intake',
  },
  {
    stepNumber: 2,
    href: '/candidate',
    title: 'Candidate & GitHub Grounding',
    shortTitle: 'Candidate Grounding',
  },
  {
    stepNumber: 3,
    href: '/packets',
    title: 'ATS Alignment & Application Packet',
    shortTitle: 'ATS & Application Packet',
  },
] as const;

const INITIAL_SUMMARY: WorkspaceSummary = {
  jobsCount: 0,
  hasProfile: false,
  skillsCount: 0,
  packetsCount: 0,
};

function isNavItemActive(href: string, pathname: string): boolean {
  if (href === '/') return pathname === '/';
  if (href === '/candidate') {
    return pathname.startsWith('/candidate') || pathname.startsWith('/profile');
  }
  return pathname.startsWith(href);
}

function getActiveStepIndex(pathname: string): number {
  if (pathname === '/') return 0;
  if (pathname.startsWith('/candidate') || pathname.startsWith('/profile')) {
    return 1;
  }
  if (pathname.startsWith('/packets')) return 2;
  return -1;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [apiOffline, setApiOffline] = useState(false);
  const [summary, setSummary] = useState<WorkspaceSummary>(INITIAL_SUMMARY);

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

  useEffect(() => {
    const syncSummary = () => setSummary(readWorkspaceSummary());
    syncSummary();
    window.addEventListener(WORKSPACE_UPDATED_EVENT, syncSummary);
    window.addEventListener('storage', syncSummary);
    return () => {
      window.removeEventListener(WORKSPACE_UPDATED_EVENT, syncSummary);
      window.removeEventListener('storage', syncSummary);
    };
  }, [pathname]);

  const supportHref = safeHttpHref(brandConfig.supportUrl);
  const privacyHref = safeHttpHref(brandConfig.privacyUrl);
  const termsHref = safeHttpHref(brandConfig.termsUrl);
  const hasFooterLinks = Boolean(
    brandConfig.supportEmail || supportHref || privacyHref || termsHref
  );

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="sticky top-0 z-40 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center lg:justify-between sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 rounded-lg py-0.5 pr-2"
            >
              <span
                aria-hidden="true"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-primary)] font-mono text-xs font-bold tracking-tight text-white"
              >
                {brandConfig.logoMonogram}
              </span>
              <span className="flex flex-col">
                <span className="text-sm font-bold tracking-tight text-[var(--text-primary)]">
                  {brandConfig.productName}
                </span>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  {brandConfig.tagline}
                </span>
              </span>
            </Link>

            <div className="min-h-6 lg:hidden">
              <UtilityStatusBadge health={health} apiOffline={apiOffline} />
            </div>
          </div>

          <nav
            aria-label="Primary navigation"
            className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1 sm:flex sm:items-center sm:self-start lg:self-auto"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = isNavItemActive(item.href, pathname);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`relative z-10 flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium whitespace-nowrap sm:px-4 sm:py-2 sm:text-sm ${
                    active
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="primary-nav-pill"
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

          <div className="hidden min-w-[132px] justify-end lg:flex">
            <UtilityStatusBadge health={health} apiOffline={apiOffline} />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <WorkflowStepper pathname={pathname} summary={summary} />
        {children}
      </main>

      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-4 text-xs text-[var(--text-muted)] sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            {brandConfig.productName}
            {brandConfig.companyName !== brandConfig.productName
              ? ` by ${brandConfig.companyName}`
              : ''}{' '}
            — Grounded ATS alignment &amp; application packets.
          </p>
          {hasFooterLinks ? (
            <div className="flex flex-wrap items-center gap-4">
              {brandConfig.supportEmail && (
                <a
                  href={`mailto:${encodeURIComponent(brandConfig.supportEmail)}`}
                  className="hover:text-[var(--text-primary)] hover:underline"
                >
                  {brandConfig.supportEmail}
                </a>
              )}
              {supportHref && (
                <a
                  href={supportHref}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-[var(--text-primary)] hover:underline"
                >
                  Support
                </a>
              )}
              {privacyHref && (
                <a
                  href={privacyHref}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-[var(--text-primary)] hover:underline"
                >
                  Privacy
                </a>
              )}
              {termsHref && (
                <a
                  href={termsHref}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-[var(--text-primary)] hover:underline"
                >
                  Terms
                </a>
              )}
            </div>
          ) : (
            <p className="font-mono">
              {brandConfig.footerNote ||
                'Single-Column ATS Exports & Verified Grounding'}
            </p>
          )}
        </div>
      </footer>
    </div>
  );
}

function WorkflowStepper({
  pathname,
  summary,
}: {
  pathname: string;
  summary: WorkspaceSummary;
}) {
  const activeStepIndex = getActiveStepIndex(pathname);
  if (activeStepIndex === -1) return null;

  const stepMeta = [
    {
      done: summary.jobsCount > 0,
      statusText:
        summary.jobsCount > 0
          ? `${summary.jobsCount} role${summary.jobsCount === 1 ? '' : 's'} parsed`
          : 'Paste JD or URL',
    },
    {
      done: summary.hasProfile,
      statusText: summary.hasProfile
        ? `${summary.skillsCount} verified skill${summary.skillsCount === 1 ? '' : 's'}`
        : 'Add resume or GitHub',
    },
    {
      done: summary.packetsCount > 0,
      statusText:
        summary.packetsCount > 0
          ? `${summary.packetsCount} packet${summary.packetsCount === 1 ? '' : 's'} ready`
          : 'Generate & export kit',
    },
  ];

  const activeStep = WORKFLOW_STEPS[activeStepIndex];
  const activeMeta = stepMeta[activeStepIndex];

  return (
    <section
      aria-label="Workflow steps"
      className="mb-6 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 sm:p-2"
    >
      {/* Mobile compact progress summary */}
      <div className="space-y-2 md:hidden">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <span className="tabular-nums inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[var(--accent-primary)] font-mono text-[11px] font-semibold text-white">
              {activeStep?.stepNumber}
            </span>
            <span className="truncate font-semibold text-[var(--text-primary)]">
              {activeStep?.title}
            </span>
          </div>
          <span className="tabular-nums shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
            {activeMeta?.statusText}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {WORKFLOW_STEPS.map((step, idx) => {
            const current = idx === activeStepIndex;
            const completed = stepMeta[idx]?.done;
            return (
              <Link
                key={step.href}
                href={step.href}
                aria-label={`Step ${step.stepNumber}: ${step.title}`}
                className={`h-1.5 rounded-full transition-colors ${
                  current
                    ? 'bg-[var(--accent-primary)]'
                    : completed
                      ? 'bg-[var(--success)]/75'
                      : 'bg-[var(--border-subtle)]'
                }`}
              />
            );
          })}
        </div>
      </div>

      {/* Desktop / Tablet 3-step connected rail */}
      <ol className="hidden grid-cols-3 gap-2 md:grid">
        {WORKFLOW_STEPS.map((step, idx) => {
          const current = idx === activeStepIndex;
          const meta = stepMeta[idx];
          const completed = Boolean(meta?.done);

          return (
            <li key={step.href} className="min-w-0">
              <Link
                href={step.href}
                aria-current={current ? 'step' : undefined}
                className={`group flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
                  current
                    ? 'border-[var(--accent-primary)]/35 bg-[var(--accent-soft)]'
                    : 'border-transparent bg-transparent hover:border-[var(--border-subtle)] hover:bg-[var(--bg-canvas)]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`tabular-nums flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono text-xs font-semibold ${
                      current
                        ? 'bg-[var(--accent-primary)] text-white'
                        : completed
                          ? 'bg-[var(--success-bg)] text-[var(--success)]'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {completed && !current ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      step.stepNumber
                    )}
                  </span>

                  <div className="min-w-0">
                    <p
                      className={`truncate text-xs font-semibold ${
                        current
                          ? 'text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {step.stepNumber}. {step.title}
                    </p>
                    <p className="tabular-nums truncate font-mono text-[11px] text-[var(--text-muted)]">
                      {meta?.statusText}
                    </p>
                  </div>
                </div>

                {idx < WORKFLOW_STEPS.length - 1 && (
                  <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] lg:block" />
                )}
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function UtilityStatusBadge({
  health,
  apiOffline,
}: {
  health: HealthResponse | null;
  apiOffline: boolean;
}) {
  if (!health && !apiOffline) {
    return null;
  }

  if (apiOffline) {
    return (
      <motion.span
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2 }}
        title="Backend service is unreachable. Cached local workspace data remains available."
        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-2.5 py-1 text-xs font-medium whitespace-nowrap text-[var(--danger)]"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--danger)]" />
        Service Offline
      </motion.span>
    );
  }

  if (health?.geminiConfigured) {
    return (
      <motion.span
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2 }}
        title="Gemini AI extraction and packet tailoring enabled"
        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--success)]/25 bg-[var(--success-bg)] px-2.5 py-1 text-xs font-medium whitespace-nowrap text-[var(--success)]"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" />
        AI Assisted
      </motion.span>
    );
  }

  return (
    <motion.span
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2 }}
      title="Deterministic grounded ATS scoring and packet engine active"
      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium whitespace-nowrap text-[var(--text-secondary)]"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)]" />
      Standard Engine
    </motion.span>
  );
}
