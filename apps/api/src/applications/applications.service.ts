import { randomUUID } from 'crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { GoogleGenAI } from '@google/genai';
import {
  analyzeAtsAlignment,
  buildAtsLatex,
  buildAtsMarkdown,
  buildAtsPlainText,
  buildDeterministicPortalAnswer,
  buildGroundingProofAndDiff,
  buildInterviewPrepKit,
  detectEmploymentType,
  detectRequiredYearsExperience,
  detectSeniorityLevel,
  extractSalaryInfo,
  guardEducationClaims,
  isPlaceholderCompany,
  markdownToPlainText,
  normalizeInlinePunctuation,
  normalizePacketStatus,
  resolveModelRoutingConfig,
  stripTrailingPlaceholderCompany,
  type AnswerPortalQuestionRequest,
  type AnswerPortalQuestionResponse,
  type ApplicationPacket,
  type AtsMatchBreakdown,
  type CandidateProfile,
  type CreateGmailDraftRequest,
  type CreateGmailDraftResponse,
  type GenerateApplicationRequest,
  type InterviewPrepKit,
  type InterviewQuestionItem,
  type InterviewTalkingPoint,
  type ParsedJobPost,
  type PromptAnswer,
  type UpdateApplicationRequest,
  type VerifiedProject,
} from '@jobcraft/shared';
import type { CookieMutation } from '../auth/auth.service';
import { GmailService } from '../gmail/gmail.service';
import { DEFAULT_WORKSPACE_KEY, StorageService } from '../storage/storage.service';

interface GeminiPacketPayload {
  tailoredSummary?: string;
  coverLetter?: string;
  shortPitch?: string;
  emailSubject?: string;
  emailBody?: string;
  promptChecklist?: PromptAnswer[];
  groundingNotes?: string[];
  interviewPrep?: InterviewPrepKit;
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
  constructor(
    private readonly storage: StorageService,
    private readonly gmailService: GmailService
  ) {}

  getAll(workspaceKey = DEFAULT_WORKSPACE_KEY): ApplicationPacket[] {
    return this.storage.getApplications(workspaceKey);
  }

  update(
    id: string,
    dto: UpdateApplicationRequest,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): ApplicationPacket {
    const existing =
      this.storage.getApplicationById(id, workspaceKey) ??
      (dto.packet && dto.packet.id === id ? dto.packet : undefined);
    if (!existing) {
      throw new NotFoundException(`Application packet "${id}" was not found.`);
    }

    const nextMarkdown = dto.tailoredMarkdown ?? existing.tailoredMarkdown;
    const nextPlainText =
      dto.tailoredMarkdown !== undefined
        ? markdownToPlainText(dto.tailoredMarkdown)
        : existing.tailoredPlainText;

    const now = new Date().toISOString();
    const nextStatus =
      dto.status !== undefined
        ? normalizePacketStatus(dto.status)
        : existing.status;
    const statusChanged =
      dto.status !== undefined && nextStatus !== existing.status;
    const nextAppliedAt =
      dto.appliedAt !== undefined
        ? dto.appliedAt.trim() || undefined
        : nextStatus === 'applied' && !existing.appliedAt
          ? now
          : existing.appliedAt;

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
      promptChecklist: Array.isArray(dto.promptChecklist)
        ? dto.promptChecklist
            .filter(
              (item) =>
                item &&
                typeof item.prompt === 'string' &&
                typeof item.answer === 'string' &&
                item.prompt.trim().length > 0 &&
                item.answer.trim().length > 0
            )
            .slice(0, 20)
        : existing.promptChecklist,
      status: nextStatus ?? 'draft_ready',
      statusUpdatedAt: statusChanged ? now : (existing.statusUpdatedAt ?? now),
      followUpNotes:
        dto.followUpNotes !== undefined
          ? dto.followUpNotes
          : existing.followUpNotes,
      followUpDate:
        dto.followUpDate !== undefined
          ? dto.followUpDate.trim() || undefined
          : existing.followUpDate,
      lastGmailDraftUrl:
        dto.lastGmailDraftUrl !== undefined
          ? dto.lastGmailDraftUrl.trim() || undefined
          : existing.lastGmailDraftUrl,
      lastGmailDraftedAt:
        dto.lastGmailDraftedAt !== undefined
          ? dto.lastGmailDraftedAt.trim() || undefined
          : existing.lastGmailDraftedAt,
      appliedAt: nextAppliedAt,
      updatedAt: now,
    };

