'use client';

import {
  buildFollowUpEmailDraft,
  buildGroundingProofAndDiff,
  buildInterviewPrepKit,
  buildResumeFilename,
  buildTransparentMatchBreakdown,
  DEFAULT_RADAR_PREFERENCES,
  detectEmploymentType,
  detectRequiredYearsExperience,
  detectSeniorityLevel,
  extractCandidateNameFromMarkdown,
  markdownToPlainText,
  normalizePacketStatus,
  PACKET_STATUS_LABELS,
  PACKET_STATUS_ORDER,
  sanitizeResumeMarkdown,
  type ApplicationPacket,
  type AuthSessionState,
  type CandidateProfile,
  type GmailConnectionStatus,
  type GroundingSourceType,
  type PacketStatus,
  type ParsedJobPost,
  type RadarJobRecord,
  type RadarPreferences,
  type UpdateRadarJobRequest,
} from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  Briefcase,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileArchive,
  FileCheck2,
  FilePlus2,
  FileText,
  FolderGit2,
  GitCompare,
  Github,
  Loader2,
  LogOut,
  Mail,
  MapPin,
  MessageSquarePlus,
  MessageSquareText,
  Paperclip,
  Radar,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { EntitlementNotice } from '@/components/EntitlementNotice';
import { MatchBreakdownCard } from '@/components/MatchBreakdownCard';
import { SegmentedTabs } from '@/components/motion/SegmentedTabs';
import { PortalQuestionHelper } from '@/components/packets/PortalQuestionHelper';
import { ResumeDiffInspector } from '@/components/packets/ResumeDiffInspector';
import { ApplicationTracker } from '@/components/radar/ApplicationTracker';
import {
  AUTH_UPDATED_EVENT,
  createGmailDraft,
  deleteApplication,
  disconnectGmail,
  downloadTextFile,
  fetchApplications,
  fetchAuthSession,
  fetchGmailAuthUrl,
  fetchGmailStatus,
  fetchGoogleSignInUrl,
  fetchJobs,
  fetchProfile,
  fetchRadarState,
  generateApplication,
  generateRadarJobKit,
  isGmailAuthError,
  RADAR_UPDATED_EVENT,
  readActivePacketId,
  readAndClearActivePacketTab,
  requestOpenAuthModal,
  saveActivePacketId,
  saveActivePacketTab,
  saveRadarPreferences,
  updateApplication,
  updateRadarJob,
} from '@/lib/api';
import {
  formatEmploymentTypeLabel,
  formatSeniorityLabel,
  formatShortTimestamp,
  formatWorkModeLabel,
  safeHttpHref,
} from '@/lib/brand';
import { isEntitlementError, type EntitlementError } from '@/lib/entitlements';
import {
  buildAtsResumePdfBytes,
  downloadAtsResumePdf,
  downloadPdfBytes,
  uint8ArrayToBase64,
} from '@/lib/pdf';

type KitTab = 'resume' | 'pitch' | 'email' | 'checklist' | 'interview';
type GroundingTab = 'proof' | 'diff';
type ResumeFormat = 'markdown' | 'text' | 'latex';
type StatusFilter = 'all' | PacketStatus;
type PacketsViewMode = 'studio' | 'tracker';

function slugifyCompany(company: string): string {
  return (
    company
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'application'
  );
}

function getStatusBadgeClass(status: PacketStatus): string {
  switch (status) {
    case 'interview':
      return 'border-[var(--accent-primary)]/35 bg-[var(--accent-soft)] text-[var(--accent-primary)]';
    case 'gmail_drafted':
      return 'border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)]';
    case 'applied':
      return 'border-[var(--success)]/30 bg-[var(--success-bg)] text-[var(--success)]';
    case 'follow_up_due':
      return 'border-[var(--warning)]/35 bg-[var(--warning-bg)] text-[var(--warning)]';
    default:
      return 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]';
  }
}

function addDaysIsoDate(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

function formatGroundingSourceLabel(sourceType: GroundingSourceType): string {
  switch (sourceType) {
    case 'github_repo':
      return 'GitHub';
    case 'resume_project':
      return 'Resume Project';
    case 'resume_experience':
      return 'Experience';
    case 'resume_education':
      return 'Education';
    case 'resume_summary':
      return 'Summary';
    case 'verified_skills':
      return 'Skills';
  }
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
    status: PacketStatus;
    followUpDate: string;
    followUpNotes: string;
  }
): string {
  const lines: string[] = [
    `# Application Packet: ${packet.jobTitle} — ${packet.company}`,
    '',
    `- **Status:** ${PACKET_STATUS_LABELS[drafts.status]}`,
    `- **Location:** ${packet.location}`,
    `- **Work Mode:** ${formatWorkModeLabel(packet.workMode)}`,
    `- **Updated:** ${packet.updatedAt}`,
    `- **Role Fit Score:** ${packet.ats.fitScore}%`,
    `- **ATS Readiness:** ${packet.ats.atsReadinessScore}%`,
    drafts.followUpDate ? `- **Follow-Up Date:** ${drafts.followUpDate}` : '',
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
  ];

  if (packet.groundingProof && packet.groundingProof.length > 0) {
    lines.push('## Grounding Proof', '');
    for (const item of packet.groundingProof) {
      lines.push(`- **${item.section}:** ${item.claimSummary}`);
    }
    lines.push('');
  }

  lines.push(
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
    ''
  );

  if (packet.promptChecklist.length > 0) {
    lines.push('---', '', '## Prompt Checklist', '');
    for (const item of packet.promptChecklist) {
      lines.push(`### ${item.prompt}`, '', item.answer, '');
    }
  }

  if (packet.interviewPrep) {
    lines.push('---', '', '## Interview Prep', '');
    for (const tp of packet.interviewPrep.talkingPoints) {
      lines.push(`- **${tp.topic}** (${tp.evidenceSource}): ${tp.point}`);
    }
    lines.push('');
    for (const q of packet.interviewPrep.likelyQuestions) {
      lines.push(`### ${q.question}`, '', q.suggestedApproach, '');
    }
  }

  if (drafts.followUpNotes.trim()) {
    lines.push('---', '', '## Interview & Follow-Up Notes', '', drafts.followUpNotes.trim(), '');
  }

  return (
    lines.filter((line, idx, arr) => line !== '' || arr[idx - 1] !== '').join('\n') +
    '\n'
  );
}

