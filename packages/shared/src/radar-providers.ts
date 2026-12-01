import {
  detectRequiredYearsExperience,
  extractBestApplicationEmail,
} from './ats';
import { isSafeExternalUrl } from './config';
import {
  buildRadarFingerprint,
  decodeAndStripHtml,
  detectEmploymentType,
  detectRoleFamilies,
  detectSeniorityLevel,
  detectVisaSponsorship,
  detectWorkMode,
  extractSalaryInfo,
  extractSkillsAndResponsibilities,
  formatBoardName,
  parseArbeitnowJobs,
  parseAshbyJobs,
  parseGreenhouseJobs,
  parseHimalayasJobs,
  parseLeverJobs,
  parseRemotiveJobs,
  toIsoDate,
  type JobSearchProviderInfo,
  type RadarCandidateJob,
  type RadarEmploymentTypeOption,
  type RadarFeedId,
  type RadarJobRecord,
  type RadarPreferences,
  type RadarProviderStatus,
  type RadarScanSourceStat,
  type RadarSourceType,
  type RadarWorkModeOption,
} from './radar';

export interface JobSearchQuery {
  keywords: string[];
  techStacks: string[];
  locations: string[];
  workModes: RadarWorkModeOption[];
  employmentTypes: RadarEmploymentTypeOption[];
  postedWithinDays?: number | null;
  limit: number;
}

export interface JobSearchProviderResult {
  providerId: RadarFeedId;
  source: string;
  jobs: RadarCandidateJob[];
  status: RadarProviderStatus;
  notice?: string;
}

export interface JobSearchProviderContext {
  env?: Record<string, string | undefined>;
  userAgent: string;
  fetchImpl?: typeof fetch;
}

export interface JobSearchProviderAdapter {
  readonly id: RadarFeedId;
  readonly label: string;
  readonly category: JobSearchProviderInfo['category'];
  readonly requiresApiKey: boolean;
  readonly envVars: string[];
  getInfo(env?: Record<string, string | undefined>): JobSearchProviderInfo;
  search(
    query: JobSearchQuery,
    preferences: RadarPreferences,
    context: JobSearchProviderContext
  ): Promise<JobSearchProviderResult[]>;
}

const SOURCE_PRIORITY: Record<RadarSourceType, number> = {
  queued_jd: 100,
  queued_url: 95,
  intake: 90,
  google_jobs: 80,
  linkedin_jobs: 80,
  greenhouse: 70,
  lever: 70,
  ashby: 70,
  himalayas: 60,
  remotive: 55,
  arbeitnow: 50,
};

const TRACKING_QUERY_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'ref',
  'refid',
  'trk',
  'trkinfo',
  'fbclid',
  'gclid',
  'gh_src',
  'lever-source',
  'src',
  'source',
  'currentjobid',
  'eBP',
];

/**
 * Normalizes a job posting URL for reliable cross-source deduplication.
 */
export function canonicalizeJobUrl(rawUrl?: string): string | undefined {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }

    const host = parsed.hostname.toLowerCase();
    if (host.includes('linkedin.com')) {
      const liMatch = parsed.pathname.match(/\/jobs\/view\/(\d+)/i);
      if (liMatch?.[1]) {
        return `https://www.linkedin.com/jobs/view/${liMatch[1]}`;
      }
    }

    for (const key of Array.from(parsed.searchParams.keys())) {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || TRACKING_QUERY_PARAMS.includes(lower)) {
        parsed.searchParams.delete(key);
      }
    }

    parsed.hash = '';
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    const query = parsed.searchParams.toString();
    return `${parsed.protocol}//${host}${pathname}${query ? `?${query}` : ''}`;
  } catch {
    return trimmed.toLowerCase().replace(/[?#].*$/, '').replace(/\/+$/, '') || undefined;
  }
}

export function normalizeTitleCompanyKey(
  title: string,
  company: string
): string {
  const cleanCompany = company
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|corp|gmbh|co)\b\.?/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const cleanTitle = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!cleanCompany || cleanCompany === 'hiring team' || !cleanTitle) {
    return '';
  }
  return `${cleanCompany}::${cleanTitle}`;
}

function shouldReplaceCandidate(
  existing: RadarCandidateJob,
  incoming: RadarCandidateJob
): boolean {
  const pExisting = SOURCE_PRIORITY[existing.source] ?? 0;
  const pIncoming = SOURCE_PRIORITY[incoming.source] ?? 0;
  if (pIncoming !== pExisting) {
    return pIncoming > pExisting;
  }
  if (!existing.applicationEmail && incoming.applicationEmail) return true;
  if (existing.applicationEmail && !incoming.applicationEmail) return false;
  return incoming.rawText.length > existing.rawText.length;
}

/**
 * Deduplicates normalized candidates across fingerprint, canonical URL, and (company, title).
 */
export function deduplicateRadarCandidates(
  candidates: RadarCandidateJob[]
): RadarCandidateJob[] {
  const entries: RadarCandidateJob[] = [];
  const byFingerprint = new Map<string, number>();
  const byCanonicalUrl = new Map<string, number>();
  const byTitleCompany = new Map<string, number>();

  for (const candidate of candidates) {
    const fpKey = candidate.fingerprint.trim().toLowerCase();
    const urlKey =
      canonicalizeJobUrl(candidate.applicationLink) ??
      canonicalizeJobUrl(candidate.sourceUrl);
    const tcKey = normalizeTitleCompanyKey(candidate.title, candidate.company);

    const existingIdx =
      byFingerprint.get(fpKey) ??
      (urlKey ? byCanonicalUrl.get(urlKey) : undefined) ??
      (tcKey ? byTitleCompany.get(tcKey) : undefined);

    if (existingIdx === undefined) {
      const idx = entries.length;
      entries.push(candidate);
      byFingerprint.set(fpKey, idx);
      if (urlKey) byCanonicalUrl.set(urlKey, idx);
      if (tcKey) byTitleCompany.set(tcKey, idx);
      continue;
    }

    const current = entries[existingIdx];
    if (current && shouldReplaceCandidate(current, candidate)) {
      entries[existingIdx] = candidate;
      byFingerprint.set(fpKey, existingIdx);
      if (urlKey) byCanonicalUrl.set(urlKey, existingIdx);
      if (tcKey) byTitleCompany.set(tcKey, existingIdx);
    }
  }

  return entries;
}

