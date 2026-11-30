'use client';

import {
  buildResumeFilename,
  buildTransparentMatchBreakdown,
  detectEmploymentType,
  detectRequiredYearsExperience,
  detectSeniorityLevel,
  EMPTY_RADAR_CLIENT_FILTERS,
  evaluateRadarFilters,
  RADAR_FOLLOW_UP_LABELS,
  type ApplicationPacket,
  type CandidateProfile,
  type GmailConnectionStatus,
  type RadarDecisionBucket,
  type RadarFollowUpStatus,
  type RadarJobRecord,
  type RadarMultiSelectFilters,
  type RadarPreferences,
  type UpdateRadarJobRequest,
} from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUpRight,
  Briefcase,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  FilePlus2,
  Filter,
  Loader2,
  Mail,
  MapPin,
  MessageSquarePlus,
  Paperclip,
  Search,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { MatchBreakdownCard } from '@/components/MatchBreakdownCard';
import { Accordion } from '@/components/motion/Accordion';
import { Reveal } from '@/components/motion/Reveal';
import { SegmentedTabs } from '@/components/motion/SegmentedTabs';
import { JobFilterBar } from '@/components/radar/JobFilterBar';
import {
  createGmailDraft,
  saveActivePacketId,
  saveActivePacketTab,
} from '@/lib/api';
import {
  formatEmploymentTypeLabel,
  formatSeniorityLabel,
  formatShortTimestamp,
  formatWorkModeLabel,
  safeHttpHref,
} from '@/lib/brand';
import {
  buildAtsResumePdfBytes,
  downloadAtsResumePdf,
  downloadPdfBytes,
  uint8ArrayToBase64,
} from '@/lib/pdf';

type EligibleSubFilter = 'all' | 'gmail_draft_ready' | 'portal_action_ready' | 'new_match';

interface ApplicationTrackerProps {
  jobs: RadarJobRecord[];
  packets: ApplicationPacket[];
  profile: CandidateProfile | null;
  gmailStatus: GmailConnectionStatus | null;
  minThreshold: number;
  preferences?: RadarPreferences;
  onSavePreferences?: (custom: Partial<RadarPreferences>) => Promise<void>;
  layoutIdPrefix: string;
  initialTab?: RadarDecisionBucket;
  highlightedJobId?: string | null;
  onGenerateKit: (job: RadarJobRecord) => Promise<void>;
  onUpdateJob: (id: string, payload: UpdateRadarJobRequest) => Promise<void>;
  onScanClick?: () => void;
}

function formatScoreTone(score: number, threshold: number): string {
  if (score >= 80) {
    return 'border-[var(--success)]/30 bg-[var(--success-bg)] text-[var(--success)]';
  }
  if (score >= threshold) {
    return 'border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] text-[var(--accent-primary)]';
  }
  return 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]';
}

function getActionBadgeMeta(job: RadarJobRecord): {
  label: string;
  className: string;
} {
  switch (job.actionStatus) {
    case 'gmail_draft_ready':
      return {
        label: 'Gmail Draft Ready',
        className:
          'border-[var(--success)]/30 bg-[var(--success-bg)] text-[var(--success)]',
      };
    case 'portal_action_ready':
      return {
        label: 'Portal Action Ready',
        className:
          'border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] text-[var(--accent-primary)]',
      };
    case 'applied':
      return {
        label: 'Applied',
        className:
          'border-[var(--success)]/30 bg-[var(--success-bg)] text-[var(--success)]',
      };
    case 'filtered_out':
      return {
        label: 'Filtered',
        className:
          'border-[var(--warning)]/35 bg-[var(--warning-bg)] text-[var(--warning)]',
      };
    default:
      return {
        label: 'Needs Kit',
        className:
          'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
      };
  }
}

