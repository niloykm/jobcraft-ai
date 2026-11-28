import { randomUUID } from 'crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { GoogleGenAI } from '@google/genai';
import {
  analyzeAtsAlignment,
  buildAtsLatex,
  buildAtsMarkdown,
  buildAtsPlainText,
  markdownToPlainText,
  resolveBrandConfig,
  type ApplicationPacket,
  type AtsMatchBreakdown,
  type CandidateProfile,
  type CreateGmailDraftRequest,
  type CreateGmailDraftResponse,
  type GenerateApplicationRequest,
  type ParsedJobPost,
  type PromptAnswer,
  type UpdateApplicationRequest,
  type VerifiedProject,
} from '@jobcraft/shared';
import { StorageService } from '../storage/storage.service';

interface GeminiPacketPayload {
  tailoredSummary?: string;
  coverLetter?: string;
  shortPitch?: string;
  emailSubject?: string;
  emailBody?: string;
  promptChecklist?: PromptAnswer[];
  groundingNotes?: string[];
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
export class ApplicationsService {
  constructor(private readonly storage: StorageService) {}

  getAll(): ApplicationPacket[] {
    return this.storage.getApplications();
  }

  update(id: string, dto: UpdateApplicationRequest): ApplicationPacket {
    const existing =
      this.storage.getApplicationById(id) ??
      (dto.packet && dto.packet.id === id ? dto.packet : undefined);
    if (!existing) {
      throw new NotFoundException(`Application packet "${id}" was not found.`);
    }

    const nextMarkdown = dto.tailoredMarkdown ?? existing.tailoredMarkdown;
    const nextPlainText =
      dto.tailoredMarkdown !== undefined
        ? markdownToPlainText(dto.tailoredMarkdown)
        : existing.tailoredPlainText;

    const updated: ApplicationPacket = {
      ...existing,
      applicationEmail:
        dto.applicationEmail !== undefined
          ? dto.applicationEmail.trim() || undefined
          : existing.applicationEmail,
      tailoredMarkdown: nextMarkdown,
      tailoredPlainText: nextPlainText,
      coverLetter: dto.coverLetter ?? existing.coverLetter,
      shortPitch: dto.shortPitch ?? existing.shortPitch,
      emailSubject: dto.emailSubject ?? existing.emailSubject,
      emailBody: dto.emailBody ?? existing.emailBody,
      updatedAt: new Date().toISOString(),
    };

    return this.storage.saveApplication(updated);
  }

  async createGmailDraft(
    dto: CreateGmailDraftRequest
  ): Promise<CreateGmailDraftResponse> {
    const clientId = process.env.GMAIL_CLIENT_ID?.trim();
    const clientSecret = process.env.GMAIL_CLIENT_SECRET?.trim();
    const refreshToken = process.env.GMAIL_REFRESH_TOKEN?.trim();

    if (!clientId || !clientSecret || !refreshToken) {
      throw new BadRequestException(
        'Gmail OAuth credentials are not configured on the server. Use "Open in Gmail" directly or set GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, and GMAIL_REFRESH_TOKEN.'
      );
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    });

    if (!tokenRes.ok) {
      throw new BadRequestException(
        `Unable to refresh Gmail OAuth token (HTTP ${tokenRes.status}).`
      );
    }

    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      throw new BadRequestException('Gmail OAuth token response omitted access_token.');
    }

    const brand = resolveBrandConfig(process.env);
    const safeTo = dto.to.replace(/[\r\n]/g, '').trim();
    const safeSubject = dto.subject.replace(/[\r\n]/g, '').trim();
    const boundary = `${brand.storagePrefix}_${randomUUID().replace(/-/g, '')}`;
    const safeFilename = (dto.filename || 'tailored-resume.md')
      .replace(/[^A-Za-z0-9._-]/g, '-')
      .replace(/(?:\.(?:pdf|md))?$/i, '.md');