function shouldReplaceJobRecord(
  existing: RadarJobRecord,
  incoming: RadarJobRecord
): boolean {
  const existingApplied = existing.bucket === 'applied' ? 1 : 0;
  const incomingApplied = incoming.bucket === 'applied' ? 1 : 0;
  if (incomingApplied !== existingApplied) {
    return incomingApplied > existingApplied;
  }

  const existingPacket = existing.packetId ? 1 : 0;
  const incomingPacket = incoming.packetId ? 1 : 0;
  if (incomingPacket !== existingPacket) {
    return incomingPacket > existingPacket;
  }

  const pExisting = SOURCE_PRIORITY[existing.source] ?? 0;
  const pIncoming = SOURCE_PRIORITY[incoming.source] ?? 0;
  if (pIncoming !== pExisting) {
    return pIncoming > pExisting;
  }

  const existingTs = Date.parse(existing.scannedAt) || 0;
  const incomingTs = Date.parse(incoming.scannedAt) || 0;
  return incomingTs > existingTs;
}

/**
 * Deduplicates persisted RadarJobRecord items across fingerprint, canonical URL,
 * and normalized (company, title), preserving applied/packet state and bookmarks.
 */
export function deduplicateRadarJobRecords(
  records: RadarJobRecord[]
): RadarJobRecord[] {
  const entries: RadarJobRecord[] = [];
  const byFingerprint = new Map<string, number>();
  const byCanonicalUrl = new Map<string, number>();
  const byTitleCompany = new Map<string, number>();

  for (const record of records) {
    const fpKey = record.fingerprint.trim().toLowerCase();
    const urlKey =
      canonicalizeJobUrl(record.applicationLink) ??
      canonicalizeJobUrl(record.sourceUrl);
    const tcKey = normalizeTitleCompanyKey(record.title, record.company);

    const existingIdx =
      byFingerprint.get(fpKey) ??
      (urlKey ? byCanonicalUrl.get(urlKey) : undefined) ??
      (tcKey ? byTitleCompany.get(tcKey) : undefined);

    if (existingIdx === undefined) {
      const idx = entries.length;
      entries.push(record);
      byFingerprint.set(fpKey, idx);
      if (urlKey) byCanonicalUrl.set(urlKey, idx);
      if (tcKey) byTitleCompany.set(tcKey, idx);
      continue;
    }

    const current = entries[existingIdx];
    if (!current) continue;
    const winner = shouldReplaceJobRecord(current, record) ? record : current;
    const loser = winner === record ? current : record;
    const mergedSaved = Boolean(current.saved || record.saved);
    const mergedSavedAt = current.savedAt ?? record.savedAt;

    entries[existingIdx] = {
      ...winner,
      packetId: winner.packetId ?? loser.packetId,
      resumeSnapshotMarkdown:
        winner.resumeSnapshotMarkdown ?? loser.resumeSnapshotMarkdown,
      resumePdfFilename: winner.resumePdfFilename ?? loser.resumePdfFilename,
      gmailDraftId: winner.gmailDraftId ?? loser.gmailDraftId,
      gmailDraftUrl: winner.gmailDraftUrl ?? loser.gmailDraftUrl,
      gmailDraftedAt: winner.gmailDraftedAt ?? loser.gmailDraftedAt,
      saved: mergedSaved ? true : winner.saved,
      savedAt: mergedSaved ? mergedSavedAt : undefined,
    };
    byFingerprint.set(fpKey, existingIdx);
    if (urlKey) byCanonicalUrl.set(urlKey, existingIdx);
    if (tcKey) byTitleCompany.set(tcKey, existingIdx);
  }

  return entries;
}

export function buildJobSearchQuery(
  preferences: RadarPreferences,
  limit = 25
): JobSearchQuery {
  const keywords = Array.from(
    new Set([
      ...(preferences.techStacks ?? []),
      ...(preferences.targetKeywords ?? []),
    ])
  )
    .map((k) => k.trim())
    .filter(Boolean)
    .slice(0, 10);

  return {
    keywords: keywords.length > 0 ? keywords : ['Software Engineer', 'Full-Stack'],
    techStacks: [...(preferences.techStacks ?? [])],
    locations: [...(preferences.locations ?? [])],
    workModes: [...(preferences.workModes ?? [])],
    employmentTypes: [...(preferences.employmentTypes ?? [])],
    postedWithinDays: preferences.postedWithinDays ?? null,
    limit,
  };
}

function parseRelativeOrIsoDate(raw: unknown): string | undefined {
  const direct = toIsoDate(raw);
  if (direct) return direct;
  if (typeof raw !== 'string') return undefined;
  const text = raw.trim().toLowerCase();
  if (!text) return undefined;

  const now = Date.now();
  if (text === 'today' || text.includes('just now')) {
    return new Date(now).toISOString();
  }
  if (text === 'yesterday') {
    return new Date(now - 86_400_000).toISOString();
  }
  const rel = text.match(/(\d+)\s*\+?\s*(minute|min|hour|hr|day|week|wk|month|mo)s?\s*ago/);
  if (rel?.[1] && rel[2]) {
    const qty = Number(rel[1]);
    if (!Number.isFinite(qty)) return undefined;
    const unit = rel[2];
    const msPerUnit =
      unit.startsWith('min')
        ? 60_000
        : unit.startsWith('h')
          ? 3_600_000
          : unit.startsWith('d')
            ? 86_400_000
            : unit.startsWith('w')
              ? 7 * 86_400_000
              : 30 * 86_400_000;
    return new Date(now - qty * msPerUnit).toISOString();
  }
  return undefined;
}

