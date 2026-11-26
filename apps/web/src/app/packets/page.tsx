'use client';

import type { ApplicationPacket, ParsedJobPost } from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Loader2,
  Mail,
  Save,
  Send,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Accordion } from '@/components/motion/Accordion';
import { Reveal } from '@/components/motion/Reveal';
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
import { downloadAtsResumePdf } from '@/lib/pdf';

type KitTab = 'resume' | 'pitch' | 'email' | 'checklist';
type ResumeFormat = 'markdown' | 'text' | 'latex';

export default function ApplicationStudioPage() {
  const [packets, setPackets] = useState<ApplicationPacket[]>([]);
  const [jobs, setJobs] = useState<ParsedJobPost[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [generatingJobId, setGeneratingJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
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
  }, [activePacket]);

  async function handleSaveEdits() {
    if (!activePacket) return;
    setSaving(true);
    setError(null);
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
      setTimeout(() => setSaveNotice(null), 2200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save edits');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePacket(id: string) {
    try {
      await deleteApplication(id);
      setPackets((prev) => {
        const next = prev.filter((item) => item.id !== id);
        if (selectedId === id) setSelectedId(next[0]?.id ?? null);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete packet');
    }
  }

  async function handleQuickGenerate(job: ParsedJobPost) {
    setGeneratingJobId(job.id);
    setError(null);
    try {
      const packet = await generateApplication({ jobId: job.id, job });
      setPackets((prev) => [packet, ...prev.filter((p) => p.id !== packet.id)]);
      setSelectedId(packet.id);
      saveActivePacketId(packet.id);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Load your Candidate Grounding profile before generating a packet.'
      );
    } finally {
      setGeneratingJobId(null);
    }
  }

  async function copyValue(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // clipboard blocked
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

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl space-y-2">
          <p className="font-mono text-xs font-medium uppercase tracking-wider text-[var(--accent-primary)]">
            Step 3 — Application Ready Kit
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            Tailored Resume, Cover Letter &amp; Outreach Studio
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Edit, copy, or export single-column ATS resumes alongside tailored portal cover letters, LinkedIn/Facebook DM pitches, email drafts, and prompt checklists.
          </p>
        </div>

        <Link
          href="/"
          className="inline-flex shrink-0 items-center justify-center self-start rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
        >
          New Job Intake
        </Link>
      </section>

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
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-muted)]">
          Loading saved application packets...
        </div>
      ) : !activePacket ? (
        <div className="space-y-4 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-8">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              No Application Packets Generated Yet
            </h2>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Parse a job post on the Job Intake page (and ensure your resume or GitHub profile is loaded on Candidate Grounding), then generate a packet.
            </p>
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
                    {generatingJobId === job.id && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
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
          <aside className="space-y-3 lg:col-span-4">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Saved Packets ({packets.length})
              </p>
              <div className="space-y-2">
                {packets.map((pkt) => {
                  const selected = pkt.id === activePacket.id;
                  return (
                    <div
                      key={pkt.id}
                      className={`flex items-start justify-between gap-2 rounded-lg border p-3 ${
                        selected
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
                      }`}
                    >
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

                      <button
                        type="button"
                        onClick={() => void handleDeletePacket(pkt.id)}
                        aria-label={`Delete packet for ${pkt.jobTitle}`}
                        className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--danger)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </aside>

          <div className="min-w-0 space-y-5 lg:col-span-8">
            <Reveal>
              <div className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                  <div>
                    <h2 className="text-lg font-bold text-[var(--text-primary)]">
                      {activePacket.jobTitle} — {activePacket.company}
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      {activePacket.location} · Updated{' '}
                      <span className="tabular-nums font-mono">
                        {new Date(activePacket.updatedAt).toLocaleString()}
                      </span>
                    </p>
                  </div>

                  <span className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-1 font-mono text-xs text-[var(--text-secondary)]">
                    {activePacket.generationMode === 'gemini'
                      ? `Gemini (${activePacket.modelUsed || 'Pro'})`
                      : 'Deterministic Grounded'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <MetricBox label="Fit Score" value={`${activePacket.ats.fitScore}%`} />
                  <MetricBox
                    label="ATS Readiness"
                    value={`${activePacket.ats.atsReadinessScore}%`}
                    accent
                  />
                  <MetricBox
                    label="Matched"
                    value={String(activePacket.ats.matchedSkills.length)}
                  />
                  <MetricBox
                    label="Missing Req"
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
                  <ul className="list-disc space-y-1 pl-4 text-xs text-[var(--text-secondary)]">
                    {[
                      ...activePacket.ats.formattingNotes,
                      ...activePacket.groundingNotes,
                    ].map((note, idx) => (
                      <li key={`audit-${idx}`}>{note}</li>
                    ))}
                  </ul>
                </Accordion>
              </div>
            </Reveal>

            <SegmentedTabs
              layoutId="packet-output-tabs"
              ariaLabel="Application packet tabs"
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
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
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
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]"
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

                        <button
                          type="button"
                          onClick={() => void copyValue('resume', activeResumeText)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]"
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
                              `${activePacket.company
                                .toLowerCase()
                                .replace(/[^a-z0-9]+/g, '-')}-resume.${activeExt}`,
                              activeResumeText
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>.{activeExt}</span>
                        </button>

                        <button
                          type="button"
                          disabled={exportingPdf}
                          onClick={async () => {
                            setExportingPdf(true);
                            try {
                              await downloadAtsResumePdf(
                                `${activePacket.company
                                  .toLowerCase()
                                  .replace(/[^a-z0-9]+/g, '-')}-resume.pdf`,
                                draftMarkdown
                              );
                            } finally {
                              setExportingPdf(false);
                            }
                          }}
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
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1 text-xs font-medium"
                        >
                          {copiedKey === 'cover' ? (
                            <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{copiedKey === 'cover' ? 'Copied' : 'Copy Cover Letter'}</span>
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
                          LinkedIn / Facebook / Recruiter DM Pitch
                        </label>
                        <button
                          type="button"
                          onClick={() => void copyValue('pitch', draftShortPitch)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1 text-xs font-medium"
                        >
                          {copiedKey === 'pitch' ? (
                            <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{copiedKey === 'pitch' ? 'Copied' : 'Copy DM Pitch'}</span>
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
                            Enter HR or recruiter email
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
                      Gmail web compose opens pre-filled with the HR recipient, subject, and body. Use{' '}
                      <strong className="text-[var(--text-primary)]">Download PDF + Open in Gmail</strong>{' '}
                      to save your tailored ATS PDF and attach it right before sending.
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
                          const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
                            draftEmailRecipient.trim()
                          )}&su=${encodeURIComponent(
                            draftEmailSubject
                          )}&body=${encodeURIComponent(draftEmailBody)}`;
                          try {
                            await downloadAtsResumePdf(
                              `${activePacket.company
                                .toLowerCase()
                                .replace(/[^a-z0-9]+/g, '-')}-resume.pdf`,
                              draftMarkdown
                            );
                            window.open(gmailUrl, '_blank', 'noopener,noreferrer');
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
                            try {
                              const res = await createGmailDraft({
                                to: draftEmailRecipient.trim(),
                                subject: draftEmailSubject,
                                body: draftEmailBody,
                                resumeMarkdown: draftMarkdown,
                                filename: `${activePacket.company
                                  .toLowerCase()
                                  .replace(/[^a-z0-9]+/g, '-')}-resume.pdf`,
                              });
                              setGmailDraftLink(res.gmailDraftUrl);
                            } catch (err) {
                              setError(
                                err instanceof Error
                                  ? err.message
                                  : 'Unable to create Gmail draft.'
                              );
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
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)]"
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
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] disabled:opacity-60"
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
                    {activePacket.promptChecklist.map((item, idx) => (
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
                            className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium"
                          >
                            {copiedKey === `chk-${idx}` ? (
                              <Check className="h-3 w-3 text-[var(--success)]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>{copiedKey === `chk-${idx}` ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                        <p className="text-sm text-[var(--text-primary)]">{item.answer}</p>
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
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
      <p className="text-[11px] text-[var(--text-muted)]">{label}</p>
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
      <p className="mb-1.5 text-xs font-semibold text-[var(--text-primary)]">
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
