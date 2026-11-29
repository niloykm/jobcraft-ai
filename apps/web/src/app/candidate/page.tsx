'use client';

import {
  isOngoingOrIncompleteEducation,
  isPlaceholderCompany,
  type AuthSessionUser,
  type CandidateProfile,
  type VerifiedProject,
} from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ExternalLink,
  FileText,
  FolderGit2,
  Github,
  GraduationCap,
  Loader2,
  MapPin,
  Radar,
  RotateCcw,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { EntitlementNotice } from '@/components/EntitlementNotice';
import { Accordion } from '@/components/motion/Accordion';
import { Reveal } from '@/components/motion/Reveal';
import { SegmentedTabs } from '@/components/motion/SegmentedTabs';
import {
  AUTH_UPDATED_EVENT,
  clearProfile,
  fetchAuthSession,
  fetchProfile,
  ingestProfile,
  parseResumeFile,
} from '@/lib/api';
import { safeHttpHref } from '@/lib/brand';
import { isEntitlementError, type EntitlementError } from '@/lib/entitlements';

type EvidenceTab = 'projects' | 'experience' | 'education';

const SAMPLE_RESUME_TEXT = `Priya Nair
priya.nair@devmail.org | Bengaluru, India

## Summary
Full-stack TypeScript engineer building production web applications, type-safe REST APIs, and accessible interfaces with React, Next.js, NestJS, and PostgreSQL.

## Experience
Senior Full-Stack Engineer — Northstar Ledger | 2022–Present | Remote
- Architected customer onboarding and workflow dashboards in Next.js App Router, React, and TypeScript.
- Designed modular NestJS REST APIs backed by PostgreSQL, Prisma, and Redis caching.
- Standardized Tailwind CSS UI primitives with WCAG AA contrast and keyboard accessibility.

Software Engineer — CloudWeave Systems | 2020–2022 | Bengaluru
- Maintained Node.js microservices, automated integration tests with Vitest, and GitHub Actions CI/CD pipelines.

## Projects
### DispatchBoard | TypeScript, Next.js, PostgreSQL, Tailwind CSS
- Built a multi-tenant operations queue with real-time filtering, audit logs, and role-based exports.

### SchemaGuard | TypeScript, Node.js, REST API, Docker
- Authored OpenAPI contract validators and containerized automated test runners.

## Technical Skills
TypeScript, JavaScript, React, Next.js, Node.js, NestJS, PostgreSQL, Prisma, Tailwind CSS, REST API, Docker, CI/CD, Git, Vitest

## Education
B.Tech in Computer Science | National Institute of Technology | 2016–2020`;

