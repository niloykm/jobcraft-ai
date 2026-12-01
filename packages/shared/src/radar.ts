import {
  analyzeAtsAlignment,
  detectRequiredYearsExperience,
  estimateCandidateYearsExperience,
  extractBestApplicationEmail,
  extractSkillsFromText,
  normalizeInlinePunctuation,
  normalizeSkillName,
  truncateAtWordBoundary,
} from './ats';
import type {
  ApplicationPacket,
  CandidateProfile,
  EmploymentType,
  ParsedJobPost,
  RoleFamilyOption,
  SeniorityLevel,
  WorkMode,
} from './types';

export type RadarFeedId =
  | 'google_jobs'
  | 'linkedin_jobs'
  | 'remotive'
  | 'arbeitnow'
  | 'himalayas'
  | 'greenhouse'
  | 'lever'
  | 'ashby'
  | 'queued';

export type RadarSourceType =
  | 'google_jobs'
  | 'linkedin_jobs'
  | 'remotive'
  | 'arbeitnow'
  | 'himalayas'
  | 'greenhouse'
  | 'lever'
  | 'ashby'
  | 'queued_jd'
  | 'queued_url'
  | 'intake';

export type RadarProviderStatus =
  | 'ok'
  | 'unconfigured'
  | 'rate_limited'
  | 'skipped'
  | 'error';

export interface JobSearchProviderInfo {
  id: RadarFeedId;
  label: string;
  category: 'search_api' | 'public_board' | 'ats_board' | 'manual';
  configured: boolean;
  requiresApiKey: boolean;
  envVars: string[];
  providerMode?: string;
  description: string;
}

export type RadarWorkModeOption = 'remote' | 'hybrid' | 'onsite';
export type RadarEmploymentTypeOption = Exclude<EmploymentType, 'unspecified'>;
export type RadarSeniorityOption = Exclude<SeniorityLevel, 'unspecified'>;
export type RadarRoleFamilyOption = RoleFamilyOption;

export interface RadarMultiSelectFilters {
  workModes: RadarWorkModeOption[];
  employmentTypes: RadarEmploymentTypeOption[];
  locations: string[];
  roleFamilies: RadarRoleFamilyOption[];
  techStacks: string[];
  seniorityLevels: RadarSeniorityOption[];
  excludedKeywords: string[];
  excludedCompanies: string[];
  minSalaryUsd?: number | null;
  postedWithinDays?: number | null;
  remoteBangladeshOnly?: boolean;
}

export interface RadarFilterPreset extends RadarMultiSelectFilters {
  id: string;
  name: string;
  targetKeywords?: string[];
  minEligibilityThreshold?: number;
  createdAt: string;
}

export type RadarDecisionBucket = 'applied' | 'eligible' | 'filtered';

export type RadarActionStatus =
  | 'new_match'
  | 'gmail_draft_ready'
  | 'portal_action_ready'
  | 'applied'
  | 'filtered_out';

export type RadarFollowUpStatus =
  | 'none'
  | 'scheduled'
  | 'follow_up_due'
  | 'interviewing'
  | 'closed';

export interface RadarPreferences {
  targetKeywords: string[];
  minEligibilityThreshold: number;
  workModes: RadarWorkModeOption[];
  employmentTypes: RadarEmploymentTypeOption[];
  locations: string[];
  roleFamilies: RadarRoleFamilyOption[];
  techStacks: string[];
  seniorityLevels: RadarSeniorityOption[];
  excludedKeywords: string[];
  excludedCompanies: string[];
  minSalaryUsd?: number | null;
  postedWithinDays?: number | null;
  remoteBangladeshOnly?: boolean;
  savedPresets: RadarFilterPreset[];
  maxAutoDraftsPerScan: number;
  autoGenerateKits: boolean;
  autoDraftGmail: boolean;
  scheduledScanEnabled: boolean;
  scheduledScanIntervalMinutes: number;
  enabledSources: RadarFeedId[];
  greenhouseBoards: string[];
  leverBoards: string[];
  ashbyBoards: string[];
  updatedAt: string;
}

export interface RadarQueueItem {
  id: string;
  kind: 'jd' | 'url';
  label: string;
  sourceUrl?: string;
  pastedText?: string;
  addedAt: string;
  scannedAt?: string;
}

export interface RadarCandidateJob {
  fingerprint: string;
  externalId?: string;
  source: RadarSourceType;
  sourceLabel: string;
  title: string;
  company: string;
  location: string;
  workMode: WorkMode;
  employmentType?: EmploymentType;
  seniority?: SeniorityLevel;
  roleFamilies?: RadarRoleFamilyOption[];
  requiredYearsExperience?: number;
  minSalaryUsd?: number;
  visaSponsorship?: boolean;
  salary?: string;
  publishedAt?: string;
  sourceUrl?: string;
  applicationLink?: string;
  applicationEmail?: string;
  rawText: string;
  requiredSkills: string[];
  niceToHaveSkills: string[];
  responsibilities: string[];
}

export interface RadarScoreDetails {
  eligibilityScore: number;
  atsReadinessScore: number;
  scoringMode: 'gemini' | 'deterministic';
  modelUsed?: string;
  matchedSkills: string[];
  adjacentSkills: string[];
  missingRequiredSkills: string[];
  missingNiceToHaveSkills: string[];
  matchedKeywords: string[];
  excludedHits: string[];
  excludedCompanyHits?: string[];
  workModeMatched: boolean;
  criteriaPassed?: boolean;
  matchedFilters?: string[];
  missedFilters?: string[];
  experienceGapNote?: string;
  matchReasons: string[];
  filterReasons: string[];
}

export interface RadarJobRecord {
  id: string;
  fingerprint: string;
  externalId?: string;
  source: RadarSourceType;
  sourceLabel: string;
  title: string;
  company: string;
  location: string;
  workMode: WorkMode;
  employmentType?: EmploymentType;
  seniority?: SeniorityLevel;
  roleFamilies?: RadarRoleFamilyOption[];
  requiredYearsExperience?: number;
  minSalaryUsd?: number;
  visaSponsorship?: boolean;
  isNewInLastScan?: boolean;
  salary?: string;
  publishedAt?: string;
  discoveredAt: string;
  scannedAt: string;
  sourceUrl?: string;
  applicationLink?: string;
  applicationEmail?: string;
  rawText: string;
  requiredSkills: string[];
  niceToHaveSkills: string[];
  responsibilities: string[];
  bucket: RadarDecisionBucket;
  actionStatus: RadarActionStatus;
  score: RadarScoreDetails;
  scoreCacheKey?: string;
  packetId?: string;
  resumeSnapshotMarkdown?: string;
  resumePdfFilename?: string;
  gmailDraftId?: string;
  gmailDraftUrl?: string;
  gmailDraftedAt?: string;
  saved?: boolean;
  savedAt?: string;
  appliedAt?: string;
  followUpStatus?: RadarFollowUpStatus;
  followUpDate?: string;
  followUpNotes?: string;
}

export interface RadarNotification {
  id: string;
  jobId: string;
  packetId?: string;
  title: string;
  company: string;
  score: number;
  actionStatus: RadarActionStatus;
  sourceLabel: string;
  message: string;
  createdAt: string;
  read: boolean;
}

export interface RadarScanSourceStat {
  providerId?: RadarFeedId;
  source: string;
  fetched: number;
  status: RadarProviderStatus;
  notice?: string;
}

export interface RadarScanSummary {
  scannedAt: string;
  scoringMode: 'gemini' | 'deterministic';
  modelUsed?: string;
  totalDiscovered: number;
  totalEvaluated: number;
  eligibleCount: number;
  filteredCount: number;
  appliedCount: number;
  newEligibleCount: number;
  autoGeneratedPackets: number;
  autoCreatedGmailDrafts: number;
  portalReadyCount: number;
  highMatchAlertsCreated: number;
  cachedScoresReused?: number;
  batchLimitedCount?: number;
  sourceStats: RadarScanSourceStat[];
  warnings: string[];
}

export interface RadarStateResponse {
  preferences: RadarPreferences;
  jobs: RadarJobRecord[];
  queue: RadarQueueItem[];
  notifications: RadarNotification[];
  lastScan: RadarScanSummary | null;
  providers?: JobSearchProviderInfo[];
}

export interface RadarScanRequest {
  profile?: CandidateProfile;
  preferences?: Partial<RadarPreferences>;
  queue?: RadarQueueItem[];
  existingJobs?: RadarJobRecord[];
  includeSavedIntakeJobs?: boolean;
  sourcesOverride?: RadarFeedId[];
}

export interface RadarScanResponse {
  summary: RadarScanSummary;
  preferences: RadarPreferences;
  jobs: RadarJobRecord[];
  queue: RadarQueueItem[];
  notifications: RadarNotification[];
  packets?: ApplicationPacket[];
  providers?: JobSearchProviderInfo[];
}

export interface UpdateRadarJobRequest {
  bucket?: RadarDecisionBucket;
  actionStatus?: RadarActionStatus;
  saved?: boolean;
  followUpStatus?: RadarFollowUpStatus;
  followUpDate?: string;
  followUpNotes?: string;
  appliedAt?: string;
  job?: RadarJobRecord;
}

export interface RadarDigestResponse {
  createdInGmail: boolean;
  to?: string;
  subject: string;
  body: string;
  gmailDraftUrl?: string;
  gmailComposeUrl: string;
  count: number;
}

export const RADAR_FEED_ORDER: RadarFeedId[] = [
  'google_jobs',
  'linkedin_jobs',
  'remotive',
  'arbeitnow',
  'himalayas',
  'greenhouse',
  'lever',
  'ashby',
  'queued',
];

