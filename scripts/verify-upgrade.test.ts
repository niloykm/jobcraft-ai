import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  buildDeterministicPortalAnswer,
  buildFollowUpEmailDraft,
  buildGroundingProofAndDiff,
  buildInterviewPrepKit,
  buildTransparentMatchBreakdown,
  buildJobSearchQuery,
  canonicalizeJobUrl,
  createEntitlementService,
  deduplicateRadarCandidates,
  deduplicateRadarJobRecords,
  DEFAULT_RADAR_PREFERENCES,
  detectEmploymentType,
  detectRequiredYearsExperience,
  detectRoleFamilies,
  detectSeniorityLevel,
  EMPTY_RADAR_CLIENT_FILTERS,
  evaluateRadarFilters,
  extractSalaryInfo,
  GoogleJobsSearchAdapter,
  isBlockedHostnameOrIp,
  isJobRemoteBangladeshCompatible,
  isSafeExternalUrl,
  LinkedInJobsSearchAdapter,
  listJobSearchProviderStatus,
  matchesLocationTag,
  normalizePacketStatus,
  normalizeRadarPreferences,
  registerBillingAdapter,
  resetBillingAdapter,
  resetPaywallHook,
  resolveModelRoutingConfig,
  resolveQuotaConfig,
  sanitizeResumeMarkdown,
  type CandidateProfile,
  type ParsedJobPost,
  type RadarJobRecord,
  type UsageEvent,
} from '@jobcraft/shared';
import {
  answerApplicationPortalQuestion,
  generateApplicationPacket,
} from '../apps/web/src/lib/server/applications';
import { checkEntitlement } from '../apps/web/src/lib/server/entitlements';
import {
  fetchUrlMetadata,
  MAX_URL_REDIRECT_HOPS,
  type DnsLookupFn,
} from '../apps/web/src/lib/server/jobs';
import { JobsService } from '../apps/api/src/jobs/jobs.service';
import { StorageService } from '../apps/api/src/storage/storage.service';
import {
  computeCandidateScoreCacheKey,
  computeProfileScoreHash,
  MAX_NEW_AI_SCORES_PER_SCAN,
} from '../apps/web/src/lib/server/radar';
import {
  getStoredRadarJobById,
  getWorkspaceUsageSummary,
  resetWorkspaceRepository,
  saveStoredJob,
  saveStoredProfile,
  upsertStoredRadarJob,
} from '../apps/web/src/lib/server/store';
import { PATCH as patchApplicationRoute } from '../apps/web/src/app/api/applications/[id]/route';
import { POST as generatePacketRoute } from '../apps/web/src/app/api/applications/generate/route';
import { POST as answerPortalQuestionRoute } from '../apps/web/src/app/api/applications/[id]/answer-question/route';
import { GET as getRadarProvidersRoute } from '../apps/web/src/app/api/radar/providers/route';
import { PATCH as patchRadarJobRoute } from '../apps/web/src/app/api/radar/jobs/[id]/route';

async function withIsolatedStore(
  envOverrides: Record<string, string | undefined>,
  fn: (dir: string) => Promise<void>
): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'jobcraft-upgrade-'));
  const storePath = join(dir, 'store.json');
  const snapshot = new Map<string, string | undefined>();
  const keys = [
    'STORE_FILE_PATH',
    'API_STORE_FILE_PATH',
    'GEMINI_API_KEY',
    'GEMINI_EXTRACTION_MODEL',
    'GEMINI_RADAR_MODEL',
    'GEMINI_GENERATION_MODEL',
    'GEMINI_QUESTION_MODEL',
    'ENTITLEMENT_MODE',
    'ENTITLEMENT_FREE_PACKET_LIMIT',
    'ENTITLEMENT_FREE_RADAR_LIMIT',
    'AUTH_SESSION_SECRET',
    'JOBCRAFT_DISABLE_DOTENV',
    ...Object.keys(envOverrides),
  ];

  for (const key of keys) {
    snapshot.set(key, process.env[key]);
    delete process.env[key];
  }

  process.env.JOBCRAFT_DISABLE_DOTENV = '1';
  process.env.STORE_FILE_PATH = storePath;
  process.env.API_STORE_FILE_PATH = storePath;
  process.env.AUTH_SESSION_SECRET = 'test-session-secret-0123456789abcdef';
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value !== undefined) {
      process.env[key] = value;
    }
  }

  resetWorkspaceRepository();
  resetBillingAdapter();
  resetPaywallHook();

  try {
    await fn(dir);
  } finally {
    resetWorkspaceRepository();
    resetBillingAdapter();
    resetPaywallHook();
    for (const [key, prev] of snapshot.entries()) {
      if (prev === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev;
      }
    }
    rmSync(dir, { recursive: true, force: true });
  }
}

function createSampleProfile(): CandidateProfile {
  const now = new Date().toISOString();
  return {
    id: 'cand-test-1',
    fullName: 'Niloy Kumar Mohonta',
    email: 'niloy@example.com',
    location: 'Dhaka, Bangladesh',
    githubUsername: 'niloydiu',
    githubUrl: 'https://github.com/niloydiu',
    links: ['https://github.com/niloydiu'],
    summary:
      'Full-stack TypeScript engineer building reliable Next.js and NestJS web platforms backed by PostgreSQL.',
    skills: [
      'TypeScript',
      'Next.js',
      'React',
      'NestJS',
      'PostgreSQL',
      'Prisma',
      'Docker',
    ],
    experiences: [
      {
        id: 'exp-1',
        role: 'Full-Stack Software Engineer',
        company: 'Northbridge Systems',
        period: '2023 – Present',
        location: 'Remote',
        bullets: [
          'Architected multi-tenant Next.js and NestJS APIs with strict DTO validation and PostgreSQL transactions.',
          'Reduced API p95 latency by 34% using indexed Prisma queries and connection pooling.',
        ],
      },
    ],
    projects: [
      {
        id: 'proj-1',
        name: 'jobcraft-ai',
        source: 'github',
        url: 'https://github.com/niloydiu/jobcraft-ai',
        description: 'ATS intake, candidate grounding, and packet automation studio.',
        highlights: [
          'Built Next.js App Router workflow and NestJS REST API with strict schema validation.',
        ],
        technologies: ['TypeScript', 'Next.js', 'NestJS', 'Tailwind CSS'],
      },
    ],
    education: [
      {
        id: 'edu-1',
        degree: 'B.Sc. in Computer Science and Engineering',
        institution: 'Daffodil International University',
        period: '2022 – Ongoing',
        details: 'Expected graduation 2026',
      },
    ],
    updatedAt: now,
  };
}