export function ApplicationTracker({
  jobs,
  packets,
  profile,
  gmailStatus,
  minThreshold,
  preferences,
  onSavePreferences,
  layoutIdPrefix,
  initialTab = 'eligible',
  highlightedJobId,
  onGenerateKit,
  onUpdateJob,
  onScanClick,
}: ApplicationTrackerProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<RadarDecisionBucket>(initialTab);
  const [eligibleFilter, setEligibleFilter] = useState<EligibleSubFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [liveFilters, setLiveFilters] = useState<RadarMultiSelectFilters>({
    ...EMPTY_RADAR_CLIENT_FILTERS,
  });
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [followUpDrafts, setFollowUpDrafts] = useState<
    Record<
      string,
      {
        status: RadarFollowUpStatus;
        date: string;
        notes: string;
      }
    >
  >({});

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!highlightedJobId) return;
    const match = jobs.find((j) => j.id === highlightedJobId);
    if (match) {
      setActiveTab(match.bucket);
    }
  }, [highlightedJobId, jobs]);

  const packetById = useMemo(() => {
    const map = new Map<string, ApplicationPacket>();
    for (const pkt of packets) map.set(pkt.id, pkt);
    return map;
  }, [packets]);

  const hasLiveMultiFilters = useMemo(
    () =>
      liveFilters.workModes.length > 0 ||
      liveFilters.employmentTypes.length > 0 ||
      liveFilters.locations.length > 0 ||
      liveFilters.roleFamilies.length > 0 ||
      liveFilters.techStacks.length > 0 ||
      liveFilters.seniorityLevels.length > 0 ||
      liveFilters.excludedKeywords.length > 0 ||
      liveFilters.excludedCompanies.length > 0 ||
      Boolean(liveFilters.minSalaryUsd) ||
      Boolean(liveFilters.remoteBangladeshOnly),
    [liveFilters]
  );

  const filterEvaluations = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateRadarFilters>>();
    for (const job of jobs) {
      map.set(job.id, evaluateRadarFilters(job, liveFilters, { mode: 'live' }));
    }
    return map;
  }, [jobs, liveFilters]);

  const filteredBaseJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return jobs.filter((job) => {
      if (hasLiveMultiFilters && filterEvaluations.get(job.id)?.passed === false) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        job.title,
        job.company,
        job.location,
        job.sourceLabel,
        ...job.score.matchedSkills,
        ...job.requiredSkills,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [jobs, hasLiveMultiFilters, filterEvaluations, searchQuery]);

  const counts = useMemo(() => {
    const applied = filteredBaseJobs.filter((j) => j.bucket === 'applied').length;
    const eligible = filteredBaseJobs.filter((j) => j.bucket === 'eligible').length;
    const filtered = filteredBaseJobs.filter((j) => j.bucket === 'filtered').length;
    return { applied, eligible, filtered };
  }, [filteredBaseJobs]);

  const eligibleSubCounts = useMemo(() => {
    const eligibleJobs = filteredBaseJobs.filter((j) => j.bucket === 'eligible');
    return {
      all: eligibleJobs.length,
      gmail_draft_ready: eligibleJobs.filter(
        (j) => j.actionStatus === 'gmail_draft_ready'
      ).length,
      portal_action_ready: eligibleJobs.filter(
        (j) => j.actionStatus === 'portal_action_ready'
      ).length,
      new_match: eligibleJobs.filter((j) => j.actionStatus === 'new_match').length,
    };
  }, [filteredBaseJobs]);

  const visibleJobs = useMemo(() => {
    return filteredBaseJobs.filter((job) => {
      if (job.bucket !== activeTab) return false;
      if (
        activeTab === 'eligible' &&
        eligibleFilter !== 'all' &&
        job.actionStatus !== eligibleFilter
      ) {
        return false;
      }
      return true;
    });
  }, [filteredBaseJobs, activeTab, eligibleFilter]);

  async function copyText(key: string, text: string) {
    setActionError(null);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedKey(key);
        setTimeout(() => setCopiedKey(null), 1800);
      }
    } catch {
      setActionError('Clipboard write was blocked by your browser.');
    }
  }

  async function handleGenerateKitClick(job: RadarJobRecord) {
    setBusyJobId(job.id);
    setActionError(null);
    setActionNotice(null);
    try {
      await onGenerateKit(job);
      setActionNotice(
        `Generated tailored ATS kit for ${job.title} at ${job.company}.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to generate kit.'
      );
    } finally {
      setBusyJobId(null);
    }
  }

  async function handleUpdateBucket(
    job: RadarJobRecord,
    payload: UpdateRadarJobRequest,
    notice: string
  ) {
    setBusyJobId(job.id);
    setActionError(null);
    setActionNotice(null);
    try {
      await onUpdateJob(job.id, payload);
      setActionNotice(notice);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to update application.'
      );
    } finally {
      setBusyJobId(null);
    }
  }

  async function handleDownloadSnapshotPdf(
    job: RadarJobRecord,
    markdown: string
  ) {
    setBusyJobId(job.id);
    setActionError(null);
    try {
      const filename =
        job.resumePdfFilename ||
        buildResumeFilename(
          profile?.fullName || 'Candidate',
          job.company,
          job.title,
          'pdf'
        );
      await downloadAtsResumePdf(filename, markdown, {
        title: `${job.title} — ${job.company} Resume`,
        author: profile?.fullName || 'Candidate',
        subject: `Tailored ATS Resume for ${job.title} at ${job.company}`,
      });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to export ATS PDF.'
      );
    } finally {
      setBusyJobId(null);
    }
  }

  async function handlePrepareGmailDraft(
    job: RadarJobRecord,
    packet: ApplicationPacket
  ) {
    setBusyJobId(job.id);
    setActionError(null);
    setActionNotice(null);

    const filename =
      job.resumePdfFilename ||
      buildResumeFilename(
        profile?.fullName || 'Candidate',
        job.company,
        job.title,
        'pdf'
      );
    const markdown = job.resumeSnapshotMarkdown || packet.tailoredMarkdown;
    const to = job.applicationEmail || packet.applicationEmail || '';

    try {
      const pdfBytes = await buildAtsResumePdfBytes(markdown, {
        title: `${job.title} — ${job.company} Resume`,
        author: profile?.fullName || 'Candidate',
        subject: `Tailored ATS Resume for ${job.title} at ${job.company}`,
      });

      if (gmailStatus?.connected) {
        const res = await createGmailDraft({
          to: to || undefined,
          subject: packet.emailSubject,
          body: packet.emailBody,
          pdfBase64: uint8ArrayToBase64(pdfBytes),
          filename,
        });
        await onUpdateJob(job.id, {
          actionStatus: 'gmail_draft_ready',
        });
        setActionNotice(
          `Saved Gmail Draft with "${filename}" attached. Review and send manually in Gmail.`
        );
        window.open(res.gmailDraftUrl, '_blank', 'noopener,noreferrer');
      } else {
        downloadPdfBytes(filename, pdfBytes);
        await copyText(`email-draft-${job.id}`, `${packet.emailSubject}\n\n${packet.emailBody}`);
        const composeUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
          to
        )}&su=${encodeURIComponent(packet.emailSubject)}&body=${encodeURIComponent(
          packet.emailBody
        )}`;
        window.open(composeUrl, '_blank', 'noopener,noreferrer');
        setActionNotice(
          `Downloaded "${filename}" and opened Gmail compose for human confirmation (draft is never auto-sent).`
        );
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to prepare Gmail draft.'
      );
    } finally {
      setBusyJobId(null);
    }
  }

  return (
    <section
      aria-label="Application Tracker"
      className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs sm:p-5"
    >
      <JobFilterBar
        filters={liveFilters}
        onChange={setLiveFilters}
        preferences={preferences}
        onSavePreferences={onSavePreferences}
        totalJobsCount={jobs.length}
        filteredJobsCount={filteredBaseJobs.length}
      />

      <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <SegmentedTabs<RadarDecisionBucket>
          layoutId={`${layoutIdPrefix}-tabs`}
          ariaLabel="Application tracker views"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            {
              value: 'applied',
              label: 'Applied',
              count: counts.applied,
            },
            {
              value: 'eligible',
              label: 'Eligible Queue',
              count: counts.eligible,
            },
            {
              value: 'filtered',
              label: 'Filtered',
              count: counts.filtered,
            },
          ]}
        />

        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter role, company, skill, source..."
            aria-label="Filter tracker jobs"
            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-1.5 pr-8 pl-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] hover:border-[var(--border-strong)]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear tracker search"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {activeTab === 'eligible' && counts.eligible > 0 && (
        <div
          role="tablist"
          aria-label="Filter eligible queue by action readiness"
          className="flex w-full max-w-full flex-wrap items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1 sm:inline-flex sm:w-auto sm:flex-nowrap"
        >
          {(
            [
              { value: 'all', label: 'All Eligible', count: eligibleSubCounts.all },
              {
                value: 'gmail_draft_ready',
                label: 'Gmail Draft Ready',
                count: eligibleSubCounts.gmail_draft_ready,
              },
              {
                value: 'portal_action_ready',
                label: 'Portal Action Ready',
                count: eligibleSubCounts.portal_action_ready,
              },
              {
                value: 'new_match',
                label: 'Needs Kit',
                count: eligibleSubCounts.new_match,
              },
            ] as Array<{ value: EligibleSubFilter; label: string; count: number }>
          ).map((opt) => {
            const active = eligibleFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setEligibleFilter(opt.value)}
                className={`relative z-10 inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                  active
                    ? 'text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={`${layoutIdPrefix}-subfilter`}
                    transition={{ type: 'spring', stiffness: 400, damping: 31 }}
                    className="absolute inset-0 -z-10 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xs"
                  />
                )}
                <span>{opt.label}</span>
                <span className="tabular-nums font-mono text-[11px] text-[var(--text-muted)]">
                  {opt.count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-lg border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-3.5 py-2.5 text-xs text-[var(--danger)]"
        >
          {actionError}
        </div>
      )}

      {actionNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-lg border border-[var(--success)]/25 bg-[var(--success-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--success)]"
        >
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{actionNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            aria-label="Dismiss notice"
            className="rounded p-0.5 opacity-80 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <AnimatePresence mode="wait">
        <motion.div
          key={`${activeTab}:${eligibleFilter}`}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-3"
        >
          {visibleJobs.length === 0 ? (
            <EmptyTrackerState
              activeTab={activeTab}
              hasSearch={Boolean(searchQuery.trim()) || hasLiveMultiFilters}
              onClearSearch={() => {
                setSearchQuery('');
                setEligibleFilter('all');
                setLiveFilters({ ...EMPTY_RADAR_CLIENT_FILTERS });
              }}
              onScanClick={onScanClick}
            />
          ) : (
            visibleJobs.map((job, idx) => {
              const linkedPacket = job.packetId
                ? packetById.get(job.packetId)
                : undefined;
              const badge = getActionBadgeMeta(job);
              const safePortalHref = safeHttpHref(
                job.applicationLink || job.sourceUrl
              );
              const safeSourceHref = safeHttpHref(job.sourceUrl);
              const safeGmailDraftHref = safeHttpHref(job.gmailDraftUrl);
              const isHighlighted = highlightedJobId === job.id;
              const isBusy = busyJobId === job.id;
              const resumeSnapshot =
                job.resumeSnapshotMarkdown || linkedPacket?.tailoredMarkdown || '';
              const evalMeta = filterEvaluations.get(job.id);
              const inferredEmpType =
                job.employmentType ?? detectEmploymentType(job.title, job.rawText);
              const empTypeLabel = formatEmploymentTypeLabel(inferredEmpType);
              const inferredSeniority =
                job.seniority ?? detectSeniorityLevel(job.title, job.rawText);
              const seniorityLabel = formatSeniorityLabel(inferredSeniority);
              const reqYears =
                job.requiredYearsExperience ??
                detectRequiredYearsExperience(job.rawText);
              const matchBreakdown = buildTransparentMatchBreakdown({
                profile,
                jobTitle: job.title,
                company: job.company,
                location: job.location,
                workMode: job.workMode,
                employmentType: inferredEmpType,
                seniority: inferredSeniority,
                requiredYearsExperience: reqYears,
                rawText: job.rawText,
                matchedFilters: evalMeta?.matchedFilters,
                ats: {
                  fitScore: job.score.eligibilityScore,
                  atsReadinessScore: job.score.atsReadinessScore,
                  matchedSkills: job.score.matchedSkills,
                  adjacentSkills: job.score.adjacentSkills,
                  missingRequiredSkills: job.score.missingRequiredSkills,
                  missingNiceToHaveSkills: job.score.missingNiceToHaveSkills,
                  formattingNotes: [],
                },
              });

              const followDraft = followUpDrafts[job.id] ?? {
                status: job.followUpStatus ?? 'none',
                date: job.followUpDate ?? '',
                notes: job.followUpNotes ?? '',
              };

              return (
                <Reveal key={job.id} delay={Math.min(idx * 0.04, 0.2)}>
                  <article
                    className={`min-w-0 space-y-3 overflow-hidden rounded-xl border p-4 transition-colors ${
                      isHighlighted
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]/35'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`tabular-nums rounded-md border px-2 py-0.5 font-mono text-xs font-bold ${formatScoreTone(
                              job.score.eligibilityScore,
                              minThreshold
                            )}`}
                          >
                            {job.score.eligibilityScore}% · {matchBreakdown.fitLabel}
                          </span>
                          <span className="tabular-nums rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                            ATS {job.score.atsReadinessScore}%
                          </span>
                          <span
                            className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                          {job.isNewInLastScan && job.bucket === 'eligible' && (
                            <span className="rounded-md border border-[var(--accent-primary)]/35 bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent-primary)]">
                              New Match
                            </span>
                          )}
                          <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                            {job.sourceLabel}
                          </span>
                          {job.score.scoringMode === 'gemini' && (
                            <span
                              title={job.score.modelUsed || 'AI-assisted fit evaluation'}
                              className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--accent-primary)]"
                            >
                              <Sparkles className="h-3 w-3" />
                              <span>AI Match</span>
                            </span>
                          )}
                        </div>

                        <h3 className="break-words text-base font-bold tracking-tight text-[var(--text-primary)] [overflow-wrap:anywhere]">
                          {job.title}
                        </h3>

                        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-[var(--text-secondary)]">
                          <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
                            <Building2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                            <span>{job.company}</span>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                            <span>
                              {job.location} · {formatWorkModeLabel(job.workMode)}
                            </span>
                          </span>
                          {empTypeLabel && (
                            <span className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                              <Briefcase className="h-3 w-3 text-[var(--text-muted)]" />
                              <span>{empTypeLabel}</span>
                            </span>
                          )}
                          {seniorityLabel && (
                            <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                              {seniorityLabel}
                            </span>
                          )}
                          {reqYears !== undefined && (
                            <span className="tabular-nums rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                              {reqYears}+ yrs
                            </span>
                          )}
                          {job.salary && (
                            <span className="tabular-nums font-mono text-[11px] font-medium text-[var(--text-primary)]">
                              {job.salary}
                            </span>
                          )}
                          {job.appliedAt && (
                            <span className="inline-flex items-center gap-1 text-[var(--success)]">
                              <Calendar className="h-3.5 w-3.5" />
                              <span className="tabular-nums font-mono">
                                Applied {formatShortTimestamp(job.appliedAt)}
                              </span>
                            </span>
                          )}
                          {safeSourceHref && (
                            <a
                              href={safeSourceHref}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)] hover:underline"
                            >
                              <span>Source Post</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {activeTab === 'eligible' && (
                          <>
                            {!linkedPacket ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleGenerateKitClick(job)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
                              >
                                {isBusy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <FilePlus2 className="h-3.5 w-3.5" />
                                )}
                                <span>Generate Kit &amp; Apply</span>
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    saveActivePacketId(linkedPacket.id);
                                    router.push('/packets');
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                                >
                                  <FileCheck2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                                  <span>Open Packet</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    saveActivePacketId(linkedPacket.id);
                                    saveActivePacketTab('checklist');
                                    router.push('/packets');
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                                >
                                  <MessageSquarePlus className="h-3.5 w-3.5" />
                                  <span>Custom Q&amp;A</span>
                                </button>
                              </>
                            )}

                            {safeGmailDraftHref && (
                              <a
                                href={safeGmailDraftHref}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--success)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
                              >
                                <Mail className="h-3.5 w-3.5" />
                                <span>Review Gmail Draft</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}

                            {!safeGmailDraftHref && safePortalHref && (
                              <a
                                href={safePortalHref}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white"
                              >
                                <span>Apply on Portal</span>
                                <ArrowUpRight className="h-3.5 w-3.5" />
                              </a>
                            )}

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleUpdateBucket(
                                  job,
                                  {
                                    bucket: 'applied',
                                    actionStatus: 'applied',
                                    appliedAt: new Date().toISOString(),
                                    followUpStatus: 'none',
                                  },
                                  `Moved "${job.title}" to Applied tracker.`
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--success)]/35 bg-[var(--success-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--success)] hover:bg-[var(--success)] hover:text-white disabled:opacity-60"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Mark Applied</span>
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleUpdateBucket(
                                  job,
                                  {
                                    bucket: 'filtered',
                                    actionStatus: 'filtered_out',
                                  },
                                  `Moved "${job.title}" to Filtered log.`
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-60"
                            >
                              <SkipForward className="h-3.5 w-3.5" />
                              <span>Skip</span>
                            </button>
                          </>
                        )}

                        {activeTab === 'applied' && (
                          <>
                            {linkedPacket && (
                              <button
                                type="button"
                                onClick={() => {
                                  saveActivePacketId(linkedPacket.id);
                                  router.push('/packets');
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                              >
                                <FileCheck2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                                <span>Open Packet</span>
                              </button>
                            )}
                            {resumeSnapshot && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleDownloadSnapshotPdf(job, resumeSnapshot)
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
                              >
                                <Download className="h-3.5 w-3.5" />
                                <span>Snapshot PDF</span>
                              </button>
                            )}
                          </>
                        )}

                        {activeTab === 'filtered' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleGenerateKitClick(job)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] disabled:opacity-60"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <FilePlus2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                            )}
                            <span>Promote &amp; Generate Kit</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Eligibility / Filter Rationale & Why This Fits / What's Missing */}
                    {activeTab === 'filtered' ? (
                      <div className="space-y-2 rounded-lg border border-[var(--warning)]/25 bg-[var(--warning-bg)]/65 p-3 text-xs">
                        <p className="font-semibold text-[var(--warning)]">
                          Filter Rationale
                        </p>
                        <ul className="list-disc space-y-1 pl-4 text-[var(--text-primary)]">
                          {job.score.filterReasons.map((reason, rIdx) => (
                            <li key={`${job.id}-fr-${rIdx}`}>{reason}</li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <MatchBreakdownCard
                        breakdown={matchBreakdown}
                        fitScore={job.score.eligibilityScore}
                        compact
                      />
                    )}

                    {/* Skill Alignment & Missing Keywords */}
                    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                      <div className="space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                        <p className="tabular-nums text-[11px] font-semibold uppercase tracking-wider text-[var(--success)]">
                          Matched Skills ({job.score.matchedSkills.length})
                        </p>
                        <div className="flex flex-wrap gap-1">
                          {job.score.matchedSkills.length > 0 ? (
                            job.score.matchedSkills.slice(0, 10).map((skill) => (
                              <span
                                key={skill}
                                className="rounded bg-[var(--success-bg)] px-2 py-0.5 font-mono text-[11px] text-[var(--success)]"
                              >
                                {skill}
                              </span>
                            ))
                          ) : (
                            <span className="text-[11px] text-[var(--text-muted)]">
                              No direct verified skill matches
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                        <p className="tabular-nums text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          Missing Keywords ({job.score.missingRequiredSkills.length})
                        </p>
                        <div className="flex flex-wrap gap-1">
                          {job.score.missingRequiredSkills.length > 0 ? (
                            job.score.missingRequiredSkills.slice(0, 10).map((skill) => (
                              <span
                                key={skill}
                                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]"
                              >
                                {skill}
                              </span>
                            ))
                          ) : (
                            <span className="text-[11px] text-[var(--success)]">
                              All detected required skills verified
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Eligible Queue: Quick-Apply Kit Controls */}
                    {activeTab === 'eligible' && linkedPacket && (
                      <Accordion
                        title="Quick-Apply Kit & Human-Confirmed Submission Tools"
                        subtitle={`${job.resumePdfFilename || 'Tailored ATS PDF'} · Cover Note, Screening Answers & ${
                          job.applicationEmail ? `Direct Email (${job.applicationEmail})` : 'Portal Copy Controls'
                        }`}
                      >
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleDownloadSnapshotPdf(
                                  job,
                                  linkedPacket.tailoredMarkdown
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>Download Tailored PDF</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                void copyText(
                                  `cover-${job.id}`,
                                  linkedPacket.coverLetter
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                            >
                              {copiedKey === `cover-${job.id}` ? (
                                <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {copiedKey === `cover-${job.id}`
                                  ? 'Copied Cover Note'
                                  : 'Copy Cover Note'}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                void copyText(
                                  `answers-${job.id}`,
                                  linkedPacket.promptChecklist
                                    .map((q) => `Q: ${q.prompt}\nA: ${q.answer}`)
                                    .join('\n\n')
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                            >
                              {copiedKey === `answers-${job.id}` ? (
                                <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {copiedKey === `answers-${job.id}`
                                  ? 'Copied Screening Answers'
                                  : 'Copy Screening Answers'}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                void copyText(
                                  `resume-${job.id}`,
                                  linkedPacket.tailoredPlainText
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                            >
                              {copiedKey === `resume-${job.id}` ? (
                                <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {copiedKey === `resume-${job.id}`
                                  ? 'Copied Plain Resume'
                                  : 'Copy Resume Text'}
                              </span>
                            </button>

                            {job.applicationEmail && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handlePrepareGmailDraft(job, linkedPacket)
                                }
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--success)]/35 bg-[var(--success-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--success)] hover:bg-[var(--success)] hover:text-white disabled:opacity-60"
                              >
                                <Paperclip className="h-3.5 w-3.5" />
                                <span>
                                  {job.gmailDraftUrl
                                    ? 'Re-Create Gmail Draft'
                                    : 'Prepare Gmail Draft'}
                                </span>
                              </button>
                            )}
                          </div>

                          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs">
                            <p className="font-semibold text-[var(--text-primary)]">
                              Cover Note Preview
                            </p>
                            <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-[var(--text-secondary)]">
                              {linkedPacket.coverLetter}
                            </p>
                          </div>

                          {linkedPacket.promptChecklist.length > 0 && (
                            <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs">
                              <p className="font-semibold text-[var(--text-primary)]">
                                Screening Answers
                              </p>
                              <div className="space-y-2">
                                {linkedPacket.promptChecklist.map((qa, qIdx) => (
                                  <div
                                    key={`${job.id}-qa-${qIdx}`}
                                    className="border-t border-[var(--border-subtle)] pt-2 first:border-t-0 first:pt-0"
                                  >
                                    <p className="font-medium text-[var(--text-primary)]">
                                      {qa.prompt}
                                    </p>
                                    <p className="mt-0.5 text-[var(--text-secondary)]">
                                      {qa.answer}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      </Accordion>
                    )}

                    {/* Applied Tab: Quick Stage Pills, Follow-Up Controls & Tailored Resume Snapshot */}
                    {activeTab === 'applied' && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs">
                          <span className="font-semibold text-[var(--text-primary)]">
                            Pipeline Stage
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(
                              [
                                { value: 'none', label: 'Applied' },
                                { value: 'follow_up_due', label: 'Follow-Up Due' },
                                { value: 'interviewing', label: 'Interview' },
                                { value: 'closed', label: 'Closed' },
                              ] as Array<{
                                value: RadarFollowUpStatus;
                                label: string;
                              }>
                            ).map((stage) => {
                              const currentStage =
                                job.followUpStatus && job.followUpStatus !== 'scheduled'
                                  ? job.followUpStatus
                                  : 'none';
                              const active = currentStage === stage.value;
                              return (
                                <button
                                  key={stage.value}
                                  type="button"
                                  disabled={isBusy}
                                  aria-pressed={active}
                                  onClick={() => {
                                    setFollowUpDrafts((prev) => ({
                                      ...prev,
                                      [job.id]: {
                                        ...followDraft,
                                        status: stage.value,
                                      },
                                    }));
                                    void handleUpdateBucket(
                                      job,
                                      {
                                        followUpStatus: stage.value,
                                      },
                                      `Updated "${job.title}" stage to ${stage.label}.`
                                    );
                                  }}
                                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                                    active
                                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                                      : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                                  }`}
                                >
                                  {stage.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 md:grid-cols-12">
                          <div className="space-y-1 md:col-span-3">
                            <label
                              htmlFor={`followup-status-${job.id}`}
                              className="block text-[11px] font-semibold text-[var(--text-muted)]"
                            >
                              Follow-Up Status
                            </label>
                            <select
                              id={`followup-status-${job.id}`}
                              value={followDraft.status}
                              onChange={(e) =>
                                setFollowUpDrafts((prev) => ({
                                  ...prev,
                                  [job.id]: {
                                    ...followDraft,
                                    status: e.target.value as RadarFollowUpStatus,
                                  },
                                }))
                              }
                              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                            >
                              {(
                                Object.keys(RADAR_FOLLOW_UP_LABELS) as RadarFollowUpStatus[]
                              ).map((st) => (
                                <option key={st} value={st}>
                                  {RADAR_FOLLOW_UP_LABELS[st]}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="space-y-1 md:col-span-3">
                            <label
                              htmlFor={`followup-date-${job.id}`}
                              className="block text-[11px] font-semibold text-[var(--text-muted)]"
                            >
                              Follow-Up Date
                            </label>
                            <input
                              id={`followup-date-${job.id}`}
                              type="date"
                              value={followDraft.date}
                              onChange={(e) =>
                                setFollowUpDrafts((prev) => ({
                                  ...prev,
                                  [job.id]: {
                                    ...followDraft,
                                    date: e.target.value,
                                  },
                                }))
                              }
                              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                            />
                          </div>

                          <div className="space-y-1 md:col-span-4">
                            <label
                              htmlFor={`followup-notes-${job.id}`}
                              className="block text-[11px] font-semibold text-[var(--text-muted)]"
                            >
                              Follow-Up Notes
                            </label>
                            <input
                              id={`followup-notes-${job.id}`}
                              type="text"
                              value={followDraft.notes}
                              onChange={(e) =>
                                setFollowUpDrafts((prev) => ({
                                  ...prev,
                                  [job.id]: {
                                    ...followDraft,
                                    notes: e.target.value,
                                  },
                                }))
                              }
                              placeholder="Recruiter reply, interview date, portal ID..."
                              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                            />
                          </div>

                          <div className="flex items-end md:col-span-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleUpdateBucket(
                                  job,
                                  {
                                    followUpStatus: followDraft.status,
                                    followUpDate: followDraft.date,
                                    followUpNotes: followDraft.notes,
                                  },
                                  `Updated follow-up tracking for ${job.company}.`
                                )
                              }
                              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] disabled:opacity-60"
                            >
                              Save Follow-Up
                            </button>
                          </div>
                        </div>

                        {resumeSnapshot && (
                          <Accordion
                            title="Tailored Resume Snapshot"
                            subtitle={
                              job.resumePdfFilename ||
                              'Exact ATS markdown snapshot used for this application'
                            }
                          >
                            <div className="space-y-2.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void copyText(`snap-${job.id}`, resumeSnapshot)
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                                >
                                  {copiedKey === `snap-${job.id}` ? (
                                    <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                  <span>
                                    {copiedKey === `snap-${job.id}`
                                      ? 'Copied Snapshot'
                                      : 'Copy Markdown'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleDownloadSnapshotPdf(job, resumeSnapshot)
                                  }
                                  className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                  <span>Download PDF</span>
                                </button>
                              </div>
                              <pre className="max-h-72 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-[var(--text-primary)]">
                                {resumeSnapshot}
                              </pre>
                            </div>
                          </Accordion>
                        )}
                      </div>
                    )}
                  </article>
                </Reveal>
              );
            })
          )}
        </motion.div>
      </AnimatePresence>
    </section>
  );
}