export const RADAR_FEED_LABELS: Record<RadarFeedId, string> = {
  google_jobs: 'Google Jobs API',
  linkedin_jobs: 'LinkedIn Jobs API',
  remotive: 'Remotive',
  arbeitnow: 'Arbeitnow',
  himalayas: 'Himalayas',
  greenhouse: 'Greenhouse Boards',
  lever: 'Lever Boards',
  ashby: 'Ashby Boards',
  queued: 'Pasted JDs & URLs',
};

export const RADAR_FOLLOW_UP_LABELS: Record<RadarFollowUpStatus, string> = {
  none: 'No Follow-Up',
  scheduled: 'Follow-Up Scheduled',
  follow_up_due: 'Follow-Up Due',
  interviewing: 'Interviewing',
  closed: 'Closed',
};

export const RADAR_WORK_MODE_OPTIONS: RadarWorkModeOption[] = [
  'remote',
  'hybrid',
  'onsite',
];

export const RADAR_EMPLOYMENT_TYPE_OPTIONS: RadarEmploymentTypeOption[] = [
  'full_time',
  'contract',
  'part_time',
  'freelance',
  'internship',
];

export const RADAR_EMPLOYMENT_TYPE_LABELS: Record<EmploymentType, string> = {
  full_time: 'Full-Time',
  contract: 'Contract',
  part_time: 'Part-Time',
  freelance: 'Freelance',
  internship: 'Internship',
  unspecified: 'Unspecified',
};

export const RADAR_SENIORITY_OPTIONS: RadarSeniorityOption[] = [
  'junior',
  'mid',
  'senior',
  'lead',
];

export const RADAR_SENIORITY_LABELS: Record<SeniorityLevel, string> = {
  junior: 'Junior',
  mid: 'Mid',
  senior: 'Senior',
  lead: 'Lead',
  unspecified: 'Unspecified',
};

export const RADAR_ROLE_FAMILY_OPTIONS: RadarRoleFamilyOption[] = [
  'full_stack',
  'frontend',
  'backend',
  'ai_automation',
];

export const RADAR_ROLE_FAMILY_LABELS: Record<RadarRoleFamilyOption, string> = {
  full_stack: 'Full-Stack',
  frontend: 'Frontend',
  backend: 'Backend',
  ai_automation: 'AI / Automation',
};

export const RADAR_LOCATION_PRESET_TAGS = [
  'Bangladesh',
  'Dhaka',
  'Worldwide / Remote',
  'APAC / UTC+0 to UTC+8',
  'Europe',
  'North America',
] as const;

export const RADAR_STACK_PRESET_TAGS = [
  'Next.js',
  'NestJS',
  'React',
  'TypeScript',
  'Node.js',
  'PostgreSQL',
  'Docker',
  'MongoDB',
  'Tailwind CSS',
  'Prisma',
  'REST API',
  'GraphQL',
  'AWS',
  'Python',
] as const;

export const EMPTY_RADAR_CLIENT_FILTERS: RadarMultiSelectFilters = {
  workModes: [],
  employmentTypes: [],
  locations: [],
  roleFamilies: [],
  techStacks: [],
  seniorityLevels: [],
  excludedKeywords: [],
  excludedCompanies: [],
  minSalaryUsd: null,
  postedWithinDays: null,
  remoteBangladeshOnly: false,
};

export const STARTER_RADAR_PRESETS: RadarFilterPreset[] = [
  {
    id: 'starter-remote-fullstack',
    name: 'Remote Full-Stack Next.js / NestJS (Full-Time or Contract)',
    workModes: ['remote'],
    employmentTypes: ['full_time', 'contract'],
    locations: ['Worldwide / Remote'],
    roleFamilies: ['full_stack'],
    techStacks: ['Next.js', 'NestJS', 'TypeScript', 'PostgreSQL'],
    seniorityLevels: ['mid', 'senior'],
    excludedKeywords: [],
    excludedCompanies: [],
    minSalaryUsd: null,
    remoteBangladeshOnly: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'starter-bangladesh-hybrid-remote',
    name: 'Bangladesh / Dhaka — Remote & Hybrid Full-Stack',
    workModes: ['remote', 'hybrid'],
    employmentTypes: ['full_time', 'contract', 'freelance'],
    locations: ['Bangladesh', 'Dhaka'],
    roleFamilies: ['full_stack', 'frontend', 'backend'],
    techStacks: ['React', 'Next.js', 'TypeScript', 'Node.js'],
    seniorityLevels: [],
    excludedKeywords: [],
    excludedCompanies: [],
    minSalaryUsd: null,
    remoteBangladeshOnly: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'starter-backend-ai',
    name: 'TypeScript Backend & AI Automation (Remote)',
    workModes: ['remote'],
    employmentTypes: ['full_time', 'contract'],
    locations: [],
    roleFamilies: ['backend', 'ai_automation'],
    techStacks: ['NestJS', 'Node.js', 'PostgreSQL', 'Docker'],
    seniorityLevels: ['mid', 'senior'],
    excludedKeywords: [],
    excludedCompanies: [],
    minSalaryUsd: null,
    remoteBangladeshOnly: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export const DEFAULT_RADAR_PREFERENCES: RadarPreferences = {
  targetKeywords: ['Full-Stack', 'Next.js', 'NestJS', 'React', 'TypeScript'],
  minEligibilityThreshold: 75,
  workModes: ['remote', 'hybrid', 'onsite'],
  employmentTypes: [],
  locations: [],
  roleFamilies: [],
  techStacks: [],
  seniorityLevels: [],
  excludedKeywords: [],
  excludedCompanies: [],
  minSalaryUsd: null,
  postedWithinDays: null,
  remoteBangladeshOnly: false,
  savedPresets: [],
  maxAutoDraftsPerScan: 5,
  autoGenerateKits: true,
  autoDraftGmail: true,
  scheduledScanEnabled: false,
  scheduledScanIntervalMinutes: 60,
  enabledSources: [
    'google_jobs',
    'linkedin_jobs',
    'remotive',
    'arbeitnow',
    'himalayas',
    'greenhouse',
    'lever',
    'ashby',
    'queued',
  ],
  greenhouseBoards: ['vercel'],
  leverBoards: ['palantir'],
  ashbyBoards: ['linear'],
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const VALID_INTERVALS = [15, 30, 60, 180] as const;

function dedupeStringList(values: unknown, maxLen: number): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of values) {
    if (typeof item !== 'string') continue;
    const cleaned = item.trim();
    if (!cleaned || cleaned.length > 64) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxLen) break;
  }
  return out;
}

function sanitizeWorkModes(
  values: unknown,
  fallback: RadarWorkModeOption[]
): RadarWorkModeOption[] {
  if (!Array.isArray(values)) return [...fallback];
  const filtered = values.filter(
    (m): m is RadarWorkModeOption =>
      m === 'remote' || m === 'hybrid' || m === 'onsite'
  );
  return filtered.length > 0 ? Array.from(new Set(filtered)) : [...fallback];
}

function sanitizeEmploymentTypes(values: unknown): RadarEmploymentTypeOption[] {
  if (!Array.isArray(values)) return [];
  return Array.from(
    new Set(
      values.filter((v): v is RadarEmploymentTypeOption =>
        RADAR_EMPLOYMENT_TYPE_OPTIONS.includes(v as RadarEmploymentTypeOption)
      )
    )
  );
}

function sanitizeSeniorityLevels(values: unknown): RadarSeniorityOption[] {
  if (!Array.isArray(values)) return [];
  return Array.from(
    new Set(
      values.filter((v): v is RadarSeniorityOption =>
        RADAR_SENIORITY_OPTIONS.includes(v as RadarSeniorityOption)
      )
    )
  );
}

function sanitizeRoleFamilies(values: unknown): RadarRoleFamilyOption[] {
  if (!Array.isArray(values)) return [];
  return Array.from(
    new Set(
      values.filter((v): v is RadarRoleFamilyOption =>
        RADAR_ROLE_FAMILY_OPTIONS.includes(v as RadarRoleFamilyOption)
      )
    )
  );
}

function sanitizeMinSalary(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.max(1000, Math.min(1_000_000, Math.round(num)));
}

function sanitizePostedWithinDays(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.max(1, Math.min(90, Math.round(num)));
}

function sanitizePresets(values: unknown): RadarFilterPreset[] {
  if (!Array.isArray(values)) return [];
  const out: RadarFilterPreset[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Partial<RadarFilterPreset>;
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 80) : '';
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 64) : '';
    if (!name || !id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name,
      workModes: Array.isArray(item.workModes)
        ? Array.from(
            new Set(
              item.workModes.filter(
                (m): m is RadarWorkModeOption =>
                  m === 'remote' || m === 'hybrid' || m === 'onsite'
              )
            )
          )
        : [],
      employmentTypes: sanitizeEmploymentTypes(item.employmentTypes),
      locations: dedupeStringList(item.locations, 15),
      roleFamilies: sanitizeRoleFamilies(item.roleFamilies),
      techStacks: dedupeStringList(item.techStacks, 20),
      seniorityLevels: sanitizeSeniorityLevels(item.seniorityLevels),
      excludedKeywords: dedupeStringList(item.excludedKeywords, 25),
      excludedCompanies: dedupeStringList(item.excludedCompanies, 20),
      minSalaryUsd: sanitizeMinSalary(item.minSalaryUsd),
      postedWithinDays: sanitizePostedWithinDays(item.postedWithinDays),
      remoteBangladeshOnly: Boolean(item.remoteBangladeshOnly),
      targetKeywords:
        item.targetKeywords !== undefined
          ? dedupeStringList(item.targetKeywords, 20)
          : undefined,
      minEligibilityThreshold:
        typeof item.minEligibilityThreshold === 'number' &&
        Number.isFinite(item.minEligibilityThreshold)
          ? Math.max(30, Math.min(95, Math.round(item.minEligibilityThreshold)))
          : undefined,
      createdAt:
        typeof item.createdAt === 'string' && item.createdAt.trim()
          ? item.createdAt
          : new Date().toISOString(),
    });
    if (out.length >= 12) break;
  }
  return out;
}

