'use client';

import {
  analyzeAtsAlignment,
  type CandidateProfile,
  type ParsedJobPost,
} from '@jobcraft/shared';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ExternalLink,
  Link2,
  Loader2,
  Mail,
  MapPin,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { EntitlementNotice } from '@/components/EntitlementNotice';
import { Accordion } from '@/components/motion/Accordion';
import { Reveal } from '@/components/motion/Reveal';
import {
  deleteJob,
  fetchJobs,
  fetchProfile,
  generateApplication,
  intakeJobPost,
  saveActivePacketId,
} from '@/lib/api';
import { brandConfig, formatShortTimestamp, safeHttpHref } from '@/lib/brand';
import { isEntitlementError, type EntitlementError } from '@/lib/entitlements';

const SAMPLE_SOCIAL_POST = `Role: Full-Stack Engineer (Next.js / NestJS)
Company: OrbitStack Labs
Location: Remote (Worldwide)

We are hiring a Full-Stack Engineer to build customer-facing workflows and clean backend APIs.

Requirements:
- Strong TypeScript, React, and Next.js App Router experience
- Backend REST API development with Node.js and NestJS
- Database modeling with PostgreSQL or MongoDB
- Clean Git workflows and Tailwind CSS UI engineering

Nice to have:
- Docker containerization and GitHub Actions CI/CD pipelines
- Experience integrating Gemini or LLM APIs

How to apply:
Send your resume and portfolio link to hiring@orbitstack.dev with subject "Full-Stack Engineer Application".`;

function buildCandidateCorpus(profile: CandidateProfile): string {
  return [
    profile.summary,
    profile.skills.join(', '),
    ...profile.experiences.flatMap((exp) => [exp.role, exp.company, ...exp.bullets]),
    ...profile.projects.flatMap((proj) => [
      proj.name,
      proj.description,
      proj.technologies.join(', '),
      ...proj.highlights,
      proj.readmeExcerpt ?? '',
    ]),
  ]
    .filter(Boolean)
    .join('\n');
}

