'use client';

import type { AuthSessionState } from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckCircle2,
  ChevronDown,
  Loader2,
  LogOut,
  Mail,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { fetchGoogleSignInUrl, signOutAccount } from '@/lib/api';

interface AccountMenuProps {
  session: AuthSessionState | null;
  onSessionChange: (next: AuthSessionState) => void;
  onAuthError?: (message: string) => void;
}

function GoogleMark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-3.5 w-3.5 shrink-0"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3.01h3.88c2.27-2.09 3.54-5.17 3.54-8.88Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3.01c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.27v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29A7.18 7.18 0 0 1 4.9 12c0-.79.14-1.56.38-2.29v-3.1H1.27A12 12 0 0 0 0 12c0 1.94.46 3.77 1.27 5.39l4.01-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.27 6.61l4.01 3.1C6.23 6.87 8.88 4.76 12 4.76Z"
      />
    </svg>
  );
}

function getInitials(name?: string, email?: string): string {
  const source = (name || email || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2 && parts[0] && parts[1]) {
    return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function AccountMenu({
  session,
  onSessionChange,
  onAuthError,
}: AccountMenuProps) {
  const pathname = usePathname();
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;

    function handleOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  if (!session) {
    return null;
  }

  async function handleGoogleSignIn(includeGmail = true) {
    setSigningIn(true);
    try {
      const { url } = await fetchGoogleSignInUrl(pathname || '/', includeGmail);
      window.location.assign(url);
    } catch (err) {
      setSigningIn(false);
      onAuthError?.(
        err instanceof Error
          ? err.message
          : 'Unable to initialize Google sign-in.'
      );
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOutAccount();
      setOpen(false);
      onSessionChange({
        mode: 'demo',
        authenticated: false,
        oauthConfigured: session?.oauthConfigured ?? false,
        gmailConnected: false,
        user: null,
        redirectUri: session?.redirectUri ?? '/api/auth/google/callback',
        missingEnvVars: session?.missingEnvVars,
      });
    } catch (err) {
      onAuthError?.(
        err instanceof Error ? err.message : 'Unable to sign out right now.'
      );
    } finally {
      setSigningOut(false);
    }
  }

  if (session.authenticated && session.user) {
    const user = session.user;
    const shortName = user.name.split(/\s+/)[0] || user.name;

    return (
      <div ref={containerRef} className="relative">
        <button
          type="button"
          aria-expanded={open}
          aria-haspopup="menu"
          onClick={() => setOpen((prev) => !prev)}
          className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] shadow-xs hover:border-[var(--accent-primary)]"
        >
          {user.avatarUrl ? (
            <Image
              src={user.avatarUrl}
              alt={user.name}
              width={20}
              height={20}
              className="h-5 w-5 rounded-full object-cover"
            />
          ) : (
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent-primary)] font-mono text-[10px] font-bold text-white">
              {getInitials(user.name, user.email)}
            </span>
          )}
          <span className="hidden max-w-[100px] truncate sm:inline">
            {shortName}
          </span>
          {session.gmailConnected && (
            <span
              title="Gmail drafts connected"
              className="h-1.5 w-1.5 rounded-full bg-[var(--success)]"
            />
          )}
          <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
        </button>

        <AnimatePresence>
          {open && (
            <motion.div
              role="menu"
              initial={{ opacity: 0, y: 6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.98 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="absolute right-0 z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 shadow-lg"
            >
              <div className="space-y-1 border-b border-[var(--border-subtle)] pb-3">
                <div className="flex items-center gap-2">
                  <UserCheck className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
                  <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                    {user.name}
                  </p>
                </div>
                {user.email && (
                  <p className="truncate font-mono text-xs text-[var(--text-muted)]">
                    {user.email}
                  </p>
                )}
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Signed in with Google · Workspace tied to your account
                </p>
              </div>

              <div className="space-y-2.5 py-3">
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs">
                  <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <Mail className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                    <span>Gmail Draft Sync</span>
                  </div>
                  {session.gmailConnected ? (
                    <span className="inline-flex items-center gap-1 rounded bg-[var(--success-bg)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--success)]">
                      <CheckCircle2 className="h-3 w-3" />
                      Ready
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={signingIn}
                      onClick={() => void handleGoogleSignIn(true)}
                      className="rounded bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white"
                    >
                      Enable
                    </button>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--danger)]/40 hover:text-[var(--danger)] disabled:opacity-60"
              >
                {signingOut ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <LogOut className="h-3.5 w-3.5" />
                )}
                <span>{signingOut ? 'Signing out...' : 'Sign out'}</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  if (session.oauthConfigured) {
    return (
      <button
        type="button"
        disabled={signingIn}
        onClick={() => void handleGoogleSignIn(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-[var(--text-primary)] shadow-xs hover:border-[var(--accent-primary)] disabled:opacity-60"
      >
        {signingIn ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-primary)]" />
        ) : (
          <GoogleMark />
        )}
        <span className="sm:hidden">Sign in</span>
        <span className="hidden sm:inline">
          {signingIn ? 'Signing in...' : 'Sign in with Google'}
        </span>
      </button>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs font-medium whitespace-nowrap text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:gap-1.5 sm:px-2.5 sm:py-1.5"
      >
        <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
        <span className="sm:hidden">Demo</span>
        <span className="hidden sm:inline">Demo Mode</span>
        <ChevronDown className="h-3 w-3 text-[var(--text-muted)]" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="absolute right-0 z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 shadow-lg"
          >
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Non-Blocking Demo / Local Mode
              </p>
              <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                Your profile, parsed roles, and application packets work immediately without a login wall and persist locally.
              </p>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-[11px] text-[var(--text-secondary)]">
              <p className="font-semibold text-[var(--text-primary)]">
                Enable Sign in with Google:
              </p>
              <p className="mt-1 leading-relaxed">
                Set <code className="font-mono">GOOGLE_CLIENT_ID</code> and{' '}
                <code className="font-mono">GOOGLE_CLIENT_SECRET</code> in your environment to sync sessions and attach PDFs directly to Gmail drafts.
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
