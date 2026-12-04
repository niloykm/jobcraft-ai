import { randomUUID } from 'crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { GoogleGenAI } from '@google/genai';
import {
  analyzeAtsAlignment,
  detectEmploymentType,
  detectRequiredYearsExperience,
  detectRoleFamilies,
  detectSeniorityLevel,
  extractBestApplicationEmail,
  extractSalaryInfo,
  extractSkillsFromText,
  isBlockedHostnameOrIp,
  isSafeExternalUrl,
  normalizeExternalUrl,
  normalizeSkillName,
  resolveBrandConfig,
  resolveModelRoutingConfig,
  type CandidateProfile,
  type EmploymentType,
  type IntakePlatform,
  type JobIntakeRequest,
  type ParsedJobPost,
  type RoleFamilyOption,
  type SeniorityLevel,
  type UrlFetchStatus,
  type WorkMode,
} from '@jobcraft/shared';
import { DEFAULT_WORKSPACE_KEY, StorageService } from '../storage/storage.service';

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

export const MAX_URL_REDIRECT_HOPS = 5;
const URL_FETCH_TIMEOUT_MS = 5000;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export type DnsLookupFn = (
  hostname: string,
  options: { all: true; verbatim: true }
) => Promise<Array<{ address: string; family: number }>>;

async function validateExternalUrlWithDns(
  rawUrl: string,
  lookupImpl: DnsLookupFn = dnsLookup
): Promise<{ safe: boolean; reason?: string; parsed?: URL }> {
  const safeCheck = isSafeExternalUrl(rawUrl);
  if (!safeCheck.safe || !safeCheck.parsed) {
    return { safe: false, reason: safeCheck.reason };
  }

  const host = safeCheck.parsed.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) === 0) {
    const records = await lookupImpl(host, { all: true, verbatim: true });
    if (!Array.isArray(records) || records.length === 0) {
      throw new Error('DNS lookup returned no addresses');
    }
    if (records.some((rec) => isBlockedHostnameOrIp(rec.address))) {
      return {
        safe: false,
        reason:
          'This URL resolves to a local, loopback, link-local, or private network address and cannot be fetched from the server. Paste the job description text directly below.',
      };
    }
  }

  return { safe: true, parsed: safeCheck.parsed };
}

interface UrlFetchOutcome {
  platform: IntakePlatform;
  urlStatus: UrlFetchStatus;
  urlNotice?: string;
  extractedTitle?: string;
  extractedText: string;
}

interface ExtractedFields {
  title: string;
  company: string;
  location: string;
  workMode: WorkMode;
  employmentType?: EmploymentType;
  seniority?: SeniorityLevel;
  roleFamilies?: RoleFamilyOption[];
  salary?: string;
  requiredYearsExperience?: number;
  requiredSkills: string[];
  niceToHaveSkills: string[];
  responsibilities: string[];
  applicationEmail?: string;
  applicationLink?: string;
  applicationInstructions?: string;
}

@Injectable()
export class JobsService {
  constructor(private readonly storage: StorageService) {}

  getJobs(workspaceKey = DEFAULT_WORKSPACE_KEY): ParsedJobPost[] {
    return this.storage.getJobs(workspaceKey);
  }

  deleteJob(
    id: string,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): { deleted: boolean; id: string } {
    const removed = this.storage.deleteJob(id, workspaceKey);
    if (!removed) {
      throw new NotFoundException(`Job intake "${id}" was not found.`);
    }
    return { deleted: true, id };
  }

