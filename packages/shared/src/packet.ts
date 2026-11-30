import {
  isOngoingOrIncompleteEducation,
  isPlaceholderCompany,
  normalizeEducationPeriod,
  normalizeInlinePunctuation,
  stripTrailingPlaceholderCompany,
  truncateAtWordBoundary,
} from './ats';
import type {
  ApplicationPacket,
  AtsMatchBreakdown,
  BulletGroundingRef,
  CandidateProfile,
  GroundingEvidenceRef,
  InterviewPrepKit,
  InterviewQuestionItem,
  InterviewTalkingPoint,
  PacketStatus,
  ParsedJobPost,
  SectionGroundingProof,
  TailoringDiffSummary,
  VerifiedProject,
  WorkMode,
} from './types';

export const PACKET_STATUS_ORDER: PacketStatus[] = [
  'draft_ready',
  'gmail_drafted',
  'applied',
  'follow_up_due',
  'interview',
];

export const PACKET_STATUS_LABELS: Record<PacketStatus, string> = {
  draft_ready: 'Ready',
  gmail_drafted: 'Drafted',
  applied: 'Applied',
  follow_up_due: 'Follow-Up Due',
  interview: 'Interview',
};

export function normalizePacketStatus(raw?: string): PacketStatus {
  if (
    raw === 'draft_ready' ||
    raw === 'gmail_drafted' ||
    raw === 'applied' ||
    raw === 'follow_up_due' ||
    raw === 'interview'
  ) {
    return raw;
  }
  const normalized = raw?.trim().toLowerCase();
  if (normalized === 'interviewing') return 'interview';
  if (normalized === 'ready' || normalized === 'saved') return 'draft_ready';
  if (normalized === 'drafted') return 'gmail_drafted';
  return 'draft_ready';
}

export interface BuildGroundingProofInput {
  profile: CandidateProfile;
  job: Pick<ParsedJobPost, 'title' | 'company' | 'requiredSkills' | 'niceToHaveSkills'>;
  ats: AtsMatchBreakdown;
  rankedProjects: VerifiedProject[];
  rankedSkills: string[];
  tailoredSummary: string;
  formattingFixesApplied?: string[];
}

function findMatchedTermsInText(text: string, terms: string[]): string[] {
  const lower = text.toLowerCase();
  const matched: string[] = [];
  for (const term of terms) {
    const needle = term.trim().toLowerCase();
    if (!needle) continue;
    if (lower.includes(needle) && !matched.includes(term)) {
      matched.push(term);
    }
  }
  return matched;
}

