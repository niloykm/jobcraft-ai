'use client';

import type { ApplicationPacket, ParsedJobPost } from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  Briefcase,
  Building2,
  Check,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileArchive,
  FilePlus2,
  FolderGit2,
  Loader2,
  Mail,
  MapPin,
  RotateCcw,
  Save,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { EntitlementNotice } from '@/components/EntitlementNotice';
import { Accordion } from '@/components/motion/Accordion';
import { SegmentedTabs } from '@/components/motion/SegmentedTabs';
import {
  createGmailDraft,
  deleteApplication,
  downloadTextFile,
  fetchApplications,
  fetchHealth,
  fetchJobs,
  generateApplication,
  readActivePacketId,
  saveActivePacketId,
  updateApplication,
} from '@/lib/api';
import {
  formatShortTimestamp,
  formatWorkModeLabel,
  safeHttpHref,
} from '@/lib/brand';
import { isEntitlementError, type EntitlementError } from '@/lib/entitlements';
import { downloadAtsResumePdf } from '@/lib/pdf';

type KitTab = 'resume' | 'pitch' | 'email' | 'checklist';
type ResumeFormat = 'markdown' | 'text' | 'latex';

function slugifyCompany(company: string): string {
  return (
    company
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'application'
  );
}

function buildFullPacketBundle(
  packet: ApplicationPacket,
  drafts: {
    markdown: string;
    coverLetter: string;
    shortPitch: string;
    emailRecipient: string;
    emailSubject: string;
    emailBody: string;
  }
): string {
  const lines: string[] = [
    `# Application Packet: ${packet.jobTitle} — ${packet.company}`,
    '',
    `- **Location:** ${packet.location}`,
    `- **Work Mode:** ${formatWorkModeLabel(packet.workMode)}`,
    `- **Updated:** ${packet.updatedAt}`,
    `- **Role Fit Score:** ${packet.ats.fitScore}%`,
    `- **ATS Readiness:** ${packet.ats.atsReadinessScore}%`,
    packet.sourceUrl ? `- **Source URL:** ${packet.sourceUrl}` : '',
    '',
    '## ATS Match Breakdown',
    `- **Matched Skills (${packet.ats.matchedSkills.length}):** ${
      packet.ats.matchedSkills.join(', ') || 'None'
    }`,
    `- **Adjacent Skills (${packet.ats.adjacentSkills.length}):** ${
      packet.ats.adjacentSkills.join(', ') || 'None'
    }`,
    `- **Missing Required Skills (${packet.ats.missingRequiredSkills.length}):** ${
      packet.ats.missingRequiredSkills.join(', ') || 'None'
    }`,
    `- **Missing Nice-to-Have Skills (${packet.ats.missingNiceToHaveSkills.length}):** ${
      packet.ats.missingNiceToHaveSkills.join(', ') || 'None'
    }`,
    '',
    '---',
    '',
    '## Tailored ATS Resume (Markdown)',
    '',
    drafts.markdown.trim(),
    '',
    '---',
    '',
    '## Portal Cover Letter',
    '',
    drafts.coverLetter.trim(),
    '',
    '## Recruiter / DM Pitch',
    '',
    drafts.shortPitch.trim(),
    '',
    '## Application Email Draft',
    '',
    drafts.emailRecipient ? `**To:** ${drafts.emailRecipient}` : '',
    `**Subject:** ${drafts.emailSubject.trim()}`,
    '',
    drafts.emailBody.trim(),
    '',
  ];

  if (packet.promptChecklist.length > 0) {
    lines.push('---', '', '## Prompt Checklist', '');
    for (const item of packet.promptChecklist) {
      lines.push(`### ${item.prompt}`, '', item.answer, '');
    }
  }

  return (
    lines.filter((line, idx, arr) => line !== '' || arr[idx - 1] !== '').join('\n') +
    '\n'
  );
}