export default function CandidateGroundingPage() {
  const [profile, setProfile] = useState<CandidateProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [parsingFile, setParsingFile] = useState(false);

  const [githubUsername, setGithubUsername] = useState('');
  const [repoUrlsText, setRepoUrlsText] = useState('');
  const [resumeText, setResumeText] = useState('');
  const [fullNameOverride, setFullNameOverride] = useState('');
  const [emailOverride, setEmailOverride] = useState('');

  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [entitlementError, setEntitlementError] = useState<EntitlementError | null>(
    null
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<EvidenceTab>('projects');
  const [authUser, setAuthUser] = useState<AuthSessionUser | null>(null);

  useEffect(() => {
    let active = true;
    const syncCandidateData = () => {
      fetchAuthSession()
        .then((session) => {
          if (active) setAuthUser(session.user);
        })
        .catch(() => {
          // ignore auth lookup errors when offline
        });

      fetchProfile()
        .then((loaded) => {
          if (!active) return;
          setProfile(loaded);
          if (loaded?.githubUsername) setGithubUsername(loaded.githubUsername);
          else if (!loaded) setGithubUsername('');
          if (loaded?.rawResumeText) setResumeText(loaded.rawResumeText);
          else if (!loaded) setResumeText('');
        })
        .catch(() => {
          // ignore initial fetch failure when offline
        })
        .finally(() => {
          if (active) setLoadingProfile(false);
        });
    };

    syncCandidateData();
    window.addEventListener(AUTH_UPDATED_EVENT, syncCandidateData);
    return () => {
      active = false;
      window.removeEventListener(AUTH_UPDATED_EVENT, syncCandidateData);
    };
  }, []);

  const hasFormInput = Boolean(
    githubUsername.trim() ||
      repoUrlsText.trim() ||
      resumeText.trim() ||
      fullNameOverride.trim() ||
      emailOverride.trim()
  );

  async function runIngest(overrides?: {
    githubUsername?: string;
    resumeText?: string;
    repoUrlsText?: string;
    fullName?: string;
    email?: string;
  }) {
    setError(null);
    setEntitlementError(null);
    setStatusMessage(null);
    setWarnings([]);
    setSubmitting(true);

    try {
      const effectiveRepoText =
        overrides?.repoUrlsText !== undefined ? overrides.repoUrlsText : repoUrlsText;
      const repoUrls = effectiveRepoText
        .split(/[\n,]+/)
        .map((line) => line.trim())
        .filter(Boolean);

      const effectiveGithub =
        overrides?.githubUsername !== undefined
          ? overrides.githubUsername
          : githubUsername;
      const effectiveResume =
        overrides?.resumeText !== undefined ? overrides.resumeText : resumeText;
      const effectiveFullName =
        overrides?.fullName !== undefined ? overrides.fullName : fullNameOverride;
      const effectiveEmail =
        overrides?.email !== undefined ? overrides.email : emailOverride;

      const response = await ingestProfile({
        githubUsername: effectiveGithub.trim() || undefined,
        resumeText: effectiveResume.trim() || undefined,
        repoUrls: repoUrls.length > 0 ? repoUrls : undefined,
        fullName: effectiveFullName.trim() || undefined,
        email: effectiveEmail.trim() || undefined,
        setAsDefaultMaster: true,
      });

      setProfile(response.profile);
      setWarnings(response.warnings);
      setConfirmClear(false);
      setStatusMessage(
        `Grounded ${response.profile.skills.length} verified skill${
          response.profile.skills.length === 1 ? '' : 's'
        } and ${response.profile.projects.length} project${
          response.profile.projects.length === 1 ? '' : 's'
        }.`
      );
    } catch (err) {
      if (isEntitlementError(err)) {
        setEntitlementError(err);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to ground profile.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void runIngest();
  }

  function handleLoadSampleProfile() {
    setGithubUsername('');
    setRepoUrlsText('');
    setFullNameOverride('');
    setEmailOverride('');
    setResumeText(SAMPLE_RESUME_TEXT);
    void runIngest({
      githubUsername: '',
      repoUrlsText: '',
      fullName: '',
      email: '',
      resumeText: SAMPLE_RESUME_TEXT,
    });
  }

  function handleClearFormInputs() {
    setGithubUsername('');
    setRepoUrlsText('');
    setResumeText('');
    setFullNameOverride('');
    setEmailOverride('');
    setError(null);
    setEntitlementError(null);
    setStatusMessage(null);
    setWarnings([]);
  }

  async function handleClearProfile() {
    setClearing(true);
    setError(null);
    setEntitlementError(null);
    setStatusMessage(null);
    setWarnings([]);
    try {
      await clearProfile();
      setProfile(null);
      setConfirmClear(false);
      setGithubUsername('');
      setRepoUrlsText('');
      setResumeText('');
      setFullNameOverride('');
      setEmailOverride('');
      setStatusMessage('Cleared candidate profile from active workspace.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear profile.');
    } finally {
      setClearing(false);
    }
  }

  async function handleFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setError(null);
    setEntitlementError(null);
    setStatusMessage(null);
    setParsingFile(true);

    try {
      const parsed = await parseResumeFile(file);
      setResumeText(parsed.text);
      const pageLabel = parsed.pageCount
        ? ` (${parsed.pageCount} page${parsed.pageCount === 1 ? '' : 's'})`
        : '';
      setStatusMessage(
        `Extracted ${parsed.charCount.toLocaleString()} characters from "${parsed.filename}"${pageLabel}. Click Save & Ground Profile to parse.`
      );
    } catch (err) {
      if (isEntitlementError(err)) {
        setEntitlementError(err);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to extract text from the uploaded file.'
        );
      }
    } finally {
      setParsingFile(false);
    }
  }

  const safeGithubProfileHref = safeHttpHref(profile?.githubUrl);

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl space-y-1.5">
          <p className="font-mono text-xs font-medium uppercase tracking-wider text-[var(--accent-primary)]">
            Step 2 · Candidate &amp; GitHub Grounding
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            Candidate Profile &amp; GitHub Grounding
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Ground every tailored resume, cover letter, and email draft in your verified resume history and public GitHub repositories.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {hasFormInput && (
            <button
              type="button"
              disabled={submitting}
              onClick={handleClearFormInputs}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--text-primary)] hover:text-[var(--text-primary)] disabled:opacity-60"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          )}

          <button
            type="button"
            disabled={submitting}
            onClick={handleLoadSampleProfile}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] disabled:opacity-60"
          >
            <FileText className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            <span>Load Sample Profile</span>
          </button>

          {profile && (
            <>
              <Link
                href="/radar"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--success)]/35 bg-[var(--success-bg)] px-3 py-2 text-xs font-semibold text-[var(--success)] hover:bg-[var(--success)] hover:text-white"
              >
                <Radar className="h-3.5 w-3.5" />
                <span>Default Master Active · Open Job Radar</span>
              </Link>
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
              >
                <span>Continue to Job Intake</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </>
          )}
        </div>
      </section>

      <div className="flex items-start gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-xs text-[var(--text-secondary)]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]" />
        <p>
          <strong className="text-[var(--text-primary)]">
            Strict Grounding Guarantee:
          </strong>{' '}
          Tailored outputs only cite skills, employers, projects, and metrics verified from your uploaded resume or public GitHub repositories. Missing job requirements are reported transparently as gaps rather than fabricated.
        </p>
      </div>

      {entitlementError && <EntitlementNotice error={entitlementError} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <form
            onSubmit={handleSubmit}
            className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-xs"
          >
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Candidate Evidence Inputs
              </h2>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Combine your resume and public GitHub profile for complete skill coverage.
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="profile-github"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                GitHub Username or URL (optional)
              </label>
              <div className="relative">
                <Github className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  id="profile-github"
                  type="text"
                  value={githubUsername}
                  onChange={(e) => setGithubUsername(e.target.value)}
                  placeholder="username or https://github.com/username"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-2 pr-3 pl-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] hover:border-[var(--border-strong)]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="profile-resume"
                  className="text-sm font-medium text-[var(--text-primary)]"
                >
                  Resume Content
                </label>
                <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium whitespace-nowrap text-[var(--text-primary)] hover:border-[var(--accent-primary)]">
                  {parsingFile ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  <span>{parsingFile ? 'Extracting...' : 'Upload PDF / File'}</span>
                  <input
                    type="file"
                    accept=".pdf,.txt,.md,.tex,.latex"
                    disabled={parsingFile}
                    onChange={handleFileUpload}
                    className="sr-only"
                  />
                </label>
              </div>
              <textarea
                id="profile-resume"
                rows={9}
                value={resumeText}
                onChange={(e) => setResumeText(e.target.value)}
                placeholder="Paste your resume text or upload a .pdf, .tex, .md, or .txt file..."
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-mono text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] hover:border-[var(--border-strong)]"
              />
              <p className="text-[11px] text-[var(--text-muted)]">
                Supports <code className="font-mono">.pdf</code>, Markdown (<code className="font-mono">.md</code>), LaTeX (<code className="font-mono">.tex</code>), and plain text (<code className="font-mono">.txt</code>) up to 5 MB.
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="profile-repos"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Pinned Repository URLs (optional)
              </label>
              <textarea
                id="profile-repos"
                rows={2}
                value={repoUrlsText}
                onChange={(e) => setRepoUrlsText(e.target.value)}
                placeholder="https://github.com/owner/repository"
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] hover:border-[var(--border-strong)]"
              />
            </div>

            <Accordion title="Optional Contact Overrides">
              <div className="space-y-3">
                {authUser && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs">
                    <span className="text-[var(--text-secondary)]">
                      Signed in as{' '}
                      <strong className="text-[var(--text-primary)]">
                        {authUser.name}
                      </strong>
                      {authUser.email ? ` (${authUser.email})` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (authUser.name) setFullNameOverride(authUser.name);
                        if (authUser.email) setEmailOverride(authUser.email);
                      }}
                      className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--accent-primary)] hover:border-[var(--accent-primary)]"
                    >
                      {authUser.provider === 'google'
                        ? 'Use Google Info'
                        : 'Use Account Info'}
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    value={fullNameOverride}
                    onChange={(e) => setFullNameOverride(e.target.value)}
                    placeholder="Full Name override"
                    aria-label="Full Name override"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-sm text-[var(--text-primary)]"
                  />
                  <input
                    type="email"
                    value={emailOverride}
                    onChange={(e) => setEmailOverride(e.target.value)}
                    placeholder="Email override"
                    aria-label="Email override"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-sm text-[var(--text-primary)]"
                  />
                </div>
              </div>
            </Accordion>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-[var(--danger)]/25 bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {statusMessage && (
              <div className="flex items-start gap-2 rounded-lg border border-[var(--success)]/25 bg-[var(--success-bg)] p-3 text-xs text-[var(--success)]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{statusMessage}</span>
              </div>
            )}

            {warnings.length > 0 && (
              <div className="space-y-1 rounded-lg border border-[var(--warning)]/25 bg-[var(--warning-bg)] p-3 text-xs text-[var(--warning)]">
                {warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Grounding Profile...</span>
                </>
              ) : (
                <>
                  <FileText className="h-4 w-4" />
                  <span>Save &amp; Ground Profile</span>
                </>
              )}
            </button>
          </form>
        </div>

        <div className="min-w-0 lg:col-span-7">
          {loadingProfile ? (
            <div
              aria-label="Loading stored candidate evidence"
              className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="h-6 w-48 animate-pulse rounded bg-[var(--bg-subtle)]" />
                <div className="h-8 w-28 animate-pulse rounded bg-[var(--bg-subtle)]" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="h-14 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
                <div className="h-14 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
                <div className="h-14 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
              </div>
              <div className="h-32 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
            </div>
          ) : !profile ? (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-8">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                No Verified Profile Loaded Yet
              </h2>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">
                Upload or paste your resume on the left, enter a public GitHub username, or click{' '}
                <strong className="text-[var(--text-primary)]">Load Sample Profile</strong>{' '}
                to preview grounded ATS alignment and packet generation.
              </p>
            </div>
          ) : (
            <motion.div
              key={profile.updatedAt}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-5"
            >
              <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-xs">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
                      {profile.fullName}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)]">
                      {profile.email && <span>{profile.email}</span>}
                      {profile.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                          {profile.location}
                        </span>
                      )}
                      {safeGithubProfileHref && profile.githubUsername && (
                        <a
                          href={safeGithubProfileHref}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)] hover:underline"
                        >
                          <Github className="h-3.5 w-3.5" />
                          <span>@{profile.githubUsername}</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0">
                    {!confirmClear ? (
                      <button
                        type="button"
                        onClick={() => setConfirmClear(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--danger)]/40 hover:text-[var(--danger)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Clear Profile</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={clearing}
                          onClick={() => void handleClearProfile()}
                          className="inline-flex items-center rounded-md bg-[var(--danger)] px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-60"
                        >
                          {clearing ? 'Clearing...' : 'Confirm Clear'}
                        </button>
                        <button
                          type="button"
                          disabled={clearing}
                          onClick={() => setConfirmClear(false)}
                          className="inline-flex items-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-center">
                    <div className="tabular-nums font-mono text-lg font-bold text-[var(--text-primary)]">
                      {profile.skills.length}
                    </div>
                    <div className="text-[11px] font-medium text-[var(--text-muted)]">
                      Verified Skills
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-center">
                    <div className="tabular-nums font-mono text-lg font-bold text-[var(--text-primary)]">
                      {profile.projects.length}
                    </div>
                    <div className="text-[11px] font-medium text-[var(--text-muted)]">
                      Projects
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-center">
                    <div className="tabular-nums font-mono text-lg font-bold text-[var(--text-primary)]">
                      {profile.experiences.length}
                    </div>
                    <div className="text-[11px] font-medium text-[var(--text-muted)]">
                      Roles
                    </div>
                  </div>
                </div>

                {profile.summary && (
                  <p className="border-t border-[var(--border-subtle)] pt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
                    {profile.summary}
                  </p>
                )}

                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Verified Technical Skills
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {profile.skills.map((skill) => (
                      <span
                        key={skill}
                        className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1 font-mono text-xs text-[var(--text-primary)]"
                      >
                        {skill}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <SegmentedTabs
                layoutId="candidate-evidence-tabs"
                ariaLabel="Verified evidence categories"
                value={activeTab}
                onChange={setActiveTab}
                options={[
                  {
                    value: 'projects',
                    label: 'Projects',
                    count: profile.projects.length,
                  },
                  {
                    value: 'experience',
                    label: 'Experience',
                    count: profile.experiences.length,
                  },
                  {
                    value: 'education',
                    label: 'Education',
                    count: profile.education.length,
                  },
                ]}
              />

              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-3"
                >
                  {activeTab === 'projects' &&
                    (profile.projects.length === 0 ? (
                      <EmptyBox text="No projects parsed yet. Add a Projects section in your resume or connect a public GitHub username." />
                    ) : (
                      profile.projects.map((proj, idx) => (
                        <Reveal
                          key={proj.id}
                          delay={Math.min(idx * 0.05, 0.25)}
                        >
                          <ProjectCard project={proj} />
                        </Reveal>
                      ))
                    ))}

                  {activeTab === 'experience' &&
                    (profile.experiences.length === 0 ? (
                      <EmptyBox text="No work experience entries parsed yet. Paste or upload your resume to include experience." />
                    ) : (
                      profile.experiences.map((exp, idx) => (
                        <Reveal
                          key={exp.id}
                          delay={Math.min(idx * 0.05, 0.25)}
                        >
                          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <Building2 className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
                                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                                  {!isPlaceholderCompany(exp.company)
                                    ? `${exp.role} — ${exp.company}`
                                    : exp.role}
                                </h3>
                              </div>
                              {(exp.period || exp.location) && (
                                <span className="tabular-nums font-mono text-xs text-[var(--text-muted)]">
                                  {[exp.period, exp.location].filter(Boolean).join(' · ')}
                                </span>
                              )}
                            </div>
                            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--text-secondary)]">
                              {exp.bullets.map((b, bIdx) => (
                                <li key={`${exp.id}-${bIdx}`}>{b}</li>
                              ))}
                            </ul>
                          </div>
                        </Reveal>
                      ))
                    ))}

                  {activeTab === 'education' &&
                    (profile.education.length === 0 ? (
                      <EmptyBox text="No education entries parsed yet. Paste or upload your resume to include education." />
                    ) : (
                      profile.education.map((edu, idx) => {
                        const isOngoing = isOngoingOrIncompleteEducation(edu);
                        return (
                          <Reveal
                            key={edu.id}
                            delay={Math.min(idx * 0.05, 0.25)}
                          >
                            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <GraduationCap className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
                                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                                    {edu.degree}
                                  </h3>
                                  {isOngoing && (
                                    <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--accent-primary)]">
                                      Status Preserved
                                    </span>
                                  )}
                                </div>
                                {edu.period && (
                                  <span className="tabular-nums font-mono text-xs text-[var(--text-muted)]">
                                    {edu.period}
                                  </span>
                                )}
                              </div>
                              {edu.institution && (
                                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                                  {edu.institution}
                                </p>
                              )}
                              {edu.details && (
                                <p className="mt-1 text-xs text-[var(--text-muted)]">
                                  {edu.details}
                                </p>
                              )}
                            </div>
                          </Reveal>
                        );
                      })
                    ))}
                </motion.div>
              </AnimatePresence>
            </motion.div>
          )}
        </div>
      </div>
    </div>
  );
}