export default function ApplicationPacketsPage() {
  const [packets, setPackets] = useState<ApplicationPacket[]>([]);
  const [jobs, setJobs] = useState<ParsedJobPost[]>([]);
  const [radarJobs, setRadarJobs] = useState<RadarJobRecord[]>([]);
  const [radarPrefs, setRadarPrefs] = useState<RadarPreferences>(
    DEFAULT_RADAR_PREFERENCES
  );
  const [viewMode, setViewMode] = useState<PacketsViewMode>('studio');
  const [profile, setProfile] = useState<CandidateProfile | null>(null);
  const [authSession, setAuthSession] = useState<AuthSessionState | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [generatingJobId, setGeneratingJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [entitlementError, setEntitlementError] = useState<EntitlementError | null>(
    null
  );
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const [kitTab, setKitTab] = useState<KitTab>('resume');
  const [groundingTab, setGroundingTab] = useState<GroundingTab>('proof');
  const [resumeFormat, setResumeFormat] = useState<ResumeFormat>('markdown');
  const [editingMarkdown, setEditingMarkdown] = useState(false);
  const [highlightChanges, setHighlightChanges] = useState(false);
  const [creatingFollowUp, setCreatingFollowUp] = useState(false);

  const [draftMarkdown, setDraftMarkdown] = useState('');
  const [draftCoverLetter, setDraftCoverLetter] = useState('');
  const [draftShortPitch, setDraftShortPitch] = useState('');
  const [draftEmailRecipient, setDraftEmailRecipient] = useState('');
  const [draftEmailSubject, setDraftEmailSubject] = useState('');
  const [draftEmailBody, setDraftEmailBody] = useState('');
  const [draftFollowUpNotes, setDraftFollowUpNotes] = useState('');
  const [draftFollowUpDate, setDraftFollowUpDate] = useState('');
  const [todayIso, setTodayIso] = useState<string | null>(null);

  useEffect(() => {
    setTodayIso(new Date().toISOString().slice(0, 10));
  }, []);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [gmailStatus, setGmailStatus] = useState<GmailConnectionStatus | null>(null);
  const [connectingGmail, setConnectingGmail] = useState(false);
  const [disconnectingGmail, setDisconnectingGmail] = useState(false);
  const [gmailStage, setGmailStage] = useState<'idle' | 'pdf' | 'draft'>('idle');
  const [gmailNotice, setGmailNotice] = useState<string | null>(null);
  const [gmailDraftResult, setGmailDraftResult] = useState<{
    draftId: string;
    messageId: string;
    gmailDraftUrl: string;
    filename: string;
  } | null>(null);

  const activePacket = packets.find((p) => p.id === selectedId) ?? packets[0] ?? null;

  useEffect(() => {
    let active = true;
    const savedTab = readAndClearActivePacketTab();
    if (
      savedTab === 'resume' ||
      savedTab === 'pitch' ||
      savedTab === 'email' ||
      savedTab === 'checklist' ||
      savedTab === 'interview'
    ) {
      setKitTab(savedTab);
    }

    if (typeof window !== 'undefined' && window.location.search) {
      const params = new URLSearchParams(window.location.search);
      if (params.get('view') === 'tracker') {
        setViewMode('tracker');
      }
      const gmailState = params.get('gmail');
      const reason = params.get('reason');
      if (gmailState === 'connected') {
        setKitTab('email');
        setGmailNotice(
          'Google account connected with Gmail draft access (gmail.compose). You can now download your PDF resume and create a Gmail draft with it attached in one click.'
        );
        params.delete('gmail');
        params.delete('reason');
        const nextQuery = params.toString();
        window.history.replaceState(
          {},
          '',
          `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}`
        );
      } else if (gmailState === 'error') {
        setKitTab('email');
        setError(
          reason || 'Google Gmail authorization could not be completed. Please try again.'
        );
        params.delete('gmail');
        params.delete('reason');
        const nextQuery = params.toString();
        window.history.replaceState(
          {},
          '',
          `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}`
        );
      }
    }

    const loadAll = () => {
      Promise.allSettled([
        fetchApplications(),
        fetchJobs(),
        fetchProfile(),
        fetchGmailStatus(),
        fetchAuthSession(),
        fetchRadarState(),
      ])
        .then(([appsRes, jobsRes, profileRes, gmailRes, authRes, radarRes]) => {
          if (!active) return;
          if (appsRes.status === 'fulfilled') {
            setPackets(appsRes.value);
            const pendingId = readActivePacketId();
            setSelectedId((prev) => {
              if (prev && appsRes.value.some((p) => p.id === prev)) return prev;
              const match = appsRes.value.find((p) => p.id === pendingId);
              return match?.id ?? appsRes.value[0]?.id ?? null;
            });
          }
          if (jobsRes.status === 'fulfilled') setJobs(jobsRes.value);
          if (profileRes.status === 'fulfilled') setProfile(profileRes.value);
          if (gmailRes.status === 'fulfilled') setGmailStatus(gmailRes.value);
          if (authRes.status === 'fulfilled') setAuthSession(authRes.value);
          if (radarRes.status === 'fulfilled') {
            setRadarJobs(radarRes.value.jobs);
            setRadarPrefs(radarRes.value.preferences);
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };

    const syncRadarOnly = () => {
      fetchRadarState()
        .then((state) => {
          if (!active) return;
          setRadarJobs(state.jobs);
          setRadarPrefs(state.preferences);
        })
        .catch(() => {
          // ignore offline cache sync
        });
    };

    loadAll();
    window.addEventListener(AUTH_UPDATED_EVENT, loadAll);
    window.addEventListener(RADAR_UPDATED_EVENT, syncRadarOnly);
    return () => {
      active = false;
      window.removeEventListener(AUTH_UPDATED_EVENT, loadAll);
      window.removeEventListener(RADAR_UPDATED_EVENT, syncRadarOnly);
    };
  }, []);

  const sanitizedPacketMarkdown = useMemo(
    () => (activePacket ? sanitizeResumeMarkdown(activePacket.tailoredMarkdown) : ''),
    [activePacket]
  );

  useEffect(() => {
    if (!activePacket) return;
    setDraftMarkdown(sanitizeResumeMarkdown(activePacket.tailoredMarkdown));
    setDraftCoverLetter(activePacket.coverLetter);
    setDraftShortPitch(activePacket.shortPitch);
    setDraftEmailRecipient(activePacket.applicationEmail || '');
    setDraftEmailSubject(activePacket.emailSubject);
    setDraftEmailBody(activePacket.emailBody);
    setDraftFollowUpNotes(activePacket.followUpNotes || '');
    setDraftFollowUpDate(activePacket.followUpDate || '');
    setEditingMarkdown(false);
    setGmailDraftResult(null);
    setConfirmDeleteId(null);
  }, [activePacket]);

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      all: packets.length,
      draft_ready: 0,
      gmail_drafted: 0,
      applied: 0,
      follow_up_due: 0,
      interview: 0,
    };
    for (const pkt of packets) {
      counts[normalizePacketStatus(pkt.status)] += 1;
    }
    return counts;
  }, [packets]);

  const filteredPackets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return packets.filter((pkt) => {
      if (statusFilter !== 'all' && normalizePacketStatus(pkt.status) !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        pkt.jobTitle.toLowerCase().includes(q) ||
        pkt.company.toLowerCase().includes(q) ||
        pkt.location.toLowerCase().includes(q)
      );
    });
  }, [packets, searchQuery, statusFilter]);

  const jobsWithoutPacket = useMemo(() => {
    const packetJobIds = new Set(packets.map((p) => p.jobId));
    return jobs.filter((job) => Boolean(job.rawText) && !packetJobIds.has(job.id));
  }, [jobs, packets]);

  const activeStatus: PacketStatus = normalizePacketStatus(activePacket?.status);

  const { effectiveGroundingProof, effectiveDiffSummary, effectiveBulletGrounding } =
    useMemo(() => {
      if (!activePacket) {
        return {
          effectiveGroundingProof: [],
          effectiveDiffSummary: null,
          effectiveBulletGrounding: [],
        };
      }
      if (
        activePacket.groundingProof &&
        activePacket.groundingProof.length > 0 &&
        activePacket.diffSummary &&
        activePacket.bulletGrounding
      ) {
        return {
          effectiveGroundingProof: activePacket.groundingProof,
          effectiveDiffSummary: activePacket.diffSummary,
          effectiveBulletGrounding: activePacket.bulletGrounding,
        };
      }

      const fallbackProfile: CandidateProfile = profile ?? {
        id: 'cached-candidate',
        fullName: extractCandidateNameFromMarkdown(draftMarkdown) || 'Candidate',
        links: [],
        summary: activePacket.tailoredSummary,
        skills: activePacket.ats.matchedSkills,
        experiences: [],
        projects: [],
        education: [],
        updatedAt: activePacket.updatedAt,
      };

      const computed = buildGroundingProofAndDiff({
        profile: fallbackProfile,
        job: {
          title: activePacket.jobTitle,
          company: activePacket.company,
          requiredSkills: activePacket.ats.matchedSkills,
          niceToHaveSkills: activePacket.ats.missingNiceToHaveSkills,
        },
        ats: activePacket.ats,
        rankedProjects: fallbackProfile.projects,
        rankedSkills: fallbackProfile.skills,
        tailoredSummary: activePacket.tailoredSummary,
      });

      return {
        effectiveGroundingProof:
          activePacket.groundingProof && activePacket.groundingProof.length > 0
            ? activePacket.groundingProof
            : computed.groundingProof,
        effectiveDiffSummary: activePacket.diffSummary ?? computed.diffSummary,
        effectiveBulletGrounding:
          activePacket.bulletGrounding && activePacket.bulletGrounding.length > 0
            ? activePacket.bulletGrounding
            : computed.bulletGrounding,
      };
    }, [activePacket, profile, draftMarkdown]);

  const activeInterviewPrep = useMemo(() => {
    if (!activePacket) return null;
    if (activePacket.interviewPrep) return activePacket.interviewPrep;
    const matchedJob = jobs.find((j) => j.id === activePacket.jobId);
    return buildInterviewPrepKit({
      profile,
      jobTitle: activePacket.jobTitle,
      company: activePacket.company,
      workMode: activePacket.workMode,
      ats: activePacket.ats,
      rankedProjects: profile?.projects ?? [],
      responsibilities: matchedJob?.responsibilities ?? [],
    });
  }, [activePacket, jobs, profile]);

  const activeJobContext = useMemo(
    () => (activePacket ? jobs.find((j) => j.id === activePacket.jobId) : undefined),
    [activePacket, jobs]
  );

  const activeMatchBreakdown = useMemo(() => {
    if (!activePacket) return null;
    return buildTransparentMatchBreakdown({
      profile,
      jobTitle: activePacket.jobTitle,
      company: activePacket.company,
      location: activePacket.location,
      workMode: activePacket.workMode,
      employmentType:
        activePacket.employmentType ??
        activeJobContext?.employmentType ??
        (activeJobContext?.rawText
          ? detectEmploymentType(activeJobContext.title, activeJobContext.rawText)
          : undefined),
      seniority:
        activePacket.seniority ??
        activeJobContext?.seniority ??
        (activeJobContext?.rawText
          ? detectSeniorityLevel(activeJobContext.title, activeJobContext.rawText)
          : undefined),
      requiredYearsExperience:
        activePacket.requiredYearsExperience ??
        activeJobContext?.requiredYearsExperience ??
        (activeJobContext?.rawText
          ? detectRequiredYearsExperience(activeJobContext.rawText)
          : undefined),
      rawText: activeJobContext?.rawText,
      ats: activePacket.ats,
    });
  }, [activePacket, activeJobContext, profile]);

  const hasUnsavedChanges = Boolean(
    activePacket &&
      (draftMarkdown !== sanitizedPacketMarkdown ||
        draftCoverLetter !== activePacket.coverLetter ||
        draftShortPitch !== activePacket.shortPitch ||
        draftEmailRecipient.trim() !== (activePacket.applicationEmail || '') ||
        draftEmailSubject !== activePacket.emailSubject ||
        draftEmailBody !== activePacket.emailBody ||
        draftFollowUpNotes !== (activePacket.followUpNotes || '') ||
        draftFollowUpDate !== (activePacket.followUpDate || ''))
  );

  function handleDiscardEdits() {
    if (!activePacket) return;
    setDraftMarkdown(sanitizedPacketMarkdown);
    setDraftCoverLetter(activePacket.coverLetter);
    setDraftShortPitch(activePacket.shortPitch);
    setDraftEmailRecipient(activePacket.applicationEmail || '');
    setDraftEmailSubject(activePacket.emailSubject);
    setDraftEmailBody(activePacket.emailBody);
    setDraftFollowUpNotes(activePacket.followUpNotes || '');
    setDraftFollowUpDate(activePacket.followUpDate || '');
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
        followUpNotes: draftFollowUpNotes,
        followUpDate: draftFollowUpDate,
      });
      setPackets((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setEditingMarkdown(false);
      setSaveNotice('Saved packet edits and follow-up notes.');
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

  async function handleStatusChange(nextStatus: PacketStatus) {
    if (!activePacket || nextStatus === activeStatus) return;
    setUpdatingStatus(true);
    setError(null);
    setSaveNotice(null);
    try {
      const updated = await updateApplication(activePacket.id, {
        status: nextStatus,
      });
      setPackets((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setSaveNotice(`Marked packet as ${PACKET_STATUS_LABELS[nextStatus]}.`);
      setTimeout(() => setSaveNotice(null), 2200);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update packet status.'
      );
    } finally {
      setUpdatingStatus(false);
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

  const candidateName = useMemo(
    () =>
      extractCandidateNameFromMarkdown(draftMarkdown) ||
      profile?.fullName ||
      'Candidate',
    [draftMarkdown, profile?.fullName]
  );

  const resumePdfFilename = useMemo(
    () =>
      activePacket
        ? buildResumeFilename(
            candidateName,
            activePacket.company,
            activePacket.jobTitle,
            'pdf'
          )
        : 'Tailored_Resume.pdf',
    [activePacket, candidateName]
  );

  async function handleDownloadPdf() {
    if (!activePacket) return;
    setExportingPdf(true);
    setError(null);
    try {
      await downloadAtsResumePdf(resumePdfFilename, draftMarkdown, {
        title: `${activePacket.jobTitle} — ${activePacket.company} Resume`,
        author: candidateName,
        subject: `Tailored ATS Resume for ${activePacket.jobTitle} at ${activePacket.company}`,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to export ATS PDF.'
      );
    } finally {
      setExportingPdf(false);
    }
  }

  async function handleConnectGoogleForGmail() {
    if (activePacket) {
      saveActivePacketId(activePacket.id);
    }
    saveActivePacketTab('email');
    setConnectingGmail(true);
    setError(null);
    setGmailNotice(null);
    try {
      const { url } =
        authSession?.authenticated && authSession.user?.provider === 'email_otp'
          ? await fetchGmailAuthUrl('/packets')
          : await fetchGoogleSignInUrl('/packets', true);
      window.location.assign(url);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to start Google OAuth connection.'
      );
      setConnectingGmail(false);
    }
  }

  async function handleDisconnectGmail() {
    setDisconnectingGmail(true);
    setError(null);
    setGmailNotice(null);
    try {
      await disconnectGmail();
      setGmailDraftResult(null);
      const [nextGmail, nextAuth] = await Promise.all([
        fetchGmailStatus().catch(() => null),
        fetchAuthSession().catch(() => null),
      ]);
      if (nextGmail) setGmailStatus(nextGmail);
      else
        setGmailStatus((prev) =>
          prev ? { ...prev, connected: false } : prev
        );
      if (nextAuth) setAuthSession(nextAuth);
      setGmailNotice('Disconnected Gmail draft access from this workspace.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to disconnect Gmail.'
      );
    } finally {
      setDisconnectingGmail(false);
    }
  }

  async function tryCopySilent(value: string): Promise<boolean> {
    try {
      if (navigator.clipboard?.writeText) {
        await Promise.race([
          navigator.clipboard.writeText(value),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Clipboard timeout')), 300)
          ),
        ]);
        return true;
      }
    } catch {
      // ignore blocked clipboard in fallback flow
    }
    return false;
  }

  async function handleOneClickPrepareGmailDraft(options?: {
    switchToEmailTab?: boolean;
  }) {
    if (!activePacket) return;
    if (options?.switchToEmailTab) {
      setKitTab('email');
    }

    if (!draftEmailSubject.trim() || !draftEmailBody.trim()) {
      setKitTab('email');
      setError('Email subject and body are required before preparing a draft.');
      return;
    }

    const gmailComposeUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
      draftEmailRecipient.trim()
    )}&su=${encodeURIComponent(
      draftEmailSubject
    )}&body=${encodeURIComponent(draftEmailBody)}`;

    if (!gmailStatus?.connected) {
      setGmailStage('pdf');
      setError(null);
      setGmailNotice(null);
      try {
        await downloadAtsResumePdf(resumePdfFilename, draftMarkdown, {
          title: `${activePacket.jobTitle} — ${activePacket.company} Resume`,
          author: candidateName,
          subject: `Tailored ATS Resume for ${activePacket.jobTitle} at ${activePacket.company}`,
        });
        const formattedEmail = `${
          draftEmailRecipient.trim() ? `To: ${draftEmailRecipient.trim()}\n` : ''
        }Subject: ${draftEmailSubject}\n\n${draftEmailBody}`;
        const copied = await tryCopySilent(formattedEmail);
        window.open(gmailComposeUrl, '_blank', 'noopener,noreferrer');
        setGmailNotice(
          gmailStatus?.oauthConfigured
            ? `Downloaded "${resumePdfFilename}"${
                copied ? ', copied email draft,' : ''
              } and opened Gmail compose. Attach the downloaded PDF in Gmail, or Sign in with Google above to attach PDFs automatically.`
            : `Downloaded "${resumePdfFilename}"${
                copied ? ', copied email draft,' : ''
              } and opened Gmail compose. Attach the downloaded PDF before sending.`
        );
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Unable to export ATS PDF.'
        );
      } finally {
        setGmailStage('idle');
      }
      return;
    }

    // Open placeholder tab synchronously before async calls so browsers do not block the popup
    const popup = window.open('about:blank', '_blank');
    if (popup) {
      try {
        popup.document.title = 'Preparing Gmail Draft...';
        popup.document.body.innerHTML =
          '<div style="font-family:system-ui,sans-serif;padding:32px;color:#111827"><h2 style="margin:0 0 8px">Preparing your Gmail draft...</h2><p style="margin:0;color:#4B5563;font-size:14px">Downloading your tailored PDF resume and attaching it to a Gmail draft. You will be redirected automatically.</p></div>';
      } catch {
        // ignore cross-origin restriction if browser prevents writing
      }
    }

    setGmailStage('pdf');
    setError(null);
    setEntitlementError(null);
    setGmailNotice(null);
    setGmailDraftResult(null);

    try {
      const pdfBytes = await buildAtsResumePdfBytes(draftMarkdown, {
        title: `${activePacket.jobTitle} — ${activePacket.company} Resume`,
        author: candidateName,
        subject: `Tailored ATS Resume for ${activePacket.jobTitle} at ${activePacket.company}`,
      });
      downloadPdfBytes(resumePdfFilename, pdfBytes);
      const pdfBase64 = uint8ArrayToBase64(pdfBytes);

      setGmailStage('draft');
      const res = await createGmailDraft({
        to: draftEmailRecipient.trim() || undefined,
        subject: draftEmailSubject,
        body: draftEmailBody,
        pdfBase64,
        filename: resumePdfFilename,
      });

      setGmailDraftResult({
        ...res,
        filename: resumePdfFilename,
      });

      const nextStatus: PacketStatus =
        activeStatus === 'draft_ready' ? 'gmail_drafted' : activeStatus;

      try {
        const updated = await updateApplication(activePacket.id, {
          status: nextStatus,
          lastGmailDraftUrl: res.gmailDraftUrl,
          lastGmailDraftedAt: new Date().toISOString(),
        });
        setPackets((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
      } catch {
        // draft succeeded even if status patch couldn't sync
      }

      if (popup && !popup.closed) {
        popup.opener = null;
        popup.location.href = res.gmailDraftUrl;
      }
    } catch (err) {
      if (popup && !popup.closed) {
        popup.close();
      }
      if (isEntitlementError(err)) {
        setEntitlementError(err);
      } else if (isGmailAuthError(err)) {
        const refreshedStatus = await fetchGmailStatus().catch(() => null);
        if (refreshedStatus) setGmailStatus(refreshedStatus);
        else
          setGmailStatus((prev) =>
            prev ? { ...prev, connected: false } : prev
          );
        setKitTab('email');
        setError(err.message);
      } else {
        setError(
          err instanceof Error ? err.message : 'Unable to create Gmail draft.'
        );
      }
    } finally {
      setGmailStage('idle');
    }
  }

  async function handleCreateFollowUpGmailDraft() {
    if (!activePacket) return;
    setCreatingFollowUp(true);
    setError(null);
    setEntitlementError(null);
    setGmailNotice(null);

    try {
      const followUp = buildFollowUpEmailDraft({
        packet: activePacket,
        profile,
        daysFromNow: 5,
      });

      if (!draftFollowUpDate) {
        setDraftFollowUpDate(followUp.suggestedDate);
      }

      const recipient = draftEmailRecipient.trim();
      if (gmailStatus?.connected) {
        const res = await createGmailDraft({
          to: recipient || undefined,
          subject: followUp.subject,
          body: followUp.body,
        });
        setGmailDraftResult({
          ...res,
          filename: '5-day follow-up draft',
        });
        setGmailNotice(
          `Created 5-day follow-up Gmail draft (${followUp.suggestedDate}). Review and send in Gmail when ready.`
        );
        window.open(res.gmailDraftUrl, '_blank', 'noopener,noreferrer');
      } else {
        const followUpUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
          recipient
        )}&su=${encodeURIComponent(followUp.subject)}&body=${encodeURIComponent(
          followUp.body
        )}`;
        await tryCopySilent(
          `${recipient ? `To: ${recipient}\n` : ''}Subject: ${followUp.subject}\n\n${followUp.body}`
        );
        window.open(followUpUrl, '_blank', 'noopener,noreferrer');
        setGmailNotice(
          `Opened 5-day follow-up compose (${followUp.suggestedDate}) and copied the follow-up message.`
        );
      }
    } catch (err) {
      if (isEntitlementError(err)) {
        setEntitlementError(err);
      } else if (isGmailAuthError(err)) {
        const refreshedStatus = await fetchGmailStatus().catch(() => null);
        if (refreshedStatus) setGmailStatus(refreshedStatus);
        setError(err.message);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to create 5-day follow-up draft.'
        );
      }
    } finally {
      setCreatingFollowUp(false);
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
        ? markdownToPlainText(draftMarkdown)
        : activePacket.tailoredLatex
    : '';

  const activeExt =
    resumeFormat === 'markdown' ? 'md' : resumeFormat === 'text' ? 'txt' : 'tex';

  const activeResumeDownloadFilename = activePacket
    ? buildResumeFilename(
        candidateName,
        activePacket.company,
        activePacket.jobTitle,
        activeExt
      )
    : `resume.${activeExt}`;

  const safeSourceHref = safeHttpHref(
    activePacket?.sourceUrl || activePacket?.applicationLink
  );
  const safeLastDraftHref = safeHttpHref(activePacket?.lastGmailDraftUrl);

  async function handleSaveRadarPreferences(custom: Partial<RadarPreferences>) {
    const saved = await saveRadarPreferences(custom);
    setRadarPrefs(saved);
  }

  async function handleRemovePromptQa(idxToRemove: number) {
    if (!activePacket) return;
    const nextChecklist = activePacket.promptChecklist.filter(
      (_item, i) => i !== idxToRemove
    );
    setSaving(true);
    setError(null);
    try {
      const updated = await updateApplication(activePacket.id, {
        promptChecklist: nextChecklist,
      });
      setPackets((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setSaveNotice('Removed screening Q&A entry from packet.');
      setTimeout(() => setSaveNotice(null), 2000);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update checklist.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleRadarGenerateKit(job: RadarJobRecord) {
    const res = await generateRadarJobKit(job.id, job);
    setRadarJobs((prev) =>
      prev.some((j) => j.id === res.job.id)
        ? prev.map((j) => (j.id === res.job.id ? res.job : j))
        : [res.job, ...prev]
    );
    setPackets((prev) => [
      res.packet,
      ...prev.filter((p) => p.id !== res.packet.id),
    ]);
    setSelectedId(res.packet.id);
  }

  async function handleRadarUpdateJob(
    id: string,
    payload: UpdateRadarJobRequest
  ) {
    const updated = await updateRadarJob(id, payload);
    setRadarJobs((prev) =>
      prev.some((j) => j.id === updated.id)
        ? prev.map((j) => (j.id === updated.id ? updated : j))
        : [updated, ...prev]
    );
    if (updated.packetId) {
      const refreshedApps = await fetchApplications();
      setPackets(refreshedApps);
    }
  }

  const connectedEmail =
    gmailStatus?.accountEmail || authSession?.user?.email;

  return (
    <div
      className={
        activePacket && viewMode === 'studio'
          ? 'space-y-6 pb-24 lg:pb-0'
          : 'space-y-6'
      }
    >
      <section className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl space-y-1.5">
          <p className="font-mono text-xs font-medium uppercase tracking-wider text-[var(--accent-primary)]">
            Step 3 · ATS Alignment &amp; Application Packet
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            ATS Alignment &amp; Application Packets
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Verify grounding proof, export single-column ATS resumes, prepare Gmail drafts with your PDF attached, track application status, and review tailored interview talking points.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 self-start sm:self-end">
          <Link
            href="/radar"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
          >
            <Radar className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            <span>Job Radar</span>
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
          >
            <span>New Job Intake</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs<PacketsViewMode>
          layoutId="packets-view-mode"
          ariaLabel="Packets workspace view mode"
          value={viewMode}
          onChange={setViewMode}
          options={[
            { value: 'studio', label: 'Packet Studio', count: packets.length },
            {
              value: 'tracker',
              label: 'Application Tracker',
              count: radarJobs.length,
            },
          ]}
        />
      </div>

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
      ) : (
        <AnimatePresence mode="wait">
          {viewMode === 'tracker' ? (
            <motion.div
              key="packets-tracker-mode"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              <ApplicationTracker
                jobs={radarJobs}
                packets={packets}
                profile={profile}
                gmailStatus={gmailStatus}
                minThreshold={radarPrefs.minEligibilityThreshold}
                preferences={radarPrefs}
                onSavePreferences={handleSaveRadarPreferences}
                layoutIdPrefix="packets-tracker"
                onGenerateKit={handleRadarGenerateKit}
                onUpdateJob={handleRadarUpdateJob}
              />
            </motion.div>
          ) : (
            <motion.div
              key="packets-studio-mode"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              {!activePacket ? (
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
                {(searchQuery || statusFilter !== 'all') && (
                  <span className="tabular-nums font-mono text-[11px] text-[var(--text-muted)]">
                    {filteredPackets.length} shown
                  </span>
                )}
              </div>

              <div className="grid grid-cols-4 gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 text-center">
                <div>
                  <p className="text-[10px] text-[var(--text-muted)]">Ready</p>
                  <p className="tabular-nums font-mono text-xs font-bold text-[var(--text-primary)]">
                    {statusCounts.draft_ready + statusCounts.gmail_drafted}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-[var(--text-muted)]">Applied</p>
                  <p className="tabular-nums font-mono text-xs font-bold text-[var(--success)]">
                    {statusCounts.applied}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-[var(--text-muted)]">Follow-Up</p>
                  <p className="tabular-nums font-mono text-xs font-bold text-[var(--warning)]">
                    {statusCounts.follow_up_due}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-[var(--text-muted)]">Interview</p>
                  <p className="tabular-nums font-mono text-xs font-bold text-[var(--accent-primary)]">
                    {statusCounts.interview}
                  </p>
                </div>
              </div>

              {packets.length > 1 && (
                <div className="space-y-2.5">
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

                  <div
                    role="tablist"
                    aria-label="Filter packets by status"
                    className="flex w-full max-w-full flex-wrap items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1"
                  >
                    {(
                      [
                        { value: 'all', label: 'All' },
                        ...PACKET_STATUS_ORDER.map((s) => ({
                          value: s,
                          label: PACKET_STATUS_LABELS[s],
                        })),
                      ] as Array<{ value: StatusFilter; label: string }>
                    ).map((opt) => {
                      const active = statusFilter === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setStatusFilter(opt.value)}
                          className={`relative z-10 inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                            active
                              ? 'text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="packet-status-filter"
                              transition={{
                                type: 'spring',
                                stiffness: 400,
                                damping: 31,
                              }}
                              className="absolute inset-0 -z-10 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xs"
                            />
                          )}
                          <span>{opt.label}</span>
                          <span className="tabular-nums font-mono text-[10px] text-[var(--text-muted)]">
                            {statusCounts[opt.value]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {filteredPackets.length === 0 ? (
                <div className="space-y-2 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] p-4 text-center text-xs text-[var(--text-muted)]">
                  <p>No packets match the current filter.</p>
                  {(searchQuery || statusFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setStatusFilter('all');
                      }}
                      className="font-medium text-[var(--accent-primary)] hover:underline"
                    >
                      Reset filters
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredPackets.map((pkt) => {
                    const selected = pkt.id === activePacket.id;
                    const confirming = confirmDeleteId === pkt.id;
                    const pktStatus = normalizePacketStatus(pkt.status);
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
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                                {pkt.jobTitle}
                              </p>
                            </div>
                            <p className="truncate text-xs text-[var(--text-secondary)]">
                              {pkt.company}
                            </p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${getStatusBadgeClass(
                                  pktStatus
                                )}`}
                              >
                                {PACKET_STATUS_LABELS[pktStatus]}
                              </span>
                              <span className="tabular-nums font-mono text-[11px] text-[var(--text-muted)]">
                                Fit {pkt.ats.fitScore}% · ATS {pkt.ats.atsReadinessScore}%
                              </span>
                              {pkt.followUpDate && (
                                <span className="tabular-nums inline-flex items-center gap-1 rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                                  <Calendar className="h-2.5 w-2.5" />
                                  {pkt.followUpDate}
                                </span>
                              )}
                            </div>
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
                <div className="space-y-3 border-b border-[var(--border-subtle)] pb-4">
                  <div className="min-w-0 space-y-1.5">
                    <h2 className="break-words text-xl font-bold tracking-tight text-[var(--text-primary)] [overflow-wrap:anywhere]">
                      {activePacket.jobTitle}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
                        <Building2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        {activePacket.company}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        {activePacket.location} · {formatWorkModeLabel(activePacket.workMode)}
                      </span>
                      {formatEmploymentTypeLabel(activePacket.employmentType) && (
                        <span className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px]">
                          <Briefcase className="h-3 w-3 text-[var(--text-muted)]" />
                          {formatEmploymentTypeLabel(activePacket.employmentType)}
                        </span>
                      )}
                      {formatSeniorityLabel(activePacket.seniority) && (
                        <span className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px]">
                          {formatSeniorityLabel(activePacket.seniority)}
                        </span>
                      )}
                      {activePacket.salary && (
                        <span className="tabular-nums rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-primary)]">
                          {activePacket.salary}
                        </span>
                      )}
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
                      {safeLastDraftHref && (
                        <a
                          href={safeLastDraftHref}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[var(--success)] hover:underline"
                        >
                          <span>Last Gmail Draft</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 pt-0.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {activePacket.sourceLabel && (
                        <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 font-mono text-[11px] text-[var(--text-secondary)]">
                          {activePacket.sourceLabel}
                        </span>
                      )}
                      {activePacket.deliveryChannel === 'gmail_draft' && (
                        <span className="rounded-md border border-[var(--success)]/30 bg-[var(--success-bg)] px-2 py-1 font-mono text-[11px] font-medium text-[var(--success)]">
                          Gmail Draft Ready
                        </span>
                      )}
                      {activePacket.deliveryChannel === 'portal' && (
                        <span className="rounded-md border border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] px-2 py-1 font-mono text-[11px] font-medium text-[var(--accent-primary)]">
                          Portal Action Ready
                        </span>
                      )}
                      <span className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-1 font-mono text-xs text-[var(--text-secondary)]">
                        {activePacket.generationMode === 'gemini'
                          ? `AI Tailored (${activePacket.modelUsed || 'Pro'})`
                          : 'Grounded Standard'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={gmailStage !== 'idle'}
                        onClick={() =>
                          void handleOneClickPrepareGmailDraft({
                            switchToEmailTab: true,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
                      >
                        {gmailStage !== 'idle' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Paperclip className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {gmailStage === 'pdf'
                            ? 'Generating PDF...'
                            : gmailStage === 'draft'
                              ? 'Creating Draft...'
                              : 'Prepare Gmail Draft'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setKitTab('checklist')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                      >
                        <MessageSquarePlus className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                        <span>Custom Q&amp;A</span>
                      </button>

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
                              status: activeStatus,
                              followUpDate: draftFollowUpDate,
                              followUpNotes: draftFollowUpNotes,
                            })
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                      >
                        <FileArchive className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                        <span>Export Packet (.md)</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Packet Status Switcher & Pipeline Tracker Bar */}
                <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FileCheck2 className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          Application Status
                        </span>
                        {updatingStatus && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-primary)]" />
                        )}
                      </div>
                      {activePacket.appliedAt && (
                        <span className="tabular-nums rounded bg-[var(--success-bg)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--success)]">
                          Applied {formatShortTimestamp(activePacket.appliedAt)}
                        </span>
                      )}
                    </div>

                    <div
                      role="radiogroup"
                      aria-label="Packet application status"
                      className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1 sm:inline-flex sm:self-start sm:flex-nowrap"
                    >
                      {PACKET_STATUS_ORDER.map((statusOption) => {
                        const active = activeStatus === statusOption;
                        return (
                          <button
                            key={statusOption}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            disabled={updatingStatus}
                            onClick={() => void handleStatusChange(statusOption)}
                            className={`relative z-10 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                              active
                                ? 'text-[var(--text-primary)]'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="packet-status-pill"
                                transition={{
                                  type: 'spring',
                                  stiffness: 400,
                                  damping: 31,
                                }}
                                className="absolute inset-0 -z-10 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xs"
                              />
                            )}
                            {PACKET_STATUS_LABELS[statusOption]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Quick Pipeline Follow-Up Bar */}
                  <div className="grid grid-cols-1 gap-2 border-t border-[var(--border-subtle)] pt-2.5 sm:grid-cols-12">
                    <div className="space-y-1 sm:col-span-5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <label
                          htmlFor="header-follow-up-date"
                          className="text-[11px] font-semibold text-[var(--text-muted)]"
                        >
                          Follow-Up Date
                        </label>
                        <div className="flex items-center gap-1">
                          {todayIso &&
                            draftFollowUpDate &&
                            draftFollowUpDate <= todayIso && (
                              <span className="rounded bg-[var(--warning-bg)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--warning)]">
                                {draftFollowUpDate < todayIso
                                  ? 'Overdue'
                                  : 'Due Today'}
                              </span>
                            )}
                          <button
                            type="button"
                            onClick={() => setDraftFollowUpDate(addDaysIsoDate(5))}
                            className="tabular-nums rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]"
                          >
                            +5d
                          </button>
                          <button
                            type="button"
                            onClick={() => setDraftFollowUpDate(addDaysIsoDate(7))}
                            className="tabular-nums rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]"
                          >
                            +7d
                          </button>
                        </div>
                      </div>
                      <input
                        id="header-follow-up-date"
                        type="date"
                        value={draftFollowUpDate}
                        onChange={(e) => setDraftFollowUpDate(e.target.value)}
                        className="tabular-nums w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)]"
                      />
                    </div>

                    <div className="space-y-1 sm:col-span-5">
                      <label
                        htmlFor="header-follow-up-notes"
                        className="block text-[11px] font-semibold text-[var(--text-muted)]"
                      >
                        Pipeline Note
                      </label>
                      <input
                        id="header-follow-up-notes"
                        type="text"
                        value={draftFollowUpNotes}
                        onChange={(e) => setDraftFollowUpNotes(e.target.value)}
                        placeholder="Recruiter name, interview slot, portal ID..."
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                      />
                    </div>

                    <div className="flex items-end sm:col-span-2">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleSaveEdits()}
                        className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] disabled:opacity-60"
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>{saving ? 'Saving...' : 'Save Note'}</span>
                      </button>
                    </div>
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

                {activeMatchBreakdown && (
                  <MatchBreakdownCard
                    breakdown={activeMatchBreakdown}
                    fitScore={activePacket.ats.fitScore}
                    compact
                  />
                )}

                {/* Grounding Proof & Tailoring Diff Summary */}
                <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
                  <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]" />
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                          Grounding Proof &amp; Tailoring Diff
                        </h3>
                        <p className="text-xs text-[var(--text-muted)]">
                          Every tailored section traces back to verified resume items or GitHub repositories.
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0">
                      <SegmentedTabs
                        layoutId="packet-grounding-tabs"
                        ariaLabel="Grounding proof and diff views"
                        value={groundingTab}
                        onChange={setGroundingTab}
                        options={[
                          {
                            value: 'proof',
                            label: 'Grounding Proof',
                            count: effectiveGroundingProof.length,
                          },
                          {
                            value: 'diff',
                            label: 'Tailoring Diff',
                          },
                        ]}
                      />
                    </div>
                  </div>

                  <AnimatePresence mode="wait">
                    <motion.div
                      key={groundingTab}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                    >
                      {groundingTab === 'proof' ? (
                        <div className="space-y-2.5">
                          {effectiveGroundingProof.map((item) => (
                            <div
                              key={item.section}
                              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                                  {item.section}
                                </span>
                                <span className="tabular-nums rounded bg-[var(--success-bg)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--success)]">
                                  {item.verifiedCount} verified source
                                  {item.verifiedCount === 1 ? '' : 's'}
                                </span>
                              </div>
                              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                                {item.claimSummary}
                              </p>
                              {item.sources.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {item.sources.map((src, sIdx) => {
                                    const safeHref = safeHttpHref(src.url);
                                    const isGithub = src.sourceType === 'github_repo';
                                    const pillContent = (
                                      <>
                                        {isGithub ? (
                                          <Github className="h-3 w-3 shrink-0 text-[var(--accent-primary)]" />
                                        ) : (
                                          <FileText className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                                        )}
                                        <span className="font-semibold text-[var(--text-primary)]">
                                          {src.label}
                                        </span>
                                        <span className="text-[10px] text-[var(--text-muted)]">
                                          ({formatGroundingSourceLabel(src.sourceType)})
                                        </span>
                                        {safeHref && (
                                          <ExternalLink className="h-2.5 w-2.5 text-[var(--accent-primary)]" />
                                        )}
                                      </>
                                    );

                                    if (safeHref) {
                                      return (
                                        <a
                                          key={`${item.section}-src-${sIdx}`}
                                          href={safeHref}
                                          target="_blank"
                                          rel="noreferrer"
                                          title={src.detail}
                                          className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] hover:border-[var(--accent-primary)]"
                                        >
                                          {pillContent}
                                        </a>
                                      );
                                    }

                                    return (
                                      <span
                                        key={`${item.section}-src-${sIdx}`}
                                        title={src.detail}
                                        className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px]"
                                      >
                                        {pillContent}
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        effectiveDiffSummary && (
                          <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 text-xs">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <div className="space-y-1">
                                <p className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                                  <GitCompare className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                                  <span>Prioritized for Role</span>
                                </p>
                                <p className="text-[var(--text-secondary)]">
                                  <strong className="text-[var(--text-primary)]">
                                    Skills:
                                  </strong>{' '}
                                  {effectiveDiffSummary.prioritizedSkills.join(', ') ||
                                    'None'}
                                </p>
                                <p className="text-[var(--text-secondary)]">
                                  <strong className="text-[var(--text-primary)]">
                                    Projects:
                                  </strong>{' '}
                                  {effectiveDiffSummary.prioritizedProjects.join(', ') ||
                                    'None'}
                                </p>
                              </div>

                              <div className="space-y-1">
                                <p className="font-semibold text-[var(--text-primary)]">
                                  Honesty &amp; Exclusion Guardrails
                                </p>
                                <p className="text-[var(--text-secondary)]">
                                  <strong className="text-[var(--text-primary)]">
                                    Excluded Missing:
                                  </strong>{' '}
                                  {effectiveDiffSummary.excludedMissingSkills.join(
                                    ', '
                                  ) || 'None'}
                                </p>
                                <p className="text-[var(--text-secondary)]">
                                  <strong className="text-[var(--text-primary)]">
                                    Adjacent Framed:
                                  </strong>{' '}
                                  {effectiveDiffSummary.adjacentSkillsFramed.join(
                                    ', '
                                  ) || 'None'}
                                </p>
                              </div>
                            </div>

                            {effectiveDiffSummary.tailoredSummaryExcerpt && (
                              <div className="grid grid-cols-1 gap-2.5 border-t border-[var(--border-subtle)] pt-3 sm:grid-cols-2">
                                {effectiveDiffSummary.baseSummaryExcerpt && (
                                  <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                                    <p className="font-mono text-[10px] font-semibold uppercase text-[var(--text-muted)]">
                                      Base Profile Summary
                                    </p>
                                    <p className="mt-1 leading-relaxed text-[var(--text-secondary)]">
                                      {effectiveDiffSummary.baseSummaryExcerpt}
                                    </p>
                                  </div>
                                )}
                                <div className="rounded-md border border-[var(--accent-primary)]/25 bg-[var(--accent-soft)]/50 p-2.5">
                                  <p className="font-mono text-[10px] font-semibold uppercase text-[var(--accent-primary)]">
                                    Tailored Role Summary
                                  </p>
                                  <p className="mt-1 leading-relaxed text-[var(--text-primary)]">
                                    {effectiveDiffSummary.tailoredSummaryExcerpt}
                                  </p>
                                </div>
                              </div>
                            )}

                            <div className="border-t border-[var(--border-subtle)] pt-2.5">
                              <p className="mb-1 font-semibold text-[var(--text-primary)]">
                                ATS Formatting &amp; Cleanup Notes
                              </p>
                              <ul className="list-disc space-y-1 pl-4 text-[var(--text-secondary)]">
                                {[
                                  ...effectiveDiffSummary.formattingFixesApplied,
                                  ...activePacket.ats.formattingNotes,
                                  ...activePacket.groundingNotes,
                                ].map((note, idx) => (
                                  <li key={`diff-note-${idx}`}>{note}</li>
                                ))}
                              </ul>
                            </div>
                          </div>
                        )
                      )}
                    </motion.div>
                  </AnimatePresence>
                </div>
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
                    label: 'Portal Q&A',
                    count: activePacket.promptChecklist.length,
                  },
                  {
                    value: 'interview',
                    label: 'Interview Prep',
                    count: activeInterviewPrep?.likelyQuestions.length,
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
                                setDraftMarkdown(sanitizedPacketMarkdown);
                                setEditingMarkdown(false);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            >
                              Cancel
                            </button>
                          )}

                          {resumeFormat === 'markdown' && !editingMarkdown && (
                            <button
                              type="button"
                              aria-pressed={highlightChanges}
                              onClick={() => setHighlightChanges((prev) => !prev)}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                                highlightChanges
                                  ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                                  : 'border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                              }`}
                            >
                              <GitCompare className="h-3.5 w-3.5" />
                              <span>Highlight Changes</span>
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
                                activeResumeDownloadFilename,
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
                          ) : resumeFormat === 'markdown' && highlightChanges ? (
                            <ResumeDiffInspector
                              packet={activePacket}
                              profile={profile}
                              draftMarkdown={draftMarkdown}
                              bulletGrounding={effectiveBulletGrounding}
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
                      <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`h-2 w-2 rounded-full ${
                                gmailStatus?.connected
                                  ? 'bg-[var(--success)]'
                                  : 'bg-[var(--text-muted)]'
                              }`}
                            />
                            <span className="text-xs font-semibold text-[var(--text-primary)]">
                              {gmailStatus?.connected
                                ? connectedEmail
                                  ? `Gmail Ready (${connectedEmail})`
                                  : 'Gmail Connected (Drafts Only)'
                                : gmailStatus?.oauthConfigured
                                  ? authSession?.authenticated &&
                                    authSession.user?.provider === 'email_otp'
                                    ? 'Connect Gmail for 1-Click PDF Draft Attachment'
                                    : 'Sign in with Google for 1-Click PDF Draft Attachment'
                                  : 'Direct Gmail Drafts Not Configured (PDF Download + Compose)'}
                            </span>
                            {gmailStatus?.connected && (
                              <span className="rounded bg-[var(--success-bg)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--success)]">
                                gmail.compose
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[var(--text-secondary)]">
                            {gmailStatus?.connected
                              ? 'Creates a multipart/mixed Gmail draft with your PDF resume attached and opens it for review — never auto-sends.'
                              : gmailStatus?.oauthConfigured
                                ? authSession?.authenticated &&
                                  authSession.user?.provider === 'email_otp'
                                  ? 'Link your Gmail account with gmail.compose so 1-click draft creation attaches your tailored PDF resume while keeping your Email OTP workspace.'
                                  : 'Sign in once with Google so 1-click draft creation automatically attaches your tailored PDF resume without double login.'
                                : gmailStatus?.invalidEnvVars?.length
                                  ? `Google OAuth env var(s) have invalid format (${gmailStatus.invalidEnvVars.join(', ')}). Clicking below downloads your PDF resume, copies the draft, and opens Gmail compose cleanly.`
                                  : gmailStatus?.missingEnvVars?.length
                                    ? `Missing Google OAuth env var(s) (${gmailStatus.missingEnvVars.join(', ')}). Clicking below downloads your PDF resume, copies the draft, and opens Gmail compose cleanly.`
                                    : 'Google OAuth env vars are not set yet. Clicking below downloads your PDF resume, copies the draft, and opens Gmail compose cleanly.'}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {gmailStatus?.connected ? (
                            <button
                              type="button"
                              disabled={disconnectingGmail}
                              onClick={() => void handleDisconnectGmail()}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--danger)]/40 hover:text-[var(--danger)] disabled:opacity-60"
                            >
                              {disconnectingGmail ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <LogOut className="h-3.5 w-3.5" />
                              )}
                              <span>Disconnect Gmail</span>
                            </button>
                          ) : gmailStatus?.oauthConfigured ? (
                            <button
                              type="button"
                              disabled={connectingGmail}
                              onClick={() => void handleConnectGoogleForGmail()}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
                            >
                              {connectingGmail ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <ShieldCheck className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {connectingGmail
                                  ? 'Redirecting...'
                                  : authSession?.authenticated &&
                                      authSession.user?.provider === 'email_otp'
                                    ? 'Connect Gmail'
                                    : 'Sign in with Google'}
                              </span>
                            </button>
                          ) : !authSession?.authenticated ? (
                            <button
                              type="button"
                              onClick={() => requestOpenAuthModal()}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                            >
                              <Mail className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                              <span>Sign in</span>
                            </button>
                          ) : null}
                        </div>
                      </div>

                      {gmailNotice && (
                        <div className="flex items-start gap-2 rounded-lg border border-[var(--accent-primary)]/25 bg-[var(--accent-soft)] px-3 py-2.5 text-xs text-[var(--text-primary)]">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                          <span>{gmailNotice}</span>
                        </div>
                      )}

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
                              Optional — leave blank to fill in Gmail
                            </span>
                          )}
                        </div>
                        <input
                          id="email-recipient"
                          type="email"
                          value={draftEmailRecipient}
                          onChange={(e) => setDraftEmailRecipient(e.target.value)}
                          placeholder="hr@company.com (optional for draft creation)"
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

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3 py-2 text-xs text-[var(--text-secondary)]">
                        <div className="flex min-w-0 items-center gap-2">
                          <Paperclip className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                          <span className="font-medium text-[var(--text-primary)]">
                            PDF Attachment:
                          </span>
                          <span className="truncate font-mono text-[11px] text-[var(--text-primary)]">
                            {resumePdfFilename}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          Text-selectable ATS PDF
                        </span>
                      </div>

                      {gmailDraftResult && (
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--success)]/30 bg-[var(--success-bg)] px-3.5 py-2.5 text-xs text-[var(--success)]">
                          <span className="font-medium">
                            Downloaded{' '}
                            <span className="font-mono">{gmailDraftResult.filename}</span>{' '}
                            and created Gmail draft with PDF attached. Review and click Send in Gmail.
                          </span>
                          <a
                            href={gmailDraftResult.gmailDraftUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[var(--success)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                          >
                            <span>Open Draft in Gmail</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={gmailStage !== 'idle'}
                          onClick={() => void handleOneClickPrepareGmailDraft()}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold disabled:opacity-60 ${
                            gmailStatus?.connected || !gmailStatus?.oauthConfigured
                              ? 'bg-[var(--accent-primary)] text-white hover:bg-[var(--accent-hover)]'
                              : 'border border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white'
                          }`}
                        >
                          {gmailStage !== 'idle' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : gmailStatus?.connected ? (
                            <Paperclip className="h-3.5 w-3.5" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {gmailStage === 'pdf'
                              ? 'Generating PDF...'
                              : gmailStage === 'draft'
                                ? 'Creating Gmail Draft...'
                                : gmailStatus?.connected
                                  ? 'Download Resume + Create Gmail Draft & Open'
                                  : 'Download PDF + Open in Gmail'}
                          </span>
                        </button>

                        <a
                          href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
                            draftEmailRecipient.trim()
                          )}&su=${encodeURIComponent(
                            draftEmailSubject
                          )}&body=${encodeURIComponent(draftEmailBody)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>Open Gmail Compose</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>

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
                          disabled={creatingFollowUp}
                          onClick={() => void handleCreateFollowUpGmailDraft()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:opacity-60"
                        >
                          {creatingFollowUp ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Calendar className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                          )}
                          <span>Create 5-Day Follow-Up Gmail Draft</span>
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
                    <div className="space-y-4">
                      <PortalQuestionHelper
                        packet={activePacket}
                        profile={profile}
                        onAnswered={(updatedPacket) => {
                          setPackets((prev) =>
                            prev.map((item) =>
                              item.id === updatedPacket.id ? updatedPacket : item
                            )
                          );
                        }}
                        onCopy={copyValue}
                        copiedKey={copiedKey}
                      />

                      {activePacket.promptChecklist.length === 0 ? (
                        <p className="text-sm text-[var(--text-muted)]">
                          No screening prompt responses generated for this packet yet.
                        </p>
                      ) : (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="tabular-nums text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                              Saved Screening Q&amp;A ({activePacket.promptChecklist.length})
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                void copyValue(
                                  'chk-all',
                                  activePacket.promptChecklist
                                    .map((q) => `Q: ${q.prompt}\nA: ${q.answer}`)
                                    .join('\n\n')
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                            >
                              {copiedKey === 'chk-all' ? (
                                <Check className="h-3 w-3 text-[var(--success)]" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              <span>
                                {copiedKey === 'chk-all'
                                  ? 'Copied All'
                                  : 'Copy All Q&A'}
                              </span>
                            </button>
                          </div>

                          {activePacket.promptChecklist.map((item, idx) => (
                            <div
                              key={`prompt-${idx}`}
                              className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
                                  {item.prompt}
                                </h3>
                                <div className="flex shrink-0 items-center gap-1.5">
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
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => void handleRemovePromptQa(idx)}
                                    aria-label={`Remove answer for ${item.prompt}`}
                                    className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 text-[var(--text-muted)] hover:border-[var(--danger)]/40 hover:text-[var(--danger)] disabled:opacity-60"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              </div>
                              <p className="text-sm leading-relaxed text-[var(--text-primary)]">
                                {item.answer}
                              </p>
                              {item.evidenceUsed && item.evidenceUsed.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-2">
                                  <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                                    Evidence:
                                  </span>
                                  {item.evidenceUsed.map((ev, evIdx) => (
                                    <span
                                      key={`chk-${idx}-ev-${evIdx}`}
                                      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                                    >
                                      {ev.label}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {kitTab === 'interview' && activeInterviewPrep && (
                    <div className="space-y-6">
                      {/* Role Talking Points */}
                      <section className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 text-[var(--accent-primary)]" />
                            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                              Role Talking Points
                            </h3>
                          </div>
                          <span className="tabular-nums font-mono text-[11px] text-[var(--text-muted)]">
                            {activeInterviewPrep.talkingPoints.length} grounded points
                          </span>
                        </div>

                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          {activeInterviewPrep.talkingPoints.map((tp, idx) => (
                            <div
                              key={`tp-${idx}`}
                              className="flex flex-col justify-between space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5"
                            >
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                                    {tp.topic}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void copyValue(`tp-${idx}`, `${tp.topic}: ${tp.point}`)
                                    }
                                    aria-label={`Copy talking point ${tp.topic}`}
                                    className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                                  >
                                    {copiedKey === `tp-${idx}` ? (
                                      <Check className="h-3.5 w-3.5 text-[var(--success)]" />
                                    ) : (
                                      <Copy className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                </div>
                                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                                  {tp.point}
                                </p>
                              </div>
                              <p className="font-mono text-[10px] text-[var(--accent-primary)]">
                                Evidence: {tp.evidenceSource}
                              </p>
                            </div>
                          ))}
                        </div>
                      </section>

                      {/* Likely Interview Questions */}
                      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <MessageSquareText className="h-4 w-4 text-[var(--accent-primary)]" />
                            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                              Likely Interview Questions
                            </h3>
                          </div>
                          <span className="tabular-nums font-mono text-[11px] text-[var(--text-muted)]">
                            {activeInterviewPrep.likelyQuestions.length} role-specific
                          </span>
                        </div>

                        <div className="space-y-2.5">
                          {activeInterviewPrep.likelyQuestions.map((q, idx) => (
                            <div
                              key={`iq-${idx}`}
                              className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="space-y-1">
                                  <span className="inline-block rounded bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[var(--accent-primary)]">
                                    {q.focusArea}
                                  </span>
                                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                                    {q.question}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void copyValue(
                                      `iq-${idx}`,
                                      `${q.question}\nApproach: ${q.suggestedApproach}`
                                    )
                                  }
                                  className="inline-flex shrink-0 items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium hover:border-[var(--accent-primary)]"
                                >
                                  {copiedKey === `iq-${idx}` ? (
                                    <Check className="h-3 w-3 text-[var(--success)]" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                  <span>{copiedKey === `iq-${idx}` ? 'Copied' : 'Copy'}</span>
                                </button>
                              </div>
                              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                                <strong className="text-[var(--text-primary)]">
                                  Suggested Approach:
                                </strong>{' '}
                                {q.suggestedApproach}
                              </p>
                              {q.supportingEvidence && (
                                <p className="font-mono text-[11px] text-[var(--text-muted)]">
                                  Supporting proof: {q.supportingEvidence}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      </section>

                      {/* Interview & Follow-Up Notes */}
                      <section className="space-y-3 border-t border-[var(--border-subtle)] pt-5">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                              Interview &amp; Follow-Up Notes
                            </h3>
                            <p className="text-xs text-[var(--text-muted)]">
                              Track recruiter contacts, interview dates, and follow-up reminders with this packet.
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={updatingStatus || activeStatus === 'applied'}
                              onClick={() => void handleStatusChange('applied')}
                              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--success)] disabled:opacity-50"
                            >
                              Mark Applied
                            </button>
                            <button
                              type="button"
                              disabled={updatingStatus || activeStatus === 'follow_up_due'}
                              onClick={() => void handleStatusChange('follow_up_due')}
                              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--warning)] disabled:opacity-50"
                            >
                              Mark Follow-Up Due
                            </button>
                            <button
                              type="button"
                              disabled={updatingStatus || activeStatus === 'interview'}
                              onClick={() => void handleStatusChange('interview')}
                              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:opacity-50"
                            >
                              Mark Interview
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div className="space-y-1.5">
                            <label
                              htmlFor="follow-up-date"
                              className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]"
                            >
                              <Calendar className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                              <span>Follow-Up Target Date</span>
                            </label>
                            <input
                              id="follow-up-date"
                              type="date"
                              value={draftFollowUpDate}
                              onChange={(e) => setDraftFollowUpDate(e.target.value)}
                              className="tabular-nums w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs text-[var(--text-primary)]"
                            />
                          </div>

                          <div className="space-y-1.5 sm:col-span-2">
                            <label
                              htmlFor="follow-up-notes"
                              className="block text-xs font-semibold text-[var(--text-primary)]"
                            >
                              Application &amp; Interview Log
                            </label>
                            <textarea
                              id="follow-up-notes"
                              rows={4}
                              value={draftFollowUpNotes}
                              onChange={(e) => setDraftFollowUpNotes(e.target.value)}
                              placeholder="Log recruiter contact, submission confirmation, questions to ask, or follow-up timing..."
                              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                            />
                          </div>
                        </div>

                        {activeInterviewPrep.followUpAngles.length > 0 && (
                          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                            <p className="mb-1.5 text-xs font-semibold text-[var(--text-primary)]">
                              Suggested Follow-Up Questions to Ask
                            </p>
                            <ul className="list-disc space-y-1 pl-4 text-xs text-[var(--text-secondary)]">
                              {activeInterviewPrep.followUpAngles.map((angle, idx) => (
                                <li key={`fa-${idx}`}>{angle}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {gmailNotice && (
                          <div className="rounded-lg border border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs text-[var(--accent-primary)]">
                            {gmailNotice}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleSaveEdits()}
                            className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
                          >
                            <Save className="h-3.5 w-3.5" />
                            <span>{saving ? 'Saving...' : 'Save Notes & Follow-Up'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={creatingFollowUp}
                            onClick={() => void handleCreateFollowUpGmailDraft()}
                            className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:opacity-60"
                          >
                            {creatingFollowUp ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Calendar className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                            )}
                            <span>Create 5-Day Follow-Up Gmail Draft</span>
                          </button>
                        </div>
                      </section>
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </motion.div>
          </AnimatePresence>
        </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      )}

      {viewMode === 'studio' && activePacket && (
        <div className="lg:hidden fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]/95 px-3 py-2.5 backdrop-blur supports-[backdrop-filter]:bg-[var(--bg-canvas)]/85">
          <div className="mx-auto flex max-w-2xl items-center gap-2">
            <button
              type="button"
              disabled={gmailStage !== 'idle'}
              onClick={() =>
                void handleOneClickPrepareGmailDraft({ switchToEmailTab: true })
              }
              className="inline-flex min-h-[42px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {gmailStage !== 'idle' ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              ) : (
                <Paperclip className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="truncate">PDF &amp; Gmail Draft</span>
            </button>

            <button
              type="button"
              onClick={() => void copyValue('resume-mobile', activeResumeText)}
              className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
            >
              {copiedKey === 'resume-mobile' ? (
                <Check className="h-3.5 w-3.5 text-[var(--success)]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>
                {copiedKey === 'resume-mobile' ? 'Copied' : 'Copy Resume'}
              </span>
            </button>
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
