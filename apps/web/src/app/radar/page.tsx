'use client';

import {
  DEFAULT_RADAR_PREFERENCES,
  RADAR_EMPLOYMENT_TYPE_LABELS,
  RADAR_FEED_LABELS,
  RADAR_FEED_ORDER,
  RADAR_ROLE_FAMILY_LABELS,
  RADAR_SENIORITY_LABELS,
  type ApplicationPacket,
  type CandidateProfile,
  type GmailConnectionStatus,
  type RadarDecisionBucket,
  type RadarFeedId,
  type RadarJobRecord,
  type RadarPreferences,
  type RadarQueueItem,
  type RadarScanSummary,
  type RadarWorkModeOption,
  type UpdateRadarJobRequest,
} from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileText,
  Github,
  Loader2,
  Plus,
  Radar,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import { EntitlementNotice } from '@/components/EntitlementNotice';
import { Accordion } from '@/components/motion/Accordion';
import { ApplicationTracker } from '@/components/radar/ApplicationTracker';
import {
  addRadarQueueItem,
  AUTH_UPDATED_EVENT,
  fetchApplications,
  fetchGmailStatus,
  fetchProfile,
  fetchRadarState,
  generateRadarJobKit,
  ingestProfile,
  parseResumeFile,
  RADAR_UPDATED_EVENT,
  removeRadarQueueItem,
  saveRadarPreferences,
  triggerRadarScan,
  updateRadarJob,
} from '@/lib/api';
import { formatShortTimestamp } from '@/lib/brand';
import { isEntitlementError, type EntitlementError } from '@/lib/entitlements';

const SAMPLE_MASTER_RESUME = `Priya Nair
priya.nair@devmail.org | Bengaluru, India

## Summary
Full-Stack TypeScript engineer building production web applications, type-safe REST APIs, and accessible interfaces with React, Next.js, NestJS, and PostgreSQL.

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

const SAMPLE_DIRECT_EMAIL_JD = `Role: Full-Stack Product Engineer (Next.js / NestJS)
Company: OrbitStack Labs
Location: Remote (Worldwide)

We are hiring a Full-Stack Engineer to ship customer workflows and reliable backend services.

Requirements:
- Production experience with TypeScript, React, and Next.js App Router
- Backend REST API architecture using Node.js and NestJS
- PostgreSQL and Prisma schema modeling
- Clean Tailwind CSS UI engineering and Git workflows

Nice to have:
- Docker and GitHub Actions CI/CD