    const saved = this.storage.saveApplication(updated, workspaceKey);
    const linkedRadar = this.storage
      .getRadarJobs(workspaceKey)
      .find((j) => j.packetId === saved.id || j.id === saved.radarJobId);
    if (linkedRadar) {
      const isApplied =
        saved.status === 'applied' ||
        saved.status === 'follow_up_due' ||
        saved.status === 'interview';
      this.storage.upsertRadarJob(
        {
          ...linkedRadar,
          bucket: isApplied ? 'applied' : linkedRadar.bucket,
          actionStatus: isApplied
            ? 'applied'
            : saved.status === 'gmail_drafted'
              ? 'gmail_draft_ready'
              : linkedRadar.actionStatus,
          appliedAt: isApplied ? (saved.appliedAt ?? now) : linkedRadar.appliedAt,
          followUpStatus:
            saved.status === 'interview'
              ? 'interviewing'
              : saved.status === 'follow_up_due'
                ? 'follow_up_due'
                : linkedRadar.followUpStatus,
          followUpDate: saved.followUpDate ?? linkedRadar.followUpDate,
          followUpNotes: saved.followUpNotes ?? linkedRadar.followUpNotes,
          resumeSnapshotMarkdown: saved.tailoredMarkdown,
          gmailDraftUrl: saved.lastGmailDraftUrl ?? linkedRadar.gmailDraftUrl,
          gmailDraftedAt: saved.lastGmailDraftedAt ?? linkedRadar.gmailDraftedAt,
        },
        workspaceKey
      );
    }

