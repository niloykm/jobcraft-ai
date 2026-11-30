import type {
  AtsMatchBreakdown,
  CandidateProfile,
  EmploymentType,
  FitTier,
  SeniorityLevel,
  TransparentMatchBreakdown,
  VerifiedEducation,
  VerifiedExperience,
  VerifiedProject,
  WorkMode,
} from './types';

interface SkillDefinition {
  canonical: string;
  patterns: RegExp[];
  adjacent?: string[];
}

const SKILL_DICTIONARY: SkillDefinition[] = [
  {
    canonical: 'Next.js',
    patterns: [/\bnext\.?js\b/i, /\bnextjs\b/i, /\bapp router\b/i],
    adjacent: ['React', 'TypeScript', 'Node.js'],
  },
  {
    canonical: 'NestJS',
    patterns: [/\bnest\.?js\b/i, /\bnestjs\b/i],
    adjacent: ['Node.js', 'Express', 'TypeScript', 'REST API'],
  },
  {
    canonical: 'React',
    patterns: [/\breact(?:\.?js)?\b/i],
    adjacent: ['Next.js', 'TypeScript', 'JavaScript'],
  },
  {
    canonical: 'TypeScript',
    patterns: [/\btypescript\b/i, /\btsx\b/i],
    adjacent: ['JavaScript', 'Next.js', 'NestJS', 'Node.js'],
  },
  {
    canonical: 'JavaScript',
    patterns: [/\bjavascript\b/i, /\becmascript\b/i, /\bes6\+?\b/i],
    adjacent: ['TypeScript', 'React', 'Node.js'],
  },
  {
    canonical: 'Node.js',
    patterns: [/\bnode\.?js\b/i, /\bnodejs\b/i],
    adjacent: ['Express', 'NestJS', 'TypeScript'],
  },
  {
    canonical: 'Express',
    patterns: [/\bexpress(?:\.?js)?\b/i],
    adjacent: ['Node.js', 'NestJS', 'REST API'],
  },
  {
    canonical: 'Tailwind CSS',
    patterns: [/\btailwind(?:\s*css)?\b/i],
    adjacent: ['CSS', 'React', 'Next.js'],
  },
  {
    canonical: 'HTML',
    patterns: [/\bhtml5?\b/i],
    adjacent: ['CSS', 'React'],
  },
  {
    canonical: 'CSS',
    patterns: [/\bcss3?\b/i, /\bscss\b/i, /\bsass\b/i],
    adjacent: ['Tailwind CSS', 'HTML'],
  },
  {
    canonical: 'PostgreSQL',
    patterns: [/\bpostgres(?:ql)?\b/i],
    adjacent: ['MySQL', 'SQL', 'Prisma', 'MongoDB'],
  },
  {
    canonical: 'MySQL',
    patterns: [/\bmysql\b/i, /\bmariadb\b/i],
    adjacent: ['PostgreSQL', 'SQL'],
  },
  {
    canonical: 'SQL',
    patterns: [/\bsql\b/i, /\bsqlite\b/i],
    adjacent: ['PostgreSQL', 'MySQL', 'Prisma'],
  },
  {
    canonical: 'MongoDB',
    patterns: [/\bmongodb\b/i, /\bmongoose\b/i],
    adjacent: ['PostgreSQL', 'Redis'],
  },
  {
    canonical: 'Redis',
    patterns: [/\bredis\b/i],
    adjacent: ['PostgreSQL', 'MongoDB', 'Docker'],
  },
  {
    canonical: 'Prisma',
    patterns: [/\bprisma\b/i],
    adjacent: ['PostgreSQL', 'SQL', 'TypeScript', 'Drizzle'],
  },
  {
    canonical: 'Drizzle',
    patterns: [/\bdrizzle(?:\s*orm)?\b/i],
    adjacent: ['PostgreSQL', 'Prisma', 'TypeScript'],
  },
  {
    canonical: 'GraphQL',
    patterns: [/\bgraphql\b/i, /\bapollo\b/i],
    adjacent: ['REST API', 'TypeScript', 'Node.js'],
  },
  {
    canonical: 'REST API',
    patterns: [/\brest(?:ful)?\s*apis?\b/i, /\bopenapi\b/i, /\bswagger\b/i],
    adjacent: ['NestJS', 'Express', 'GraphQL'],
  },
  {
    canonical: 'Docker',
    patterns: [/\bdocker\b/i, /\bcontainer(?:s|ization)?\b/i],
    adjacent: ['Kubernetes', 'CI/CD', 'Linux'],
  },
  {
    canonical: 'Kubernetes',
    patterns: [/\bkubernetes\b/i, /\bk8s\b/i],
    adjacent: ['Docker', 'AWS', 'CI/CD'],
  },
  {
    canonical: 'CI/CD',
    patterns: [/\bci\s*\/\s*cd\b/i, /\bgithub actions\b/i, /\bgitlab ci\b/i],
    adjacent: ['Docker', 'Git', 'AWS'],
  },
  {
    canonical: 'Git',
    patterns: [/\bgit\b/i, /\bgithub\b/i],
    adjacent: ['CI/CD'],
  },
  {
    canonical: 'AWS',
    patterns: [/\baws\b/i, /\bamazon web services\b/i, /\bec2\b/i, /\bs3\b/i, /\blambda\b/i],
    adjacent: ['Docker', 'GCP', 'Vercel', 'CI/CD'],
  },
  {
    canonical: 'GCP',
    patterns: [/\bgcp\b/i, /\bgoogle cloud\b/i, /\bcloud run\b/i],
    adjacent: ['AWS', 'Docker', 'Firebase'],
  },
  {
    canonical: 'Vercel',
    patterns: [/\bvercel\b/i],
    adjacent: ['Next.js', 'AWS', 'CI/CD'],
  },
  {
    canonical: 'Firebase',
    patterns: [/\bfirebase\b/i, /\bfirestore\b/i],
    adjacent: ['Supabase', 'GCP', 'Node.js'],
  },
  {
    canonical: 'Supabase',
    patterns: [/\bsupabase\b/i],
    adjacent: ['PostgreSQL', 'Firebase', 'Next.js'],
  },
  {
    canonical: 'Python',
    patterns: [/\bpython\b/i, /\bfastapi\b/i, /\bdjango\b/i],
    adjacent: ['Node.js', 'SQL'],
  },
  {
    canonical: 'Go',
    patterns: [/\bGo\b/, /\bgolang\b/i],
    adjacent: ['Node.js', 'Docker', 'PostgreSQL'],
  },
  {
    canonical: 'Java',
    patterns: [/\bjava\b/i, /\bspring\s*boot\b/i],
    adjacent: ['TypeScript', 'PostgreSQL'],
  },
  {
    canonical: 'Framer Motion',
    patterns: [/\bframer[\s-]motion\b/i],
    adjacent: ['React', 'Next.js', 'Tailwind CSS'],
  },
  {
    canonical: 'Redux',
    patterns: [/\bredux(?:\s*toolkit)?\b/i],
    adjacent: ['Zustand', 'React', 'React Query'],
  },
  {
    canonical: 'Zustand',
    patterns: [/\bzustand\b/i],
    adjacent: ['Redux', 'React'],
  },
  {
    canonical: 'React Query',
    patterns: [/\breact[\s-]query\b/i, /\btanstack\s*query\b/i],
    adjacent: ['React', 'Next.js', 'REST API'],
  },
  {
    canonical: 'WebSockets',
    patterns: [/\bwebsockets?\b/i, /\bsocket\.?io\b/i],
    adjacent: ['Node.js', 'NestJS', 'REST API'],
  },
  {
    canonical: 'Jest',
    patterns: [/\bjest\b/i],
    adjacent: ['Vitest', 'Playwright'],
  },
  {
    canonical: 'Vitest',
    patterns: [/\bvitest\b/i],
    adjacent: ['Jest', 'Playwright', 'TypeScript'],
  },
  {
    canonical: 'Playwright',
    patterns: [/\bplaywright\b/i, /\bcypress\b/i],
    adjacent: ['Jest', 'Vitest'],
  },
  {
    canonical: 'Linux',
    patterns: [/\blinux\b/i, /\bubuntu\b/i, /\bbash\b/i],
    adjacent: ['Docker', 'CI/CD'],
  },
  {
    canonical: 'JWT / OAuth',
    patterns: [/\bjwt\b/i, /\boauth2?\b/i, /\bnextauth\b/i, /\bauth\.js\b/i],
    adjacent: ['REST API', 'NestJS', 'Next.js'],
  },
  {
    canonical: 'Stripe',
    patterns: [/\bstripe\b/i],
    adjacent: ['REST API', 'Next.js', 'NestJS'],
  },
  {
    canonical: 'Gemini / LLM APIs',
    patterns: [/\bgemini\b/i, /\bopenai\b/i, /\bllm\b/i, /\bgenerative ai\b/i],
    adjacent: ['TypeScript', 'Node.js', 'REST API'],
  },
  {
    canonical: 'Vue',
    patterns: [/\bvue(?:\.?js)?\b/i, /\bnuxt(?:\.?js)?\b/i],
    adjacent: ['React', 'TypeScript', 'JavaScript'],
  },
  {
    canonical: 'Angular',
    patterns: [/\bangular\b/i],
    adjacent: ['TypeScript', 'React', 'JavaScript'],
  },
  {
    canonical: 'Svelte',
    patterns: [/\bsvelte(?:kit)?\b/i],
    adjacent: ['React', 'TypeScript', 'Next.js'],
  },
  {
    canonical: 'Azure',
    patterns: [/\bazure\b/i],
    adjacent: ['AWS', 'GCP', 'Docker'],
  },
  {
    canonical: 'Terraform',
    patterns: [/\bterraform\b/i, /\biac\b/i],
    adjacent: ['AWS', 'GCP', 'Kubernetes', 'Docker'],
  },
  {
    canonical: 'C#',
    patterns: [/\bc#\b/i, /\bcsharp\b/i],
    adjacent: ['.NET', 'Java', 'TypeScript'],
  },
  {
    canonical: '.NET',
    patterns: [/(?:^|\s)\.net(?:\s*core)?\b/i, /\basp\.net\b/i],
    adjacent: ['C#', 'SQL', 'Azure'],
  },
  {
    canonical: 'Rust',
    patterns: [/\brust\b/i],
    adjacent: ['Go', 'Docker'],
  },
  {
    canonical: 'Ruby',
    patterns: [/\bruby\b/i, /\brails\b/i, /\bruby on rails\b/i],
    adjacent: ['Python', 'PostgreSQL', 'REST API'],
  },
  {
    canonical: 'PHP',
    patterns: [/\bphp\b/i, /\blaravel\b/i],
    adjacent: ['MySQL', 'REST API', 'JavaScript'],
  },
  {
    canonical: 'Kafka',
    patterns: [/\bkafka\b/i],
    adjacent: ['Redis', 'Node.js', 'Docker'],
  },
  {
    canonical: 'Elasticsearch',
    patterns: [/\belasticsearch\b/i, /\bopensearch\b/i],
    adjacent: ['PostgreSQL', 'Redis', 'Docker'],
  },
  {
    canonical: 'PyTorch',
    patterns: [/\bpytorch\b/i],
    adjacent: ['Python', 'TensorFlow', 'Gemini / LLM APIs'],
  },
  {
    canonical: 'TensorFlow',
    patterns: [/\btensorflow\b/i],
    adjacent: ['Python', 'PyTorch'],
  },
  {
    canonical: 'Figma',
    patterns: [/\bfigma\b/i],
    adjacent: ['CSS', 'Tailwind CSS', 'React'],
  },
  {
    canonical: 'Snowflake',
    patterns: [/\bsnowflake\b/i],
    adjacent: ['SQL', 'PostgreSQL', 'dbt'],
  },
  {
    canonical: 'dbt',
    patterns: [/\bdbt\b/i],
    adjacent: ['SQL', 'Snowflake', 'PostgreSQL'],
  },
];

const CANONICAL_LOOKUP = new Map<string, SkillDefinition>(
  SKILL_DICTIONARY.map((entry) => [entry.canonical.toLowerCase(), entry])
);

const STOPWORDS = new Set([
  'with', 'that', 'this', 'from', 'have', 'will', 'your', 'about', 'work',
  'team', 'experience', 'using', 'build', 'building', 'role', 'years', 'plus',
  'strong', 'good', 'able', 'into', 'they', 'their', 'what', 'when', 'where',
  'which', 'while', 'such', 'other', 'more', 'most', 'some', 'well', 'also',
  'only', 'both', 'each', 'over', 'high', 'full', 'stack', 'developer', 'engineer',
  'software', 'senior', 'junior', 'remote', 'company', 'product', 'platform',
  'design', 'develop', 'looking', 'join', 'must', 'nice', 'skills', 'code',
]);

export function normalizeSkillName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const direct = CANONICAL_LOOKUP.get(trimmed.toLowerCase());
  if (direct) return direct.canonical;
  for (const def of SKILL_DICTIONARY) {
    if (def.patterns.some((pattern) => pattern.test(trimmed))) {
      return def.canonical;
    }
  }
  return trimmed;
}