function createSampleJob(): ParsedJobPost {
  return {
    id: 'job-test-1',
    createdAt: new Date().toISOString(),
    platform: 'pasted',
    urlStatus: 'not_provided',
    title: 'Senior Full-Stack Engineer',
    company: 'Acme Cloud',
    location: 'Remote',
    workMode: 'remote',
    requiredSkills: ['TypeScript', 'Next.js', 'NestJS', 'PostgreSQL', 'Kubernetes'],
    niceToHaveSkills: ['Docker', 'Terraform'],
    responsibilities: [
      'Design scalable Next.js and NestJS product features backed by PostgreSQL.',
      'Maintain strict API validation and automated end-to-end test reliability.',
    ],
    rawText:
      'Senior Full-Stack Engineer at Acme Cloud (Remote). Required: TypeScript, Next.js, NestJS, PostgreSQL, Kubernetes. Nice to have: Docker, Terraform.',
    extractionMode: 'deterministic',
  };
}

test('resolveModelRoutingConfig defaults to Gemini 4 Hydrogen and Neon tiers with env overrides', () => {
  const defaults = resolveModelRoutingConfig({});
  assert.equal(defaults.extractionModel, 'gemini-4-hydrogen');
  assert.equal(defaults.radarModel, 'gemini-4-hydrogen');
  assert.equal(defaults.generationModel, 'gemini-4-neon');
  assert.equal(defaults.questionModel, 'gemini-4-hydrogen');

  const custom = resolveModelRoutingConfig({
    GEMINI_EXTRACTION_MODEL: 'gemini-custom-fast',
    GEMINI_RADAR_MODEL: 'gemini-custom-radar',
    GEMINI_GENERATION_MODEL: 'gemini-custom-deep',
    GEMINI_QUESTION_MODEL: 'gemini-custom-qa',
  });
  assert.equal(custom.extractionModel, 'gemini-custom-fast');
  assert.equal(custom.radarModel, 'gemini-custom-radar');
  assert.equal(custom.generationModel, 'gemini-custom-deep');
  assert.equal(custom.questionModel, 'gemini-custom-qa');
});

test('sanitizeResumeMarkdown strips placeholder company suffixes, empty headings, and normalizes ongoing education wording', () => {
  const raw = [
    '# Niloy Kumar Mohonta',
    '',
    '## ',
    '',
    '## Experience',
    '### Backend Developer — Company Name',
    '- Built NestJS validation pipelines — Company',
    '',
    '## Education',
    '- **B.Sc. in Computer Science**, DIU (2022 – )',
    '- **M.Sc. Research** (2025 – Ongoing)',
  ].join('\n');

  const cleaned = sanitizeResumeMarkdown(raw);
  assert.ok(!cleaned.includes('— Company'));
  assert.ok(!cleaned.includes('— Company Name'));
  assert.ok(!/^##\s*$/m.test(cleaned));
  assert.ok(cleaned.includes('(2022 – Ongoing)'));
  assert.ok(cleaned.includes('(2025 – Ongoing)'));
});

test('grounding proof, bulletGrounding, 5-question interview prep, and 5-day follow-up draft work cleanly', () => {
  const profile = createSampleProfile();
  const job = createSampleJob();
  const ats = {
    fitScore: 80,
    atsReadinessScore: 84,
    matchedSkills: ['TypeScript', 'Next.js', 'NestJS', 'PostgreSQL', 'Docker'],
    adjacentSkills: ['Cloud Deployment'],
    missingRequiredSkills: ['Kubernetes'],
    missingNiceToHaveSkills: ['Terraform'],
    formattingNotes: [],
  };

  const { groundingProof, diffSummary, bulletGrounding } = buildGroundingProofAndDiff({
    profile,
    job,
    ats,
    rankedProjects: profile.projects,
    rankedSkills: profile.skills,
    tailoredSummary: profile.summary,
  });

  assert.ok(groundingProof.length >= 4);
  assert.ok(bulletGrounding.length >= 2);
  assert.ok(bulletGrounding.every((ref) => Boolean(ref.sourceId && ref.sourceLabel)));
  assert.ok(diffSummary.excludedMissingSkills.includes('Kubernetes'));

  const interviewPrep = buildInterviewPrepKit({
    profile,
    jobTitle: job.title,
    company: job.company,
    workMode: job.workMode,
    ats,
    rankedProjects: profile.projects,
    responsibilities: job.responsibilities,
  });
  assert.equal(interviewPrep.likelyQuestions.length, 5);

  const followUp = buildFollowUpEmailDraft({
    packet: {
      jobTitle: job.title,
      company: job.company,
      ats,
    },
    profile,
    daysFromNow: 5,
  });
  assert.match(followUp.suggestedDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(followUp.subject.includes(job.title));
  assert.ok(followUp.body.includes(job.company));
  assert.ok(followUp.body.includes(profile.fullName));
});

test('EntitlementService enforces free limits, honors paid plans, and invokes BillingAdapter hooks', async () => {
  resetBillingAdapter();
  resetPaywallHook();

  const recorded: UsageEvent[] = [];
  const quotas = resolveQuotaConfig({
    ENTITLEMENT_FREE_PACKET_LIMIT: '2',
    ENTITLEMENT_FREE_RADAR_LIMIT: '1',
  });
  assert.equal(quotas.freePacketLimit, 2);
  assert.equal(quotas.freeRadarScanLimit, 1);

  const service = createEntitlementService({
    quotas,
    onRecordUsage: (event) => {
      recorded.push(event);
    },
  });

  const deniedFree = await service.checkAllowance({
    feature: 'packet_generate',
    mode: 'auth_required',
    user: { userId: 'u1', plan: 'free' },
    currentPacketCount: 2,
    upgradeUrl: 'https://billing.example.com/upgrade',
  });
  assert.equal(deniedFree.allowed, false);
  assert.equal(deniedFree.code, 'ENTITLEMENT_REQUIRED');
  assert.equal(deniedFree.remainingQuota, 0);

  const allowedPro = await service.checkAllowance({
    feature: 'packet_generate',
    mode: 'auth_required',
    user: { userId: 'u1', plan: 'pro' },
    currentPacketCount: 5,
  });
  assert.equal(allowedPro.allowed, true);

  await service.recordUsage({
    feature: 'portal_qa',
    workspaceKey: 'email:user@example.com',
    userId: 'u1',
  });
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0]?.units, 1);

  let customAdapterCalled = false;
  registerBillingAdapter({
    checkAllowance(ctx) {
      customAdapterCalled = true;
      return {
        allowed: false,
        feature: ctx.feature,
        code: 'ENTITLEMENT_REQUIRED',
        reason: 'Custom Stripe adapter pause',
      };
    },
  });

  const customDecision = await service.checkAllowance({
    feature: 'radar_scan',
    mode: 'open',
    user: { userId: 'u1' },
  });
  assert.equal(customAdapterCalled, true);
  assert.equal(customDecision.allowed, false);
  assert.equal(customDecision.reason, 'Custom Stripe adapter pause');
  resetBillingAdapter();
});