    return saved;
  }

  async createGmailDraft(
    dto: CreateGmailDraftRequest,
    headers: Record<string, string | string[] | undefined> = {}
  ): Promise<CreateGmailDraftResponse & { cookies: CookieMutation[] }> {
    return this.gmailService.createDraft(dto, headers);
  }

  delete(
    id: string,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): { deleted: boolean; id: string } {
    const removed = this.storage.deleteApplication(id, workspaceKey);
    if (!removed) {
      throw new NotFoundException(`Application packet "${id}" was not found.`);
    }
    return { deleted: true, id };
  }

  async generate(
    dto: GenerateApplicationRequest,
    workspaceKey = DEFAULT_WORKSPACE_KEY,
    options?: {
      skipAi?: boolean;
      aiTimeoutMs?: number;
      radarJobId?: string;
      sourceLabel?: string;
      deliveryChannel?: 'gmail_draft' | 'portal';
    }
  ): Promise<ApplicationPacket> {
    const profile = dto.profile ?? this.storage.getProfile(workspaceKey);
    if (!profile) {
      throw new BadRequestException(
        'No candidate profile loaded yet. Please ingest your resume or GitHub profile first.'
      );
    }

    const job =
      dto.job ??
      (dto.jobId ? this.storage.getJobById(dto.jobId, workspaceKey) : undefined);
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
    const { generationModel } = resolveModelRoutingConfig(process.env);

    let generationMode: 'gemini' | 'deterministic' = 'deterministic';
    let modelUsed: string | undefined;
    let aiPayload: GeminiPacketPayload | null = null;
    const notes: string[] = [];

    if (apiKey && !options?.skipAi) {
      try {
        aiPayload = await this.generateWithGemini(
          apiKey,
          generationModel,
          profile,
          job,
          ats,
          rankedProjects,
          options?.aiTimeoutMs ?? 14000
        );
        generationMode = 'gemini';
        modelUsed = generationModel;
      } catch {
        notes.push(
          'AI tailoring was unavailable for this request; generated directly from your verified resume and GitHub evidence.'
        );
      }
    } else {
      notes.push(
        'Generated directly from your verified profile and job requirements.'
      );
    }

    const fallback = this.buildDeterministicKit(
      profile,
      job,
      ats,
      rankedProjects
    );

    const formattingFixesApplied: string[] = [];
    const rawSummary =
      aiPayload?.tailoredSummary?.trim() || fallback.tailoredSummary;
    const rawCoverLetter =
      aiPayload?.coverLetter?.trim() || fallback.coverLetter;
    const rawShortPitch = aiPayload?.shortPitch?.trim() || fallback.shortPitch;
    const rawEmailBody = aiPayload?.emailBody?.trim() || fallback.emailBody;

    const summaryGuard = guardEducationClaims(
      normalizeInlinePunctuation(rawSummary),
      profile.education
    );
    const coverGuard = guardEducationClaims(rawCoverLetter, profile.education);
    const pitchGuard = guardEducationClaims(rawShortPitch, profile.education);
    const emailGuard = guardEducationClaims(rawEmailBody, profile.education);

    if (
      summaryGuard.fixed ||
      coverGuard.fixed ||
      pitchGuard.fixed ||
      emailGuard.fixed
    ) {
      formattingFixesApplied.push(
        'Protected ongoing/in-progress degree wording against completed-degree claims.'
      );
    }

    const tailoredSummary = stripTrailingPlaceholderCompany(summaryGuard.text);
    const coverLetter = coverGuard.text;
    const shortPitch = pitchGuard.text;
    const emailSubject = normalizeInlinePunctuation(
      aiPayload?.emailSubject?.trim() || fallback.emailSubject
    );
    const emailBody = emailGuard.text;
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

    const { groundingProof, diffSummary, bulletGrounding } =
      buildGroundingProofAndDiff({
        profile,
        job,
        ats,
        rankedProjects,
        rankedSkills,
        tailoredSummary,
        formattingFixesApplied,
      });

    const deterministicInterview = buildInterviewPrepKit({
      profile,
      jobTitle: job.title,
      company: job.company,
      workMode: job.workMode,
      ats,
      rankedProjects,
      responsibilities: job.responsibilities,
    });

    const interviewPrep: InterviewPrepKit = aiPayload?.interviewPrep
      ? {
          talkingPoints: aiPayload.interviewPrep.talkingPoints,
          likelyQuestions: aiPayload.interviewPrep.likelyQuestions,
          followUpAngles:
            aiPayload.interviewPrep.followUpAngles.length > 0
              ? aiPayload.interviewPrep.followUpAngles
              : deterministicInterview.followUpAngles,
        }
      : deterministicInterview;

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
      employmentType:
        job.employmentType ?? detectEmploymentType(job.title, job.rawText),
      seniority: job.seniority ?? detectSeniorityLevel(job.title, job.rawText),
      salary: job.salary ?? extractSalaryInfo(job.rawText).salary,
      requiredYearsExperience:
        job.requiredYearsExperience ?? detectRequiredYearsExperience(job.rawText),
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
      status: 'draft_ready',
      statusUpdatedAt: now,
      groundingProof,
      bulletGrounding,
      diffSummary,
      interviewPrep,
      radarJobId: options?.radarJobId,
      sourceLabel: options?.sourceLabel,
      deliveryChannel: options?.deliveryChannel,
    };

    return this.storage.saveApplication(packet, workspaceKey);
  }

  async answerPortalQuestion(
    packetId: string,
    dto: AnswerPortalQuestionRequest,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): Promise<AnswerPortalQuestionResponse> {
    const question = dto.question?.trim() ?? '';
    if (question.length < 3 || question.length > 1000) {
      throw new BadRequestException(
        'Enter a screening question between 3 and 1000 characters.'
      );
    }

    const packet = this.storage.getApplicationById(packetId, workspaceKey) ?? dto.packet;
    if (!packet) {
      throw new NotFoundException(
        'Application packet not found. Generate or open a packet first.'
      );
    }

    const profile = dto.profile ?? this.storage.getProfile(workspaceKey);
    const tone = dto.tone === 'detailed' ? 'detailed' : 'concise';
    const deterministic = buildDeterministicPortalAnswer({
      question,
      profile,
      packet,
      tone,
      maxWords: dto.maxWords,
    });

    let finalAnswer = deterministic.answer;
    let mode: 'gemini' | 'grounded' = 'grounded';

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    const { questionModel } = resolveModelRoutingConfig(process.env);
    if (apiKey && profile) {
      try {
        const ai = new GoogleGenAI({ apiKey });
        const evidenceBlock = {
          fullName: profile.fullName,
          summary: profile.summary,
          matchedSkills: packet.ats.matchedSkills,
          adjacentSkills: packet.ats.adjacentSkills,
          missingRequiredSkills: packet.ats.missingRequiredSkills,
          experiences: profile.experiences.slice(0, 4),
          projects: profile.projects.slice(0, 5).map((p) => ({
            name: p.name,
            url: p.url,
            technologies: p.technologies,
            highlights: p.highlights,
            description: p.description,
          })),
          education: profile.education,
        };
        const wordTarget = dto.maxWords ?? (tone === 'concise' ? 120 : 200);
        const prompt = [
          'Write a crisp, first-person answer to a job portal screening question.',
          'STRICT GROUNDING RULES:',
          '1. Use ONLY employers, roles, projects, URLs, skills, and facts from VERIFIED_EVIDENCE.',
          '2. NEVER claim skills listed under missingRequiredSkills; frame honest ramp-up via adjacentSkills if asked.',
          '3. Preserve ongoing/incomplete degree status without inventing completion dates.',
          `4. Keep response around or under ${wordTarget} words, plain prose.`,
          '',
          `TARGET_ROLE: ${packet.jobTitle} at ${packet.company}`,
          `QUESTION: ${question}`,
          `VERIFIED_EVIDENCE:\n${JSON.stringify(evidenceBlock, null, 2)}`,
        ].join('\n');

        const response = await withTimeout(
          ai.models.generateContent({
            model: questionModel,
            contents: prompt,
            config: { temperature: 0.2 },
          }),
          10000,
          'Gemini portal question answer'
        );
        const rawText = response.text?.trim();
        if (rawText) {
          const guarded = guardEducationClaims(
            stripTrailingPlaceholderCompany(normalizeInlinePunctuation(rawText)),
            profile.education
          );
          if (guarded.text.trim()) {
            finalAnswer = guarded.text.trim();
            mode = 'gemini';
          }
        }
      } catch {
        // keep deterministic grounded answer
      }
    }

    const answeredAt = new Date().toISOString();
    const wordCount = finalAnswer ? finalAnswer.split(/\s+/).filter(Boolean).length : 0;
    const entry: PromptAnswer = {
      prompt: question,
      answer: finalAnswer,
      evidenceUsed: deterministic.evidenceUsed,
      answeredAt,
    };

    const nextChecklist = [
      entry,
      ...packet.promptChecklist.filter(
        (item) => item.prompt.trim().toLowerCase() !== question.toLowerCase()
      ),
    ].slice(0, 20);

    const updatedPacket = this.storage.saveApplication(
      {
        ...packet,
        promptChecklist: nextChecklist,
        updatedAt: answeredAt,
      },
      workspaceKey
    );

    return {
      question,
      answer: finalAnswer,
      evidenceUsed: deterministic.evidenceUsed,
      wordCount,
      answeredAt,
      mode,
      packet: updatedPacket,
    };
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
    rankedProjects: VerifiedProject[],
    timeoutMs = 14000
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
      '3. Preserve exact education status (e.g., Ongoing, In Progress, Pursuing, Expected, or uncompleted coursework). NEVER fabricate graduation years or claim an ongoing/uncompleted degree is completed.',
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
      '  "groundingNotes": ["Short factual audit notes"],',
      '  "interviewPrep": {',
      '    "talkingPoints": [{ "topic": "string", "point": "string", "evidenceSource": "string" }],',
      '    "likelyQuestions": [{ "question": "string", "focusArea": "string", "suggestedApproach": "string", "supportingEvidence": "string" }],',
      '    "followUpAngles": ["string"]',
      '  }',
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
      timeoutMs,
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

    const rawPrep = parsed.interviewPrep;
    let interviewPrep: InterviewPrepKit | undefined;
    if (rawPrep && typeof rawPrep === 'object') {
      const talkingPoints: InterviewTalkingPoint[] = Array.isArray(rawPrep.talkingPoints)
        ? rawPrep.talkingPoints
            .filter(
              (t): t is InterviewTalkingPoint =>
                Boolean(t) &&
                typeof t.topic === 'string' &&
                typeof t.point === 'string' &&
                typeof t.evidenceSource === 'string' &&
                t.topic.trim().length > 0 &&
                t.point.trim().length > 0
            )
            .slice(0, 4)
        : [];
      const likelyQuestions: InterviewQuestionItem[] = Array.isArray(rawPrep.likelyQuestions)
        ? rawPrep.likelyQuestions
            .filter(
              (q): q is InterviewQuestionItem =>
                Boolean(q) &&
                typeof q.question === 'string' &&
                typeof q.focusArea === 'string' &&
                typeof q.suggestedApproach === 'string' &&
                q.question.trim().length > 0 &&
                q.suggestedApproach.trim().length > 0
            )
            .slice(0, 4)
        : [];
      const followUpAngles: string[] = Array.isArray(rawPrep.followUpAngles)
        ? rawPrep.followUpAngles
            .filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
            .slice(0, 3)
        : [];
      if (talkingPoints.length > 0 && likelyQuestions.length > 0) {
        interviewPrep = { talkingPoints, likelyQuestions, followUpAngles };
      }
    }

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
      interviewPrep,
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

    const safeCompanyName = isPlaceholderCompany(job.company) ? '' : job.company;

    const summaryParts: string[] = [];
    if (profile.summary) {
      summaryParts.push(profile.summary.replace(/\.+$/, '') + '.');
    } else {
      summaryParts.push(
        `Software engineer targeting the ${job.title} role${
          safeCompanyName ? ` at ${safeCompanyName}` : ''
        }.`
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
      safeCompanyName ? `Dear ${safeCompanyName} Hiring Team,` : 'Dear Hiring Team,',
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
        : profile.experiences[0] && !isPlaceholderCompany(profile.experiences[0].company)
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
      safeCompanyName
        ? `Hi ${safeCompanyName} team — I saw your ${job.title} opening and wanted to share my profile.`
        : `Hi team — I saw your ${job.title} opening and wanted to share my profile.`,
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
      safeCompanyName ? `Hello ${safeCompanyName} Team,` : 'Hello Hiring Team,',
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
          ? `${topProjects[0].name} — ${normalizeInlinePunctuation(topProjects[0].description)}${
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