function pickFirstString(
  obj: Record<string, unknown>,
  keys: string[]
): string | undefined {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return undefined;
}

/**
 * Normalizes heterogeneous JSON listings (SerpApi, JSearch, LinkedIn APIs, custom buyer webhooks)
 * into RadarCandidateJob records without fabricating missing facts.
 */
export function normalizeExternalJobItems(
  items: unknown[],
  options: {
    source: RadarSourceType;
    sourceLabel: string;
    limit?: number;
  }
): RadarCandidateJob[] {
  const limit = options.limit ?? 25;
  const out: RadarCandidateJob[] = [];

  for (const item of items.slice(0, limit)) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const title = pickFirstString(row, ['title', 'job_title', 'position', 'role']);
    if (!title) continue;

    const company =
      pickFirstString(row, [
        'company',
        'company_name',
        'companyName',
        'employer_name',
        'organization',
      ]) || 'Hiring Team';

    const cityParts = [
      pickFirstString(row, ['job_city', 'city']),
      pickFirstString(row, ['job_state', 'state']),
      pickFirstString(row, ['job_country', 'country']),
    ].filter(Boolean);

    const detectedExt =
      row.detected_extensions && typeof row.detected_extensions === 'object'
        ? (row.detected_extensions as Record<string, unknown>)
        : null;

    const explicitRemote =
      typeof row.remote === 'boolean'
        ? row.remote
        : typeof row.job_is_remote === 'boolean'
          ? row.job_is_remote
          : detectedExt?.work_from_home === true
            ? true
            : undefined;

    const location =
      pickFirstString(row, ['location', 'job_location', 'formattedLocation']) ||
      (cityParts.length > 0 ? cityParts.join(', ') : undefined) ||
      (explicitRemote === true ? 'Remote' : 'Unspecified');

    const descRaw =
      pickFirstString(row, [
        'description',
        'job_description',
        'descriptionHtml',
        'summary',
        'snippet',
      ]) || '';
    const desc = decodeAndStripHtml(descRaw);
    if (!desc) continue;

    const applyOptions = Array.isArray(row.apply_options)
      ? (row.apply_options as Array<{ link?: unknown }>)
      : [];
    const relatedLinks = Array.isArray(row.related_links)
      ? (row.related_links as Array<{ link?: unknown }>)
      : [];

    const firstApplyOption = applyOptions.find(
      (opt) => opt && typeof opt.link === 'string' && opt.link.trim()
    )?.link as string | undefined;
    const firstRelatedLink = relatedLinks.find(
      (opt) => opt && typeof opt.link === 'string' && opt.link.trim()
    )?.link as string | undefined;

    const sourceUrl =
      pickFirstString(row, [
        'url',
        'job_url',
        'linkedin_url',
        'share_link',
        'job_google_link',
        'link',
      ]) ||
      firstRelatedLink ||
      firstApplyOption;

    const applicationLink =
      pickFirstString(row, [
        'applicationLink',
        'apply_link',
        'job_apply_link',
        'applyUrl',
      ]) ||
      firstApplyOption ||
      sourceUrl;

    let explicitSalary = pickFirstString(row, ['salary', 'compensation']);
    if (!explicitSalary) {
      const minSal = typeof row.job_min_salary === 'number' ? row.job_min_salary : null;
      const maxSal = typeof row.job_max_salary === 'number' ? row.job_max_salary : null;
      const cur = pickFirstString(row, ['job_salary_currency']) || 'USD';
      const period = pickFirstString(row, ['job_salary_period']) || 'year';
      if (minSal && maxSal) {
        explicitSalary = `${cur} ${minSal.toLocaleString()} - ${maxSal.toLocaleString()}/${period}`;
      } else if (minSal) {
        explicitSalary = `${cur} ${minSal.toLocaleString()}+/${period}`;
      }
    }

    const rawText = [
      `Role: ${title}`,
      `Company: ${company}`,
      `Location: ${location}`,
      explicitSalary ? `Compensation: ${explicitSalary}` : '',
      '',
      desc,
    ]
      .filter(Boolean)
      .join('\n');

    const tags = Array.isArray(row.tags)
      ? row.tags.filter((t): t is string => typeof t === 'string')
      : [];
    const { requiredSkills, niceToHaveSkills, responsibilities } =
      extractSkillsAndResponsibilities(rawText, tags);

    const externalId =
      pickFirstString(row, ['job_id', 'id', 'slug']) ||
      canonicalizeJobUrl(applicationLink || sourceUrl);

    const explicitEmp =
      pickFirstString(row, [
        'employment_type',
        'employmentType',
        'job_employment_type',
      ]) ||
      (typeof detectedExt?.schedule_type === 'string'
        ? detectedExt.schedule_type
        : undefined);

    const workModeHint = pickFirstString(row, ['workMode', 'work_mode']);
    const workMode = detectWorkMode(
      `${location} ${workModeHint || ''}`,
      rawText,
      explicitRemote
    );
    const salaryInfo = extractSalaryInfo(rawText, explicitSalary);
    const publishedAt =
      parseRelativeOrIsoDate(
        row.publishedAt ??
          row.posted_at ??
          row.date_posted ??
          row.job_posted_at_datetime_utc ??
          row.created_at ??
          detectedExt?.posted_at
      ) ?? undefined;

    out.push({
      fingerprint: buildRadarFingerprint(
        options.source,
        externalId,
        title,
        company,
        applicationLink || sourceUrl
      ),
      externalId,
      source: options.source,
      sourceLabel: options.sourceLabel,
      title,
      company,
      location,
      workMode,
      employmentType: detectEmploymentType(title, rawText, explicitEmp),
      seniority: detectSeniorityLevel(title, rawText),
      roleFamilies: detectRoleFamilies(title, rawText, [
        ...requiredSkills,
        ...niceToHaveSkills,
      ]),
      requiredYearsExperience: detectRequiredYearsExperience(rawText),
      minSalaryUsd: salaryInfo.minSalaryUsd,
      visaSponsorship: detectVisaSponsorship(rawText),
      salary: salaryInfo.salary,
      publishedAt,
      sourceUrl,
      applicationLink,
      applicationEmail: extractBestApplicationEmail(rawText),
      rawText,
      requiredSkills,
      niceToHaveSkills,
      responsibilities,
    });
  }

  return out;
}

