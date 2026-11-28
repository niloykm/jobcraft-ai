import { BadRequestException, Injectable } from '@nestjs/common';
import {
  extractSkillsFromText,
  normalizeSkillName,
  resolveBrandConfig,
  truncateAtWordBoundary,
  type CandidateProfile,
  type IngestProfileRequest,
  type IngestProfileResponse,
  type VerifiedEducation,
  type VerifiedExperience,
  type VerifiedProject,
} from '@jobcraft/shared';
import { StorageService } from '../storage/storage.service';

interface GitHubUser {
  login: string;
  name?: string | null;
  bio?: string | null;
  location?: string | null;
  blog?: string | null;
  email?: string | null;
  html_url: string;
}

interface GitHubRepo {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  description?: string | null;
  language?: string | null;
  topics?: string[];
  stargazers_count: number;
  fork: boolean;
  updated_at: string;
}

interface ParsedResume {
  fullName?: string;
  email?: string;
  phone?: string;
  location?: string;
  links: string[];
  githubUsername?: string;
  summary: string;
  skills: string[];
  experiences: VerifiedExperience[];
  projects: VerifiedProject[];
  education: VerifiedEducation[];
}

@Injectable()
export class ProfileService {
  constructor(private readonly storage: StorageService) {}

  getProfile(): CandidateProfile | null {
    return this.storage.getProfile();
  }

  clearProfile(): void {
    this.storage.clearProfile();
  }

  async parseUploadedFile(file: {
    originalname: string;
    mimetype: string;
    buffer: Buffer;
  }): Promise<{
    filename: string;
    text: string;
    pageCount?: number;
    charCount: number;
  }> {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('The uploaded file is empty.');
    }

    const filename = file.originalname || 'resume';
    const isPdf =
      /\.pdf$/i.test(filename) || file.mimetype === 'application/pdf';