export function buildGroundingProofAndDiff(input: BuildGroundingProofInput): {
  groundingProof: SectionGroundingProof[];
  diffSummary: TailoringDiffSummary;
  bulletGrounding: BulletGroundingRef[];
} {
  const {
    profile,
    job,
    ats,
    rankedProjects,
    rankedSkills,
    tailoredSummary,
    formattingFixesApplied = [],
  } = input;

  const topProjects = rankedProjects.slice(0, 5);
  const githubProjects = topProjects.filter(
    (p) => p.source === 'github' || p.source === 'merged'
  );
  const resumeProjects = topProjects.filter((p) => p.source === 'resume');
  const matchedLower = new Set(ats.matchedSkills.map((s) => s.toLowerCase()));
  const prioritizedSkills = rankedSkills.filter((s) =>
    matchedLower.has(s.toLowerCase())
  );

  const groundingProof: SectionGroundingProof[] = [];

  // 1. Summary grounding proof
  const summarySources: GroundingEvidenceRef[] = [];
  if (profile.summary.trim()) {
    summarySources.push({
      sourceType: 'resume_summary',
      label: 'Resume Summary',
      detail: truncateAtWordBoundary(
        normalizeInlinePunctuation(profile.summary),
        110
      ),
    });
  }
  if (profile.experiences[0]) {
    const exp = profile.experiences[0];
    const cleanRole = stripTrailingPlaceholderCompany(exp.role);
    const cleanCompany = isPlaceholderCompany(exp.company) ? '' : exp.company;
    summarySources.push({
      sourceType: 'resume_experience',
      label: cleanCompany ? `${cleanRole} — ${cleanCompany}` : cleanRole,
      detail: exp.period || undefined,
    });
  }
  for (const proj of githubProjects.slice(0, 2)) {
    summarySources.push({
      sourceType: 'github_repo',
      label: proj.name,
      detail: proj.technologies.slice(0, 3).join(', ') || proj.language,
      url: proj.url,
    });
  }
  groundingProof.push({
    section: 'Summary',
    claimSummary:
      ats.matchedSkills.length > 0
        ? `Tailored summary cites verified background and ${ats.matchedSkills
            .slice(0, 5)
            .join(', ')} alignment for ${job.title}.`
        : `Tailored summary draws exclusively from your verified bio and documented engineering work.`,
    sources: summarySources,
    verifiedCount: summarySources.length,
  });

  // 2. Experience grounding proof
  if (profile.experiences.length > 0) {
    const expSources: GroundingEvidenceRef[] = profile.experiences
      .slice(0, 4)
      .map((exp) => {
        const cleanRole = stripTrailingPlaceholderCompany(exp.role);
        const cleanCompany = isPlaceholderCompany(exp.company) ? '' : exp.company;
        return {
          sourceType: 'resume_experience',
          label: cleanCompany ? `${cleanRole} — ${cleanCompany}` : cleanRole,
          detail:
            [exp.period, `${exp.bullets.length} bullet${exp.bullets.length === 1 ? '' : 's'}`]
              .filter(Boolean)
              .join(' · ') || undefined,
        };
      });
    groundingProof.push({
      section: 'Experience',
      claimSummary: `Preserved ${profile.experiences.length} verified role${
        profile.experiences.length === 1 ? '' : 's'
      } with verbatim employer titles, periods, and bullets.`,
      sources: expSources,
      verifiedCount: profile.experiences.length,
    });
  }

  // 3. Projects grounding proof (Resume + GitHub repositories)
  if (topProjects.length > 0) {
    const projSources: GroundingEvidenceRef[] = topProjects.map((proj) => ({
      sourceType:
        proj.source === 'github' || proj.source === 'merged'
          ? 'github_repo'
          : 'resume_project',
      label: proj.name,
      detail:
        proj.technologies.slice(0, 4).join(', ') ||
        proj.language ||
        proj.source,
      url: proj.url,
    }));
    groundingProof.push({
      section: 'Projects',
      claimSummary: `Ranked top ${topProjects.length} project${
        topProjects.length === 1 ? '' : 's'
      } by role keyword overlap (${githubProjects.length} GitHub / ${resumeProjects.length} Resume).`,
      sources: projSources,
      verifiedCount: topProjects.length,
    });
  }

  // 4. Technical Skills grounding proof
  if (rankedSkills.length > 0) {
    const skillSources: GroundingEvidenceRef[] = [
      {
        sourceType: 'verified_skills',
        label: `${prioritizedSkills.length} Role-Matched Skills`,
        detail:
          prioritizedSkills.slice(0, 6).join(', ') || 'No direct overlaps yet',
      },
      {
        sourceType: 'verified_skills',
        label: `${rankedSkills.length} Total Grounded Skills`,
        detail: `${ats.missingRequiredSkills.length} unverified JD term${
          ats.missingRequiredSkills.length === 1 ? '' : 's'
        } excluded`,
      },
    ];
    groundingProof.push({
      section: 'Technical Skills',
      claimSummary: `Promoted ${prioritizedSkills.length} matched skill${
        prioritizedSkills.length === 1 ? '' : 's'
      } first; excluded ${ats.missingRequiredSkills.length} missing required skill${
        ats.missingRequiredSkills.length === 1 ? '' : 's'
      } to prevent fabrication.`,
      sources: skillSources,
      verifiedCount: rankedSkills.length,
    });
  }

  // 5. Education grounding proof
  if (profile.education.length > 0) {
    const ongoingCount = profile.education.filter((edu) =>
      isOngoingOrIncompleteEducation(edu)
    ).length;
    const eduSources: GroundingEvidenceRef[] = profile.education.map((edu) => ({
      sourceType: 'resume_education',
      label: edu.institution ? `${edu.degree} — ${edu.institution}` : edu.degree,
      detail: edu.period ? normalizeEducationPeriod(edu.period) : undefined,
    }));
    groundingProof.push({
      section: 'Education',
      claimSummary:
        ongoingCount > 0
          ? `Preserved exact enrollment status on ${ongoingCount} ongoing/incomplete degree entr${
              ongoingCount === 1 ? 'y' : 'ies'
            } without inventing graduation dates.`
          : `Verified ${profile.education.length} education entr${
              profile.education.length === 1 ? 'y' : 'ies'
            } directly from resume text.`,
      sources: eduSources,
      verifiedCount: profile.education.length,
    });
  }

  const baseSummaryClean = normalizeInlinePunctuation(profile.summary || '');
  const tailoredSummaryClean = normalizeInlinePunctuation(tailoredSummary || '');

  const autoFixes: string[] = [...formattingFixesApplied];
  if (
    profile.experiences.some(
      (exp) =>
        isPlaceholderCompany(exp.company) ||
        stripTrailingPlaceholderCompany(exp.role) !== exp.role.trim()
    )
  ) {
    autoFixes.push('Stripped placeholder company suffixes (e.g. "— Company") from headings.');
  }
  if (profile.education.some((edu) => isOngoingOrIncompleteEducation(edu))) {
    autoFixes.push('Preserved ongoing/in-progress degree dates without inventing completion years.');
  }

  const diffSummary: TailoringDiffSummary = {
    prioritizedSkills,
    prioritizedProjects: topProjects.map((p) => p.name),
    excludedMissingSkills: ats.missingRequiredSkills,
    adjacentSkillsFramed: ats.adjacentSkills,
    summaryTailored:
      Boolean(tailoredSummaryClean) &&
      tailoredSummaryClean.toLowerCase() !== baseSummaryClean.toLowerCase(),
    baseSummaryExcerpt: baseSummaryClean
      ? truncateAtWordBoundary(baseSummaryClean, 180)
      : undefined,
    tailoredSummaryExcerpt: tailoredSummaryClean
      ? truncateAtWordBoundary(tailoredSummaryClean, 220)
      : undefined,
    formattingFixesApplied: Array.from(new Set(autoFixes)),
  };

  const skillCandidates = Array.from(
    new Set([...ats.matchedSkills, ...ats.adjacentSkills])
  );
  const bulletGrounding: BulletGroundingRef[] = [];

  for (const exp of profile.experiences) {
    const cleanRole = stripTrailingPlaceholderCompany(
      normalizeInlinePunctuation(exp.role)
    );
    const cleanCompany = stripTrailingPlaceholderCompany(
      normalizeInlinePunctuation(exp.company)
    );
    const company = isPlaceholderCompany(cleanCompany) ? '' : cleanCompany;
    const heading = company ? `${cleanRole} — ${company}` : cleanRole;

    exp.bullets.forEach((rawBullet, bIdx) => {
      const bullet = normalizeInlinePunctuation(rawBullet);
      if (!bullet) return;
      const matchedInBullet = findMatchedTermsInText(bullet, skillCandidates);
      bulletGrounding.push({
        id: `exp-${exp.id}-b${bIdx}`,
        section: 'Experience',
        heading,
        bullet,
        sourceId: exp.id,
        sourceType: 'resume_experience',
        sourceLabel: heading,
        matchedSkills: matchedInBullet,
        prioritized: matchedInBullet.length > 0,
      });
    });
  }

  topProjects.forEach((proj, pIdx) => {
    const sourceType =
      proj.source === 'github' || proj.source === 'merged'
        ? 'github_repo'
        : 'resume_project';
    const sourceLabel =
      sourceType === 'github_repo'
        ? `GitHub: ${proj.name}`
        : `Resume: ${proj.name}`;
    const rawBullets =
      proj.highlights.length > 0
        ? proj.highlights
        : proj.description
          ? [proj.description]
          : [];
    const uniqueBullets = Array.from(
      new Set(rawBullets.map((b) => normalizeInlinePunctuation(b)).filter(Boolean))
    ).slice(0, 4);

    uniqueBullets.forEach((bullet, bIdx) => {
      const matchedInBullet = findMatchedTermsInText(
        `${bullet} ${proj.technologies.join(' ')}`,
        skillCandidates
      );
      bulletGrounding.push({
        id: `proj-${proj.id}-b${bIdx}`,
        section: 'Projects',
        heading: proj.name,
        bullet,
        sourceId: proj.id,
        sourceType,
        sourceLabel,
        url: proj.url,
        matchedSkills: matchedInBullet,
        prioritized: pIdx < 3 || matchedInBullet.length > 0,
      });
    });
  });

  return { groundingProof, diffSummary, bulletGrounding };
}