function sanitizeBoardSlugs(values: unknown, fallback: string[]): string[] {
  if (!Array.isArray(values)) return fallback;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of values) {
    if (typeof item !== 'string') continue;
    const cleaned = item.trim().toLowerCase();
    if (!/^[a-z0-9_-]{1,64}$/.test(cleaned)) continue;
    if (seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= 6) break;
  }
  return out;
}

export function normalizeRadarPreferences(
  input?: Partial<RadarPreferences> | null
): RadarPreferences {
  const base = DEFAULT_RADAR_PREFERENCES;
  const thresholdRaw = Number(input?.minEligibilityThreshold);
  const minEligibilityThreshold = Number.isFinite(thresholdRaw)
    ? Math.max(30, Math.min(95, Math.round(thresholdRaw)))
    : base.minEligibilityThreshold;

  const maxAutoRaw = Number(input?.maxAutoDraftsPerScan);
  const maxAutoDraftsPerScan = Number.isFinite(maxAutoRaw)
    ? Math.max(1, Math.min(5, Math.round(maxAutoRaw)))
    : base.maxAutoDraftsPerScan;

  const workModes = sanitizeWorkModes(input?.workModes, base.workModes);

  const intervalRaw = Number(input?.scheduledScanIntervalMinutes);
  const scheduledScanIntervalMinutes = VALID_INTERVALS.includes(
    intervalRaw as (typeof VALID_INTERVALS)[number]
  )
    ? intervalRaw
    : base.scheduledScanIntervalMinutes;

  const enabledSourcesRaw = Array.isArray(input?.enabledSources)
    ? input.enabledSources.filter((s): s is RadarFeedId =>
        RADAR_FEED_ORDER.includes(s as RadarFeedId)
      )
    : base.enabledSources;
  const enabledSources: RadarFeedId[] =
    enabledSourcesRaw.length > 0
      ? Array.from(new Set(enabledSourcesRaw))
      : [...base.enabledSources];

  const targetKeywords =
    input?.targetKeywords !== undefined
      ? dedupeStringList(input.targetKeywords, 20)
      : [...base.targetKeywords];

  const excludedKeywords =
    input?.excludedKeywords !== undefined
      ? dedupeStringList(input.excludedKeywords, 25)
      : [...base.excludedKeywords];

  return {
    targetKeywords,
    minEligibilityThreshold,
    workModes,
    employmentTypes:
      input?.employmentTypes !== undefined
        ? sanitizeEmploymentTypes(input.employmentTypes)
        : [...base.employmentTypes],
    locations:
      input?.locations !== undefined
        ? dedupeStringList(input.locations, 15)
        : [...base.locations],
    roleFamilies:
      input?.roleFamilies !== undefined
        ? sanitizeRoleFamilies(input.roleFamilies)
        : [...base.roleFamilies],
    techStacks:
      input?.techStacks !== undefined
        ? dedupeStringList(input.techStacks, 20)
        : [...base.techStacks],
    seniorityLevels:
      input?.seniorityLevels !== undefined
        ? sanitizeSeniorityLevels(input.seniorityLevels)
        : [...base.seniorityLevels],
    excludedKeywords,
    excludedCompanies:
      input?.excludedCompanies !== undefined
        ? dedupeStringList(input.excludedCompanies, 20)
        : [...base.excludedCompanies],
    minSalaryUsd:
      input?.minSalaryUsd !== undefined
        ? sanitizeMinSalary(input.minSalaryUsd)
        : base.minSalaryUsd,
    postedWithinDays:
      input?.postedWithinDays !== undefined
        ? sanitizePostedWithinDays(input.postedWithinDays)
        : base.postedWithinDays,
    remoteBangladeshOnly:
      typeof input?.remoteBangladeshOnly === 'boolean'
        ? input.remoteBangladeshOnly
        : base.remoteBangladeshOnly,
    savedPresets:
      input?.savedPresets !== undefined
        ? sanitizePresets(input.savedPresets)
        : [...base.savedPresets],
    maxAutoDraftsPerScan,
    autoGenerateKits:
      typeof input?.autoGenerateKits === 'boolean'
        ? input.autoGenerateKits
        : base.autoGenerateKits,
    autoDraftGmail:
      typeof input?.autoDraftGmail === 'boolean'
        ? input.autoDraftGmail
        : base.autoDraftGmail,
    scheduledScanEnabled:
      typeof input?.scheduledScanEnabled === 'boolean'
        ? input.scheduledScanEnabled
        : base.scheduledScanEnabled,
    scheduledScanIntervalMinutes,
    enabledSources,
    greenhouseBoards:
      input?.greenhouseBoards !== undefined
        ? sanitizeBoardSlugs(input.greenhouseBoards, [])
        : [...base.greenhouseBoards],
    leverBoards:
      input?.leverBoards !== undefined
        ? sanitizeBoardSlugs(input.leverBoards, [])
        : [...base.leverBoards],
    ashbyBoards:
      input?.ashbyBoards !== undefined
        ? sanitizeBoardSlugs(input.ashbyBoards, [])
        : [...base.ashbyBoards],
    updatedAt:
      typeof input?.updatedAt === 'string' && input.updatedAt.trim()
        ? input.updatedAt
        : new Date().toISOString(),
  };
}

function decodeHtmlEntitiesOnce(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&#x0*27;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, code: string) => {
      const n = Number(code);
      return Number.isFinite(n) && n >= 32 && n <= 126
        ? String.fromCharCode(n)
        : ' ';
    });
}

/**
 * Decodes HTML entities first (handles Arbeitnow/Greenhouse escaped HTML),
 * removes script/style blocks and tags, then cleans whitespace.
 */
export function decodeAndStripHtml(raw: string, maxLen = 6500): string {
  if (!raw || !raw.trim()) return '';
  const decoded = decodeHtmlEntitiesOnce(raw);
  const stripped = decoded
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|section|article|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, ' ');

  return decodeHtmlEntitiesOnce(stripped)
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLen);
}

export function detectWorkMode(
  locationText: string,
  bodyText: string,
  explicitRemote?: boolean
): WorkMode {
  const combined = `${locationText} ${bodyText.slice(0, 1200)}`.toLowerCase();
  if (/\bhybrid\b/i.test(combined)) return 'hybrid';
  if (explicitRemote === true || /\bremote\b|\bwork from home\b|\bwfh\b/i.test(combined)) {
    return 'remote';
  }
  if (/\bon[\s-]?site\b|\bin[\s-]?office\b|\bin[\s-]?person\b/i.test(combined)) {
    return 'onsite';
  }
  if (explicitRemote === false) return 'onsite';
  return 'unspecified';
}

export function detectEmploymentType(
  title: string,
  bodyText: string,
  explicitType?: string
): EmploymentType {
  const combined = `${explicitType || ''} ${title} ${bodyText.slice(0, 1200)}`.toLowerCase();
  if (/\bintern(?:ship)?\b|\btrainee\b/i.test(combined)) return 'internship';
  if (/\bfreelance\b|\bfreelancer\b/i.test(combined)) return 'freelance';
  if (/\bcontract(?:or)?\b|\bfixed[\s-]?term\b|\bconsulting\b|\bproject[\s-]?based\b/i.test(combined)) {
    return 'contract';
  }
  if (/\bpart[\s-]?time\b|\b20\s*hrs?\b|\bhalf[\s-]?time\b/i.test(combined)) {
    return 'part_time';
  }
  if (/\bfull[\s-]?time\b|\bpermanent\b|\bregular\b|\bfte\b/i.test(combined)) {
    return 'full_time';
  }
  return 'unspecified';
}

export function detectSeniorityLevel(
  title: string,
  bodyText: string
): SeniorityLevel {
  const titleLower = title.toLowerCase();
  if (/\b(?:lead|principal|staff|architect|head of|engineering manager)\b/i.test(titleLower)) {
    return 'lead';
  }
  if (/\b(?:senior|sr\.?|iii)\b/i.test(titleLower)) {
    return 'senior';
  }
  if (/\b(?:junior|jr\.?|entry[\s-]?level|associate|intern(?:ship)?|graduate)\b/i.test(titleLower)) {
    return 'junior';
  }
  if (/\b(?:mid[\s-]?level|intermediate|ii)\b/i.test(titleLower)) {
    return 'mid';
  }

  const head = bodyText.slice(0, 1200);
  if (/\b(?:lead|principal|staff)\s+(?:engineer|developer|architect)\b/i.test(head)) {
    return 'lead';
  }
  const years = detectRequiredYearsExperience(head);
  if (years !== undefined) {
    if (years >= 7) return 'lead';
    if (years >= 5) return 'senior';
    if (years >= 2) return 'mid';
    return 'junior';
  }
  if (/\b(?:senior|5\+\s*years)\b/i.test(head)) return 'senior';
  if (/\b(?:mid[\s-]?level|2\+\s*years|3\+\s*years)\b/i.test(head)) return 'mid';
  if (/\b(?:junior|entry[\s-]?level|0-2\s*years)\b/i.test(head)) return 'junior';
  return 'unspecified';
}