function EmptyTrackerState({
  activeTab,
  hasSearch,
  onClearSearch,
  onScanClick,
}: {
  activeTab: RadarDecisionBucket;
  hasSearch: boolean;
  onClearSearch: () => void;
  onScanClick?: () => void;
}) {
  if (hasSearch) {
    return (
      <div className="space-y-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] p-6 text-center">
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          No jobs match the active filter
        </p>
        <button
          type="button"
          onClick={onClearSearch}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary)] hover:border-[var(--accent-primary)]"
        >
          Reset Search &amp; Filters
        </button>
      </div>
    );
  }

  if (activeTab === 'applied') {
    return (
      <div className="space-y-1.5 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] p-6 text-center">
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          No Applications Recorded Yet
        </p>
        <p className="text-xs text-[var(--text-secondary)]">
          Review a tailored Gmail draft or external portal kit in{' '}
          <strong className="text-[var(--text-primary)]">Eligible Queue</strong>,
          submit manually, and click{' '}
          <strong className="text-[var(--text-primary)]">Mark Applied</strong> to log it here with your tailored resume snapshot.
        </p>
      </div>
    );
  }

  if (activeTab === 'filtered') {
    return (
      <div className="space-y-1.5 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] p-6 text-center">
        <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
          <Filter className="h-4 w-4" />
        </div>
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          No Filtered or Skipped Roles Logged
        </p>
        <p className="text-xs text-[var(--text-secondary)]">
          Roles scoring below your eligibility threshold, matching excluded keywords, or outside preferred work modes appear here with full audit reasons.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] p-6 text-center">
      <p className="text-sm font-semibold text-[var(--text-primary)]">
        Eligible Queue Is Empty
      </p>
      <p className="mx-auto max-w-md text-xs text-[var(--text-secondary)]">
        Save your Default Master Resume and click{' '}
        <strong className="text-[var(--text-primary)]">Scan Eligible Jobs</strong>{' '}
        to discover matching roles across Remotive, Arbeitnow, Himalayas, Greenhouse, Lever, Ashby, and queued postings.
      </p>
      {onScanClick && (
        <button
          type="button"
          onClick={onScanClick}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
        >
          <span>Scan Eligible Jobs Now</span>
        </button>
      )}
    </div>
  );
}