test('portal screening question solver grounds answers, updates packet checklist, and enforces quota via route', async () => {
  await withIsolatedStore(
    {
      ENTITLEMENT_MODE: 'header_gate',
      ENTITLEMENT_FREE_PACKET_LIMIT: '1',
    },
    async () => {
      const tenantWorkspaceKey = 'tenant:default:buyer-user-1';
      const profile = saveStoredProfile(createSampleProfile(), tenantWorkspaceKey);
      const job = saveStoredJob(createSampleJob(), tenantWorkspaceKey);

      const packet = await generateApplicationPacket(
        { jobId: job.id, profile },
        tenantWorkspaceKey,
        { skipAi: true }
      );
      assert.ok((packet.bulletGrounding ?? []).length >= 2);
      assert.ok((packet.interviewPrep?.likelyQuestions.length ?? 0) === 5);

      // Deterministic portal answer check
      const deterministic = buildDeterministicPortalAnswer({
        question: 'Describe your production experience with NestJS and Next.js.',
        profile,
        packet,
        tone: 'concise',
      });
      assert.ok(deterministic.evidenceUsed.length > 0);
      assert.ok(deterministic.answer.length > 20);
      assert.ok(!/\bKubernetes\b/i.test(deterministic.answer));

      // Persisted portal Q&A helper check
      const answered = await answerApplicationPortalQuestion(
        packet.id,
        {
          question: 'How have you improved API reliability with PostgreSQL and Prisma?',
          tone: 'detailed',
        },
        tenantWorkspaceKey
      );
      assert.equal(answered.mode, 'grounded');
      assert.ok(answered.wordCount > 10);
      assert.ok(answered.evidenceUsed.length > 0);
      assert.ok(
        answered.packet?.promptChecklist.some((item) =>
          item.prompt.includes('PostgreSQL')
        )
      );

      // Route handler test for POST /api/applications/:id/answer-question
      const qaReq = new Request(
        `http://localhost:3000/api/applications/${packet.id}/answer-question`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-tenant-user-id': 'buyer-user-1',
            'x-entitlement-plan': 'free',
          },
          body: JSON.stringify({
            question: 'Why are you interested in Acme Cloud?',
            tone: 'concise',
          }),
        }
      );
      const qaRes = await answerPortalQuestionRoute(qaReq, {
        params: Promise.resolve({ id: packet.id }),
      });
      assert.equal(qaRes.status, 200);
      const qaBody = (await qaRes.json()) as {
        answer: string;
        evidenceUsed: unknown[];
      };
      assert.ok(qaBody.answer.length > 20);
      assert.ok(Array.isArray(qaBody.evidenceUsed) && qaBody.evidenceUsed.length > 0);

      // Usage recorded cleanly
      const usage = getWorkspaceUsageSummary(tenantWorkspaceKey);
      assert.ok((usage.countsByFeature.portal_qa ?? 0) >= 1);

      // Entitlement check returns 402 once free packet count === limit (1)
      const genReq = new Request(
        'http://localhost:3000/api/applications/generate',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-tenant-user-id': 'buyer-user-1',
            'x-entitlement-plan': 'free',
          },
          body: JSON.stringify({ jobId: job.id }),
        }
      );
      const decision = await checkEntitlement(genReq, 'packet_generate', {
        currentPacketCount: 1,
      });
      assert.equal(decision.allowed, false);
      assert.equal(decision.code, 'ENTITLEMENT_REQUIRED');

      const genRes = await generatePacketRoute(genReq);
      assert.equal(genRes.status, 402);
    }
  );
});