export function extractSkillsFromText(text: string): string[] {
  if (!text || !text.trim()) return [];
  const found: string[] = [];
  const seen = new Set<string>();
  for (const def of SKILL_DICTIONARY) {
    if (def.patterns.some((pattern) => pattern.test(text))) {
      if (!seen.has(def.canonical)) {
        seen.add(def.canonical);
        found.push(def.canonical);
      }
    }
  }
  return found;
}

function tokenizeDomainWords(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9+#./-]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 4 && !STOPWORDS.has(token));
  return new Set(tokens);
}

export function analyzeAtsAlignment(
  candidateSkills: string[],
  candidateCorpus: string,
  requiredSkillsInput: string[],
  niceToHaveSkillsInput: string[],
  rawJobText: string
): AtsMatchBreakdown {
  const verifiedSet = new Set<string>();
  for (const s of candidateSkills) {
    const norm = normalizeSkillName(s);
    if (norm) verifiedSet.add(norm);
  }
  for (const s of extractSkillsFromText(candidateCorpus)) {
    verifiedSet.add(s);
  }

  const normalizedReq = Array.from(
    new Set(requiredSkillsInput.map((s) => normalizeSkillName(s)).filter(Boolean))
  );
  const reqLower = new Set(normalizedReq.map((s) => s.toLowerCase()));

  const normalizedNice = Array.from(
    new Set(
      niceToHaveSkillsInput
        .map((s) => normalizeSkillName(s))
        .filter((s) => Boolean(s) && !reqLower.has(s.toLowerCase()))
    )
  );

  // Merge dictionary extraction from raw text if requiredSkills wasn't comprehensive
  const extractedRaw = extractSkillsFromText(rawJobText);
  const niceLower = new Set(normalizedNice.map((s) => s.toLowerCase()));
  for (const s of extractedRaw) {
    if (!reqLower.has(s.toLowerCase()) && !niceLower.has(s.toLowerCase())) {
      normalizedReq.push(s);
      reqLower.add(s.toLowerCase());
    }
  }

  const matchedSkills: string[] = [];
  const adjacentSet = new Set<string>();
  const missingRequiredSkills: string[] = [];
  const missingNiceToHaveSkills: string[] = [];

  const checkSkill = (skill: string, isRequired: boolean): number => {
    if (verifiedSet.has(skill)) {
      if (!matchedSkills.includes(skill)) matchedSkills.push(skill);
      return isRequired ? 1 : 0.5;
    }
    const def = CANONICAL_LOOKUP.get(skill.toLowerCase());
    const hasAdj = Boolean(def?.adjacent?.some((adj) => verifiedSet.has(adj)));
    if (hasAdj) {
      adjacentSet.add(skill);
      return isRequired ? 0.45 : 0.25;
    }
    if (isRequired) {
      missingRequiredSkills.push(skill);
    } else {
      missingNiceToHaveSkills.push(skill);
    }
    return 0;
  };

  let earnedWeight = 0;
  let totalWeight = 0;

  for (const req of normalizedReq) {
    totalWeight += 1;
    earnedWeight += checkSkill(req, true);
  }
  for (const nice of normalizedNice) {
    totalWeight += 0.5;
    earnedWeight += checkSkill(nice, false);
  }

  const candidateWords = tokenizeDomainWords(
    `${candidateCorpus} ${Array.from(verifiedSet).join(' ')}`
  );
  const jobWords = tokenizeDomainWords(rawJobText);
  let wordHits = 0;
  for (const word of jobWords) {
    if (candidateWords.has(word)) wordHits += 1;
  }
  const lexicalRatio =
    jobWords.size > 0 ? Math.min(1, wordHits / Math.min(jobWords.size, 35)) : 0;

  let fitScore = 0;
  if (verifiedSet.size === 0 && candidateCorpus.trim().length === 0) {
    fitScore = 0;
  } else if (totalWeight > 0) {
    const skillRatio = earnedWeight / totalWeight;
    fitScore = Math.round(
      Math.min(98, (skillRatio * 0.82 + lexicalRatio * 0.18) * 100)
    );
  } else {
    fitScore = Math.round(Math.min(90, lexicalRatio * 100));
  }

  const readinessBase =
    totalWeight > 0 ? (matchedSkills.length / Math.max(1, normalizedReq.length)) * 50 : lexicalRatio * 40;
  const completenessBonus =
    (candidateCorpus.trim().length > 120 ? 25 : 10) +
    (verifiedSet.size >= 5 ? 20 : verifiedSet.size * 3);
  const atsReadinessScore = Math.max(
    18,
    Math.min(98, Math.round(readinessBase + completenessBonus))
  );

  const adjacentSkills = Array.from(adjacentSet);
  const formattingNotes: string[] = [
    'Use single-column layout with standard ATS section headings: Summary, Experience, Projects, Technical Skills, Education.',
  ];
  if (matchedSkills.length > 0) {
    formattingNotes.push(
      `Lead Technical Skills and Project highlights with exact matched terms: ${matchedSkills
        .slice(0, 6)
        .join(', ')}.`
    );
  }
  if (adjacentSkills.length > 0) {
    formattingNotes.push(
      `Highlight transferable context for adjacent terms (${adjacentSkills.join(
        ', '
      )}) without claiming unverified production experience.`
    );
  }
  if (missingRequiredSkills.length > 0) {
    formattingNotes.push(
      `Excluded ${missingRequiredSkills.length} unverified required skill(s) (${missingRequiredSkills
        .slice(0, 4)
        .join(', ')}) to avoid fabricated claims.`
    );
  }

  return {
    fitScore,
    atsReadinessScore,
    matchedSkills,
    adjacentSkills,
    missingRequiredSkills,
    missingNiceToHaveSkills,
    formattingNotes,
  };
}

