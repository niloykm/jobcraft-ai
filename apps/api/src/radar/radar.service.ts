import { createHash, randomUUID } from 'crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { GoogleGenAI } from '@google/genai';
import {
  buildHighMatchDigestEmail,
  buildRadarCandidateFromParsedJob,
  buildResumeFilename,
  evaluateJobEligibilityDeterministic,
  parseArbeitnowJobs,
  parseAshbyJobs,
  parseGreenhouseJobs,
  parseHimalayasJobs,
  parseLeverJobs,
  parseRemotiveJobs,
  resolveBrandConfig,
  resolveModelRoutingConfig,
  sanitizeResumeMarkdown,
  type ApplicationPacket,
  type CandidateProfile,
  type ParsedJobPost,
  type RadarActionStatus,
  type RadarCandidateJob,
  type RadarDigestResponse,
  type RadarJobRecord,
  type RadarNotification,
  type RadarPreferences,
  type RadarQueueItem,
  type RadarScanRequest,
  type RadarScanResponse,
  type RadarScanSourceStat,
  type RadarScanSummary,
  type RadarScoreDetails,
  type RadarStateResponse,
  type UpdateRadarJobRequest,
} from '@jobcraft/shared';
import { ApplicationsService } from '../applications/applications.service';
import { AuthService, type CookieMutation } from '../auth/auth.service';
import { GmailService } from '../gmail/gmail.service';
import { JobsService } from '../jobs/jobs.service';
import { DEFAULT_WORKSPACE_KEY, StorageService } from '../storage/storage.service';
import { buildSimpleAtsPdfBase64 } from './radar-pdf';

const MAX_NEW_AI_SCORES_PER_SCAN = 5;

function computeApiProfileScoreHash(
  profile: CandidateProfile,
  preferences: RadarPreferences
): string {
  const payload = {
    skills: profile.skills.slice(0, 60),
    expRoles: profile.experiences
      .slice(0, 6)
      .map((e) => `${e.role}:${e.bullets.length}`),
    projects: profile.projects
      .slice(0, 10)
      .map((p) => `${p.name}:${p.technologies.slice(0, 6).join(',')}`),
    targetKeywords: preferences.targetKeywords,
    excludedKeywords: preferences.excludedKeywords,
    excludedCompanies: preferences.excludedCompanies ?? [],
    workModes: preferences.workModes,
    employmentTypes: preferences.employmentTypes ?? [],
    locations: preferences.locations ?? [],
    roleFamilies: preferences.roleFamilies ?? [],
    techStacks: preferences.techStacks ?? [],
    seniorityLevels: preferences.seniorityLevels ?? [],
    minSalaryUsd: preferences.minSalaryUsd ?? null,
    remoteBangladeshOnly: Boolean(preferences.remoteBangladeshOnly),
    threshold: preferences.minEligibilityThreshold,
  };
  return createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex')
    .slice(0, 20);
}

function computeApiCandidateScoreCacheKey(
  candidate: RadarCandidateJob,
  profileHash: string
): string {
  return createHash('sha256')
    .update(
      `${candidate.fingerprint}:${candidate.rawText.slice(0, 1000)}:${profileHash}`
    )
    .digest('hex')
    .slice(0, 24);
}

interface GeminiBatchScoreItem {
  fingerprint?: string;
  eligibilityScore?: number;
  matchReasons?: string[];
  filterReasons?: string[];
}

async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function stripJsonCodeFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

@Injectable()
export class RadarService {
  constructor(
    private readonly storage: StorageService,
    private readonly authService: AuthService,
    private readonly gmailService: GmailService,
    private readonly jobsService: JobsService,
    private readonly applicationsService: ApplicationsService
  ) {}

  getState(workspaceKey = DEFAULT_WORKSPACE_KEY): RadarStateResponse {
    return {
      preferences: this.storage.getRadarPreferences(workspaceKey),
      jobs: this.storage.getRadarJobs(workspaceKey),
      queue: this.storage.getRadarQueue(workspaceKey),
      notifications: this.storage.getRadarNotifications(workspaceKey),
      lastScan: this.storage.getLastRadarScan(workspaceKey),
    };
  }

  updatePreferences(
    prefs: Partial<RadarPreferences>,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): RadarPreferences {
    return this.storage.saveRadarPreferences(prefs, workspaceKey);
  }

  enqueueItem(
    input: { kind?: 'jd' | 'url'; label?: string; sourceUrl?: string; pastedText?: string },
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): RadarQueueItem[] {
    const sourceUrl = input.sourceUrl?.trim() || undefined;
    const pastedText = input.pastedText?.trim() || undefined;
    if (!sourceUrl && !pastedText) {
      throw new BadRequestException(
        'Provide a job URL or paste a job description to queue.'
      );
    }

    const derivedLabel =
      input.label?.trim() ||
      (pastedText
        ? pastedText
            .split(/\r?\n/)
            .map((l) => l.trim())
            .find(Boolean)
            ?.slice(0, 72) || 'Queued Job Description'
        : sourceUrl?.slice(0, 72) || 'Queued Job URL');

    const item: RadarQueueItem = {
      id: randomUUID(),
      kind: input.kind === 'url' && sourceUrl && !pastedText ? 'url' : 'jd',
      label: derivedLabel,
      sourceUrl,
      pastedText,
      addedAt: new Date().toISOString(),
    };

    const next = [item, ...this.storage.getRadarQueue(workspaceKey)];
    return this.storage.saveRadarQueue(next, workspaceKey);
  }

  removeQueueItem(
    id: string,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): { deleted: boolean; queue: RadarQueueItem[] } {
    const current = this.storage.getRadarQueue(workspaceKey);
    const next = current.filter((q) => q.id !== id);
    this.storage.saveRadarQueue(next, workspaceKey);
    return { deleted: next.length !== current.length, queue: next };
  }

