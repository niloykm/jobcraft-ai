import {
  isOngoingOrIncompleteEducation,
  isPlaceholderCompany,
  normalizeEducationPeriod,
  normalizeInlinePunctuation,
  stripTrailingPlaceholderCompany,
  truncateAtWordBoundary,
} from './ats';
import type {
  AtsMatchBreakdown,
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
];

export const PACKET_STATUS_LABELS: Record<PacketStatus, string> = {
  draft_ready: 'Draft Ready',
  gmail_drafted: 'Gmail Drafted',
  applied: 'Applied',
  follow_up_due: 'Follow-Up Due',
};

export function normalizePacketStatus(raw?: string): PacketStatus {
  if (
    raw === 'draft_ready' ||
    raw === 'gmail_drafted' ||
    raw === 'applied' ||
    raw === 'follow_up_due'
  ) {
    return raw;
  }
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

export function buildGroundingProofAndDiff(input: BuildGroundingProofInput): {
  groundingProof: SectionGroundingProof[];
  diffSummary: TailoringDiffSummary;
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

  return { groundingProof, diffSummary };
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
    likelyQuestions: likelyQuestions.slice(0, 4),
    followUpAngles,
  };
}