export function detectRoleFamilies(
  title: string,
  bodyText: string,
  skills: string[] = []
): RadarRoleFamilyOption[] {
  const head = `${title} ${bodyText.slice(0, 1400)} ${skills.join(' ')}`.toLowerCase();
  const families = new Set<RadarRoleFamilyOption>();

  if (/\bfull[\s-]?stack\b|\bproduct\s+engineer\b/i.test(head)) {
    families.add('full_stack');
  }
  if (/\bfront[\s-]?end\b|\bui\s+engineer\b|\breact\b|\bnext\.?js\b|\bvue\b|\bangular\b/i.test(head)) {
    families.add('frontend');
  }
  if (/\bback[\s-]?end\b|\bserver[\s-]?side\b|\bnest\.?js\b|\bnode\.?js\b|\bapi\s+engineer\b|\bpostgresql\b|\bmicroservices\b/i.test(head)) {
    families.add('backend');
  }
  if (/\b(?:ai|llm|machine\s+learning|generative\s+ai|automation|agentic|gemini|openai|rag|langchain|pytorch|tensorflow)\b/i.test(head)) {
    families.add('ai_automation');
  }

  if (
    !families.has('full_stack') &&
    families.has('frontend') &&
    families.has('backend')
  ) {
    families.add('full_stack');
  }

  return Array.from(families);
}

export function extractSalaryInfo(
  text: string,
  explicitSalary?: string
): { salary?: string; minSalaryUsd?: number } {
  const source = `${explicitSalary || ''}\n${text.slice(0, 2000)}`;
  const currencyMatch = source.match(
    /(?:\$|USD\s*|US\$\s*|€|EUR\s*|£|GBP\s*)(\d{2,3}(?:,\d{3})+|\d{2,3}\s*[kK])(?:\s*(?:-|–|to)\s*(?:\$|USD\s*|US\$\s*|€|EUR\s*|£|GBP\s*)?(\d{2,3}(?:,\d{3})+|\d{2,3}\s*[kK]))?(?:\s*\/?\s*(?:hr|hour|yr|year|annum|mo|month))?/i
  );

  let minSalaryUsd: number | undefined;
  let salary = explicitSalary?.trim() || undefined;

  if (currencyMatch?.[1]) {
    if (!salary) {
      salary = currencyMatch[0].trim();
    }
    const rawNum = currencyMatch[1].replace(/,/g, '').trim();
    const isK = /k$/i.test(rawNum);
    const parsed = Number(rawNum.replace(/[kK]$/, ''));
    if (Number.isFinite(parsed) && parsed > 0) {
      let annualized = isK ? parsed * 1000 : parsed;
      const whole = currencyMatch[0].toLowerCase();
      if (/\/?\s*(?:hr|hour)\b/.test(whole) && annualized < 500) {
        annualized = Math.round(annualized * 2000);
      } else if (/\/?\s*(?:mo|month)\b/.test(whole) && annualized < 30000) {
        annualized = Math.round(annualized * 12);
      } else if (annualized < 1000 && annualized >= 20) {
        annualized = annualized * 1000;
      }
      if (annualized >= 1000) {
        minSalaryUsd = Math.round(annualized);
      }
    }
  }

  return { salary, minSalaryUsd };
}

export function detectVisaSponsorship(text: string): boolean {
  return /\b(?:visa\s+sponsorship|sponsor(?:s|ing)?\s+visa|relocation\s+(?:support|assistance|package))\b/i.test(
    text
  );
}

const RESTRICTED_NON_BD_LOCATION_RE =
  /\b(?:us[\s-]?only|usa[\s-]?only|u\.s\.[\s-]?only|united\s+states[\s-]?only|canada[\s-]?only|uk[\s-]?only|eu[\s-]?only|europe[\s-]?only|americas[\s-]?only|north\s+america[\s-]?only|australia[\s-]?only|must\s+(?:be\s+)?(?:located|reside|based|authorized\s+to\s+work)\s+in\s+(?:the\s+)?(?:us|usa|united\s+states|uk|eu|europe|canada|australia))\b/i;

export function isJobRemoteBangladeshCompatible(
  location: string,
  workMode: WorkMode,
  rawText: string
): boolean {
  const head = `${location}\n${rawText.slice(0, 1500)}`;
  if (/\b(?:bangladesh|dhaka)\b/i.test(head)) return true;
  if (workMode !== 'remote') return false;
  if (RESTRICTED_NON_BD_LOCATION_RE.test(head)) return false;

  const locLower = location.toLowerCase();
  if (
    /\b(?:worldwide|global|anywhere|international|apac|asia|south\s*asia|remote\s*\(remote\)|^remote$)\b/i.test(
      locLower
    )
  ) {
    return true;
  }
  if (
    /\b(?:usa|united\s+states|us\b|canada|uk\b|united\s+kingdom|germany|france|europe|eu\b|latam|americas|australia)\b/i.test(
      locLower
    )
  ) {
    return false;
  }
  return true;
}

export function matchesLocationTag(
  job: { location: string; workMode: WorkMode; rawText: string },
  tag: string
): boolean {
  const cleanTag = tag.trim().toLowerCase();
  if (!cleanTag) return true;
  const hay = `${job.location}\n${job.rawText.slice(0, 1500)}`;
  const hayLower = hay.toLowerCase();

  if (cleanTag === 'dhaka') {
    return /\bdhaka\b/i.test(hayLower);
  }
  if (cleanTag === 'bangladesh') {
    return /\b(?:bangladesh|dhaka)\b/i.test(hayLower);
  }
  if (cleanTag === 'worldwide / remote' || cleanTag === 'worldwide') {
    if (job.workMode !== 'remote') return false;
    if (RESTRICTED_NON_BD_LOCATION_RE.test(hay)) return false;
    return /\b(?:worldwide|global|anywhere|international|remote)\b/i.test(
      job.location
    );
  }
  if (cleanTag.startsWith('apac')) {
    return (
      /\b(?:apac|asia|south\s*asia|southeast\s*asia|bangladesh|dhaka|india|bengaluru|singapore|malaysia|indonesia|vietnam|japan|utc\s*\+|gmt\s*\+|ist|bst|sgt)\b/i.test(
        hayLower
      ) ||
      (job.workMode === 'remote' &&
        /\b(?:worldwide|global|anywhere)\b/i.test(job.location.toLowerCase()))
    );
  }
  if (cleanTag === 'europe') {
    return /\b(?:europe|emea|eu\b|uk\b|united\s+kingdom|london|germany|berlin|munich|france|paris|netherlands|amsterdam|spain|poland|ireland|sweden|cet|cest)\b/i.test(
      hayLower
    );
  }
  if (cleanTag === 'north america') {
    return /\b(?:north\s+america|usa|u\.s\.|united\s+states|us[\s-]only|canada|toronto|vancouver|new\s+york|san\s+francisco|austin|seattle|americas|est|pst|cst|mst)\b/i.test(
      hayLower
    );
  }

  const escaped = cleanTag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i').test(hay);
}

export function toIsoDate(raw: unknown): string | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw < 1e12 ? raw * 1000 : raw;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  if (typeof raw === 'string' && raw.trim()) {
    const d = new Date(raw.trim());
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  return undefined;
}

export function buildRadarFingerprint(
  source: RadarSourceType,
  externalId: string | undefined,
  title: string,
  company: string,
  url?: string
): string {
  const cleanExternal = externalId?.trim().toLowerCase();
  if (cleanExternal) {
    return `${source}:${cleanExternal}`;
  }
  const cleanUrl = url?.trim().toLowerCase().replace(/[?#].*$/, '');
  if (cleanUrl) {
    return `${source}:${cleanUrl}`;
  }
  const slug = `${title}::${company}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${source}:${slug || 'role'}`;
}

export function extractSkillsAndResponsibilities(
  text: string,
  extraTags: string[] = []
): {
  requiredSkills: string[];
  niceToHaveSkills: string[];
  responsibilities: string[];
} {
  const niceMarker = text.search(
    /\b(?:nice\s+to\s+have|bonus(?:\s+skills)?|preferred(?:\s+qualifications)?|plus)\b/i
  );
  const reqSegment = niceMarker > 0 ? text.slice(0, niceMarker) : text;
  const niceSegment = niceMarker > 0 ? text.slice(niceMarker) : '';

  const reqSet = new Set<string>(extractSkillsFromText(reqSegment));
  for (const tag of extraTags) {
    const norm = normalizeSkillName(tag);
    if (norm && norm.length <= 28) {
      const fromDict = extractSkillsFromText(norm);
      for (const s of fromDict) reqSet.add(s);
    }
  }
  const requiredSkills = Array.from(reqSet);
  const reqLower = new Set(requiredSkills.map((s) => s.toLowerCase()));
  const niceToHaveSkills = extractSkillsFromText(niceSegment).filter(
    (s) => !reqLower.has(s.toLowerCase())
  );

  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const responsibilities: string[] = [];
  for (const line of lines) {
    if (/^(?:[-*•]|\d+[.)])\s+/.test(line)) {
      const cleaned = line.replace(/^(?:[-*•]|\d+[.)])\s+/, '').trim();
      if (cleaned.length >= 16 && responsibilities.length < 6) {
        responsibilities.push(normalizeInlinePunctuation(cleaned));
      }
    }
  }
  if (responsibilities.length === 0) {
    const sentences = text
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 30 && s.length <= 200);
    responsibilities.push(...sentences.slice(0, 4));
  }

  return { requiredSkills, niceToHaveSkills, responsibilities };
}