  async intake(
    dto: JobIntakeRequest,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): Promise<ParsedJobPost> {
    const rawUrl = dto.sourceUrl?.trim();
    const sourceUrl = rawUrl ? normalizeExternalUrl(rawUrl) : undefined;
    const pastedText = dto.pastedText?.trim() || '';

    if (!sourceUrl && !pastedText) {
      throw new BadRequestException(
        'Provide a job board, LinkedIn, or social URL, or paste the job description text.'
      );
    }

    let urlOutcome: UrlFetchOutcome;
    if (!sourceUrl) {
      urlOutcome = {
        platform: 'pasted',
        urlStatus: 'not_provided',
        extractedText: '',
      };
    } else {
      const platform = this.classifyPlatform(sourceUrl);
      if (
        pastedText.length >= 120 &&
        (platform === 'linkedin' || platform === 'facebook')
      ) {
        urlOutcome = {
          platform,
          urlStatus: 'ok',
          extractedText: '',
        };
      } else {
        const fetched = await this.fetchUrlMetadata(sourceUrl);
        urlOutcome =
          pastedText.length >= 120 && fetched.urlStatus !== 'ok'
            ? {
                ...fetched,
                urlNotice: undefined,
                extractedText: '',
              }
            : fetched;
      }
    }

    const combinedText = [pastedText, urlOutcome.extractedText]
      .filter(Boolean)
      .join('\n\n')
      .trim();

    if (!combinedText) {
      return {
        id: `pending-${randomUUID().slice(0, 8)}`,
        createdAt: new Date().toISOString(),
        sourceUrl,
        platform: urlOutcome.platform,
        urlStatus: urlOutcome.urlStatus,
        urlNotice:
          urlOutcome.urlNotice ||
          'No readable job text was returned from that URL. Paste the job post text below to continue.',
        title: dto.manualTitle?.trim() || 'Awaiting Pasted Job Text',
        company: dto.manualCompany?.trim() || 'Unknown Company',
        location: 'Unspecified',
        workMode: 'unspecified',
        requiredSkills: [],
        niceToHaveSkills: [],
        responsibilities: [],
        applicationLink: sourceUrl,
        rawText: '',
        extractionMode: 'deterministic',
      };
    }

    const deterministic = this.parseDeterministically(
      combinedText,
      sourceUrl,
      urlOutcome.extractedTitle,
      dto.manualTitle,
      dto.manualCompany
    );

    let extracted = deterministic;
    let extractionMode: 'gemini' | 'deterministic' = 'deterministic';

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    const { extractionModel } = resolveModelRoutingConfig(process.env);

    if (apiKey && combinedText.length >= 40) {
      try {
        const aiResult = await this.extractWithGemini(
          apiKey,
          extractionModel,
          combinedText,
          deterministic
        );
        extracted = aiResult;
        extractionMode = 'gemini';
      } catch {
        // clean deterministic fallback
      }
    }

    const profile = this.storage.getProfile(workspaceKey);
    const atsPreview = profile
      ? analyzeAtsAlignment(
          profile.skills,
          this.buildCandidateCorpus(profile),
          extracted.requiredSkills,
          extracted.niceToHaveSkills,
          combinedText
        )
      : undefined;

    const parsed: ParsedJobPost = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      sourceUrl,
      platform: urlOutcome.platform,
      urlStatus: urlOutcome.urlStatus,
      urlNotice: urlOutcome.urlNotice,
      title: dto.manualTitle?.trim() || extracted.title,
      company: dto.manualCompany?.trim() || extracted.company,
      location: extracted.location,
      workMode: extracted.workMode,
      employmentType:
        extracted.employmentType ??
        detectEmploymentType(dto.manualTitle?.trim() || extracted.title, combinedText),
      seniority:
        extracted.seniority ??
        detectSeniorityLevel(dto.manualTitle?.trim() || extracted.title, combinedText),
      roleFamilies:
        extracted.roleFamilies && extracted.roleFamilies.length > 0
          ? extracted.roleFamilies
          : detectRoleFamilies(dto.manualTitle?.trim() || extracted.title, combinedText, [
              ...extracted.requiredSkills,
              ...extracted.niceToHaveSkills,
            ]),
      salary: extracted.salary ?? extractSalaryInfo(combinedText).salary,
      requiredYearsExperience:
        extracted.requiredYearsExperience ?? detectRequiredYearsExperience(combinedText),
      requiredSkills: extracted.requiredSkills,
      niceToHaveSkills: extracted.niceToHaveSkills,
      responsibilities: extracted.responsibilities,
      applicationEmail: extracted.applicationEmail,
      applicationLink: extracted.applicationLink || sourceUrl,
      applicationInstructions: extracted.applicationInstructions,
      rawText: combinedText,
      extractionMode,
      atsPreview,
    };

    if (combinedText.length >= 20) {
      this.storage.saveJob(parsed, workspaceKey);
    }

