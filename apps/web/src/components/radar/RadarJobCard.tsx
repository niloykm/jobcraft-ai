'use client';

import {
  buildResumeFilename,
  buildTransparentMatchBreakdown,
  detectEmploymentType,
  detectRequiredYearsExperience,
  detectSeniorityLevel,
  RADAR_FOLLOW_UP_LABELS,
  type ApplicationPacket,
  type CandidateProfile,
  type GmailConnectionStatus,
  type RadarFollowUpStatus,
  type RadarJobRecord,
  type UpdateRadarJobRequest,
} from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bookmark,
  Briefcase,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  FilePlus2,
  Loader2,
  Mail,
  MapPin,
  MessageSquarePlus,
  Paperclip,
  SkipForward,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { MatchBreakdownCard } from '@/components/MatchBreakdownCard';
import { Accordion } from '@/components/motion/Accordion';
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

interface RadarJobCardProps {
  job: RadarJobRecord;
  linkedPacket?: ApplicationPacket;
  profile: CandidateProfile | null;
  gmailStatus: GmailConnectionStatus | null;
  minThreshold: number;
  matchedFilters?: string[];
  highlighted?: boolean;
  onGenerateKit: (job: RadarJobRecord) => Promise<void>;
  onUpdateJob: (id: string, payload: UpdateRadarJobRequest) => Promise<void>;
  onNotice?: (message: string) => void;
  onError?: (error: unknown) => void;
}

function getScoreBadgeTone(score: number, threshold: number): string {
  if (score >= 80) {
    return 'border-[var(--success)]/30 bg-[var(--success-bg)] text-[var(--success)]';
  }
  if (score >= threshold) {
    return 'border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] text-[var(--accent-primary)]';
  }
  return 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]';
}