export function parseRemotiveJobs(
  payload: unknown,
  limit = 25
): RadarCandidateJob[] {
  const jobsRaw =
    payload && typeof payload === 'object' && Array.isArray((payload as { jobs?: unknown[] }).jobs)
      ? ((payload as { jobs: unknown[] }).jobs)
      : [];

  const out: RadarCandidateJob[] = [];
  for (const item of jobsRaw.slice(0, limit)) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const title = typeof row.title === 'string' ? row.title.trim() : '';
    const company = typeof row.company_name === 'string' ? row.company_name.trim() : '';
    const url = typeof row.url === 'string' ? row.url.trim() : undefined;
    const desc =
      typeof row.description === 'string'
        ? decodeAndStripHtml(row.description)
        : '';
    if (!title || !desc) continue;

    const tags = Array.isArray(row.tags)
      ? row.tags.filter((t): t is string => typeof t === 'string')
      : [];
    const location =
      typeof row.candidate_required_location === 'string' &&
      row.candidate_required_location.trim()
        ? row.candidate_required_location.trim()
        : 'Remote';
    const salary =
      typeof row.salary === 'string' && row.salary.trim() ? row.salary.trim() : undefined;
    const rawText = [
      `Role: ${title}`,
      company ? `Company: ${company}` : '',
      `Location: ${location}`,
      tags.length > 0 ? `Tags: ${tags.join(', ')}` : '',
      salary ? `Compensation: ${salary}` : '',
      '',
      desc,
    ]
      .filter(Boolean)
      .join('\n');

    const { requiredSkills, niceToHaveSkills, responsibilities } =
      extractSkillsAndResponsibilities(rawText, tags);
    const externalId =
      row.id !== undefined && row.id !== null ? String(row.id) : url;
    const workMode = detectWorkMode(location, rawText, true);
    const salaryInfo = extractSalaryInfo(rawText, salary);
    const explicitType = typeof row.job_type === 'string' ? row.job_type : undefined;

    out.push({
      fingerprint: buildRadarFingerprint('remotive', externalId, title, company || 'Hiring Team', url),
      externalId,
      source: 'remotive',
      sourceLabel: 'Remotive',
      title,
      company: company || 'Hiring Team',
      location,
      workMode,
      employmentType: detectEmploymentType(title, rawText, explicitType),
      seniority: detectSeniorityLevel(title, rawText),
      roleFamilies: detectRoleFamilies(title, rawText, [...requiredSkills, ...niceToHaveSkills]),
      requiredYearsExperience: detectRequiredYearsExperience(rawText),
      minSalaryUsd: salaryInfo.minSalaryUsd,
      visaSponsorship: detectVisaSponsorship(rawText),
      salary: salaryInfo.salary,
      publishedAt: toIsoDate(row.publication_date),
      sourceUrl: url,
      applicationLink: url,
      applicationEmail: extractBestApplicationEmail(rawText),
      rawText,
      requiredSkills,
      niceToHaveSkills,
      responsibilities,
    });
  }
  return out;
}

export function parseArbeitnowJobs(
  payload: unknown,
  limit = 30
): RadarCandidateJob[] {
  const rows =
    payload && typeof payload === 'object' && Array.isArray((payload as { data?: unknown[] }).data)
      ? ((payload as { data: unknown[] }).data)
      : [];

  const out: RadarCandidateJob[] = [];
  for (const item of rows.slice(0, limit)) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const title = typeof row.title === 'string' ? row.title.trim() : '';
    const company = typeof row.company_name === 'string' ? row.company_name.trim() : '';
    const url = typeof row.url === 'string' ? row.url.trim() : undefined;
    const desc =
      typeof row.description === 'string'
        ? decodeAndStripHtml(row.description)
        : '';
    if (!title || !desc) continue;

    const tags = Array.isArray(row.tags)
      ? row.tags.filter((t): t is string => typeof t === 'string')
      : [];
    const location =
      typeof row.location === 'string' && row.location.trim()
        ? row.location.trim()
        : row.remote === true
          ? 'Remote'
          : 'Unspecified';
    const rawText = [
      `Role: ${title}`,
      company ? `Company: ${company}` : '',
      `Location: ${location}`,
      tags.length > 0 ? `Tags: ${tags.join(', ')}` : '',
      '',
      desc,
    ]
      .filter(Boolean)
      .join('\n');

    const { requiredSkills, niceToHaveSkills, responsibilities } =
      extractSkillsAndResponsibilities(rawText, tags);
    const externalId = typeof row.slug === 'string' ? row.slug : url;
    const workMode = detectWorkMode(
      location,
      rawText,
      typeof row.remote === 'boolean' ? row.remote : undefined
    );
    const jobTypesStr = Array.isArray(row.job_types)
      ? row.job_types.filter((t): t is string => typeof t === 'string').join(' ')
      : undefined;
    const salaryInfo = extractSalaryInfo(rawText);

    out.push({
      fingerprint: buildRadarFingerprint('arbeitnow', externalId, title, company || 'Hiring Team', url),
      externalId,
      source: 'arbeitnow',
      sourceLabel: 'Arbeitnow',
      title,
      company: company || 'Hiring Team',
      location,
      workMode,
      employmentType: detectEmploymentType(title, rawText, jobTypesStr),
      seniority: detectSeniorityLevel(title, rawText),
      roleFamilies: detectRoleFamilies(title, rawText, [...requiredSkills, ...niceToHaveSkills]),
      requiredYearsExperience: detectRequiredYearsExperience(rawText),
      minSalaryUsd: salaryInfo.minSalaryUsd,
      visaSponsorship: detectVisaSponsorship(rawText),
      salary: salaryInfo.salary,
      publishedAt: toIsoDate(row.created_at),
      sourceUrl: url,
      applicationLink: url,
      applicationEmail: extractBestApplicationEmail(rawText),
      rawText,
      requiredSkills,
      niceToHaveSkills,
      responsibilities,
    });
  }
  return out;
}

export function parseHimalayasJobs(
  payload: unknown,
  limit = 25
): RadarCandidateJob[] {
  const rows =
    payload && typeof payload === 'object' && Array.isArray((payload as { jobs?: unknown[] }).jobs)
      ? ((payload as { jobs: unknown[] }).jobs)
      : [];

  const out: RadarCandidateJob[] = [];
  for (const item of rows.slice(0, limit)) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const title = typeof row.title === 'string' ? row.title.trim() : '';
    const company = typeof row.companyName === 'string' ? row.companyName.trim() : '';
    const applyLink =
      typeof row.applicationLink === 'string' && row.applicationLink.trim()
        ? row.applicationLink.trim()
        : undefined;
    const guid = typeof row.guid === 'string' ? row.guid.trim() : undefined;
    const descRaw =
      typeof row.description === 'string' && row.description.trim()
        ? row.description
        : typeof row.excerpt === 'string'
          ? row.excerpt
          : '';
    const desc = decodeAndStripHtml(descRaw);
    if (!title || !desc) continue;

    const locRestrictions = Array.isArray(row.locationRestrictions)
      ? row.locationRestrictions.filter((x): x is string => typeof x === 'string' && Boolean(x.trim()))
      : [];
    const location =
      locRestrictions.length > 0
        ? `Remote (${locRestrictions.slice(0, 3).join(', ')})`
        : 'Remote (Worldwide)';

    const categories = Array.isArray(row.categories)
      ? row.categories.filter((c): c is string => typeof c === 'string')
      : [];

    const minSal = typeof row.minSalary === 'number' ? row.minSalary : null;
    const maxSal = typeof row.maxSalary === 'number' ? row.maxSalary : null;
    const currency = typeof row.currency === 'string' ? row.currency : 'USD';
    const salary =
      minSal && maxSal
        ? `${currency} ${minSal.toLocaleString()} - ${maxSal.toLocaleString()}`
        : minSal
          ? `${currency} ${minSal.toLocaleString()}+`
          : undefined;

    const rawText = [
      `Role: ${title}`,
      company ? `Company: ${company}` : '',
      `Location: ${location}`,
      categories.length > 0 ? `Categories: ${categories.join(', ')}` : '',
      salary ? `Compensation: ${salary}` : '',
      '',
      desc,
    ]
      .filter(Boolean)
      .join('\n');

    const { requiredSkills, niceToHaveSkills, responsibilities } =
      extractSkillsAndResponsibilities(rawText, categories);
    const sourceUrl =
      guid && /^https?:\/\//i.test(guid) ? guid : applyLink;
    const externalId = guid || applyLink;
    const workMode = detectWorkMode(location, rawText, true);
    const empTypeStr =
      typeof row.employmentType === 'string' ? row.employmentType : undefined;
    const seniorityHint = Array.isArray(row.seniority)
      ? row.seniority.filter((s): s is string => typeof s === 'string').join(' ')
      : typeof row.seniority === 'string'
        ? row.seniority
        : '';
    const salaryInfo = extractSalaryInfo(rawText, salary);

    out.push({
      fingerprint: buildRadarFingerprint('himalayas', externalId, title, company || 'Hiring Team', sourceUrl),
      externalId,
      source: 'himalayas',
      sourceLabel: 'Himalayas',
      title,
      company: company || 'Hiring Team',
      location,
      workMode,
      employmentType: detectEmploymentType(title, rawText, empTypeStr),
      seniority: detectSeniorityLevel(`${title} ${seniorityHint}`, rawText),
      roleFamilies: detectRoleFamilies(title, rawText, [...requiredSkills, ...niceToHaveSkills]),
      requiredYearsExperience: detectRequiredYearsExperience(rawText),
      minSalaryUsd: minSal && minSal >= 1000 ? Math.round(minSal) : salaryInfo.minSalaryUsd,
      visaSponsorship: detectVisaSponsorship(rawText),
      salary: salary ?? salaryInfo.salary,
      publishedAt: toIsoDate(row.pubDate),
      sourceUrl,
      applicationLink: applyLink || sourceUrl,
      applicationEmail: extractBestApplicationEmail(rawText),
      rawText,
      requiredSkills,
      niceToHaveSkills,
      responsibilities,
    });
  }
  return out;
}

export function formatBoardName(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}