test('Radar preferences clamp auto-draft cap <= 5 and score cache keys invalidate when profile skills change', () => {
  const normalized = normalizeRadarPreferences({ maxAutoDraftsPerScan: 25 });
  assert.equal(MAX_NEW_AI_SCORES_PER_SCAN, 5);
  assert.equal(normalized.maxAutoDraftsPerScan, 5);

  const profileA = createSampleProfile();
  const profileB: CandidateProfile = {
    ...profileA,
    skills: [...profileA.skills, 'Kubernetes'],
  };
  const prefs = { ...DEFAULT_RADAR_PREFERENCES };

  const hashA = computeProfileScoreHash(profileA, prefs);
  const hashB = computeProfileScoreHash(profileB, prefs);
  assert.notEqual(hashA, hashB);

  const candidate = {
    fingerprint: 'fp-1',
    source: 'remotive' as const,
    sourceLabel: 'Remotive',
    title: 'Senior Full-Stack Engineer',
    company: 'Acme Cloud',
    location: 'Remote',
    workMode: 'remote' as const,
    rawText: 'Build TypeScript, Next.js, NestJS services.',
    requiredSkills: ['TypeScript', 'Next.js'],
    niceToHaveSkills: [],
    responsibilities: [],
  };

  const keyA1 = computeCandidateScoreCacheKey(candidate, hashA);
  const keyA2 = computeCandidateScoreCacheKey(candidate, hashA);
  const keyB1 = computeCandidateScoreCacheKey(candidate, hashB);
  assert.equal(keyA1, keyA2);
  assert.notEqual(keyA1, keyB1);

  const prefsWithLoc = normalizeRadarPreferences({
    ...DEFAULT_RADAR_PREFERENCES,
    locations: ['Bangladesh', 'Worldwide / Remote'],
    employmentTypes: ['full_time', 'contract'],
    seniorityLevels: ['mid', 'senior'],
    roleFamilies: ['full_stack'],
    techStacks: ['Next.js', 'NestJS'],
    excludedCompanies: ['Acme Staffing'],
    savedPresets: [
      {
        id: 'p1',
        name: 'Remote Next.js/NestJS',
        workModes: ['remote'],
        employmentTypes: ['full_time', 'contract'],
        locations: ['Worldwide / Remote'],
        roleFamilies: ['full_stack'],
        techStacks: ['Next.js', 'NestJS'],
        seniorityLevels: ['mid', 'senior'],
        excludedKeywords: [],
        excludedCompanies: [],
        minSalaryUsd: 60000,
        remoteBangladeshOnly: true,
        createdAt: new Date().toISOString(),
      },
    ],
  });
  assert.equal(prefsWithLoc.savedPresets.length, 1);
  assert.deepEqual(prefsWithLoc.locations, ['Bangladesh', 'Worldwide / Remote']);
  assert.deepEqual(prefsWithLoc.employmentTypes, ['full_time', 'contract']);
  assert.notEqual(computeProfileScoreHash(profileA, prefsWithLoc), hashA);
});

test('metadata detectors and multi-select evaluateRadarFilters handle OR-within, AND-across, and negative exclusions', () => {
  const dhakaHybridRaw =
    'Senior Full-Stack Engineer (Hybrid Contract) at Dhaka Tech Studio. Location: Dhaka, Bangladesh. 5+ years of production software engineering experience with TypeScript, Next.js, NestJS, PostgreSQL, and Docker. Compensation: $65,000 - $85,000/yr.';
  assert.equal(detectEmploymentType('Senior Full-Stack Engineer', dhakaHybridRaw), 'contract');
  assert.equal(detectSeniorityLevel('Senior Full-Stack Engineer', dhakaHybridRaw), 'senior');
  assert.equal(detectRequiredYearsExperience(dhakaHybridRaw), 5);
  assert.ok(detectRoleFamilies('Senior Full-Stack Engineer', dhakaHybridRaw, ['Next.js', 'NestJS']).includes('full_stack'));
  const sal = extractSalaryInfo(dhakaHybridRaw);
  assert.equal(sal.minSalaryUsd, 65000);
  assert.equal(isJobRemoteBangladeshCompatible('Dhaka, Bangladesh', 'hybrid', dhakaHybridRaw), true);

  const bdJob = {
    title: 'Senior Full-Stack Engineer',
    company: 'Dhaka Tech Studio',
    location: 'Dhaka, Bangladesh',
    workMode: 'hybrid' as const,
    rawText: dhakaHybridRaw,
    requiredSkills: ['TypeScript', 'Next.js', 'NestJS', 'PostgreSQL'],
    niceToHaveSkills: ['Docker'],
  };

  const remoteWorldwideJob = {
    title: 'Mid Full-Stack Developer',
    company: 'OrbitStack Labs',
    location: 'Remote (Worldwide)',
    workMode: 'remote' as const,
    rawText:
      'Full-time remote role worldwide (APAC / UTC+0 to UTC+8 overlap welcome). Build React, Next.js, Node.js, and TypeScript applications. Compensation: $80k - $105k.',
    requiredSkills: ['React', 'Next.js', 'Node.js', 'TypeScript'],
    niceToHaveSkills: [],
  };

  const usOnlyWordpressJob = {
    title: 'Junior WordPress Engineer',
    company: 'Legacy Staffing Agency',
    location: 'Remote (US Only)',
    workMode: 'remote' as const,
    rawText:
      'US only full-time WordPress and PHP developer role. Must be located in the United States. $45,000/yr.',
    requiredSkills: ['PHP'],
    niceToHaveSkills: [],
  };

  assert.equal(matchesLocationTag(bdJob, 'Dhaka'), true);
  assert.equal(matchesLocationTag(bdJob, 'Bangladesh'), true);
  assert.equal(matchesLocationTag(remoteWorldwideJob, 'Worldwide / Remote'), true);
  assert.equal(isJobRemoteBangladeshCompatible(remoteWorldwideJob.location, remoteWorldwideJob.workMode, remoteWorldwideJob.rawText), true);
  assert.equal(isJobRemoteBangladeshCompatible(usOnlyWordpressJob.location, usOnlyWordpressJob.workMode, usOnlyWordpressJob.rawText), false);

  // Multi-select OR within WorkMode + EmploymentType + Locations + Stacks
  const multiFilter = {
    ...EMPTY_RADAR_CLIENT_FILTERS,
    workModes: ['remote' as const, 'hybrid' as const],
    employmentTypes: ['full_time' as const, 'contract' as const],
    locations: ['Bangladesh', 'Worldwide / Remote'],
    techStacks: ['Next.js', 'Docker'],
    excludedKeywords: ['WordPress'],
    excludedCompanies: ['Legacy Staffing'],
    minSalaryUsd: 60000,
    remoteBangladeshOnly: true,
  };

  const bdEval = evaluateRadarFilters(bdJob, multiFilter, { mode: 'live' });
  assert.equal(bdEval.passed, true);
  assert.ok(bdEval.matchedFilters.length >= 4);

  const wwEval = evaluateRadarFilters(remoteWorldwideJob, multiFilter, { mode: 'live' });
  assert.equal(wwEval.passed, true);

  const usEval = evaluateRadarFilters(usOnlyWordpressJob, multiFilter, { mode: 'live' });
  assert.equal(usEval.passed, false);
  assert.ok(usEval.excludedKeywordHits.includes('WordPress'));
  assert.ok(usEval.excludedCompanyHits.includes('Legacy Staffing'));
});

