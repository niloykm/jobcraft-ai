import type {
  AtsMatchBreakdown,
  CandidateProfile,
  VerifiedProject,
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

  lines.push(`# ${profile.fullName}`);
  if (contacts.length > 0) lines.push(contacts.join(' | '));
  lines.push('');

  lines.push('## Summary');
  lines.push(tailoredSummary.trim() || profile.summary);
  lines.push('');

  if (profile.experiences.length > 0) {
    lines.push('## Experience');
    for (const exp of profile.experiences) {
      const meta = [exp.period, exp.location].filter(Boolean).join(' | ');
      lines.push(`### ${exp.role} — ${exp.company}${meta ? ` (${meta})` : ''}`);
      for (const bullet of exp.bullets) lines.push(`- ${bullet}`);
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
      const bullets =
        proj.highlights.length > 0
          ? proj.highlights
          : proj.description
            ? [proj.description]
            : [];
      for (const bullet of bullets.slice(0, 4)) lines.push(`- ${bullet}`);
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
      lines.push(
        `- **${edu.degree}**, ${edu.institution}${edu.period ? ` (${edu.period})` : ''}`
      );
      if (edu.details) lines.push(`  - ${edu.details}`);
    }
    lines.push('');
  }

  return lines.join('\n').trim() + '\n';
}

export function buildAtsPlainText(input: AtsBuildInput): string {
  const { profile, tailoredSummary, rankedProjects, rankedSkills } = input;
  const lines: string[] = [];
  const contacts = getContactParts(profile);

  lines.push(profile.fullName.toUpperCase());
  if (contacts.length > 0) lines.push(contacts.join(' | '));
  lines.push('');

  lines.push('SUMMARY');
  lines.push(tailoredSummary.trim() || profile.summary);
  lines.push('');

  if (profile.experiences.length > 0) {
    lines.push('EXPERIENCE');
    for (const exp of profile.experiences) {
      const meta = [exp.period, exp.location].filter(Boolean).join(' | ');
      lines.push(`${exp.role} - ${exp.company}${meta ? ` (${meta})` : ''}`);
      for (const bullet of exp.bullets) lines.push(`* ${bullet}`);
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
      const bullets =
        proj.highlights.length > 0
          ? proj.highlights
          : proj.description
            ? [proj.description]
            : [];
      for (const bullet of bullets.slice(0, 4)) lines.push(`* ${bullet}`);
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
      lines.push(
        `${edu.degree}, ${edu.institution}${edu.period ? ` (${edu.period})` : ''}`
      );
      if (edu.details) lines.push(`* ${edu.details}`);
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
    `{\\LARGE\\textbf{${escapeLatex(profile.fullName)}}}\\\\[3pt]`,
  ];

  if (contacts.length > 0) {
    sections.push(`{\\small ${contacts.join(' $\\mid$ ')}}\\\\[8pt]`);
  }

  sections.push('\\section*{Summary}');
  sections.push(escapeLatex(tailoredSummary.trim() || profile.summary));
  sections.push('');

  if (profile.experiences.length > 0) {
    sections.push('\\section*{Experience}');
    for (const exp of profile.experiences) {
      const meta = [exp.period, exp.location].filter(Boolean).join(' | ');
      sections.push(
        `\\textbf{${escapeLatex(exp.role)}} --- ${escapeLatex(exp.company)}${
          meta ? ` \\hfill ${escapeLatex(meta)}` : ''
        }`
      );
      if (exp.bullets.length > 0) {
        sections.push('\\begin{itemize}');
        for (const b of exp.bullets) sections.push(`  \\item ${escapeLatex(b)}`);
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
      const bullets =
        proj.highlights.length > 0
          ? proj.highlights
          : proj.description
            ? [proj.description]
            : [];
      if (bullets.length > 0) {
        sections.push('\\begin{itemize}');
        for (const b of bullets.slice(0, 4)) sections.push(`  \\item ${escapeLatex(b)}`);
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
      sections.push(
        `  \\item \\textbf{${escapeLatex(edu.degree)}}, ${escapeLatex(
          edu.institution
        )}${edu.period ? ` (${escapeLatex(edu.period)})` : ''}`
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
    raw
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .trim();

  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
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
