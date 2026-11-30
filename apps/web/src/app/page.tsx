'use client';

import {
  analyzeAtsAlignment,
  buildTransparentMatchBreakdown,
  detectEmploymentType,
  detectRequiredYearsExperience,
  detectSeniorityLevel,
  extractSalaryInfo,
  normalizePacketStatus,
  PACKET_STATUS_LABELS,
  type ApplicationPacket,
  type CandidateProfile,
  type PacketStatus,
  type ParsedJobPost,
} from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Briefcase,
  Building2,
  CheckCircle2,
  ClipboardPaste,
  ExternalLink,
  FileCheck2,
  FileText,
  Link2,
  Loader2,
  Mail,
  MapPin,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { EntitlementNotice } from '@/components/EntitlementNotice';
import { MatchBreakdownCard } from '@/components/MatchBreakdownCard';
import { Accordion } from '@/components/motion/Accordion';
import { Reveal } from '@/components/motion/Reveal';
import { SegmentedTabs } from '@/components/motion/SegmentedTabs';
import {
  AUTH_UPDATED_EVENT,
  deleteJob,
  fetchApplications,
  fetchJobs,
  fetchProfile,
  generateApplication,
  intakeJobPost,
  saveActivePacketId,
} from '@/lib/api';
import {
  brandConfig,
  formatEmploymentTypeLabel,
  formatPlatformLabel,
  formatSeniorityLabel,
  formatShortTimestamp,
  formatUrlStatusTitle,
  formatWorkModeLabel,
  safeHttpHref,
} from '@/lib/brand';
import { isEntitlementError, type EntitlementError } from '@/lib/entitlements';

type IntakeDetailTab = 'alignment' | 'details';