class HttpProviderError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
  }
}

async function fetchProviderJson(
  url: string,
  context: JobSearchProviderContext,
  headers?: Record<string, string>,
  timeoutMs = 7000
): Promise<unknown> {
  const doFetch = context.fetchImpl ?? fetch;
  const res = await doFetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': context.userAgent,
      ...(headers ?? {}),
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new HttpProviderError(res.status, `HTTP ${res.status}`);
  }
  return res.json();
}

function mapProviderFailure(
  providerId: RadarFeedId,
  source: string,
  err: unknown
): JobSearchProviderResult {
  if (err instanceof HttpProviderError) {
    if (err.statusCode === 429) {
      return {
        providerId,
        source,
        jobs: [],
        status: 'rate_limited',
        notice: `Rate limit reached on ${source}. Try again later or paste a JD/URL directly.`,
      };
    }
    if (err.statusCode === 401 || err.statusCode === 403) {
      return {
        providerId,
        source,
        jobs: [],
        status: 'error',
        notice: `${source} rejected API credentials (HTTP ${err.statusCode}).`,
      };
    }
  }
  return {
    providerId,
    source,
    jobs: [],
    status: 'error',
    notice: err instanceof Error ? err.message : `${source} unavailable`,
  };
}

function resolveGoogleJobsConfig(
  env: Record<string, string | undefined>
): {
  configured: boolean;
  mode?: 'serpapi' | 'jsearch' | 'custom';
  apiKey?: string;
  apiUrl?: string;
  apiHost?: string;
  apiHeader?: string;
} {
  const explicitMode = env.GOOGLE_JOBS_PROVIDER?.trim().toLowerCase();
  const customUrl = env.GOOGLE_JOBS_API_URL?.trim();
  const serpKey = env.SERPAPI_API_KEY?.trim();
  const jsearchKey = env.JSEARCH_API_KEY?.trim();
  const genericKey = env.GOOGLE_JOBS_API_KEY?.trim();
  const apiHost = env.GOOGLE_JOBS_API_HOST?.trim();
  const apiHeader = env.GOOGLE_JOBS_API_HEADER?.trim();

  if (explicitMode === 'custom' || (!explicitMode && customUrl)) {
    return {
      configured: Boolean(customUrl),
      mode: 'custom',
      apiUrl: customUrl,
      apiKey: genericKey || serpKey || jsearchKey,
      apiHost,
      apiHeader,
    };
  }
  if (explicitMode === 'jsearch' || (!explicitMode && !serpKey && jsearchKey)) {
    const key = genericKey || jsearchKey;
    return {
      configured: Boolean(key),
      mode: 'jsearch',
      apiKey: key,
      apiHost: apiHost || 'jsearch.p.rapidapi.com',
      apiHeader,
    };
  }
  if (explicitMode === 'serpapi' || serpKey || genericKey) {
    const key = genericKey || serpKey;
    return {
      configured: Boolean(key),
      mode: 'serpapi',
      apiKey: key,
    };
  }
  return { configured: false };
}

function resolveLinkedInJobsConfig(
  env: Record<string, string | undefined>
): {
  configured: boolean;
  mode?: 'custom' | 'jsearch';
  apiKey?: string;
  apiUrl?: string;
  apiHost?: string;
  apiHeader?: string;
} {
  const explicitMode = env.LINKEDIN_JOBS_PROVIDER?.trim().toLowerCase();
  const customUrl = env.LINKEDIN_JOBS_API_URL?.trim();
  const key = env.LINKEDIN_JOBS_API_KEY?.trim();
  const jsearchKey = env.JSEARCH_API_KEY?.trim();
  const apiHost = env.LINKEDIN_JOBS_API_HOST?.trim();
  const apiHeader = env.LINKEDIN_JOBS_API_HEADER?.trim();

  if (explicitMode === 'jsearch') {
    const effectiveKey = key || jsearchKey;
    return {
      configured: Boolean(effectiveKey),
      mode: 'jsearch',
      apiKey: effectiveKey,
      apiHost: apiHost || 'jsearch.p.rapidapi.com',
    };
  }
  if (customUrl) {
    return {
      configured: Boolean(customUrl),
      mode: 'custom',
      apiUrl: customUrl,
      apiKey: key,
      apiHost,
      apiHeader,
    };
  }
  return { configured: false };
}

function mapSerpDateChips(days?: number | null): string | undefined {
  if (!days || days <= 0) return undefined;
  if (days <= 1) return 'date_posted:today';
  if (days <= 3) return 'date_posted:3days';
  if (days <= 7) return 'date_posted:week';
  return 'date_posted:month';
}

function mapJSearchDatePosted(days?: number | null): string | undefined {
  if (!days || days <= 0) return undefined;
  if (days <= 1) return 'today';
  if (days <= 3) return '3days';
  if (days <= 7) return 'week';
  return 'month';
}

function buildSearchTermString(query: JobSearchQuery): string {
  const baseTerms = query.keywords.slice(0, 3).join(' ');
  const wantsRemote =
    query.workModes.length === 1 && query.workModes[0] === 'remote';
  return wantsRemote && !/\bremote\b/i.test(baseTerms)
    ? `${baseTerms} remote`
    : baseTerms;
}

