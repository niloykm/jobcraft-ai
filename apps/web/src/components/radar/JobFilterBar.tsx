'use client';

import {
  EMPTY_RADAR_CLIENT_FILTERS,
  RADAR_EMPLOYMENT_TYPE_LABELS,
  RADAR_EMPLOYMENT_TYPE_OPTIONS,
  RADAR_LOCATION_PRESET_TAGS,
  RADAR_ROLE_FAMILY_LABELS,
  RADAR_ROLE_FAMILY_OPTIONS,
  RADAR_SENIORITY_LABELS,
  RADAR_SENIORITY_OPTIONS,
  RADAR_STACK_PRESET_TAGS,
  RADAR_WORK_MODE_OPTIONS,
  STARTER_RADAR_PRESETS,
  type RadarEmploymentTypeOption,
  type RadarFilterPreset,
  type RadarMultiSelectFilters,
  type RadarPreferences,
  type RadarRoleFamilyOption,
  type RadarSeniorityOption,
  type RadarWorkModeOption,
} from '@jobcraft/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bookmark,
  BookmarkPlus,
  Check,
  ChevronDown,
  Filter,
  Globe,
  Loader2,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useMemo, useState, type KeyboardEvent } from 'react';

interface JobFilterBarProps {
  filters: RadarMultiSelectFilters;
  onChange: (next: RadarMultiSelectFilters) => void;
  preferences?: RadarPreferences;
  onSavePreferences?: (custom: Partial<RadarPreferences>) => Promise<void>;
  totalJobsCount: number;
  filteredJobsCount: number;
}

interface ActiveChip {
  key: string;
  label: string;
  tone: 'accent' | 'danger' | 'neutral';
  onRemove: () => void;
}

function toggleStringItem(list: string[], value: string): string[] {
  const lower = value.toLowerCase();
  const exists = list.some((item) => item.toLowerCase() === lower);
  return exists
    ? list.filter((item) => item.toLowerCase() !== lower)
    : [...list, value];
}

