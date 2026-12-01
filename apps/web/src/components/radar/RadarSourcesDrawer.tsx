'use client';

import {
  RADAR_FEED_LABELS,
  type GmailConnectionStatus,
  type JobSearchProviderInfo,
  type RadarFeedId,
  type RadarPreferences,
} from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Loader2, Save, X } from 'lucide-react';
import { useEffect, useState } from 'react';

interface RadarSourcesDrawerProps {
  open: boolean;
  onClose: () => void;
  preferences: RadarPreferences;
  providers: JobSearchProviderInfo[];
  gmailStatus: GmailConnectionStatus | null;
  onSave: (updates: Partial<RadarPreferences>) => Promise<void>;
}

const SEARCH_API_IDS: RadarFeedId[] = ['google_jobs', 'linkedin_jobs'];
const PUBLIC_BOARD_IDS: RadarFeedId[] = [
  'remotive',
  'arbeitnow',
  'himalayas',
  'greenhouse',
  'lever',
  'ashby',
  'queued',
];

function parseSlugs(raw: string): string[] {
  return raw
    .split(/[,\n]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[a-z0-9_-]{1,64}$/.test(s));
}

export function RadarSourcesDrawer({
  open,
  onClose,
  preferences,
  providers,
  gmailStatus,
  onSave,
}: RadarSourcesDrawerProps) {
  const [enabledSources, setEnabledSources] = useState<RadarFeedId[]>(
    preferences.enabledSources
  );
  const [greenhouseInput, setGreenhouseInput] = useState(
    preferences.greenhouseBoards.join(', ')
  );
  const [leverInput, setLeverInput] = useState(
    preferences.leverBoards.join(', ')
  );
  const [ashbyInput, setAshbyInput] = useState(
    preferences.ashbyBoards.join(', ')
  );
  const [autoGenerateKits, setAutoGenerateKits] = useState(
    preferences.autoGenerateKits
  );
  const [autoDraftGmail, setAutoDraftGmail] = useState(
    preferences.autoDraftGmail
  );
  const [maxAutoDraftsPerScan, setMaxAutoDraftsPerScan] = useState(
    preferences.maxAutoDraftsPerScan
  );
  const [scheduledScanEnabled, setScheduledScanEnabled] = useState(
    preferences.scheduledScanEnabled
  );
  const [scheduledScanIntervalMinutes, setScheduledScanIntervalMinutes] =
    useState(preferences.scheduledScanIntervalMinutes);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEnabledSources(preferences.enabledSources);
    setGreenhouseInput(preferences.greenhouseBoards.join(', '));
    setLeverInput(preferences.leverBoards.join(', '));
    setAshbyInput(preferences.ashbyBoards.join(', '));
    setAutoGenerateKits(preferences.autoGenerateKits);
    setAutoDraftGmail(preferences.autoDraftGmail);
    setMaxAutoDraftsPerScan(preferences.maxAutoDraftsPerScan);
    setScheduledScanEnabled(preferences.scheduledScanEnabled);
    setScheduledScanIntervalMinutes(preferences.scheduledScanIntervalMinutes);
  }, [open, preferences]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const providerMap = new Map(providers.map((p) => [p.id, p]));

  function toggleSource(id: RadarFeedId) {
    setEnabledSources((prev) => {
      const has = prev.includes(id);
      if (has && prev.length === 1) return prev;
      return has ? prev.filter((item) => item !== id) : [...prev, id];
    });
  }

  async function handleSave() {
    setSaving(true);
    try {
      await onSave({
        enabledSources,
        greenhouseBoards: parseSlugs(greenhouseInput),
        leverBoards: parseSlugs(leverInput),
        ashbyBoards: parseSlugs(ashbyInput),
        autoGenerateKits,
        autoDraftGmail,
        maxAutoDraftsPerScan,
        scheduledScanEnabled,
        scheduledScanIntervalMinutes,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Job Sources and Automation Settings"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
          />

          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  Job Sources &amp; Scan Rules
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Configure search APIs, public boards, ATS slugs, and auto-packet limits.
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close drawer"
                className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
              {/* Search API Adapters */}
              <div className="space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Search API Providers
                </p>
                <div className="space-y-2">
                  {SEARCH_API_IDS.map((id) => {
                    const info = providerMap.get(id);
                    const checked = enabledSources.includes(id);
                    const configured = Boolean(info?.configured);
                    return (
                      <label
                        key={id}
                        className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSource(id)}
                          className="mt-0.5 accent-[var(--accent-primary)]"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {info?.label || RADAR_FEED_LABELS[id]}
                            </span>
                            <span
                              className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                                configured
                                  ? 'border-[var(--success)]/30 bg-[var(--success-bg)] text-[var(--success)]'
                                  : 'border-[var(--warning)]/30 bg-[var(--warning-bg)] text-[var(--warning)]'
                              }`}
                            >
                              {configured
                                ? `Live${info?.providerMode ? ` · ${info.providerMode}` : ''}`
                                : 'API Key Needed'}
                            </span>
                          </div>
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            {info?.description ||
                              'Configure environment variables in .env to pull live search results.'}
                          </p>
                          {!configured && info?.envVars && info.envVars.length > 0 && (
                            <p className="break-words font-mono text-[10px] text-[var(--text-muted)]">
                              Env: {info.envVars.join(' / ')}
                            </p>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Public & ATS Boards */}
              <div className="space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Public Boards &amp; ATS Feeds
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {PUBLIC_BOARD_IDS.map((id) => {
                    const checked = enabledSources.includes(id);
                    return (
                      <label
                        key={id}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
                      >
                        <span className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSource(id)}
                            className="accent-[var(--accent-primary)]"
                          />
                          <span>{RADAR_FEED_LABELS[id]}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--success)]">
                          <Check className="h-3 w-3" />
                          <span>Live</span>
                        </span>
                      </label>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="drawer-gh-boards"
                      className="block text-[11px] font-medium text-[var(--text-muted)]"
                    >
                      Greenhouse Slugs
                    </label>
                    <input
                      id="drawer-gh-boards"
                      type="text"
                      value={greenhouseInput}
                      onChange={(e) => setGreenhouseInput(e.target.value)}
                      placeholder="vercel"
                      className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="drawer-lever-boards"
                      className="block text-[11px] font-medium text-[var(--text-muted)]"
                    >
                      Lever Slugs
                    </label>
                    <input
                      id="drawer-lever-boards"
                      type="text"
                      value={leverInput}
                      onChange={(e) => setLeverInput(e.target.value)}
                      placeholder="palantir"
                      className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="drawer-ashby-boards"
                      className="block text-[11px] font-medium text-[var(--text-muted)]"
                    >
                      Ashby Slugs
                    </label>
                    <input
                      id="drawer-ashby-boards"
                      type="text"
                      value={ashbyInput}
                      onChange={(e) => setAshbyInput(e.target.value)}
                      placeholder="linear"
                      className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)]"
                    />
                  </div>
                </div>
              </div>

              {/* Auto-Packet & Schedule */}
              <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Scan &amp; Packet Automation
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="drawer-auto-scan"
                    className="font-medium text-[var(--text-primary)]"
                  >
                    Auto-Scan Interval
                  </label>
                  <select
                    id="drawer-auto-scan"
                    value={
                      scheduledScanEnabled
                        ? String(scheduledScanIntervalMinutes)
                        : 'off'
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'off') {
                        setScheduledScanEnabled(false);
                      } else {
                        setScheduledScanEnabled(true);
                        setScheduledScanIntervalMinutes(Number(val));
                      }
                    }}
                    className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-xs font-semibold text-[var(--text-primary)]"
                  >
                    <option value="off">Off</option>
                    <option value="15">Every 15m</option>
                    <option value="30">Every 30m</option>
                    <option value="60">Every 60m</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="drawer-max-drafts"
                    className="font-medium text-[var(--text-primary)]"
                  >
                    Max Auto-Packets per Scan
                  </label>
                  <select
                    id="drawer-max-drafts"
                    value={maxAutoDraftsPerScan}
                    onChange={(e) =>
                      setMaxAutoDraftsPerScan(Number(e.target.value))
                    }
                    className="tabular-nums rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-xs font-semibold text-[var(--text-primary)]"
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
                    checked={autoGenerateKits}
                    onChange={(e) => setAutoGenerateKits(e.target.checked)}
                    className="mt-0.5 accent-[var(--accent-primary)]"
                  />
                  <span>
                    Auto-create tailored ATS packets for top eligible matches
                  </span>
                </label>

                <label className="flex items-start gap-2 text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={autoDraftGmail}
                    onChange={(e) => setAutoDraftGmail(e.target.checked)}
                    className="mt-0.5 accent-[var(--accent-primary)]"
                  />
                  <span>
                    Create Gmail Draft when direct email is found (never auto-sent) ·{' '}
                    <strong className="text-[var(--text-primary)]">
                      {gmailStatus?.connected
                        ? `Connected (${gmailStatus.accountEmail || 'Gmail'})`
                        : 'Optional'}
                    </strong>
                  </span>
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] px-5 py-3.5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>Save Sources</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