function readRuntimeEnv(): Record<string, string | undefined> {
  return (
    (globalThis as { process?: { env?: Record<string, string | undefined> } })
      .process?.env ?? {}
  );
}

export class GoogleJobsSearchAdapter implements JobSearchProviderAdapter {
  readonly id = 'google_jobs' as const;
  readonly label = 'Google Jobs API';
  readonly category = 'search_api' as const;
  readonly requiresApiKey = true;
  readonly envVars = [
    'GOOGLE_JOBS_PROVIDER',
    'SERPAPI_API_KEY',
    'JSEARCH_API_KEY',
    'GOOGLE_JOBS_API_URL',
    'GOOGLE_JOBS_API_KEY',
  ];

  getInfo(
    env: Record<string, string | undefined> = readRuntimeEnv()
  ): JobSearchProviderInfo {
    const cfg = resolveGoogleJobsConfig(env);
    return {
      id: this.id,
      label: this.label,
      category: this.category,
      configured: cfg.configured,
      requiresApiKey: true,
      envVars: this.envVars,
      providerMode: cfg.mode,
      description:
        'Live Google Jobs search via SerpApi, RapidAPI JSearch, or your own Cloud Talent / search proxy endpoint.',
    };
  }

  async search(
    query: JobSearchQuery,
    _preferences: RadarPreferences,
    context: JobSearchProviderContext
  ): Promise<JobSearchProviderResult[]> {
    const env = context.env ?? readRuntimeEnv();
    const cfg = resolveGoogleJobsConfig(env);
    if (!cfg.configured || !cfg.mode) {
      return [
        {
          providerId: this.id,
          source: this.label,
          jobs: [],
          status: 'unconfigured',
          notice:
            'Add SERPAPI_API_KEY, JSEARCH_API_KEY, or GOOGLE_JOBS_API_URL in environment variables to pull live Google Jobs results.',
        },
      ];
    }

    try {
      const searchQ = buildSearchTermString(query);
      const locationParam = query.locations[0]?.trim();

      if (cfg.mode === 'serpapi' && cfg.apiKey) {
        const params = new URLSearchParams({
          engine: 'google_jobs',
          q: searchQ,
          api_key: cfg.apiKey,
        });
        if (locationParam && !/worldwide/i.test(locationParam)) {
          params.set('location', locationParam);
        }
        const chips = mapSerpDateChips(query.postedWithinDays);
        if (chips) params.set('chips', chips);

        const data = (await fetchProviderJson(
          `https://serpapi.com/search.json?${params.toString()}`,
          context
        )) as { jobs_results?: unknown[]; error?: string };

        if (typeof data?.error === 'string' && data.error.trim()) {
          throw new Error(data.error.trim());
        }
        const jobs = normalizeExternalJobItems(
          Array.isArray(data?.jobs_results) ? data.jobs_results : [],
          { source: 'google_jobs', sourceLabel: 'Google Jobs', limit: query.limit }
        );
        return [{ providerId: this.id, source: this.label, jobs, status: 'ok' }];
      }

      if (cfg.mode === 'jsearch' && cfg.apiKey) {
        const params = new URLSearchParams({
          query: locationParam && !/worldwide/i.test(locationParam)
            ? `${searchQ} in ${locationParam}`
            : searchQ,
          page: '1',
          num_pages: '1',
        });
        const datePosted = mapJSearchDatePosted(query.postedWithinDays);
        if (datePosted) params.set('date_posted', datePosted);
        if (query.workModes.length === 1 && query.workModes[0] === 'remote') {
          params.set('remote_jobs_only', 'true');
        }
        const host = cfg.apiHost || 'jsearch.p.rapidapi.com';
        const data = (await fetchProviderJson(
          `https://${host}/search?${params.toString()}`,
          context,
          {
            'x-rapidapi-key': cfg.apiKey,
            'x-rapidapi-host': host,
          }
        )) as { data?: unknown[] };

        const jobs = normalizeExternalJobItems(
          Array.isArray(data?.data) ? data.data : [],
          { source: 'google_jobs', sourceLabel: 'Google Jobs', limit: query.limit }
        );
        return [{ providerId: this.id, source: this.label, jobs, status: 'ok' }];
      }

      if (cfg.mode === 'custom' && cfg.apiUrl) {
        const safeCheck = isSafeExternalUrl(cfg.apiUrl);
        if (!safeCheck.safe || !safeCheck.parsed) {
          return [
            {
              providerId: this.id,
              source: this.label,
              jobs: [],
              status: 'error',
              notice: safeCheck.reason || 'Invalid GOOGLE_JOBS_API_URL.',
            },
          ];
        }
        const endpoint = new URL(safeCheck.parsed.toString());
        endpoint.searchParams.set('q', searchQ);
        if (query.keywords.length > 0) {
          endpoint.searchParams.set('keywords', query.keywords.join(','));
        }
        if (locationParam) endpoint.searchParams.set('location', locationParam);
        if (query.workModes.length > 0) {
          endpoint.searchParams.set('workMode', query.workModes.join(','));
        }
        if (query.employmentTypes.length > 0) {
          endpoint.searchParams.set('employmentType', query.employmentTypes.join(','));
        }
        if (query.postedWithinDays) {
          endpoint.searchParams.set('postedWithinDays', String(query.postedWithinDays));
        }
        endpoint.searchParams.set('limit', String(query.limit));

        const headers: Record<string, string> = {};
        if (cfg.apiKey) {
          if (cfg.apiHeader) {
            headers[cfg.apiHeader] = cfg.apiKey;
          } else if (cfg.apiHost) {
            headers['x-rapidapi-key'] = cfg.apiKey;
            headers['x-rapidapi-host'] = cfg.apiHost;
          } else {
            headers.Authorization = `Bearer ${cfg.apiKey}`;
          }
        }

        const payload = await fetchProviderJson(
          endpoint.toString(),
          context,
          headers
        );
        const rows = Array.isArray(payload)
          ? payload
          : payload && typeof payload === 'object'
            ? ((payload as { jobs?: unknown[]; data?: unknown[]; results?: unknown[]; jobs_results?: unknown[] })
                .jobs ??
              (payload as { data?: unknown[] }).data ??
              (payload as { results?: unknown[] }).results ??
              (payload as { jobs_results?: unknown[] }).jobs_results ??
              [])
            : [];
        const jobs = normalizeExternalJobItems(rows, {
          source: 'google_jobs',
          sourceLabel: 'Google Jobs',
          limit: query.limit,
        });
        return [{ providerId: this.id, source: this.label, jobs, status: 'ok' }];
      }

      return [
        {
          providerId: this.id,
          source: this.label,
          jobs: [],
          status: 'unconfigured',
          notice: 'Google Jobs provider configuration is incomplete.',
        },
      ];
    } catch (err) {
      return [mapProviderFailure(this.id, this.label, err)];
    }
  }
}