export default function JobIntakePage() {
  const router = useRouter();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [initialLoading, setInitialLoading] = useState(true);
  const [profile, setProfile] = useState<CandidateProfile | null>(null);
  const [sourceUrl, setSourceUrl] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [manualTitle, setManualTitle] = useState('');
  const [manualCompany, setManualCompany] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [entitlementError, setEntitlementError] = useState<EntitlementError | null>(
    null
  );

  const [activeJob, setActiveJob] = useState<ParsedJobPost | null>(null);
  const [savedJobs, setSavedJobs] = useState<ParsedJobPost[]>([]);

  useEffect(() => {
    let active = true;
    Promise.allSettled([fetchProfile(), fetchJobs()])
      .then(([profRes, jobsRes]) => {
        if (!active) return;
        if (profRes.status === 'fulfilled') setProfile(profRes.value);
        if (jobsRes.status === 'fulfilled') {
          setSavedJobs(jobsRes.value);
          if (jobsRes.value[0]) setActiveJob(jobsRes.value[0]);
        }
      })
      .finally(() => {
        if (active) setInitialLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const liveAtsPreview = useMemo(() => {
    if (!activeJob?.rawText) return activeJob?.atsPreview;
    if (!profile) return activeJob.atsPreview;
    return analyzeAtsAlignment(
      profile.skills,
      buildCandidateCorpus(profile),
      activeJob.requiredSkills,
      activeJob.niceToHaveSkills,
      activeJob.rawText
    );
  }, [activeJob, profile]);

  const hasFormInput = Boolean(
    sourceUrl.trim() ||
      pastedText.trim() ||
      manualTitle.trim() ||
      manualCompany.trim()
  );

  async function runIntake(overrideUrl?: string, overrideText?: string) {
    setError(null);
    setEntitlementError(null);
    setSubmitting(true);
    try {
      const parsed = await intakeJobPost({
        sourceUrl: (overrideUrl ?? sourceUrl).trim() || undefined,
        pastedText: (overrideText ?? pastedText).trim() || undefined,
        manualTitle: manualTitle.trim() || undefined,
        manualCompany: manualCompany.trim() || undefined,
      });

      setActiveJob(parsed);
      if (parsed.rawText) {
        setSavedJobs((prev) => [
          parsed,
          ...prev.filter((item) => item.id !== parsed.id),
        ]);
      } else if (parsed.urlNotice) {
        textareaRef.current?.focus();
      }
    } catch (err) {
      if (isEntitlementError(err)) {
        setEntitlementError(err);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to parse job intake');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void runIntake();
  }

  function handleResetForm() {
    setSourceUrl('');
    setPastedText('');
    setManualTitle('');
    setManualCompany('');
    setError(null);
    setEntitlementError(null);
  }

  async function handleGeneratePacket() {
    if (!activeJob || !activeJob.rawText) return;
    setError(null);
    setEntitlementError(null);
    setGenerating(true);
    try {
      const packet = await generateApplication({ jobId: activeJob.id, job: activeJob });
      saveActivePacketId(packet.id);
      router.push('/packets');
    } catch (err) {
      if (isEntitlementError(err)) {
        setEntitlementError(err);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to generate application packet.'
        );
      }
    } finally {
      setGenerating(false);
    }
  }

  async function handleDeleteSavedJob(id: string) {
    setError(null);
    try {
      await deleteJob(id);
      setSavedJobs((prev) => {
        const next = prev.filter((item) => item.id !== id);
        if (activeJob?.id === id) {
          setActiveJob(next[0] ?? null);
        }
        return next;
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to remove saved job intake.'
      );
    }
  }

  const safeApplyHref = safeHttpHref(activeJob?.applicationLink);

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl space-y-2">
          <p className="font-mono text-xs font-medium uppercase tracking-wider text-[var(--accent-primary)]">
            Step 1 — Unified Job &amp; Post Intake
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            Parse Job Descriptions &amp; Hiring Posts
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Paste any job post or submit a job board, LinkedIn, or social URL. When a platform restricts automated fetches, {brandConfig.productName} notifies you clearly and keeps the paste box ready.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              const url = 'https://www.linkedin.com/jobs/view/4012345678/';
              setSourceUrl(url);
              setPastedText('');
              void runIntake(url, '');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:opacity-60"
          >
            <Link2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            <span>Demo Blocked URL</span>
          </button>

          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setPastedText(SAMPLE_SOCIAL_POST);
              void runIntake(sourceUrl, SAMPLE_SOCIAL_POST);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Load &amp; Parse Sample Post</span>
          </button>
        </div>
      </section>

      {!initialLoading && !profile && (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--warning)]/35 bg-[var(--warning-bg)] p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-[var(--warning)]">
            Candidate evidence is not loaded yet. Load your resume or GitHub profile first to unlock live ATS scoring and packet generation.
          </p>
          <Link
            href="/profile"
            className="inline-flex shrink-0 items-center justify-center rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
          >
            Load Candidate Grounding
          </Link>
        </div>
      )}

      {entitlementError && <EntitlementNotice error={entitlementError} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Reveal className="lg:col-span-5">
          <form
            onSubmit={handleSubmit}
            className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Job Source &amp; Post Content
                </h2>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Provide a URL, pasted text, or both together for maximum accuracy.
                </p>
              </div>
              {hasFormInput && (
                <button
                  type="button"
                  onClick={handleResetForm}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Clear</span>
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="intake-url"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Job Board, LinkedIn, or Facebook URL (optional)
              </label>
              <div className="relative">
                <Link2 className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  id="intake-url"
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://www.linkedin.com/jobs/view/... or company careers URL"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-2 pr-3 pl-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="intake-text"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Pasted Job Description or Hiring Post
              </label>
              <textarea
                ref={textareaRef}
                id="intake-text"
                rows={11}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder="Paste job details from career pages, LinkedIn, social posts, or recruiter messages..."
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
            </div>

            <Accordion
              title="Optional Role & Company Overrides"
              subtitle="Specify title/company explicitly when posting lacks a header"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label
                    htmlFor="override-title"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Role Title
                  </label>
                  <input
                    id="override-title"
                    type="text"
                    value={manualTitle}
                    onChange={(e) => setManualTitle(e.target.value)}
                    placeholder="Optional"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-sm text-[var(--text-primary)]"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="override-company"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Company / Poster
                  </label>
                  <input
                    id="override-company"
                    type="text"
                    value={manualCompany}
                    onChange={(e) => setManualCompany(e.target.value)}
                    placeholder="Optional"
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

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Extracting Structured Requirements...</span>
                </>
              ) : (
                <span>Parse Job Post</span>
              )}
            </button>
          </form>

          {savedJobs.length > 0 && (
            <div className="mt-5 space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <p className="tabular-nums text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Recent Intake History ({savedJobs.length})
              </p>
              <div className="space-y-2">
                {savedJobs.slice(0, 6).map((job) => {
                  const selected = activeJob?.id === job.id;
                  return (
                    <div
                      key={job.id}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                        selected
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveJob(job)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate font-semibold text-[var(--text-primary)]">
                          {job.title}
                        </p>
                        <p className="truncate text-[var(--text-muted)]">
                          {job.company} · {job.platform} ·{' '}
                          <span className="tabular-nums">
                            {formatShortTimestamp(job.createdAt)}
                          </span>
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSavedJob(job.id)}
                        aria-label={`Delete ${job.title}`}
                        className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--danger)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Reveal>

        <div className="min-w-0 lg:col-span-7">
          {initialLoading ? (
            <div
              aria-label="Loading job intake workspace"
              className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6"
            >
              <div className="h-5 w-40 animate-pulse rounded bg-[var(--bg-subtle)]" />
              <div className="h-7 w-2/3 animate-pulse rounded bg-[var(--bg-subtle)]" />
              <div className="grid grid-cols-2 gap-3 pt-2">
                <div className="h-24 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
                <div className="h-24 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
              </div>
              <div className="h-28 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
            </div>
          ) : !activeJob ? (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-8">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Structured Intake Output Appears Here
              </h2>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">
                Paste a job post or submit a job URL on the left. {brandConfig.productName} extracts role metadata, required vs. nice-to-have skills, application email/instructions, and scores fit against your verified evidence.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {activeJob.urlNotice && (
                <div
                  role="status"
                  className="flex items-start gap-3 rounded-xl border border-[var(--warning)]/35 bg-[var(--warning-bg)] p-4 text-sm text-[var(--warning)]"
                >
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
                  <div className="space-y-1">
                    <p className="font-semibold">
                      URL Access Notice ({activeJob.platform} — {activeJob.urlStatus})
                    </p>
                    <p className="text-xs leading-relaxed">{activeJob.urlNotice}</p>
                  </div>
                </div>
              )}

              {activeJob.rawText && (
                <Reveal>
                  <div className="space-y-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
                    <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] uppercase text-[var(--text-secondary)]">
                            {activeJob.platform}
                          </span>
                          <span className="rounded bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[11px] text-[var(--accent-primary)]">
                            {activeJob.extractionMode === 'gemini'
                              ? 'AI Extracted'
                              : 'Deterministic Parse'}
                          </span>
                          <span className="rounded border border-[var(--border-subtle)] px-2 py-0.5 font-mono text-[11px] capitalize text-[var(--text-secondary)]">
                            {activeJob.workMode}
                          </span>
                        </div>

                        <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
                          {activeJob.title}
                        </h2>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                          <span className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)]">
                            <Building2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                            {activeJob.company}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                            {activeJob.location}
                          </span>
                          {activeJob.applicationEmail && (
                            <span className="inline-flex items-center gap-1 font-mono text-[var(--accent-primary)]">
                              <Mail className="h-3.5 w-3.5" />
                              {activeJob.applicationEmail}
                            </span>
                          )}
                          {safeApplyHref && (
                            <a
                              href={safeApplyHref}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)] hover:underline"
                            >
                              <span>Source Link</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={generating || !profile}
                        onClick={() => void handleGeneratePacket()}
                        className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60 sm:text-sm"
                      >
                        {generating ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>Generating Kit...</span>
                          </>
                        ) : (
                          <>
                            <span>Generate Application Packet</span>
                            <ArrowRight className="h-4 w-4" />
                          </>
                        )}
                      </button>
                    </div>

                    {liveAtsPreview && (
                      <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                            ATS &amp; Keyword Alignment Preview
                          </h3>
                          <div className="flex items-center gap-2">
                            <span className="tabular-nums rounded-md border border-[var(--success)]/25 bg-[var(--success-bg)] px-2.5 py-1 font-mono text-xs font-semibold text-[var(--success)]">
                              Fit {liveAtsPreview.fitScore}%
                            </span>
                            <span className="tabular-nums rounded-md border border-[var(--accent-primary)]/25 bg-[var(--accent-soft)] px-2.5 py-1 font-mono text-xs font-semibold text-[var(--accent-primary)]">
                              ATS {liveAtsPreview.atsReadinessScore}%
                            </span>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <p className="tabular-nums mb-1.5 text-xs font-medium text-[var(--text-secondary)]">
                              Matched Skills ({liveAtsPreview.matchedSkills.length})
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {liveAtsPreview.matchedSkills.map((skill) => (
                                <span
                                  key={`m-${skill}`}
                                  className="inline-flex items-center gap-1 rounded border border-[var(--success)]/25 bg-[var(--success-bg)] px-2 py-0.5 font-mono text-[11px] text-[var(--success)]"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  {skill}
                                </span>
                              ))}
                              {liveAtsPreview.matchedSkills.length === 0 && (
                                <span className="text-xs text-[var(--text-muted)]">
                                  None detected
                                </span>
                              )}
                            </div>
                          </div>

                          <div>
                            <p className="tabular-nums mb-1.5 text-xs font-medium text-[var(--text-secondary)]">
                              Missing Required / Adjacent (
                              {liveAtsPreview.adjacentSkills.length +
                                liveAtsPreview.missingRequiredSkills.length}
                              )
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {liveAtsPreview.adjacentSkills.map((skill) => (
                                <span
                                  key={`adj-${skill}`}
                                  className="rounded border border-[var(--warning)]/25 bg-[var(--warning-bg)] px-2 py-0.5 font-mono text-[11px] text-[var(--warning)]"
                                >
                                  ~{skill}
                                </span>
                              ))}
                              {liveAtsPreview.missingRequiredSkills.map((skill) => (
                                <span
                                  key={`miss-${skill}`}
                                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-muted)]"
                                >
                                  {skill}
                                </span>
                              ))}
                              {liveAtsPreview.adjacentSkills.length === 0 &&
                                liveAtsPreview.missingRequiredSkills.length === 0 && (
                                  <span className="text-xs text-[var(--success)]">
                                    No required skill gaps detected
                                  </span>
                                )}
                            </div>
                          </div>
                        </div>

                        {liveAtsPreview.missingNiceToHaveSkills.length > 0 && (
                          <div className="border-t border-[var(--border-subtle)] pt-2.5">
                            <p className="tabular-nums mb-1 text-xs font-medium text-[var(--text-muted)]">
                              Missing Nice-to-Have (
                              {liveAtsPreview.missingNiceToHaveSkills.length})
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {liveAtsPreview.missingNiceToHaveSkills.map((skill) => (
                                <span
                                  key={`nice-gap-${skill}`}
                                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-muted)]"
                                >
                                  {skill}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <p className="tabular-nums text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          Required Skills ({activeJob.requiredSkills.length})
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {activeJob.requiredSkills.length === 0 ? (
                            <span className="text-xs text-[var(--text-muted)]">
                              No structured skill tags detected
                            </span>
                          ) : (
                            activeJob.requiredSkills.map((skill) => (
                              <span
                                key={`req-${skill}`}
                                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-xs text-[var(--text-primary)]"
                              >
                                {skill}
                              </span>
                            ))
                          )}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <p className="tabular-nums text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          Nice to Have ({activeJob.niceToHaveSkills.length})
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {activeJob.niceToHaveSkills.length === 0 ? (
                            <span className="text-xs text-[var(--text-muted)]">
                              None explicitly listed
                            </span>
                          ) : (
                            activeJob.niceToHaveSkills.map((skill) => (
                              <span
                                key={`nice-${skill}`}
                                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-xs text-[var(--text-secondary)]"
                              >
                                {skill}
                              </span>
                            ))
                          )}
                        </div>
                      </div>
                    </div>

                    {activeJob.responsibilities.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          Extracted Responsibilities
                        </p>
                        <ul className="list-disc space-y-1 pl-5 text-sm text-[var(--text-secondary)]">
                          {activeJob.responsibilities.map((item, idx) => (
                            <li key={`resp-${idx}`}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {activeJob.applicationInstructions && (
                      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 p-3 text-xs text-[var(--text-secondary)]">
                        <strong className="text-[var(--text-primary)]">
                          Application Instructions:
                        </strong>{' '}
                        {activeJob.applicationInstructions}
                      </div>
                    )}
                  </div>
                </Reveal>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
