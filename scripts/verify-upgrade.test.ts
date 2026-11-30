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
  createEntitlementService,
  DEFAULT_RADAR_PREFERENCES,
  detectEmploymentType,
  detectRequiredYearsExperience,
  detectRoleFamilies,
  detectSeniorityLevel,
  EMPTY_RADAR_CLIENT_FILTERS,
  evaluateRadarFilters,
  extractSalaryInfo,
  isJobRemoteBangladeshCompatible,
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