export function parseGreenhouseJobs(
  boardSlug: string,
  payload: unknown,
  limit = 20
): RadarCandidateJob[] {
  const rows =
    payload && typeof payload === 'object' && Array.isArray((payload as { jobs?: unknown[] }).jobs)
      ? ((payload as { jobs: unknown[] }).jobs)
      : [];

  const boardLabel = formatBoardName(boardSlug);
  const out: RadarCandidateJob[] = [];
  for (const item of rows.slice(0, limit)) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const title = typeof row.title === 'string' ? row.title.trim() : '';
    const company =
      typeof row.company_name === 'string' && row.company_name.trim()
        ? row.company_name.trim()
        : boardLabel;
    const url = typeof row.absolute_url === 'string' ? row.absolute_url.trim() : undefined;
    const content =
      typeof row.content === 'string' ? decodeAndStripHtml(row.content) : '';
    if (!title || !content) continue;

    const locObj =
      row.location && typeof row.location === 'object'
        ? (row.location as { name?: unknown })
        : null;
    const location =
      typeof locObj?.name === 'string' && locObj.name.trim()
        ? locObj.name.trim()
        : 'Unspecified';

    const rawText = [
      `Role: ${title}`,
      `Company: ${company}`,
      `Location: ${location}`,
      '',
      content,
    ].join('\n');

    const { requiredSkills, niceToHaveSkills, responsibilities } =
      extractSkillsAndResponsibilities(rawText);
    const externalId =
      row.id !== undefined && row.id !== null ? `${boardSlug}-${row.id}` : url;
    const salaryInfo = extractSalaryInfo(rawText);

    out.push({
      fingerprint: buildRadarFingerprint('greenhouse', externalId, title, company, url),
      externalId,
      source: 'greenhouse',
      sourceLabel: `Greenhouse (${boardSlug})`,
      title,
      company,
      location,
      workMode: detectWorkMode(location, rawText),
      employmentType: detectEmploymentType(title, rawText),
      seniority: detectSeniorityLevel(title, rawText),
      roleFamilies: detectRoleFamilies(title, rawText, [...requiredSkills, ...niceToHaveSkills]),
      requiredYearsExperience: detectRequiredYearsExperience(rawText),
      minSalaryUsd: salaryInfo.minSalaryUsd,
      visaSponsorship: detectVisaSponsorship(rawText),
      salary: salaryInfo.salary,
      publishedAt: toIsoDate(row.updated_at),
      sourceUrl: url,
      applicationLink: url,
      applicationEmail: extractBestApplicationEmail(rawText),
      rawText,
      requiredSkills,
      niceToHaveSkills,
      responsibilities,
    });
  }
  return out;
}

export function parseLeverJobs(
  boardSlug: string,
  payload: unknown,
  limit = 20
): RadarCandidateJob[] {
  const rows = Array.isArray(payload) ? payload : [];
  const company = formatBoardName(boardSlug);
  const out: RadarCandidateJob[] = [];

  for (const item of rows.slice(0, limit)) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const title = typeof row.text === 'string' ? row.text.trim() : '';
    const cats =
      row.categories && typeof row.categories === 'object'
        ? (row.categories as Record<string, unknown>)
        : {};
    const location =
      typeof cats.location === 'string' && cats.location.trim()
        ? cats.location.trim()
        : typeof row.workplaceType === 'string' && row.workplaceType.trim()
          ? row.workplaceType.trim()
          : 'Unspecified';

    const listBlocks = Array.isArray(row.lists)
      ? row.lists
          .filter((l): l is { text?: unknown; content?: unknown } => Boolean(l && typeof l === 'object'))
          .map((l) => {
            const heading = typeof l.text === 'string' ? l.text.trim() : '';
            const body = typeof l.content === 'string' ? decodeAndStripHtml(l.content, 2000) : '';
            return [heading, body].filter(Boolean).join('\n');
          })
      : [];

    const descPlain =
      typeof row.descriptionPlain === 'string' && row.descriptionPlain.trim()
        ? row.descriptionPlain.trim()
        : typeof row.description === 'string'
          ? decodeAndStripHtml(row.description)
          : '';
    const additionalPlain =
      typeof row.additionalPlain === 'string' ? row.additionalPlain.trim() : '';

    const body = [descPlain, ...listBlocks, additionalPlain]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 6500);
    if (!title || !body) continue;

    const hostedUrl = typeof row.hostedUrl === 'string' ? row.hostedUrl.trim() : undefined;
    const applyUrl = typeof row.applyUrl === 'string' ? row.applyUrl.trim() : hostedUrl;
    const workplaceType =
      typeof row.workplaceType === 'string' ? row.workplaceType : '';

    const rawText = [
      `Role: ${title}`,
      `Company: ${company}`,
      `Location: ${location}`,
      '',
      body,
    ].join('\n');

    const { requiredSkills, niceToHaveSkills, responsibilities } =
      extractSkillsAndResponsibilities(rawText);
    const externalId =
      typeof row.id === 'string' ? `${boardSlug}-${row.id}` : hostedUrl;
    const commitment = typeof cats.commitment === 'string' ? cats.commitment : undefined;
    const salaryInfo = extractSalaryInfo(rawText);

    out.push({
      fingerprint: buildRadarFingerprint('lever', externalId, title, company, hostedUrl),
      externalId,
      source: 'lever',
      sourceLabel: `Lever (${boardSlug})`,
      title,
      company,
      location,
      workMode: detectWorkMode(`${location} ${workplaceType}`, rawText),
      employmentType: detectEmploymentType(title, rawText, commitment),
      seniority: detectSeniorityLevel(title, rawText),
      roleFamilies: detectRoleFamilies(title, rawText, [...requiredSkills, ...niceToHaveSkills]),
      requiredYearsExperience: detectRequiredYearsExperience(rawText),
      minSalaryUsd: salaryInfo.minSalaryUsd,
      visaSponsorship: detectVisaSponsorship(rawText),
      salary: salaryInfo.salary,
      publishedAt: toIsoDate(row.createdAt),
      sourceUrl: hostedUrl,
      applicationLink: applyUrl,
      applicationEmail: extractBestApplicationEmail(rawText),
      rawText,
      requiredSkills,
      niceToHaveSkills,
      responsibilities,
    });
  }
  return out;
}

export function parseAshbyJobs(
  boardSlug: string,
  payload: unknown,
  limit = 20
): RadarCandidateJob[] {
  const rows =
    payload && typeof payload === 'object' && Array.isArray((payload as { jobs?: unknown[] }).jobs)
      ? ((payload as { jobs: unknown[] }).jobs)
      : [];

  const company = formatBoardName(boardSlug);
  const out: RadarCandidateJob[] = [];

  for (const item of rows.slice(0, limit)) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    if (row.isListed === false) continue;

    const title = typeof row.title === 'string' ? row.title.trim() : '';
    const descPlain =
      typeof row.descriptionPlain === 'string' && row.descriptionPlain.trim()
        ? row.descriptionPlain.trim().slice(0, 6500)
        : typeof row.descriptionHtml === 'string'
          ? decodeAndStripHtml(row.descriptionHtml)
          : '';
    if (!title || !descPlain) continue;

    const location =
      typeof row.location === 'string' && row.location.trim()
        ? row.location.trim()
        : row.isRemote === true
          ? 'Remote'
          : 'Unspecified';
    const workplaceType =
      typeof row.workplaceType === 'string' ? row.workplaceType : '';
    const jobUrl = typeof row.jobUrl === 'string' ? row.jobUrl.trim() : undefined;
    const applyUrl = typeof row.applyUrl === 'string' ? row.applyUrl.trim() : jobUrl;

    const rawText = [
      `Role: ${title}`,
      `Company: ${company}`,
      `Location: ${location}`,
      '',
      descPlain,
    ].join('\n');

    const { requiredSkills, niceToHaveSkills, responsibilities } =
      extractSkillsAndResponsibilities(rawText);
    const externalId =
      typeof row.id === 'string' ? `${boardSlug}-${row.id}` : jobUrl;
    const empTypeStr =
      typeof row.employmentType === 'string' ? row.employmentType : undefined;
    const salaryInfo = extractSalaryInfo(rawText);

    out.push({
      fingerprint: buildRadarFingerprint('ashby', externalId, title, company, jobUrl),
      externalId,
      source: 'ashby',
      sourceLabel: `Ashby (${boardSlug})`,
      title,
      company,
      location,
      workMode: detectWorkMode(
        `${location} ${workplaceType}`,
        rawText,
        typeof row.isRemote === 'boolean' ? row.isRemote : undefined
      ),
      employmentType: detectEmploymentType(title, rawText, empTypeStr),
      seniority: detectSeniorityLevel(title, rawText),
      roleFamilies: detectRoleFamilies(title, rawText, [...requiredSkills, ...niceToHaveSkills]),
      requiredYearsExperience: detectRequiredYearsExperience(rawText),
      minSalaryUsd: salaryInfo.minSalaryUsd,
      visaSponsorship: detectVisaSponsorship(rawText),
      salary: salaryInfo.salary,
      publishedAt: toIsoDate(row.publishedAt),
      sourceUrl: jobUrl,
      applicationLink: applyUrl,
      applicationEmail: extractBestApplicationEmail(rawText),
      rawText,
      requiredSkills,
      niceToHaveSkills,
      responsibilities,
    });
  }
  return out;
}