export class LinkedInJobsSearchAdapter implements JobSearchProviderAdapter {
  readonly id = 'linkedin_jobs' as const;
  readonly label = 'LinkedIn Jobs API';
  readonly category = 'search_api' as const;
  readonly requiresApiKey = true;
  readonly envVars = [
    'LINKEDIN_JOBS_PROVIDER',
    'LINKEDIN_JOBS_API_URL',
    'LINKEDIN_JOBS_API_KEY',
    'JSEARCH_API_KEY',
  ];

  getInfo(
    env: Record<string, string | undefined> = readRuntimeEnv()
  ): JobSearchProviderInfo {
    const cfg = resolveLinkedInJobsConfig(env);
    return {
      id: this.id,
      label: this.label,
      category: this.category,
      configured: cfg.configured,
      requiresApiKey: true,
      envVars: this.envVars,
      providerMode: cfg.mode,
      description:
        'Live LinkedIn role discovery via an approved search/enrichment API endpoint (never scrapes guest HTML).',
    };
  }

  async search(
    query: JobSearchQuery,
    _preferences: RadarPreferences,
    context: JobSearchProviderContext
  ): Promise<JobSearchProviderResult[]> {
    const env = context.env ?? readRuntimeEnv();
    const cfg = resolveLinkedInJobsConfig(env);
    if (!cfg.configured || !cfg.mode) {
      return [
        {
          providerId: this.id,
          source: this.label,
          jobs: [],
          status: 'unconfigured',
          notice:
            'Add LINKEDIN_JOBS_API_URL + LINKEDIN_JOBS_API_KEY (or LINKEDIN_JOBS_PROVIDER=jsearch with JSEARCH_API_KEY) to enable live LinkedIn search.',
        },
      ];
    }

    try {
      const searchQ = buildSearchTermString(query);
      const locationParam = query.locations[0]?.trim();

      if (cfg.mode === 'jsearch' && cfg.apiKey) {
        const params = new URLSearchParams({
          query: locationParam && !/worldwide/i.test(locationParam)
            ? `${searchQ} ${locationParam}`
            : searchQ,
          page: '1',
          num_pages: '1',
        });
        const datePosted = mapJSearchDatePosted(query.postedWithinDays);
        if (datePosted) params.set('date_posted', datePosted);
        if (query.workModes.length === 1 && query.workModes[0] === 'remote') {
          params.set('remote_jobs_only', 'true');
        }
        const host = cfg.apiHost || 'jsearch.p.rapidapi.com';
        const data = (await fetchProviderJson(
          `https://${host}/search?${params.toString()}`,
          context,
          {
            'x-rapidapi-key': cfg.apiKey,
            'x-rapidapi-host': host,
          }
        )) as { data?: unknown[] };

        const linkedInRows = (Array.isArray(data?.data) ? data.data : []).filter(
          (item) => {
            if (!item || typeof item !== 'object') return false;
            const row = item as Record<string, unknown>;
            const pub =
              typeof row.job_publisher === 'string'
                ? row.job_publisher.toLowerCase()
                : '';
            const applyLink =
              typeof row.job_apply_link === 'string'
                ? row.job_apply_link.toLowerCase()
                : '';
            return pub.includes('linkedin') || applyLink.includes('linkedin.com');
          }
        );

        const jobs = normalizeExternalJobItems(linkedInRows, {
          source: 'linkedin_jobs',
          sourceLabel: 'LinkedIn Jobs',
          limit: query.limit,
        });
        return [{ providerId: this.id, source: this.label, jobs, status: 'ok' }];
      }

      if (cfg.mode === 'custom' && cfg.apiUrl) {
        const safeCheck = isSafeExternalUrl(cfg.apiUrl);
        if (!safeCheck.safe || !safeCheck.parsed) {
          return [
            {
              providerId: this.id,
              source: this.label,
              jobs: [],
              status: 'error',
              notice: safeCheck.reason || 'Invalid LINKEDIN_JOBS_API_URL.',
            },
          ];
        }
        const endpoint = new URL(safeCheck.parsed.toString());
        endpoint.searchParams.set('keywords', query.keywords.join(','));
        endpoint.searchParams.set('q', searchQ);
        if (locationParam) endpoint.searchParams.set('location', locationParam);
        if (query.workModes.length > 0) {
          endpoint.searchParams.set('workMode', query.workModes.join(','));
        }
        if (query.employmentTypes.length > 0) {
          endpoint.searchParams.set('employmentType', query.employmentTypes.join(','));
        }
        if (query.postedWithinDays) {
          endpoint.searchParams.set('postedWithinDays', String(query.postedWithinDays));
        }
        endpoint.searchParams.set('limit', String(query.limit));

        const headers: Record<string, string> = {};
        if (cfg.apiKey) {
          if (cfg.apiHeader) {
            headers[cfg.apiHeader] = cfg.apiKey;
          } else if (cfg.apiHost) {
            headers['x-rapidapi-key'] = cfg.apiKey;
            headers['x-rapidapi-host'] = cfg.apiHost;
          } else {
            headers.Authorization = `Bearer ${cfg.apiKey}`;
          }
        }

        const payload = await fetchProviderJson(
          endpoint.toString(),
          context,
          headers
        );
        const rows = Array.isArray(payload)
          ? payload
          : payload && typeof payload === 'object'
            ? ((payload as { jobs?: unknown[]; data?: unknown[]; elements?: unknown[]; results?: unknown[] })
                .jobs ??
              (payload as { data?: unknown[] }).data ??
              (payload as { elements?: unknown[] }).elements ??
              (payload as { results?: unknown[] }).results ??
              [])
            : [];
        const jobs = normalizeExternalJobItems(rows, {
          source: 'linkedin_jobs',
          sourceLabel: 'LinkedIn Jobs',
          limit: query.limit,
        });
        return [{ providerId: this.id, source: this.label, jobs, status: 'ok' }];
      }

      return [
        {
          providerId: this.id,
          source: this.label,
          jobs: [],
          status: 'unconfigured',
          notice: 'LinkedIn Jobs provider configuration is incomplete.',
        },
      ];
    } catch (err) {
      return [mapProviderFailure(this.id, this.label, err)];
    }
  }
}