How to apply:
Send your tailored CV and portfolio to hiring@orbitstack.dev with role details.`;

function formatCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function JobRadarPage() {
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [parsingFile, setParsingFile] = useState(false);
  const [enqueuing, setEnqueuing] = useState(false);

  const [profile, setProfile] = useState<CandidateProfile | null>(null);
  const [preferences, setPreferences] = useState<RadarPreferences>(
    DEFAULT_RADAR_PREFERENCES
  );
  const [jobs, setJobs] = useState<RadarJobRecord[]>([]);
  const [packets, setPackets] = useState<ApplicationPacket[]>([]);
  const [queue, setQueue] = useState<RadarQueueItem[]>([]);
  const [lastScan, setLastScan] = useState<RadarScanSummary | null>(null);
  const [gmailStatus, setGmailStatus] = useState<GmailConnectionStatus | null>(null);

  const [setupOpen, setSetupOpen] = useState(true);
  const [githubUsername, setGithubUsername] = useState('');
  const [resumeText, setResumeText] = useState('');
  const [targetKeywordInput, setTargetKeywordInput] = useState('');
  const [excludedKeywordInput, setExcludedKeywordInput] = useState('');
  const [greenhouseInput, setGreenhouseInput] = useState('vercel');
  const [leverInput, setLeverInput] = useState('palantir');
  const [ashbyInput, setAshbyInput] = useState('linear');

  const [queueKind, setQueueKind] = useState<'jd' | 'url'>('jd');
  const [queueUrl, setQueueUrl] = useState('');
  const [queueText, setQueueText] = useState('');

  const [initialTab, setInitialTab] = useState<RadarDecisionBucket>('eligible');
  const [highlightedJobId, setHighlightedJobId] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [entitlementError, setEntitlementError] = useState<EntitlementError | null>(
    null
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [countdownSeconds, setCountdownSeconds] = useState<number>(0);
  const scanningRef = useRef(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search) {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      const jobParam = params.get('job');
      if (
        tabParam === 'applied' ||
        tabParam === 'eligible' ||
        tabParam === 'filtered'
      ) {
        setInitialTab(tabParam);
      }
      if (jobParam) {
        setHighlightedJobId(jobParam);
      }
    }
  }, []);

  const loadWorkspace = useCallback(() => {
    Promise.allSettled([
      fetchProfile(),
      fetchRadarState(),
      fetchApplications(),
      fetchGmailStatus(),
    ])
      .then(([profileRes, radarRes, appsRes, gmailRes]) => {
        if (profileRes.status === 'fulfilled') {
          const loadedProfile = profileRes.value;
          setProfile(loadedProfile);
          if (loadedProfile) {
            setGithubUsername(loadedProfile.githubUsername || '');
            setResumeText(loadedProfile.rawResumeText || '');
            setSetupOpen(false);
          } else {
            setSetupOpen(true);
          }
        }
        if (radarRes.status === 'fulfilled') {
          const state = radarRes.value;
          setPreferences(state.preferences);
          setJobs(state.jobs);
          setQueue(state.queue);
          setLastScan(state.lastScan);
          setGreenhouseInput(state.preferences.greenhouseBoards.join(', '));
          setLeverInput(state.preferences.leverBoards.join(', '));
          setAshbyInput(state.preferences.ashbyBoards.join(', '));
        }
        if (appsRes.status === 'fulfilled') setPackets(appsRes.value);
        if (gmailRes.status === 'fulfilled') setGmailStatus(gmailRes.value);
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    loadWorkspace();
    const syncRadar = () => {
      fetchRadarState()
        .then((state) => {
          setJobs(state.jobs);
          setQueue(state.queue);
          setLastScan(state.lastScan);
        })
        .catch(() => {
          // ignore offline cache sync
        });
      fetchApplications()
        .then(setPackets)
        .catch(() => {
          // ignore offline cache sync
        });
    };

    window.addEventListener(AUTH_UPDATED_EVENT, loadWorkspace);
    window.addEventListener(RADAR_UPDATED_EVENT, syncRadar);
    return () => {
      window.removeEventListener(AUTH_UPDATED_EVENT, loadWorkspace);
      window.removeEventListener(RADAR_UPDATED_EVENT, syncRadar);
    };
  }, [loadWorkspace]);

  const parsedPreferences = useMemo<RadarPreferences>(() => {
    const parseSlugs = (raw: string) =>
      raw
        .split(/[,\n]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => /^[a-z0-9_-]{1,64}$/.test(s));
    return {
      ...preferences,
      greenhouseBoards: parseSlugs(greenhouseInput),
      leverBoards: parseSlugs(leverInput),
      ashbyBoards: parseSlugs(ashbyInput),
    };
  }, [preferences, greenhouseInput, leverInput, ashbyInput]);

  const handleScanEligibleJobs = useCallback(async () => {
    if (scanningRef.current) return;
    if (!profile) {
      setSetupOpen(true);
      setError(
        'Save your Default Master Resume (or load the sample profile) before running Scan Eligible Jobs.'
      );
      return;
    }

    scanningRef.current = true;
    setScanning(true);
    setError(null);
    setEntitlementError(null);
    setStatusMessage(null);

    try {
      const savedPrefs = await saveRadarPreferences(parsedPreferences);
      setPreferences(savedPrefs);
      const res = await triggerRadarScan({
        profile,
        preferences: savedPrefs,
        queue,
        existingJobs: jobs,
      });
      setJobs(res.jobs);
      setQueue(res.queue);
      setLastScan(res.summary);
      if (Array.isArray(res.packets)) {
        setPackets(res.packets);
      } else {
        const refreshedApps = await fetchApplications();
        setPackets(refreshedApps);
      }
      setStatusMessage(
        `Scan complete: ${res.summary.eligibleCount} eligible role${
          res.summary.eligibleCount === 1 ? '' : 's'
        }, ${res.summary.autoGeneratedPackets} kit${
          res.summary.autoGeneratedPackets === 1 ? '' : 's'
        } drafted${
          res.summary.autoCreatedGmailDrafts > 0
            ? `, ${res.summary.autoCreatedGmailDrafts} Gmail draft${
                res.summary.autoCreatedGmailDrafts === 1 ? '' : 's'
              } created`
            : ''
        }.`
      );
    } catch (err) {
      if (isEntitlementError(err)) {
        setEntitlementError(err);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to scan eligible jobs right now.'
        );
      }
    } finally {
      scanningRef.current = false;
      setScanning(false);
    }
  }, [profile, parsedPreferences, queue, jobs]);

  // Optional scheduled/interval background scan while the Radar page is open
  useEffect(() => {
    if (!preferences.scheduledScanEnabled || !profile) {
      setCountdownSeconds(0);
      return;
    }

    const totalSeconds = Math.max(15, preferences.scheduledScanIntervalMinutes) * 60;
    setCountdownSeconds(totalSeconds);

    const timer = setInterval(() => {
      setCountdownSeconds((prev) => {
        if (prev <= 1) {
          void handleScanEligibleJobs();
          return totalSeconds;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [
    preferences.scheduledScanEnabled,
    preferences.scheduledScanIntervalMinutes,
    profile,
    handleScanEligibleJobs,
  ]);

  async function handleFileUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setError(null);
    setStatusMessage(null);
    setParsingFile(true);
    try {
      const parsed = await parseResumeFile(file);
      setResumeText(parsed.text);
      setStatusMessage(
        `Extracted ${parsed.charCount.toLocaleString()} characters from "${parsed.filename}". Click Save Default Master Resume to persist.`
      );
    } catch (err) {
      if (isEntitlementError(err)) {
        setEntitlementError(err);
      } else {
        setError(
          err instanceof Error ? err.message : 'Unable to parse uploaded file.'
        );
      }
    } finally {
      setParsingFile(false);
    }
  }

  async function handleSaveMasterResume(overrideResume?: string) {
    const effectiveResume =
      overrideResume !== undefined ? overrideResume : resumeText;
    if (!effectiveResume.trim() && !githubUsername.trim()) {
      setError('Paste your master resume or enter a GitHub username to save.');
      return;
    }

    setSavingProfile(true);
    setError(null);
    setEntitlementError(null);
    setStatusMessage(null);
    try {
      const res = await ingestProfile({
        resumeText: effectiveResume.trim() || undefined,
        githubUsername: githubUsername.trim() || undefined,
        setAsDefaultMaster: true,
      });
      setProfile(res.profile);
      if (res.profile.githubUsername) {
        setGithubUsername(res.profile.githubUsername);
      }
      if (res.profile.rawResumeText) {
        setResumeText(res.profile.rawResumeText);
      }
      setStatusMessage(
        `Saved Default Master Resume for ${res.profile.fullName} (${res.profile.skills.length} verified skills, ${res.profile.projects.length} projects).`
      );
    } catch (err) {
      if (isEntitlementError(err)) {
        setEntitlementError(err);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to save Default Master Resume.'
        );
      }
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSavePreferences(custom?: Partial<RadarPreferences>) {
    setSavingPrefs(true);
    setError(null);
    setStatusMessage(null);
    try {
      const saved = await saveRadarPreferences({
        ...parsedPreferences,
        ...custom,
      });
      setPreferences(saved);
      setStatusMessage(
        `Saved eligibility rules (${saved.minEligibilityThreshold}% threshold · ${saved.targetKeywords.length} target keywords).`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to save eligibility rules.'
      );
    } finally {
      setSavingPrefs(false);
    }
  }

  function addKeyword(
    kind: 'target' | 'excluded',
    rawValue: string
  ) {
    const clean = rawValue.trim();
    if (!clean) return;
    if (kind === 'target') {
      if (
        !preferences.targetKeywords.some(
          (k) => k.toLowerCase() === clean.toLowerCase()
        )
      ) {
        setPreferences((prev) => ({
          ...prev,
          targetKeywords: [...prev.targetKeywords, clean],
        }));
      }
      setTargetKeywordInput('');
    } else {
      if (
        !preferences.excludedKeywords.some(
          (k) => k.toLowerCase() === clean.toLowerCase()
        )
      ) {
        setPreferences((prev) => ({
          ...prev,
          excludedKeywords: [...prev.excludedKeywords, clean],
        }));
      }
      setExcludedKeywordInput('');
    }
  }

  function handleChipKeyDown(
    event: KeyboardEvent<HTMLInputElement>,
    kind: 'target' | 'excluded'
  ) {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      addKeyword(
        kind,
        kind === 'target' ? targetKeywordInput : excludedKeywordInput
      );
    }
  }

  function toggleWorkMode(mode: RadarWorkModeOption) {
    setPreferences((prev) => {
      const has = prev.workModes.includes(mode);
      if (has && prev.workModes.length === 1) return prev;
      return {
        ...prev,
        workModes: has
          ? prev.workModes.filter((m) => m !== mode)
          : [...prev.workModes, mode],
      };
    });
  }

  function toggleFeedSource(source: RadarFeedId) {
    setPreferences((prev) => {
      const has = prev.enabledSources.includes(source);
      if (has && prev.enabledSources.length === 1) return prev;
      return {
        ...prev,
        enabledSources: has
          ? prev.enabledSources.filter((s) => s !== source)
          : [...prev.enabledSources, source],
      };
    });
  }

  async function handleEnqueueJob() {
    setEnqueuing(true);
    setError(null);
    setStatusMessage(null);
    try {
      const nextQueue = await addRadarQueueItem({
        kind: queueKind,
        sourceUrl: queueKind === 'url' ? queueUrl : undefined,
        pastedText: queueKind === 'jd' ? queueText : undefined,
      });
      setQueue(nextQueue);
      setQueueUrl('');
      setQueueText('');
      setStatusMessage(
        'Added job to Radar scan queue. Click Scan Eligible Jobs to score and generate its kit.'
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to add item to queue.'
      );
    } finally {
      setEnqueuing(false);
    }
  }

  async function handleRemoveQueueItem(id: string) {
    const nextQueue = await removeRadarQueueItem(id);
    setQueue(nextQueue);
  }

  async function handleGenerateKit(job: RadarJobRecord) {
    const res = await generateRadarJobKit(job.id, job);
    setJobs((prev) =>
      prev.some((j) => j.id === res.job.id)
        ? prev.map((j) => (j.id === res.job.id ? res.job : j))
        : [res.job, ...prev]
    );
    setPackets((prev) => [
      res.packet,
      ...prev.filter((p) => p.id !== res.packet.id),
    ]);
  }

  async function handleUpdateJob(id: string, payload: UpdateRadarJobRequest) {
    const updated = await updateRadarJob(id, payload);
    setJobs((prev) =>
      prev.some((j) => j.id === updated.id)
        ? prev.map((j) => (j.id === updated.id ? updated : j))
        : [updated, ...prev]
    );
    if (updated.packetId) {
      const refreshedApps = await fetchApplications();
      setPackets(refreshedApps);
    }
  }

  const kpiCounts = useMemo(() => {
    const eligible = jobs.filter((j) => j.bucket === 'eligible').length;
    const newMatches = jobs.filter(
      (j) => j.bucket === 'eligible' && j.isNewInLastScan
    ).length;
    const ready = jobs.filter(
      (j) =>
        j.bucket === 'eligible' &&
        (j.actionStatus === 'gmail_draft_ready' ||
          j.actionStatus === 'portal_action_ready')
    ).length;
    const applied = jobs.filter((j) => j.bucket === 'applied').length;
    const filtered = jobs.filter((j) => j.bucket === 'filtered').length;
    return { eligible, newMatches, ready, applied, filtered };
  }, [jobs]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-xl space-y-1.5">
          <p className="font-mono text-xs font-medium uppercase tracking-wider text-[var(--accent-primary)]">
            Automated Discovery · Grounded Eligibility · Application Tracker
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            Job Radar &amp; Application Tracker
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Scan Remotive, Arbeitnow, Himalayas, Greenhouse, Lever, Ashby, and queued postings against your Default Master Resume. Eligible roles automatically get tailored ATS PDFs and human-reviewed drafts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs">
            <Clock className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            <label
              htmlFor="radar-auto-scan"
              className="font-medium text-[var(--text-secondary)]"
            >
              Auto-Scan
            </label>
            <select
              id="radar-auto-scan"
              value={
                preferences.scheduledScanEnabled
                  ? String(preferences.scheduledScanIntervalMinutes)
                  : 'off'
              }
              onChange={(e) => {
                const val = e.target.value;
                if (val === 'off') {
                  void handleSavePreferences({ scheduledScanEnabled: false });
                } else {
                  void handleSavePreferences({
                    scheduledScanEnabled: true,
                    scheduledScanIntervalMinutes: Number(val),
                  });
                }
              }}
              className="rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]"
            >
              <option value="off">Off</option>
              <option value="15">Every 15m</option>
              <option value="30">Every 30m</option>
              <option value="60">Every 60m</option>
            </select>
            {preferences.scheduledScanEnabled && countdownSeconds > 0 && (
              <span className="tabular-nums font-mono text-[11px] text-[var(--accent-primary)]">
                {formatCountdown(countdownSeconds)}
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={scanning}
            onClick={() => void handleScanEligibleJobs()}
            className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[var(--accent-hover)] disabled:opacity-60 sm:text-sm"
          >
            {scanning ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Radar className="h-4 w-4" />
            )}
            <span>{scanning ? 'Scanning Feeds...' : 'Scan Eligible Jobs'}</span>
          </button>

          <Link
            href="/packets"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
          >
            <span>Packet Studio</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </section>

      {/* Human-in-the-loop Safety Notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-xs text-[var(--text-secondary)]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]" />
        <p>
          <strong className="text-[var(--text-primary)]">
            Human-Confirmed Submission Policy:
          </strong>{' '}
          Eligible email roles save a{' '}
          <strong className="text-[var(--text-primary)]">Gmail Draft</strong>{' '}
          with your tailored single-column PDF attached (emails are never sent automatically). External web portals open with 1-click copy kits and never bypass portal CAPTCHAs or Terms of Service.
        </p>
      </div>

      {entitlementError && <EntitlementNotice error={entitlementError} />}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[var(--danger)]/25 bg-[var(--danger-bg)] p-4 text-xs text-[var(--danger)] sm:text-sm"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--success)]/25 bg-[var(--success-bg)] px-4 py-3 text-xs font-medium text-[var(--success)]"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{statusMessage}</span>
          </span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            aria-label="Dismiss status message"
            className="rounded p-0.5 opacity-80 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <section
        aria-label="Radar pipeline metrics"
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[var(--text-muted)]">
              Eligible Queue
            </p>
            {kpiCounts.newMatches > 0 && (
              <span className="tabular-nums rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent-primary)]">
                +{kpiCounts.newMatches} new
              </span>
            )}
          </div>
          <p className="tabular-nums mt-1 font-mono text-2xl font-bold text-[var(--text-primary)]">
            {kpiCounts.eligible}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 shadow-xs">
          <p className="text-xs font-medium text-[var(--text-muted)]">
            Draft / Portal Ready
          </p>
          <p className="tabular-nums mt-1 font-mono text-2xl font-bold text-[var(--accent-primary)]">
            {kpiCounts.ready}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 shadow-xs">
          <p className="text-xs font-medium text-[var(--text-muted)]">Applied</p>
          <p className="tabular-nums mt-1 font-mono text-2xl font-bold text-[var(--success)]">
            {kpiCounts.applied}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 shadow-xs">
          <p className="text-xs font-medium text-[var(--text-muted)]">
            Filtered / Skipped
          </p>
          <p className="tabular-nums mt-1 font-mono text-2xl font-bold text-[var(--text-secondary)]">
            {kpiCounts.filtered}
          </p>
        </div>
      </section>

      {/* Last Scan Audit Summary */}
      {lastScan && (
        <section
          aria-label="Last scan summary"
          className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[var(--text-primary)]">
                Last Scan:
              </span>
              <span className="tabular-nums font-mono text-[var(--text-secondary)]">
                {formatShortTimestamp(lastScan.scannedAt)}
              </span>
              <span
                title={
                  lastScan.scoringMode === 'gemini'
                    ? `Scored via ${lastScan.modelUsed || 'AI Model'}`
                    : 'Verified resume & GitHub skill matching'
                }
                className="rounded bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-primary)]"
              >
                {lastScan.scoringMode === 'gemini'
                  ? 'AI-Assisted Match'
                  : 'Verified Skill Match'}
              </span>
            </div>
            <div className="tabular-nums flex flex-wrap items-center gap-3 font-mono text-[11px] text-[var(--text-secondary)]">
              <span>{lastScan.totalDiscovered} discovered</span>
              <span>{lastScan.totalEvaluated} scored</span>
              {typeof lastScan.cachedScoresReused === 'number' &&
                lastScan.cachedScoresReused > 0 && (
                  <span>{lastScan.cachedScoresReused} cached</span>
                )}
              <span>{lastScan.autoGeneratedPackets} kits auto-drafted</span>
              {lastScan.highMatchAlertsCreated > 0 && (
                <span className="font-semibold text-[var(--success)]">
                  {lastScan.highMatchAlertsCreated} new 80%+ alerts
                </span>
              )}
            </div>
          </div>

          {lastScan.sourceStats.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {lastScan.sourceStats.map((stat) => (
                <span
                  key={stat.source}
                  title={stat.notice}
                  className={`tabular-nums rounded-md border px-2 py-0.5 font-mono text-[11px] ${
                    stat.status === 'ok'
                      ? 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                      : 'border-[var(--warning)]/30 bg-[var(--warning-bg)] text-[var(--warning)]'
                  }`}
                >
                  {stat.source}: {stat.fetched}
                </span>
              ))}
            </div>
          )}

          {lastScan.warnings.length > 0 && (
            <div className="space-y-1 rounded-lg border border-[var(--warning)]/25 bg-[var(--warning-bg)] px-3 py-2 text-[11px] text-[var(--warning)]">
              {lastScan.warnings.slice(0, 4).map((w) => (
                <p key={w}>{w}</p>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Master Resume & Eligibility Configuration */}
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xs">
        <button
          type="button"
          aria-expanded={setupOpen}
          onClick={() => setSetupOpen((prev) => !prev)}
          className="flex w-full items-center justify-between gap-3 rounded-xl px-5 py-4 text-left hover:bg-[var(--bg-subtle)]/40"
        >
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-[var(--accent-primary)]" />
              <h2 className="text-sm font-bold text-[var(--text-primary)] sm:text-base">
                Default Master Resume &amp; Eligibility Rules
              </h2>
              {profile ? (
                <span className="rounded bg-[var(--success-bg)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--success)]">
                  {profile.fullName} · {profile.skills.length} skills
                  {profile.githubUsername ? ` · @${profile.githubUsername}` : ''}
                </span>
              ) : (
                <span className="rounded bg-[var(--warning-bg)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--warning)]">
                  Required before first scan
                </span>
              )}
            </div>
            <p className="tabular-nums text-xs text-[var(--text-muted)]">
              Threshold {preferences.minEligibilityThreshold}% · {preferences.targetKeywords.length} target keywords · {preferences.workModes.join(', ')} · Max {preferences.maxAutoDraftsPerScan} auto-drafts/scan
            </p>
          </div>
          <motion.span
            animate={{ rotate: setupOpen ? 180 : 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="shrink-0 text-[var(--text-secondary)]"
          >
            <ChevronDown className="h-4 w-4" />
          </motion.span>
        </button>

        <AnimatePresence initial={false}>
          {setupOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              style={{ overflow: 'hidden' }}
            >
              <div className="grid grid-cols-1 gap-6 border-t border-[var(--border-subtle)] p-5 lg:grid-cols-12">
                {/* Left: Default Master Resume & GitHub */}
                <div className="space-y-4 lg:col-span-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      Default Master Resume &amp; GitHub
                    </h3>
                    <button
                      type="button"
                      disabled={savingProfile}
                      onClick={() => {
                        setResumeText(SAMPLE_MASTER_RESUME);
                        void handleSaveMasterResume(SAMPLE_MASTER_RESUME);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] disabled:opacity-60"
                    >
                      <FileText className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                      <span>Load Sample Master Resume</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="radar-github"
                      className="block text-xs font-medium text-[var(--text-primary)]"
                    >
                      GitHub Profile (optional — e.g. niloydiu or any public username)
                    </label>
                    <div className="relative">
                      <Github className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                      <input
                        id="radar-github"
                        type="text"
                        value={githubUsername}
                        onChange={(e) => setGithubUsername(e.target.value)}
                        placeholder="username or https://github.com/username"
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-2 pr-3 pl-9 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] hover:border-[var(--border-strong)]"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="radar-master-resume"
                        className="text-xs font-medium text-[var(--text-primary)]"
                      >
                        Master Resume Text
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]">
                        {parsingFile ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {parsingFile ? 'Extracting...' : 'Upload PDF / File'}
                        </span>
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
                      id="radar-master-resume"
                      rows={9}
                      value={resumeText}
                      onChange={(e) => setResumeText(e.target.value)}
                      placeholder="Paste your Default Master Resume text or upload a .pdf, .md, .tex, or .txt file..."
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-mono text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] hover:border-[var(--border-strong)]"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={savingProfile}
                    onClick={() => void handleSaveMasterResume()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60 sm:text-sm"
                  >
                    {savingProfile ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    <span>
                      {savingProfile
                        ? 'Saving Master Resume...'
                        : 'Save Default Master Resume'}
                    </span>
                  </button>
                </div>

                {/* Right: Eligibility Rules & Sources */}
                <div className="space-y-4 lg:col-span-6">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    Eligibility Rules &amp; Auto-Draft Controls
                  </h3>

                  {/* Target Keywords */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="radar-target-kw"
                      className="block text-xs font-medium text-[var(--text-primary)]"
                    >
                      Target Roles &amp; Keywords
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="radar-target-kw"
                        type="text"
                        value={targetKeywordInput}
                        onChange={(e) => setTargetKeywordInput(e.target.value)}
                        onKeyDown={(e) => handleChipKeyDown(e, 'target')}
                        placeholder="Add keyword (e.g. Next.js, NestJS) and press Enter"
                        className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                      />
                      <button
                        type="button"
                        onClick={() => addKeyword('target', targetKeywordInput)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {preferences.targetKeywords.map((kw) => (
                        <span
                          key={kw}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-primary)]/25 bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--accent-primary)]"
                        >
                          <span>{kw}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setPreferences((prev) => ({
                                ...prev,
                                targetKeywords: prev.targetKeywords.filter(
                                  (item) => item !== kw
                                ),
                              }))
                            }
                            aria-label={`Remove target keyword ${kw}`}
                            className="rounded p-0.5 hover:bg-[var(--accent-primary)] hover:text-white"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Threshold Slider & Work Mode */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="radar-threshold"
                          className="text-xs font-medium text-[var(--text-primary)]"
                        >
                          Min Eligibility Threshold
                        </label>
                        <span className="tabular-nums rounded bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-xs font-bold text-[var(--text-primary)]">
                          {preferences.minEligibilityThreshold}%
                        </span>
                      </div>
                      <input
                        id="radar-threshold"
                        type="range"
                        min={40}
                        max={95}
                        step={1}
                        value={preferences.minEligibilityThreshold}
                        onChange={(e) =>
                          setPreferences((prev) => ({
                            ...prev,
                            minEligibilityThreshold: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium text-[var(--text-primary)]">
                        Work Mode
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {(['remote', 'hybrid', 'onsite'] as RadarWorkModeOption[]).map(
                          (mode) => {
                            const active = preferences.workModes.includes(mode);
                            return (
                              <button
                                key={mode}
                                type="button"
                                aria-pressed={active}
                                onClick={() => toggleWorkMode(mode)}
                                className={`rounded-lg border px-2.5 py-1 text-xs font-medium capitalize ${
                                  active
                                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                                }`}
                              >
                                {mode === 'onsite' ? 'On-site' : mode}
                              </button>
                            );
                          }
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Excluded Keywords */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="radar-excluded-kw"
                      className="block text-xs font-medium text-[var(--text-primary)]"
                    >
                      Excluded Keywords (optional)
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="radar-excluded-kw"
                        type="text"
                        value={excludedKeywordInput}
                        onChange={(e) => setExcludedKeywordInput(e.target.value)}
                        onKeyDown={(e) => handleChipKeyDown(e, 'excluded')}
                        placeholder="Add keyword to skip (e.g. PHP, WordPress, Unpaid)"
                        className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                      />
                      <button
                        type="button"
                        onClick={() => addKeyword('excluded', excludedKeywordInput)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                    {preferences.excludedKeywords.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {preferences.excludedKeywords.map((kw) => (
                          <span
                            key={kw}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--danger)]"
                          >
                            <span>{kw}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setPreferences((prev) => ({
                                  ...prev,
                                  excludedKeywords: prev.excludedKeywords.filter(
                                    (item) => item !== kw
                                  ),
                                }))
                              }
                              aria-label={`Remove excluded keyword ${kw}`}
                              className="rounded p-0.5 hover:bg-[var(--danger)] hover:text-white"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Auto-Draft Settings */}
                  <div className="space-y-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="radar-max-drafts"
                        className="font-medium text-[var(--text-primary)]"
                      >
                        Max Auto-Draft Kits per Scan
                      </label>
                      <select
                        id="radar-max-drafts"
                        value={preferences.maxAutoDraftsPerScan}
                        onChange={(e) =>
                          setPreferences((prev) => ({
                            ...prev,
                            maxAutoDraftsPerScan: Number(e.target.value),
                          }))
                        }
                        className="tabular-nums rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-xs font-semibold text-[var(--text-primary)]"
                      >
                        {[1, 2, 3, 5].map((n) => (
                          <option key={n} value={n}>
                            Top {n}
                          </option>
                        ))}
                      </select>
                    </div>

                    <label className="flex items-start gap-2 text-[var(--text-secondary)]">
                      <input
                        type="checkbox"
                        checked={preferences.autoGenerateKits}
                        onChange={(e) =>
                          setPreferences((prev) => ({
                            ...prev,
                            autoGenerateKits: e.target.checked,
                          }))
                        }
                        className="mt-0.5 accent-[var(--accent-primary)]"
                      />
                      <span>
                        Automatically generate single-column ATS PDF, cover note &amp; screening answers for top matches
                      </span>
                    </label>

                    <label className="flex items-start gap-2 text-[var(--text-secondary)]">
                      <input
                        type="checkbox"
                        checked={preferences.autoDraftGmail}
                        onChange={(e) =>
                          setPreferences((prev) => ({
                            ...prev,
                            autoDraftGmail: e.target.checked,
                          }))
                        }
                        className="mt-0.5 accent-[var(--accent-primary)]"
                      />
                      <span>
                        Create Gmail Draft (with PDF attached) when direct email exists ·{' '}
                        <strong className="text-[var(--text-primary)]">
                          {gmailStatus?.connected
                            ? `Connected (${gmailStatus.accountEmail || 'Gmail'})`
                            : 'Connect Google / Gmail on Packets to sync'}
                        </strong>
                      </span>
                    </label>
                  </div>

                  {/* Public Feed Sources & Custom Boards */}
                  <Accordion
                    title="Public Job Feeds & Custom ATS Boards"
                    subtitle={`${preferences.enabledSources.length} sources active`}
                  >
                    <div className="space-y-3 text-xs">
                      <div className="grid grid-cols-2 gap-2">
                        {RADAR_FEED_ORDER.map((sourceId) => (
                          <label
                            key={sourceId}
                            className="flex items-center gap-2 text-[var(--text-primary)]"
                          >
                            <input
                              type="checkbox"
                              checked={preferences.enabledSources.includes(sourceId)}
                              onChange={() => toggleFeedSource(sourceId)}
                              className="accent-[var(--accent-primary)]"
                            />
                            <span>{RADAR_FEED_LABELS[sourceId]}</span>
                          </label>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <div className="space-y-1">
                          <label
                            htmlFor="gh-boards"
                            className="block text-[11px] font-medium text-[var(--text-muted)]"
                          >
                            Greenhouse Slugs
                          </label>
                          <input
                            id="gh-boards"
                            type="text"
                            value={greenhouseInput}
                            onChange={(e) => setGreenhouseInput(e.target.value)}
                            placeholder="vercel"
                            className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 font-mono text-[11px]"
                          />
                        </div>
                        <div className="space-y-1">
                          <label
                            htmlFor="lever-boards"
                            className="block text-[11px] font-medium text-[var(--text-muted)]"
                          >
                            Lever Slugs
                          </label>
                          <input
                            id="lever-boards"
                            type="text"
                            value={leverInput}
                            onChange={(e) => setLeverInput(e.target.value)}
                            placeholder="palantir"
                            className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 font-mono text-[11px]"
                          />
                        </div>
                        <div className="space-y-1">
                          <label
                            htmlFor="ashby-boards"
                            className="block text-[11px] font-medium text-[var(--text-muted)]"
                          >
                            Ashby Slugs
                          </label>
                          <input
                            id="ashby-boards"
                            type="text"
                            value={ashbyInput}
                            onChange={(e) => setAshbyInput(e.target.value)}
                            placeholder="linear"
                            className="w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 font-mono text-[11px]"
                          />
                        </div>
                      </div>
                    </div>
                  </Accordion>

                  {(preferences.employmentTypes.length > 0 ||
                    preferences.locations.length > 0 ||
                    preferences.roleFamilies.length > 0 ||
                    preferences.techStacks.length > 0 ||
                    preferences.seniorityLevels.length > 0 ||
                    preferences.excludedCompanies.length > 0 ||
                    preferences.remoteBangladeshOnly) && (
                    <div className="space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-[11px]">
                      <p className="font-semibold text-[var(--text-primary)]">
                        Active Multi-Select Scan Rules
                      </p>
                      <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                        {preferences.employmentTypes.map((e) => (
                          <span
                            key={`sr-emp-${e}`}
                            className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[var(--text-secondary)]"
                          >
                            {RADAR_EMPLOYMENT_TYPE_LABELS[e]}
                          </span>
                        ))}
                        {preferences.locations.map((loc) => (
                          <span
                            key={`sr-loc-${loc}`}
                            className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[var(--text-secondary)]"
                          >
                            {loc}
                          </span>
                        ))}
                        {preferences.remoteBangladeshOnly && (
                          <span className="rounded border border-[var(--accent-primary)]/30 bg-[var(--accent-soft)] px-2 py-0.5 text-[var(--accent-primary)]">
                            Remote from Bangladesh
                          </span>
                        )}
                        {preferences.roleFamilies.map((rf) => (
                          <span
                            key={`sr-rf-${rf}`}
                            className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[var(--text-secondary)]"
                          >
                            {RADAR_ROLE_FAMILY_LABELS[rf]}
                          </span>
                        ))}
                        {preferences.techStacks.map((st) => (
                          <span
                            key={`sr-st-${st}`}
                            className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[var(--text-secondary)]"
                          >
                            {st}
                          </span>
                        ))}
                        {preferences.seniorityLevels.map((sr) => (
                          <span
                            key={`sr-sr-${sr}`}
                            className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[var(--text-secondary)]"
                          >
                            {RADAR_SENIORITY_LABELS[sr]}
                          </span>
                        ))}
                        {preferences.excludedCompanies.map((co) => (
                          <span
                            key={`sr-co-${co}`}
                            className="rounded border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-2 py-0.5 text-[var(--danger)]"
                          >
                            Skip: {co}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={savingPrefs}
                    onClick={() => void handleSavePreferences()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] disabled:opacity-60 sm:text-sm"
                  >
                    {savingPrefs ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4 text-[var(--accent-primary)]" />
                    )}
                    <span>
                      {savingPrefs
                        ? 'Saving Rules...'
                        : 'Save Eligibility Rules'}
                    </span>
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* Queue Pasted JDs / URLs */}
      <Accordion
        title="Queue Pasted JDs & Job URLs for Radar Scan"
        subtitle={`${queue.length} queued item${queue.length === 1 ? '' : 's'} included alongside public feeds`}
      >
        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5">
              <button
                type="button"
                onClick={() => setQueueKind('jd')}
                className={`rounded-md px-3 py-1 text-xs font-medium ${
                  queueKind === 'jd'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Paste Job Description
              </button>
              <button
                type="button"
                onClick={() => setQueueKind('url')}
                className={`rounded-md px-3 py-1 text-xs font-medium ${
                  queueKind === 'url'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Queue Public Job URL
              </button>
            </div>

            {queueKind === 'jd' && (
              <button
                type="button"
                onClick={() => setQueueText(SAMPLE_DIRECT_EMAIL_JD)}
                className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
              >
                Load Sample Email-Apply Role
              </button>
            )}
          </div>

          {queueKind === 'jd' ? (
            <textarea
              rows={5}
              value={queueText}
              onChange={(e) => setQueueText(e.target.value)}
              aria-label="Paste job description to queue"
              placeholder="Paste a job description (including any direct HR email) to evaluate during your next Scan Eligible Jobs..."
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
          ) : (
            <input
              type="url"
              value={queueUrl}
              onChange={(e) => setQueueUrl(e.target.value)}
              aria-label="Job URL to queue"
              placeholder="https://boards.greenhouse.io/... or public careers URL"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
          )}

          <div className="flex items-center justify-end">
            <button
              type="button"
              disabled={enqueuing}
              onClick={() => void handleEnqueueJob()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {enqueuing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              <span>Add to Scan Queue</span>
            </button>
          </div>

          {queue.length > 0 && (
            <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-3">
              {queue.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-[var(--text-primary)]">
                      {item.label}
                    </p>
                    <p className="tabular-nums font-mono text-[11px] text-[var(--text-muted)]">
                      {item.kind === 'url' ? 'URL' : 'Pasted JD'} ·{' '}
                      {item.scannedAt
                        ? `Scanned ${formatShortTimestamp(item.scannedAt)}`
                        : 'Pending scan'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRemoveQueueItem(item.id)}
                    aria-label={`Remove ${item.label} from queue`}
                    className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Accordion>

      {/* Three-Tab Application Tracker */}
      {loading ? (
        <div
          aria-label="Loading Application Tracker"
          className="h-64 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
        />
      ) : (
        <ApplicationTracker
          jobs={jobs}
          packets={packets}
          profile={profile}
          gmailStatus={gmailStatus}
          minThreshold={preferences.minEligibilityThreshold}
          preferences={preferences}
          onSavePreferences={handleSavePreferences}
          layoutIdPrefix="radar-tracker"
          initialTab={initialTab}
          highlightedJobId={highlightedJobId}
          onGenerateKit={handleGenerateKit}
          onUpdateJob={handleUpdateJob}
          onScanClick={() => void handleScanEligibleJobs()}
        />
      )}
    </div>
  );
}