export function RadarJobCard({
  job,
  linkedPacket,
  profile,
  gmailStatus,
  minThreshold,
  matchedFilters,
  highlighted = false,
  onGenerateKit,
  onUpdateJob,
  onNotice,
  onError,
}: RadarJobCardProps) {
  const router = useRouter();
  const [detailsOpen, setDetailsOpen] = useState(
    highlighted || job.bucket === 'applied'
  );
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [followDraft, setFollowDraft] = useState<{
    status: RadarFollowUpStatus;
    date: string;
    notes: string;
  }>({
    status: job.followUpStatus ?? 'none',
    date: job.followUpDate ?? '',
    notes: job.followUpNotes ?? '',
  });

  const safeJobHref = safeHttpHref(job.applicationLink || job.sourceUrl);
  const safeGmailDraftHref = safeHttpHref(job.gmailDraftUrl);
  const resumeSnapshot =
    job.resumeSnapshotMarkdown || linkedPacket?.tailoredMarkdown || '';

  const inferredEmpType =
    job.employmentType ?? detectEmploymentType(job.title, job.rawText);
  const empTypeLabel = formatEmploymentTypeLabel(inferredEmpType);
  const inferredSeniority =
    job.seniority ?? detectSeniorityLevel(job.title, job.rawText);
  const seniorityLabel = formatSeniorityLabel(inferredSeniority);
  const reqYears =
    job.requiredYearsExperience ?? detectRequiredYearsExperience(job.rawText);

  const matchBreakdown = useMemo(
    () =>
      buildTransparentMatchBreakdown({
        profile,
        jobTitle: job.title,
        company: job.company,
        location: job.location,
        workMode: job.workMode,
        employmentType: inferredEmpType,
        seniority: inferredSeniority,
        requiredYearsExperience: reqYears,
        rawText: job.rawText,
        matchedFilters,
        ats: {
          fitScore: job.score.eligibilityScore,
          atsReadinessScore: job.score.atsReadinessScore,
          matchedSkills: job.score.matchedSkills,
          adjacentSkills: job.score.adjacentSkills,
          missingRequiredSkills: job.score.missingRequiredSkills,
          missingNiceToHaveSkills: job.score.missingNiceToHaveSkills,
          formattingNotes: [],
        },
      }),
    [
      profile,
      job.title,
      job.company,
      job.location,
      job.workMode,
      inferredEmpType,
      inferredSeniority,
      reqYears,
      job.rawText,
      matchedFilters,
      job.score,
    ]
  );

  async function copyText(key: string, text: string) {
    setLocalError(null);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedKey(key);
        setTimeout(() => setCopiedKey(null), 1800);
      }
    } catch {
      setLocalError('Clipboard write was blocked by your browser.');
    }
  }

  async function handleCreatePacket() {
    setBusy(true);
    setLocalError(null);
    try {
      await onGenerateKit(job);
      onNotice?.(`Created tailored ATS packet for ${job.title} at ${job.company}.`);
    } catch (err) {
      if (onError) {
        onError(err);
      } else {
        setLocalError(
          err instanceof Error ? err.message : 'Unable to create packet.'
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdate(payload: UpdateRadarJobRequest, noticeText: string) {
    setBusy(true);
    setLocalError(null);
    try {
      await onUpdateJob(job.id, payload);
      onNotice?.(noticeText);
    } catch (err) {
      if (onError) {
        onError(err);
      } else {
        setLocalError(
          err instanceof Error ? err.message : 'Unable to update role.'
        );
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadPdf(markdown: string) {
    setBusy(true);
    setLocalError(null);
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
      setLocalError(
        err instanceof Error ? err.message : 'Unable to export ATS PDF.'
      );
    } finally {
      setBusy(false);
    }
  }

  async function handlePrepareGmailDraft(packet: ApplicationPacket) {
    setBusy(true);
    setLocalError(null);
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
        await onUpdateJob(job.id, { actionStatus: 'gmail_draft_ready' });
        onNotice?.(
          `Saved Gmail Draft with "${filename}" attached. Review and send manually.`
        );
        window.open(res.gmailDraftUrl, '_blank', 'noopener,noreferrer');
      } else {
        downloadPdfBytes(filename, pdfBytes);
        await copyText(
          `email-draft-${job.id}`,
          `${packet.emailSubject}\n\n${packet.emailBody}`
        );
        const composeUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
          to
        )}&su=${encodeURIComponent(packet.emailSubject)}&body=${encodeURIComponent(
          packet.emailBody
        )}`;
        window.open(composeUrl, '_blank', 'noopener,noreferrer');
        onNotice?.(
          `Downloaded "${filename}" and opened Gmail compose for manual review.`
        );
      }
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Unable to prepare Gmail draft.'
      );
    } finally {
      setBusy(false);
    }
  }

  const topMatched = job.score.matchedSkills.slice(0, 6);
  const extraMatched = Math.max(0, job.score.matchedSkills.length - topMatched.length);
  const topMissing = job.score.missingRequiredSkills.slice(0, 5);
  const extraMissing = Math.max(
    0,
    job.score.missingRequiredSkills.length - topMissing.length
  );

  return (
    <article
      className={`min-w-0 space-y-4 overflow-hidden rounded-xl border p-4 shadow-xs transition-colors sm:p-5 ${
        highlighted
          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]/35'
          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
      }`}
    >
      {/* Top Row: Role + Metadata + Fit Score */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-words text-base font-bold tracking-tight text-[var(--text-primary)] sm:text-lg [overflow-wrap:anywhere]">
              {job.title}
            </h3>
            {job.isNewInLastScan && job.bucket === 'eligible' && (
              <span className="rounded-md border border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent-primary)]">
                New
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <span className="break-words">{job.company}</span>
            </span>

            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <span className="break-words">{job.location}</span>
            </span>

            <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--text-primary)]">
              {formatWorkModeLabel(job.workMode)}
            </span>

            {empTypeLabel && (
              <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                <Briefcase className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                <span>{empTypeLabel}</span>
              </span>
            )}

            {job.salary && (
              <span className="tabular-nums font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                {job.salary}
              </span>
            )}

            <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
              {job.sourceLabel}
            </span>

            {job.appliedAt && job.bucket === 'applied' && (
              <span className="tabular-nums inline-flex items-center gap-1 font-mono text-[11px] text-[var(--success)]">
                <Calendar className="h-3 w-3 shrink-0" />
                <span>Applied {formatShortTimestamp(job.appliedAt)}</span>
              </span>
            )}
          </div>
        </div>

        {/* Right: Fit Score & ATS */}
        <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-end sm:gap-1">
          <span
            className={`tabular-nums inline-flex items-center rounded-lg border px-3 py-1 font-mono text-xs font-bold sm:text-sm ${getScoreBadgeTone(
              job.score.eligibilityScore,
              minThreshold
            )}`}
          >
            {job.score.eligibilityScore}% Fit
          </span>
          <span className="tabular-nums font-mono text-[11px] text-[var(--text-muted)]">
            ATS {job.score.atsReadinessScore}%
          </span>
        </div>
      </div>

      {/* Filter rationale banner if filtered */}
      {job.bucket === 'filtered' && job.score.filterReasons.length > 0 && (
        <div className="rounded-lg border border-[var(--warning)]/25 bg-[var(--warning-bg)] px-3 py-2 text-xs text-[var(--warning)]">
          {job.score.filterReasons[0]}
        </div>
      )}

      {/* Matched vs Missing Skills Row */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
          <span className="tabular-nums mr-1 font-mono text-[11px] font-semibold text-[var(--success)]">
            Matched ({job.score.matchedSkills.length})
          </span>
          {topMatched.length > 0 ? (
            <>
              {topMatched.map((skill) => (
                <span
                  key={skill}
                  className="rounded bg-[var(--success-bg)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--success)]"
                >
                  {skill}
                </span>
              ))}
              {extraMatched > 0 && (
                <span className="tabular-nums font-mono text-[11px] text-[var(--text-muted)]">
                  +{extraMatched}
                </span>
              )}
            </>
          ) : (
            <span className="text-xs text-[var(--text-muted)]">
              No direct skill matches yet
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
          <span className="tabular-nums mr-1 font-mono text-[11px] font-semibold text-[var(--text-secondary)]">
            Missing ({job.score.missingRequiredSkills.length})
          </span>
          {topMissing.length > 0 ? (
            <>
              {topMissing.map((skill) => (
                <span
                  key={skill}
                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]"
                >
                  {skill}
                </span>
              ))}
              {extraMissing > 0 && (
                <span className="tabular-nums font-mono text-[11px] text-[var(--text-muted)]">
                  +{extraMissing}
                </span>
              )}
            </>
          ) : (
            <span className="text-xs text-[var(--success)]">
              All core skills matched
            </span>
          )}
        </div>
      </div>

      {localError && (
        <div
          role="alert"
          className="rounded-lg border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger)]"
        >
          {localError}
        </div>
      )}

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
        <div className="flex flex-wrap items-center gap-2">
          {!linkedPacket ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreatePacket()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FilePlus2 className="h-3.5 w-3.5" />
              )}
              <span>Create Packet</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                saveActivePacketId(linkedPacket.id);
                router.push('/packets');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white"
            >
              <FileCheck2 className="h-3.5 w-3.5" />
              <span>Open Packet</span>
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            aria-pressed={Boolean(job.saved)}
            onClick={() =>
              void handleUpdate(
                { saved: !job.saved },
                job.saved
                  ? `Removed "${job.title}" from Saved.`
                  : `Saved "${job.title}" at ${job.company}.`
              )
            }
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium disabled:opacity-60 ${
              job.saved
                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
            }`}
          >
            <Bookmark
              className={`h-3.5 w-3.5 ${job.saved ? 'fill-current' : ''}`}
            />
            <span>{job.saved ? 'Saved' : 'Save'}</span>
          </button>

          {safeJobHref && (
            <a
              href={safeJobHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
            >
              <span>Open Job</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}

          {safeGmailDraftHref && (
            <a
              href={safeGmailDraftHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--success)]/30 bg-[var(--success-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--success)] hover:bg-[var(--success)] hover:text-white"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Gmail Draft</span>
            </a>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {job.bucket !== 'applied' && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void handleUpdate(
                  {
                    bucket: 'applied',
                    actionStatus: 'applied',
                    appliedAt: new Date().toISOString(),
                    followUpStatus: 'none',
                  },
                  `Marked "${job.title}" as Applied.`
                )
              }
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--success)]/40 hover:text-[var(--success)] disabled:opacity-60"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Mark Applied</span>
            </button>
          )}

          <button
            type="button"
            aria-expanded={detailsOpen}
            onClick={() => setDetailsOpen((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <span>Details</span>
            <motion.span
              animate={{ rotate: detailsOpen ? 180 : 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="inline-flex"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </motion.span>
          </button>
        </div>
      </div>

      {/* Expandable Details & Tools */}
      <AnimatePresence initial={false}>
        {detailsOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            style={{ overflow: 'hidden' }}
          >
            <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3">
              {/* Metadata pills (seniority, required years, publish date) */}
              {(seniorityLabel || reqYears !== undefined || job.publishedAt) && (
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                  {seniorityLabel && <span>Seniority: {seniorityLabel}</span>}
                  {reqYears !== undefined && (
                    <span className="tabular-nums">Experience: {reqYears}+ yrs</span>
                  )}
                  {job.publishedAt && (
                    <span className="tabular-nums">
                      Posted: {formatShortTimestamp(job.publishedAt)}
                    </span>
                  )}
                </div>
              )}

              <MatchBreakdownCard
                breakdown={matchBreakdown}
                fitScore={job.score.eligibilityScore}
                compact
              />

              {linkedPacket && (
                <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void handleDownloadPdf(linkedPacket.tailoredMarkdown)
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download PDF</span>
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
                          ? 'Copied Q&A'
                          : 'Copy Screening Q&A'}
                      </span>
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

                    {job.applicationEmail && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handlePrepareGmailDraft(linkedPacket)}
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
                </div>
              )}

              {job.bucket === 'applied' && (
                <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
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
                            disabled={busy}
                            aria-pressed={active}
                            onClick={() => {
                              setFollowDraft((prev) => ({
                                ...prev,
                                status: stage.value,
                              }));
                              void handleUpdate(
                                { followUpStatus: stage.value },
                                `Updated "${job.title}" stage to ${stage.label}.`
                              );
                            }}
                            className={`rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                              active
                                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                            }`}
                          >
                            {stage.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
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
                          setFollowDraft((prev) => ({
                            ...prev,
                            status: e.target.value as RadarFollowUpStatus,
                          }))
                        }
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                      >
                        {(
                          Object.keys(
                            RADAR_FOLLOW_UP_LABELS
                          ) as RadarFollowUpStatus[]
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
                          setFollowDraft((prev) => ({
                            ...prev,
                            date: e.target.value,
                          }))
                        }
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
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
                          setFollowDraft((prev) => ({
                            ...prev,
                            notes: e.target.value,
                          }))
                        }
                        placeholder="Recruiter contact, interview date..."
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                      />
                    </div>

                    <div className="flex items-end md:col-span-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleUpdate(
                            {
                              followUpStatus: followDraft.status,
                              followUpDate: followDraft.date,
                              followUpNotes: followDraft.notes,
                            },
                            `Saved follow-up notes for ${job.company}.`
                          )
                        }
                        className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] disabled:opacity-60"
                      >
                        Save Note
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
                                ? 'Copied Markdown'
                                : 'Copy Markdown'}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDownloadPdf(resumeSnapshot)}
                            className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Download PDF</span>
                          </button>
                        </div>
                        <pre className="max-h-64 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-[var(--text-primary)]">
                          {resumeSnapshot}
                        </pre>
                      </div>
                    </Accordion>
                  )}
                </div>
              )}

              {job.bucket === 'eligible' && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleUpdate(
                        {
                          bucket: 'filtered',
                          actionStatus: 'filtered_out',
                        },
                        `Moved "${job.title}" to Filtered log.`
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-60"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    <span>Skip Role</span>
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}