export class RemotiveProviderAdapter implements JobSearchProviderAdapter {
  readonly id = 'remotive' as const;
  readonly label = 'Remotive';
  readonly category = 'public_board' as const;
  readonly requiresApiKey = false;
  readonly envVars: string[] = [];

  getInfo(): JobSearchProviderInfo {
    return {
      id: this.id,
      label: this.label,
      category: this.category,
      configured: true,
      requiresApiKey: false,
      envVars: [],
      description: 'Public remote software engineering feed (zero API key required).',
    };
  }

  async search(
    _query: JobSearchQuery,
    _preferences: RadarPreferences,
    context: JobSearchProviderContext
  ): Promise<JobSearchProviderResult[]> {
    try {
      const data = await fetchProviderJson(
        'https://remotive.com/api/remote-jobs?category=software-dev&limit=25',
        context
      );
      return [
        {
          providerId: this.id,
          source: this.label,
          jobs: parseRemotiveJobs(data, 25),
          status: 'ok',
        },
      ];
    } catch (err) {
      return [mapProviderFailure(this.id, this.label, err)];
    }
  }
}

export class ArbeitnowProviderAdapter implements JobSearchProviderAdapter {
  readonly id = 'arbeitnow' as const;
  readonly label = 'Arbeitnow';
  readonly category = 'public_board' as const;
  readonly requiresApiKey = false;
  readonly envVars: string[] = [];

  getInfo(): JobSearchProviderInfo {
    return {
      id: this.id,
      label: this.label,
      category: this.category,
      configured: true,
      requiresApiKey: false,
      envVars: [],
      description: 'Public international & European job board API (zero API key required).',
    };
  }

  async search(
    _query: JobSearchQuery,
    _preferences: RadarPreferences,
    context: JobSearchProviderContext
  ): Promise<JobSearchProviderResult[]> {
    try {
      const data = await fetchProviderJson(
        'https://www.arbeitnow.com/api/job-board-api',
        context
      );
      return [
        {
          providerId: this.id,
          source: this.label,
          jobs: parseArbeitnowJobs(data, 30),
          status: 'ok',
        },
      ];
    } catch (err) {
      return [mapProviderFailure(this.id, this.label, err)];
    }
  }
}

export class HimalayasProviderAdapter implements JobSearchProviderAdapter {
  readonly id = 'himalayas' as const;
  readonly label = 'Himalayas';
  readonly category = 'public_board' as const;
  readonly requiresApiKey = false;
  readonly envVars: string[] = [];

  getInfo(): JobSearchProviderInfo {
    return {
      id: this.id,
      label: this.label,
      category: this.category,
      configured: true,
      requiresApiKey: false,
      envVars: [],
      description: 'Public remote roles API with salary and region metadata.',
    };
  }

  async search(
    _query: JobSearchQuery,
    _preferences: RadarPreferences,
    context: JobSearchProviderContext
  ): Promise<JobSearchProviderResult[]> {
    try {
      const data = await fetchProviderJson(
        'https://himalayas.app/jobs/api?limit=25',
        context
      );
      return [
        {
          providerId: this.id,
          source: this.label,
          jobs: parseHimalayasJobs(data, 25),
          status: 'ok',
        },
      ];
    } catch (err) {
      return [mapProviderFailure(this.id, this.label, err)];
    }
  }
}

export class GreenhouseProviderAdapter implements JobSearchProviderAdapter {
  readonly id = 'greenhouse' as const;
  readonly label = 'Greenhouse Boards';
  readonly category = 'ats_board' as const;
  readonly requiresApiKey = false;
  readonly envVars: string[] = [];

  getInfo(): JobSearchProviderInfo {
    return {
      id: this.id,
      label: this.label,
      category: this.category,
      configured: true,
      requiresApiKey: false,
      envVars: [],
      description: 'Direct public Greenhouse company job boards configured by board slug.',
    };
  }

  async search(
    _query: JobSearchQuery,
    preferences: RadarPreferences,
    context: JobSearchProviderContext
  ): Promise<JobSearchProviderResult[]> {
    const slugs = preferences.greenhouseBoards.slice(0, 4);
    if (slugs.length === 0) return [];
    return Promise.all(
      slugs.map(async (slug) => {
        const source = `Greenhouse (${formatBoardName(slug)})`;
        try {
          const data = await fetchProviderJson(
            `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`,
            context
          );
          return {
            providerId: this.id,
            source,
            jobs: parseGreenhouseJobs(slug, data, 15),
            status: 'ok' as const,
          };
        } catch (err) {
          return mapProviderFailure(this.id, source, err);
        }
      })
    );
  }
}

