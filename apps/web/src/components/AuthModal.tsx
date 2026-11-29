'use client';

import type {
  AuthMethod,
  AuthSessionState,
  SendEmailOtpResponse,
} from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Mail,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AuthApiError,
  fetchGoogleSignInUrl,
  sendEmailOtp,
  verifyEmailOtp,
} from '@/lib/api';
import { brandConfig } from '@/lib/brand';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  session: AuthSessionState | null;
  sessionLoading?: boolean;
  sessionError?: string | null;
  onRetrySession?: () => void;
  onSignedIn: (nextSession: AuthSessionState, method: AuthMethod) => void;
}

const EMAIL_FORMAT_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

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

function EnvVarCodeList({ vars }: { vars: string[] }) {
  return (
    <>
      {vars.map((name, idx) => (
        <span key={name}>
          {idx > 0 ? ', ' : ''}
          <code className="font-mono text-[11px]">{name}</code>
        </span>
      ))}
    </>
  );
}

export function AuthModal({
  open,
  onClose,
  session,
  sessionLoading = false,
  sessionError = null,
  onRetrySession,
  onSignedIn,
}: AuthModalProps) {
  const pathname = usePathname();
  const otpCodeInputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<'email' | 'verify'>('email');
  const [emailInput, setEmailInput] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [otpSendResult, setOtpSendResult] = useState<SendEmailOtpResponse | null>(
    null
  );
  const [resendCooldown, setResendCooldown] = useState(0);
  const [cooldownEmail, setCooldownEmail] = useState<string | null>(null);
  const [challengeInvalidated, setChallengeInvalidated] = useState<
    'locked' | 'expired' | 'used' | null
  >(null);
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
    if (resendCooldown <= 0) {
      setCooldownEmail(null);
      return;
    }
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (!session?.authenticated) return;
    setStep('email');
    setOtpCode('');
    setOtpSendResult(null);
    setChallengeInvalidated(null);
    setResendCooldown(0);
    setCooldownEmail(null);
    setError(null);
  }, [session?.authenticated]);

  useEffect(() => {
    if (!open) {
      setError(null);
      setGoogleLoading(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open || step !== 'verify') return;
    const timer = window.setTimeout(() => {
      otpCodeInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open, step]);

  async function handleGoogleContinue() {
    setError(null);
    setGoogleLoading(true);
    try {
      const { url } = await fetchGoogleSignInUrl(pathname || '/', true);
      window.location.assign(url);
    } catch (err) {
      setGoogleLoading(false);
      if (
        err instanceof AuthApiError &&
        err.code === 'GOOGLE_OAUTH_NOT_CONFIGURED'
      ) {
        onRetrySession?.();
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to start Google Sign-In right now.'
      );
    }
  }

  async function submitSendOtp(targetEmail: string) {
    const cleaned = targetEmail.trim().toLowerCase();
    if (!cleaned || !EMAIL_FORMAT_RE.test(cleaned)) {
      setError('Enter a valid email address to receive a verification code.');
      return;
    }

    setError(null);
    setSendingOtp(true);
    try {
      const res = await sendEmailOtp(cleaned);
      setEmailInput(res.email);
      setOtpSendResult(res);
      setOtpCode('');
      setChallengeInvalidated(null);
      setStep('verify');
      setResendCooldown(res.resendAfterSeconds);
      setCooldownEmail(res.email);
    } catch (err) {
      if (err instanceof AuthApiError) {
        if (err.retryAfterSeconds) {
          setResendCooldown(err.retryAfterSeconds);
          setCooldownEmail(cleaned);
        }
        if (err.code === 'SMTP_NOT_CONFIGURED') {
          onRetrySession?.();
        }
      }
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
    if (challengeInvalidated) {
      setError('Request a new 6-digit verification code before continuing.');
      return;
    }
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
        setChallengeInvalidated(null);
        setResendCooldown(0);
        onSignedIn(res.session, 'email_otp');
      }
    } catch (err) {
      if (err instanceof AuthApiError) {
        if (err.code === 'OTP_MAX_ATTEMPTS') {
          setChallengeInvalidated('locked');
          setOtpSendResult((prev) =>
            prev ? { ...prev, devCode: undefined } : prev
          );
        } else if (err.code === 'OTP_EXPIRED') {
          setChallengeInvalidated('expired');
          setOtpSendResult((prev) =>
            prev ? { ...prev, devCode: undefined } : prev
          );
        } else if (err.code === 'OTP_ALREADY_USED') {
          setChallengeInvalidated('used');
          setOtpSendResult((prev) =>
            prev ? { ...prev, devCode: undefined } : prev
          );
        }
        if (err.retryAfterSeconds) {
          setResendCooldown(err.retryAfterSeconds);
        }
      }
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
  const otpDeliveryMode =
    session?.otpDeliveryMode ?? (smtpConfigured ? 'smtp' : 'unconfigured');
  const missingOAuthVars = session?.missingEnvVars ?? [];
  const invalidOAuthVars = session?.invalidEnvVars ?? [];
  const missingSmtpVars = session?.missingSmtpEnvVars ?? [];
  const invalidSmtpVars = session?.invalidSmtpEnvVars ?? [];
  const checkingSession = sessionLoading && !session;
  const emailStepCooldown =
    resendCooldown > 0 && cooldownEmail === emailInput.trim().toLowerCase()
      ? resendCooldown
      : 0;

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

            {sessionError && !session && (
              <div
                role="alert"
                className="mt-4 flex items-start justify-between gap-3 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-3 py-2.5 text-xs text-[var(--danger)]"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="leading-relaxed font-medium">
                    {sessionError}
                  </span>
                </div>
                {onRetrySession && (
                  <button
                    type="button"
                    onClick={onRetrySession}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--danger)]/30 bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--danger)] hover:bg-[var(--danger-bg)]"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            )}

            {checkingSession ? (
              <div
                aria-busy="true"
                aria-label="Checking authentication configuration"
                className="mt-5 space-y-4"
              >
                <div className="space-y-2">
                  <div className="h-10 w-full animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]" />
                  <div className="h-3.5 w-3/4 animate-pulse rounded bg-[var(--bg-subtle)]" />
                </div>
                <div className="h-px w-full bg-[var(--border-subtle)]" />
                <div className="space-y-2.5">
                  <div className="h-3.5 w-24 animate-pulse rounded bg-[var(--bg-subtle)]" />
                  <div className="h-10 w-full animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]" />
                  <div className="h-10 w-full animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]" />
                </div>
              </div>
            ) : (
              <div className="mt-5 space-y-4">
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={!oauthConfigured || googleLoading || !session}
                    onClick={() => void handleGoogleContinue()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm font-semibold text-[var(--text-primary)] shadow-xs hover:border-[var(--accent-primary)] hover:bg-[var(--bg-canvas)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {googleLoading ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--accent-primary)]" />
                    ) : (
                      <GoogleMark />
                    )}
                    <span className="whitespace-nowrap">
                      {googleLoading
                        ? 'Redirecting to Google...'
                        : 'Continue with Google'}
                    </span>
                    {!oauthConfigured && session && (
                      <span className="shrink-0 whitespace-nowrap rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)]">
                        Setup required
                      </span>
                    )}
                  </button>

                  {oauthConfigured ? (
                    <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                      Requests <code className="font-mono">openid email profile</code>{' '}
                      + <code className="font-mono">gmail.compose</code> so
                      1-click drafts attach your PDF resume automatically.
                    </p>
                  ) : session ? (
                    <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      {missingOAuthVars.length > 0 && (
                        <p>
                          Missing:{' '}
                          <EnvVarCodeList vars={missingOAuthVars} />.
                        </p>
                      )}
                      {invalidOAuthVars.length > 0 && (
                        <p className="text-[var(--danger)]">
                          Invalid format:{' '}
                          <EnvVarCodeList vars={invalidOAuthVars} />.
                        </p>
                      )}
                      {missingOAuthVars.length === 0 &&
                        invalidOAuthVars.length === 0 && (
                          <p>
                            Configure <code className="font-mono">GOOGLE_CLIENT_ID</code>{' '}
                            and <code className="font-mono">GOOGLE_CLIENT_SECRET</code>{' '}
                            to enable Google Sign-In and Gmail draft sync.
                          </p>
                        )}
                      {session.redirectUri && (
                        <div className="space-y-0.5 text-[var(--text-muted)]">
                          <span className="block">Callback URI:</span>
                          <code className="block break-all font-mono text-[10px] text-[var(--text-primary)]">
                            {session.redirectUri}
                          </code>
                        </div>
                      )}
                    </div>
                  ) : null}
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
                      noValidate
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
                          disabled={
                            !session || otpDeliveryMode === 'unconfigured'
                          }
                          value={emailInput}
                          onChange={(e) => {
                            setEmailInput(e.target.value);
                            if (error) setError(null);
                          }}
                          placeholder="you@company.com"
                          className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:bg-[var(--bg-surface)] disabled:cursor-not-allowed disabled:opacity-60"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={
                          sendingOtp ||
                          !session ||
                          otpDeliveryMode === 'unconfigured' ||
                          emailStepCooldown > 0
                        }
                        className="tabular-nums inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {sendingOtp ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Mail className="h-4 w-4" />
                        )}
                        <span>
                          {sendingOtp
                            ? 'Sending OTP...'
                            : emailStepCooldown > 0
                              ? `Wait ${emailStepCooldown}s`
                              : 'Send OTP'}
                        </span>
                      </button>

                      {otpDeliveryMode === 'smtp' ? (
                        <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                          Issues a single-use 6-digit verification code valid for
                          10 minutes via configured SMTP.
                        </p>
                      ) : otpDeliveryMode === 'local_preview' ? (
                        <div className="space-y-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
                          <p>
                            Issues a single-use 6-digit verification code valid
                            for 10 minutes.
                          </p>
                          <p>
                            {missingSmtpVars.length > 0 && (
                              <>
                                Missing SMTP vars:{' '}
                                <EnvVarCodeList vars={missingSmtpVars} />.{' '}
                              </>
                            )}
                            {invalidSmtpVars.length > 0 && (
                              <>
                                Invalid SMTP vars:{' '}
                                <EnvVarCodeList vars={invalidSmtpVars} />.{' '}
                              </>
                            )}
                            Local development preview displays the verification
                            code below after clicking Send OTP.
                          </p>
                        </div>
                      ) : session ? (
                        <div className="flex items-start gap-2 rounded-xl border border-[var(--warning)]/30 bg-[var(--warning-bg)] px-3 py-2.5 text-[11px] leading-relaxed text-[var(--warning)]">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <div className="space-y-1">
                            <p className="font-semibold">
                              Email OTP delivery is not configured for this
                              deployment.
                            </p>
                            {missingSmtpVars.length > 0 && (
                              <p>
                                Missing:{' '}
                                <EnvVarCodeList vars={missingSmtpVars} />.
                              </p>
                            )}
                            {invalidSmtpVars.length > 0 && (
                              <p>
                                Invalid:{' '}
                                <EnvVarCodeList vars={invalidSmtpVars} />.
                              </p>
                            )}
                          </div>
                        </div>
                      ) : null}
                    </motion.form>
                  ) : (
                    <motion.form
                      key="otp-verify"
                      noValidate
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
                            setChallengeInvalidated(null);
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)]"
                        >
                          <ArrowLeft className="h-3 w-3" />
                          <span>Change</span>
                        </button>
                      </div>

                      {otpSendResult?.delivery === 'local_fallback' &&
                      otpSendResult.devCode &&
                      !challengeInvalidated ? (
                        <div className="space-y-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                              <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                              Local SMTP Fallback
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setOtpCode(otpSendResult.devCode ?? '');
                                if (error) setError(null);
                              }}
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
                      ) : otpSendResult && !challengeInvalidated ? (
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
                          ref={otpCodeInputRef}
                          id="auth-otp-code"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          required
                          disabled={Boolean(challengeInvalidated)}
                          value={otpCode}
                          onChange={(e) => {
                            setOtpCode(
                              e.target.value.replace(/\D/g, '').slice(0, 6)
                            );
                            if (error) setError(null);
                          }}
                          placeholder="000000"
                          className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-center font-mono text-lg font-semibold tracking-[0.25em] text-[var(--text-primary)] tabular-nums placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:bg-[var(--bg-surface)] disabled:cursor-not-allowed disabled:opacity-60"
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
                          disabled={Boolean(challengeInvalidated)}
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="Your full name"
                          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:bg-[var(--bg-surface)] disabled:cursor-not-allowed disabled:opacity-60"
                        />
                      </div>

                      <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                        <button
                          type="submit"
                          disabled={verifyingOtp || Boolean(challengeInvalidated)}
                          className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-60"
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
                            void submitSendOtp(
                              otpSendResult?.email || emailInput
                            )
                          }
                          className={`tabular-nums inline-flex items-center justify-center rounded-xl px-3.5 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${
                            challengeInvalidated
                              ? 'bg-[var(--accent-primary)] text-white shadow-xs hover:bg-[var(--accent-hover)]'
                              : 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {sendingOtp
                            ? 'Sending...'
                            : resendCooldown > 0
                              ? `Resend in ${resendCooldown}s`
                              : challengeInvalidated
                                ? 'Request New Code'
                                : 'Resend OTP'}
                        </button>
                      </div>
                    </motion.form>
                  )}
                </AnimatePresence>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