    const rawMime = dto.resumeMarkdown?.trim()
      ? [
          `To: ${safeTo}`,
          `Subject: ${safeSubject}`,
          'MIME-Version: 1.0',
          `Content-Type: multipart/mixed; boundary="${boundary}"`,
          '',
          `--${boundary}`,
          'Content-Type: text/plain; charset="UTF-8"',
          '',
          dto.body,
          '',
          `--${boundary}`,
          `Content-Type: text/markdown; charset="UTF-8"; name="${safeFilename}"`,
          `Content-Disposition: attachment; filename="${safeFilename}"`,
          'Content-Transfer-Encoding: base64',
          '',
          Buffer.from(dto.resumeMarkdown, 'utf8').toString('base64'),
          `--${boundary}--`,
        ].join('\r\n')
      : [
          `To: ${safeTo}`,
          `Subject: ${safeSubject}`,
          'Content-Type: text/plain; charset="UTF-8"',
          '',
          dto.body,
        ].join('\r\n');

    const draftRes = await fetch(
      'https://gmail.googleapis.com/gmail/v1/users/me/drafts',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            raw: Buffer.from(rawMime, 'utf8').toString('base64url'),
          },
        }),
      }
    );

    if (!draftRes.ok) {
      throw new BadRequestException(
        `Gmail Draft creation failed (HTTP ${draftRes.status}).`
      );
    }

    const draftData = (await draftRes.json()) as { id?: string };
    return {
      draftId: draftData.id || 'created',
      gmailDraftUrl: 'https://mail.google.com/mail/u/0/#drafts',
    };
  }

  delete(id: string): { deleted: boolean; id: string } {
    const removed = this.storage.deleteApplication(id);
    if (!removed) {
      throw new NotFoundException(`Application packet "${id}" was not found.`);
    }
    return { deleted: true, id };
  }

  async generate(dto: GenerateApplicationRequest): Promise<ApplicationPacket> {
    const profile = dto.profile ?? this.storage.getProfile();
    if (!profile) {
      throw new BadRequestException(
        'No candidate profile loaded yet. Please ingest your resume or GitHub profile first.'
      );
    }

    const job =
      dto.job ?? (dto.jobId ? this.storage.getJobById(dto.jobId) : undefined);
    if (!job || !job.rawText?.trim()) {
      throw new BadRequestException(
        'No parsed job post found. Please parse a job description or post first.'
      );
    }

    const corpus = this.buildCandidateCorpus(profile);
    const ats = analyzeAtsAlignment(
      profile.skills,
      corpus,
      job.requiredSkills,
      job.niceToHaveSkills,
      job.rawText
    );

    const rankedProjects = this.rankProjects(profile.projects, job);
    const rankedSkills = this.rankSkills(profile.skills, ats.matchedSkills);

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    const generationModel =
      process.env.GEMINI_GENERATION_MODEL?.trim() || 'gemini-2.5-pro';

    let generationMode: 'gemini' | 'deterministic' = 'deterministic';
    let modelUsed: string | undefined;
    let aiPayload: GeminiPacketPayload | null = null;
    const notes: string[] = [];

    if (apiKey) {
      try {
        aiPayload = await this.generateWithGemini(
          apiKey,
          generationModel,
          profile,
          job,
          ats,
          rankedProjects
        );
        generationMode = 'gemini';
        modelUsed = generationModel;
      } catch {
        notes.push(
          'AI tailoring was unavailable for this request; completed cleanly with the built-in grounded engine.'
        );
      }
    } else {
      notes.push(
        'Generated with the built-in grounded engine using your verified profile and job requirements.'
      );
    }

    const fallback = this.buildDeterministicKit(
      profile,
      job,
      ats,
      rankedProjects
    );

    const tailoredSummary =
      aiPayload?.tailoredSummary?.trim() || fallback.tailoredSummary;
    const coverLetter = aiPayload?.coverLetter?.trim() || fallback.coverLetter;
    const shortPitch = aiPayload?.shortPitch?.trim() || fallback.shortPitch;
    const emailSubject = aiPayload?.emailSubject?.trim() || fallback.emailSubject;
    const emailBody = aiPayload?.emailBody?.trim() || fallback.emailBody;
    const promptChecklist =
      aiPayload?.promptChecklist && aiPayload.promptChecklist.length > 0
        ? aiPayload.promptChecklist
        : fallback.promptChecklist;

    const groundingNotes = Array.from(
      new Set([
        ...notes,
        ...(aiPayload?.groundingNotes ?? []),
        ...fallback.groundingNotes,
      ])
    );

    const resumeInput = {
      profile,
      tailoredSummary,
      rankedProjects,
      rankedSkills,
    };

    const now = new Date().toISOString();
    const packet: ApplicationPacket = {
      id: randomUUID(),
      jobId: job.id,
      createdAt: now,
      updatedAt: now,
      jobTitle: job.title,
      company: job.company,
      location: job.location,
      workMode: job.workMode,
      sourceUrl: job.sourceUrl,
      applicationEmail: job.applicationEmail,
      applicationLink: job.applicationLink,
      generationMode,
      modelUsed,
      ats,
      tailoredSummary,
      tailoredMarkdown: buildAtsMarkdown(resumeInput),
      tailoredPlainText: buildAtsPlainText(resumeInput),
      tailoredLatex: buildAtsLatex(resumeInput),
      coverLetter,
      shortPitch,
      emailSubject,
      emailBody,
      promptChecklist,
      groundingNotes,
    };

    return this.storage.saveApplication(packet);
  }

  private buildCandidateCorpus(profile: CandidateProfile): string {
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

  private rankProjects(
    projects: VerifiedProject[],
    job: ParsedJobPost
  ): VerifiedProject[] {
    const desired = new Set(
      [...job.requiredSkills, ...job.niceToHaveSkills].map((s) => s.toLowerCase())
    );
    const lowerRaw = job.rawText.toLowerCase();

    return [...projects].sort((a, b) => {
      const score = (proj: VerifiedProject): number => {
        let s = 0;
        for (const tech of proj.technologies) {
          if (desired.has(tech.toLowerCase())) s += 4;
          else if (lowerRaw.includes(tech.toLowerCase())) s += 2;
        }
        if (proj.source === 'merged') s += 3;
        if (proj.stars) s += Math.min(3, proj.stars);
        if (proj.highlights.length > 0) s += 1;
        return s;
      };
      return score(b) - score(a);
    });
  }

  private rankSkills(allSkills: string[], matched: string[]): string[] {
    const matchedSet = new Set(matched.map((s) => s.toLowerCase()));
    return [
      ...allSkills.filter((s) => matchedSet.has(s.toLowerCase())),
      ...allSkills.filter((s) => !matchedSet.has(s.toLowerCase())),
    ];
  }

  private async generateWithGemini(
    apiKey: string,
    model: string,
    profile: CandidateProfile,
    job: ParsedJobPost,
    ats: AtsMatchBreakdown,
    rankedProjects: VerifiedProject[]
  ): Promise<GeminiPacketPayload> {
    const ai = new GoogleGenAI({ apiKey });
    const evidence = {
      fullName: profile.fullName,
      email: profile.email,
      githubUrl: profile.githubUrl,
      summary: profile.summary,
      skills: profile.skills,
      experiences: profile.experiences,
      projects: rankedProjects.slice(0, 6).map((p) => ({
        name: p.name,
        url: p.url,
        description: p.description,
        highlights: p.highlights,
        technologies: p.technologies,
      })),
      education: profile.education,
    };

    const prompt = [
      'You are an honest, precision-focused technical career advisor.',
      'STRICT GROUNDING RULES:',
      '1. ONLY reference facts, employers, degrees, projects, technologies, and metrics explicitly present in VERIFIED_CANDIDATE_EVIDENCE.',
      '2. NEVER invent employers, titles, dates, metrics, or unverified skills.',
      '',
      `TARGET_ROLE: ${job.title} at ${job.company} (${job.location})`,
      `MATCHED_SKILLS: ${ats.matchedSkills.join(', ') || 'None'}`,
      `MISSING_REQUIRED_SKILLS (do not claim): ${ats.missingRequiredSkills.join(', ') || 'None'}`,
      `APPLICATION_EMAIL: ${job.applicationEmail || 'None'}`,
      `JOB_TEXT:\n${job.rawText.slice(0, 4000)}`,
      '',
      `VERIFIED_CANDIDATE_EVIDENCE:\n${JSON.stringify(evidence, null, 2)}`,
      '',
      'Return a single JSON object:',
      '{',
      '  "tailoredSummary": "2-3 sentence ATS-clean summary grounded strictly in verified experience/projects",',
      '  "coverLetter": "Concise 3-paragraph cover letter citing real projects and honest fit",',
      '  "shortPitch": "3-4 sentence DM/LinkedIn/Facebook pitch referencing real projects and GitHub/portfolio link",',
      '  "emailSubject": "Clear concise email subject for applying",',
      '  "emailBody": "Ready-to-send concise application email referencing real matching work",',
      '  "promptChecklist": [{ "prompt": "string", "answer": "string" }],',
      '  "groundingNotes": ["Short factual audit notes"]',
      '}',
    ].join('\n');

    const response = await withTimeout(
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          temperature: 0.2,
        },
      }),
      14000,
      'Gemini packet generation'
    );

    const text = response.text?.trim();
    if (!text) throw new Error('Empty response from Gemini API');

    const parsed = JSON.parse(stripJsonCodeFences(text)) as Partial<GeminiPacketPayload>;
    const checklist: PromptAnswer[] = Array.isArray(parsed.promptChecklist)
      ? parsed.promptChecklist
          .filter(
            (item): item is PromptAnswer =>
              Boolean(item) &&
              typeof item.prompt === 'string' &&
              typeof item.answer === 'string' &&
              item.prompt.trim().length > 0 &&
              item.answer.trim().length > 0
          )
          .map((item) => ({
            prompt: item.prompt.trim(),
            answer: item.answer.trim(),
          }))
      : [];

    return {
      tailoredSummary:
        typeof parsed.tailoredSummary === 'string'
          ? parsed.tailoredSummary.trim()
          : undefined,
      coverLetter:
        typeof parsed.coverLetter === 'string'
          ? parsed.coverLetter.trim()
          : undefined,
      shortPitch:
        typeof parsed.shortPitch === 'string' ? parsed.shortPitch.trim() : undefined,
      emailSubject:
        typeof parsed.emailSubject === 'string'
          ? parsed.emailSubject.trim()
          : undefined,
      emailBody:
        typeof parsed.emailBody === 'string' ? parsed.emailBody.trim() : undefined,
      promptChecklist: checklist,
      groundingNotes: Array.isArray(parsed.groundingNotes)
        ? parsed.groundingNotes.filter(
            (s): s is string => typeof s === 'string' && s.trim().length > 0
          )
        : [],
    };
  }

  private buildDeterministicKit(
    profile: CandidateProfile,
    job: ParsedJobPost,
    ats: AtsMatchBreakdown,
    rankedProjects: VerifiedProject[]
  ) {
    const topMatched = ats.matchedSkills.slice(0, 6);
    const topProjects = rankedProjects.slice(0, 3);
    const projectSummary = topProjects
      .map((p) => `${p.name} (${p.technologies.slice(0, 3).join(', ') || 'Software'})`)
      .join(', ');

    const summaryParts: string[] = [];
    if (profile.summary) {
      summaryParts.push(profile.summary.replace(/\.+$/, '') + '.');
    } else {
      summaryParts.push(
        `Software engineer targeting the ${job.title} role at ${job.company}.`
      );
    }
    if (topMatched.length > 0) {
      summaryParts.push(
        `Verified production and repository experience in ${topMatched.join(', ')}${
          topProjects.length > 0
            ? `, demonstrated in ${topProjects.map((p) => p.name).join(', ')}`
            : ''
        }.`
      );
    }

    const tailoredSummary = summaryParts.join(' ');

    const coverLetter = [
      `Dear ${job.company} Hiring Team,`,
      '',
      `I am applying for the ${job.title} role${
        job.location && job.location !== 'Unspecified' ? ` (${job.location})` : ''
      }. ${
        topMatched.length > 0
          ? `My verified technical experience aligns directly with your core stack in ${topMatched.join(
              ', '
            )}.`
          : profile.skills.length > 0
            ? `My verified background spans ${profile.skills.slice(0, 5).join(', ')}.`
            : 'My verified background reflects hands-on software engineering delivery.'
      }`,
      topProjects.length > 0
        ? `Across recent builds including ${projectSummary}, I have focused on clean application architecture, dependable interfaces, and maintainable code.`
        : profile.experiences[0]
          ? `Across prior work at ${profile.experiences[0].company}, I focused on reliable engineering delivery and maintainable code.`
          : 'I prioritize clear engineering architecture, reliable implementation, and thorough verification.',
      ats.adjacentSkills.length > 0 || ats.missingRequiredSkills.length > 0
        ? `Where your requirements extend to ${[
            ...ats.adjacentSkills,
            ...ats.missingRequiredSkills,
          ]
            .slice(0, 3)
            .join(', ')}, I bring transferable engineering fundamentals and ramp rapidly.`
        : `Thank you for reviewing my application and resume.`,
      '',
      'Best regards,',
      profile.fullName,
      profile.githubUrl ? `GitHub: ${profile.githubUrl}` : '',
    ]
      .filter((line, idx, arr) => line !== '' || arr[idx - 1] !== '')
      .join('\n');

    const shortPitch = [
      `Hi ${job.company} team — I saw your ${job.title} opening and wanted to share my profile.`,
      topMatched.length > 0
        ? `I build with ${topMatched.join(', ')}${
            topProjects[0] ? ` (most recently in ${topProjects[0].name})` : ''
          }.`
        : profile.skills.length > 0
          ? `I work across ${profile.skills.slice(0, 4).join(', ')}${
              topProjects[0] ? ` (including ${topProjects[0].name})` : ''
            }.`
          : topProjects[0]
            ? `My recent verified work includes ${topProjects[0].name}.`
            : 'I have documented engineering work ready for your review.',
      profile.githubUrl
        ? `Happy to share my tailored resume and code samples here: ${profile.githubUrl}`
        : `Happy to send over my tailored resume and walk through relevant work.`,
    ].join(' ');

    const emailSubject = `Application: ${job.title} — ${profile.fullName}`;
    const emailBody = [
      `Hello ${job.company} Team,`,
      '',
      `Please find my tailored resume attached for the ${job.title} role.`,
      topMatched.length > 0
        ? `Relevant verified skills: ${topMatched.join(', ')}.`
        : '',
      topProjects.length > 0
        ? `Selected public projects: ${topProjects
            .map((p) => `${p.name}${p.url ? ` (${p.url})` : ''}`)
            .join('; ')}.`
        : '',
      '',
      `Thank you for your time and consideration.`,
      '',
      profile.fullName,
      profile.email || '',
      profile.githubUrl || '',
    ]
      .filter((line, idx, arr) => line !== '' || arr[idx - 1] !== '')
      .join('\n');

    const promptChecklist: PromptAnswer[] = [
      {
        prompt: 'Primary Tech Stack Summary',
        answer:
          topMatched.length > 0
            ? `Core verified alignment: ${topMatched.join(
                ', '
              )}. Additional verified stack: ${profile.skills
                .filter((s) => !topMatched.includes(s))
                .slice(0, 6)
                .join(', ') || 'N/A'}.`
            : `Verified stack: ${profile.skills.slice(0, 8).join(', ') || 'See profile'}.`,
      },
      {
        prompt: 'Relevant Project Highlight',
        answer: topProjects[0]
          ? `${topProjects[0].name} — ${topProjects[0].description}${
              topProjects[0].url ? ` (${topProjects[0].url})` : ''
            }`
          : 'Add or ingest project repositories to surface a direct project reference.',
      },
      {
        prompt: 'Why This Role Fits Your Background',
        answer: `Your role emphasizes ${[
          ...job.requiredSkills.slice(0, 4),
          ...job.niceToHaveSkills.slice(0, 2),
        ].join(', ') || job.title}, aligning ${ats.fitScore}% with my verified skills and public code.`,
      },
      {
        prompt: 'Availability & Work Mode',
        answer: `Available for ${
          job.workMode !== 'unspecified' ? job.workMode : 'remote or on-site'
        } interviews and immediate/standard onboarding discussions.`,
      },
    ];

    const groundingNotes = [
      `Grounded strictly in ${profile.projects.length} verified project(s) and ${profile.experiences.length} experience entry(s).`,
      `Excluded ${ats.missingRequiredSkills.length} unverified required skill(s) from resume claims.`,
    ];

    return {
      tailoredSummary,
      coverLetter,
      shortPitch,
      emailSubject,
      emailBody,
      promptChecklist,
      groundingNotes,
    };
  }
}
