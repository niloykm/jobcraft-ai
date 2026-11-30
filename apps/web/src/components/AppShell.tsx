'use client';

import type { AuthSessionState, HealthResponse } from '@jobcraft/shared';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronRight,
  FileCheck2,
  FolderGit2,
  Radar,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AUTH_UPDATED_EVENT,
  fetchAuthSession,
  fetchHealth,
  OPEN_AUTH_MODAL_EVENT,
  RADAR_UPDATED_EVENT,
  readWorkspaceSummary,
  WORKSPACE_UPDATED_EVENT,
  type WorkspaceSummary,
} from '@/lib/api';
import { brandConfig, safeHttpHref } from '@/lib/brand';
import { AccountMenu } from './AccountMenu';
import { AuthModal } from './AuthModal';
import { NotificationBell } from './radar/NotificationBell';

const NAV_ITEMS = [
  { href: '/', label: 'Job Intake', mobileLabel: 'Intake', icon: Briefcase },
  { href: '/radar', label: 'Job Radar', mobileLabel: 'Radar', icon: Radar },
  {
    href: '/candidate',
    label: 'Candidate',
    mobileLabel: 'Profile',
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
  eligibleRadarCount: 0,
  appliedRadarCount: 0,
  unreadAlertsCount: 0,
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
  const [authSession, setAuthSession] = useState<AuthSessionState | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authBanner, setAuthBanner] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);
  const [summary, setSummary] = useState<WorkspaceSummary>(INITIAL_SUMMARY);
  const authSessionRef = useRef<AuthSessionState | null>(null);

  useEffect(() => {
    authSessionRef.current = authSession;
  }, [authSession]);

  const refreshAuthSession = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!options?.silent) {
        setSessionLoading(true);
      }
      setSessionError(null);
      try {
        const session = await fetchAuthSession();
        setAuthSession(session);
      } catch (err) {
        setSessionError(
          err instanceof Error
            ? err.message
            : 'Unable to check authentication configuration.'
        );
      } finally {
        if (!options?.silent) {
          setSessionLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search) {
      const params = new URLSearchParams(window.location.search);
      const authState = params.get('auth');
      const gmailState = params.get('gmail');
      const reason = params.get('reason');
      let shouldUpdateUrl = false;

      if (authState === 'signed_in') {
        setAuthBanner({
          tone: 'success',
          message:
            gmailState === 'not_granted'
              ? 'Signed in with Google. Gmail draft sync was not granted — connect Gmail from the account menu or Packets tab if you want 1-click PDF draft creation.'
              : 'Signed in with Google. Your profile, saved packets, and Gmail draft access are synced to your session.',
        });
        params.delete('auth');
        params.delete('reason');
        if (gmailState === 'not_granted') {
          params.delete('gmail');
        }
        shouldUpdateUrl = true;
      } else if (authState === 'error') {
        setAuthBanner({
          tone: 'error',
          message:
            reason ||
            'Google sign-in could not be completed. Try again or sign in with Email OTP.',
        });
        params.delete('auth');
        params.delete('reason');
        shouldUpdateUrl = true;
      } else if (
        pathname !== '/packets' &&
        (gmailState === 'connected' || gmailState === 'error')
      ) {
        setAuthBanner(
          gmailState === 'connected'
            ? {
                tone: 'success',
                message:
                  'Gmail draft access (gmail.compose) connected to your workspace.',
              }
            : {
                tone: 'error',
                message:
                  reason ||
                  'Google Gmail authorization could not be completed. Please try again.',
              }
        );
        params.delete('gmail');
        params.delete('reason');
        shouldUpdateUrl = true;
      }

      if (shouldUpdateUrl) {
        const nextQuery = params.toString();
        window.history.replaceState(
          {},
          '',
          `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}`
        );
      }
    }
  }, [pathname]);

  useEffect(() => {
    const handleOpenAuth = () => setAuthModalOpen(true);
    window.addEventListener(OPEN_AUTH_MODAL_EVENT, handleOpenAuth);
    return () => {
      window.removeEventListener(OPEN_AUTH_MODAL_EVENT, handleOpenAuth);
    };
  }, []);

  useEffect(() => {
    if (!authModalOpen) return;
    const current = authSessionRef.current;
    if (!current?.authenticated) {
      void refreshAuthSession({ silent: Boolean(current) });
    }
  }, [authModalOpen, refreshAuthSession]);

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

    void refreshAuthSession();

    return () => {
      active = false;
    };
  }, [refreshAuthSession]);

  useEffect(() => {
    const syncSummary = () => setSummary(readWorkspaceSummary());
    syncSummary();
    window.addEventListener(WORKSPACE_UPDATED_EVENT, syncSummary);
    window.addEventListener(RADAR_UPDATED_EVENT, syncSummary);
    window.addEventListener(AUTH_UPDATED_EVENT, syncSummary);
    window.addEventListener('storage', syncSummary);
    return () => {
      window.removeEventListener(WORKSPACE_UPDATED_EVENT, syncSummary);
      window.removeEventListener(RADAR_UPDATED_EVENT, syncSummary);
      window.removeEventListener(AUTH_UPDATED_EVENT, syncSummary);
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
          <div className="flex min-w-0 items-center justify-between gap-2 lg:contents">
            <Link
              href="/"
              className="order-1 inline-flex min-w-0 items-center gap-2.5 rounded-lg py-0.5 pr-1"
            >
              <span
                aria-hidden="true"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-primary)] font-mono text-xs font-bold tracking-tight text-white"
              >
                {brandConfig.logoMonogram}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-bold tracking-tight text-[var(--text-primary)]">
                  {brandConfig.productName}
                </span>
                <span className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                  {brandConfig.tagline}
                </span>
              </span>
            </Link>

            <div className="order-2 flex shrink-0 items-center justify-end gap-1.5 sm:gap-2 lg:order-3">
              <UtilityStatusBadge health={health} apiOffline={apiOffline} />
              <NotificationBell />
              <AccountMenu
                session={authSession}
                onSessionChange={(nextSession) => {
                  setAuthSession(nextSession);
                  if (!nextSession.authenticated) {
                    setAuthBanner(null);
                  }
                }}
                onOpenSignIn={() => setAuthModalOpen(true)}
                onAuthError={(message) =>
                  setAuthBanner({ tone: 'error', message })
                }
              />
            </div>
          </div>

          <nav
            aria-label="Primary navigation"
            className="order-3 grid w-full grid-cols-4 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1 sm:flex sm:items-center lg:order-2 lg:w-auto"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = isNavItemActive(item.href, pathname);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`relative z-10 flex items-center justify-center gap-1 rounded-lg px-1.5 py-2 text-[11px] font-medium whitespace-nowrap sm:gap-1.5 sm:px-3.5 sm:py-2 sm:text-sm ${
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
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {authBanner && (
          <div
            role={authBanner.tone === 'error' ? 'alert' : 'status'}
            className={`mb-5 flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
              authBanner.tone === 'success'
                ? 'border-[var(--success)]/30 bg-[var(--success-bg)] text-[var(--success)]'
                : 'border-[var(--danger)]/30 bg-[var(--danger-bg)] text-[var(--danger)]'
            }`}
          >
            <div className="flex items-start gap-2">
              {authBanner.tone === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span className="leading-relaxed font-medium">
                {authBanner.message}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAuthBanner(null)}
              aria-label="Dismiss notification"
              className="rounded p-0.5 opacity-80 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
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

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        session={authSession}
        sessionLoading={sessionLoading}
        sessionError={sessionError}
        onRetrySession={() => void refreshAuthSession()}
        onSignedIn={(nextSession, method) => {
          setAuthSession(nextSession);
          setSessionError(null);
          setAuthModalOpen(false);
          setAuthBanner({
            tone: 'success',
            message:
              method === 'google'
                ? 'Signed in with Google. Your profile, saved packets, and Gmail draft access are synced to your session.'
                : `Signed in via Email OTP (${nextSession.user?.email ?? 'account'}). Your profile, job radar, and saved packets are tied to your session.`,
          });
        }}
      />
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
              {activeStep?.shortTitle}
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
        <span className="hidden sm:inline">Service Offline</span>
        <span className="sm:hidden">Offline</span>
      </motion.span>
    );
  }

  if (health?.geminiConfigured) {
    return (
      <motion.span
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.2 }}
        title="AI-assisted extraction and tailored packet generation enabled"
        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--success)]/25 bg-[var(--success-bg)] px-2.5 py-1 text-xs font-medium whitespace-nowrap text-[var(--success)]"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" />
        <span className="hidden sm:inline">AI Enhanced</span>
        <span className="sm:hidden">AI</span>
      </motion.span>
    );
  }

  return (
    <motion.span
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2 }}
      title="Workspace ready with verified ATS scoring and grounded packet generation"
      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium whitespace-nowrap text-[var(--text-secondary)]"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)]" />
      <span className="hidden sm:inline">Workspace Ready</span>
      <span className="sm:hidden">Ready</span>
    </motion.span>
  );
}
