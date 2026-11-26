'use client';

import type { CandidateProfile, ParsedJobPost } from '@jobcraft/shared';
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
  Sparkles,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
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
Send your resume and GitHub profile link to hiring@orbitstack.dev with subject "Full-Stack Engineer Application".`;

export default function JobIntakePage() {
  const router = useRouter();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [profile, setProfile] = useState<CandidateProfile | null>(null);
  const [sourceUrl, setSourceUrl] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [manualTitle, setManualTitle] = useState('');
  const [manualCompany, setManualCompany] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeJob, setActiveJob] = useState<ParsedJobPost | null>(null);
  const [savedJobs, setSavedJobs] = useState<ParsedJobPost[]>([]);

  useEffect(() => {
    let active = true;
    Promise.allSettled([fetchProfile(), fetchJobs()]).then(([profRes, jobsRes]) => {
      if (!active) return;
      if (profRes.status === 'fulfilled') setProfile(profRes.value);
      if (jobsRes.status === 'fulfilled') {
        setSavedJobs(jobsRes.value);
        if (jobsRes.value[0]) setActiveJob(jobsRes.value[0]);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  async function runIntake(overrideUrl?: string, overrideText?: string) {
    setError(null);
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
      setError(err instanceof Error ? err.message : 'Unable to parse job intake');
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void runIntake();
  }

  async function handleGeneratePacket() {
    if (!activeJob || !activeJob.rawText) return;
    setError(null);
    setGenerating(true);
    try {
      const packet = await generateApplication({ jobId: activeJob.id, job: activeJob });
      saveActivePacketId(packet.id);
      router.push('/packets');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to generate application packet.'
      );
    } finally {
      setGenerating(false);
    }
  }

  async function handleDeleteSavedJob(id: string) {
    try {
      await deleteJob(id);
      setSavedJobs((prev) => {
        const next = prev.filter((item) => item.id !== id);
        if (activeJob?.id === id) {
          setActiveJob(next[0] ?? null);
        }
        return next;
      });
    } catch {
      // ignore
    }
  }

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl space-y-2">
          <p className="font-mono text-xs font-medium uppercase tracking-wider text-[var(--accent-primary)]">
            Step 1 — Unified Job &amp; Social Post Intake
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            Parse Job Descriptions, LinkedIn &amp; Facebook Posts
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Paste any job post or submit a LinkedIn/Facebook URL. If a platform restricts automated fetches, JobCraft AI notifies you explicitly and keeps the paste box ready.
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
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
          >
            <Link2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            <span>Test LinkedIn URL</span>
          </button>

          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setPastedText(SAMPLE_SOCIAL_POST);
              void runIntake(sourceUrl, SAMPLE_SOCIAL_POST);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Load &amp; Parse Sample Post</span>
          </button>
        </div>
      </section>

      {!profile && (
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Reveal className="lg:col-span-5">
          <form
            onSubmit={handleSubmit}
            className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
          >
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Job Source &amp; Post Content
              </h2>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Provide a URL, pasted text, or both together for maximum accuracy.
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="intake-url"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                LinkedIn, Facebook, or Job Board URL (optional)
              </label>
              <div className="relative">
                <Link2 className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  id="intake-url"
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://www.linkedin.com/jobs/view/... or https://facebook.com/..."
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-2 pr-3 pl-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="intake-text"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Pasted Job Description or Social Post
              </label>
              <textarea
                ref={textareaRef}
                id="intake-text"
                rows={11}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder="Paste job details from LinkedIn, Facebook groups, company career pages, or recruiter messages..."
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
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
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
                          {job.company} · {job.platform}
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
          {!activeJob ? (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-8">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Structured Intake Output Appears Here
              </h2>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">
                Paste a job post or submit a LinkedIn/Facebook link on the left. JobCraft AI extracts role metadata, required vs. nice-to-have skills, application email/instructions, and scores fit against your verified evidence.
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
                              ? 'Gemini Extracted'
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
                          {activeJob.applicationLink && (
                            <a
                              href={activeJob.applicationLink}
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

                    {activeJob.atsPreview && (
                      <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                            ATS &amp; Keyword Alignment Preview
                          </h3>
                          <div className="flex items-center gap-2">
                            <span className="tabular-nums rounded-md border border-[var(--success)]/25 bg-[var(--success-bg)] px-2.5 py-1 font-mono text-xs font-semibold text-[var(--success)]">
                              Fit {activeJob.atsPreview.fitScore}%
                            </span>
                            <span className="tabular-nums rounded-md border border-[var(--accent-primary)]/25 bg-[var(--accent-soft)] px-2.5 py-1 font-mono text-xs font-semibold text-[var(--accent-primary)]">
                              ATS {activeJob.atsPreview.atsReadinessScore}%
                            </span>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <p className="mb-1.5 text-xs font-medium text-[var(--text-secondary)]">
                              Matched Skills ({activeJob.atsPreview.matchedSkills.length})
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {activeJob.atsPreview.matchedSkills.map((skill) => (
                                <span
                                  key={`m-${skill}`}
                                  className="inline-flex items-center gap-1 rounded border border-[var(--success)]/25 bg-[var(--success-bg)] px-2 py-0.5 font-mono text-[11px] text-[var(--success)]"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  {skill}
                                </span>
                              ))}
                              {activeJob.atsPreview.matchedSkills.length === 0 && (
                                <span className="text-xs text-[var(--text-muted)]">
                                  None detected
                                </span>
                              )}
                            </div>
                          </div>

                          <div>
                            <p className="mb-1.5 text-xs font-medium text-[var(--text-secondary)]">
                              Missing Required / Adjacent
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {activeJob.atsPreview.adjacentSkills.map((skill) => (
                                <span
                                  key={`adj-${skill}`}
                                  className="rounded border border-[var(--warning)]/25 bg-[var(--warning-bg)] px-2 py-0.5 font-mono text-[11px] text-[var(--warning)]"
                                >
                                  ~{skill}
                                </span>
                              ))}
                              {activeJob.atsPreview.missingRequiredSkills.map((skill) => (
                                <span
                                  key={`miss-${skill}`}
                                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-muted)]"
                                >
                                  {skill}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          Required Skills ({activeJob.requiredSkills.length})
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {activeJob.requiredSkills.map((skill) => (
                            <span
                              key={`req-${skill}`}
                              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-xs text-[var(--text-primary)]"
                            >
                              {skill}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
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