export function buildRadarCandidateFromParsedJob(
  job: ParsedJobPost,
  source: RadarSourceType,
  sourceLabel: string
): RadarCandidateJob {
  const combinedSkills = [...job.requiredSkills, ...job.niceToHaveSkills];
  const salaryInfo = extractSalaryInfo(job.rawText, job.salary);
  return {
    fingerprint: buildRadarFingerprint(
      source,
      job.id,
      job.title,
      job.company,
      job.sourceUrl || job.applicationLink
    ),
    externalId: job.id,
    source,
    sourceLabel,
    title: job.title,
    company: job.company,
    location: job.location,
    workMode: job.workMode,
    employmentType: job.employmentType ?? detectEmploymentType(job.title, job.rawText),
    seniority: job.seniority ?? detectSeniorityLevel(job.title, job.rawText),
    roleFamilies:
      job.roleFamilies && job.roleFamilies.length > 0
        ? job.roleFamilies
        : detectRoleFamilies(job.title, job.rawText, combinedSkills),
    requiredYearsExperience:
      job.requiredYearsExperience ?? detectRequiredYearsExperience(job.rawText),
    minSalaryUsd: salaryInfo.minSalaryUsd,
    visaSponsorship: detectVisaSponsorship(job.rawText),
    salary: salaryInfo.salary,
    publishedAt: job.createdAt,
    sourceUrl: job.sourceUrl,
    applicationLink: job.applicationLink || job.sourceUrl,
    applicationEmail: job.applicationEmail,
    rawText: job.rawText,
    requiredSkills: job.requiredSkills,
    niceToHaveSkills: job.niceToHaveSkills,
    responsibilities: job.responsibilities,
  };
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function keywordAppearsInText(text: string, keyword: string): boolean {
  const clean = keyword.trim();
  if (!clean) return false;
  const escaped = escapeRegExp(clean).replace(/\\\s+|\\-/g, '[\\s-]+');
  const pattern = new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i');
  if (pattern.test(text)) return true;

  const normalized = normalizeSkillName(clean);
  if (normalized && normalized.toLowerCase() !== clean.toLowerCase()) {
    const extracted = extractSkillsFromText(text);
    return extracted.some((s) => s.toLowerCase() === normalized.toLowerCase());
  }
  return false;
}

export function buildRadarCandidateCorpus(profile: CandidateProfile): string {
  return [
    profile.summary,
    profile.skills.join(', '),
    ...profile.experiences.flatMap((exp) => [exp.role, exp.company, ...exp.bullets]),
    ...profile.projects.flatMap((proj) => [
      proj.name,
      proj.description,
      proj.technologies.join(', '),
      ...proj.highlights,
      proj.readmeExcerpt ?? '',
    ]),
  ]
    .filter(Boolean)
    .join('\n');
}

export interface RadarFilterEvaluation {
  passed: boolean;
  matchedFilters: string[];
  missedFilters: string[];
  excludedKeywordHits: string[];
  excludedCompanyHits: string[];
  workModeMatched: boolean;
  matchedStackCount: number;
}

export function evaluateRadarFilters(
  job: Pick<
    RadarCandidateJob,
    | 'title'
    | 'company'
    | 'location'
    | 'workMode'
    | 'rawText'
    | 'requiredSkills'
    | 'niceToHaveSkills'
    | 'employmentType'
    | 'seniority'
    | 'roleFamilies'
    | 'salary'
    | 'minSalaryUsd'
    | 'publishedAt'
  >,
  filters: RadarMultiSelectFilters,
  options?: { mode?: 'live' | 'scan' }
): RadarFilterEvaluation {
  const mode = options?.mode ?? 'live';
  const searchableJobText = `${job.title}\n${job.company}\n${job.location}\n${job.requiredSkills.join(', ')}\n${job.niceToHaveSkills.join(', ')}\n${job.rawText}`;

  const matchedFilters: string[] = [];
  const missedFilters: string[] = [];

  // 1. Negative keywords & companies (NOR)
  const excludedKeywordHits: string[] = [];
  for (const ex of filters.excludedKeywords ?? []) {
    if (keywordAppearsInText(searchableJobText, ex)) {
      excludedKeywordHits.push(ex);
    }
  }
  if (excludedKeywordHits.length > 0) {
    missedFilters.push(
      `Matched excluded keyword(s): ${excludedKeywordHits.join(', ')}`
    );
  }

  const excludedCompanyHits: string[] = [];
  const companyLower = job.company.trim().toLowerCase();
  for (const comp of filters.excludedCompanies ?? []) {
    const clean = comp.trim();
    if (!clean) continue;
    if (
      keywordAppearsInText(job.company, clean) ||
      companyLower.includes(clean.toLowerCase())
    ) {
      excludedCompanyHits.push(clean);
    }
  }
  if (excludedCompanyHits.length > 0) {
    missedFilters.push(
      `Excluded company/agency match: ${excludedCompanyHits.join(', ')}`
    );
  }

  // 2. Work Mode (OR within group)
  let workModeMatched = true;
  if (filters.workModes.length > 0) {
    const allThreeSelected = filters.workModes.length >= 3;
    if (mode === 'scan' || allThreeSelected) {
      workModeMatched =
        job.workMode === 'unspecified' ||
        filters.workModes.includes(job.workMode as RadarWorkModeOption);
    } else {
      workModeMatched = filters.workModes.includes(
        job.workMode as RadarWorkModeOption
      );
    }

    if (workModeMatched) {
      if (!allThreeSelected && job.workMode !== 'unspecified') {
        matchedFilters.push(
          `Work: ${job.workMode === 'onsite' ? 'On-site' : job.workMode.charAt(0).toUpperCase() + job.workMode.slice(1)}`
        );
      }
    } else {
      missedFilters.push(
        `Work mode "${job.workMode}" is outside selected (${filters.workModes
          .map((m) => (m === 'onsite' ? 'On-site' : m))
          .join(', ')})`
      );
    }
  }

  // 3. Employment Type (OR within group)
  const empType =
    job.employmentType ?? detectEmploymentType(job.title, job.rawText);
  if (filters.employmentTypes.length > 0) {
    if (
      empType !== 'unspecified' &&
      filters.employmentTypes.includes(empType as RadarEmploymentTypeOption)
    ) {
      matchedFilters.push(`Type: ${RADAR_EMPLOYMENT_TYPE_LABELS[empType]}`);
    } else {
      missedFilters.push(
        `Employment type (${RADAR_EMPLOYMENT_TYPE_LABELS[empType]}) outside selected (${filters.employmentTypes
          .map((t) => RADAR_EMPLOYMENT_TYPE_LABELS[t])
          .join(', ')})`
      );
    }
  }

  // 4. Locations / Timezones (OR within group)
  if (filters.locations.length > 0) {
    const matchedLocs = filters.locations.filter((tag) =>
      matchesLocationTag(job, tag)
    );
    if (matchedLocs.length > 0) {
      matchedFilters.push(`Location: ${matchedLocs.join(', ')}`);
    } else {
      missedFilters.push(
        `Location "${job.location}" did not match selected region(s): ${filters.locations.join(', ')}`
      );
    }
  }

  // 5. Remote from Bangladesh toggle
  if (filters.remoteBangladeshOnly) {
    if (isJobRemoteBangladeshCompatible(job.location, job.workMode, job.rawText)) {
      matchedFilters.push('Bangladesh-compatible remote');
    } else {
      missedFilters.push('Not verified as remote-from-Bangladesh compatible');
    }
  }

  // 6. Role Families (OR within group)
  const roleFamilies =
    job.roleFamilies && job.roleFamilies.length > 0
      ? job.roleFamilies
      : detectRoleFamilies(job.title, job.rawText, [
          ...job.requiredSkills,
          ...job.niceToHaveSkills,
        ]);
  if (filters.roleFamilies.length > 0) {
    const familyHits = filters.roleFamilies.filter((rf) =>
      roleFamilies.includes(rf)
    );
    if (familyHits.length > 0) {
      matchedFilters.push(
        `Role: ${familyHits.map((f) => RADAR_ROLE_FAMILY_LABELS[f]).join(', ')}`
      );
    } else {
      missedFilters.push(
        `Role family outside selected (${filters.roleFamilies
          .map((f) => RADAR_ROLE_FAMILY_LABELS[f])
          .join(', ')})`
      );
    }
  }

  // 7. Tech Stacks (OR within group)
  const stackHits = (filters.techStacks ?? []).filter((st) =>
    keywordAppearsInText(searchableJobText, st)
  );
  if ((filters.techStacks ?? []).length > 0) {
    if (stackHits.length > 0) {
      matchedFilters.push(`Stack: ${stackHits.join(', ')}`);
    } else {
      missedFilters.push(
        `Tech stack missing selected (${filters.techStacks.join(', ')})`
      );
    }
  }

  // 8. Seniority Levels (OR within group)
  const seniority = job.seniority ?? detectSeniorityLevel(job.title, job.rawText);
  if (filters.seniorityLevels.length > 0) {
    if (
      seniority !== 'unspecified' &&
      filters.seniorityLevels.includes(seniority as RadarSeniorityOption)
    ) {
      matchedFilters.push(`Seniority: ${RADAR_SENIORITY_LABELS[seniority]}`);
    } else {
      missedFilters.push(
        `Seniority (${RADAR_SENIORITY_LABELS[seniority]}) outside selected (${filters.seniorityLevels
          .map((s) => RADAR_SENIORITY_LABELS[s])
          .join(', ')})`
      );
    }
  }

  // 9. Minimum Salary USD floor (undisclosed salaries pass so candidates aren't hidden)
  if (filters.minSalaryUsd && filters.minSalaryUsd > 0) {
    const salaryInfo =
      job.minSalaryUsd !== undefined
        ? { salary: job.salary, minSalaryUsd: job.minSalaryUsd }
        : extractSalaryInfo(job.rawText, job.salary);
    if (salaryInfo.minSalaryUsd !== undefined) {
      if (salaryInfo.minSalaryUsd >= filters.minSalaryUsd) {
        matchedFilters.push(
          `Compensation >= $${filters.minSalaryUsd.toLocaleString()}`
        );
      } else {
        missedFilters.push(
          `Listed compensation (~$${salaryInfo.minSalaryUsd.toLocaleString()}) is below $${filters.minSalaryUsd.toLocaleString()}`
        );
      }
    }
  }

  // 10. Posted Within Days recency filter (undated postings pass so pasted/curated roles aren't hidden)
  if (filters.postedWithinDays && filters.postedWithinDays > 0 && job.publishedAt) {
    const publishedMs = Date.parse(job.publishedAt);
    if (Number.isFinite(publishedMs)) {
      const ageDays = Math.max(0, (Date.now() - publishedMs) / 86_400_000);
      if (ageDays <= filters.postedWithinDays) {
        matchedFilters.push(`Posted within ${filters.postedWithinDays}d`);
      } else {
        missedFilters.push(
          `Posted ${Math.ceil(ageDays)}d ago (outside ${filters.postedWithinDays}d window)`
        );
      }
    }
  }

  const passed =
    excludedKeywordHits.length === 0 &&
    excludedCompanyHits.length === 0 &&
    workModeMatched &&
    missedFilters.length === 0;

  return {
    passed,
    matchedFilters,
    missedFilters,
    excludedKeywordHits,
    excludedCompanyHits,
    workModeMatched,
    matchedStackCount: stackHits.length,
  };
}

export function evaluateJobEligibilityDeterministic(
  profile: CandidateProfile,
  job: Pick<
    RadarCandidateJob,
    | 'title'
    | 'company'
    | 'location'
    | 'workMode'
    | 'rawText'
    | 'requiredSkills'
    | 'niceToHaveSkills'
    | 'employmentType'
    | 'seniority'
    | 'roleFamilies'
    | 'requiredYearsExperience'
    | 'salary'
    | 'minSalaryUsd'
    | 'publishedAt'
  >,
  preferences: RadarPreferences
): {
  eligible: boolean;
  score: RadarScoreDetails;
} {
  const candidateCorpus = buildRadarCandidateCorpus(profile);
  const ats = analyzeAtsAlignment(
    profile.skills,
    candidateCorpus,
    job.requiredSkills,
    job.niceToHaveSkills,
    job.rawText
  );

  const searchableJobText = `${job.title}\n${job.company}\n${job.location}\n${job.requiredSkills.join(', ')}\n${job.niceToHaveSkills.join(', ')}\n${job.rawText}`;
  const searchableCandidateText = `${candidateCorpus}\n${profile.skills.join(', ')}`;

  const effectiveTargets = Array.from(
    new Set([
      ...preferences.targetKeywords,
      ...(preferences.techStacks ?? []),
      ...(preferences.roleFamilies ?? []).map((rf) => RADAR_ROLE_FAMILY_LABELS[rf]),
    ])
  );

  const matchedKeywords: string[] = [];
  for (const kw of effectiveTargets) {
    if (keywordAppearsInText(searchableJobText, kw)) {
      const candidateHas =
        keywordAppearsInText(searchableCandidateText, kw) ||
        /full[\s-]+stack|software|frontend|backend|developer|engineer|ai\s*\/\s*automation/i.test(
          kw
        );
      if (candidateHas) {
        matchedKeywords.push(kw);
      }
    }
  }

  const filterEval = evaluateRadarFilters(job, preferences, { mode: 'scan' });

  const totalSignalCount =
    ats.matchedSkills.length +
    ats.adjacentSkills.length +
    ats.missingRequiredSkills.length;
  const effectiveDenominator = Math.max(1, Math.min(8, totalSignalCount));
  const coreCoverage = Math.min(
    1,
    (ats.matchedSkills.length + ats.adjacentSkills.length * 0.45) /
      effectiveDenominator
  );

  const targetDenominator = Math.max(1, Math.min(effectiveTargets.length, 3));
  const targetAlignment =
    effectiveTargets.length > 0
      ? Math.min(1, matchedKeywords.length / targetDenominator)
      : 1;

  let eligibilityScore = 0;
  if (ats.matchedSkills.length === 0 && matchedKeywords.length === 0) {
    eligibilityScore = Math.min(22, ats.fitScore);
  } else if (effectiveTargets.length > 0) {
    eligibilityScore = Math.round(
      Math.min(
        98,
        ats.fitScore * 0.45 + coreCoverage * 100 * 0.35 + targetAlignment * 100 * 0.2
      )
    );
  } else {
    eligibilityScore = Math.round(
      Math.min(98, ats.fitScore * 0.55 + coreCoverage * 100 * 0.45)
    );
  }

  const reqYears =
    job.requiredYearsExperience ?? detectRequiredYearsExperience(job.rawText);
  const candidateYears = estimateCandidateYearsExperience(profile);
  const experienceGapNote =
    reqYears !== undefined
      ? candidateYears !== undefined && candidateYears + 0.5 < reqYears
        ? `Role asks for ${reqYears}+ yrs; verified resume timeline shows ~${candidateYears} yrs`
        : candidateYears === undefined
          ? `Role asks for ${reqYears}+ yrs experience`
          : undefined
      : undefined;

  const matchReasons: string[] = [];
  if (ats.matchedSkills.length > 0) {
    matchReasons.push(
      `Verified stack overlap (${ats.matchedSkills.length}): ${ats.matchedSkills
        .slice(0, 5)
        .join(', ')}`
    );
  }
  if (filterEval.matchedFilters.length > 0) {
    matchReasons.push(
      `Matched criteria: ${filterEval.matchedFilters.slice(0, 4).join(' · ')}`
    );
  }
  if (matchedKeywords.length > 0) {
    matchReasons.push(
      `Target role keyword alignment: ${matchedKeywords.slice(0, 4).join(', ')}`
    );
  }
  if (ats.adjacentSkills.length > 0) {
    matchReasons.push(
      `Adjacent transferable skills: ${ats.adjacentSkills.slice(0, 3).join(', ')}`
    );
  }
  if (job.workMode !== 'unspecified' && filterEval.workModeMatched && filterEval.matchedFilters.length === 0) {
    matchReasons.push(`Matches preferred ${job.workMode} work mode`);
  }

  const filterReasons: string[] = [...filterEval.missedFilters];
  if (eligibilityScore < preferences.minEligibilityThreshold) {
    filterReasons.push(
      `Eligibility score ${eligibilityScore}% is below your ${preferences.minEligibilityThreshold}% threshold`
    );
  }
  if (
    ats.missingRequiredSkills.length > 0 &&
    eligibilityScore < preferences.minEligibilityThreshold
  ) {
    filterReasons.push(
      `Missing unverified skill(s): ${ats.missingRequiredSkills.slice(0, 4).join(', ')}`
    );
  }

  const eligible =
    filterEval.passed && eligibilityScore >= preferences.minEligibilityThreshold;

  return {
    eligible,
    score: {
      eligibilityScore,
      atsReadinessScore: ats.atsReadinessScore,
      scoringMode: 'deterministic',
      matchedSkills: ats.matchedSkills,
      adjacentSkills: ats.adjacentSkills,
      missingRequiredSkills: ats.missingRequiredSkills,
      missingNiceToHaveSkills: ats.missingNiceToHaveSkills,
      matchedKeywords,
      excludedHits: filterEval.excludedKeywordHits,
      excludedCompanyHits: filterEval.excludedCompanyHits,
      workModeMatched: filterEval.workModeMatched,
      criteriaPassed: filterEval.passed,
      matchedFilters: filterEval.matchedFilters,
      missedFilters: filterEval.missedFilters,
      experienceGapNote,
      matchReasons,
      filterReasons,
    },
  };
}

export function buildHighMatchDigestEmail(
  notifications: RadarNotification[],
  jobs: RadarJobRecord[],
  productName = 'JobCraft ATS'
): { subject: string; body: string; count: number } {
  const highMatches = jobs
    .filter((j) => j.bucket === 'eligible' && j.score.eligibilityScore >= 80)
    .sort((a, b) => b.score.eligibilityScore - a.score.eligibilityScore);

  const items =
    highMatches.length > 0
      ? highMatches.slice(0, 10)
      : notifications
          .filter((n) => n.score >= 80)
          .slice(0, 10)
          .map((n) => ({
            title: n.title,
            company: n.company,
            sourceLabel: n.sourceLabel,
            actionStatus: n.actionStatus,
            score: { eligibilityScore: n.score, matchedSkills: [] as string[] },
            applicationLink: undefined as string | undefined,
            sourceUrl: undefined as string | undefined,
            applicationEmail: undefined as string | undefined,
          }));

  const count = items.length;
  const subject = `${productName} High-Match Job Digest (${count} role${count === 1 ? '' : 's'} >= 80%)`;

  const lines: string[] = [
    `${productName} Radar Digest — High-Fit Roles (>= 80%) Ready for Human Review`,
    '',
    'Note: Emails and external applications are never sent automatically. Review each prepared draft or portal link below before submitting.',
    '',
  ];

  if (items.length === 0) {
    lines.push('No eligible roles >= 80% are currently queued.');
  } else {
    items.forEach((item, idx) => {
      const statusLabel =
        item.actionStatus === 'gmail_draft_ready'
          ? 'Gmail Draft Ready'
          : item.actionStatus === 'portal_action_ready'
            ? 'Portal Action Ready'
            : 'Eligible Match';
      lines.push(
        `${idx + 1}. ${item.title} — ${item.company} (${item.score.eligibilityScore}% · ${item.sourceLabel} · ${statusLabel})`
      );
      if (item.score.matchedSkills.length > 0) {
        lines.push(
          `   Matched Skills: ${item.score.matchedSkills.slice(0, 6).join(', ')}`
        );
      }
      if (item.applicationEmail) {
        lines.push(`   Direct Email: ${item.applicationEmail}`);
      }
      if (item.applicationLink || item.sourceUrl) {
        lines.push(`   Link: ${truncateAtWordBoundary(item.applicationLink || item.sourceUrl || '', 180)}`);
      }
      lines.push('');
    });
  }

  return {
    subject,
    body: lines.join('\n').trim(),
    count,
  };
}