function ProjectCard({ project }: { project: VerifiedProject }) {
  const safeRepoHref = safeHttpHref(project.url);
  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 hover:border-[var(--border-strong)]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <FolderGit2 className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
          <h3 className="truncate text-sm font-semibold text-[var(--text-primary)]">
            {project.name}
          </h3>
          <span className="shrink-0 rounded bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
            {project.source}
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs text-[var(--text-muted)]">
          {typeof project.stars === 'number' && (
            <span className="tabular-nums inline-flex items-center gap-1 font-mono">
              <Star className="h-3.5 w-3.5" />
              {project.stars}
            </span>
          )}
          {safeRepoHref && (
            <a
              href={safeRepoHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)] hover:underline"
            >
              <span>Repository</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>
      <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
        {project.description}
      </p>
      {project.technologies.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {project.technologies.map((t) => (
            <span
              key={t}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]"
            >
              {t}
            </span>
          ))}
        </div>
      )}
      {(project.highlights.length > 0 || project.readmeExcerpt) && (
        <div className="mt-3">
          <Accordion title="Highlights & README Excerpt">
            <div className="space-y-2 text-xs">
              {project.highlights.length > 0 && (
                <ul className="list-disc space-y-1 pl-4">
                  {project.highlights.map((item, idx) => (
                    <li key={`${project.id}-h-${idx}`}>{item}</li>
                  ))}
                </ul>
              )}
              {project.readmeExcerpt && (
                <p className="rounded-lg bg-[var(--bg-canvas)] p-2.5 font-mono text-[11px] leading-relaxed">
                  {project.readmeExcerpt}
                </p>
              )}
            </div>
          </Accordion>
        </div>
      )}
    </div>
  );
}

function EmptyBox({ text }: { text: string }) {
  return (
    <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-muted)]">
      {text}
    </div>
  );
}