export function getSkillAdjacentList(skill: string): string[] {
  const def = CANONICAL_LOOKUP.get(skill.trim().toLowerCase());
  return def?.adjacent ? [...def.adjacent] : [];
}

export function getFitTier(score: number): { tier: FitTier; label: string } {
  if (score >= 80) return { tier: 'strong', label: 'Strong Fit' };
  if (score >= 65) return { tier: 'good', label: 'Good Fit' };
  if (score >= 45) return { tier: 'partial', label: 'Partial Fit' };
  return { tier: 'stretch', label: 'Stretch Fit' };
}

export function detectRequiredYearsExperience(text: string): number | undefined {
  if (!text || !text.trim()) return undefined;
  const regex =
    /\b(\d{1,2})\+?\s*(?:to|-|–|—)?\s*(?:\d{1,2})?\s*\+?\s*years?(?:\s+of)?(?:\s+(?:professional|production|commercial|relevant|hands-on|industry|practical|software|engineering|development|full[\s-]?stack|front[\s-]?end|back[\s-]?end))*\s+(?:experience|in\s+software|in\s+web|building|developing|engineering)\b/gi;

  let minYears: number | undefined;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const val = Number(match[1]);
    if (Number.isInteger(val) && val >= 1 && val <= 15) {
      if (minYears === undefined || val < minYears) {
        minYears = val;
      }
    }
  }
  return minYears;
}

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  sept: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

function parseYearMonthToken(
  rawMonth: string | undefined,
  rawYear: string | undefined,
  defaultMonth: number
): number | null {
  if (!rawYear) return null;
  const year = Number(rawYear);
  if (!Number.isInteger(year) || year < 1970 || year > 2100) return null;
  const monthKey = rawMonth?.toLowerCase().replace(/\.$/, '');
  const month = monthKey && monthKey in MONTH_INDEX ? MONTH_INDEX[monthKey]! : defaultMonth;
  return year * 12 + month;
}