export interface BuildInterviewPrepInput {
  profile?: CandidateProfile | null;
  jobTitle: string;
  company: string;
  workMode: WorkMode;
  ats: AtsMatchBreakdown;
  rankedProjects?: VerifiedProject[];
  responsibilities?: string[];
}

export function buildInterviewPrepKit(
  input: BuildInterviewPrepInput
): InterviewPrepKit {
  const {
    profile,
    jobTitle,
    company,
    workMode,
    ats,
    rankedProjects = profile?.projects ?? [],
    responsibilities = [],
  } = input;

  const targetCompany = isPlaceholderCompany(company) ? 'the team' : company;
  const topMatched = ats.matchedSkills.slice(0, 5);
  const topProjects = rankedProjects.slice(0, 3);
  const primaryProject = topProjects[0];
  const secondaryProject = topProjects[1];
  const primaryExp = profile?.experiences[0];

  const talkingPoints: InterviewTalkingPoint[] = [];

  if (topMatched.length > 0) {
    talkingPoints.push({
      topic: 'Direct Stack Alignment',
      point: `Anchor your introduction on verified hands-on work with ${topMatched.join(
        ', '
      )}, connecting each requirement in the ${jobTitle} brief to concrete deliverables.`,
      evidenceSource: `Matched skills (${topMatched.length})`,
    });
  } else if (profile && profile.skills.length > 0) {
    talkingPoints.push({
      topic: 'Core Technical Foundation',
      point: `Highlight verified production fundamentals in ${profile.skills
        .slice(0, 5)
        .join(', ')} and demonstrate how your workflows carry over to ${targetCompany}.`,
      evidenceSource: `Verified profile (${profile.skills.length} skills)`,
    });
  }

  if (primaryProject) {
    const techNote =
      primaryProject.technologies.length > 0
        ? ` using ${primaryProject.technologies.slice(0, 4).join(', ')}`
        : '';
    talkingPoints.push({
      topic: `Architecture Walkthrough: ${primaryProject.name}`,
      point: `Walk through trade-offs, data flow, and verification decisions in ${primaryProject.name}${techNote}.`,
      evidenceSource:
        primaryProject.source === 'github' || primaryProject.source === 'merged'
          ? `GitHub: ${primaryProject.name}`
          : `Resume Project: ${primaryProject.name}`,
    });
  }

  if (primaryExp) {
    const roleLabel = stripTrailingPlaceholderCompany(primaryExp.role);
    const companyLabel = isPlaceholderCompany(primaryExp.company)
      ? ''
      : ` at ${primaryExp.company}`;
    talkingPoints.push({
      topic: `Delivery Track Record (${roleLabel})`,
      point: primaryExp.bullets[0]
        ? `Reference your verified execution as ${roleLabel}${companyLabel}: "${truncateAtWordBoundary(
            primaryExp.bullets[0],
            140
          )}"`
        : `Discuss collaboration, code quality, and production delivery habits from your time as ${roleLabel}${companyLabel}.`,
      evidenceSource: primaryExp.period
        ? `${roleLabel} (${primaryExp.period})`
        : roleLabel,
    });
  }

  if (ats.adjacentSkills.length > 0 || ats.missingRequiredSkills.length > 0) {
    const gapTerms = [...ats.adjacentSkills, ...ats.missingRequiredSkills].slice(
      0,
      3
    );
    talkingPoints.push({
      topic: 'Honest Ramp-Up Framing',
      point: `Be transparent about gaps in ${gapTerms.join(
        ', '
      )} while showing how adjacent tools in your verified stack shorten ramp-up time.`,
      evidenceSource:
        ats.adjacentSkills.length > 0
          ? `Adjacent: ${ats.adjacentSkills.slice(0, 3).join(', ')}`
          : 'Skill gap audit',
    });
  }

  const likelyQuestions: InterviewQuestionItem[] = [
    {
      question: `How does your experience with ${
        topMatched.slice(0, 3).join(', ') || 'your current stack'
      } prepare you for the ${jobTitle} role at ${targetCompany}?`,
      focusArea: 'Role Fit',
      suggestedApproach: primaryProject
        ? `Open with a concise 60-second summary connecting ${
            topMatched.slice(0, 3).join(', ') || 'your core stack'
          } directly to ${primaryProject.name} and ${
            primaryExp
              ? stripTrailingPlaceholderCompany(primaryExp.role)
              : 'your recent engineering builds'
          }.`
        : `Connect your verified technical skills directly to the day-one priorities listed in the ${jobTitle} posting.`,
      supportingEvidence: topMatched.slice(0, 3).join(', ') || undefined,
    },
    primaryProject
      ? {
          question: `Walk us through a technical decision or bottleneck you solved in ${primaryProject.name}.`,
          focusArea: 'Project Deep-Dive',
          suggestedApproach: `Frame problem -> constraint -> implementation (${primaryProject.technologies
            .slice(0, 3)
            .join(', ') || 'architecture'}) -> verification. ${
            primaryProject.highlights[0]
              ? `Keep focus on: ${truncateAtWordBoundary(
                  primaryProject.highlights[0],
                  120
                )}`
              : 'Keep metrics strictly tied to verified behavior.'
          }`,
          supportingEvidence: primaryProject.url || primaryProject.name,
        }
      : {
          question:
            'Tell us about a recent system or feature you designed end-to-end and how you tested it.',
          focusArea: 'System Design',
          suggestedApproach:
            'Use a structured Context -> Architecture -> Edge Cases -> Verification outline grounded in real code you shipped.',
        },
    responsibilities[0]
      ? {
          question: `In this role you will focus on "${truncateAtWordBoundary(
            responsibilities[0],
            95
          )}". How would you approach the first 30 days?`,
          focusArea: 'Execution',
          suggestedApproach: `Break your answer into Week 1 (codebase/domain audit), Week 2 (first scoped PR/deliverable using ${
            topMatched[0] || 'core tools'
          }), and Weeks 3–4 (testing, observability, and feedback loops).`,
          supportingEvidence: secondaryProject?.name || primaryProject?.name,
        }
      : {
          question: `How do you ensure maintainability, type safety, and UI/API reliability when shipping quickly at ${targetCompany}?`,
          focusArea: 'Engineering Quality',
          suggestedApproach:
            'Explain strict linting/typechecking, automated test coverage, explicit error boundaries, and incremental code reviews.',
        },
  ];

  if (ats.missingRequiredSkills.length > 0 || ats.adjacentSkills.length > 0) {
    const focusTerms = [
      ...ats.adjacentSkills.slice(0, 2),
      ...ats.missingRequiredSkills.slice(0, 2),
    ];
    likelyQuestions.push({
      question: `Our stack also touches ${focusTerms.join(
        ' and '
      )}. What is your current level of familiarity?`,
      focusArea: 'Gap Transparency',
      suggestedApproach: `State clearly what you have not shipped in production yet (${
        ats.missingRequiredSkills.slice(0, 2).join(', ') || 'none excluded'
      }), pivot to verified adjacent experience (${
        ats.adjacentSkills.slice(0, 2).join(', ') ||
        topMatched.slice(0, 2).join(', ') ||
        'core engineering fundamentals'
      }), and outline how you ramp on new tooling.`,
      supportingEvidence:
        ats.adjacentSkills.length > 0
          ? `Adjacent: ${ats.adjacentSkills.slice(0, 2).join(', ')}`
          : undefined,
    });
  }

  likelyQuestions.push({
    question: `How do you test, validate edge cases, and keep ${
      topMatched.slice(0, 2).join(' and ') || 'API and UI'
    } changes reliable in production?`,
    focusArea: 'Testing & Reliability',
    suggestedApproach: `Explain your verification workflow (typecheck, automated unit/integration tests, boundary validation, and live smoke checks)${
      primaryProject ? ` using concrete checks you ran in ${primaryProject.name}.` : '.'
    }`,
    supportingEvidence: primaryProject?.url || primaryProject?.name,
  });

  likelyQuestions.push({
    question: `If you had to scale or refactor a feature at ${targetCompany}, what architectural trade-offs would you weigh first?`,
    focusArea: 'Architecture Trade-Offs',
    suggestedApproach: `Discuss keeping transport thin, avoiding N+1 bottlenecks, enforcing strict input/auth boundaries, and prioritizing simple, maintainable modules${
      secondaryProject ? ` referencing ${secondaryProject.name}.` : '.'
    }`,
    supportingEvidence: secondaryProject?.url || secondaryProject?.name || primaryExp?.role,
  });

  const followUpAngles: string[] = [
    `Ask about the highest-priority technical milestone for the ${jobTitle} hire in the first 90 days at ${targetCompany}.`,
    workMode === 'remote'
      ? 'Clarify asynchronous communication cadence, timezone overlap expectations, and code review turnaround.'
      : 'Clarify team topology, release cadence, and collaboration workflows between product and engineering.',
    primaryProject?.url
      ? `Offer a brief walkthrough or follow-up note linking ${primaryProject.name} (${primaryProject.url}) after the conversation.`
      : 'Send a concise thank-you note summarizing one concrete way your verified stack solves a role priority.',
  ];

  return {
    talkingPoints: talkingPoints.slice(0, 4),
    likelyQuestions: likelyQuestions.slice(0, 5),
    followUpAngles,
  };
}