    return parsed;
  }

  private classifyPlatform(url: string): IntakePlatform {
    if (/linkedin\.com/i.test(url)) return 'linkedin';
    if (/facebook\.com|fb\.com|fb\.watch/i.test(url)) return 'facebook';
    return 'web';
  }

  private platformLabel(platform: IntakePlatform): string {
    if (platform === 'linkedin') return 'LinkedIn';
    if (platform === 'facebook') return 'Facebook';
    return 'The target website';
  }

  async fetchUrlMetadata(
    rawUrl: string,
    options?: {
      fetchImpl?: typeof fetch;
      lookupImpl?: DnsLookupFn;
    }
  ): Promise<UrlFetchOutcome> {
    const platform = this.classifyPlatform(rawUrl);
    const label = this.platformLabel(platform);
    const brand = resolveBrandConfig(process.env);
    const fetchImpl = options?.fetchImpl ?? fetch;
    const lookupImpl = options?.lookupImpl ?? dnsLookup;

    try {
      const initialCheck = await validateExternalUrlWithDns(rawUrl, lookupImpl);
      if (!initialCheck.safe || !initialCheck.parsed) {
        return {
          platform,
          urlStatus: 'invalid_url',
          urlNotice:
            initialCheck.reason ||
            'The entered URL cannot be fetched automatically. Paste the job post text below instead.',
          extractedText: '',
        };
      }

      let currentUrl = initialCheck.parsed.toString();
      let finalResponse: Response | undefined;
      const deadline = Date.now() + URL_FETCH_TIMEOUT_MS;

      for (let hop = 0; hop <= MAX_URL_REDIRECT_HOPS; hop += 1) {
        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) {
          const timeoutErr = new Error('URL fetch timed out');
          timeoutErr.name = 'TimeoutError';
          throw timeoutErr;
        }

        const res = await fetchImpl(currentUrl, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          redirect: 'manual',
          signal: AbortSignal.timeout(remainingMs),
        });

        if (REDIRECT_STATUSES.has(res.status)) {
          await res.body?.cancel().catch(() => undefined);
          const location = res.headers.get('location')?.trim();
          if (!location) {
            return {
              platform,
              urlStatus: 'blocked',
              urlNotice: `${label} returned an empty redirect target (HTTP ${res.status}). Paste the job description or post text below to proceed.`,
              extractedText: '',
            };
          }

          if (hop >= MAX_URL_REDIRECT_HOPS) {
            return {
              platform,
              urlStatus: 'blocked',
              urlNotice: `${label} exceeded the maximum redirect limit (${MAX_URL_REDIRECT_HOPS} hops). Paste the job description text below to proceed.`,
              extractedText: '',
            };
          }

          let resolvedTarget: string;
          try {
            resolvedTarget = new URL(location, currentUrl).toString();
          } catch {
            return {
              platform,
              urlStatus: 'invalid_url',
              urlNotice:
                'The target URL redirected to an invalid destination. Paste the job post text below instead.',
              extractedText: '',
            };
          }

          const hopCheck = await validateExternalUrlWithDns(resolvedTarget, lookupImpl);
          if (!hopCheck.safe || !hopCheck.parsed) {
            return {
              platform,
              urlStatus: 'invalid_url',
              urlNotice:
                hopCheck.reason ||
                'The redirect destination cannot be fetched automatically. Paste the job post text below instead.',
              extractedText: '',
            };
          }

          currentUrl = hopCheck.parsed.toString();
          continue;
        }

        finalResponse = res;
        break;
      }

      if (!finalResponse) {
        return {
          platform,
          urlStatus: 'blocked',
          urlNotice: `${label} exceeded the maximum redirect limit (${MAX_URL_REDIRECT_HOPS} hops). Paste the job description text below to proceed.`,
          extractedText: '',
        };
      }

      const res = finalResponse;

      if ([401, 403, 429, 999].includes(res.status)) {
        return {
          platform,
          urlStatus: 'blocked',
          urlNotice: `${label} restricted automated access (HTTP ${res.status}). Paste the post or job description text below so ${brand.productName} can parse every requirement cleanly.`,
          extractedText: '',
        };
      }

      if (!res.ok) {
        return {
          platform,
          urlStatus: 'blocked',
          urlNotice: `${label} returned HTTP ${res.status}. Paste the job description or post text below to proceed.`,
          extractedText: '',
        };
      }

      const finalUrl = res.url || currentUrl;
      const html = (await res.text()).slice(0, 120_000);

      const lowerHtml = html.toLowerCase();
      const redirectedToAuth = /authwall|\/login|checkpoint\/|\/uas\/login/i.test(
        finalUrl
      );
      const hasAuthWallCopy =
        /authwall|sign in to view|join linkedin|log into facebook|you must log in to continue/i.test(
          lowerHtml.slice(0, 12000)
        );

      const ogTitle = this.extractMetaTag(html, 'og:title');
      const titleTag = this.extractTitleTag(html);
      const ogDescription = this.extractMetaTag(html, 'og:description');
      const metaDescription = this.extractMetaTag(html, 'description');
      const mailtoMatches = Array.from(
        new Set(
          Array.from(
            html.matchAll(/mailto:([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/gi),
            (m) => `mailto:${m[1]}`
          )
        )
      );
      const bodyText = this.stripHtmlBody(html);
      const hasJobKeywords =
        /\b(requirements?|responsibilities|qualifications|experience|apply\s+now|what\s+you.?ll\s+do)\b/i.test(
          bodyText
        );

      const combinedMeta = [
        ogTitle || titleTag,
        ogDescription || metaDescription,
        mailtoMatches.length > 0 ? mailtoMatches.join(' ') : '',
      ]
        .filter(Boolean)
        .join('\n')
        .trim();

      const candidateText =
        bodyText.length > combinedMeta.length ? bodyText : combinedMeta;

      if (
        redirectedToAuth ||
        (hasAuthWallCopy && (!hasJobKeywords || candidateText.length < 400))
      ) {
        return {
          platform,
          urlStatus: 'login_wall',
          urlNotice: `${label} requires sign-in to view full post details. Paste the job description or post content below to analyze and generate your packet.`,
          extractedTitle: redirectedToAuth ? undefined : ogTitle || titleTag,
          extractedText:
            !redirectedToAuth && hasJobKeywords && combinedMeta.length >= 100
              ? combinedMeta
              : '',
        };
      }

      if (candidateText.length < 220) {
        return {
          platform,
          urlStatus: 'thin_html',
          urlNotice: `${label} returned minimal HTML metadata without full requirements. Paste the job post text below to extract all skills and tailor your packet.`,
          extractedTitle: ogTitle || titleTag,
          extractedText: combinedMeta.length >= 60 ? combinedMeta : '',
        };
      }

      return {
        platform,
        urlStatus: 'ok',
        extractedTitle: ogTitle || titleTag,
        extractedText: [combinedMeta, bodyText].filter(Boolean).join('\n\n').slice(0, 5000),
      };
    } catch (error) {
      const isTimeout =
        error instanceof Error &&
        (error.name === 'TimeoutError' || error.name === 'AbortError');
      return {
        platform,
        urlStatus: isTimeout ? 'timeout' : 'blocked',
        urlNotice: isTimeout
          ? `${label} timed out while fetching metadata. Paste the post text below to parse it immediately.`
          : `${label} could not be fetched automatically (${
              error instanceof Error ? error.message : 'network error'
            }). Paste the job text below to continue.`,
        extractedText: '',
      };
    }
  }

  private extractTitleTag(html: string): string | undefined {
    const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    return match?.[1] ? this.decodeHtmlEntities(match[1]).trim() : undefined;
  }

  private extractMetaTag(html: string, name: string): string | undefined {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const patterns = [
      new RegExp(
        `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([\\s\\S]*?)["']`,
        'i'
      ),
      new RegExp(
        `<meta[^>]+content=["']([\\s\\S]*?)["'][^>]+(?:property|name)=["']${escaped}["']`,
        'i'
      ),
    ];
    for (const pattern of patterns) {
      const m = html.match(pattern);
      if (m?.[1]) return this.decodeHtmlEntities(m[1]).trim();
    }
    return undefined;
  }

  private stripHtmlBody(html: string): string {
    return this.decodeHtmlEntities(
      html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
        .replace(/<\/(p|div|li|h[1-6]|section|article|br)>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
    )
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, 4000);
  }

  private decodeHtmlEntities(input: string): string {
    return input
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, ' ');
  }

  private parseDeterministically(
    text: string,
    sourceUrl?: string,
    ogTitle?: string,
    manualTitle?: string,
    manualCompany?: string
  ): ExtractedFields {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const bestEmail = extractBestApplicationEmail(text);
    const urls = text.match(/https?:\/\/[^\s)>,]+/g) ?? [];
    const applyUrl =
      urls.find((u) => !/linkedin\.com|facebook\.com|fb\.com/i.test(u)) || sourceUrl;

    let title = manualTitle?.trim() || '';
    let company = manualCompany?.trim() || '';
    let location = '';

    for (const line of lines.slice(0, 14)) {
      const roleMatch = line.match(
        /^(?:role|position|job\s*title|title|hiring(?:\s*for)?)\s*[:\-]\s*(.+)$/i
      );
      if (roleMatch?.[1] && !title) {
        title = roleMatch[1].trim();
      }
      const companyMatch = line.match(
        /^(?:company|organization|employer|team|startup)\s*[:\-]\s*(.+)$/i
      );
      if (companyMatch?.[1] && !company) {
        company = companyMatch[1].trim();
      }
      const locMatch = line.match(/^(?:location|workplace|based\s*in)\s*[:\-]\s*(.+)$/i);
      if (locMatch?.[1] && !location) {
        location = locMatch[1].trim();
      }
    }

    if (!title) {
      const firstMeaningful =
        lines.find(
          (l) =>
            l.length >= 4 &&
            l.length <= 100 &&
            !/^https?:\/\//i.test(l) &&
            !/@/.test(l)
        ) ||
        ogTitle ||
        'Software Engineer';

      const atSplit = firstMeaningful.match(/^(.+?)\s+(?:at|@|-|—|\|)\s+(.+)$/i);
      if (atSplit?.[1] && atSplit[2] && atSplit[1].length <= 65) {
        title = atSplit[1].replace(/^(?:we are hiring|hiring)\s*[:\-]?\s*/i, '').trim();
        if (!company) company = atSplit[2].split(/[|•]/)[0]?.trim() || '';
      } else {
        title = firstMeaningful.replace(/^(?:we are hiring|hiring)\s*[:\-]?\s*/i, '').trim();
      }
    }

    if (!company) {
      const atInText = text.match(/\b(?:join|at)\s+([A-Z][A-Za-z0-9&.\- ]{1,36}?)(?:\s+as|\s+to|[,.!\n])/);
      if (atInText?.[1]) {
        company = atInText[1].trim();
      } else if (bestEmail) {
        const domain = bestEmail.split('@')[1]?.split('.')[0];
        if (domain && !/^(gmail|yahoo|outlook|hotmail|proton)$/i.test(domain)) {
          company = domain.charAt(0).toUpperCase() + domain.slice(1);
        }
      }
    }

    let workMode: WorkMode = 'unspecified';
    if (/\bremote\b/i.test(text)) workMode = 'remote';
    else if (/\bhybrid\b/i.test(text)) workMode = 'hybrid';
    else if (/\bon[\s-]?site\b|\bin[\s-]?office\b/i.test(text)) workMode = 'onsite';

    if (!location) {
      if (workMode === 'remote') location = 'Remote';
      else if (workMode === 'hybrid') location = 'Hybrid';
      else location = 'Unspecified';
    }

    const niceMarker = text.search(
      /\b(?:nice\s+to\s+have|bonus(?:\s+skills)?|preferred(?:\s+qualifications)?|plus)\b/i
    );
    const reqSegment = niceMarker > 0 ? text.slice(0, niceMarker) : text;
    const niceSegment = niceMarker > 0 ? text.slice(niceMarker) : '';

    const requiredSkills = extractSkillsFromText(reqSegment);
    const reqLower = new Set(requiredSkills.map((s) => s.toLowerCase()));
    const niceToHaveSkills = extractSkillsFromText(niceSegment).filter(
      (s) => !reqLower.has(s.toLowerCase())
    );

    const responsibilities: string[] = [];
    for (const line of lines) {
      if (/^(?:[-*•]|\d+[.)])\s+/.test(line)) {
        const cleaned = line.replace(/^(?:[-*•]|\d+[.)])\s+/, '').trim();
        if (cleaned.length >= 16 && responsibilities.length < 8) {
          responsibilities.push(cleaned);
        }
      }
    }
    if (responsibilities.length === 0) {
      const sentences = text
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 30 && s.length <= 220);
      responsibilities.push(...sentences.slice(0, 5));
    }

    const applyLines = lines.filter((line) =>
      /\b(?:apply|send\s+(?:your\s+)?(?:cv|resume)|subject|dm|inbox|portfolio|reach\s+out)\b/i.test(
        line
      )
    );
    const applicationInstructions =
      applyLines.length > 0 ? applyLines.slice(0, 3).join(' ') : undefined;

    const finalTitle = title || 'Software Engineer';
    const salaryInfo = extractSalaryInfo(text);

    return {
      title: finalTitle,
      company: company || 'Hiring Team',
      location,
      workMode,
      employmentType: detectEmploymentType(finalTitle, text),
      seniority: detectSeniorityLevel(finalTitle, text),
      roleFamilies: detectRoleFamilies(finalTitle, text, [
        ...requiredSkills,
        ...niceToHaveSkills,
      ]),
      salary: salaryInfo.salary,
      requiredYearsExperience: detectRequiredYearsExperience(text),
      requiredSkills,
      niceToHaveSkills,
      responsibilities,
      applicationEmail: bestEmail,
      applicationLink: applyUrl,
      applicationInstructions,
    };
  }

  private async extractWithGemini(
    apiKey: string,
    model: string,
    rawText: string,
    fallback: ExtractedFields
  ): Promise<ExtractedFields> {
    const ai = new GoogleGenAI({ apiKey });
    const prompt = [
      'Extract structured job posting metadata strictly from the provided JOB_POST_TEXT.',
      'Do not invent skills or emails that do not appear in the text.',
      '',
      'JOB_POST_TEXT:',
      rawText.slice(0, 5000),
      '',
      'Return JSON matching:',
      '{',
      '  "title": "string",',
      '  "company": "string",',
      '  "location": "string",',
      '  "workMode": "remote | hybrid | onsite | unspecified",',
      '  "requiredSkills": ["string"],',
      '  "niceToHaveSkills": ["string"],',
      '  "responsibilities": ["string"],',
      '  "applicationEmail": "string or null",',
      '  "applicationLink": "string or null",',
      '  "applicationInstructions": "string or null"',
      '}',
    ].join('\n');

    const response = await withTimeout(
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
      }),
      8000,
      'Gemini job extraction'
    );

    const text = response.text?.trim();
    if (!text) return fallback;

    const parsed = JSON.parse(stripJsonCodeFences(text)) as Partial<ExtractedFields>;
    const normalizeList = (arr: unknown): string[] =>
      Array.isArray(arr)
        ? Array.from(
            new Set(
              arr
                .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
                .map((x) => normalizeSkillName(x))
            )
          )
        : [];

    const reqSkills = normalizeList(parsed.requiredSkills);
    const niceSkills = normalizeList(parsed.niceToHaveSkills);

    return {
      title:
        typeof parsed.title === 'string' && parsed.title.trim()
          ? parsed.title.trim()
          : fallback.title,
      company:
        typeof parsed.company === 'string' && parsed.company.trim()
          ? parsed.company.trim()
          : fallback.company,
      location:
        typeof parsed.location === 'string' && parsed.location.trim()
          ? parsed.location.trim()
          : fallback.location,
      workMode:
        parsed.workMode === 'remote' ||
        parsed.workMode === 'hybrid' ||
        parsed.workMode === 'onsite' ||
        parsed.workMode === 'unspecified'
          ? parsed.workMode
          : fallback.workMode,
      requiredSkills: reqSkills.length > 0 ? reqSkills : fallback.requiredSkills,
      niceToHaveSkills:
        niceSkills.length > 0 ? niceSkills : fallback.niceToHaveSkills,
      responsibilities: Array.isArray(parsed.responsibilities)
        ? parsed.responsibilities
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .slice(0, 8)
        : fallback.responsibilities,
      applicationEmail:
        typeof parsed.applicationEmail === 'string' && parsed.applicationEmail.includes('@')
          ? parsed.applicationEmail.trim()
          : fallback.applicationEmail,
      applicationLink:
        typeof parsed.applicationLink === 'string' && parsed.applicationLink.startsWith('http')
          ? parsed.applicationLink.trim()
          : fallback.applicationLink,
      applicationInstructions:
        typeof parsed.applicationInstructions === 'string' &&
        parsed.applicationInstructions.trim()
          ? parsed.applicationInstructions.trim()
          : fallback.applicationInstructions,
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
}