export function estimateCandidateYearsExperience(
  profile?: CandidateProfile | null,
  referenceDate = new Date()
): number | undefined {
  if (!profile || profile.experiences.length === 0) return undefined;

  const nowMonths =
    referenceDate.getUTCFullYear() * 12 + referenceDate.getUTCMonth();
  const intervals: Array<[number, number]> = [];
  const rangeRe =
    /\b(?:(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+)?((?:19|20)\d{2})\s*[–—-]\s*(?:(?:(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+)?((?:19|20)\d{2})|(present|current|now|ongoing))\b/gi;

  for (const exp of profile.experiences) {
    if (!exp.period) continue;
    rangeRe.lastIndex = 0;
    const match = rangeRe.exec(exp.period);
    if (!match) continue;

    const start = parseYearMonthToken(match[1], match[2], 0);
    let end: number | null = null;
    if (match[5]) {
      end = nowMonths;
    } else if (match[4]) {
      end = parseYearMonthToken(match[3], match[4], 11) ?? null;
      if (end !== null) end += 1;
    }

    if (start !== null && end !== null && end >= start) {
      intervals.push([start, Math.max(start + 1, end)]);
    }
  }

  if (intervals.length === 0) return undefined;

  intervals.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [intervals[0]!];
  for (let i = 1; i < intervals.length; i += 1) {
    const cur = intervals[i]!;
    const last = merged[merged.length - 1]!;
    if (cur[0] <= last[1]) {
      last[1] = Math.max(last[1], cur[1]);
    } else {
      merged.push(cur);
    }
  }

  const totalMonths = merged.reduce((sum, [s, e]) => sum + Math.max(1, e - s), 0);
  return Math.round((totalMonths / 12) * 10) / 10;
}

export interface BuildTransparentMatchInput {
  profile?: CandidateProfile | null;
  jobTitle: string;
  company?: string;
  location?: string;
  workMode?: WorkMode;
  employmentType?: EmploymentType;
  seniority?: SeniorityLevel;
  requiredYearsExperience?: number;
  rawText?: string;
  matchedFilters?: string[];
  ats: AtsMatchBreakdown;
}

export function buildTransparentMatchBreakdown(
  input: BuildTransparentMatchInput
): TransparentMatchBreakdown {
  const {
    profile,
    jobTitle,
    workMode,
    requiredYearsExperience: explicitYears,
    rawText,
    matchedFilters = [],
    ats,
  } = input;

  const { tier: fitTier, label: fitLabel } = getFitTier(ats.fitScore);
  const verifiedSkillsSet = new Set<string>();
  if (profile) {
    for (const s of profile.skills) {
      const norm = normalizeSkillName(s);
      if (norm) verifiedSkillsSet.add(norm);
    }
    const corpus = [
      profile.summary,
      ...profile.experiences.flatMap((e) => [e.role, ...e.bullets]),
      ...profile.projects.flatMap((p) => [
        p.name,
        p.description,
        ...p.technologies,
        ...p.highlights,
      ]),
    ].join('\n');
    for (const s of extractSkillsFromText(corpus)) {
      verifiedSkillsSet.add(s);
    }
  }

  const adjacentBridges = ats.adjacentSkills.map((skill) => {
    const supportedBy = getSkillAdjacentList(skill).filter((adj) =>
      verifiedSkillsSet.has(adj)
    );
    return {
      skill,
      supportedBy: supportedBy.length > 0 ? supportedBy : ats.matchedSkills.slice(0, 2),
    };
  });

  const matchedLower = new Set(ats.matchedSkills.map((s) => s.toLowerCase()));
  const evidenceHighlights: TransparentMatchBreakdown['evidenceHighlights'] = [];

  if (profile) {
    const rankedExp = [...profile.experiences]
      .map((exp) => {
        const hay = `${exp.role} ${exp.bullets.join(' ')}`.toLowerCase();
        const hits = ats.matchedSkills.filter((s) => hay.includes(s.toLowerCase()));
        const cleanRole = stripTrailingPlaceholderCompany(exp.role);
        const cleanCompany = isPlaceholderCompany(exp.company) ? '' : exp.company;
        return {
          label: cleanCompany ? `${cleanRole} — ${cleanCompany}` : cleanRole,
          source: 'experience' as const,
          matchedSkills: hits,
        };
      })
      .filter((item) => item.matchedSkills.length > 0)
      .sort((a, b) => b.matchedSkills.length - a.matchedSkills.length);

    const rankedProj = [...profile.projects]
      .map((proj) => {
        const hay = `${proj.name} ${proj.description} ${proj.technologies.join(' ')} ${proj.highlights.join(' ')}`.toLowerCase();
        const hits = Array.from(
          new Set([
            ...proj.technologies.filter((t) => matchedLower.has(t.toLowerCase())),
            ...ats.matchedSkills.filter((s) => hay.includes(s.toLowerCase())),
          ])
        );
        return {
          label: proj.name,
          source:
            proj.source === 'github' || proj.source === 'merged'
              ? ('github' as const)
              : ('project' as const),
          matchedSkills: hits,
          url: proj.url,
        };
      })
      .filter((item) => item.matchedSkills.length > 0)
      .sort((a, b) => b.matchedSkills.length - a.matchedSkills.length);

    evidenceHighlights.push(...rankedExp.slice(0, 2), ...rankedProj.slice(0, 2));
  }

  const requiredYearsExperience =
    explicitYears ?? (rawText ? detectRequiredYearsExperience(rawText) : undefined);
  const verifiedYearsExperience = estimateCandidateYearsExperience(profile);

  let experienceGapNote: string | undefined;
  if (requiredYearsExperience !== undefined) {
    if (verifiedYearsExperience !== undefined) {
      if (verifiedYearsExperience + 0.5 < requiredYearsExperience) {
        experienceGapNote = `Role asks for ${requiredYearsExperience}+ years; verified resume timeline shows ~${verifiedYearsExperience} years.`;
      }
    } else {
      experienceGapNote = `Role asks for ${requiredYearsExperience}+ years; verify exact timeline coverage against your experience entries.`;
    }
  }

  const whyItFits: string[] = [];
  if (ats.matchedSkills.length > 0) {
    whyItFits.push(
      `Verified stack match (${ats.matchedSkills.length}): ${ats.matchedSkills
        .slice(0, 6)
        .join(', ')}.`
    );
  }
  if (evidenceHighlights.length > 0) {
    whyItFits.push(
      `Backed by verified ${evidenceHighlights
        .slice(0, 2)
        .map((e) => e.label)
        .join(' & ')}.`
    );
  }
  if (adjacentBridges.length > 0) {
    whyItFits.push(
      `Transferable coverage for ${adjacentBridges
        .slice(0, 3)
        .map((b) =>
          b.supportedBy.length > 0
            ? `${b.skill} (via ${b.supportedBy.slice(0, 2).join(', ')})`
            : b.skill
        )
        .join('; ')}.`
    );
  }
  if (matchedFilters.length > 0) {
    whyItFits.push(`Matches active search filters: ${matchedFilters.join(' · ')}.`);
  } else if (workMode && workMode !== 'unspecified') {
    whyItFits.push(`Work arrangement: ${workMode} role matching ${jobTitle}.`);
  }
  if (
    requiredYearsExperience !== undefined &&
    verifiedYearsExperience !== undefined &&
    verifiedYearsExperience + 0.5 >= requiredYearsExperience
  ) {
    whyItFits.push(
      `Verified experience (~${verifiedYearsExperience} yrs) meets the ${requiredYearsExperience}+ year requirement.`
    );
  }

  const whatsMissing: string[] = [];
  if (ats.missingRequiredSkills.length > 0) {
    whatsMissing.push(
      `Missing required skills (excluded from tailored CV): ${ats.missingRequiredSkills
        .slice(0, 6)
        .join(', ')}.`
    );
  }
  if (ats.missingNiceToHaveSkills.length > 0) {
    whatsMissing.push(
      `Optional nice-to-have skills not verified: ${ats.missingNiceToHaveSkills
        .slice(0, 4)
        .join(', ')}.`
    );
  }
  if (experienceGapNote) {
    whatsMissing.push(experienceGapNote);
  }
  if (ats.matchedSkills.length === 0) {
    whatsMissing.push(
      'No direct verified skill overlap detected yet — check Candidate Grounding or job requirements.'
    );
  }

  return {
    fitTier,
    fitLabel,
    whyItFits,
    whatsMissing,
    adjacentBridges,
    evidenceHighlights: evidenceHighlights.slice(0, 4),
    requiredYearsExperience,
    verifiedYearsExperience,
    experienceGapNote,
  };
}

export function escapeLatex(value: string): string {
  return value
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/&/g, '\\&')
    .replace(/%/g, '\\%')
    .replace(/\$/g, '\\$')
    .replace(/#/g, '\\#')
    .replace(/_/g, '\\_')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}');
}

const PLACEHOLDER_COMPANY_RE =
  /^(?:company(?:\s+name)?|your\s+company|\[company\]|verified\s+experience|unknown\s+company|employer|organization|hiring\s+team|n\/a|none|tbd|-+)$/i;

export function isPlaceholderCompany(company?: string): boolean {
  const trimmed = company?.trim();
  return !trimmed || PLACEHOLDER_COMPANY_RE.test(trimmed);
}

export function stripTrailingPlaceholderCompany(value: string): string {
  if (!value) return '';
  return value
    .replace(
      /\s*(?:[—–\-|])\s*(?:Company(?:\s+Name)?|Your\s+Company|\[Company\]|Verified\s+Experience|Unknown\s+Company|Employer|Organization|N\/A)\s*$/i,
      ''
    )
    .replace(/\s*[—–|]+\s*$/g, '')
    .replace(/\s+-\s*$/g, '')
    .trim();
}

export function normalizeInlinePunctuation(text: string): string {
  if (!text) return '';
  const urls: string[] = [];
  const masked = text.replace(/https?:\/\/[^\s)>\]"']+/gi, (match) => {
    const idx = urls.length;
    urls.push(match);
    return `\uE000URL${idx}\uE001`;
  });

  const cleaned = masked
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,;!?])/g, '$1')
    .replace(/\s+:(?=\s|$)/g, ':')
    .replace(/\s+\.(?!NET\b|net\b|js\b|ts\b|tsx\b|jsx\b|env\b|md\b|pdf\b|tex\b|json\b)/g, '.')
    .replace(/([(\[])\s+/g, '$1')
    .replace(/\s+([)\]])/g, '$1')
    .replace(/,\s*,+/g, ',')
    .replace(/,\s*\./g, '.')
    .replace(/(?<!\.)\.\.(?!\.)/g, '.')
    .replace(/\bB\.\s*Sc\.?(?=\s|,|$)/gi, 'B.Sc.')
    .replace(/\bM\.\s*Sc\.?(?=\s|,|$)/gi, 'M.Sc.')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  return cleaned.replace(/\uE000URL(\d+)\uE001/g, (_m, i: string) => {
    return urls[Number(i)] ?? '';
  });
}

const BOILERPLATE_README_HEADINGS =
  /^(?:table of contents|contents|installation|setup|getting started(?: with create react app)?|usage|development(?: and build commands)?|build commands|deployment|deploy on vercel|learn more|scripts|environment variables|api reference|contributing|credits(?: and acknowledgments)?|acknowledgments|license|project overview|overview|features|tech stack|screenshots?|react\s*\+\s*vite|vite\s*\+\s*react|create react app)$/i;

const BOILERPLATE_README_LINES =
  /^(?:this template provides a minimal setup to get react working in vite|currently,\s*two official plugins are available)/i;