  private async fetchJsonWithTimeout(
    url: string,
    userAgent: string,
    timeoutMs = 6000
  ): Promise<unknown> {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': userAgent,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  private async fetchPublicFeeds(preferences: RadarPreferences): Promise<{
    candidates: RadarCandidateJob[];
    sourceStats: RadarScanSourceStat[];
    warnings: string[];
  }> {
    const brand = resolveBrandConfig(process.env);
    const userAgent =
      brand.productName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'jobcraft-ats';

    const enabled = new Set(preferences.enabledSources);
    const tasks: Array<
      Promise<{
        source: string;
        jobs: RadarCandidateJob[];
        notice?: string;
        status: 'ok' | 'error';
      }>
    > = [];

    if (enabled.has('remotive')) {
      tasks.push(
        this.fetchJsonWithTimeout(
          'https://remotive.com/api/remote-jobs?category=software-dev&limit=25',
          userAgent
        )
          .then((data) => ({
            source: 'Remotive',
            jobs: parseRemotiveJobs(data, 25),
            status: 'ok' as const,
          }))
          .catch((err) => ({
            source: 'Remotive',
            jobs: [],
            status: 'error' as const,
            notice: err instanceof Error ? err.message : 'Feed unavailable',
          }))
      );
    }

    if (enabled.has('arbeitnow')) {
      tasks.push(
        this.fetchJsonWithTimeout('https://www.arbeitnow.com/api/job-board-api', userAgent)
          .then((data) => ({
            source: 'Arbeitnow',
            jobs: parseArbeitnowJobs(data, 30),
            status: 'ok' as const,
          }))
          .catch((err) => ({
            source: 'Arbeitnow',
            jobs: [],
            status: 'error' as const,
            notice: err instanceof Error ? err.message : 'Feed unavailable',
          }))
      );
    }

    if (enabled.has('himalayas')) {
      tasks.push(
        this.fetchJsonWithTimeout('https://himalayas.app/jobs/api?limit=25', userAgent)
          .then((data) => ({
            source: 'Himalayas',
            jobs: parseHimalayasJobs(data, 25),
            status: 'ok' as const,
          }))
          .catch((err) => ({
            source: 'Himalayas',
            jobs: [],
            status: 'error' as const,
            notice: err instanceof Error ? err.message : 'Feed unavailable',
          }))
      );
    }

    if (enabled.has('greenhouse')) {
      for (const slug of preferences.greenhouseBoards.slice(0, 4)) {
        tasks.push(
          this.fetchJsonWithTimeout(
            `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`,
            userAgent
          )
            .then((data) => ({
              source: `Greenhouse (${slug})`,
              jobs: parseGreenhouseJobs(slug, data, 15),
              status: 'ok' as const,
            }))
            .catch((err) => ({
              source: `Greenhouse (${slug})`,
              jobs: [],
              status: 'error' as const,
              notice: err instanceof Error ? err.message : 'Board unavailable',
            }))
        );
      }
    }

    if (enabled.has('lever')) {
      for (const slug of preferences.leverBoards.slice(0, 4)) {
        tasks.push(
          this.fetchJsonWithTimeout(
            `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`,
            userAgent
          )
            .then((data) => ({
              source: `Lever (${slug})`,
              jobs: parseLeverJobs(slug, data, 15),
              status: 'ok' as const,
            }))
            .catch((err) => ({
              source: `Lever (${slug})`,
              jobs: [],
              status: 'error' as const,
              notice: err instanceof Error ? err.message : 'Board unavailable',
            }))
        );
      }
    }

    if (enabled.has('ashby')) {
      for (const slug of preferences.ashbyBoards.slice(0, 4)) {
        tasks.push(
          this.fetchJsonWithTimeout(
            `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`,
            userAgent
          )
            .then((data) => ({
              source: `Ashby (${slug})`,
              jobs: parseAshbyJobs(slug, data, 15),
              status: 'ok' as const,
            }))
            .catch((err) => ({
              source: `Ashby (${slug})`,
              jobs: [],
              status: 'error' as const,
              notice: err instanceof Error ? err.message : 'Board unavailable',
            }))
        );
      }
    }

    const settled = await Promise.all(tasks);
    const candidates: RadarCandidateJob[] = [];
    const sourceStats: RadarScanSourceStat[] = [];
    const warnings: string[] = [];

    for (const res of settled) {
      sourceStats.push({
        source: res.source,
        fetched: res.jobs.length,
        status: res.status,
        notice: res.notice,
      });
      if (res.status === 'error' && res.notice) {
        warnings.push(`${res.source} feed skipped (${res.notice}).`);
      }
      candidates.push(...res.jobs);
    }

    return { candidates, sourceStats, warnings };
  }

