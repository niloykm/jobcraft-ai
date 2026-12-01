'use client';

import {
  DEFAULT_RADAR_PREFERENCES,
  EMPTY_RADAR_CLIENT_FILTERS,
  evaluateRadarFilters,
  type ApplicationPacket,
  type CandidateProfile,
  type GmailConnectionStatus,
  type JobSearchProviderInfo,
  type RadarJobRecord,
  type RadarMultiSelectFilters,
  type RadarPreferences,
  type RadarQueueItem,
  type RadarScanSummary,
  type UpdateRadarJobRequest,
} from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
  FileText,
  Filter,
  Loader2,
  Radar,
  SlidersHorizontal,
  UserCheck,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { EntitlementNotice } from '@/components/EntitlementNotice';
import { SegmentedTabs } from '@/components/motion/SegmentedTabs';
import {
  MasterResumeDrawer,
  SAMPLE_RADAR_RESUME,
} from '@/components/radar/MasterResumeDrawer';
import { PasteJobDrawer } from '@/components/radar/PasteJobDrawer';
import { RadarFilterScanBar } from '@/components/radar/RadarFilterScanBar';
import { RadarJobCard } from '@/components/radar/RadarJobCard';
import { RadarSkeletonCards } from '@/components/radar/RadarSkeletonCards';
import { RadarSourcesDrawer } from '@/components/radar/RadarSourcesDrawer';
import {
  addRadarQueueItem,
  AUTH_UPDATED_EVENT,
  fetchApplications,
  fetchGmailStatus,
  fetchProfile,
  fetchRadarState,
  generateRadarJobKit,
  ingestProfile,
  RADAR_UPDATED_EVENT,
  readCachedApplications,
  readCachedLastRadarScan,
  readCachedRadarJobs,
  readCachedRadarPreferences,
  readCachedRadarQueue,
  removeRadarQueueItem,
  saveRadarPreferences,
  triggerRadarScan,
  updateRadarJob,
} from '@/lib/api';
import { formatShortTimestamp } from '@/lib/brand';
import { isEntitlementError, type EntitlementError } from '@/lib/entitlements';

type RadarPageTab = 'eligible' | 'saved' | 'applied' | 'filtered';
type RadarSortOrder = 'score' | 'newest';

function filtersFromPreferences(prefs: RadarPreferences): RadarMultiSelectFilters {
  return {
    workModes: prefs.workModes.length >= 3 ? [] : [...prefs.workModes],
    employmentTypes: [...(prefs.employmentTypes ?? [])],
    locations: [...(prefs.locations ?? [])],
    roleFamilies: [...(prefs.roleFamilies ?? [])],
    techStacks: [...(prefs.techStacks ?? [])],
    seniorityLevels: [...(prefs.seniorityLevels ?? [])],
    excludedKeywords: [...(prefs.excludedKeywords ?? [])],
    excludedCompanies: [...(prefs.excludedCompanies ?? [])],
    minSalaryUsd: prefs.minSalaryUsd ?? null,
    postedWithinDays: prefs.postedWithinDays ?? null,
    remoteBangladeshOnly: Boolean(prefs.remoteBangladeshOnly),
  };
}

function getSourceBadgeTone(status: string): string {
  if (status === 'ok') {
    return 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]';
  }
  if (status === 'unconfigured' || status === 'rate_limited') {
    return 'border-[var(--warning)]/30 bg-[var(--warning-bg)] text-[var(--warning)]';
  }
  return 'border-[var(--danger)]/25 bg-[var(--danger-bg)] text-[var(--danger)]';
}

function formatSourceStatText(stat: {
  source: string;
  fetched: number;
  status: string;
}): string {
  if (stat.status === 'ok') return `${stat.source}: ${stat.fetched}`;
  if (stat.status === 'unconfigured') return `${stat.source}: Setup needed`;
  if (stat.status === 'rate_limited') return `${stat.source}: Rate-limited`;
  return `${stat.source}: Unavailable`;
}