function stripMarkdownInlineForSummary(line: string): string {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanReadmeText(raw: string, repoName?: string): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  const withoutBlocks = raw
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/```[\s\S]*?```/g, '\n')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/<[^>]+>/g, ' ');

  const lines = withoutBlocks.replace(/\r\n/g, '\n').split('\n');
  const entries: Array<{ text: string; isHeading: boolean }> = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || /^[-*_]{3,}$/.test(trimmed)) continue;

    const headingMatch = trimmed.match(/^#{1,6}\s+(.*)$/);
    const isHeading = Boolean(headingMatch);
    let text = headingMatch ? headingMatch[1] ?? '' : trimmed;
    text = text.replace(/^>\s*/, '').replace(/^[-*•+]\s+/, '');
    text = stripMarkdownInlineForSummary(text);
    text = normalizeInlinePunctuation(text);

    if (!text) continue;
    if (isHeading && BOILERPLATE_README_HEADINGS.test(text)) continue;
    if (!isHeading && BOILERPLATE_README_LINES.test(text)) continue;
    if (/^https?:\/\/\S+$/i.test(text)) continue;

    entries.push({ text, isHeading });
  }

  if (entries.length === 0) return undefined;

  const repoKey = repoName?.toLowerCase().replace(/[^a-z0-9]/g, '') || '';
  const parts: string[] = [];

  for (let i = 0; i < entries.length; i += 1) {
    const cur = entries[i];
    if (!cur) continue;
    const next = entries[i + 1];

    if (cur.isHeading && next) {
      const curLower = cur.text.toLowerCase();
      const nextLower = next.text.toLowerCase();
      if (nextLower.startsWith(curLower)) {
        continue;
      }
      const curCompact = curLower.replace(/[^a-z0-9]/g, '');
      if (
        repoKey &&
        i === 0 &&
        (curCompact === repoKey || curCompact.startsWith(repoKey)) &&
        entries.length > 1
      ) {
        continue;
      }
    }

    if (cur.isHeading && next && !/[.!?:—–-]$/.test(cur.text)) {
      if (!/[—–-]/.test(cur.text) && cur.text.length <= 64) {
        parts.push(`${cur.text} —`);
      } else {
        parts.push(`${cur.text}.`);
      }
    } else {
      parts.push(cur.text);
    }
  }

  const joined = normalizeInlinePunctuation(parts.join(' '));
  return joined ? truncateAtWordBoundary(joined, 380) : undefined;
}

const PERIOD_HINT_RE =
  /(?:(?:19|20)\d{2}|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{4}\b|\b(?:present|current|ongoing|in\s+progress|pursuing|expected|uncompleted|incomplete|enrolled|candidate|discontinued|paused|semester\s+\d+|year\s+\d+)\b)/i;

const ONGOING_EDUCATION_RE =
  /(?:\b(?:present|current|ongoing|in\s+progress|pursuing|expected|uncompleted|incomplete|enrolled|candidate|discontinued|paused)\b|(?:19|20)\d{2}\s*[–—-]\s*$)/i;

export function isOngoingOrIncompleteEducation(edu: VerifiedEducation): boolean {
  const combined = `${edu.period || ''} ${edu.degree || ''} ${edu.details || ''}`.trim();
  return Boolean(combined && ONGOING_EDUCATION_RE.test(combined));
}

const LOCATION_HINT_RE =
  /^(?:remote|hybrid|on-?site|worldwide|global|[A-Za-z .'-]+,\s*[A-Za-z .'-]+)$/i;

const DEGREE_HINT_RE =
  /\b(?:b\.?\s*sc\.?|bsc|b\.?\s*tech|btech|b\.?\s*e\.?|b\.?\s*a\.?|b\.?\s*s\.?|m\.?\s*sc\.?|msc|m\.?\s*tech|m\.?\s*s\.?|m\.?\s*a\.?|mba|ph\.?\s*d|bachelor(?:'s)?|master(?:'s)?|diploma|associate|hsc|ssc|higher\s+secondary|secondary\s+school)\b/i;

const INSTITUTION_HINT_RE =
  /\b(?:university|institute|college|school|academy|polytechnic|faculty|department)\b/i;

function looksLikePeriodSegment(segment: string): boolean {
  const s = segment.trim();
  if (!s || s.length > 52) return false;
  return PERIOD_HINT_RE.test(s) && !DEGREE_HINT_RE.test(s);
}

function looksLikeLocationSegment(segment: string): boolean {
  const s = segment.trim();
  if (!s || s.length > 48) return false;
  if (/\b(?:inc|ltd|llc|corp|labs|systems|technologies|solutions|studio)\b/i.test(s)) {
    return false;
  }
  return LOCATION_HINT_RE.test(s);
}

const DATE_RANGE_RE =
  /\b(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+)?(?:19|20)\d{2}\s*[–—-]\s*(?:(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+)?(?:19|20)\d{2}|present|current|ongoing|now|in\s+progress|pursuing|uncompleted|incomplete|expected(?:\s+\d{4})?)?(?=\s|[)|,;]|$)/gi;