export class LeverProviderAdapter implements JobSearchProviderAdapter {
  readonly id = 'lever' as const;
  readonly label = 'Lever Boards';
  readonly category = 'ats_board' as const;
  readonly requiresApiKey = false;
  readonly envVars: string[] = [];

  getInfo(): JobSearchProviderInfo {
    return {
      id: this.id,
      label: this.label,
      category: this.category,
      configured: true,
      requiresApiKey: false,
      envVars: [],
      description: 'Direct public Lever company job boards configured by board slug.',
    };
  }

  async search(
    _query: JobSearchQuery,
    preferences: RadarPreferences,
    context: JobSearchProviderContext
  ): Promise<JobSearchProviderResult[]> {
    const slugs = preferences.leverBoards.slice(0, 4);
    if (slugs.length === 0) return [];
    return Promise.all(
      slugs.map(async (slug) => {
        const source = `Lever (${formatBoardName(slug)})`;
        try {
          const data = await fetchProviderJson(
            `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`,
            context
          );
          return {
            providerId: this.id,
            source,
            jobs: parseLeverJobs(slug, data, 15),
            status: 'ok' as const,
          };
        } catch (err) {
          return mapProviderFailure(this.id, source, err);
        }
      })
    );
  }
}

export class AshbyProviderAdapter implements JobSearchProviderAdapter {
  readonly id = 'ashby' as const;
  readonly label = 'Ashby Boards';
  readonly category = 'ats_board' as const;
  readonly requiresApiKey = false;
  readonly envVars: string[] = [];

  getInfo(): JobSearchProviderInfo {
    return {
      id: this.id,
      label: this.label,
      category: this.category,
      configured: true,
      requiresApiKey: false,
      envVars: [],
      description: 'Direct public Ashby company job boards configured by board slug.',
    };
  }

  async search(
    _query: JobSearchQuery,
    preferences: RadarPreferences,
    context: JobSearchProviderContext
  ): Promise<JobSearchProviderResult[]> {
    const slugs = preferences.ashbyBoards.slice(0, 4);
    if (slugs.length === 0) return [];
    return Promise.all(
      slugs.map(async (slug) => {
        const source = `Ashby (${formatBoardName(slug)})`;
        try {
          const data = await fetchProviderJson(
            `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`,
            context
          );
          return {
            providerId: this.id,
            source,
            jobs: parseAshbyJobs(slug, data, 15),
            status: 'ok' as const,
          };
        } catch (err) {
          return mapProviderFailure(this.id, source, err);
        }
      })
    );
  }
}

const customProviders = new Map<RadarFeedId, JobSearchProviderAdapter>();

export function registerCustomJobSearchProvider(
  adapter: JobSearchProviderAdapter
): void {
  customProviders.set(adapter.id, adapter);
}

export function resetCustomJobSearchProviders(): void {
  customProviders.clear();
}

export function createDefaultJobSearchProviders(): JobSearchProviderAdapter[] {
  const defaults: JobSearchProviderAdapter[] = [
    new GoogleJobsSearchAdapter(),
    new LinkedInJobsSearchAdapter(),
    new RemotiveProviderAdapter(),
    new ArbeitnowProviderAdapter(),
    new HimalayasProviderAdapter(),
    new GreenhouseProviderAdapter(),
    new LeverProviderAdapter(),
    new AshbyProviderAdapter(),
  ];

  return defaults.map((adapter) => customProviders.get(adapter.id) ?? adapter);
}

export function listJobSearchProviderStatus(
  env: Record<string, string | undefined> = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process?.env ?? {}
): JobSearchProviderInfo[] {
  const adapters = createDefaultJobSearchProviders();
  return [
    ...adapters.map((adapter) => adapter.getInfo(env)),
    {
      id: 'queued',
      label: 'Pasted JDs & URLs',
      category: 'manual',
      configured: true,
      requiresApiKey: false,
      envVars: [],
      description: 'Manually pasted job descriptions, public URLs, and saved Intake posts.',
    },
  ];
}

export async function runJobSearchProviders(
  preferences: RadarPreferences,
  options?: {
    env?: Record<string, string | undefined>;
    userAgent?: string;
    fetchImpl?: typeof fetch;
    enabledSourcesOverride?: RadarFeedId[];
  }
): Promise<{
  candidates: RadarCandidateJob[];
  sourceStats: RadarScanSourceStat[];
  warnings: string[];
  providers: JobSearchProviderInfo[];
}> {
  const env =
    options?.env ??
    ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process
      ?.env ??
      {});
  const enabled = new Set(
    options?.enabledSourcesOverride ?? preferences.enabledSources
  );
  const query = buildJobSearchQuery(preferences);
  const context: JobSearchProviderContext = {
    env,
    userAgent: options?.userAgent || 'jobcraft-ats',
    fetchImpl: options?.fetchImpl,
  };

  const adapters = createDefaultJobSearchProviders().filter((adapter) =>
    enabled.has(adapter.id)
  );
  const settled = await Promise.all(
    adapters.map((adapter) => adapter.search(query, preferences, context))
  );

  const rawCandidates: RadarCandidateJob[] = [];
  const sourceStats: RadarScanSourceStat[] = [];
  const warnings: string[] = [];

  for (const group of settled) {
    for (const res of group) {
      sourceStats.push({
        providerId: res.providerId,
        source: res.source,
        fetched: res.jobs.length,
        status: res.status,
        notice: res.notice,
      });
      if (
        (res.status === 'error' || res.status === 'rate_limited') &&
        res.notice
      ) {
        warnings.push(`${res.source}: ${res.notice}`);
      }
      rawCandidates.push(...res.jobs);
    }
  }

  return {
    candidates: deduplicateRadarCandidates(rawCandidates),
    sourceStats,
    warnings,
    providers: listJobSearchProviderStatus(env),
  };
}
