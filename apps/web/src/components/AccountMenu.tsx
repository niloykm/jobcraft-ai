'use client';

import type { AuthSessionState } from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckCircle2,
  ChevronDown,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  UserCheck,
} from 'lucide-react';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  fetchAuthSession,
  fetchGmailAuthUrl,
  fetchGoogleSignInUrl,
  signOutAccount,
} from '@/lib/api';

interface AccountMenuProps {
  session: AuthSessionState | null;
  onSessionChange: (next: AuthSessionState) => void;
  onOpenSignIn: () => void;
  onAuthError?: (message: string) => void;
}

function getInitials(name?: string, email?: string): string {
  const source = (name || email || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2 && parts[0] && parts[1]) {
    return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function isAllowedAvatarUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'avatars.githubusercontent.com' ||
      host === 'googleusercontent.com' ||
      host.endsWith('.googleusercontent.com')
    );
  } catch {
    return false;
  }
}

export function AccountMenu({
  session,
  onSessionChange,
  onOpenSignIn,
  onAuthError,
}: AccountMenuProps) {
  const pathname = usePathname();
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [connectingGmail, setConnectingGmail] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const avatarUrl = session?.user?.avatarUrl;

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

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

  async function handleConnectGmail() {
    setConnectingGmail(true);
    try {
      const { url } =
        session?.user?.provider === 'email_otp'
          ? await fetchGmailAuthUrl(pathname || '/')
          : await fetchGoogleSignInUrl(pathname || '/', true);
      window.location.assign(url);
    } catch (err) {
      setConnectingGmail(false);
      onAuthError?.(
        err instanceof Error
          ? err.message
          : 'Unable to initialize Gmail OAuth connection.'
      );
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOutAccount();
      setOpen(false);
      const refreshed = await fetchAuthSession().catch(() => null);
      if (refreshed) {
        onSessionChange(refreshed);
      } else {
        onSessionChange({
          mode: 'unauthenticated',
          authenticated: false,
          oauthConfigured: session?.oauthConfigured ?? false,
          emailOtpEnabled: session?.emailOtpEnabled ?? true,
          smtpConfigured: session?.smtpConfigured ?? false,
          otpDeliveryMode: session?.otpDeliveryMode,
          gmailConnected: false,
          user: null,
          redirectUri: session?.redirectUri ?? '/api/auth/google/callback',
          missingEnvVars: session?.missingEnvVars,
          invalidEnvVars: session?.invalidEnvVars,
          missingSmtpEnvVars: session?.missingSmtpEnvVars,
          invalidSmtpEnvVars: session?.invalidSmtpEnvVars,
        });
      }
    } catch (err) {
      onAuthError?.(
        err instanceof Error ? err.message : 'Unable to sign out right now.'
      );
    } finally {
      setSigningOut(false);
    }
  }

  if (session?.authenticated && session.user) {
    const user = session.user;
    const shortName = user.name.split(/\s+/)[0] || user.name;
    const methodLabel =
      user.provider === 'google'
        ? 'Signed in with Google · Workspace tied to your account'
        : 'Signed in with Email OTP · Workspace tied to your account';

    return (
      <div ref={containerRef} className="relative">
        <button
          type="button"
          aria-expanded={open}
          aria-haspopup="menu"
          onClick={() => setOpen((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-xs font-medium text-[var(--text-primary)] shadow-xs hover:border-[var(--accent-primary)] sm:gap-2 sm:px-2.5 sm:py-1.5"
        >
          {user.avatarUrl && !avatarFailed && isAllowedAvatarUrl(user.avatarUrl) ? (
            <Image
              src={user.avatarUrl}
              alt={user.name}
              width={20}
              height={20}
              onError={() => setAvatarFailed(true)}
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
                  {methodLabel}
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
                  ) : session.oauthConfigured ? (
                    <button
                      type="button"
                      disabled={connectingGmail}
                      onClick={() => void handleConnectGmail()}
                      className="rounded bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white disabled:opacity-60"
                    >
                      {connectingGmail ? 'Linking...' : 'Connect Gmail'}
                    </button>
                  ) : (
                    <span
                      title={
                        [
                          session.missingEnvVars?.length
                            ? `Missing: ${session.missingEnvVars.join(', ')}`
                            : '',
                          session.invalidEnvVars?.length
                            ? `Invalid: ${session.invalidEnvVars.join(', ')}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') ||
                        'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable Gmail draft sync'
                      }
                      className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]"
                    >
                      OAuth not set
                    </span>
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

  return (
    <button
      type="button"
      onClick={onOpenSignIn}
      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-white shadow-xs hover:bg-[var(--accent-hover)]"
    >
      <LogIn className="h-3.5 w-3.5 shrink-0" />
      <span>Sign in</span>
    </button>
  );
}