function splitResumeHeadingSegments(line: string): string[] {
  const normalized = line
    .replace(/^#+\s*/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .trim();

  const maskedRanges: string[] = [];
  const masked = normalized.replace(DATE_RANGE_RE, (match) => {
    const idx = maskedRanges.length;
    maskedRanges.push(match);
    return `\uE002DR${idx}\uE003`;
  });

  return masked
    .split(/\s*\|\s*|\s+[—–-]\s+/)
    .map((p) =>
      p
        .replace(/\uE002DR(\d+)\uE003/g, (_m, i: string) => maskedRanges[Number(i)] ?? '')
        .trim()
    )
    .filter(Boolean);
}

function extractTrailingParenMeta(segment: string): {
  main: string;
  meta: string[];
} {
  const match = segment.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  if (!match?.[1] || !match[2]) {
    return { main: segment.trim(), meta: [] };
  }
  const inner = match[2].trim();
  if (looksLikePeriodSegment(inner) || looksLikeLocationSegment(inner)) {
    return {
      main: match[1].trim(),
      meta: inner
        .split(/\s*\|\s*/)
        .map((m) => m.trim())
        .filter(Boolean),
    };
  }
  return { main: segment.trim(), meta: [] };
}

export function parseExperienceSection(lines: string[]): VerifiedExperience[] {
  const experiences: VerifiedExperience[] = [];
  let curExp: VerifiedExperience | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^[-*•]\s+/.test(line)) {
      const bullet = normalizeInlinePunctuation(line.replace(/^[-*•]\s+/, '').trim());
      if (!curExp) {
        curExp = {
          id: `exp-${experiences.length + 1}`,
          role: 'Software Developer',
          company: '',
          period: '',
          bullets: [],
        };
        experiences.push(curExp);
      }
      if (bullet) curExp.bullets.push(bullet);
      continue;
    }

    const segments = splitResumeHeadingSegments(line);
    if (segments.length === 0) continue;

    // Merge two-line PDF headings (e.g. role on line 1, company/period/location on line 2)
    const isShortMetadataContinuation =
      curExp !== null &&
      curExp.bullets.length === 0 &&
      line.length <= 80 &&
      (!curExp.company || !curExp.period) &&
      (segments.some((s) => looksLikePeriodSegment(s)) ||
        segments.some((s) => looksLikeLocationSegment(s)) ||
        (segments.length === 1 && !curExp.company && line.length <= 45));

    if (isShortMetadataContinuation && curExp) {
      for (const seg of segments) {
        const { main, meta } = extractTrailingParenMeta(seg);
        for (const token of [main, ...meta].filter(Boolean)) {
          if (looksLikePeriodSegment(token) && !curExp.period) {
            curExp.period = normalizeInlinePunctuation(token);
          } else if (looksLikeLocationSegment(token) && !curExp.location) {
            curExp.location = normalizeInlinePunctuation(token);
          } else if (!curExp.company && !isPlaceholderCompany(token)) {
            curExp.company = normalizeInlinePunctuation(token);
          } else if (!curExp.location) {
            curExp.location = normalizeInlinePunctuation(token);
          }
        }
      }
      continue;
    }

    const first = extractTrailingParenMeta(segments[0] || '');
    const role = stripTrailingPlaceholderCompany(
      normalizeInlinePunctuation(first.main || line.replace(/^#+\s*/, '').trim())
    );
    let company = '';
    let period = '';
    let location: string | undefined;

    const remainingTokens: string[] = [...first.meta];
    for (const seg of segments.slice(1)) {
      const parsed = extractTrailingParenMeta(seg);
      if (parsed.main) remainingTokens.push(parsed.main);
      remainingTokens.push(...parsed.meta);
    }

    for (const token of remainingTokens) {
      if (looksLikePeriodSegment(token) && !period) {
        period = normalizeInlinePunctuation(token);
      } else if (looksLikeLocationSegment(token) && !location) {
        location = normalizeInlinePunctuation(token);
      } else if (!company && !isPlaceholderCompany(token)) {
        company = stripTrailingPlaceholderCompany(normalizeInlinePunctuation(token));
      } else if (!location && !isPlaceholderCompany(token)) {
        location = normalizeInlinePunctuation(token);
      }
    }

    curExp = {
      id: `exp-${experiences.length + 1}`,
      role,
      company,
      period,
      location,
      bullets: [],
    };
    experiences.push(curExp);
  }

  return experiences;
}

export function normalizeEducationPeriod(raw: string): string {
  const cleaned = normalizeInlinePunctuation(raw)
    .replace(/\s*[–—-]\s*$/, ' – Ongoing')
    .replace(
      /(\b(?:19|20)\d{2})\s*[–—-]\s*(present|current|ongoing|now|in\s+progress|pursuing|uncompleted|incomplete|expected(?:\s+(?:19|20)\d{2})?)/gi,
      '$1 – $2'
    )
    .trim();
  return cleaned;
}

export function guardEducationClaims(
  text: string,
  education: VerifiedEducation[]
): { text: string; fixed: boolean } {
  if (!text || education.length === 0) return { text, fixed: false };
  const hasOngoing = education.some((edu) => isOngoingOrIncompleteEducation(edu));
  const hasCompleted = education.some((edu) => !isOngoingOrIncompleteEducation(edu));
  if (!hasOngoing || hasCompleted) return { text, fixed: false };

  let fixed = false;
  const guarded = text.replace(
    /\b(?:graduated with|completed my|earned my|completed a|graduated in)\b/gi,
    (match) => {
      fixed = true;
      return /\bwith\b/i.test(match)
        ? 'pursuing'
        : /\bin\b/i.test(match)
          ? 'enrolled in'
          : 'pursuing my';
    }
  );
  return { text: normalizeInlinePunctuation(guarded), fixed };
}

export function parseEducationSection(lines: string[]): VerifiedEducation[] {
  const education: VerifiedEducation[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const isBullet = /^[-*•]\s+/.test(trimmed);
    const cleaned = trimmed
      .replace(/^[-*•#]+\s*/, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .trim();

    if (!cleaned) continue;

    const looksLikeDegree = DEGREE_HINT_RE.test(cleaned);
    const last = education[education.length - 1];

    // Treat non-degree bullet or continuation line as details/metadata on previous entry
    if (last && !looksLikeDegree) {
      if (isBullet) {
        const detail = normalizeInlinePunctuation(cleaned);
        last.details = last.details ? `${last.details}; ${detail}` : detail;
        continue;
      }

      const contParts = splitResumeHeadingSegments(cleaned);
      let consumed = false;
      for (const seg of contParts) {
        const { main, meta } = extractTrailingParenMeta(seg);
        for (const token of [main, ...meta].filter(Boolean)) {
          if (looksLikePeriodSegment(token)) {
            if (!last.period) {
              last.period = normalizeEducationPeriod(token);
              consumed = true;
            } else if (
              /^(?:19|20)\d{2}$/.test(last.period.trim()) &&
              ONGOING_EDUCATION_RE.test(token)
            ) {
              last.period = `${last.period.trim()} – ${normalizeEducationPeriod(token)}`;
              consumed = true;
            } else {
              const detail = normalizeInlinePunctuation(token);
              last.details = last.details ? `${last.details}; ${detail}` : detail;
              consumed = true;
            }
          } else if (
            !last.institution &&
            (INSTITUTION_HINT_RE.test(token) || (!looksLikePeriodSegment(token) && token.length <= 80))
          ) {
            last.institution = normalizeInlinePunctuation(token.replace(/,\s*$/, ''));
            consumed = true;
          } else {
            const detail = normalizeInlinePunctuation(token);
            last.details = last.details ? `${last.details}; ${detail}` : detail;
            consumed = true;
          }
        }
      }
      if (consumed) continue;
    }

    // Parse a new education entry line
    const parenExtracted = extractTrailingParenMeta(cleaned);
    let baseText = parenExtracted.main;
    let period = parenExtracted.meta.find((m) => looksLikePeriodSegment(m)) || '';

    const segments = splitResumeHeadingSegments(baseText);
    let degree = '';
    let institution = '';
    const extraDetails: string[] = [];

    if (segments.length === 1) {
      // Handle "B.Sc. in Computer Science, Daffodil International University"
      const commaParts = (segments[0] || baseText)
        .split(/,\s+/)
        .map((p) => p.trim())
        .filter(Boolean);
      if (commaParts.length >= 2 && DEGREE_HINT_RE.test(commaParts[0] || '')) {
        degree = commaParts[0] || '';
        const rest = commaParts.slice(1);
        for (const part of rest) {
          if (looksLikePeriodSegment(part) && !period) {
            period = part;
          } else if (!institution) {
            institution = part;
          } else {
            extraDetails.push(part);
          }
        }
      } else {
        degree = segments[0] || baseText;
      }
    } else {
      degree = segments[0] || baseText;
      for (const seg of segments.slice(1)) {
        const sub = extractTrailingParenMeta(seg);
        for (const token of [sub.main, ...sub.meta].filter(Boolean)) {
          if (looksLikePeriodSegment(token) && !period) {
            period = token;
          } else if (!institution && !isPlaceholderCompany(token)) {
            institution = token;
          } else {
            extraDetails.push(token);
          }
        }
      }
    }

    education.push({
      id: `edu-${education.length + 1}`,
      degree: normalizeInlinePunctuation(degree).replace(/,\s*$/, ''),
      institution: normalizeInlinePunctuation(institution).replace(/,\s*$/, ''),
      period: period ? normalizeEducationPeriod(period) : '',
      details:
        extraDetails.length > 0
          ? normalizeInlinePunctuation(extraDetails.join('; '))
          : undefined,
    });
  }

  return education;
}

export function sanitizeResumeMarkdown(markdown: string): string {
  if (!markdown || !markdown.trim()) return markdown;
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let section = 'header';

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      out.push('');
      continue;
    }

    if (/^#{1,6}\s*$/.test(trimmed)) {
      continue;
    }

    if (trimmed.startsWith('## ')) {
      const cleanHeading = stripTrailingPlaceholderCompany(
        normalizeInlinePunctuation(trimmed.slice(3).trim())
      ).replace(/[,:;]+$/, '').trim();
      if (!cleanHeading) continue;
      const heading = cleanHeading.toLowerCase();
      if (heading.includes('experience')) section = 'experience';
      else if (heading.includes('project')) section = 'projects';
      else if (heading.includes('education')) section = 'education';
      else if (heading.includes('skill')) section = 'skills';
      else if (heading.includes('summary')) section = 'summary';
      else section = 'other';
      out.push(`## ${cleanHeading}`);
      continue;
    }

    if (trimmed.startsWith('# ')) {
      const cleanTitle = normalizeInlinePunctuation(trimmed.slice(2)).trim();
      if (!cleanTitle) continue;
      out.push(`# ${cleanTitle}`);
      continue;
    }

    if (trimmed.startsWith('### ')) {
      let heading = trimmed
        .slice(4)
        .replace(
          /\s+[—–-]\s+(?:Company(?:\s+Name)?|Your\s+Company|\[Company\]|Verified\s+Experience|Unknown\s+Company|Employer|Organization|N\/A)(?=\s*(?:\(|$))/gi,
          ''
        )
        .replace(/\(\s*\)/g, '')
        .trim();
      heading = stripTrailingPlaceholderCompany(normalizeInlinePunctuation(heading))
        .replace(/[,:;]+$/, '')
        .trim();
      if (!heading) continue;
      out.push(`### ${heading}`);
      continue;
    }

    const bulletMatch = rawLine.match(/^(\s*[-*]\s+)(.*)$/);
    if (bulletMatch) {
      const prefix = bulletMatch[1] || '- ';
      let content = bulletMatch[2] || '';
      if (section === 'education') {
        content = content
          .replace(/\*\*([^*]+)\*\*\s*,\s*(?=\(|$)/g, '**$1** ')
          .replace(/,\s*(\([^)]+\))\s*$/g, ' $1')
          .replace(/\(\s*(\d{4})\s*[–—-]\s*\)/g, '($1 – Ongoing)')
          .replace(/,\s*$/g, '');
      } else if (section === 'experience') {
        content = stripTrailingPlaceholderCompany(content);
      }
      content = normalizeInlinePunctuation(content);
      if (!content) continue;
      out.push(`${prefix}${content}`);
      continue;
    }

    const cleanedLine =
      section === 'experience' || section === 'education' || section === 'header'
        ? stripTrailingPlaceholderCompany(normalizeInlinePunctuation(trimmed))
        : normalizeInlinePunctuation(trimmed);
    if (cleanedLine) {
      out.push(cleanedLine);
    }
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function extractCandidateNameFromMarkdown(markdown: string): string | undefined {
  for (const line of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith('# ')) {
      const name = stripMarkdownInlineForSummary(trimmed.slice(2)).trim();
      if (name) return name;
    }
  }
  return undefined;
}

function toFilenameToken(raw: string, maxLen: number): string {
  const cleaned = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned;
  const sliced = cleaned.slice(0, maxLen);
  const lastUnderscore = sliced.lastIndexOf('_');
  const boundary =
    lastUnderscore >= Math.floor(maxLen * 0.55)
      ? sliced.slice(0, lastUnderscore)
      : sliced;
  return boundary.replace(/_+$/g, '');
}

export function buildResumeFilename(
  candidateName?: string,
  company?: string,
  role?: string,
  ext = 'pdf'
): string {
  const nameToken = toFilenameToken(candidateName || 'Candidate', 36) || 'Candidate';
  const safeCompany = isPlaceholderCompany(company) ? '' : company || '';
  const companyToken = toFilenameToken(safeCompany, 30);
  const roleToken = toFilenameToken(role || '', 36);
  const safeExt = ext.replace(/^\./, '').toLowerCase() || 'pdf';

  const parts = [nameToken, companyToken, roleToken, 'Resume'].filter(Boolean);
  return `${parts.join('_')}.${safeExt}`;
}

export interface AtsBuildInput {
  profile: CandidateProfile;
  tailoredSummary: string;
  rankedProjects: VerifiedProject[];
  rankedSkills: string[];
}

function getContactParts(profile: CandidateProfile): string[] {
  const parts: string[] = [];
  if (profile.email) parts.push(profile.email);
  if (profile.phone) parts.push(profile.phone);
  if (profile.location) parts.push(profile.location);
  if (profile.githubUrl) parts.push(profile.githubUrl);
  for (const link of profile.links) {
    if (link && !parts.includes(link)) parts.push(link);
  }
  return parts.slice(0, 5);
}

export function buildAtsMarkdown(input: AtsBuildInput): string {
  const { profile, tailoredSummary, rankedProjects, rankedSkills } = input;
  const lines: string[] = [];
  const contacts = getContactParts(profile);

  lines.push(`# ${normalizeInlinePunctuation(profile.fullName)}`);
  if (contacts.length > 0) lines.push(contacts.join(' | '));
  lines.push('');

  lines.push('## Summary');
  lines.push(normalizeInlinePunctuation(tailoredSummary.trim() || profile.summary));
  lines.push('');

  if (profile.experiences.length > 0) {
    lines.push('## Experience');
    for (const exp of profile.experiences) {
      const role = stripTrailingPlaceholderCompany(normalizeInlinePunctuation(exp.role));
      const cleanCompany = stripTrailingPlaceholderCompany(
        normalizeInlinePunctuation(exp.company)
      );
      const company = isPlaceholderCompany(cleanCompany) ? '' : cleanCompany;
      const meta = [exp.period, exp.location]
        .map((m) => normalizeInlinePunctuation(m || ''))
        .filter(Boolean)
        .join(' | ');
      const title = company ? `${role} — ${company}` : role;
      lines.push(`### ${title}${meta ? ` (${meta})` : ''}`);
      for (const bullet of exp.bullets) {
        const cleanBullet = normalizeInlinePunctuation(bullet);
        if (cleanBullet) lines.push(`- ${cleanBullet}`);
      }
      lines.push('');
    }
  }

  if (rankedProjects.length > 0) {
    lines.push('## Projects');
    for (const proj of rankedProjects.slice(0, 5)) {
      const techLine =
        proj.technologies.length > 0
          ? ` | ${proj.technologies.slice(0, 6).join(', ')}`
          : '';
      lines.push(
        proj.url
          ? `### [${proj.name}](${proj.url})${techLine}`
          : `### ${proj.name}${techLine}`
      );
      const rawBullets =
        proj.highlights.length > 0
          ? proj.highlights
          : proj.description
            ? [proj.description]
            : [];
      const uniqueBullets = Array.from(
        new Set(rawBullets.map((b) => normalizeInlinePunctuation(b)).filter(Boolean))
      );
      for (const bullet of uniqueBullets.slice(0, 4)) lines.push(`- ${bullet}`);
      lines.push('');
    }
  }

  if (rankedSkills.length > 0) {
    lines.push('## Technical Skills');
    lines.push(rankedSkills.join(', '));
    lines.push('');
  }

  if (profile.education.length > 0) {
    lines.push('## Education');
    for (const edu of profile.education) {
      const degree = normalizeInlinePunctuation(edu.degree).replace(/,\s*$/, '');
      const institution = normalizeInlinePunctuation(edu.institution).replace(/,\s*$/, '');
      const period = edu.period ? normalizeEducationPeriod(edu.period) : '';
      const heading = institution ? `**${degree}**, ${institution}` : `**${degree}**`;
      lines.push(`- ${heading}${period ? ` (${period})` : ''}`);
      if (edu.details) {
        const cleanDetails = normalizeInlinePunctuation(edu.details);
        if (cleanDetails) lines.push(`  - ${cleanDetails}`);
      }
    }
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

export function buildAtsPlainText(input: AtsBuildInput): string {
  const { profile, tailoredSummary, rankedProjects, rankedSkills } = input;
  const lines: string[] = [];
  const contacts = getContactParts(profile);

  lines.push(normalizeInlinePunctuation(profile.fullName).toUpperCase());
  if (contacts.length > 0) lines.push(contacts.join(' | '));
  lines.push('');

  lines.push('SUMMARY');
  lines.push(normalizeInlinePunctuation(tailoredSummary.trim() || profile.summary));
  lines.push('');

  if (profile.experiences.length > 0) {
    lines.push('EXPERIENCE');
    for (const exp of profile.experiences) {
      const role = stripTrailingPlaceholderCompany(normalizeInlinePunctuation(exp.role));
      const cleanCompany = stripTrailingPlaceholderCompany(
        normalizeInlinePunctuation(exp.company)
      );
      const company = isPlaceholderCompany(cleanCompany) ? '' : cleanCompany;
      const meta = [exp.period, exp.location]
        .map((m) => normalizeInlinePunctuation(m || ''))
        .filter(Boolean)
        .join(' | ');
      const title = company ? `${role} - ${company}` : role;
      lines.push(`${title}${meta ? ` (${meta})` : ''}`);
      for (const bullet of exp.bullets) {
        const cleanBullet = normalizeInlinePunctuation(bullet);
        if (cleanBullet) lines.push(`* ${cleanBullet}`);
      }
      lines.push('');
    }
  }

  if (rankedProjects.length > 0) {
    lines.push('PROJECTS');
    for (const proj of rankedProjects.slice(0, 5)) {
      const techLine =
        proj.technologies.length > 0
          ? ` [${proj.technologies.slice(0, 6).join(', ')}]`
          : '';
      lines.push(`${proj.name}${techLine}${proj.url ? ` - ${proj.url}` : ''}`);
      const rawBullets =
        proj.highlights.length > 0
          ? proj.highlights
          : proj.description
            ? [proj.description]
            : [];
      const uniqueBullets = Array.from(
        new Set(rawBullets.map((b) => normalizeInlinePunctuation(b)).filter(Boolean))
      );
      for (const bullet of uniqueBullets.slice(0, 4)) lines.push(`* ${bullet}`);
      lines.push('');
    }
  }

  if (rankedSkills.length > 0) {
    lines.push('TECHNICAL SKILLS');
    lines.push(rankedSkills.join(', '));
    lines.push('');
  }

  if (profile.education.length > 0) {
    lines.push('EDUCATION');
    for (const edu of profile.education) {
      const degree = normalizeInlinePunctuation(edu.degree).replace(/,\s*$/, '');
      const institution = normalizeInlinePunctuation(edu.institution).replace(/,\s*$/, '');
      const period = edu.period ? normalizeEducationPeriod(edu.period) : '';
      const heading = institution ? `${degree}, ${institution}` : degree;
      lines.push(`${heading}${period ? ` (${period})` : ''}`);
      if (edu.details) {
        const cleanDetails = normalizeInlinePunctuation(edu.details);
        if (cleanDetails) lines.push(`* ${cleanDetails}`);
      }
    }
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

export function buildAtsLatex(input: AtsBuildInput): string {
  const { profile, tailoredSummary, rankedProjects, rankedSkills } = input;
  const contacts = getContactParts(profile).map((p) => escapeLatex(p));

  const sections: string[] = [
    '\\documentclass[10.5pt,letterpaper]{article}',
    '\\usepackage[margin=0.6in]{geometry}',
    '\\usepackage[hidelinks]{hyperref}',
    '\\usepackage{enumitem}',
    '\\pagestyle{empty}',
    '\\setlength{\\parindent}{0pt}',
    '\\setlist[itemize]{nosep,leftmargin=1.4em}',
    '\\begin{document}',
    `{\\LARGE\\textbf{${escapeLatex(normalizeInlinePunctuation(profile.fullName))}}}\\\\[3pt]`,
  ];

  if (contacts.length > 0) {
    sections.push(`{\\small ${contacts.join(' $\\mid$ ')}}\\\\[8pt]`);
  }

  sections.push('\\section*{Summary}');
  sections.push(
    escapeLatex(normalizeInlinePunctuation(tailoredSummary.trim() || profile.summary))
  );
  sections.push('');

  if (profile.experiences.length > 0) {
    sections.push('\\section*{Experience}');
    for (const exp of profile.experiences) {
      const role = stripTrailingPlaceholderCompany(normalizeInlinePunctuation(exp.role));
      const cleanCompany = stripTrailingPlaceholderCompany(
        normalizeInlinePunctuation(exp.company)
      );
      const company = isPlaceholderCompany(cleanCompany) ? '' : cleanCompany;
      const meta = [exp.period, exp.location]
        .map((m) => normalizeInlinePunctuation(m || ''))
        .filter(Boolean)
        .join(' | ');
      const title = company
        ? `\\textbf{${escapeLatex(role)}} --- ${escapeLatex(company)}`
        : `\\textbf{${escapeLatex(role)}}`;
      sections.push(`${title}${meta ? ` \\hfill ${escapeLatex(meta)}` : ''}`);
      if (exp.bullets.length > 0) {
        sections.push('\\begin{itemize}');
        for (const b of exp.bullets) {
          const cleanBullet = normalizeInlinePunctuation(b);
          if (cleanBullet) sections.push(`  \\item ${escapeLatex(cleanBullet)}`);
        }
        sections.push('\\end{itemize}');
      }
      sections.push('');
    }
  }

  if (rankedProjects.length > 0) {
    sections.push('\\section*{Projects}');
    for (const proj of rankedProjects.slice(0, 5)) {
      const techLine =
        proj.technologies.length > 0
          ? ` (${escapeLatex(proj.technologies.slice(0, 6).join(', '))})`
          : '';
      const urlNote = proj.url
        ? ` \\hfill \\href{${proj.url}}{${escapeLatex(proj.url)}}`
        : '';
      sections.push(`\\textbf{${escapeLatex(proj.name)}}${techLine}${urlNote}`);
      const rawBullets =
        proj.highlights.length > 0
          ? proj.highlights
          : proj.description
            ? [proj.description]
            : [];
      const uniqueBullets = Array.from(
        new Set(rawBullets.map((b) => normalizeInlinePunctuation(b)).filter(Boolean))
      );
      if (uniqueBullets.length > 0) {
        sections.push('\\begin{itemize}');
        for (const b of uniqueBullets.slice(0, 4)) {
          sections.push(`  \\item ${escapeLatex(b)}`);
        }
        sections.push('\\end{itemize}');
      }
      sections.push('');
    }
  }

  if (rankedSkills.length > 0) {
    sections.push('\\section*{Technical Skills}');
    sections.push(escapeLatex(rankedSkills.join(', ')));
    sections.push('');
  }

  if (profile.education.length > 0) {
    sections.push('\\section*{Education}');
    sections.push('\\begin{itemize}');
    for (const edu of profile.education) {
      const degree = normalizeInlinePunctuation(edu.degree).replace(/,\s*$/, '');
      const institution = normalizeInlinePunctuation(edu.institution).replace(/,\s*$/, '');
      const period = edu.period ? normalizeEducationPeriod(edu.period) : '';
      const heading = institution
        ? `\\textbf{${escapeLatex(degree)}}, ${escapeLatex(institution)}`
        : `\\textbf{${escapeLatex(degree)}}`;
      sections.push(
        `  \\item ${heading}${period ? ` (${escapeLatex(period)})` : ''}${
          edu.details ? ` — ${escapeLatex(normalizeInlinePunctuation(edu.details))}` : ''
        }`
      );
    }
    sections.push('\\end{itemize}');
  }

  sections.push('\\end{document}');
  return sections.join('\n') + '\n';
}

const NOISE_EMAIL_PATTERNS = [
  /^noreply@/i,
  /^no-reply@/i,
  /^donotreply@/i,
  /^do-not-reply@/i,
  /^mailer-daemon@/i,
  /^sentry@/i,
  /@example\.(?:com|org|net)$/i,
  /@sentry\.io$/i,
];

const HR_EMAIL_PRIORITY = [
  /^(?:hr|careers?|jobs?|hiring|talent|recruit(?:ing|ment|er)?|people|apply|join|work)@/i,
  /^(?:engineering|tech|dev|cto|founder|ceo|team)@/i,
  /(?:hr|career|job|hiring|talent|recruit|people)/i,
];

export function extractBestApplicationEmail(rawText: string): string | undefined {
  if (!rawText || !rawText.trim()) return undefined;

  const normalized = rawText
    .replace(/\s*\[at\]\s*|\s*\(at\)\s*/gi, '@')
    .replace(/\s*\[dot\]\s*|\s*\(dot\)\s*/gi, '.');

  const candidates = new Set<string>();
  const mailtoRegex = /mailto:([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/gi;
  let match: RegExpExecArray | null;
  while ((match = mailtoRegex.exec(normalized)) !== null) {
    if (match[1]) candidates.add(match[1].toLowerCase());
  }

  const emailRegex = /\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
  while ((match = emailRegex.exec(normalized)) !== null) {
    if (match[1]) candidates.add(match[1].replace(/[.,;)]+$/, '').toLowerCase());
  }

  const filtered = Array.from(candidates).filter(
    (email) => !NOISE_EMAIL_PATTERNS.some((pattern) => pattern.test(email))
  );

  if (filtered.length === 0) return undefined;

  const scoreEmail = (email: string): number => {
    for (let i = 0; i < HR_EMAIL_PRIORITY.length; i += 1) {
      const pattern = HR_EMAIL_PRIORITY[i];
      if (pattern && pattern.test(email)) {
        return HR_EMAIL_PRIORITY.length - i + 1;
      }
    }
    return 0;
  };

  filtered.sort((a, b) => scoreEmail(b) - scoreEmail(a));
  return filtered[0];
}

/**
 * Truncates text cleanly on a word boundary so UI summaries never cut mid-word.
 */
export function truncateAtWordBoundary(text: string, maxLength: number): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned || maxLength <= 3) return cleaned.slice(0, Math.max(0, maxLength));
  if (cleaned.length <= maxLength) return cleaned;

  const sliced = cleaned.slice(0, maxLength - 3);
  const lastSpace = sliced.lastIndexOf(' ');
  const boundary =
    lastSpace > Math.floor(maxLength * 0.45) ? sliced.slice(0, lastSpace) : sliced;
  return `${boundary.replace(/[\s,;:-]+$/, '')}...`;
}

/**
 * Converts a tailored single-column Markdown resume into clean ATS plain text
 * so manual edits in the Markdown editor stay synchronized across exports.
 */
export function markdownToPlainText(markdown: string): string {
  const cleanInline = (raw: string) =>
    normalizeInlinePunctuation(
      raw
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .trim()
    );

  const sanitized = sanitizeResumeMarkdown(markdown);
  const lines = sanitized.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      out.push('');
      continue;
    }
    if (line.startsWith('# ')) {
      out.push(cleanInline(line.slice(2)).toUpperCase());
      continue;
    }
    if (line.startsWith('## ')) {
      out.push(cleanInline(line.slice(3)).toUpperCase());
      continue;
    }
    if (line.startsWith('### ')) {
      out.push(cleanInline(line.slice(4)));
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      out.push(`* ${cleanInline(line.replace(/^[-*]\s+/, ''))}`);
      continue;
    }
    out.push(cleanInline(line));
  }

  return (
    out
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim() + '\n'
  );
}