export interface BuildPortalAnswerInput {
  question: string;
  profile?: CandidateProfile | null;
  packet: Pick<
    ApplicationPacket,
    'jobTitle' | 'company' | 'ats' | 'tailoredSummary'
  >;
  tone?: 'concise' | 'detailed';
  maxWords?: number;
}

export interface BuildPortalAnswerResult {
  answer: string;
  evidenceUsed: GroundingEvidenceRef[];
  wordCount: number;
}

const PORTAL_STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'have',
  'from',
  'your',
  'you',
  'are',
  'how',
  'what',
  'why',
  'when',
  'where',
  'which',
  'about',
  'describe',
  'tell',
  'share',
  'please',
  'explain',
  'experience',
  'project',
  'system',
  'role',
  'work',
  'built',
]);

function extractQuestionTerms(question: string): string[] {
  return Array.from(
    new Set(
      question
        .toLowerCase()
        .split(/[^a-z0-9.+#/-]+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 3 && !PORTAL_STOPWORDS.has(w))
    )
  );
}

function clampWords(text: string, maxWords?: number): string {
  const cleaned = normalizeInlinePunctuation(text);
  if (!maxWords || maxWords <= 10) return cleaned;
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return cleaned;
  const sliced = words.slice(0, maxWords).join(' ').replace(/[,:;—–-]+$/, '');
  return /[.!?]$/.test(sliced) ? sliced : `${sliced}.`;
}

/**
 * Generates an honest, strictly grounded answer to a custom portal/recruiter
 * screening question using verified resume roles, GitHub repos, and matched skills.
 */
export function buildDeterministicPortalAnswer(
  input: BuildPortalAnswerInput
): BuildPortalAnswerResult {
  const { question, profile, packet, tone = 'concise', maxWords } = input;
  const terms = extractQuestionTerms(question);
  const matchedLower = new Set(packet.ats.matchedSkills.map((s) => s.toLowerCase()));
  const targetCompany = isPlaceholderCompany(packet.company)
    ? 'your team'
    : packet.company;

  const scoredProjects = [...(profile?.projects ?? [])].sort((a, b) => {
    const scoreProj = (p: VerifiedProject): number => {
      const hay = `${p.name} ${p.description} ${p.technologies.join(' ')} ${p.highlights.join(' ')}`.toLowerCase();
      let s = 0;
      for (const term of terms) {
        if (hay.includes(term)) s += 5;
      }
      for (const tech of p.technologies) {
        if (matchedLower.has(tech.toLowerCase())) s += 3;
      }
      if (p.source === 'merged' || p.source === 'github') s += 1;
      return s;
    };
    return scoreProj(b) - scoreProj(a);
  });

  const scoredExps = [...(profile?.experiences ?? [])].sort((a, b) => {
    const scoreExp = (e: (typeof b)): number => {
      const hay = `${e.role} ${e.company} ${e.bullets.join(' ')}`.toLowerCase();
      let s = 0;
      for (const term of terms) {
        if (hay.includes(term)) s += 4;
      }
      for (const m of packet.ats.matchedSkills) {
        if (hay.includes(m.toLowerCase())) s += 2;
      }
      return s;
    };
    return scoreExp(b) - scoreExp(a);
  });

  const topProj = scoredProjects[0];
  const secondProj = scoredProjects[1];
  const topExp = scoredExps[0];
  const relevantMatched = packet.ats.matchedSkills.filter((skill) =>
    terms.some((t) => skill.toLowerCase().includes(t) || t.includes(skill.toLowerCase()))
  );
  const focusSkills =
    relevantMatched.length > 0
      ? relevantMatched.slice(0, 4)
      : packet.ats.matchedSkills.slice(0, 4);

  const missingAsked = packet.ats.missingRequiredSkills.filter((skill) =>
    terms.some((t) => skill.toLowerCase().includes(t) || t.includes(skill.toLowerCase()))
  );

  const evidenceUsed: GroundingEvidenceRef[] = [];
  const sentences: string[] = [];

  if (topProj) {
    const projTech = topProj.technologies.slice(0, 4).join(', ');
    const projDetail = topProj.highlights[0] || topProj.description;
    sentences.push(
      `In ${topProj.name}${projTech ? ` (${projTech})` : ''}, I ${
        projDetail
          ? normalizeInlinePunctuation(projDetail).replace(/^[A-Z]/, (c) =>
              c.toLowerCase()
            )
          : `built and shipped production workflows aligned with ${packet.jobTitle}`
      }${topProj.url ? ` (${topProj.url})` : ''}.`
    );
    evidenceUsed.push({
      sourceType:
        topProj.source === 'github' || topProj.source === 'merged'
          ? 'github_repo'
          : 'resume_project',
      label: topProj.name,
      detail: projTech || topProj.description,
      url: topProj.url,
    });
  } else if (packet.tailoredSummary) {
    sentences.push(packet.tailoredSummary);
  }

  if (topExp) {
    const cleanRole = stripTrailingPlaceholderCompany(topExp.role);
    const cleanCompany = isPlaceholderCompany(topExp.company)
      ? ''
      : ` at ${topExp.company}`;
    const expBullet = topExp.bullets[0]
      ? normalizeInlinePunctuation(topExp.bullets[0])
      : '';
    sentences.push(
      `As ${cleanRole}${cleanCompany}${
        topExp.period ? ` (${topExp.period})` : ''
      }, ${
        expBullet
          ? expBullet.replace(/^[A-Z]/, (c) => c.toLowerCase())
          : `I focused on reliable implementation, code quality, and timely delivery`
      }.`
    );
    evidenceUsed.push({
      sourceType: 'resume_experience',
      label: cleanCompany ? `${cleanRole} — ${topExp.company}` : cleanRole,
      detail: topExp.period || undefined,
    });
  }

  if (tone === 'detailed' && secondProj) {
    sentences.push(
      `Additionally, ${secondProj.name}${
        secondProj.technologies.length > 0
          ? ` (${secondProj.technologies.slice(0, 3).join(', ')})`
          : ''
      } reinforced my end-to-end delivery habits across testing and maintainable architecture.`
    );
    evidenceUsed.push({
      sourceType:
        secondProj.source === 'github' || secondProj.source === 'merged'
          ? 'github_repo'
          : 'resume_project',
      label: secondProj.name,
      detail: secondProj.technologies.slice(0, 3).join(', ') || undefined,
      url: secondProj.url,
    });
  }

  if (focusSkills.length > 0) {
    sentences.push(
      `For the ${packet.jobTitle} role at ${targetCompany}, this directly supports your work with ${focusSkills.join(
        ', '
      )}.`
    );
    evidenceUsed.push({
      sourceType: 'verified_skills',
      label: `Matched Skills (${focusSkills.length})`,
      detail: focusSkills.join(', '),
    });
  }

  if (missingAsked.length > 0) {
    sentences.push(
      `While I have not shipped production systems in ${missingAsked.join(
        ', '
      )} yet, my verified experience with ${
        packet.ats.adjacentSkills.slice(0, 3).join(', ') ||
        focusSkills.join(', ') ||
        'adjacent tools'
      } enables fast onboarding.`
    );
  }

  if (sentences.length === 0) {
    sentences.push(
      `My verified background aligns with the ${packet.jobTitle} requirements at ${targetCompany}, and I am ready to walk through specific repositories and implementation details.`
    );
  }

  const defaultLimit = maxWords ?? (tone === 'concise' ? 135 : 220);
  const answer = clampWords(sentences.join(' '), defaultLimit);
  const wordCount = answer ? answer.split(/\s+/).filter(Boolean).length : 0;

  return {
    answer,
    evidenceUsed,
    wordCount,
  };
}

export interface BuildFollowUpEmailInput {
  packet: Pick<
    ApplicationPacket,
    | 'jobTitle'
    | 'company'
    | 'ats'
    | 'applicationEmail'
    | 'appliedAt'
    | 'lastGmailDraftedAt'
  >;
  profile?: CandidateProfile | null;
  daysFromNow?: number;
}

export interface FollowUpEmailDraftResult {
  subject: string;
  body: string;
  suggestedDate: string;
}

/**
 * Generates a concise 5-day follow-up email draft and suggested YYYY-MM-DD follow-up date
 * grounded in the role, matched skills, and candidate profile.
 */
export function buildFollowUpEmailDraft(
  input: BuildFollowUpEmailInput
): FollowUpEmailDraftResult {
  const { packet, profile, daysFromNow = 5 } = input;
  const safeCompany = isPlaceholderCompany(packet.company) ? '' : packet.company;
  const candidateName = profile?.fullName?.trim() || 'Candidate';
  const topMatched = packet.ats.matchedSkills.slice(0, 4);
  const topProj = profile?.projects?.[0];

  const targetMs = Date.now() + Math.max(1, daysFromNow) * 86_400_000;
  const suggestedDate = new Date(targetMs).toISOString().slice(0, 10);

  const subject = safeCompany
    ? `Following up: ${packet.jobTitle} application at ${safeCompany} — ${candidateName}`
    : `Following up: ${packet.jobTitle} application — ${candidateName}`;

  const bodyLines = [
    safeCompany ? `Hello ${safeCompany} Team,` : 'Hello Hiring Team,',
    '',
    `I hope your week is going well. I am following up on my recent application for the ${packet.jobTitle} role${
      safeCompany ? ` at ${safeCompany}` : ''
    } and wanted to reiterate my interest.`,
    topMatched.length > 0
      ? `My hands-on background with ${topMatched.join(', ')}${
          topProj
            ? ` — including recent work in ${topProj.name}${
                topProj.url ? ` (${topProj.url})` : ''
              }`
            : ''
        } aligns closely with what your team is building.`
      : topProj
        ? `You can also review recent relevant work in ${topProj.name}${
            topProj.url ? ` (${topProj.url})` : ''
          }.`
        : '',
    '',
    'I would welcome the opportunity to discuss how I can contribute. Thank you again for your time and consideration.',
    '',
    'Best regards,',
    candidateName,
    profile?.email || '',
    profile?.githubUrl || '',
  ].filter((line, idx, arr) => line !== '' || arr[idx - 1] !== '');

  return {
    subject,
    body: bodyLines.join('\n'),
    suggestedDate,
  };
}