  private async scoreShortlistWithGemini(
    profile: CandidateProfile,
    shortlist: Array<{
      candidate: RadarCandidateJob;
      deterministic: { eligible: boolean; score: RadarScoreDetails };
    }>,
    preferences: RadarPreferences
  ): Promise<{
    scoresByFingerprint: Map<string, Partial<RadarScoreDetails>>;
    modelUsed?: string;
  }> {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    const { radarModel: model } = resolveModelRoutingConfig(process.env);
    const scoresByFingerprint = new Map<string, Partial<RadarScoreDetails>>();

    if (!apiKey || shortlist.length === 0) {
      return { scoresByFingerprint };
    }

    try {
      const ai = new GoogleGenAI({ apiKey });
      const candidateEvidence = {
        fullName: profile.fullName,
        summary: profile.summary,
        skills: profile.skills.slice(0, 40),
        experiences: profile.experiences.slice(0, 4).map((e) => ({
          role: e.role,
          company: e.company,
          period: e.period,
          bullets: e.bullets.slice(0, 3),
        })),
        projects: profile.projects.slice(0, 6).map((p) => ({
          name: p.name,
          technologies: p.technologies.slice(0, 8),
          description: p.description,
        })),
      };

      const jobsPayload = shortlist
        .slice(0, MAX_NEW_AI_SCORES_PER_SCAN)
        .map(({ candidate, deterministic }) => ({
        fingerprint: candidate.fingerprint,
        title: candidate.title,
        company: candidate.company,
        location: candidate.location,
        workMode: candidate.workMode,
        requiredSkills: candidate.requiredSkills.slice(0, 12),
        matchedSkills: deterministic.score.matchedSkills.slice(0, 10),
        missingRequiredSkills: deterministic.score.missingRequiredSkills.slice(0, 8),
        deterministicScore: deterministic.score.eligibilityScore,
        excerpt: candidate.rawText.slice(0, 750),
      }));

      const prompt = [
        'You are an honest, precision technical job eligibility scorer.',
        'STRICT RULES:',
        '1. Score candidate eligibility strictly against VERIFIED_PROFILE. Never invent skills or experience.',
        '2. Stay within +/- 12 points of deterministicScore unless clear domain overlap or seniority mismatch justifies adjustment, and keep scores 0-98.',
        `3. Target keywords: ${preferences.targetKeywords.join(', ') || 'None'}. Minimum threshold: ${preferences.minEligibilityThreshold}%.`,
        '',
        `VERIFIED_PROFILE:\n${JSON.stringify(candidateEvidence)}`,
        '',
        `JOBS:\n${JSON.stringify(jobsPayload)}`,
        '',
        'Return JSON: { "scores": [{ "fingerprint": "string", "eligibilityScore": 0-98, "matchReasons": ["1-2 short factual reasons"], "filterReasons": ["short reason if below threshold"] }] }',
      ].join('\n');

      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: prompt,
          config: { responseMimeType: 'application/json', temperature: 0.1 },
        }),
        8500,
        'Gemini Radar scoring'
      );

      const text = response.text?.trim();
      if (!text) return { scoresByFingerprint };

      const parsed = JSON.parse(stripJsonCodeFences(text)) as {
        scores?: GeminiBatchScoreItem[];
      };
      if (!Array.isArray(parsed.scores)) return { scoresByFingerprint };

      for (const item of parsed.scores) {
        if (!item || typeof item.fingerprint !== 'string') continue;
        const numericScore =
          typeof item.eligibilityScore === 'number' &&
          Number.isFinite(item.eligibilityScore)
            ? Math.max(0, Math.min(98, Math.round(item.eligibilityScore)))
            : undefined;
        scoresByFingerprint.set(item.fingerprint, {
          eligibilityScore: numericScore,
          scoringMode: 'gemini',
          modelUsed: model,
          matchReasons: Array.isArray(item.matchReasons)
            ? item.matchReasons
                .filter((r): r is string => typeof r === 'string' && Boolean(r.trim()))
                .slice(0, 3)
            : undefined,
          filterReasons: Array.isArray(item.filterReasons)
            ? item.filterReasons
                .filter((r): r is string => typeof r === 'string' && Boolean(r.trim()))
                .slice(0, 3)
            : undefined,
        });
      }

      return {
        scoresByFingerprint,
        modelUsed: scoresByFingerprint.size > 0 ? model : undefined,
      };
    } catch {
      return { scoresByFingerprint };
    }
  }

  private candidateToParsedJob(
    candidate: RadarCandidateJob,
    idOverride?: string
  ): ParsedJobPost {
    return {
      id: idOverride || candidate.externalId || randomUUID(),
      createdAt: candidate.publishedAt || new Date().toISOString(),
      sourceUrl: candidate.sourceUrl,
      platform: 'web',
      urlStatus: 'ok',
      title: candidate.title,
      company: candidate.company,
      location: candidate.location,
      workMode: candidate.workMode,
      requiredSkills: candidate.requiredSkills,
      niceToHaveSkills: candidate.niceToHaveSkills,
      responsibilities: candidate.responsibilities,
      applicationEmail: candidate.applicationEmail,
      applicationLink: candidate.applicationLink || candidate.sourceUrl,
      rawText: candidate.rawText,
      extractionMode: 'deterministic',
    };
  }

  async scan(
    headers: Record<string, string | string[] | undefined>,
    body: RadarScanRequest
  ): Promise<{
    response: RadarScanResponse;
    cookies: CookieMutation[];
  }> {
    const session = this.authService.resolveSession(headers);
    const workspaceKey = session.workspaceKey;

    const profile = body.profile ?? this.storage.getProfile(workspaceKey);
    if (!profile) {
      throw new BadRequestException(
        'Save a Default Master Resume (or GitHub profile) first before running Scan Eligible Jobs.'
      );
    }
    if (body.profile) {
      this.storage.saveProfile(
        {
          ...body.profile,
          isDefaultMaster: body.profile.isDefaultMaster ?? true,
        },
        workspaceKey
      );
    }

    const preferences = body.preferences
      ? this.storage.saveRadarPreferences(body.preferences, workspaceKey)
      : this.storage.getRadarPreferences(workspaceKey);

    const storedQueue = this.storage.getRadarQueue(workspaceKey);
    const queueMap = new Map<string, RadarQueueItem>();
    for (const item of [...(body.queue ?? []), ...storedQueue]) {
      if (item && item.id) queueMap.set(item.id, item);
    }
    const activeQueue = Array.from(queueMap.values());

    const storedJobs = this.storage.getRadarJobs(workspaceKey);
    const existingMap = new Map<string, RadarJobRecord>();
    for (const j of [...storedJobs, ...(body.existingJobs ?? [])]) {
      if (j && j.fingerprint) {
        const prev = existingMap.get(j.fingerprint);
        if (
          !prev ||
          j.bucket === 'applied' ||
          Date.parse(j.scannedAt) > Date.parse(prev.scannedAt)
        ) {
          existingMap.set(j.fingerprint, j);
        }
      }
    }

    const warnings: string[] = [];
    const queuedCandidates: RadarCandidateJob[] = [];
    const enabledSources = new Set(preferences.enabledSources);

    if (enabledSources.has('queued') && activeQueue.length > 0) {
      const queueOutcomes = await Promise.allSettled(
        activeQueue.slice(0, 10).map(async (q) => {
          const parsed = await this.jobsService.intake(
            { sourceUrl: q.sourceUrl, pastedText: q.pastedText },
            workspaceKey
          );
          return { queueItem: q, parsed };
        })
      );

      for (const outcome of queueOutcomes) {
        if (outcome.status === 'fulfilled') {
          const { queueItem, parsed } = outcome.value;
          if (parsed.rawText) {
            queuedCandidates.push(
              buildRadarCandidateFromParsedJob(
                parsed,
                queueItem.kind === 'url' ? 'queued_url' : 'queued_jd',
                queueItem.kind === 'url' ? 'Queued URL' : 'Queued JD'
              )
            );
            queueItem.scannedAt = new Date().toISOString();
          } else if (parsed.urlNotice) {
            warnings.push(`${queueItem.label}: ${parsed.urlNotice}`);
          }
        } else {
          warnings.push(
            outcome.reason instanceof Error
              ? outcome.reason.message
              : 'Unable to parse queued job.'
          );
        }
      }
    }

    if (enabledSources.has('queued') && body.includeSavedIntakeJobs !== false) {
      const existingExternalIds = new Set(
        Array.from(existingMap.values())
          .map((j) => j.externalId)
          .filter((v): v is string => Boolean(v))
      );
      const existingSourceUrls = new Set(
        Array.from(existingMap.values())
          .map((j) => j.sourceUrl?.toLowerCase())
          .filter((v): v is string => Boolean(v))
      );
      for (const intakeJob of this.storage.getJobs(workspaceKey).slice(0, 10)) {
        if (!intakeJob.rawText) continue;
        if (existingExternalIds.has(intakeJob.id)) continue;
        if (
          intakeJob.sourceUrl &&
          existingSourceUrls.has(intakeJob.sourceUrl.toLowerCase())
        ) {
          continue;
        }
        queuedCandidates.push(
          buildRadarCandidateFromParsedJob(intakeJob, 'intake', 'Job Intake')
        );
      }
    }

    const feedResult = await this.fetchPublicFeeds(preferences);
    warnings.push(...feedResult.warnings);

    const sourceStats: RadarScanSourceStat[] = [...feedResult.sourceStats];
    if (enabledSources.has('queued')) {
      sourceStats.push({
        source: 'Queued JDs & URLs',
        fetched: queuedCandidates.length,
        status: 'ok',
      });
    }

    const candidateMap = new Map<string, RadarCandidateJob>();
    for (const c of [...queuedCandidates, ...feedResult.candidates]) {
      if (!candidateMap.has(c.fingerprint)) {
        candidateMap.set(c.fingerprint, c);
      }
    }

    const allCandidates = Array.from(candidateMap.values());
    const evaluated = allCandidates.map((candidate) => ({
      candidate,
      deterministic: evaluateJobEligibilityDeterministic(profile, candidate, preferences),
    }));

    const queuedEval = evaluated.filter(
      (e) =>
        e.candidate.source === 'queued_jd' ||
        e.candidate.source === 'queued_url' ||
        e.candidate.source === 'intake'
    );
    const feedEvalSorted = evaluated
      .filter(
        (e) =>
          e.candidate.source !== 'queued_jd' &&
          e.candidate.source !== 'queued_url' &&
          e.candidate.source !== 'intake'
      )
      .sort(
        (a, b) =>
          b.deterministic.score.eligibilityScore - a.deterministic.score.eligibilityScore
      );

    const selectedFeedEval = [
      ...feedEvalSorted.slice(0, 22),
      ...feedEvalSorted.slice(22).slice(-6),
    ];

    const evaluationBatch = [...queuedEval, ...selectedFeedEval];
    const profileHash = computeApiProfileScoreHash(profile, preferences);
    const eligibleCandidatesForAi = evaluationBatch.filter(
      (item) =>
        item.deterministic.score.criteriaPassed !== false &&
        item.deterministic.score.excludedHits.length === 0 &&
        item.deterministic.score.workModeMatched &&
        (item.deterministic.score.matchedSkills.length > 0 ||
          item.deterministic.score.matchedKeywords.length > 0)
    );

    const cachedScoresMap = new Map<string, RadarScoreDetails>();
    const uncachedForAi: typeof eligibleCandidatesForAi = [];

    for (const item of eligibleCandidatesForAi) {
      const prev = existingMap.get(item.candidate.fingerprint);
      const cacheKey = computeApiCandidateScoreCacheKey(
        item.candidate,
        profileHash
      );
      if (
        prev &&
        prev.scoreCacheKey === cacheKey &&
        prev.score.scoringMode === 'gemini'
      ) {
        cachedScoresMap.set(item.candidate.fingerprint, prev.score);
      } else {
        uncachedForAi.push(item);
      }
    }

    const cachedScoresReused = cachedScoresMap.size;
    const shortlistForAi = uncachedForAi.slice(0, MAX_NEW_AI_SCORES_PER_SCAN);
    const batchLimitedCount = Math.max(
      0,
      uncachedForAi.length - shortlistForAi.length
    );
    if (batchLimitedCount > 0 && process.env.GEMINI_API_KEY?.trim()) {
      warnings.push(
        `AI scoring was bounded to ${shortlistForAi.length} new role(s) this run (${batchLimitedCount} additional match(es) scored deterministically; scan again to refine more).`
      );
    }

    const geminiResult = await this.scoreShortlistWithGemini(
      profile,
      shortlistForAi,
      preferences
    );

    const now = new Date().toISOString();
    const nextJobsMap = new Map<string, RadarJobRecord>();
    for (const [fp, existingJob] of existingMap.entries()) {
      nextJobsMap.set(fp, {
        ...existingJob,
        isNewInLastScan: false,
      });
    }
    let newEligibleCount = 0;

    for (const item of evaluationBatch) {
      const { candidate, deterministic } = item;
      const prev = nextJobsMap.get(candidate.fingerprint);
      const scoreCacheKey = computeApiCandidateScoreCacheKey(
        candidate,
        profileHash
      );
      const cachedScore = cachedScoresMap.get(candidate.fingerprint);
      const aiOverride =
        cachedScore ??
        geminiResult.scoresByFingerprint.get(candidate.fingerprint);

      const hasZeroOverlap =
        deterministic.score.matchedSkills.length === 0 &&
        deterministic.score.matchedKeywords.length === 0;

      let finalScoreVal = deterministic.score.eligibilityScore;
      if (cachedScore) {
        finalScoreVal = cachedScore.eligibilityScore;
      } else if (
        aiOverride?.eligibilityScore !== undefined &&
        !hasZeroOverlap &&
        deterministic.score.criteriaPassed !== false &&
        deterministic.score.excludedHits.length === 0
      ) {
        finalScoreVal = Math.max(
          0,
          Math.min(
            98,
            Math.round(
              deterministic.score.eligibilityScore * 0.45 +
                aiOverride.eligibilityScore * 0.55
            )
          )
        );
      }

      const eligible =
        deterministic.score.criteriaPassed !== false &&
        deterministic.score.excludedHits.length === 0 &&
        deterministic.score.workModeMatched &&
        finalScoreVal >= preferences.minEligibilityThreshold;

      const matchReasons =
        aiOverride?.matchReasons && aiOverride.matchReasons.length > 0
          ? Array.from(
              new Set([
                ...deterministic.score.matchReasons.slice(0, 2),
                ...aiOverride.matchReasons,
              ])
            ).slice(0, 4)
          : deterministic.score.matchReasons;

      const filterReasons = [...deterministic.score.filterReasons];
      if (!eligible && finalScoreVal < preferences.minEligibilityThreshold) {
        const thresholdMsg = `Eligibility score ${finalScoreVal}% is below your ${preferences.minEligibilityThreshold}% threshold`;
        if (!filterReasons.some((r) => r.includes('threshold'))) {
          filterReasons.unshift(thresholdMsg);
        }
      }

      const score: RadarScoreDetails = {
        ...deterministic.score,
        eligibilityScore: finalScoreVal,
        scoringMode: aiOverride?.scoringMode ?? 'deterministic',
        modelUsed: aiOverride?.modelUsed,
        matchReasons,
        filterReasons: eligible ? [] : filterReasons,
      };

      if (prev && prev.bucket === 'applied') {
        nextJobsMap.set(candidate.fingerprint, {
          ...prev,
          employmentType: candidate.employmentType ?? prev.employmentType,
          seniority: candidate.seniority ?? prev.seniority,
          roleFamilies: candidate.roleFamilies ?? prev.roleFamilies,
          requiredYearsExperience:
            candidate.requiredYearsExperience ?? prev.requiredYearsExperience,
          minSalaryUsd: candidate.minSalaryUsd ?? prev.minSalaryUsd,
          visaSponsorship: candidate.visaSponsorship ?? prev.visaSponsorship,
          isNewInLastScan: false,
          scannedAt: now,
          score,
        });
        continue;
      }

      const isBrandNewMatch = (!prev || prev.bucket === 'filtered') && eligible;
      if (isBrandNewMatch) {
        newEligibleCount += 1;
      }

      let actionStatus: RadarActionStatus = eligible
        ? prev?.gmailDraftUrl
          ? 'gmail_draft_ready'
          : prev?.packetId
            ? 'portal_action_ready'
            : 'new_match'
        : 'filtered_out';

      const finalBucket =
        prev?.actionStatus === 'filtered_out' &&
        prev.score.filterReasons.some((r) => r.startsWith('Skipped manually'))
          ? 'filtered'
          : eligible
            ? 'eligible'
            : 'filtered';

      if (finalBucket === 'filtered') {
        actionStatus = 'filtered_out';
      }

      nextJobsMap.set(candidate.fingerprint, {
        id: prev?.id ?? randomUUID(),
        fingerprint: candidate.fingerprint,
        externalId: candidate.externalId,
        source: candidate.source,
        sourceLabel: candidate.sourceLabel,
        title: candidate.title,
        company: candidate.company,
        location: candidate.location,
        workMode: candidate.workMode,
        employmentType: candidate.employmentType,
        seniority: candidate.seniority,
        roleFamilies: candidate.roleFamilies,
        requiredYearsExperience: candidate.requiredYearsExperience,
        minSalaryUsd: candidate.minSalaryUsd,
        visaSponsorship: candidate.visaSponsorship,
        isNewInLastScan: isBrandNewMatch,
        salary: candidate.salary,
        publishedAt: candidate.publishedAt,
        discoveredAt: prev?.discoveredAt ?? now,
        scannedAt: now,
        sourceUrl: candidate.sourceUrl,
        applicationLink: candidate.applicationLink,
        applicationEmail: candidate.applicationEmail,
        rawText: candidate.rawText,
        requiredSkills: candidate.requiredSkills,
        niceToHaveSkills: candidate.niceToHaveSkills,
        responsibilities: candidate.responsibilities,
        bucket: finalBucket,
        actionStatus,
        score,
        scoreCacheKey,
        packetId: prev?.packetId,
        resumeSnapshotMarkdown: prev?.resumeSnapshotMarkdown,
        resumePdfFilename: prev?.resumePdfFilename,
        gmailDraftId: prev?.gmailDraftId,
        gmailDraftUrl: prev?.gmailDraftUrl,
        gmailDraftedAt: prev?.gmailDraftedAt,
        appliedAt: prev?.appliedAt,
        followUpStatus: prev?.followUpStatus,
        followUpDate: prev?.followUpDate,
        followUpNotes: prev?.followUpNotes,
      });
    }

    const cookies: CookieMutation[] = [];
    let autoGeneratedPackets = 0;
    let autoCreatedGmailDrafts = 0;
    let portalReadyCount = 0;

    if (preferences.autoGenerateKits) {
      const eligibleNeedingKit = Array.from(nextJobsMap.values())
        .filter((job) => job.bucket === 'eligible' && !job.packetId)
        .sort((a, b) => {
          const aDirect = a.applicationEmail ? 1 : 0;
          const bDirect = b.applicationEmail ? 1 : 0;
          if (b.score.eligibilityScore !== a.score.eligibilityScore) {
            return b.score.eligibilityScore - a.score.eligibilityScore;
          }
          return bDirect - aDirect;
        })
        .slice(0, preferences.maxAutoDraftsPerScan);

      const kitResults = await Promise.allSettled(
        eligibleNeedingKit.map(async (jobRecord) => {
          const parsedJob = this.candidateToParsedJob(jobRecord, jobRecord.externalId);
          this.storage.saveJob(parsedJob, workspaceKey);

          const packet = await this.applicationsService.generate(
            { jobId: parsedJob.id, job: parsedJob, profile },
            workspaceKey,
            {
              aiTimeoutMs: 5500,
              radarJobId: jobRecord.id,
              sourceLabel: jobRecord.sourceLabel,
              deliveryChannel:
                jobRecord.applicationEmail &&
                preferences.autoDraftGmail &&
                session.auth.gmailConnected
                  ? 'gmail_draft'
                  : 'portal',
            }
          );

          const pdfFilename = buildResumeFilename(
            profile.fullName,
            jobRecord.company,
            jobRecord.title,
            'pdf'
          );
          const cleanMd = sanitizeResumeMarkdown(packet.tailoredMarkdown);

          let draftMeta: {
            draftId: string;
            gmailDraftUrl: string;
            cookies: CookieMutation[];
          } | null = null;

          if (
            jobRecord.applicationEmail &&
            preferences.autoDraftGmail &&
            session.auth.gmailConnected
          ) {
            try {
              const pdfBase64 = buildSimpleAtsPdfBase64(cleanMd);
              const draftRes = await this.gmailService.createDraft(
                {
                  to: jobRecord.applicationEmail,
                  subject: packet.emailSubject,
                  body: packet.emailBody,
                  pdfBase64,
                  filename: pdfFilename,
                },
                headers
              );
              draftMeta = {
                draftId: draftRes.draftId,
                gmailDraftUrl: draftRes.gmailDraftUrl,
                cookies: draftRes.cookies,
              };
            } catch (err) {
              warnings.push(
                `Gmail draft skipped for ${jobRecord.title}: ${
                  err instanceof Error ? err.message : 'OAuth error'
                }`
              );
            }
          }

          const nowStamp = new Date().toISOString();
          const finalPacket = draftMeta
            ? this.storage.saveApplication(
                {
                  ...packet,
                  status: 'gmail_drafted',
                  statusUpdatedAt: nowStamp,
                  deliveryChannel: 'gmail_draft',
                  lastGmailDraftUrl: draftMeta.gmailDraftUrl,
                  lastGmailDraftedAt: nowStamp,
                },
                workspaceKey
              )
            : this.storage.saveApplication(
                {
                  ...packet,
                  deliveryChannel: 'portal',
                },
                workspaceKey
              );

          const updatedRecord: RadarJobRecord = {
            ...jobRecord,
            actionStatus: draftMeta ? 'gmail_draft_ready' : 'portal_action_ready',
            packetId: finalPacket.id,
            resumeSnapshotMarkdown: cleanMd,
            resumePdfFilename: pdfFilename,
            gmailDraftId: draftMeta?.draftId,
            gmailDraftUrl: draftMeta?.gmailDraftUrl,
            gmailDraftedAt: draftMeta ? nowStamp : undefined,
          };

          return {
            updatedRecord,
            draftCookies: draftMeta?.cookies ?? [],
            hadDraft: Boolean(draftMeta),
          };
        })
      );

      for (const outcome of kitResults) {
        if (outcome.status === 'fulfilled') {
          const { updatedRecord, draftCookies, hadDraft } = outcome.value;
          nextJobsMap.set(updatedRecord.fingerprint, updatedRecord);
          cookies.push(...draftCookies);
          autoGeneratedPackets += 1;
          if (hadDraft) autoCreatedGmailDrafts += 1;
          else portalReadyCount += 1;
        } else {
          warnings.push(
            outcome.reason instanceof Error
              ? outcome.reason.message
              : 'Auto-kit generation skipped for one role.'
          );
        }
      }
    }

    const allJobsSorted = Array.from(nextJobsMap.values()).sort((a, b) => {
      const rankBucket = (j: RadarJobRecord) =>
        j.bucket === 'eligible' ? 0 : j.bucket === 'applied' ? 1 : 2;
      const ra = rankBucket(a);
      const rb = rankBucket(b);
      if (ra !== rb) return ra - rb;
      if (a.bucket === 'applied' && b.bucket === 'applied') {
        return (b.appliedAt || b.scannedAt).localeCompare(a.appliedAt || a.scannedAt);
      }
      return b.score.eligibilityScore - a.score.eligibilityScore;
    });

    const persistedJobs = this.storage.saveRadarJobs(allJobsSorted, workspaceKey);
    const persistedQueue = this.storage.saveRadarQueue(activeQueue, workspaceKey);

    const existingNotifications = this.storage.getRadarNotifications(workspaceKey);
    const existingAlertJobIds = new Set(existingNotifications.map((n) => n.jobId));
    const newNotifications: RadarNotification[] = [];

    for (const job of persistedJobs) {
      if (
        job.bucket === 'eligible' &&
        job.score.eligibilityScore >= 80 &&
        !existingAlertJobIds.has(job.id)
      ) {
        const actionLabel =
          job.actionStatus === 'gmail_draft_ready'
            ? 'Gmail Draft Ready with tailored PDF'
            : job.actionStatus === 'portal_action_ready'
              ? 'Tailored ATS kit & portal link ready'
              : 'High-match role ready for kit generation';
        newNotifications.push({
          id: randomUUID(),
          jobId: job.id,
          packetId: job.packetId,
          title: job.title,
          company: job.company,
          score: job.score.eligibilityScore,
          actionStatus: job.actionStatus,
          sourceLabel: job.sourceLabel,
          message: `${job.score.eligibilityScore}% match · ${actionLabel}.`,
          createdAt: now,
          read: false,
        });
      }
    }

    const persistedNotifications = this.storage.saveRadarNotifications(
      [...newNotifications, ...existingNotifications],
      workspaceKey
    );

    const effectiveModelUsed =
      geminiResult.modelUsed ??
      Array.from(cachedScoresMap.values()).find((s) => s.modelUsed)?.modelUsed;

    const summary: RadarScanSummary = {
      scannedAt: now,
      scoringMode: effectiveModelUsed ? 'gemini' : 'deterministic',
      modelUsed: effectiveModelUsed,
      totalDiscovered: allCandidates.length,
      totalEvaluated: evaluationBatch.length,
      eligibleCount: persistedJobs.filter((j) => j.bucket === 'eligible').length,
      filteredCount: persistedJobs.filter((j) => j.bucket === 'filtered').length,
      appliedCount: persistedJobs.filter((j) => j.bucket === 'applied').length,
      newEligibleCount,
      autoGeneratedPackets,
      autoCreatedGmailDrafts,
      portalReadyCount,
      highMatchAlertsCreated: newNotifications.length,
      cachedScoresReused,
      batchLimitedCount,
      sourceStats,
      warnings: Array.from(new Set(warnings)),
    };

    this.storage.saveLastRadarScan(summary, workspaceKey);
    const packets = this.storage.getApplications(workspaceKey);

    return {
      response: {
        summary,
        preferences,
        jobs: persistedJobs,
        queue: persistedQueue,
        notifications: persistedNotifications,
        packets,
      },
      cookies,
    };
  }

  async generateKitForJob(
    headers: Record<string, string | string[] | undefined>,
    jobId: string,
    body?: {
      job?: RadarJobRecord;
      profile?: CandidateProfile;
      createGmailDraft?: boolean;
    }
  ): Promise<{
    job: RadarJobRecord;
    packet: ApplicationPacket;
    cookies: CookieMutation[];
  }> {
    const session = this.authService.resolveSession(headers);
    const workspaceKey = session.workspaceKey;

    const profile = body?.profile ?? this.storage.getProfile(workspaceKey);
    if (!profile) {
      throw new BadRequestException(
        'Save a Default Master Resume first before generating an application kit.'
      );
    }
    if (body?.profile) {
      this.storage.saveProfile(body.profile, workspaceKey);
    }

    const existingJob =
      this.storage.getRadarJobById(jobId, workspaceKey) ?? body?.job;
    if (!existingJob) {
      throw new NotFoundException(`Radar job "${jobId}" was not found.`);
    }

    const parsedJob = this.candidateToParsedJob(existingJob, existingJob.externalId);
    this.storage.saveJob(parsedJob, workspaceKey);

    const preferences = this.storage.getRadarPreferences(workspaceKey);
    const shouldAttemptGmail =
      Boolean(existingJob.applicationEmail) &&
      session.auth.gmailConnected &&
      (body?.createGmailDraft ?? preferences.autoDraftGmail);

    const packet = await this.applicationsService.generate(
      { jobId: parsedJob.id, job: parsedJob, profile },
      workspaceKey,
      {
        radarJobId: existingJob.id,
        sourceLabel: existingJob.sourceLabel,
        deliveryChannel: shouldAttemptGmail ? 'gmail_draft' : 'portal',
      }
    );

    const pdfFilename = buildResumeFilename(
      profile.fullName,
      existingJob.company,
      existingJob.title,
      'pdf'
    );
    const cleanMd = sanitizeResumeMarkdown(packet.tailoredMarkdown);

    let cookies: CookieMutation[] = [];
    let draftMeta: { draftId: string; gmailDraftUrl: string } | null = null;

    if (shouldAttemptGmail && existingJob.applicationEmail) {
      const pdfBase64 = buildSimpleAtsPdfBase64(cleanMd);
      const draftRes = await this.gmailService.createDraft(
        {
          to: existingJob.applicationEmail,
          subject: packet.emailSubject,
          body: packet.emailBody,
          pdfBase64,
          filename: pdfFilename,
        },
        headers
      );
      draftMeta = {
        draftId: draftRes.draftId,
        gmailDraftUrl: draftRes.gmailDraftUrl,
      };
      cookies = draftRes.cookies;
    }

    const now = new Date().toISOString();
    const updatedPacket = draftMeta
      ? this.storage.saveApplication(
          {
            ...packet,
            status: 'gmail_drafted',
            statusUpdatedAt: now,
            deliveryChannel: 'gmail_draft',
            lastGmailDraftUrl: draftMeta.gmailDraftUrl,
            lastGmailDraftedAt: now,
          },
          workspaceKey
        )
      : this.storage.saveApplication(
          {
            ...packet,
            deliveryChannel: 'portal',
          },
          workspaceKey
        );

    const updatedJob = this.storage.upsertRadarJob(
      {
        ...existingJob,
        bucket: existingJob.bucket === 'applied' ? 'applied' : 'eligible',
        actionStatus:
          existingJob.bucket === 'applied'
            ? 'applied'
            : draftMeta
              ? 'gmail_draft_ready'
              : 'portal_action_ready',
        packetId: updatedPacket.id,
        resumeSnapshotMarkdown: cleanMd,
        resumePdfFilename: pdfFilename,
        gmailDraftId: draftMeta?.draftId ?? existingJob.gmailDraftId,
        gmailDraftUrl: draftMeta?.gmailDraftUrl ?? existingJob.gmailDraftUrl,
        gmailDraftedAt: draftMeta ? now : existingJob.gmailDraftedAt,
        score: {
          ...existingJob.score,
          filterReasons:
            existingJob.bucket === 'filtered' ? [] : existingJob.score.filterReasons,
        },
      },
      workspaceKey
    );

    return {
      job: updatedJob,
      packet: updatedPacket,
      cookies,
    };
  }

  updateJob(
    jobId: string,
    dto: UpdateRadarJobRequest,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): RadarJobRecord {
    const existing = this.storage.getRadarJobById(jobId, workspaceKey) ?? dto.job;
    if (!existing) {
      throw new NotFoundException(`Radar job "${jobId}" was not found.`);
    }

    const now = new Date().toISOString();
    const nextBucket = dto.bucket ?? existing.bucket;
    const nextActionStatus: RadarActionStatus =
      dto.actionStatus ??
      (nextBucket === 'applied'
        ? 'applied'
        : nextBucket === 'filtered'
          ? 'filtered_out'
          : existing.gmailDraftUrl
            ? 'gmail_draft_ready'
            : existing.packetId
              ? 'portal_action_ready'
              : 'new_match');

    const linkedPacket = existing.packetId
      ? this.storage.getApplicationById(existing.packetId, workspaceKey)
      : undefined;

    const appliedAt =
      nextBucket === 'applied'
        ? dto.appliedAt ?? existing.appliedAt ?? now
        : dto.appliedAt ?? existing.appliedAt;

    const nextFilterReasons =
      nextBucket === 'filtered' && existing.score.filterReasons.length === 0
        ? ['Skipped manually from Eligible Queue.']
        : nextBucket === 'eligible'
          ? []
          : existing.score.filterReasons;

    const updated = this.storage.upsertRadarJob(
      {
        ...existing,
        bucket: nextBucket,
        actionStatus: nextActionStatus,
        appliedAt,
        followUpStatus:
          dto.followUpStatus ??
          existing.followUpStatus ??
          (nextBucket === 'applied' ? 'none' : undefined),
        followUpDate:
          dto.followUpDate !== undefined
            ? dto.followUpDate.trim() || undefined
            : existing.followUpDate,
        followUpNotes:
          dto.followUpNotes !== undefined
            ? dto.followUpNotes
            : existing.followUpNotes,
        resumeSnapshotMarkdown:
          existing.resumeSnapshotMarkdown || linkedPacket?.tailoredMarkdown,
        score: {
          ...existing.score,
          filterReasons: nextFilterReasons,
        },
      },
      workspaceKey
    );

    if (linkedPacket) {
      const packetStatus =
        nextBucket === 'applied'
          ? updated.followUpStatus === 'interviewing'
            ? 'interview'
            : updated.followUpStatus === 'follow_up_due'
              ? 'follow_up_due'
              : 'applied'
          : linkedPacket.status;
      this.storage.saveApplication(
        {
          ...linkedPacket,
          status: packetStatus,
          statusUpdatedAt: now,
          appliedAt: updated.appliedAt,
          followUpDate: updated.followUpDate,
          followUpNotes: updated.followUpNotes,
        },
        workspaceKey
      );
    }

    return updated;
  }

  markNotificationsRead(
    ids?: string[],
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): RadarNotification[] {
    const current = this.storage.getRadarNotifications(workspaceKey);
    const idSet = ids && ids.length > 0 ? new Set(ids) : null;
    const next = current.map((n) =>
      !idSet || idSet.has(n.id) ? { ...n, read: true } : n
    );
    return this.storage.saveRadarNotifications(next, workspaceKey);
  }

  async createDigest(
    headers: Record<string, string | string[] | undefined>,
    body?: {
      jobs?: RadarJobRecord[];
      notifications?: RadarNotification[];
      profile?: CandidateProfile;
    }
  ): Promise<{
    digest: RadarDigestResponse;
    cookies: CookieMutation[];
  }> {
    const session = this.authService.resolveSession(headers);
    const workspaceKey = session.workspaceKey;
    const brand = resolveBrandConfig(process.env);
    const profile = body?.profile ?? this.storage.getProfile(workspaceKey);
    const jobs =
      body?.jobs && body.jobs.length > 0
        ? body.jobs
        : this.storage.getRadarJobs(workspaceKey);
    const notifications =
      body?.notifications && body.notifications.length > 0
        ? body.notifications
        : this.storage.getRadarNotifications(workspaceKey);

    const { subject, body: emailBody, count } = buildHighMatchDigestEmail(
      notifications,
      jobs,
      brand.productName
    );

    const to = session.auth.user?.email || profile?.email || undefined;
    const gmailComposeUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
      to || ''
    )}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(emailBody)}`;

    if (session.auth.gmailConnected) {
      try {
        const draftRes = await this.gmailService.createDraft(
          { to, subject, body: emailBody },
          headers
        );
        return {
          digest: {
            createdInGmail: true,
            to,
            subject,
            body: emailBody,
            gmailDraftUrl: draftRes.gmailDraftUrl,
            gmailComposeUrl,
            count,
          },
          cookies: draftRes.cookies,
        };
      } catch {
        // fall back cleanly to compose URL
      }
    }

    return {
      digest: {
        createdInGmail: false,
        to,
        subject,
        body: emailBody,
        gmailComposeUrl,
        count,
      },
      cookies: [],
    };
  }
}