    const normalize = (raw: string) =>
      raw
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    if (isPdf) {
      const unpdf = (await (Function('return import("unpdf")')() as Promise<{
        getDocumentProxy: (data: Uint8Array) => Promise<{
          numPages: number;
          getPage: (n: number) => Promise<{
            getTextContent: () => Promise<{
              items: Array<{ str?: string; transform?: number[]; width?: number }>;
            }>;
          }>;
          destroy: () => Promise<void>;
        }>;
      }>));
      const pdf = await unpdf.getDocumentProxy(new Uint8Array(file.buffer));
      try {
        const pageTexts: string[] = [];
        for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
          const page = await pdf.getPage(pageNum);
          const content = await page.getTextContent();
          const runs: Array<{ x: number; y: number; width: number; str: string }> = [];
          for (const item of content.items) {
            if (!item.str || !item.str.trim()) continue;
            const transform = Array.isArray(item.transform) ? item.transform : [];
            runs.push({
              x: typeof transform[4] === 'number' ? transform[4] : 0,
              y: typeof transform[5] === 'number' ? transform[5] : 0,
              width: typeof item.width === 'number' ? item.width : 0,
              str: item.str,
            });
          }
          runs.sort((a, b) => b.y - a.y || a.x - b.x);
          const rows: Array<{
            y: number;
            runs: Array<{ x: number; y: number; width: number; str: string }>;
          }> = [];
          for (const run of runs) {
            const last = rows[rows.length - 1];
            if (last && Math.abs(last.y - run.y) <= 3.5) last.runs.push(run);
            else rows.push({ y: run.y, runs: [run] });
          }
          const lines = rows
            .map((row) => {
              row.runs.sort((a, b) => a.x - b.x);
              let line = '';
              let prevEnd = 0;
              for (let i = 0; i < row.runs.length; i += 1) {
                const r = row.runs[i];
                if (!r) continue;
                if (i > 0) {
                  const gap = r.x - prevEnd;
                  if (gap > 1.5 && !line.endsWith(' ') && !r.str.startsWith(' ')) {
                    line += ' ';
                  }
                }
                line += r.str;
                prevEnd = r.x + r.width;
              }
              return line.replace(/\s+/g, ' ').trim();
            })
            .filter(Boolean);
          if (lines.length > 0) pageTexts.push(lines.join('\n'));
        }
        const text = normalize(pageTexts.join('\n\n'));
        if (!text) {
          throw new BadRequestException(
            'No selectable text found in this PDF (it may be a scanned image). Please export a text-based PDF or paste your resume text.'
          );
        }
        return {
          filename,
          text,
          pageCount: pdf.numPages,
          charCount: text.length,
        };
      } finally {
        await pdf.destroy();
      }
    }

    if (
      !/\.(txt|md|markdown|tex|latex)$/i.test(filename) &&
      !file.mimetype.startsWith('text/')
    ) {
      throw new BadRequestException(
        'Unsupported file format. Please upload a .pdf, .txt, .md, or .tex file.'
      );
    }

    const text = normalize(file.buffer.toString('utf8'));
    if (!text) {
      throw new BadRequestException('No readable text found in the uploaded file.');
    }

    return {
      filename,
      text,
      charCount: text.length,
    };
  }

  async ingest(dto: IngestProfileRequest): Promise<IngestProfileResponse> {
    const resumeText = dto.resumeText?.trim() ?? '';
    const normalizedUsername = this.extractGitHubUsername(dto.githubUsername);
    const repoUrls = (dto.repoUrls ?? []).map((u) => u.trim()).filter(Boolean);

    if (!resumeText && !normalizedUsername && repoUrls.length === 0) {
      throw new BadRequestException(
        'Provide resume text, a GitHub username, or repository URLs to ingest.'
      );
    }

    const warnings: string[] = [];
    const parsed = resumeText ? this.parseResumeText(resumeText) : this.emptyParsed();
    const effectiveUsername = normalizedUsername || parsed.githubUsername;

    let ghUser: GitHubUser | null = null;
    const ghProjects: VerifiedProject[] = [];
    const ghSkills = new Set<string>();

    if (effectiveUsername) {
      const ghResult = await this.fetchGitHubProfileAndRepos(effectiveUsername);
      ghUser = ghResult.user;
      warnings.push(...ghResult.warnings);
      ghProjects.push(...ghResult.projects);
      for (const s of ghResult.skills) ghSkills.add(s);
    }

    if (repoUrls.length > 0) {
      const explicit = await this.fetchExplicitRepos(repoUrls, ghProjects);
      warnings.push(...explicit.warnings);
      ghProjects.push(...explicit.projects);
      for (const s of explicit.skills) ghSkills.add(s);
    }

    if (!resumeText && !ghUser && ghProjects.length === 0) {
      throw new BadRequestException(
        warnings[0] ||
          'Unable to load public GitHub data. Check the username or paste your resume text.'
      );
    }

    const mergedProjects = this.mergeProjects(parsed.projects, ghProjects);
    const skillSet = new Set<string>();
    for (const s of [...parsed.skills, ...ghSkills]) {
      const norm = normalizeSkillName(s);
      if (norm) skillSet.add(norm);
    }
    for (const p of mergedProjects) {
      for (const t of p.technologies) {
        const norm = normalizeSkillName(t);
        if (norm) skillSet.add(norm);
      }
    }

    const mergedSkills = Array.from(skillSet);
    const links = new Set<string>(parsed.links);
    if (ghUser?.html_url) links.add(ghUser.html_url);
    if (ghUser?.blog) {
      links.add(
        ghUser.blog.startsWith('http') ? ghUser.blog : `https://${ghUser.blog}`
      );
    }

    const fullName =
      dto.fullName?.trim() ||
      parsed.fullName ||
      ghUser?.name?.trim() ||
      effectiveUsername ||
      'Candidate';

    const summary =
      parsed.summary ||
      ghUser?.bio?.trim() ||
      (mergedProjects.length > 0
        ? `Software developer with verified public work across ${mergedSkills
            .slice(0, 8)
            .join(', ')}.`
        : '');

    const profile: CandidateProfile = {
      id: 'primary-candidate',
      fullName,
      email: dto.email?.trim() || parsed.email || ghUser?.email?.trim() || undefined,
      phone: parsed.phone,
      location: parsed.location || ghUser?.location?.trim() || undefined,
      githubUsername: effectiveUsername,
      githubUrl:
        ghUser?.html_url ||
        (effectiveUsername ? `https://github.com/${effectiveUsername}` : undefined),
      links: Array.from(links),
      summary,
      skills: mergedSkills,
      experiences: parsed.experiences,
      projects: mergedProjects,
      education: parsed.education,
      rawResumeText: resumeText || undefined,
      updatedAt: new Date().toISOString(),
    };

    this.storage.saveProfile(profile);
    return { profile, warnings };
  }

  private emptyParsed(): ParsedResume {
    return {
      links: [],
      summary: '',
      skills: [],
      experiences: [],
      projects: [],
      education: [],
    };
  }

  private extractGitHubUsername(raw?: string): string | undefined {
    const trimmed = raw?.trim();
    if (!trimmed) return undefined;
    const urlMatch = trimmed.match(/github\.com\/([A-Za-z0-9-]+)(?:\/|$)/i);
    if (urlMatch?.[1]) return urlMatch[1];
    return trimmed.replace(/^@/, '');
  }

  private parseGitHubRepoSlug(url: string): { owner: string; repo: string } | null {
    const match = url.match(
      /github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git|\/|$)/i
    );
    if (!match?.[1] || !match[2]) return null;
    return { owner: match[1], repo: match[2] };
  }

  private githubHeaders(): Record<string, string> {
    const brand = resolveBrandConfig(process.env);
    const slug =
      brand.productName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'jobcraft-ats';
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': slug,
    };
    const token = process.env.GITHUB_TOKEN?.trim();
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  }

  private async fetchGitHubProfileAndRepos(username: string): Promise<{
    user: GitHubUser | null;
    projects: VerifiedProject[];
    skills: string[];
    warnings: string[];
  }> {
    const warnings: string[] = [];
    const skills = new Set<string>();
    const headers = this.githubHeaders();

    let user: GitHubUser | null = null;
    try {
      const userRes = await fetch(
        `https://api.github.com/users/${encodeURIComponent(username)}`,
        { headers, signal: AbortSignal.timeout(6000) }
      );
      if (userRes.ok) {
        user = (await userRes.json()) as GitHubUser;
      } else if (userRes.status === 404) {
        warnings.push(`GitHub user "${username}" was not found (HTTP 404).`);
        return { user: null, projects: [], skills: [], warnings };
      } else if (userRes.status === 403) {
        warnings.push(
          'GitHub public API rate limit reached (HTTP 403). Configure GITHUB_TOKEN or paste your resume text to continue.'
        );
        return { user: null, projects: [], skills: [], warnings };
      } else {
        warnings.push(`GitHub user lookup returned HTTP ${userRes.status}.`);
      }
    } catch (error) {
      warnings.push(
        `Unable to reach GitHub user endpoint: ${
          error instanceof Error ? error.message : 'network error'
        }`
      );
      return { user: null, projects: [], skills: [], warnings };
    }

    let repos: GitHubRepo[] = [];
    try {
      const reposRes = await fetch(
        `https://api.github.com/users/${encodeURIComponent(username)}/repos?sort=updated&per_page=20`,
        { headers, signal: AbortSignal.timeout(6000) }
      );
      if (reposRes.ok) {
        repos = (await reposRes.json()) as GitHubRepo[];
      } else if (reposRes.status === 403) {
        warnings.push(
          'GitHub repositories lookup reached the public API rate limit (HTTP 403). Configure GITHUB_TOKEN or paste your resume text.'
        );
      } else {
        warnings.push(`GitHub repositories lookup returned HTTP ${reposRes.status}.`);
      }
    } catch (error) {
      warnings.push(
        `Unable to fetch GitHub repositories: ${
          error instanceof Error ? error.message : 'network error'
        }`
      );
    }

    const nonForks = repos.filter((r) => !r.fork);
    const candidateRepos = (nonForks.length > 0 ? nonForks : repos).slice(0, 12);

    const readmeEntries = await Promise.allSettled(
      candidateRepos.slice(0, 6).map(async (repo) => ({
        id: repo.id,
        excerpt: await this.fetchRepoReadmeExcerpt(repo.full_name),
      }))
    );

    const readmeMap = new Map<number, string>();
    for (const entry of readmeEntries) {
      if (entry.status === 'fulfilled' && entry.value.excerpt) {
        readmeMap.set(entry.value.id, entry.value.excerpt);
      }
    }

    const projects: VerifiedProject[] = candidateRepos.map((repo) => {
      const readmeExcerpt = readmeMap.get(repo.id);
      const combined = [
        repo.name,
        repo.description ?? '',
        repo.language ?? '',
        ...(repo.topics ?? []),
        readmeExcerpt ?? '',
      ].join(' ');

      const extracted = extractSkillsFromText(combined);
      const repoLang = repo.language ? normalizeSkillName(repo.language) : '';
      const techSet = new Set<string>(extracted);
      if (repoLang) techSet.add(repoLang);
      for (const topic of repo.topics ?? []) {
        const norm = normalizeSkillName(topic);
        if (norm && norm.length <= 28) techSet.add(norm);
      }
      for (const s of techSet) skills.add(s);

      const highlights: string[] = [];
      if (repo.description) highlights.push(repo.description);
      if (readmeExcerpt) {
        const sentence = readmeExcerpt
          .split(/(?<=[.!?])\s+/)
          .find((s) => s.trim().length >= 24);
        if (sentence && sentence !== repo.description) {
          highlights.push(sentence.trim());
        }
      }

      return {
        id: `gh-${repo.id}`,
        name: repo.name,
        source: 'github',
        url: repo.html_url,
        description:
          repo.description?.trim() ||
          (readmeExcerpt ? truncateAtWordBoundary(readmeExcerpt, 180) : '') ||
          `Public ${repo.language || 'software'} repository on GitHub.`,
        highlights,
        technologies: Array.from(techSet).slice(0, 10),
        stars: repo.stargazers_count,
        language: repo.language ?? undefined,
        updatedAt: repo.updated_at,
        readmeExcerpt,
      };
    });

    return { user, projects, skills: Array.from(skills), warnings };
  }

  private async fetchExplicitRepos(
    repoUrls: string[],
    existing: VerifiedProject[]
  ): Promise<{ projects: VerifiedProject[]; skills: string[]; warnings: string[] }> {
    const existingUrls = new Set(existing.map((p) => p.url?.toLowerCase()));
    const projects: VerifiedProject[] = [];
    const skills = new Set<string>();
    const warnings: string[] = [];
    const headers = this.githubHeaders();

    for (const url of repoUrls.slice(0, 8)) {
      const slug = this.parseGitHubRepoSlug(url);
      if (!slug) {
        warnings.push(`Skipped unrecognized repository URL: ${url}`);
        continue;
      }
      const canonical = `https://github.com/${slug.owner}/${slug.repo}`.toLowerCase();
      if (existingUrls.has(canonical)) continue;

      try {
        const res = await fetch(
          `https://api.github.com/repos/${slug.owner}/${slug.repo}`,
          { headers, signal: AbortSignal.timeout(5000) }
        );
        if (!res.ok) {
          warnings.push(
            `Could not fetch repository ${slug.owner}/${slug.repo} (HTTP ${res.status}).`
          );
          continue;
        }
        const repo = (await res.json()) as GitHubRepo;
        const readmeExcerpt = await this.fetchRepoReadmeExcerpt(repo.full_name);
        const combined = [
          repo.name,
          repo.description ?? '',
          repo.language ?? '',
          ...(repo.topics ?? []),
          readmeExcerpt ?? '',
        ].join(' ');
        const extracted = extractSkillsFromText(combined);
        const techSet = new Set<string>(extracted);
        if (repo.language) {
          const lang = normalizeSkillName(repo.language);
          if (lang) techSet.add(lang);
        }
        for (const s of techSet) skills.add(s);

        projects.push({
          id: `gh-${repo.id}`,
          name: repo.name,
          source: 'github',
          url: repo.html_url,
          description:
            repo.description?.trim() ||
            (readmeExcerpt ? truncateAtWordBoundary(readmeExcerpt, 180) : '') ||
            'Public GitHub repository.',
          highlights: repo.description ? [repo.description] : [],
          technologies: Array.from(techSet).slice(0, 10),
          stars: repo.stargazers_count,
          language: repo.language ?? undefined,
          updatedAt: repo.updated_at,
          readmeExcerpt,
        });
        existingUrls.add(canonical);
      } catch (error) {
        warnings.push(
          `Error fetching ${slug.owner}/${slug.repo}: ${
            error instanceof Error ? error.message : 'network error'
          }`
        );
      }
    }

    return { projects, skills: Array.from(skills), warnings };
  }

  private async fetchRepoReadmeExcerpt(fullName: string): Promise<string | undefined> {
    try {
      const res = await fetch(`https://api.github.com/repos/${fullName}/readme`, {
        headers: {
          ...this.githubHeaders(),
          Accept: 'application/vnd.github.raw+json',
        },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) return undefined;
      const raw = await res.text();
      const cleaned = raw
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/<[^>]+>/g, ' ')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/^[#>\s*-]+/gm, '')
        .replace(/[#*`~_]{1,}/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return cleaned ? truncateAtWordBoundary(cleaned, 380) : undefined;
    } catch {
      return undefined;
    }
  }

  private preprocessLatexIfPresent(raw: string): string {
    const looksLikeLatex =
      /\\documentclass|\\begin\{document\}|\\section\*?\{|\\resumeItem|\\textbf\{/i.test(
        raw
      );
    if (!looksLikeLatex) return raw;

    return raw
      .replace(/%.*$/gm, '')
      .replace(/\\documentclass[\s\S]*?\\begin\{document\}/g, '')
      .replace(/\\end\{document\}/g, '')
      .replace(/\\href\{([^}]*)\}\{([^}]*)\}/g, '$2 ($1)')
      .replace(/\\url\{([^}]*)\}/g, '$1')
      .replace(/\\section\*?\{([^}]*)\}/g, '\n## $1\n')
      .replace(/\\subsection\*?\{([^}]*)\}/g, '\n### $1\n')
      .replace(
        /\\resumeSubheading\s*\{([^}]*)\}\s*\{([^}]*)\}\s*\{([^}]*)\}\s*\{([^}]*)\}/g,
        '\n$1 — $3 | $2 | $4\n'
      )
      .replace(/\\resumeProjectHeading\s*\{([^}]*)\}\s*\{([^}]*)\}/g, '\n$1 | $2\n')
      .replace(/\\resumeItem\{([^}]*)\}/g, '- $1')
      .replace(/\\item\b/g, '- ')
      .replace(/\\textbf\{([^}]*)\}/g, '$1')
      .replace(/\\textit\{([^}]*)\}/g, '$1')
      .replace(/\\emph\{([^}]*)\}/g, '$1')
      .replace(/\\small\b|\\large\b|\\Large\b|\\LARGE\b|\\Huge\b|\\scshape\b/gi, '')
      .replace(/\\\\/g, '\n')
      .replace(/\\&/g, '&')
      .replace(/\\%/g, '%')
      .replace(/\\_/g, '_')
      .replace(/\\\$/g, '$')
      .replace(/\\#/g, '#')
      .replace(/\\[a-zA-Z]+\*?(\[[^\]]*\])?/g, ' ')
      .replace(/[{}]/g, '');
  }

  private parseResumeText(raw: string): ParsedResume {
    const normalized = this.preprocessLatexIfPresent(raw).replace(/\r\n/g, '\n');
    const lines = normalized
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    const emailMatch = normalized.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    const phoneMatch = normalized.match(/(?:\+?\d[\d\s\-()]{7,18}\d)/);
    const urlMatches = normalized.match(/https?:\/\/[^\s)>,]+/g) ?? [];
    const githubMatch = normalized.match(/github\.com\/([A-Za-z0-9-]+)/i);

    let fullName: string | undefined;
    for (const line of lines.slice(0, 6)) {
      const cleaned = line.replace(/^#+\s*/, '').trim();
      if (
        cleaned &&
        !cleaned.includes('@') &&
        !/https?:\/\//i.test(cleaned) &&
        cleaned.length <= 60 &&
        !/^(summary|experience|projects|skills|education|technical skills)/i.test(cleaned)
      ) {
        fullName = cleaned.split(/[|•]/)[0]?.trim();
        break;
      }
    }

    type SectionKey =
      | 'header'
      | 'summary'
      | 'experience'
      | 'projects'
      | 'skills'
      | 'education';
    const sections: Record<SectionKey, string[]> = {
      header: [],
      summary: [],
      experience: [],
      projects: [],
      skills: [],
      education: [],
    };

    let current: SectionKey = 'header';
    for (const line of lines) {
      const heading = line.replace(/^#+\s*/, '').replace(/:$/, '').trim();
      const lower = heading.toLowerCase();
      if (
        heading.length <= 40 &&
        /^(summary|professional summary|profile|about|objective)$/.test(lower)
      ) {
        current = 'summary';
        continue;
      }
      if (
        heading.length <= 40 &&
        /^(experience|work experience|professional experience|employment)$/.test(lower)
      ) {
        current = 'experience';
        continue;
      }
      if (
        heading.length <= 40 &&
        /^(projects|selected projects|key projects|personal projects)$/.test(lower)
      ) {
        current = 'projects';
        continue;
      }
      if (
        heading.length <= 45 &&
        /^(skills|technical skills|core competencies|tech stack|technologies)$/.test(lower)
      ) {
        current = 'skills';
        continue;
      }
      if (
        heading.length <= 40 &&
        /^(education|academic background|academics)$/.test(lower)
      ) {
        current = 'education';
        continue;
      }
      sections[current].push(line);
    }

    const experiences: VerifiedExperience[] = [];
    let curExp: VerifiedExperience | null = null;
    for (const line of sections.experience) {
      if (/^[-*•]\s+/.test(line)) {
        const bullet = line.replace(/^[-*•]\s+/, '').trim();
        if (!curExp) {
          curExp = {
            id: `exp-${experiences.length + 1}`,
            role: 'Software Developer',
            company: 'Verified Experience',
            period: '',
            bullets: [],
          };
          experiences.push(curExp);
        }
        if (bullet) curExp.bullets.push(bullet);
        continue;
      }
      const cleaned = line.replace(/^#+\s*/, '').trim();
      const parts = cleaned.split(/\s+[—–]\s+|\s*\|\s*/).map((p) => p.trim());
      curExp = {
        id: `exp-${experiences.length + 1}`,
        role: parts[0] || cleaned,
        company: parts[1] || 'Company',
        period: parts[2] || '',
        location: parts[3],
        bullets: [],
      };
      experiences.push(curExp);
    }

    const projects: VerifiedProject[] = [];
    let curProj: VerifiedProject | null = null;
    for (const line of sections.projects) {
      if (/^[-*•]\s+/.test(line)) {
        const bullet = line.replace(/^[-*•]\s+/, '').trim();
        if (!curProj) {
          curProj = {
            id: `res-proj-${projects.length + 1}`,
            name: `Project ${projects.length + 1}`,
            source: 'resume',
            description: bullet,
            highlights: [],
            technologies: extractSkillsFromText(bullet),
          };
          projects.push(curProj);
        }
        if (bullet) {
          curProj.highlights.push(bullet);
          if (!curProj.description) curProj.description = bullet;
          for (const s of extractSkillsFromText(bullet)) {
            if (!curProj.technologies.includes(s)) curProj.technologies.push(s);
          }
        }
        continue;
      }
      const cleaned = line.replace(/^#+\s*/, '').trim();
      const urlMatch = cleaned.match(/https?:\/\/[^\s)]+/);
      const withoutUrl = cleaned.replace(/\(https?:\/\/[^\s)]+\)/g, '').trim();
      const parts = withoutUrl.split(/\s*\|\s*|\s+—\s+/).map((p) => p.trim());
      const name = parts[0]?.replace(/^\[([^\]]+)\].*$/, '$1') || withoutUrl;
      const techLine = parts.slice(1).join(', ');
      curProj = {
        id: `res-proj-${projects.length + 1}`,
        name,
        source: 'resume',
        url: urlMatch?.[0],
        description: techLine || name,
        highlights: [],
        technologies: extractSkillsFromText(`${name} ${techLine}`),
      };
      projects.push(curProj);
    }

    const education: VerifiedEducation[] = [];
    for (const line of sections.education) {
      if (/^[-*•]\s+/.test(line) && education.length > 0) {
        const last = education[education.length - 1];
        if (last) {
          const detail = line.replace(/^[-*•]\s+/, '').trim();
          last.details = last.details ? `${last.details}; ${detail}` : detail;
        }
        continue;
      }
      const cleaned = line.replace(/^[-*•#]+\s*/, '').trim();
      const parts = cleaned.split(/\s*\|\s*|\s+[—–]\s+/).map((p) => p.trim());
      education.push({
        id: `edu-${education.length + 1}`,
        degree: parts[0] || cleaned,
        institution: parts[1] || '',
        period: parts[2] || '',
      });
    }

    let location: string | undefined;
    for (const line of sections.header) {
      const segments = line
        .replace(/^#+\s*/, '')
        .split(/\s*[|•]\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
      for (const seg of segments) {
        if (fullName && seg.toLowerCase() === fullName.toLowerCase()) continue;
        if (
          seg.includes('@') ||
          /https?:\/\//i.test(seg) ||
          /github\.com\//i.test(seg) ||
          /(?:\+?\d[\d\s\-()]{7,18}\d)/.test(seg)
        ) {
          continue;
        }
        if (seg.length >= 2 && seg.length <= 50) {
          location = seg;
          break;
        }
      }
      if (location) break;
    }

    const explicitTokens = sections.skills
      .join(', ')
      .split(/[,;|•\n]/)
      .map((s) => s.replace(/^[-*]\s*/, '').replace(/^[^:]+:\s*/, '').trim())
      .filter((s) => s.length >= 2 && s.length <= 36)
      .map((s) => normalizeSkillName(s));

    const skillSet = new Set<string>([
      ...extractSkillsFromText(normalized),
      ...explicitTokens,
    ]);

    return {
      fullName,
      email: emailMatch?.[0],
      phone: phoneMatch?.[0]?.trim(),
      location,
      links: Array.from(new Set(urlMatches)),
      githubUsername: githubMatch?.[1],
      summary: sections.summary.join(' ').trim(),
      skills: Array.from(skillSet).filter(Boolean),
      experiences: experiences.filter((e) => e.role || e.bullets.length > 0),
      projects: projects.map((p) => ({
        ...p,
        description: p.highlights[0] || p.description,
      })),
      education,
    };
  }

  private mergeProjects(
    resumeProjects: VerifiedProject[],
    githubProjects: VerifiedProject[]
  ): VerifiedProject[] {
    const merged = [...resumeProjects];
    const byKey = new Map<string, number>();
    merged.forEach((p, idx) =>
      byKey.set(p.name.toLowerCase().replace(/[^a-z0-9]/g, ''), idx)
    );

    for (const gh of githubProjects) {
      const key = gh.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      const existingIdx = byKey.get(key);
      if (existingIdx !== undefined) {
        const existing = merged[existingIdx];
        if (existing) {
          merged[existingIdx] = {
            ...existing,
            source: 'merged',
            url: existing.url || gh.url,
            stars: gh.stars,
            language: gh.language,
            updatedAt: gh.updatedAt,
            readmeExcerpt: gh.readmeExcerpt,
            technologies: Array.from(
              new Set([...existing.technologies, ...gh.technologies])
            ),
            highlights: Array.from(
              new Set([...existing.highlights, ...gh.highlights])
            ),
            description: existing.description || gh.description,
          };
        }
      } else {
        byKey.set(key, merged.length);
        merged.push(gh);
      }
    }
    return merged;
  }
}