export default function JobRadarPage() {
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  const [profile, setProfile] = useState<CandidateProfile | null>(null);
  const [preferences, setPreferences] = useState<RadarPreferences>(
    DEFAULT_RADAR_PREFERENCES
  );
  const [filters, setFilters] = useState<RadarMultiSelectFilters>({
    ...EMPTY_RADAR_CLIENT_FILTERS,
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [minThreshold, setMinThreshold] = useState(
    DEFAULT_RADAR_PREFERENCES.minEligibilityThreshold
  );
  const [sortOrder, setSortOrder] = useState<RadarSortOrder>('score');

  const [jobs, setJobs] = useState<RadarJobRecord[]>([]);
  const [packets, setPackets] = useState<ApplicationPacket[]>([]);
  const [queue, setQueue] = useState<RadarQueueItem[]>([]);
  const [providers, setProviders] = useState<JobSearchProviderInfo[]>([]);
  const [lastScan, setLastScan] = useState<RadarScanSummary | null>(null);
  const [gmailStatus, setGmailStatus] = useState<GmailConnectionStatus | null>(
    null
  );

  const [activeTab, setActiveTab] = useState<RadarPageTab>('eligible');
  const [highlightedJobId, setHighlightedJobId] = useState<string | null>(null);

  const [pasteDrawerOpen, setPasteDrawerOpen] = useState(false);
  const [sourcesDrawerOpen, setSourcesDrawerOpen] = useState(false);
  const [resumeDrawerOpen, setResumeDrawerOpen] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [entitlementError, setEntitlementError] =
    useState<EntitlementError | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const scanningRef = useRef(false);
  const hydratedFiltersRef = useRef(false);
  const isMountedRef = useRef(true);
  const loadAbortRef = useRef<AbortController | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search) {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      const jobParam = params.get('job');
      if (
        tabParam === 'applied' ||
        tabParam === 'eligible' ||
        tabParam === 'filtered' ||
        tabParam === 'saved'
      ) {
        setActiveTab(tabParam);
      }
      if (jobParam) {
        setHighlightedJobId(jobParam);
      }
    }
  }, []);

  const loadWorkspace = useCallback(() => {
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    const { signal } = controller;

    Promise.allSettled([
      fetchProfile({ signal }),
      fetchRadarState({ signal }),
      fetchApplications({ signal }),
      fetchGmailStatus({ signal }),
    ])
      .then(([profileRes, radarRes, appsRes, gmailRes]) => {
        if (!isMountedRef.current || signal.aborted) return;
        if (profileRes.status === 'fulfilled') {
          setProfile(profileRes.value);
        }
        if (radarRes.status === 'fulfilled') {
          const state = radarRes.value;
          setPreferences(state.preferences);
          setMinThreshold(state.preferences.minEligibilityThreshold);
          if (!hydratedFiltersRef.current) {
            setFilters(filtersFromPreferences(state.preferences));
            hydratedFiltersRef.current = true;
          }
          setJobs(state.jobs);
          setQueue(state.queue);
          setLastScan(state.lastScan);
          if (state.providers) setProviders(state.providers);
        }
        if (appsRes.status === 'fulfilled') setPackets(appsRes.value);
        if (gmailRes.status === 'fulfilled') setGmailStatus(gmailRes.value);
      })
      .finally(() => {
        if (isMountedRef.current && !signal.aborted) {
          setLoading(false);
        }
      });
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    loadWorkspace();

    const syncRadar = () => {
      if (!isMountedRef.current) return;
      setJobs(readCachedRadarJobs());
      setQueue(readCachedRadarQueue());
      setLastScan(readCachedLastRadarScan());
      setPreferences(readCachedRadarPreferences());
      setPackets(readCachedApplications());
    };

    window.addEventListener(AUTH_UPDATED_EVENT, loadWorkspace);
    window.addEventListener(RADAR_UPDATED_EVENT, syncRadar);
    return () => {
      isMountedRef.current = false;
      loadAbortRef.current?.abort();
      scanAbortRef.current?.abort();
      scanningRef.current = false;
      window.removeEventListener(AUTH_UPDATED_EVENT, loadWorkspace);
      window.removeEventListener(RADAR_UPDATED_EVENT, syncRadar);
    };
  }, [loadWorkspace]);

  useEffect(() => {
    if (!highlightedJobId) return;
    const match = jobs.find((j) => j.id === highlightedJobId);
    if (match) {
      setActiveTab(match.bucket);
    }
  }, [highlightedJobId, jobs]);

  const handleScanJobs = useCallback(
    async (overrides?: {
      queue?: RadarQueueItem[];
      sourcesOverride?: RadarPreferences['enabledSources'];
    }) => {
      if (scanningRef.current) return;
      if (!profile) {
        setResumeDrawerOpen(true);
        setError(
          'Add your master resume or load the sample profile before scanning jobs.'
        );
        return;
      }

      const controller = new AbortController();
      scanAbortRef.current?.abort();
      scanAbortRef.current = controller;
      scanningRef.current = true;
      setScanning(true);
      setError(null);
      setEntitlementError(null);
      setStatusMessage(null);

      try {
        const mergedPrefs: RadarPreferences = {
          ...preferences,
          workModes:
            filters.workModes.length > 0
              ? filters.workModes
              : ['remote', 'hybrid', 'onsite'],
          employmentTypes: filters.employmentTypes,
          locations: filters.locations,
          roleFamilies: filters.roleFamilies,
          techStacks: filters.techStacks,
          seniorityLevels: filters.seniorityLevels,
          excludedKeywords: filters.excludedKeywords,
          excludedCompanies: filters.excludedCompanies,
          minSalaryUsd: filters.minSalaryUsd ?? null,
          postedWithinDays: filters.postedWithinDays ?? null,
          remoteBangladeshOnly: Boolean(filters.remoteBangladeshOnly),
          minEligibilityThreshold: minThreshold,
        };

        const savedPrefs = overrides?.sourcesOverride
          ? preferences
          : await saveRadarPreferences(mergedPrefs);
        if (!isMountedRef.current || controller.signal.aborted) return;
        setPreferences(savedPrefs);

        const res = await triggerRadarScan({
          profile,
          preferences: savedPrefs,
          queue: overrides?.queue ?? queue,
          existingJobs: jobs,
          sourcesOverride: overrides?.sourcesOverride,
          signal: controller.signal,
        });
        if (!isMountedRef.current || controller.signal.aborted) return;

        setJobs(res.jobs);
        setQueue(res.queue);
        setLastScan(res.summary);
        if (res.providers) setProviders(res.providers);

        if (Array.isArray(res.packets)) {
          setPackets(res.packets);
        } else {
          const refreshedApps = await fetchApplications({
            signal: controller.signal,
          });
          if (!isMountedRef.current || controller.signal.aborted) return;
          setPackets(refreshedApps);
        }

        setStatusMessage(
          `Found ${res.summary.eligibleCount} match${
            res.summary.eligibleCount === 1 ? '' : 'es'
          } across ${res.summary.totalEvaluated} scored role${
            res.summary.totalEvaluated === 1 ? '' : 's'
          }.`
        );
      } catch (err) {
        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          return;
        }
        if (isEntitlementError(err)) {
          setEntitlementError(err);
        } else {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to scan jobs right now.'
          );
        }
      } finally {
        scanningRef.current = false;
        if (scanAbortRef.current === controller) {
          scanAbortRef.current = null;
        }
        if (isMountedRef.current) {
          setScanning(false);
        }
      }
    },
    [profile, preferences, filters, minThreshold, queue, jobs]
  );

  async function handleSaveMasterProfile(payload: {
    resumeText?: string;
    githubUsername?: string;
  }) {
    setSavingProfile(true);
    setError(null);
    setEntitlementError(null);
    try {
      const res = await ingestProfile({
        resumeText: payload.resumeText,
        githubUsername: payload.githubUsername,
        setAsDefaultMaster: true,
      });
      setProfile(res.profile);
      setStatusMessage(
        `Saved profile for ${res.profile.fullName} (${res.profile.skills.length} verified skills).`
      );
    } catch (err) {
      if (isEntitlementError(err)) {
        setEntitlementError(err);
      }
      throw err;
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSavePreferences(custom: Partial<RadarPreferences>) {
    const saved = await saveRadarPreferences({
      ...preferences,
      ...custom,
    });
    setPreferences(saved);
    if (custom.minEligibilityThreshold !== undefined) {
      setMinThreshold(saved.minEligibilityThreshold);
    }
    setStatusMessage('Saved job source and scan settings.');
  }

  async function handleAddAndScore(payload: {
    kind: 'jd' | 'url';
    sourceUrl?: string;
    pastedText?: string;
  }) {
    const nextQueue = await addRadarQueueItem(payload);
    setQueue(nextQueue);
    if (profile) {
      await handleScanJobs({ queue: nextQueue, sourcesOverride: ['queued'] });
    } else {
      setStatusMessage(
        'Added role to scan queue. Add your resume and click Scan Jobs to score it.'
      );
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
    if (!isMountedRef.current) return;
    setJobs((prev) =>
      prev.some((j) => j.id === updated.id)
        ? prev.map((j) => (j.id === updated.id ? updated : j))
        : [updated, ...prev]
    );
    if (updated.packetId) {
      setPackets(readCachedApplications());
    }
  }

  const packetById = useMemo(() => {
    const map = new Map<string, ApplicationPacket>();
    for (const pkt of packets) map.set(pkt.id, pkt);
    return map;
  }, [packets]);

  const hasLiveFilters = useMemo(
    () =>
      filters.workModes.length > 0 ||
      filters.employmentTypes.length > 0 ||
      filters.locations.length > 0 ||
      filters.roleFamilies.length > 0 ||
      filters.techStacks.length > 0 ||
      filters.seniorityLevels.length > 0 ||
      filters.excludedKeywords.length > 0 ||
      filters.excludedCompanies.length > 0 ||
      Boolean(filters.minSalaryUsd) ||
      Boolean(filters.postedWithinDays) ||
      Boolean(filters.remoteBangladeshOnly),
    [filters]
  );

  const filterEvaluations = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateRadarFilters>>();
    for (const job of jobs) {
      map.set(job.id, evaluateRadarFilters(job, filters, { mode: 'live' }));
    }
    return map;
  }, [jobs, filters]);

  const filteredBaseJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return jobs.filter((job) => {
      if (hasLiveFilters && filterEvaluations.get(job.id)?.passed === false) {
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
  }, [jobs, hasLiveFilters, filterEvaluations, searchQuery]);

  const tabCounts = useMemo(
    () => ({
      eligible: filteredBaseJobs.filter((j) => j.bucket === 'eligible').length,
      saved: filteredBaseJobs.filter((j) => Boolean(j.saved)).length,
      applied: filteredBaseJobs.filter((j) => j.bucket === 'applied').length,
      filtered: filteredBaseJobs.filter((j) => j.bucket === 'filtered').length,
    }),
    [filteredBaseJobs]
  );

  const visibleJobs = useMemo(() => {
    const list = filteredBaseJobs.filter((job) => {
      if (activeTab === 'saved') return Boolean(job.saved);
      return job.bucket === activeTab;
    });

    return [...list].sort((a, b) => {
      if (sortOrder === 'newest') {
        const aTime = Date.parse(a.publishedAt || a.scannedAt) || 0;
        const bTime = Date.parse(b.publishedAt || b.scannedAt) || 0;
        if (bTime !== aTime) return bTime - aTime;
      }
      return b.score.eligibilityScore - a.score.eligibilityScore;
    });
  }, [filteredBaseJobs, activeTab, sortOrder]);

  const liveSourcesCount = useMemo(() => {
    if (providers.length === 0) return preferences.enabledSources.length;
    const enabledSet = new Set(preferences.enabledSources);
    return providers.filter((p) => enabledSet.has(p.id) && p.configured).length;
  }, [providers, preferences.enabledSources]);

  const unconfiguredSearchProviders = useMemo(() => {
    const enabledSet = new Set(preferences.enabledSources);
    return providers.filter(
      (p) =>
        p.category === 'search_api' &&
        enabledSet.has(p.id) &&
        !p.configured
    );
  }, [providers, preferences.enabledSources]);

  const hasRateLimitedOrErrorStat = useMemo(
    () =>
      Boolean(
        lastScan?.sourceStats.some(
          (s) =>
            s.status === 'rate_limited' ||
            s.status === 'error' ||
            s.status === 'unconfigured'
        )
      ),
    [lastScan]
  );

  return (
    <div className="space-y-5">
      {/* Compact Header */}
      <section className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            Job Radar
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Filter openings, score fit against your verified profile, and create tailored ATS packets.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setResumeDrawerOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
              profile
                ? 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                : 'border-[var(--warning)]/35 bg-[var(--warning-bg)] text-[var(--warning)]'
            }`}
          >
            <UserCheck
              className={`h-3.5 w-3.5 ${
                profile ? 'text-[var(--accent-primary)]' : 'text-[var(--warning)]'
              }`}
            />
            <span className="tabular-nums">
              {profile
                ? `${profile.fullName.split(' ')[0]} · ${profile.skills.length} skills`
                : 'Add Resume'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSourcesDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            <span className="tabular-nums">Sources ({liveSourcesCount} Live)</span>
          </button>

          <button
            type="button"
            onClick={() => setPasteDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
          >
            <ClipboardPaste className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            <span>Paste JD / URL</span>
            {queue.length > 0 && (
              <span className="tabular-nums rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                {queue.length}
              </span>
            )}
          </button>
        </div>
      </section>

      {/* Compact Profile Setup Prompt when missing */}
      {!loading && !profile && (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--warning)]/30 bg-[var(--warning-bg)] px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
          <p className="font-medium text-[var(--warning)]">
            Save your resume or GitHub profile once to score fit and unlock packet generation.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={savingProfile}
              onClick={() =>
                void handleSaveMasterProfile({ resumeText: SAMPLE_RADAR_RESUME })
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {savingProfile ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileText className="h-3.5 w-3.5" />
              )}
              <span>Load Sample Profile</span>
            </button>
            <button
              type="button"
              onClick={() => setResumeDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)]"
            >
              <span>Add Master Resume</span>
            </button>
          </div>
        </div>
      )}

      {entitlementError && <EntitlementNotice error={entitlementError} />}

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-xl border border-[var(--danger)]/25 bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger)]"
        >
          <span className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="rounded p-0.5 opacity-80 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--success)]/25 bg-[var(--success-bg)] px-4 py-2.5 text-xs font-medium text-[var(--success)]"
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

      {/* Filter-First Scan Bar */}
      <RadarFilterScanBar
        filters={filters}
        onChange={setFilters}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        minThreshold={minThreshold}
        onMinThresholdChange={(val) => {
          setMinThreshold(val);
          void saveRadarPreferences({ minEligibilityThreshold: val }).then(
            setPreferences
          );
        }}
        preferences={preferences}
        onSavePreferences={handleSavePreferences}
        onScanJobs={() => void handleScanJobs()}
        scanning={scanning}
        totalJobsCount={jobs.length}
        filteredJobsCount={filteredBaseJobs.length}
      />

      {/* Compact Source Status Strip */}
      {(lastScan || unconfiguredSearchProviders.length > 0) && (
        <section
          aria-label="Job source status"
          className="flex flex-col gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-xs lg:flex-row lg:items-center lg:justify-between"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {lastScan ? (
              <>
                <span className="tabular-nums font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                  Scanned {formatShortTimestamp(lastScan.scannedAt)} ·{' '}
                  {lastScan.totalDiscovered} fetched
                </span>
                {lastScan.sourceStats.map((stat) => (
                  <span
                    key={stat.source}
                    title={stat.notice}
                    className={`tabular-nums rounded-md border px-2 py-0.5 font-mono text-[11px] ${getSourceBadgeTone(
                      stat.status
                    )}`}
                  >
                    {formatSourceStatText(stat)}
                  </span>
                ))}
              </>
            ) : (
              <>
                <span className="font-semibold text-[var(--text-primary)]">
                  Search sources:
                </span>
                {unconfiguredSearchProviders.map((prov) => (
                  <span
                    key={prov.id}
                    title={prov.description}
                    className="rounded-md border border-[var(--warning)]/30 bg-[var(--warning-bg)] px-2 py-0.5 font-mono text-[11px] text-[var(--warning)]"
                  >
                    {prov.label}: Setup needed
                  </span>
                ))}
              </>
            )}
          </div>

          {(unconfiguredSearchProviders.length > 0 ||
            hasRateLimitedOrErrorStat) && (
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSourcesDrawerOpen(true)}
                className="font-semibold text-[var(--accent-primary)] hover:underline"
              >
                Configure Sources
              </button>
              <span className="text-[var(--border-strong)]">·</span>
              <button
                type="button"
                onClick={() => setPasteDrawerOpen(true)}
                className="font-semibold text-[var(--accent-primary)] hover:underline"
              >
                Paste JD / URL
              </button>
            </div>
          )}
        </section>
      )}

      {/* Results Tabs & Sort */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SegmentedTabs<RadarPageTab>
          layoutId="radar-results-tabs"
          ariaLabel="Job radar results views"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { value: 'eligible', label: 'Matches', count: tabCounts.eligible },
            { value: 'saved', label: 'Saved', count: tabCounts.saved },
            { value: 'applied', label: 'Applied', count: tabCounts.applied },
            { value: 'filtered', label: 'Filtered', count: tabCounts.filtered },
          ]}
        />

        <label className="inline-flex items-center gap-2 self-start rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs sm:self-auto">
          <span className="font-medium text-[var(--text-muted)]">Sort</span>
          <select
            aria-label="Sort jobs"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as RadarSortOrder)}
            className="bg-transparent font-semibold text-[var(--text-primary)]"
          >
            <option value="score">Highest Fit</option>
            <option value="newest">Newest</option>
          </select>
        </label>
      </div>

      {/* Results List */}
      <AnimatePresence mode="wait">
        {loading || scanning ? (
          <motion.div
            key="radar-loading"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            <RadarSkeletonCards count={3} scanning={scanning} />
          </motion.div>
        ) : visibleJobs.length === 0 ? (
          <motion.div
            key={`empty-${activeTab}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-8 text-center"
          >
            <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--bg-subtle)] text-[var(--accent-primary)]">
              <Filter className="h-4 w-4" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {hasLiveFilters || searchQuery.trim()
                  ? 'No roles match your active filters'
                  : activeTab === 'saved'
                    ? 'No saved roles yet'
                    : activeTab === 'applied'
                      ? 'No applications tracked yet'
                      : activeTab === 'filtered'
                        ? 'No filtered roles logged'
                        : 'No matched roles yet'}
              </p>
              <p className="mx-auto max-w-md text-xs text-[var(--text-secondary)]">
                {hasLiveFilters || searchQuery.trim()
                  ? 'Clear active filters, adjust your Min Fit threshold, or paste a job description directly.'
                  : activeTab === 'saved'
                    ? 'Use Save on any job card to bookmark opportunities for quick comparison.'
                    : activeTab === 'applied'
                      ? 'Click Mark Applied on any role to track follow-ups and tailored resume snapshots.'
                      : activeTab === 'filtered'
                        ? 'Roles below your Min Fit threshold or outside active filters appear here.'
                        : 'Click Scan Jobs to discover openings across configured feeds, or paste a job post directly.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {(hasLiveFilters || searchQuery.trim()) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setFilters({ ...EMPTY_RADAR_CLIENT_FILTERS });
                  }}
                  className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                >
                  Clear Filters
                </button>
              )}
              {activeTab === 'eligible' && (
                <button
                  type="button"
                  onClick={() => void handleScanJobs()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                >
                  <Radar className="h-3.5 w-3.5" />
                  <span>Scan Jobs</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setPasteDrawerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
              >
                <ClipboardPaste className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                <span>Paste JD / URL</span>
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key={`list-${activeTab}-${sortOrder}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-3"
          >
            {visibleJobs.map((job) => (
              <RadarJobCard
                key={job.id}
                job={job}
                linkedPacket={
                  job.packetId ? packetById.get(job.packetId) : undefined
                }
                profile={profile}
                gmailStatus={gmailStatus}
                minThreshold={minThreshold}
                matchedFilters={filterEvaluations.get(job.id)?.matchedFilters}
                highlighted={highlightedJobId === job.id}
                onGenerateKit={handleGenerateKit}
                onUpdateJob={handleUpdateJob}
                onNotice={setStatusMessage}
                onError={(err) => {
                  if (isEntitlementError(err)) {
                    setEntitlementError(err);
                  } else {
                    setError(
                      err instanceof Error
                        ? err.message
                        : 'Action failed.'
                    );
                  }
                }}
              />
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Focused Drawers */}
      <PasteJobDrawer
        open={pasteDrawerOpen}
        onClose={() => setPasteDrawerOpen(false)}
        queue={queue}
        hasProfile={Boolean(profile)}
        onAddAndScore={handleAddAndScore}
        onRemoveQueueItem={handleRemoveQueueItem}
      />

      <RadarSourcesDrawer
        open={sourcesDrawerOpen}
        onClose={() => setSourcesDrawerOpen(false)}
        preferences={preferences}
        providers={providers}
        gmailStatus={gmailStatus}
        onSave={handleSavePreferences}
      />

      <MasterResumeDrawer
        open={resumeDrawerOpen}
        onClose={() => setResumeDrawerOpen(false)}
        profile={profile}
        onSaveProfile={handleSaveMasterProfile}
      />
    </div>
  );
}
