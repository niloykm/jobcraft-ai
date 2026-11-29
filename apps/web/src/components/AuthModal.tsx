'use client';

import type {
  AuthMethod,
  AuthSessionState,
  SendEmailOtpResponse,
} from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Mail,
  ShieldCheck,
  X,
} from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import {
  fetchGoogleSignInUrl,
  sendEmailOtp,
  verifyEmailOtp,
} from '@/lib/api';
import { brandConfig } from '@/lib/brand';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  session: AuthSessionState | null;
  onSignedIn: (nextSession: AuthSessionState, method: AuthMethod) => void;
}

function GoogleMark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0"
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

export function AuthModal({
  open,
  onClose,
  session,
  onSignedIn,
}: AuthModalProps) {
  const pathname = usePathname();
  const [step, setStep] = useState<'email' | 'verify'>('email');
  const [emailInput, setEmailInput] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [otpSendResult, setOtpSendResult] = useState<SendEmailOtpResponse | null>(
    null
  );
  const [resendCooldown, setResendCooldown] = useState(0);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (!open) {
      setError(null);
      setGoogleLoading(false);
    }
  }, [open]);

  async function handleGoogleContinue() {
    setError(null);
    setGoogleLoading(true);
    try {
      const { url } = await fetchGoogleSignInUrl(pathname || '/', true);
      window.location.assign(url);
    } catch (err) {
      setGoogleLoading(false);
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to start Google Sign-In right now.'
      );
    }
  }

  async function submitSendOtp(targetEmail: string) {
    const cleaned = targetEmail.trim().toLowerCase();
    if (!cleaned) {
      setError('Enter your email address to receive a verification code.');
      return;
    }

    setError(null);
    setSendingOtp(true);
    try {
      const res = await sendEmailOtp(cleaned);
      setEmailInput(res.email);
      setOtpSendResult(res);
      setOtpCode('');
      setStep('verify');
      setResendCooldown(res.resendAfterSeconds);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to send the verification code.'
      );
    } finally {
      setSendingOtp(false);
    }
  }

  async function handleSendOtpSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submitSendOtp(emailInput);
  }

  async function handleVerifyOtpSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanCode = otpCode.trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      setError('Enter the 6-digit numeric code sent to your email.');
      return;
    }

    setError(null);
    setVerifyingOtp(true);
    try {
      const res = await verifyEmailOtp({
        email: otpSendResult?.email || emailInput,
        code: cleanCode,
        name: displayName.trim() || undefined,
      });
      if (res.authenticated) {
        setStep('email');
        setOtpCode('');
        setDisplayName('');
        setOtpSendResult(null);
        setResendCooldown(0);
        onSignedIn(res.session, 'email_otp');
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Verification failed. Check the code and try again.'
      );
    } finally {
      setVerifyingOtp(false);
    }
  }

  const oauthConfigured = session?.oauthConfigured ?? false;
  const smtpConfigured = session?.smtpConfigured ?? false;

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="presentation"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#111827]/45 backdrop-blur-[2px]"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="auth-modal-title"
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-primary)] font-mono text-xs font-bold text-white"
                >
                  {brandConfig.logoMonogram}
                </span>
                <div className="min-w-0">
                  <h2
                    id="auth-modal-title"
                    className="truncate text-base font-bold tracking-tight text-[var(--text-primary)]"
                  >
                    Sign in to {brandConfig.productName}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Sync your profile, saved packets, and Gmail draft session.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close sign in dialog"
                className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3 py-2.5 text-xs text-[var(--danger)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="leading-relaxed font-medium">{error}</span>
              </div>
            )}

            <div className="mt-5 space-y-4">
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={!oauthConfigured || googleLoading}
                  onClick={() => void handleGoogleContinue()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] shadow-xs hover:border-[var(--accent-primary)] hover:bg-[var(--bg-canvas)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {googleLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-primary)]" />
                  ) : (
                    <GoogleMark />
                  )}
                  <span>
                    {googleLoading
                      ? 'Redirecting to Google...'
                      : 'Continue with Google'}
                  </span>
                </button>
                <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                  {oauthConfigured
                    ? 'Grants openid profile + gmail.compose so 1-click drafts attach your PDF resume automatically.'
                    : 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in your environment to enable Google Sign-In and Gmail draft sync.'}
                </p>
              </div>

              <div className="relative flex items-center py-1">
                <div className="flex-1 border-t border-[var(--border-subtle)]" />
                <span className="px-3 text-[11px] font-medium text-[var(--text-muted)]">
                  or continue with email code
                </span>
                <div className="flex-1 border-t border-[var(--border-subtle)]" />
              </div>

              <AnimatePresence mode="wait">
                {step === 'email' ? (
                  <motion.form
                    key="otp-email"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                    onSubmit={handleSendOtpSubmit}
                    className="space-y-3"
                  >
                    <div className="space-y-1.5">
                      <label
                        htmlFor="auth-otp-email"
                        className="block text-xs font-semibold text-[var(--text-primary)]"
                      >
                        Email address
                      </label>
                      <input
                        id="auth-otp-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={emailInput}
                        onChange={(e) => setEmailInput(e.target.value)}
                        placeholder="you@company.com"
                        className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:bg-[var(--bg-surface)]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={sendingOtp}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-[var(--accent-hover)] disabled:opacity-60"
                    >
                      {sendingOtp ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Mail className="h-4 w-4" />
                      )}
                      <span>{sendingOtp ? 'Sending OTP...' : 'Send OTP'}</span>
                    </button>

                    <div className="space-y-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
                      <p>
                        Issues a single-use 6-digit verification code valid for
                        10 minutes.
                      </p>
                      {!smtpConfigured && (
                        <p>
                          SMTP env vars (<code className="font-mono">SMTP_HOST</code>,{' '}
                          <code className="font-mono">SMTP_PORT</code>,{' '}
                          <code className="font-mono">SMTP_USER</code>,{' '}
                          <code className="font-mono">SMTP_PASS</code>,{' '}
                          <code className="font-mono">MAIL_FROM</code>) are not
                          set; localhost testing provides a local code preview.
                        </p>
                      )}
                    </div>
                  </motion.form>
                ) : (
                  <motion.form
                    key="otp-verify"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                    onSubmit={handleVerifyOtpSubmit}
                    className="space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="text-[11px] text-[var(--text-muted)]">
                          Verification code for
                        </p>
                        <p className="truncate font-mono font-semibold text-[var(--text-primary)]">
                          {otpSendResult?.email || emailInput}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setStep('email');
                          setError(null);
                          setOtpCode('');
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)]"
                      >
                        <ArrowLeft className="h-3 w-3" />
                        <span>Change</span>
                      </button>
                    </div>

                    {otpSendResult?.delivery === 'local_fallback' &&
                    otpSendResult.devCode ? (
                      <div className="space-y-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                            <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                            Local SMTP Fallback
                          </span>
                          <button
                            type="button"
                            onClick={() => setOtpCode(otpSendResult.devCode ?? '')}
                            className="rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[var(--accent-hover)]"
                          >
                            Use code
                          </button>
                        </div>
                        <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                          {otpSendResult.message}
                        </p>
                        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-center font-mono text-base font-bold tracking-[0.25em] text-[var(--text-primary)] tabular-nums">
                          {otpSendResult.devCode}
                        </div>
                      </div>
                    ) : otpSendResult ? (
                      <div className="flex items-start gap-2 rounded-xl border border-[var(--success)]/30 bg-[var(--success-bg)] px-3 py-2 text-xs text-[var(--success)]">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span className="leading-relaxed">
                          {otpSendResult.message}
                        </span>
                      </div>
                    ) : null}

                    <div className="space-y-1.5">
                      <label
                        htmlFor="auth-otp-code"
                        className="block text-xs font-semibold text-[var(--text-primary)]"
                      >
                        6-digit verification code
                      </label>
                      <input
                        id="auth-otp-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        required
                        value={otpCode}
                        onChange={(e) =>
                          setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                        }
                        placeholder="000000"
                        className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-center font-mono text-lg font-semibold tracking-[0.25em] text-[var(--text-primary)] tabular-nums placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:bg-[var(--bg-surface)]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="auth-otp-name"
                        className="block text-xs font-medium text-[var(--text-secondary)]"
                      >
                        Display name (optional)
                      </label>
                      <input
                        id="auth-otp-name"
                        type="text"
                        autoComplete="name"
                        maxLength={80}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Your full name"
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:bg-[var(--bg-surface)]"
                      />
                    </div>

                    <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                      <button
                        type="submit"
                        disabled={verifyingOtp}
                        className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-[var(--accent-hover)] disabled:opacity-60"
                      >
                        {verifyingOtp ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4" />
                        )}
                        <span>
                          {verifyingOtp ? 'Verifying...' : 'Verify & Sign In'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={sendingOtp || resendCooldown > 0}
                        onClick={() =>
                          void submitSendOtp(otpSendResult?.email || emailInput)
                        }
                        className="tabular-nums inline-flex items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)] disabled:opacity-60"
                      >
                        {sendingOtp
                          ? 'Sending...'
                          : resendCooldown > 0
                            ? `Resend in ${resendCooldown}s`
                            : 'Resend OTP'}
                      </button>
                    </div>
                  </motion.form>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
