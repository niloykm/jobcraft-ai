'use client';

import {
  EMPTY_RADAR_CLIENT_FILTERS,
  evaluateRadarFilters,
  type ApplicationPacket,
  type CandidateProfile,
  type GmailConnectionStatus,
  type RadarDecisionBucket,
  type RadarJobRecord,
  type RadarMultiSelectFilters,
  type RadarPreferences,
  type UpdateRadarJobRequest,
} from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Filter, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Reveal } from '@/components/motion/Reveal';
import { SegmentedTabs } from '@/components/motion/SegmentedTabs';
import { RadarFilterScanBar } from '@/components/radar/RadarFilterScanBar';
import { RadarJobCard } from '@/components/radar/RadarJobCard';

type TrackerTab = RadarDecisionBucket | 'saved';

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
  const [activeTab, setActiveTab] = useState<TrackerTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [liveFilters, setLiveFilters] = useState<RadarMultiSelectFilters>({
    ...EMPTY_RADAR_CLIENT_FILTERS,
  });
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!highlightedJobId) return;
    const match = jobs.find((j) => j.id === highlightedJobId);
    if (match) setActiveTab(match.bucket);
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
      Boolean(liveFilters.postedWithinDays) ||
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

  const counts = useMemo(
    () => ({
      applied: filteredBaseJobs.filter((j) => j.bucket === 'applied').length,
      eligible: filteredBaseJobs.filter((j) => j.bucket === 'eligible').length,
      saved: filteredBaseJobs.filter((j) => Boolean(j.saved)).length,
      filtered: filteredBaseJobs.filter((j) => j.bucket === 'filtered').length,
    }),
    [filteredBaseJobs]
  );

  const visibleJobs = useMemo(
    () =>
      filteredBaseJobs.filter((job) =>
        activeTab === 'saved' ? Boolean(job.saved) : job.bucket === activeTab
      ),
    [filteredBaseJobs, activeTab]
  );

  return (
    <section
      aria-label="Application Tracker"
      className="space-y-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 shadow-xs sm:p-5"
    >
      <RadarFilterScanBar
        filters={liveFilters}
        onChange={setLiveFilters}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        minThreshold={minThreshold}
        preferences={preferences}
        onSavePreferences={onSavePreferences}
        onScanJobs={onScanClick}
        totalJobsCount={jobs.length}
        filteredJobsCount={filteredBaseJobs.length}
      />

      <SegmentedTabs<TrackerTab>
        layoutId={`${layoutIdPrefix}-tabs`}
        ariaLabel="Application tracker views"
        value={activeTab}
        onChange={setActiveTab}
        options={[
          { value: 'eligible', label: 'Matches', count: counts.eligible },
          { value: 'saved', label: 'Saved', count: counts.saved },
          { value: 'applied', label: 'Applied', count: counts.applied },
          { value: 'filtered', label: 'Filtered', count: counts.filtered },
        ]}
      />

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
          key={activeTab}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-3"
        >
          {visibleJobs.length === 0 ? (
            <div className="space-y-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 text-center">
              <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                <Filter className="h-4 w-4" />
              </div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {Boolean(searchQuery.trim()) || hasLiveMultiFilters
                  ? 'No jobs match the active filter'
                  : `No ${activeTab === 'eligible' ? 'matched' : activeTab} roles yet`}
              </p>
              {(Boolean(searchQuery.trim()) || hasLiveMultiFilters) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setLiveFilters({ ...EMPTY_RADAR_CLIENT_FILTERS });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-primary)] hover:border-[var(--accent-primary)]"
                >
                  Clear Filters
                </button>
              )}
            </div>
          ) : (
            visibleJobs.map((job, idx) => (
              <Reveal key={job.id} delay={Math.min(idx * 0.03, 0.16)}>
                <RadarJobCard
                  job={job}
                  linkedPacket={
                    job.packetId ? packetById.get(job.packetId) : undefined
                  }
                  profile={profile}
                  gmailStatus={gmailStatus}
                  minThreshold={minThreshold}
                  matchedFilters={filterEvaluations.get(job.id)?.matchedFilters}
                  highlighted={highlightedJobId === job.id}
                  onGenerateKit={onGenerateKit}
                  onUpdateJob={onUpdateJob}
                  onNotice={(msg) => {
                    setActionError(null);
                    setActionNotice(msg);
                  }}
                  onError={(err) => {
                    setActionNotice(null);
                    setActionError(
                      err instanceof Error ? err.message : 'Action failed.'
                    );
                  }}
                />
              </Reveal>
            ))
          )}
        </motion.div>
      </AnimatePresence>
    </section>
  );
}