export default function ApplicationPacketsPage() {
  const [packets, setPackets] = useState<ApplicationPacket[]>([]);
  const [jobs, setJobs] = useState<ParsedJobPost[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [generatingJobId, setGeneratingJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [entitlementError, setEntitlementError] = useState<EntitlementError | null>(
    null
  );
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const [kitTab, setKitTab] = useState<KitTab>('resume');
  const [resumeFormat, setResumeFormat] = useState<ResumeFormat>('markdown');
  const [editingMarkdown, setEditingMarkdown] = useState(false);

  const [draftMarkdown, setDraftMarkdown] = useState('');
  const [draftCoverLetter, setDraftCoverLetter] = useState('');
  const [draftShortPitch, setDraftShortPitch] = useState('');
  const [draftEmailRecipient, setDraftEmailRecipient] = useState('');
  const [draftEmailSubject, setDraftEmailSubject] = useState('');
  const [draftEmailBody, setDraftEmailBody] = useState('');

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [gmailConfigured, setGmailConfigured] = useState(false);
  const [savingGmailDraft, setSavingGmailDraft] = useState(false);
  const [gmailDraftLink, setGmailDraftLink] = useState<string | null>(null);

  const activePacket = packets.find((p) => p.id === selectedId) ?? packets[0] ?? null;

  useEffect(() => {
    let active = true;
    Promise.allSettled([fetchApplications(), fetchJobs(), fetchHealth()])
      .then(([appsRes, jobsRes, healthRes]) => {
        if (!active) return;
        if (appsRes.status === 'fulfilled') {
          setPackets(appsRes.value);
          const pendingId = readActivePacketId();
          const match = appsRes.value.find((p) => p.id === pendingId);
          setSelectedId(match?.id ?? appsRes.value[0]?.id ?? null);
        }
        if (jobsRes.status === 'fulfilled') setJobs(jobsRes.value);
        if (healthRes.status === 'fulfilled') {
          setGmailConfigured(Boolean(healthRes.value.gmailConfigured));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!activePacket) return;
    setDraftMarkdown(activePacket.tailoredMarkdown);
    setDraftCoverLetter(activePacket.coverLetter);
    setDraftShortPitch(activePacket.shortPitch);
    setDraftEmailRecipient(activePacket.applicationEmail || '');
    setDraftEmailSubject(activePacket.emailSubject);
    setDraftEmailBody(activePacket.emailBody);
    setEditingMarkdown(false);
    setGmailDraftLink(null);
    setConfirmDeleteId(null);
  }, [activePacket]);

  const filteredPackets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return packets;
    return packets.filter(
      (pkt) =>
        pkt.jobTitle.toLowerCase().includes(q) ||
        pkt.company.toLowerCase().includes(q) ||
        pkt.location.toLowerCase().includes(q)
    );
  }, [packets, searchQuery]);

  const jobsWithoutPacket = useMemo(() => {
    const packetJobIds = new Set(packets.map((p) => p.jobId));
    return jobs.filter((job) => Boolean(job.rawText) && !packetJobIds.has(job.id));
  }, [jobs, packets]);

  const hasUnsavedChanges = Boolean(
    activePacket &&
      (draftMarkdown !== activePacket.tailoredMarkdown ||
        draftCoverLetter !== activePacket.coverLetter ||
        draftShortPitch !== activePacket.shortPitch ||
        draftEmailRecipient.trim() !== (activePacket.applicationEmail || '') ||
        draftEmailSubject !== activePacket.emailSubject ||
        draftEmailBody !== activePacket.emailBody)
  );

  function handleDiscardEdits() {
    if (!activePacket) return;
    setDraftMarkdown(activePacket.tailoredMarkdown);
    setDraftCoverLetter(activePacket.coverLetter);
    setDraftShortPitch(activePacket.shortPitch);
    setDraftEmailRecipient(activePacket.applicationEmail || '');
    setDraftEmailSubject(activePacket.emailSubject);
    setDraftEmailBody(activePacket.emailBody);
    setEditingMarkdown(false);
    setSaveNotice(null);
  }

  async function handleSaveEdits() {
    if (!activePacket) return;
    setSaving(true);
    setError(null);
    setEntitlementError(null);
    setSaveNotice(null);
    try {
      const updated = await updateApplication(activePacket.id, {
        applicationEmail: draftEmailRecipient.trim(),
        tailoredMarkdown: draftMarkdown,
        coverLetter: draftCoverLetter,
        shortPitch: draftShortPitch,
        emailSubject: draftEmailSubject,
        emailBody: draftEmailBody,
      });
      setPackets((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setEditingMarkdown(false);
      setSaveNotice('Saved packet edits.');
      setTimeout(() => setSaveNotice(null), 2400);
    } catch (err) {
      if (isEntitlementError(err)) {
        setEntitlementError(err);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to save edits.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePacket(id: string) {
    setError(null);
    try {
      await deleteApplication(id);
      setPackets((prev) => {
        const next = prev.filter((item) => item.id !== id);
        if (selectedId === id) {
          const nextId = next[0]?.id ?? null;
          setSelectedId(nextId);
          if (nextId) saveActivePacketId(nextId);
        }
        return next;
      });
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete packet.');
    }
  }

  async function handleQuickGenerate(job: ParsedJobPost) {
    setGeneratingJobId(job.id);
    setError(null);
    setEntitlementError(null);
    try {
      const packet = await generateApplication({ jobId: job.id, job });
      setPackets((prev) => [packet, ...prev.filter((p) => p.id !== packet.id)]);
      setSelectedId(packet.id);
      saveActivePacketId(packet.id);
    } catch (err) {
      if (isEntitlementError(err)) {
        setEntitlementError(err);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Load your Candidate profile before generating a packet.'
        );
      }
    } finally {
      setGeneratingJobId(null);
    }
  }

  async function handleDownloadPdf() {
    if (!activePacket) return;
    setExportingPdf(true);
    setError(null);
    try {
      await downloadAtsResumePdf(
        `${slugifyCompany(activePacket.company)}-resume.pdf`,
        draftMarkdown
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to export ATS PDF.'
      );
    } finally {
      setExportingPdf(false);
    }
  }

  async function copyValue(key: string, value: string) {
    setError(null);
    try {
      let copied = false;
      if (navigator.clipboard?.writeText) {
        try {
          await Promise.race([
            navigator.clipboard.writeText(value),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('Clipboard timeout')), 400)
            ),
          ]);
          copied = true;
        } catch {
          copied = false;
        }
      }
      if (!copied) {
        const area = document.createElement('textarea');
        area.value = value;
        area.setAttribute('readonly', 'true');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        copied = document.execCommand('copy');
        area.remove();
      }
      if (!copied) throw new Error('Clipboard write denied');
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setError(
        'Clipboard access was blocked by the browser. Select the text manually or use the download button.'
      );
    }
  }

  const activeResumeText = activePacket
    ? resumeFormat === 'markdown'
      ? draftMarkdown
      : resumeFormat === 'text'
        ? activePacket.tailoredPlainText
        : activePacket.tailoredLatex
    : '';

  const activeExt =
    resumeFormat === 'markdown' ? 'md' : resumeFormat === 'text' ? 'txt' : 'tex';

  const safeSourceHref = safeHttpHref(
    activePacket?.sourceUrl || activePacket?.applicationLink
  );

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl space-y-1.5">
          <p className="font-mono text-xs font-medium uppercase tracking-wider text-[var(--accent-primary)]">
            Step 3 · ATS Alignment &amp; Application Packet
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            ATS Alignment &amp; Application Packets
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Audit keyword alignment, refine your single-column ATS resume, and copy or export your tailored cover letter, outreach pitch, email draft, and prompt responses.
          </p>
        </div>

        <Link
          href="/"
          className="inline-flex shrink-0 items-center justify-center gap-1.5 self-start rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
        >
          <span>New Job Intake</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </section>

      {entitlementError && <EntitlementNotice error={entitlementError} />}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[var(--danger)]/25 bg-[var(--danger-bg)] p-4 text-sm text-[var(--danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {saveNotice && (
        <div className="flex items-center gap-2 rounded-xl border border-[var(--success)]/25 bg-[var(--success-bg)] p-3 text-xs font-medium text-[var(--success)]">
          <Check className="h-4 w-4" />
          <span>{saveNotice}</span>
        </div>
      )}

      {loading ? (
        <div
          aria-label="Loading saved application packets"
          className="grid grid-cols-1 gap-6 lg:grid-cols-12"
        >
          <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 lg:col-span-4">
            <div className="h-4 w-32 animate-pulse rounded bg-[var(--bg-subtle)]" />
            <div className="h-9 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
            <div className="h-20 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
            <div className="h-20 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
          </div>
          <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 lg:col-span-8">
            <div className="h-6 w-2/3 animate-pulse rounded bg-[var(--bg-subtle)]" />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="h-16 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
              <div className="h-16 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
              <div className="h-16 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
              <div className="h-16 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
            </div>
            <div className="h-64 animate-pulse rounded-lg bg-[var(--bg-subtle)]" />
          </div>
        </div>
      ) : !activePacket ? (
        <div className="space-y-5 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-8">
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              No Application Packets Generated Yet
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Add your candidate profile on Candidate Grounding, parse a job post on Job Intake, and generate an application-ready packet.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <Link
                href="/candidate"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
              >
                <FolderGit2 className="h-3.5 w-3.5" />
                <span>Candidate Grounding</span>
              </Link>
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
              >
                <Briefcase className="h-3.5 w-3.5" />
                <span>Job Intake</span>
              </Link>
            </div>
          </div>

          {jobs.length > 0 && (
            <div className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Generate from Parsed Job Intake
              </p>
              <div className="flex flex-wrap gap-2">
                {jobs.slice(0, 4).map((job) => (
                  <button
                    key={job.id}
                    type="button"
                    disabled={generatingJobId === job.id}
                    onClick={() => void handleQuickGenerate(job)}
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
                  >
                    {generatingJobId === job.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FilePlus2 className="h-3.5 w-3.5" />
                    )}
                    <span>
                      Generate for {job.title} ({job.company})
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <aside className="space-y-4 lg:col-span-4">
            <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="tabular-nums text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Saved Packets ({packets.length})
                </p>
                {searchQuery && (
                  <span className="tabular-nums font-mono text-[11px] text-[var(--text-muted)]">
                    {filteredPackets.length} shown
                  </span>
                )}
              </div>

              {packets.length > 1 && (
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter by role, company, location..."
                    aria-label="Filter saved packets"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-1.5 pr-8 pl-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear packet filter"
                      className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}

              {filteredPackets.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] p-4 text-center text-xs text-[var(--text-muted)]">
                  No packets match &ldquo;{searchQuery}&rdquo;.
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredPackets.map((pkt) => {
                    const selected = pkt.id === activePacket.id;
                    const confirming = confirmDeleteId === pkt.id;
                    return (
                      <div
                        key={pkt.id}
                        className={`rounded-lg border p-3 transition-colors ${
                          selected
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedId(pkt.id);
                              saveActivePacketId(pkt.id);
                            }}
                            className="min-w-0 flex-1 text-left"
                          >
                            <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                              {pkt.jobTitle}
                            </p>
                            <p className="truncate text-xs text-[var(--text-secondary)]">
                              {pkt.company}
                            </p>
                            <p className="tabular-nums mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                              Fit {pkt.ats.fitScore}% · ATS {pkt.ats.atsReadinessScore}%
                            </p>
                          </button>

                          {!confirming && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(pkt.id)}
                              aria-label={`Delete packet for ${pkt.jobTitle}`}
                              className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>

                        {confirming && (
                          <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2">
                            <span className="text-[11px] font-medium text-[var(--danger)]">
                              Delete this packet?
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleDeletePacket(pkt.id)}
                                className="rounded bg-[var(--danger)] px-2 py-0.5 text-[11px] font-semibold text-white"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {jobsWithoutPacket.length > 0 && (
              <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Ready to Generate
                </p>
                <div className="space-y-2">
                  {jobsWithoutPacket.slice(0, 3).map((job) => (
                    <button
                      key={job.id}
                      type="button"
                      disabled={generatingJobId === job.id}
                      onClick={() => void handleQuickGenerate(job)}
                      className="flex w-full items-center justify-between gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-left hover:border-[var(--accent-primary)] disabled:opacity-60"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">
                          {job.title}
                        </span>
                        <span className="block truncate text-[11px] text-[var(--text-muted)]">
                          {job.company}
                        </span>
                      </span>
                      {generatingJobId === job.id ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent-primary)]" />
                      ) : (
                        <FilePlus2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </aside>

          <AnimatePresence mode="wait">
            <motion.div
              key={activePacket.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="min-w-0 space-y-5 lg:col-span-8"
            >
              <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-xs">
                <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
                      {activePacket.jobTitle}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
                        <Building2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        {activePacket.company}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        {activePacket.location}
                      </span>
                      <span className="text-[var(--text-muted)]">
                        Updated{' '}
                        <span className="tabular-nums font-mono">
                          {formatShortTimestamp(activePacket.updatedAt)}
                        </span>
                      </span>
                      {safeSourceHref && (
                        <a
                          href={safeSourceHref}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)] hover:underline"
                        >
                          <span>Job Link</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <span className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-1 font-mono text-xs text-[var(--text-secondary)]">
                      {activePacket.generationMode === 'gemini'
                        ? `AI Tailored (${activePacket.modelUsed || 'Pro'})`
                        : 'Grounded Standard'}
                    </span>

                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `${slugifyCompany(activePacket.company)}-packet.md`,
                          buildFullPacketBundle(activePacket, {
                            markdown: draftMarkdown,
                            coverLetter: draftCoverLetter,
                            shortPitch: draftShortPitch,
                            emailRecipient: draftEmailRecipient.trim(),
                            emailSubject: draftEmailSubject,
                            emailBody: draftEmailBody,
                          })
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                    >
                      <FileArchive className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                      <span>Export Full Packet (.md)</span>
                    </button>
                  </div>
                </div>

                {hasUnsavedChanges && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--warning)]/35 bg-[var(--warning-bg)] px-3 py-2 text-xs text-[var(--warning)]">
                    <span className="font-medium">
                      You have unsaved edits in this application packet.
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={handleDiscardEdits}
                        className="inline-flex items-center gap-1 rounded border border-[var(--warning)]/30 bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Discard</span>
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleSaveEdits()}
                        className="inline-flex items-center gap-1 rounded bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
                      >
                        <Save className="h-3 w-3" />
                        <span>{saving ? 'Saving...' : 'Save Changes'}</span>
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <MetricBox label="Role Fit" value={`${activePacket.ats.fitScore}%`} />
                  <MetricBox
                    label="ATS Readiness"
                    value={`${activePacket.ats.atsReadinessScore}%`}
                    accent
                  />
                  <MetricBox
                    label="Matched Skills"
                    value={String(activePacket.ats.matchedSkills.length)}
                  />
                  <MetricBox
                    label="Required Gaps"
                    value={String(activePacket.ats.missingRequiredSkills.length)}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <SkillList
                    title="Matched"
                    items={activePacket.ats.matchedSkills}
                    tone="success"
                  />
                  <SkillList
                    title="Adjacent"
                    items={activePacket.ats.adjacentSkills}
                    tone="warning"
                  />
                  <SkillList
                    title="Missing (Excluded)"
                    items={activePacket.ats.missingRequiredSkills}
                    tone="neutral"
                  />
                </div>

                <Accordion title="ATS Formatting & Grounding Audit">
                  <div className="space-y-3">
                    <ul className="list-disc space-y-1 pl-4 text-xs text-[var(--text-secondary)]">
                      {[
                        ...activePacket.ats.formattingNotes,
                        ...activePacket.groundingNotes,
                      ].map((note, idx) => (
                        <li key={`audit-${idx}`}>{note}</li>
                      ))}
                    </ul>
                    {activePacket.ats.missingNiceToHaveSkills.length > 0 && (
                      <div className="border-t border-[var(--border-subtle)] pt-2">
                        <p className="tabular-nums mb-1 text-xs font-medium text-[var(--text-muted)]">
                          Optional Skill Gaps (
                          {activePacket.ats.missingNiceToHaveSkills.length}):{' '}
                          <span className="font-mono">
                            {activePacket.ats.missingNiceToHaveSkills.join(', ')}
                          </span>
                        </p>
                      </div>
                    )}
                  </div>
                </Accordion>
              </div>

              <SegmentedTabs
                layoutId="packet-output-tabs"
                ariaLabel="Application packet sections"
                value={kitTab}
                onChange={setKitTab}
                options={[
                  { value: 'resume', label: 'ATS Resume' },
                  { value: 'pitch', label: 'Cover Letter & DM' },
                  { value: 'email', label: 'Email Draft' },
                  {
                    value: 'checklist',
                    label: 'Prompt Checklist',
                    count: activePacket.promptChecklist.length,
                  },
                ]}
              />

              <AnimatePresence mode="wait">
                <motion.div
                  key={kitTab}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-xs"
                >
                  {kitTab === 'resume' && (
                    <div className="space-y-4">
                      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                        <SegmentedTabs
                          layoutId="packet-resume-format-tabs"
                          ariaLabel="Resume export format"
                          value={resumeFormat}
                          onChange={(fmt) => {
                            setResumeFormat(fmt);
                            if (fmt !== 'markdown') setEditingMarkdown(false);
                          }}
                          options={[
                            { value: 'markdown', label: 'Markdown' },
                            { value: 'text', label: 'Plain Text' },
                            { value: 'latex', label: 'LaTeX' },
                          ]}
                        />

                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          {resumeFormat === 'markdown' && (
                            <button
                              type="button"
                              onClick={() => {
                                if (editingMarkdown) {
                                  void handleSaveEdits();
                                } else {
                                  setEditingMarkdown(true);
                                }
                              }}
                              disabled={saving}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                            >
                              {editingMarkdown ? (
                                <>
                                  <Save className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                                  <span>{saving ? 'Saving...' : 'Save Markdown'}</span>
                                </>
                              ) : (
                                <>
                                  <Edit3 className="h-3.5 w-3.5" />
                                  <span>Edit</span>
                                </>
                              )}
                            </button>
                          )}

                          {editingMarkdown && resumeFormat === 'markdown' && (
                            <button
                              type="button"
                              onClick={() => {
                                setDraftMarkdown(activePacket.tailoredMarkdown);
                                setEditingMarkdown(false);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            >
                              Cancel
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => void copyValue('resume', activeResumeText)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                          >
                            {copiedKey === 'resume' ? (
                              <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>{copiedKey === 'resume' ? 'Copied' : 'Copy'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              downloadTextFile(
                                `${slugifyCompany(activePacket.company)}-resume.${activeExt}`,
                                activeResumeText
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>.{activeExt}</span>
                          </button>

                          <button
                            type="button"
                            disabled={exportingPdf}
                            onClick={() => void handleDownloadPdf()}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
                          >
                            {exportingPdf ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Download className="h-3.5 w-3.5" />
                            )}
                            <span>{exportingPdf ? 'Exporting...' : 'Download .pdf'}</span>
                          </button>
                        </div>
                      </div>

                      <AnimatePresence mode="wait">
                        <motion.div
                          key={resumeFormat}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        >
                          {editingMarkdown && resumeFormat === 'markdown' ? (
                            <textarea
                              rows={18}
                              value={draftMarkdown}
                              onChange={(e) => setDraftMarkdown(e.target.value)}
                              aria-label="Edit tailored Markdown resume"
                              className="w-full rounded-lg border border-[var(--accent-primary)] bg-[var(--bg-canvas)] p-4 font-mono text-xs leading-relaxed text-[var(--text-primary)]"
                            />
                          ) : (
                            <pre className="max-h-[520px] overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words text-[var(--text-primary)]">
                              {activeResumeText}
                            </pre>
                          )}
                        </motion.div>
                      </AnimatePresence>
                    </div>
                  )}

                  {kitTab === 'pitch' && (
                    <div className="space-y-5">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label
                            htmlFor="cover-letter-editor"
                            className="text-sm font-semibold text-[var(--text-primary)]"
                          >
                            Portal Cover Letter
                          </label>
                          <button
                            type="button"
                            onClick={() => void copyValue('cover', draftCoverLetter)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1 text-xs font-medium hover:border-[var(--accent-primary)]"
                          >
                            {copiedKey === 'cover' ? (
                              <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {copiedKey === 'cover' ? 'Copied' : 'Copy Cover Letter'}
                            </span>
                          </button>
                        </div>
                        <textarea
                          id="cover-letter-editor"
                          rows={9}
                          value={draftCoverLetter}
                          onChange={(e) => setDraftCoverLetter(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-sm leading-relaxed text-[var(--text-primary)]"
                        />
                      </div>

                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label
                            htmlFor="short-pitch-editor"
                            className="text-sm font-semibold text-[var(--text-primary)]"
                          >
                            Recruiter / LinkedIn / DM Pitch
                          </label>
                          <button
                            type="button"
                            onClick={() => void copyValue('pitch', draftShortPitch)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1 text-xs font-medium hover:border-[var(--accent-primary)]"
                          >
                            {copiedKey === 'pitch' ? (
                              <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {copiedKey === 'pitch' ? 'Copied' : 'Copy DM Pitch'}
                            </span>
                          </button>
                        </div>
                        <textarea
                          id="short-pitch-editor"
                          rows={4}
                          value={draftShortPitch}
                          onChange={(e) => setDraftShortPitch(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-sm leading-relaxed text-[var(--text-primary)]"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleSaveEdits()}
                        className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>{saving ? 'Saving...' : 'Save Letter & Pitch'}</span>
                      </button>
                    </div>
                  )}

                  {kitTab === 'email' && (
                    <div className="space-y-4">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label
                            htmlFor="email-recipient"
                            className="block text-xs font-semibold text-[var(--text-primary)]"
                          >
                            To (HR / Application Email)
                          </label>
                          {activePacket.applicationEmail ? (
                            <span className="rounded bg-[var(--success-bg)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--success)]">
                              Extracted from job post
                            </span>
                          ) : (
                            <span className="rounded bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                              Enter recipient email
                            </span>
                          )}
                        </div>
                        <input
                          id="email-recipient"
                          type="email"
                          value={draftEmailRecipient}
                          onChange={(e) => setDraftEmailRecipient(e.target.value)}
                          placeholder="hr@company.com or careers@company.com"
                          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-sm text-[var(--text-primary)]"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="email-subject"
                          className="block text-xs font-semibold text-[var(--text-primary)]"
                        >
                          Email Subject
                        </label>
                        <input
                          id="email-subject"
                          type="text"
                          value={draftEmailSubject}
                          onChange={(e) => setDraftEmailSubject(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="email-body"
                          className="block text-xs font-semibold text-[var(--text-primary)]"
                        >
                          Email Body
                        </label>
                        <textarea
                          id="email-body"
                          rows={10}
                          value={draftEmailBody}
                          onChange={(e) => setDraftEmailBody(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-sm leading-relaxed text-[var(--text-primary)]"
                        />
                      </div>

                      <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-3 py-2 text-xs text-[var(--text-secondary)]">
                        Gmail web compose opens pre-filled with recipient, subject, and body. Use{' '}
                        <strong className="text-[var(--text-primary)]">
                          Download PDF + Open in Gmail
                        </strong>{' '}
                        to export your tailored ATS PDF and attach it before sending.
                      </p>

                      {gmailDraftLink && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--success)]/30 bg-[var(--success-bg)] px-3 py-2 text-xs text-[var(--success)]">
                          <span>Saved Gmail draft with your tailored ATS PDF attached.</span>
                          <a
                            href={gmailDraftLink}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-semibold underline"
                          >
                            <span>Open Gmail Drafts</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
                            draftEmailRecipient.trim()
                          )}&su=${encodeURIComponent(
                            draftEmailSubject
                          )}&body=${encodeURIComponent(draftEmailBody)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>Open in Gmail</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>

                        <button
                          type="button"
                          disabled={exportingPdf}
                          onClick={async () => {
                            setExportingPdf(true);
                            setError(null);
                            const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
                              draftEmailRecipient.trim()
                            )}&su=${encodeURIComponent(
                              draftEmailSubject
                            )}&body=${encodeURIComponent(draftEmailBody)}`;
                            try {
                              await downloadAtsResumePdf(
                                `${slugifyCompany(activePacket.company)}-resume.pdf`,
                                draftMarkdown
                              );
                              window.open(gmailUrl, '_blank', 'noopener,noreferrer');
                            } catch (err) {
                              setError(
                                err instanceof Error
                                  ? err.message
                                  : 'Unable to export ATS PDF.'
                              );
                            } finally {
                              setExportingPdf(false);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-primary)] bg-[var(--accent-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white disabled:opacity-60"
                        >
                          {exportingPdf ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                          <span>Download PDF + Open in Gmail</span>
                        </button>

                        {gmailConfigured && (
                          <button
                            type="button"
                            disabled={savingGmailDraft || !draftEmailRecipient.trim()}
                            onClick={async () => {
                              setSavingGmailDraft(true);
                              setError(null);
                              setEntitlementError(null);
                              try {
                                const res = await createGmailDraft({
                                  to: draftEmailRecipient.trim(),
                                  subject: draftEmailSubject,
                                  body: draftEmailBody,
                                  resumeMarkdown: draftMarkdown,
                                  filename: `${slugifyCompany(activePacket.company)}-resume.pdf`,
                                });
                                setGmailDraftLink(res.gmailDraftUrl);
                              } catch (err) {
                                if (isEntitlementError(err)) {
                                  setEntitlementError(err);
                                } else {
                                  setError(
                                    err instanceof Error
                                      ? err.message
                                      : 'Unable to create Gmail draft.'
                                  );
                                }
                              } finally {
                                setSavingGmailDraft(false);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] disabled:opacity-60"
                          >
                            {savingGmailDraft ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Mail className="h-3.5 w-3.5" />
                            )}
                            <span>Save Draft to Gmail (with PDF)</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            void copyValue(
                              'email',
                              `${
                                draftEmailRecipient.trim()
                                  ? `To: ${draftEmailRecipient.trim()}\n`
                                  : ''
                              }Subject: ${draftEmailSubject}\n\n${draftEmailBody}`
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                        >
                          {copiedKey === 'email' ? (
                            <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{copiedKey === 'email' ? 'Copied' : 'Copy Email'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleSaveEdits()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:opacity-60"
                        >
                          <Save className="h-3.5 w-3.5" />
                          <span>{saving ? 'Saving...' : 'Save Draft'}</span>
                        </button>

                        {draftEmailRecipient.trim() && (
                          <a
                            href={`mailto:${encodeURIComponent(
                              draftEmailRecipient.trim()
                            )}?subject=${encodeURIComponent(
                              draftEmailSubject
                            )}&body=${encodeURIComponent(draftEmailBody)}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            <Mail className="h-3.5 w-3.5" />
                            <span>Open Mail App</span>
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  {kitTab === 'checklist' && (
                    <div className="space-y-3">
                      {activePacket.promptChecklist.length === 0 ? (
                        <p className="text-sm text-[var(--text-muted)]">
                          No screening prompt responses generated for this packet.
                        </p>
                      ) : (
                        activePacket.promptChecklist.map((item, idx) => (
                          <div
                            key={`prompt-${idx}`}
                            className="space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
                                {item.prompt}
                              </h3>
                              <button
                                type="button"
                                onClick={() => void copyValue(`chk-${idx}`, item.answer)}
                                className="inline-flex items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium hover:border-[var(--accent-primary)]"
                              >
                                {copiedKey === `chk-${idx}` ? (
                                  <Check className="h-3 w-3 text-[var(--success)]" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                <span>{copiedKey === `chk-${idx}` ? 'Copied' : 'Copy'}</span>
                              </button>
                            </div>
                            <p className="text-sm leading-relaxed text-[var(--text-primary)]">
                              {item.answer}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </motion.div>
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}

function MetricBox({
  label,
  value,
  accent = false,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
      <p className="text-[11px] font-medium text-[var(--text-muted)]">{label}</p>
      <p
        className={`tabular-nums mt-0.5 font-mono text-xl font-bold ${
          accent ? 'text-[var(--accent-primary)]' : 'text-[var(--text-primary)]'
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function SkillList({
  title,
  items,
  tone,
}: {
  title: string;
  items: string[];
  tone: 'success' | 'warning' | 'neutral';
}) {
  const pillClass =
    tone === 'success'
      ? 'border-[var(--success)]/25 bg-[var(--success-bg)] text-[var(--success)]'
      : tone === 'warning'
        ? 'border-[var(--warning)]/25 bg-[var(--warning-bg)] text-[var(--warning)]'
        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]';

  return (
    <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
      <p className="tabular-nums mb-1.5 text-xs font-semibold text-[var(--text-primary)]">
        {title} ({items.length})
      </p>
      {items.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)]">None</p>
      ) : (
        <div className="flex flex-wrap gap-1">
          {items.map((item) => (
            <span
              key={item}
              className={`rounded border px-1.5 py-0.5 font-mono text-[11px] ${pillClass}`}
            >
              {item}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