const SAMPLE_ROLE_POST = `Role: Full-Stack Engineer (Next.js / NestJS)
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
  const [packets, setPackets] = useState<ApplicationPacket[]>([]);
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
  const [detailTab, setDetailTab] = useState<IntakeDetailTab>('alignment');

  useEffect(() => {
    let active = true;
    const loadWorkspace = () => {
      Promise.allSettled([fetchProfile(), fetchJobs(), fetchApplications()])
        .then(([profRes, jobsRes, appsRes]) => {
          if (!active) return;
          if (profRes.status === 'fulfilled') setProfile(profRes.value);
          if (jobsRes.status === 'fulfilled') {
            setSavedJobs(jobsRes.value);
            setActiveJob((prev) => {
              if (prev && jobsRes.value.some((j) => j.id === prev.id)) {
                return jobsRes.value.find((j) => j.id === prev.id) ?? prev;
              }
              return jobsRes.value[0] ?? null;
            });
          }
          if (appsRes.status === 'fulfilled') setPackets(appsRes.value);
        })
        .finally(() => {
          if (active) setInitialLoading(false);
        });
    };

    loadWorkspace();
    window.addEventListener(AUTH_UPDATED_EVENT, loadWorkspace);
    return () => {
      active = false;
      window.removeEventListener(AUTH_UPDATED_EVENT, loadWorkspace);
    };
  }, []);

  const packetByJobId = useMemo(() => {
    const map = new Map<string, ApplicationPacket>();
    for (const pkt of packets) {
      if (!map.has(pkt.jobId)) map.set(pkt.jobId, pkt);
    }
    return map;
  }, [packets]);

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

  const activeEmploymentType = useMemo(
    () =>
      activeJob?.rawText
        ? activeJob.employmentType ??
          detectEmploymentType(activeJob.title, activeJob.rawText)
        : undefined,
    [activeJob]
  );

  const activeSeniority = useMemo(
    () =>
      activeJob?.rawText
        ? activeJob.seniority ??
          detectSeniorityLevel(activeJob.title, activeJob.rawText)
        : undefined,
    [activeJob]
  );

  const activeSalary = useMemo(
    () =>
      activeJob?.rawText
        ? activeJob.salary ?? extractSalaryInfo(activeJob.rawText).salary
        : undefined,
    [activeJob]
  );

  const activeRequiredYears = useMemo(
    () =>
      activeJob?.rawText
        ? activeJob.requiredYearsExperience ??
          detectRequiredYearsExperience(activeJob.rawText)
        : undefined,
    [activeJob]
  );

  const activeMatchBreakdown = useMemo(() => {
    if (!activeJob || !liveAtsPreview) return null;
    return buildTransparentMatchBreakdown({
      profile,
      jobTitle: activeJob.title,
      company: activeJob.company,
      location: activeJob.location,
      workMode: activeJob.workMode,
      employmentType: activeEmploymentType,
      seniority: activeSeniority,
      requiredYearsExperience: activeRequiredYears,
      rawText: activeJob.rawText,
      ats: liveAtsPreview,
    });
  }, [
    activeJob,
    liveAtsPreview,
    profile,
    activeEmploymentType,
    activeSeniority,
    activeRequiredYears,
  ]);

  const existingPacket = useMemo(() => {
    if (!activeJob) return null;
    return packets.find((p) => p.jobId === activeJob.id) ?? null;
  }, [activeJob, packets]);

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
        setDetailTab(profile ? 'alignment' : 'details');
      } else if (parsed.urlNotice) {
        textareaRef.current?.focus();
      }
    } catch (err) {
      if (isEntitlementError(err)) {
        setEntitlementError(err);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to parse job post.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void runIntake();
  }

  function handleClearForm() {
    setSourceUrl('');
    setPastedText('');
    setManualTitle('');
    setManualCompany('');
    setError(null);
    setEntitlementError(null);
    if (activeJob && !activeJob.rawText) {
      setActiveJob(savedJobs[0] ?? null);
    }
  }

  function focusPasteBox() {
    textareaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    textareaRef.current?.focus();
  }

  async function handleGeneratePacket() {
    if (!activeJob || !activeJob.rawText) return;
    setError(null);
    setEntitlementError(null);
    setGenerating(true);
    try {
      const packet = await generateApplication({ jobId: activeJob.id, job: activeJob });
      setPackets((prev) => [packet, ...prev.filter((p) => p.id !== packet.id)]);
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
  const safePendingSourceHref = safeHttpHref(activeJob?.sourceUrl);

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl space-y-1.5">
          <p className="font-mono text-xs font-medium uppercase tracking-wider text-[var(--accent-primary)]">
            Step 1 · Job Post Intake
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            Job Post Intake &amp; ATS Preview
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Paste a job description or submit a job URL. {brandConfig.productName} structures the role requirements, detects application instructions, and calculates ATS alignment against your verified profile.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {(hasFormInput || (activeJob && !activeJob.rawText)) && (
            <button
              type="button"
              disabled={submitting}
              onClick={handleClearForm}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--text-primary)] hover:text-[var(--text-primary)] disabled:opacity-60"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          )}

          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setSourceUrl('');
              setManualTitle('');
              setManualCompany('');
              setPastedText(SAMPLE_ROLE_POST);
              void runIntake('', SAMPLE_ROLE_POST);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] disabled:opacity-60"
          >
            <FileText className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            <span>Load Sample Role</span>
          </button>
        </div>
      </section>

      {!initialLoading && !profile && (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--warning)]/35 bg-[var(--warning-bg)] p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-[var(--warning)]">
            No candidate profile loaded yet. Add your resume or GitHub profile to unlock live ATS alignment scores and packet generation.
          </p>
          <Link
            href="/candidate"
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
          >
            <span>Add Candidate Profile</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      {entitlementError && <EntitlementNotice error={entitlementError} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-5">
          <form
            onSubmit={handleSubmit}
            className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Role Source &amp; Description
                </h2>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Paste full job details, provide a public URL, or combine both.
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="intake-url"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Job URL (optional)
              </label>
              <div className="relative">
                <Link2 className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  id="intake-url"
                  type="text"
                  inputMode="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://company.com/careers/role or LinkedIn / Facebook URL"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-2 pr-3 pl-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] hover:border-[var(--border-strong)]"
                />
              </div>
              <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                Public career pages fetch automatically. For LinkedIn, Facebook, or sign-in protected posts, paste the job description below.
              </p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="intake-text"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Job Description or Post Text
              </label>
              <textarea
                ref={textareaRef}
                id="intake-text"
                rows={10}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder="Paste job requirements, responsibilities, and how-to-apply notes here..."
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] hover:border-[var(--border-strong)]"
              />
            </div>

            <Accordion
              title="Optional Role & Company Overrides"
              subtitle="Specify title or company when a post lacks a clear header"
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
                    placeholder="e.g. Full-Stack Engineer"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-sm text-[var(--text-primary)]"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="override-company"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Company
                  </label>
                  <input
                    id="override-company"
                    type="text"
                    value={manualCompany}
                    onChange={(e) => setManualCompany(e.target.value)}
                    placeholder="e.g. OrbitStack Labs"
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
                  <span>Parsing Job Post...</span>
                </>
              ) : (
                <span>Parse Job Post</span>
              )}
            </button>
          </form>

          {savedJobs.length > 0 && (
            <Reveal delay={0.05}>
              <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <p className="tabular-nums text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Recent Job Intakes ({savedJobs.length})
                </p>
                <div className="space-y-2">
                  {savedJobs.slice(0, 6).map((job) => {
                    const selected = activeJob?.id === job.id;
                    const linkedPacket = packetByJobId.get(job.id);
                    const linkedStatus: PacketStatus | null = linkedPacket
                      ? normalizePacketStatus(linkedPacket.status)
                      : null;
                    return (
                      <div
                        key={job.id}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                          selected
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveJob(job)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate font-semibold text-[var(--text-primary)]">
                              {job.title}
                            </p>
                            {linkedStatus && (
                              <span
                                className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                                  linkedStatus === 'interview'
                                    ? 'border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                                    : linkedStatus === 'applied'
                                      ? 'border-[var(--success)]/30 bg-[var(--success-bg)] text-[var(--success)]'
                                      : linkedStatus === 'follow_up_due'
                                        ? 'border-[var(--warning)]/35 bg-[var(--warning-bg)] text-[var(--warning)]'
                                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                                }`}
                              >
                                {PACKET_STATUS_LABELS[linkedStatus]}
                              </span>
                            )}
                          </div>
                          <p className="truncate text-[var(--text-muted)]">
                            {job.company} · {formatPlatformLabel(job.platform)} ·{' '}
                            <span className="tabular-nums">
                              {formatShortTimestamp(job.createdAt)}
                            </span>
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSavedJob(job.id)}
                          aria-label={`Delete ${job.title}`}
                          className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </Reveal>
          )}
        </div>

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
              <div className="h-32 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
            </div>
          ) : !activeJob ? (
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-8">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Parsed Job &amp; ATS Alignment Preview
              </h2>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">
                Submit a job URL, paste a job description, or click{' '}
                <strong className="text-[var(--text-primary)]">Load Sample Role</strong>{' '}
                to review extracted skills, application instructions, and live ATS alignment scores.
              </p>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeJob.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-5"
              >
                {activeJob.urlNotice && !activeJob.rawText && (
                  <div
                    role="status"
                    className="space-y-4 rounded-xl border border-[var(--warning)]/35 bg-[var(--warning-bg)] p-5 text-sm text-[var(--warning)]"
                  >
                    <div className="flex items-start gap-3">
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
                      <div className="space-y-1">
                        <h2 className="text-base font-semibold">
                          {formatUrlStatusTitle(activeJob.platform, activeJob.urlStatus)}
                        </h2>
                        <p className="text-xs leading-relaxed">
                          {activeJob.urlNotice}
                        </p>
                      </div>
                    </div>

                    <ol className="list-decimal space-y-1 pl-9 text-xs leading-relaxed">
                      <li>
                        Open the job post in your browser and copy the role title, requirements, and application email/link.
                      </li>
                      <li>
                        Paste the copied text into{' '}
                        <strong className="font-semibold">
                          Job Description or Post Text
                        </strong>{' '}
                        (keeping the URL attached as your source link) and run{' '}
                        <strong className="font-semibold">Parse Job Post</strong>.
                      </li>
                    </ol>

                    <div className="flex flex-wrap items-center gap-2 pl-5">
                      <button
                        type="button"
                        onClick={focusPasteBox}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                      >
                        <ClipboardPaste className="h-3.5 w-3.5" />
                        <span>Paste Job Description</span>
                      </button>

                      {safePendingSourceHref && (
                        <a
                          href={safePendingSourceHref}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--warning)]/35 bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                        >
                          <span>Open Source Post</span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                )}

                {activeJob.urlNotice && activeJob.rawText && (
                  <div
                    role="status"
                    className="flex items-start gap-3 rounded-xl border border-[var(--warning)]/35 bg-[var(--warning-bg)] p-4 text-xs text-[var(--warning)]"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="space-y-0.5">
                      <p className="font-semibold">
                        {formatUrlStatusTitle(activeJob.platform, activeJob.urlStatus)}
                      </p>
                      <p className="leading-relaxed">{activeJob.urlNotice}</p>
                    </div>
                  </div>
                )}

                {activeJob.rawText && (
                  <div className="space-y-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-xs">
                    <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--text-secondary)]">
                            {formatPlatformLabel(activeJob.platform)}
                          </span>
                          <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--accent-primary)]">
                            {activeJob.extractionMode === 'gemini'
                              ? 'AI Extracted'
                              : 'Structured Parse'}
                          </span>
                          <span className="rounded-md border border-[var(--border-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                            {formatWorkModeLabel(activeJob.workMode)}
                          </span>
                          {formatEmploymentTypeLabel(activeEmploymentType) && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                              <Briefcase className="h-3 w-3 text-[var(--text-muted)]" />
                              <span>
                                {formatEmploymentTypeLabel(activeEmploymentType)}
                              </span>
                            </span>
                          )}
                          {formatSeniorityLabel(activeSeniority) && (
                            <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                              {formatSeniorityLabel(activeSeniority)}
                            </span>
                          )}
                          {activeRequiredYears !== undefined && (
                            <span className="tabular-nums rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                              {activeRequiredYears}+ yrs
                            </span>
                          )}
                          {activeSalary && (
                            <span className="tabular-nums rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--text-primary)]">
                              {activeSalary}
                            </span>
                          )}
                        </div>

                        <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
                          {activeJob.title}
                        </h2>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-secondary)]">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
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

                      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                        <button
                          type="button"
                          disabled={generating || !profile}
                          onClick={() => void handleGeneratePacket()}
                          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60 sm:text-sm"
                        >
                          {generating ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              <span>Generating Packet...</span>
                            </>
                          ) : (
                            <>
                              <span>
                                {existingPacket
                                  ? 'Regenerate Packet'
                                  : 'Generate Application Packet'}
                              </span>
                              <ArrowRight className="h-4 w-4" />
                            </>
                          )}
                        </button>

                        {existingPacket && (
                          <button
                            type="button"
                            onClick={() => {
                              saveActivePacketId(existingPacket.id);
                              router.push('/packets');
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                          >
                            <FileCheck2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                            <span>View Existing Packet</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {liveAtsPreview && (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <ScoreBarCard
                            label="Role Fit Score"
                            score={liveAtsPreview.fitScore}
                            tone="success"
                            caption={`${liveAtsPreview.matchedSkills.length} direct skill match${
                              liveAtsPreview.matchedSkills.length === 1 ? '' : 'es'
                            }`}
                          />
                          <ScoreBarCard
                            label="ATS Readiness"
                            score={liveAtsPreview.atsReadinessScore}
                            tone="accent"
                            caption="Single-column keyword coverage"
                          />
                        </div>
                        {activeMatchBreakdown && (
                          <MatchBreakdownCard
                            breakdown={activeMatchBreakdown}
                            fitScore={liveAtsPreview.fitScore}
                          />
                        )}
                      </div>
                    )}

                    <SegmentedTabs
                      layoutId="intake-detail-tabs"
                      ariaLabel="Parsed job analysis views"
                      value={detailTab}
                      onChange={setDetailTab}
                      options={[
                        {
                          value: 'alignment',
                          label: 'Skill Alignment',
                        },
                        {
                          value: 'details',
                          label: 'Role Details',
                          count:
                            activeJob.requiredSkills.length +
                            activeJob.niceToHaveSkills.length,
                        },
                      ]}
                    />

                    <AnimatePresence mode="wait">
                      <motion.div
                        key={detailTab}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className="space-y-4"
                      >
                        {detailTab === 'alignment' ? (
                          liveAtsPreview ? (
                            <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div>
                                  <p className="tabular-nums mb-2 text-xs font-semibold text-[var(--text-primary)]">
                                    Matched Skills ({liveAtsPreview.matchedSkills.length})
                                  </p>
                                  <div className="flex flex-wrap gap-1.5">
                                    {liveAtsPreview.matchedSkills.map((skill) => (
                                      <span
                                        key={`m-${skill}`}
                                        className="inline-flex items-center gap-1 rounded-md border border-[var(--success)]/25 bg-[var(--success-bg)] px-2 py-0.5 font-mono text-[11px] text-[var(--success)]"
                                      >
                                        <CheckCircle2 className="h-3 w-3" />
                                        {skill}
                                      </span>
                                    ))}
                                    {liveAtsPreview.matchedSkills.length === 0 && (
                                      <span className="text-xs text-[var(--text-muted)]">
                                        No exact skill matches yet
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div>
                                  <p className="tabular-nums mb-2 text-xs font-semibold text-[var(--text-primary)]">
                                    Required &amp; Adjacent Gaps (
                                    {liveAtsPreview.adjacentSkills.length +
                                      liveAtsPreview.missingRequiredSkills.length}
                                    )
                                  </p>
                                  <div className="flex flex-wrap gap-1.5">
                                    {liveAtsPreview.adjacentSkills.map((skill) => (
                                      <span
                                        key={`adj-${skill}`}
                                        className="rounded-md border border-[var(--warning)]/25 bg-[var(--warning-bg)] px-2 py-0.5 font-mono text-[11px] text-[var(--warning)]"
                                      >
                                        Adjacent: {skill}
                                      </span>
                                    ))}
                                    {liveAtsPreview.missingRequiredSkills.map((skill) => (
                                      <span
                                        key={`miss-${skill}`}
                                        className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-muted)]"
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
                                <div className="border-t border-[var(--border-subtle)] pt-3">
                                  <p className="tabular-nums mb-1.5 text-xs font-medium text-[var(--text-muted)]">
                                    Optional Skill Gaps (
                                    {liveAtsPreview.missingNiceToHaveSkills.length})
                                  </p>
                                  <div className="flex flex-wrap gap-1.5">
                                    {liveAtsPreview.missingNiceToHaveSkills.map((skill) => (
                                      <span
                                        key={`nice-gap-${skill}`}
                                        className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-muted)]"
                                      >
                                        {skill}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-col gap-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] p-5 sm:flex-row sm:items-center sm:justify-between">
                              <div className="space-y-1">
                                <p className="text-sm font-semibold text-[var(--text-primary)]">
                                  Ground a candidate profile to score alignment
                                </p>
                                <p className="text-xs text-[var(--text-secondary)]">
                                  Add your resume or GitHub username on the Candidate page to compare verified skills against this role.
                                </p>
                              </div>
                              <Link
                                href="/candidate"
                                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                              >
                                <span>Go to Candidate</span>
                                <ArrowRight className="h-3.5 w-3.5" />
                              </Link>
                            </div>
                          )
                        ) : (
                          <div className="space-y-4">
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                              <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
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
                                        className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-xs text-[var(--text-primary)]"
                                      >
                                        {skill}
                                      </span>
                                    ))
                                  )}
                                </div>
                              </div>

                              <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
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
                                        className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-xs text-[var(--text-secondary)]"
                                      >
                                        {skill}
                                      </span>
                                    ))
                                  )}
                                </div>
                              </div>
                            </div>

                            {activeJob.responsibilities.length > 0 && (
                              <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                                  Key Responsibilities
                                </p>
                                <ul className="list-disc space-y-1.5 pl-5 text-sm text-[var(--text-secondary)]">
                                  {activeJob.responsibilities.map((item, idx) => (
                                    <li key={`resp-${idx}`}>{item}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {activeJob.applicationInstructions && (
                              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 p-3.5 text-xs text-[var(--text-secondary)]">
                                <strong className="text-[var(--text-primary)]">
                                  Application Instructions:
                                </strong>{' '}
                                {activeJob.applicationInstructions}
                              </div>
                            )}
                          </div>
                        )}
                      </motion.div>
                    </AnimatePresence>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </div>
    </div>
  );
}

function ScoreBarCard({
  label,
  score,
  caption,
  tone,
}: {
  label: string;
  score: number;
  caption: string;
  tone: 'success' | 'accent';
}) {
  const clamped = Math.max(0, Math.min(100, score));
  const barColor =
    tone === 'success' ? 'bg-[var(--success)]' : 'bg-[var(--accent-primary)]';
  const scoreColor =
    tone === 'success' ? 'text-[var(--success)]' : 'text-[var(--accent-primary)]';

  return (
    <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-[var(--text-secondary)]">{label}</span>
        <span className={`tabular-nums font-mono text-lg font-bold ${scoreColor}`}>
          {clamped}%
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${clamped}%` }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className={`h-full rounded-full ${barColor}`}
        />
      </div>
      <p className="tabular-nums text-[11px] text-[var(--text-muted)]">{caption}</p>
    </div>
  );
}