function toggleEnumItem<T extends string>(list: T[], value: T): T[] {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

function workModeLabel(mode: RadarWorkModeOption): string {
  if (mode === 'onsite') return 'On-site';
  if (mode === 'hybrid') return 'Hybrid';
  return 'Remote';
}

export function JobFilterBar({
  filters,
  onChange,
  preferences,
  onSavePreferences,
  totalJobsCount,
  filteredJobsCount,
}: JobFilterBarProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [presetFormOpen, setPresetFormOpen] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [customLocationInput, setCustomLocationInput] = useState('');
  const [customStackInput, setCustomStackInput] = useState('');
  const [excludedKwInput, setExcludedKwInput] = useState('');
  const [excludedCompanyInput, setExcludedCompanyInput] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);
  const [syncingScanRules, setSyncingScanRules] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);

  const savedPresets = preferences?.savedPresets ?? [];

  const allLocationOptions = useMemo(() => {
    const merged = new Set<string>(RADAR_LOCATION_PRESET_TAGS);
    for (const loc of filters.locations) merged.add(loc);
    return Array.from(merged);
  }, [filters.locations]);

  const allStackOptions = useMemo(() => {
    const merged = new Set<string>(RADAR_STACK_PRESET_TAGS);
    for (const st of filters.techStacks) merged.add(st);
    return Array.from(merged);
  }, [filters.techStacks]);

  const advancedCount =
    filters.roleFamilies.length +
    filters.techStacks.length +
    filters.seniorityLevels.length +
    filters.excludedKeywords.length +
    filters.excludedCompanies.length +
    (filters.minSalaryUsd ? 1 : 0);

  const activeChips = useMemo<ActiveChip[]>(() => {
    const chips: ActiveChip[] = [];
    for (const m of filters.workModes) {
      chips.push({
        key: `wm-${m}`,
        label: `Work: ${workModeLabel(m)}`,
        tone: 'accent',
        onRemove: () => {
          setActivePresetId(null);
          onChange({
            ...filters,
            workModes: filters.workModes.filter((item) => item !== m),
          });
        },
      });
    }
    for (const emp of filters.employmentTypes) {
      chips.push({
        key: `emp-${emp}`,
        label: `Type: ${RADAR_EMPLOYMENT_TYPE_LABELS[emp]}`,
        tone: 'accent',
        onRemove: () => {
          setActivePresetId(null);
          onChange({
            ...filters,
            employmentTypes: filters.employmentTypes.filter((item) => item !== emp),
          });
        },
      });
    }
    for (const loc of filters.locations) {
      chips.push({
        key: `loc-${loc}`,
        label: `Location: ${loc}`,
        tone: 'accent',
        onRemove: () => {
          setActivePresetId(null);
          onChange({
            ...filters,
            locations: filters.locations.filter((item) => item !== loc),
          });
        },
      });
    }
    if (filters.remoteBangladeshOnly) {
      chips.push({
        key: 'bd-remote',
        label: 'Bangladesh-compatible remote',
        tone: 'accent',
        onRemove: () => {
          setActivePresetId(null);
          onChange({ ...filters, remoteBangladeshOnly: false });
        },
      });
    }
    for (const rf of filters.roleFamilies) {
      chips.push({
        key: `rf-${rf}`,
        label: `Role: ${RADAR_ROLE_FAMILY_LABELS[rf]}`,
        tone: 'accent',
        onRemove: () => {
          setActivePresetId(null);
          onChange({
            ...filters,
            roleFamilies: filters.roleFamilies.filter((item) => item !== rf),
          });
        },
      });
    }
    for (const st of filters.techStacks) {
      chips.push({
        key: `st-${st}`,
        label: `Stack: ${st}`,
        tone: 'accent',
        onRemove: () => {
          setActivePresetId(null);
          onChange({
            ...filters,
            techStacks: filters.techStacks.filter((item) => item !== st),
          });
        },
      });
    }
    for (const sr of filters.seniorityLevels) {
      chips.push({
        key: `sr-${sr}`,
        label: `Seniority: ${RADAR_SENIORITY_LABELS[sr]}`,
        tone: 'accent',
        onRemove: () => {
          setActivePresetId(null);
          onChange({
            ...filters,
            seniorityLevels: filters.seniorityLevels.filter((item) => item !== sr),
          });
        },
      });
    }
    if (filters.minSalaryUsd && filters.minSalaryUsd > 0) {
      chips.push({
        key: 'min-sal',
        label: `Min Salary: $${filters.minSalaryUsd.toLocaleString()}/yr`,
        tone: 'neutral',
        onRemove: () => {
          setActivePresetId(null);
          onChange({ ...filters, minSalaryUsd: null });
        },
      });
    }
    for (const ex of filters.excludedKeywords) {
      chips.push({
        key: `exkw-${ex}`,
        label: `Skip keyword: ${ex}`,
        tone: 'danger',
        onRemove: () => {
          setActivePresetId(null);
          onChange({
            ...filters,
            excludedKeywords: filters.excludedKeywords.filter((item) => item !== ex),
          });
        },
      });
    }
    for (const comp of filters.excludedCompanies) {
      chips.push({
        key: `exco-${comp}`,
        label: `Skip company: ${comp}`,
        tone: 'danger',
        onRemove: () => {
          setActivePresetId(null);
          onChange({
            ...filters,
            excludedCompanies: filters.excludedCompanies.filter(
              (item) => item !== comp
            ),
          });
        },
      });
    }
    return chips;
  }, [filters, onChange]);

  function applyPreset(preset: RadarFilterPreset) {
    setActivePresetId(preset.id);
    onChange({
      workModes: [...preset.workModes],
      employmentTypes: [...preset.employmentTypes],
      locations: [...preset.locations],
      roleFamilies: [...preset.roleFamilies],
      techStacks: [...preset.techStacks],
      seniorityLevels: [...preset.seniorityLevels],
      excludedKeywords: [...preset.excludedKeywords],
      excludedCompanies: [...preset.excludedCompanies],
      minSalaryUsd: preset.minSalaryUsd ?? null,
      remoteBangladeshOnly: Boolean(preset.remoteBangladeshOnly),
    });
  }

  function handleClearAll() {
    setActivePresetId(null);
    onChange({ ...EMPTY_RADAR_CLIENT_FILTERS });
  }

  function addCustomToken(
    field: 'locations' | 'techStacks' | 'excludedKeywords' | 'excludedCompanies',
    raw: string,
    clearFn: (val: string) => void
  ) {
    const clean = raw.trim();
    if (!clean) return;
    setActivePresetId(null);
    const current = filters[field];
    if (!current.some((item) => item.toLowerCase() === clean.toLowerCase())) {
      onChange({
        ...filters,
        [field]: [...current, clean],
      });
    }
    clearFn('');
  }

  function handleTokenKeyDown(
    event: KeyboardEvent<HTMLInputElement>,
    field: 'locations' | 'techStacks' | 'excludedKeywords' | 'excludedCompanies',
    raw: string,
    clearFn: (val: string) => void
  ) {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      addCustomToken(field, raw, clearFn);
    }
  }

  async function handleSavePreset() {
    const name = presetName.trim();
    if (!name || !onSavePreferences) return;
    setSavingPreset(true);
    setSyncNotice(null);
    try {
      const id = `preset-${Date.now()}`;
      const nextPreset: RadarFilterPreset = {
        id,
        name,
        workModes: [...filters.workModes],
        employmentTypes: [...filters.employmentTypes],
        locations: [...filters.locations],
        roleFamilies: [...filters.roleFamilies],
        techStacks: [...filters.techStacks],
        seniorityLevels: [...filters.seniorityLevels],
        excludedKeywords: [...filters.excludedKeywords],
        excludedCompanies: [...filters.excludedCompanies],
        minSalaryUsd: filters.minSalaryUsd ?? null,
        remoteBangladeshOnly: Boolean(filters.remoteBangladeshOnly),
        createdAt: new Date().toISOString(),
      };
      const updatedPresets = [
        nextPreset,
        ...savedPresets.filter(
          (p) => p.name.toLowerCase() !== name.toLowerCase()
        ),
      ].slice(0, 12);

      await onSavePreferences({ savedPresets: updatedPresets });
      setActivePresetId(id);
      setPresetName('');
      setPresetFormOpen(false);
      setSyncNotice(`Saved search preset "${name}".`);
      setTimeout(() => setSyncNotice(null), 2600);
    } finally {
      setSavingPreset(false);
    }
  }

  async function handleDeletePreset(id: string) {
    if (!onSavePreferences) return;
    await onSavePreferences({
      savedPresets: savedPresets.filter((p) => p.id !== id),
    });
    if (activePresetId === id) {
      setActivePresetId(null);
    }
  }

  async function handleSyncToScanRules() {
    if (!onSavePreferences) return;
    setSyncingScanRules(true);
    setSyncNotice(null);
    try {
      await onSavePreferences({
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
        remoteBangladeshOnly: Boolean(filters.remoteBangladeshOnly),
      });
      setSyncNotice('Synced multi-select filters to Radar scan rules.');
      setTimeout(() => setSyncNotice(null), 2600);
    } finally {
      setSyncingScanRules(false);
    }
  }

  return (
    <section
      aria-label="Multi-select job filters and search presets"
      className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 sm:p-4"
    >
      {/* Row 1: Search Presets */}
      <div className="flex flex-col gap-2 border-b border-[var(--border-subtle)] pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Bookmark className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Saved Search Presets
            </span>
          </div>

          {onSavePreferences && (
            <button
              type="button"
              onClick={() => setPresetFormOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
            >
              <BookmarkPlus className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              <span>Save Preset</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {savedPresets.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <div
                key={preset.id}
                className={`inline-flex max-w-full items-center rounded-lg border text-[11px] font-medium ${
                  active
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="truncate px-2.5 py-1 text-left"
                >
                  {preset.name}
                </button>
                {onSavePreferences && (
                  <button
                    type="button"
                    aria-label={`Delete preset ${preset.name}`}
                    onClick={() => void handleDeletePreset(preset.id)}
                    className="border-l border-[var(--border-subtle)] px-1.5 py-1 text-[var(--text-muted)] hover:text-[var(--danger)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}

          {STARTER_RADAR_PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset)}
                className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1 text-left text-[11px] font-medium ${
                  active
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="truncate">{preset.name}</span>
                <span className="shrink-0 rounded bg-[var(--bg-subtle)] px-1 py-0.5 font-mono text-[9px] uppercase text-[var(--text-muted)]">
                  Preset
                </span>
              </button>
            );
          })}
        </div>

        {presetFormOpen && onSavePreferences && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2">
            <input
              type="text"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSavePreset();
                }
              }}
              placeholder="Preset name (e.g. Remote Full-Stack Next.js — Full-Time)"
              aria-label="Search preset name"
              className="min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            <button
              type="button"
              disabled={savingPreset || !presetName.trim()}
              onClick={() => void handleSavePreset()}
              className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {savingPreset ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Check className="h-3 w-3" />
              )}
              <span>Save</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPresetFormOpen(false);
                setPresetName('');
              }}
              className="rounded-md border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Cancel
            </button>
          </div>
        )}
      </div>

      {/* Row 2: Primary Multi-Select Filter Groups */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
        {/* Work Mode */}
        <div className="space-y-1.5 md:col-span-3">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Work Mode
          </span>
          <div className="flex flex-wrap gap-1.5">
            {RADAR_WORK_MODE_OPTIONS.map((mode) => {
              const active = filters.workModes.includes(mode);
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setActivePresetId(null);
                    onChange({
                      ...filters,
                      workModes: toggleEnumItem(filters.workModes, mode),
                    });
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    active
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {workModeLabel(mode)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Employment Type */}
        <div className="space-y-1.5 md:col-span-5">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Employment Type
          </span>
          <div className="flex flex-wrap gap-1.5">
            {RADAR_EMPLOYMENT_TYPE_OPTIONS.map((emp: RadarEmploymentTypeOption) => {
              const active = filters.employmentTypes.includes(emp);
              return (
                <button
                  key={emp}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setActivePresetId(null);
                    onChange({
                      ...filters,
                      employmentTypes: toggleEnumItem(filters.employmentTypes, emp),
                    });
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    active
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {RADAR_EMPLOYMENT_TYPE_LABELS[emp]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Remote from Bangladesh quick flag */}
        <div className="space-y-1.5 md:col-span-4">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Timezone &amp; Eligibility
          </span>
          <button
            type="button"
            aria-pressed={Boolean(filters.remoteBangladeshOnly)}
            onClick={() => {
              setActivePresetId(null);
              onChange({
                ...filters,
                remoteBangladeshOnly: !filters.remoteBangladeshOnly,
              });
            }}
            className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium sm:w-auto ${
              filters.remoteBangladeshOnly
                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Globe className="h-3.5 w-3.5 shrink-0" />
            <span>Remote from Bangladesh Compatible</span>
          </button>
        </div>
      </div>

      {/* Locations / Regions Multi-Select */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Locations &amp; Regions
          </span>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={customLocationInput}
              onChange={(e) => setCustomLocationInput(e.target.value)}
              onKeyDown={(e) =>
                handleTokenKeyDown(
                  e,
                  'locations',
                  customLocationInput,
                  setCustomLocationInput
                )
              }
              placeholder="Custom city/country..."
              aria-label="Add custom location filter"
              className="w-40 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            />
            <button
              type="button"
              onClick={() =>
                addCustomToken(
                  'locations',
                  customLocationInput,
                  setCustomLocationInput
                )
              }
              className="inline-flex items-center gap-0.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
            >
              <Plus className="h-3 w-3" />
              <span>Add</span>
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {allLocationOptions.map((loc) => {
            const active = filters.locations.some(
              (l) => l.toLowerCase() === loc.toLowerCase()
            );
            return (
              <button
                key={loc}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setActivePresetId(null);
                  onChange({
                    ...filters,
                    locations: toggleStringItem(filters.locations, loc),
                  });
                }}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                  active
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                }`}
              >
                {loc}
              </button>
            );
          })}
        </div>
      </div>

      {/* Row 3: Collapsible Role, Tech Stack, Seniority & Exclusions */}
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <button
          type="button"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((prev) => !prev)}
          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]/40"
        >
          <span className="inline-flex items-center gap-2">
            <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            <span>Role Family, Tech Stack, Seniority &amp; Exclusions</span>
            {advancedCount > 0 && (
              <span className="tabular-nums rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--accent-primary)]">
                {advancedCount} active
              </span>
            )}
          </span>
          <motion.span
            animate={{ rotate: advancedOpen ? 180 : 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="text-[var(--text-secondary)]"
          >
            <ChevronDown className="h-4 w-4" />
          </motion.span>
        </button>

        <AnimatePresence initial={false}>
          {advancedOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              style={{ overflow: 'hidden' }}
            >
              <div className="space-y-4 border-t border-[var(--border-subtle)] p-3.5">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {/* Role Family */}
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Role Family
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {RADAR_ROLE_FAMILY_OPTIONS.map((rf: RadarRoleFamilyOption) => {
                        const active = filters.roleFamilies.includes(rf);
                        return (
                          <button
                            key={rf}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setActivePresetId(null);
                              onChange({
                                ...filters,
                                roleFamilies: toggleEnumItem(
                                  filters.roleFamilies,
                                  rf
                                ),
                              });
                            }}
                            className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                              active
                                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                            }`}
                          >
                            {RADAR_ROLE_FAMILY_LABELS[rf]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Seniority */}
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Seniority
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {RADAR_SENIORITY_OPTIONS.map((sr: RadarSeniorityOption) => {
                        const active = filters.seniorityLevels.includes(sr);
                        return (
                          <button
                            key={sr}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setActivePresetId(null);
                              onChange({
                                ...filters,
                                seniorityLevels: toggleEnumItem(
                                  filters.seniorityLevels,
                                  sr
                                ),
                              });
                            }}
                            className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                              active
                                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                            }`}
                          >
                            {RADAR_SENIORITY_LABELS[sr]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Tech Stack */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Tech Stack
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={customStackInput}
                        onChange={(e) => setCustomStackInput(e.target.value)}
                        onKeyDown={(e) =>
                          handleTokenKeyDown(
                            e,
                            'techStacks',
                            customStackInput,
                            setCustomStackInput
                          )
                        }
                        placeholder="Custom stack tag..."
                        aria-label="Add custom tech stack filter"
                        className="w-40 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          addCustomToken(
                            'techStacks',
                            customStackInput,
                            setCustomStackInput
                          )
                        }
                        className="inline-flex items-center gap-0.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {allStackOptions.map((stack) => {
                      const active = filters.techStacks.some(
                        (s) => s.toLowerCase() === stack.toLowerCase()
                      );
                      return (
                        <button
                          key={stack}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setActivePresetId(null);
                            onChange({
                              ...filters,
                              techStacks: toggleStringItem(
                                filters.techStacks,
                                stack
                              ),
                            });
                          }}
                          className={`rounded-lg border px-2 py-1 font-mono text-[11px] font-medium ${
                            active
                              ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          {stack}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Exclusions & Salary Floor */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="filter-exclude-kw"
                      className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
                    >
                      Exclude Keywords
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        id="filter-exclude-kw"
                        type="text"
                        value={excludedKwInput}
                        onChange={(e) => setExcludedKwInput(e.target.value)}
                        onKeyDown={(e) =>
                          handleTokenKeyDown(
                            e,
                            'excludedKeywords',
                            excludedKwInput,
                            setExcludedKwInput
                          )
                        }
                        placeholder="e.g. WordPress, PHP"
                        className="min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          addCustomToken(
                            'excludedKeywords',
                            excludedKwInput,
                            setExcludedKwInput
                          )
                        }
                        className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                      >
                        Add
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="filter-exclude-co"
                      className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
                    >
                      Exclude Companies
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        id="filter-exclude-co"
                        type="text"
                        value={excludedCompanyInput}
                        onChange={(e) => setExcludedCompanyInput(e.target.value)}
                        onKeyDown={(e) =>
                          handleTokenKeyDown(
                            e,
                            'excludedCompanies',
                            excludedCompanyInput,
                            setExcludedCompanyInput
                          )
                        }
                        placeholder="e.g. Staffing Agency"
                        className="min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          addCustomToken(
                            'excludedCompanies',
                            excludedCompanyInput,
                            setExcludedCompanyInput
                          )
                        }
                        className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                      >
                        Add
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="filter-min-salary"
                      className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
                    >
                      Min Annual Salary (USD)
                    </label>
                    <input
                      id="filter-min-salary"
                      type="number"
                      min={0}
                      step={5000}
                      value={filters.minSalaryUsd ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const num = raw ? Number(raw) : null;
                        setActivePresetId(null);
                        onChange({
                          ...filters,
                          minSalaryUsd:
                            num && Number.isFinite(num) && num > 0 ? num : null,
                        });
                      }}
                      placeholder="e.g. 60000"
                      className="tabular-nums w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                    />
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Row 4: Active Filter Chips & Result Counts */}
      <div className="flex flex-col gap-2 pt-0.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="tabular-nums inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-[11px] font-semibold text-[var(--text-primary)]">
            <Filter className="h-3 w-3 text-[var(--accent-primary)]" />
            <span>
              Showing {filteredJobsCount} of {totalJobsCount} roles
            </span>
          </span>

          {activeChips.map((chip) => (
            <span
              key={chip.key}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                chip.tone === 'danger'
                  ? 'border-[var(--danger)]/30 bg-[var(--danger-bg)] text-[var(--danger)]'
                  : chip.tone === 'accent'
                    ? 'border-[var(--accent-primary)]/25 bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
              }`}
            >
              <span>{chip.label}</span>
              <button
                type="button"
                aria-label={`Remove ${chip.label}`}
                onClick={chip.onRemove}
                className="rounded p-0.5 hover:bg-black/10"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {syncNotice && (
            <span className="text-[11px] font-medium text-[var(--success)]">
              {syncNotice}
            </span>
          )}

          {onSavePreferences && activeChips.length > 0 && (
            <button
              type="button"
              disabled={syncingScanRules}
              onClick={() => void handleSyncToScanRules()}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-primary)]/35 bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white disabled:opacity-60"
            >
              {syncingScanRules ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Check className="h-3 w-3" />
              )}
              <span>Sync to Scan Rules</span>
            </button>
          )}

          {activeChips.length > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Clear All</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