test('buildTransparentMatchBreakdown and 5-stage PacketStatus interview sync stay strictly grounded', async () => {
  assert.equal(normalizePacketStatus('interview'), 'interview');
  assert.equal(normalizePacketStatus('interviewing'), 'interview');
  assert.equal(normalizePacketStatus('ready'), 'draft_ready');

  const profile = createSampleProfile();
  const job = createSampleJob();
  const breakdown = buildTransparentMatchBreakdown({
    profile,
    jobTitle: job.title,
    company: job.company,
    location: job.location,
    workMode: job.workMode,
    requiredYearsExperience: 6,
    rawText: `${job.rawText} Requires 6+ years of production software engineering experience.`,
    ats: {
      fitScore: 81,
      atsReadinessScore: 84,
      matchedSkills: ['TypeScript', 'Next.js', 'NestJS', 'PostgreSQL', 'Docker'],
      adjacentSkills: ['AWS'],
      missingRequiredSkills: ['Kubernetes'],
      missingNiceToHaveSkills: ['Terraform'],
      formattingNotes: [],
    },
  });

  assert.equal(breakdown.fitTier, 'strong');
  assert.equal(breakdown.fitLabel, 'Strong Fit');
  assert.ok(breakdown.whyItFits.some((line) => line.includes('TypeScript')));
  assert.ok(breakdown.whatsMissing.some((line) => line.includes('Kubernetes')));
  assert.ok(breakdown.experienceGapNote?.includes('6+ years'));
  assert.ok(breakdown.evidenceHighlights.some((h) => h.label.includes('jobcraft-ai')));

  await withIsolatedStore({ ENTITLEMENT_MODE: 'open' }, async () => {
    const workspaceKey = 'default';
    saveStoredProfile(profile, workspaceKey);
    saveStoredJob(job, workspaceKey);

    const packet = await generateApplicationPacket(
      { jobId: job.id, profile },
      workspaceKey,
      { skipAi: true }
    );

    const radarJob: RadarJobRecord = {
      id: 'radar-int-1',
      fingerprint: 'queued:int-1',
      source: 'queued_jd',
      sourceLabel: 'Queued JD',
      title: job.title,
      company: job.company,
      location: job.location,
      workMode: job.workMode,
      discoveredAt: new Date().toISOString(),
      scannedAt: new Date().toISOString(),
      rawText: job.rawText,
      requiredSkills: job.requiredSkills,
      niceToHaveSkills: job.niceToHaveSkills,
      responsibilities: job.responsibilities,
      bucket: 'eligible',
      actionStatus: 'portal_action_ready',
      packetId: packet.id,
      score: {
        eligibilityScore: 81,
        atsReadinessScore: 84,
        scoringMode: 'deterministic',
        matchedSkills: ['TypeScript', 'Next.js'],
        adjacentSkills: [],
        missingRequiredSkills: ['Kubernetes'],
        missingNiceToHaveSkills: [],
        matchedKeywords: ['Full-Stack'],
        excludedHits: [],
        workModeMatched: true,
        matchReasons: [],
        filterReasons: [],
      },
    };
    upsertStoredRadarJob(radarJob, workspaceKey);

    const patchReq = new Request(`http://localhost:3000/api/applications/${packet.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'interview',
        followUpDate: '2026-12-10',
        followUpNotes: 'Technical panel scheduled',
        promptChecklist: [
          { prompt: 'Why Acme Cloud?', answer: 'Aligned with Next.js & NestJS stack.' },
        ],
      }),
    });
    const res = await patchApplicationRoute(patchReq, {
      params: Promise.resolve({ id: packet.id }),
    });
    assert.equal(res.status, 200);
    const updatedPacket = (await res.json()) as {
      status: string;
      promptChecklist: Array<{ prompt: string }>;
    };
    assert.equal(updatedPacket.status, 'interview');
    assert.equal(updatedPacket.promptChecklist.length, 1);

    const syncedRadar = getStoredRadarJobById('radar-int-1', workspaceKey);
    assert.equal(syncedRadar?.bucket, 'applied');
    assert.equal(syncedRadar?.followUpStatus, 'interviewing');
    assert.equal(syncedRadar?.followUpDate, '2026-12-10');
  });
});

test('Google & LinkedIn search adapters handle unconfigured, live normalization, rate limits, SSRF, and dedupe', async () => {
  const googleAdapter = new GoogleJobsSearchAdapter();
  const linkedInAdapter = new LinkedInJobsSearchAdapter();
  const prefs = normalizeRadarPreferences({
    ...DEFAULT_RADAR_PREFERENCES,
    techStacks: ['Next.js', 'TypeScript'],
    locations: ['Remote'],
    workModes: ['remote'],
    postedWithinDays: 7,
  });
  const query = buildJobSearchQuery(prefs);

  // Unconfigured returns clean unconfigured status with zero fabricated jobs
  const gUnconf = await googleAdapter.search(query, prefs, {
    env: {},
    userAgent: 'jobcraft-test',
  });
  assert.equal(gUnconf[0]?.status, 'unconfigured');
  assert.equal(gUnconf[0]?.jobs.length, 0);

  const lUnconf = await linkedInAdapter.search(query, prefs, {
    env: {},
    userAgent: 'jobcraft-test',
  });
  assert.equal(lUnconf[0]?.status, 'unconfigured');
  assert.equal(lUnconf[0]?.jobs.length, 0);

  // SerpApi live normalization
  const serpFetch = (async () =>
    new Response(
      JSON.stringify({
        jobs_results: [
          {
            job_id: 'serp-101',
            title: 'Senior Full-Stack Engineer (Next.js / NestJS)',
            company_name: 'CloudScale Corp',
            location: 'Remote',
            description:
              'Full-time remote engineer using TypeScript, Next.js, NestJS, and PostgreSQL. Apply at careers@cloudscale.dev',
            detected_extensions: {
              posted_at: '2 days ago',
              schedule_type: 'Full-time',
              work_from_home: true,
            },
            apply_options: [
              {
                link: 'https://cloudscale.dev/careers/fullstack?utm_source=google_jobs',
              },
            ],
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as unknown as typeof fetch;

  const gSerp = await googleAdapter.search(query, prefs, {
    env: { SERPAPI_API_KEY: 'test-serp-key' },
    userAgent: 'jobcraft-test',
    fetchImpl: serpFetch,
  });
  assert.equal(gSerp[0]?.status, 'ok');
  assert.equal(gSerp[0]?.jobs.length, 1);
  assert.equal(gSerp[0]?.jobs[0]?.source, 'google_jobs');
  assert.equal(gSerp[0]?.jobs[0]?.workMode, 'remote');
  assert.equal(gSerp[0]?.jobs[0]?.applicationEmail, 'careers@cloudscale.dev');

  // HTTP 429 maps cleanly to rate_limited
  const rateLimitFetch = (async () =>
    new Response('Too Many Requests', { status: 429 })) as unknown as typeof fetch;
  const gRate = await googleAdapter.search(query, prefs, {
    env: { JSEARCH_API_KEY: 'test-jsearch-key' },
    userAgent: 'jobcraft-test',
    fetchImpl: rateLimitFetch,
  });
  assert.equal(gRate[0]?.status, 'rate_limited');
  assert.equal(gRate[0]?.jobs.length, 0);

  // SSRF protection on custom proxy URLs
  const gSsrf = await googleAdapter.search(query, prefs, {
    env: {
      GOOGLE_JOBS_PROVIDER: 'custom',
      GOOGLE_JOBS_API_URL: 'http://127.0.0.1:8080/internal',
    },
    userAgent: 'jobcraft-test',
  });
  assert.equal(gSsrf[0]?.status, 'error');

  const lSsrf = await linkedInAdapter.search(query, prefs, {
    env: {
      LINKEDIN_JOBS_PROVIDER: 'custom',
      LINKEDIN_JOBS_API_URL: 'http://localhost:4000/private',
    },
    userAgent: 'jobcraft-test',
  });
  assert.equal(lSsrf[0]?.status, 'error');

  // JSearch LinkedIn filtering + custom endpoint normalization
  const jsearchFetch = (async () =>
    new Response(
      JSON.stringify({
        data: [
          {
            job_id: 'li-999',
            job_title: 'Staff TypeScript Engineer',
            employer_name: 'CloudScale Corp',
            job_city: 'Remote',
            job_is_remote: true,
            job_publisher: 'LinkedIn',
            job_description:
              'Remote contract building Next.js, TypeScript, and Docker systems.',
            job_apply_link:
              'https://www.linkedin.com/jobs/view/4029182736/?trk=public_jobs_apply',
            job_posted_at_datetime_utc: new Date().toISOString(),
          },
          {
            job_id: 'other-1',
            job_title: 'Other Board Role',
            employer_name: 'OtherCo',
            job_publisher: 'Indeed',
            job_description: 'React role.',
            job_apply_link: 'https://indeed.com/viewjob?jk=123',
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as unknown as typeof fetch;

  const lJsearch = await linkedInAdapter.search(query, prefs, {
    env: { LINKEDIN_JOBS_PROVIDER: 'jsearch', JSEARCH_API_KEY: 'test-js-key' },
    userAgent: 'jobcraft-test',
    fetchImpl: jsearchFetch,
  });
  assert.equal(lJsearch[0]?.status, 'ok');
  assert.equal(lJsearch[0]?.jobs.length, 1);
  assert.equal(lJsearch[0]?.jobs[0]?.source, 'linkedin_jobs');
  assert.equal(
    canonicalizeJobUrl(lJsearch[0]?.jobs[0]?.applicationLink),
    'https://www.linkedin.com/jobs/view/4029182736'
  );

  // Deduplication across canonical URL & (company, title)
  const firstCandidate = gSerp[0]!.jobs[0]!;
  const dupByUrl = {
    ...firstCandidate,
    fingerprint: 'remotive:dup-1',
    source: 'remotive' as const,
    sourceLabel: 'Remotive',
    applicationLink: 'https://cloudscale.dev/careers/fullstack/',
  };
  const deduped = deduplicateRadarCandidates([dupByUrl, firstCandidate]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0]?.source, 'google_jobs');

  // Provider status helper reports unconfigured when env is empty
  const providerList = listJobSearchProviderStatus({});
  const gInfo = providerList.find((p) => p.id === 'google_jobs');
  const lInfo = providerList.find((p) => p.id === 'linkedin_jobs');
  assert.equal(gInfo?.configured, false);
  assert.equal(lInfo?.configured, false);
});

test('postedWithinDays filter and PATCH /api/radar/jobs/:id saved bookmark persistence work cleanly', async () => {
  const recentIso = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const staleIso = new Date(Date.now() - 21 * 86_400_000).toISOString();

  const recentEval = evaluateRadarFilters(
    {
      title: 'Full-Stack Next.js Engineer',
      company: 'Acme Cloud',
      location: 'Remote',
      workMode: 'remote',
      rawText: 'TypeScript Next.js NestJS PostgreSQL',
      requiredSkills: ['TypeScript', 'Next.js'],
      niceToHaveSkills: [],
      publishedAt: recentIso,
    },
    { ...EMPTY_RADAR_CLIENT_FILTERS, postedWithinDays: 7 },
    { mode: 'live' }
  );
  assert.equal(recentEval.passed, true);

  const staleEval = evaluateRadarFilters(
    {
      title: 'Full-Stack Next.js Engineer',
      company: 'Acme Cloud',
      location: 'Remote',
      workMode: 'remote',
      rawText: 'TypeScript Next.js NestJS PostgreSQL',
      requiredSkills: ['TypeScript', 'Next.js'],
      niceToHaveSkills: [],
      publishedAt: staleIso,
    },
    { ...EMPTY_RADAR_CLIENT_FILTERS, postedWithinDays: 7 },
    { mode: 'live' }
  );
  assert.equal(staleEval.passed, false);

  await withIsolatedStore({ ENTITLEMENT_MODE: 'open' }, async () => {
    const workspaceKey = 'default';
    const jobRecord: RadarJobRecord = {
      id: 'radar-save-1',
      fingerprint: 'queued_jd:save-1',
      source: 'queued_jd',
      sourceLabel: 'Pasted JD',
      title: 'Next.js Engineer',
      company: 'OrbitStack',
      location: 'Remote',
      workMode: 'remote',
      discoveredAt: new Date().toISOString(),
      scannedAt: new Date().toISOString(),
      rawText: 'TypeScript Next.js',
      requiredSkills: ['TypeScript', 'Next.js'],
      niceToHaveSkills: [],
      responsibilities: [],
      bucket: 'eligible',
      actionStatus: 'new_match',
      score: {
        eligibilityScore: 84,
        atsReadinessScore: 86,
        scoringMode: 'deterministic',
        matchedSkills: ['TypeScript', 'Next.js'],
        adjacentSkills: [],
        missingRequiredSkills: [],
        missingNiceToHaveSkills: [],
        matchedKeywords: ['Next.js'],
        excludedHits: [],
        workModeMatched: true,
        matchReasons: [],
        filterReasons: [],
      },
    };
    upsertStoredRadarJob(jobRecord, workspaceKey);

    const saveReq = new Request(
      'http://localhost:3000/api/radar/jobs/radar-save-1',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ saved: true }),
      }
    );
    const saveRes = await patchRadarJobRoute(saveReq, {
      params: Promise.resolve({ id: 'radar-save-1' }),
    });
    assert.equal(saveRes.status, 200);
    const savedBody = (await saveRes.json()) as RadarJobRecord;
    assert.equal(savedBody.saved, true);
    assert.ok(savedBody.savedAt);

    const unsaveReq = new Request(
      'http://localhost:3000/api/radar/jobs/radar-save-1',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ saved: false }),
      }
    );
    const unsaveRes = await patchRadarJobRoute(unsaveReq, {
      params: Promise.resolve({ id: 'radar-save-1' }),
    });
    assert.equal(unsaveRes.status, 200);
    const unsavedBody = (await unsaveRes.json()) as RadarJobRecord;
    assert.equal(unsavedBody.saved, false);

    const providersRes = await getRadarProvidersRoute();
    assert.equal(providersRes.status, 200);
    const providersBody = (await providersRes.json()) as {
      providers: Array<{ id: string; configured: boolean }>;
    };
    assert.ok(providersBody.providers.some((p) => p.id === 'google_jobs'));
    assert.ok(providersBody.providers.some((p) => p.id === 'linkedin_jobs'));

    const dupRecords = deduplicateRadarJobRecords([
      {
        ...jobRecord,
        id: 'dup-intake-1',
        fingerprint: 'intake:dup-1',
        source: 'intake',
        sourceLabel: 'Job Intake',
        saved: true,
        savedAt: new Date().toISOString(),
      },
      {
        ...jobRecord,
        id: 'dup-queued-1',
        fingerprint: 'queued_jd:dup-1',
        source: 'queued_jd',
        sourceLabel: 'Pasted JD',
        packetId: 'pkt-123',
        saved: false,
      },
    ]);
    assert.equal(dupRecords.length, 1);
    assert.equal(dupRecords[0]?.id, 'dup-queued-1');
    assert.equal(dupRecords[0]?.packetId, 'pkt-123');
    assert.equal(dupRecords[0]?.saved, true);
  });
});

test('SSRF URL guard validates DNS resolution and every redirect hop without following unsafe targets', async () => {
  // 1. Direct IP / hostname & IPv4-mapped IPv6 checks
  assert.equal(isSafeExternalUrl('http://127.0.0.1:8080/admin').safe, false);
  assert.equal(isSafeExternalUrl('http://169.254.169.254/latest/meta-data/').safe, false);
  assert.equal(isSafeExternalUrl('http://[::ffff:127.0.0.1]/').safe, false);
  assert.equal(isSafeExternalUrl('http://[::ffff:169.254.169.254]/').safe, false);
  assert.equal(isSafeExternalUrl('http://[fe80::1]/').safe, false);
  assert.equal(isBlockedHostnameOrIp('192.168.1.10'), true);
  assert.equal(isBlockedHostnameOrIp('8.8.8.8'), false);

  const publicLookup: DnsLookupFn = async (hostname) => {
    if (hostname === 'rebind-evil.example') {
      return [{ address: '127.0.0.1', family: 4 }];
    }
    if (hostname === 'internal-hop.example') {
      return [{ address: '10.0.0.12', family: 4 }];
    }
    return [{ address: '93.184.216.34', family: 4 }];
  };

  // 2. Host resolving via DNS to loopback/private IP is blocked before any fetch call
  let fetchCount = 0;
  const blockedDnsOutcome = await fetchUrlMetadata(
    'https://rebind-evil.example/jobs/1',
    {
      lookupImpl: publicLookup,
      fetchImpl: (async () => {
        fetchCount += 1;
        return new Response('should never run', { status: 200 });
      }) as unknown as typeof fetch,
    }
  );
  assert.equal(blockedDnsOutcome.urlStatus, 'invalid_url');
  assert.equal(fetchCount, 0);

  // 3. Redirect from public URL -> 169.254.169.254 metadata endpoint is blocked before second fetch
  fetchCount = 0;
  const redirectToMetadata = await fetchUrlMetadata(
    'https://public-board.example/job/1',
    {
      lookupImpl: publicLookup,
      fetchImpl: (async () => {
        fetchCount += 1;
        return new Response(null, {
          status: 302,
          headers: { location: 'http://169.254.169.254/latest/meta-data/' },
        });
      }) as unknown as typeof fetch,
    }
  );
  assert.equal(redirectToMetadata.urlStatus, 'invalid_url');
  assert.equal(fetchCount, 1);

  // 4. Redirect from public URL -> hostname resolving to private RFC1918 IP is blocked before second fetch
  fetchCount = 0;
  const redirectToPrivateDns = await fetchUrlMetadata(
    'https://public-board.example/job/2',
    {
      lookupImpl: publicLookup,
      fetchImpl: (async () => {
        fetchCount += 1;
        return new Response(null, {
          status: 301,
          headers: { location: 'https://internal-hop.example/secret' },
        });
      }) as unknown as typeof fetch,
    }
  );
  assert.equal(redirectToPrivateDns.urlStatus, 'invalid_url');
  assert.equal(fetchCount, 1);

  // 5. Valid relative redirect to public page succeeds and returns extracted job copy
  const longJobHtml = `<!doctype html><html><head><title>Senior TypeScript Engineer — Acme</title></head><body><h1>Senior TypeScript Engineer</h1><p>Requirements: TypeScript, Next.js, NestJS, PostgreSQL, Docker. Build reliable multi-tenant APIs and modern React web applications with strong automated test coverage and clean observability.</p></body></html>`;
  const validRedirectCalls: string[] = [];
  const validOutcome = await fetchUrlMetadata(
    'https://public-board.example/old-path',
    {
      lookupImpl: publicLookup,
      fetchImpl: (async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        validRedirectCalls.push(url);
        if (validRedirectCalls.length === 1) {
          return new Response(null, {
            status: 302,
            headers: { location: '/jobs/senior-ts' },
          });
        }
        return new Response(longJobHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      }) as unknown as typeof fetch,
    }
  );
  assert.equal(validOutcome.urlStatus, 'ok');
  assert.deepEqual(validRedirectCalls, [
    'https://public-board.example/old-path',
    'https://public-board.example/jobs/senior-ts',
  ]);
  assert.ok(validOutcome.extractedText.includes('TypeScript'));

  // 6. Redirect loop exceeding MAX_URL_REDIRECT_HOPS is rejected cleanly
  let loopCalls = 0;
  const loopOutcome = await fetchUrlMetadata(
    'https://public-board.example/loop',
    {
      lookupImpl: publicLookup,
      fetchImpl: (async () => {
        loopCalls += 1;
        return new Response(null, {
          status: 302,
          headers: { location: `https://public-board.example/loop?n=${loopCalls}` },
        });
      }) as unknown as typeof fetch,
    }
  );
  assert.equal(loopOutcome.urlStatus, 'blocked');
  assert.equal(loopCalls, MAX_URL_REDIRECT_HOPS + 1);

  // 7. NestJS JobsService parity check for redirect SSRF rejection
  const dir = mkdtempSync(join(tmpdir(), 'jobcraft-api-ssrf-'));
  const prevApiStore = process.env.API_STORE_FILE_PATH;
  process.env.API_STORE_FILE_PATH = join(dir, 'api-store.json');
  try {
    const jobsService = new JobsService(new StorageService());
    let apiFetches = 0;
    const apiRedirectOutcome = await jobsService.fetchUrlMetadata(
      'https://public-board.example/api-hop',
      {
        lookupImpl: publicLookup,
        fetchImpl: (async () => {
          apiFetches += 1;
          return new Response(null, {
            status: 307,
            headers: { location: 'http://127.0.0.1:4000/internal' },
          });
        }) as unknown as typeof fetch,
      }
    );
    assert.equal(apiRedirectOutcome.urlStatus, 'invalid_url');
    assert.equal(apiFetches, 1);
  } finally {
    if (prevApiStore === undefined) {
      delete process.env.API_STORE_FILE_PATH;
    } else {
      process.env.API_STORE_FILE_PATH = prevApiStore;
    }
    rmSync(dir, { recursive: true, force: true });
  }
});
