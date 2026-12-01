import {
  deduplicateRadarJobRecords,
  DEFAULT_RADAR_PREFERENCES,
  markdownToPlainText,
  normalizePacketStatus,
  normalizeRadarPreferences,
  type AnswerPortalQuestionRequest,
  type AnswerPortalQuestionResponse,
  type ApplicationPacket,
  type AuthSessionState,
  type CandidateProfile,
  type CreateGmailDraftRequest,
  type CreateGmailDraftResponse,
  type EntitlementFeature,
  type GenerateApplicationRequest,
  type GmailAuthUrlResponse,
  type GmailConnectionStatus,
  type HealthResponse,
  type IngestProfileRequest,
  type IngestProfileResponse,
  type JobIntakeRequest,
  type ParsedJobPost,
  type RadarDigestResponse,
  type RadarJobRecord,
  type RadarNotification,
  type RadarPreferences,
  type RadarQueueItem,
  type RadarScanRequest,
  type RadarScanResponse,
  type RadarScanSummary,
  type RadarStateResponse,
  type SendEmailOtpResponse,
  type UpdateApplicationRequest,
  type UpdateRadarJobRequest,
  type VerifyEmailOtpRequest,
  type VerifyEmailOtpResponse,
} from '@jobcraft/shared';
import { brandConfig } from './brand';
import { EntitlementError, isEntitlementError } from './entitlements';

const API_BASE = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') || '';

const PREFIX = brandConfig.storagePrefix;
const DEFAULT_SCOPE = 'default';
let activeScope = DEFAULT_SCOPE;

export const WORKSPACE_UPDATED_EVENT = `${PREFIX}:workspace-updated`;
export const AUTH_UPDATED_EVENT = `${PREFIX}:auth-updated`;
export const RADAR_UPDATED_EVENT = `${PREFIX}:radar-updated`;
export const OPEN_AUTH_MODAL_EVENT = `${PREFIX}:open-auth-modal`;

export function requestOpenAuthModal(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OPEN_AUTH_MODAL_EVENT));
}

function sanitizeScope(scope: string): string {
  const cleaned = scope
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || DEFAULT_SCOPE;
}

function getScopedPrefix(): string {
  return activeScope === DEFAULT_SCOPE ? PREFIX : `${PREFIX}.u.${activeScope}`;
}

function storageKey(suffix: string): string {
  return `${getScopedPrefix()}.${suffix}`;
}

const LEGACY_SUFFIX_KEYS: Record<string, string> = {
  profile: 'jobcraft.profile',
  jobs: 'jobcraft.jobs',
  applications: 'jobcraft.applications',
};

export function setActiveWorkspaceScope(scope: string): void {
  const next = sanitizeScope(scope);
  if (next === activeScope) return;
  activeScope = next;
  emitWorkspaceUpdate();
  emitAuthUpdate();
}

export function getActiveWorkspaceScope(): string {
  return activeScope;
}

export class GmailAuthError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = 'GmailAuthError';
    this.code = code;
  }
}

export function isGmailAuthError(error: unknown): error is GmailAuthError {
  return error instanceof GmailAuthError;
}

export class AuthApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly retryAfterSeconds?: number;
  readonly remainingAttempts?: number;
  readonly missingEnvVars?: string[];
  readonly missingSmtpEnvVars?: string[];
  readonly invalidEnvVars?: string[];

  constructor(
    message: string,
    options: {
      status: number;
      code?: string;
      retryAfterSeconds?: number;
      remainingAttempts?: number;
      missingEnvVars?: string[];
      missingSmtpEnvVars?: string[];
      invalidEnvVars?: string[];
    }
  ) {
    super(message);
    this.name = 'AuthApiError';
    this.status = options.status;
    this.code = options.code;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.remainingAttempts = options.remainingAttempts;
    this.missingEnvVars = options.missingEnvVars;
    this.missingSmtpEnvVars = options.missingSmtpEnvVars;
    this.invalidEnvVars = options.invalidEnvVars;
  }
}

function emitWorkspaceUpdate(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(WORKSPACE_UPDATED_EVENT));
}

function emitAuthUpdate(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(AUTH_UPDATED_EVENT));
}

export function emitRadarUpdate(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(RADAR_UPDATED_EVENT));
}

function readLocal<T>(suffix: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const key = storageKey(suffix);
    const raw = window.localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as T;
    if (activeScope === DEFAULT_SCOPE) {
      const legacyKey = LEGACY_SUFFIX_KEYS[suffix];
      if (legacyKey && legacyKey !== key) {
        const legacyRaw = window.localStorage.getItem(legacyKey);
        if (legacyRaw) return JSON.parse(legacyRaw) as T;
      }
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function writeLocal<T>(suffix: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(suffix), JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

function removeLocal(suffix: string): void {
  if (typeof window === 'undefined') return;
  try {
    const key = storageKey(suffix);
    window.localStorage.removeItem(key);
    if (activeScope === DEFAULT_SCOPE) {
      const legacyKey = LEGACY_SUFFIX_KEYS[suffix];
      if (legacyKey && legacyKey !== key) {
        window.localStorage.removeItem(legacyKey);
      }
    }
  } catch {
    // ignore storage errors
  }
}

function readDeletedIds(suffix: string): Set<string> {
  const list = readLocal<string[]>(suffix, []);
  return new Set(Array.isArray(list) ? list : []);
}

function addDeletedId(suffix: string, id: string): void {
  const existing = readLocal<string[]>(suffix, []);
  const next = [id, ...existing.filter((item) => item !== id)].slice(0, 100);
  writeLocal(suffix, next);
}

function removeDeletedId(suffix: string, id: string): void {
  const existing = readLocal<string[]>(suffix, []);
  if (!existing.includes(id)) return;
  writeLocal(
    suffix,
    existing.filter((item) => item !== id)
  );
}

function parseTimestamp(iso?: string): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

export interface WorkspaceSummary {
  jobsCount: number;
  hasProfile: boolean;
  skillsCount: number;
  packetsCount: number;
  eligibleRadarCount: number;
  appliedRadarCount: number;
  unreadAlertsCount: number;
}

export function readWorkspaceSummary(): WorkspaceSummary {
  if (typeof window === 'undefined') {
    return {
      jobsCount: 0,
      hasProfile: false,
      skillsCount: 0,
      packetsCount: 0,
      eligibleRadarCount: 0,
      appliedRadarCount: 0,
      unreadAlertsCount: 0,
    };
  }
  const profile = readLocal<CandidateProfile | null>('profile', null);
  const jobs = readLocal<ParsedJobPost[]>('jobs', []);
  const apps = readLocal<ApplicationPacket[]>('applications', []);
  const radarJobs = readLocal<RadarJobRecord[]>('radar_jobs', []);
  const notifications = readLocal<RadarNotification[]>('radar_notifications', []);
  return {
    jobsCount: Array.isArray(jobs) ? jobs.filter((j) => Boolean(j.rawText)).length : 0,
    hasProfile: Boolean(profile),
    skillsCount: profile?.skills?.length ?? 0,
    packetsCount: Array.isArray(apps) ? apps.length : 0,
    eligibleRadarCount: Array.isArray(radarJobs)
      ? radarJobs.filter((j) => j.bucket === 'eligible').length
      : 0,
    appliedRadarCount: Array.isArray(radarJobs)
      ? radarJobs.filter((j) => j.bucket === 'applied').length
      : 0,
    unreadAlertsCount: Array.isArray(notifications)
      ? notifications.filter((n) => !n.read).length
      : 0,
  };
}

interface ApiErrorBody {
  message?: string | string[];
  code?: string;
  feature?: EntitlementFeature;
  upgradeUrl?: string;
  retryAfterSeconds?: number;
  remainingAttempts?: number;
  missingEnvVars?: string[];
  missingSmtpEnvVars?: string[];
  invalidEnvVars?: string[];
}

async function parseErrorAndThrow(
  response: Response,
  fallbackPrefix: string
): Promise<never> {
  let message = `${fallbackPrefix} (${response.status})`;
  let errBody: ApiErrorBody | null = null;
  try {
    errBody = (await response.json()) as ApiErrorBody;
    if (Array.isArray(errBody.message)) {
      message = errBody.message.join(', ');
    } else if (typeof errBody.message === 'string' && errBody.message.trim()) {
      message = errBody.message;
    }
  } catch {
    // keep fallback message
  }

  if (
    (response.status === 401 || response.status === 402 || response.status === 403) &&
    (errBody?.code === 'AUTH_REQUIRED' || errBody?.code === 'ENTITLEMENT_REQUIRED')
  ) {
    throw new EntitlementError(message, {
      code: errBody.code,
      feature: errBody.feature,
      upgradeUrl: errBody.upgradeUrl,
    });
  }

  if (
    response.status === 401 &&
    (errBody?.code === 'GMAIL_NOT_CONNECTED' ||
      errBody?.code === 'GMAIL_REAUTH_REQUIRED')
  ) {
    throw new GmailAuthError(message, errBody.code);
  }

  const retryHeader = response.headers.get('Retry-After');
  const parsedRetryAfter = retryHeader
    ? Number.parseInt(retryHeader, 10)
    : Number.NaN;
  const retryAfterSeconds =
    typeof errBody?.retryAfterSeconds === 'number'
      ? errBody.retryAfterSeconds
      : Number.isFinite(parsedRetryAfter) && parsedRetryAfter > 0
        ? parsedRetryAfter
        : undefined;

  if (
    errBody?.code?.startsWith('OTP_') ||
    errBody?.code?.startsWith('SMTP_') ||
    errBody?.code?.startsWith('GOOGLE_OAUTH_') ||
    errBody?.code === 'INVALID_EMAIL' ||
    retryAfterSeconds !== undefined
  ) {
    throw new AuthApiError(message, {
      status: response.status,
      code: errBody?.code,
      retryAfterSeconds,
      remainingAttempts:
        typeof errBody?.remainingAttempts === 'number'
          ? errBody.remainingAttempts
          : undefined,
      missingEnvVars: errBody?.missingEnvVars,
      missingSmtpEnvVars: errBody?.missingSmtpEnvVars,
      invalidEnvVars: errBody?.invalidEnvVars,
    });
  }

  throw new Error(message);
}

async function fetchWithTimeout(
  url: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<Response> {
  const { timeoutMs = 15000, signal: externalSignal, ...rest } = init ?? {};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  try {
    return await fetch(url, {
      ...rest,
      credentials: 'include',
      signal: controller.signal,
      cache: 'no-store',
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      if (externalSignal?.aborted) {
        throw error;
      }
      throw new Error('The request timed out. Please try again.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function requestJson<T>(
  path: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<T> {
  const response = await fetchWithTimeout(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    return parseErrorAndThrow(response, 'Request failed');
  }

  return (await response.json()) as T;
}

export async function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/api/health', { timeoutMs: 6000 });
}

export async function fetchAuthSession(): Promise<AuthSessionState> {
  const session = await requestJson<AuthSessionState>('/api/auth/session', {
    timeoutMs: 6000,
  });
  setActiveWorkspaceScope(
    session.authenticated && session.user ? session.user.id : DEFAULT_SCOPE
  );
  return session;
}

export async function fetchGoogleSignInUrl(
  returnTo = '/',
  includeGmail = true
): Promise<GmailAuthUrlResponse> {
  return requestJson<GmailAuthUrlResponse>(
    `/api/auth/google/url?returnTo=${encodeURIComponent(
      returnTo
    )}&includeGmail=${includeGmail ? 'true' : 'false'}`,
    { timeoutMs: 8000 }
  );
}

export async function signOutAccount(): Promise<{ signedOut: boolean }> {
  const res = await requestJson<{ signedOut: boolean }>('/api/auth/logout', {
    method: 'POST',
    timeoutMs: 8000,
  });
  setActiveWorkspaceScope(DEFAULT_SCOPE);
  return res;
}

export async function sendEmailOtp(
  email: string
): Promise<SendEmailOtpResponse> {
  return requestJson<SendEmailOtpResponse>('/api/auth/otp/send', {
    method: 'POST',
    body: JSON.stringify({ email }),
    timeoutMs: 15000,
  });
}

export async function verifyEmailOtp(
  payload: VerifyEmailOtpRequest
): Promise<VerifyEmailOtpResponse> {
  const res = await requestJson<VerifyEmailOtpResponse>('/api/auth/otp/verify', {
    method: 'POST',
    body: JSON.stringify(payload),
    timeoutMs: 10000,
  });
  if (res.session.authenticated && res.session.user) {
    setActiveWorkspaceScope(res.session.user.id);
  }
  return res;
}

export async function fetchProfile(options?: {
  signal?: AbortSignal;
}): Promise<CandidateProfile | null> {
  const clearedAt = readLocal<string | null>('profile_cleared_at', null);
  if (options?.signal?.aborted) {
    return readLocal<CandidateProfile | null>('profile', null);
  }
  try {
    const data = await requestJson<{ profile: CandidateProfile | null }>(
      '/api/profile',
      { signal: options?.signal }
    );
    if (options?.signal?.aborted) {
      return readLocal<CandidateProfile | null>('profile', null);
    }
    if (data.profile) {
      const serverUpdated = parseTimestamp(data.profile.updatedAt);
      const clearedMs = parseTimestamp(clearedAt ?? undefined);
      if (clearedAt && serverUpdated <= clearedMs) {
        return null;
      }
      removeLocal('profile_cleared_at');
      writeLocal('profile', data.profile);
      emitWorkspaceUpdate();
      return data.profile;
    }
  } catch {
    // fall back to browser cache
  }
  return readLocal<CandidateProfile | null>('profile', null);
}

export async function clearProfile(): Promise<void> {
  writeLocal('profile_cleared_at', new Date().toISOString());
  removeLocal('profile');
  emitWorkspaceUpdate();
  try {
    await requestJson<{ cleared: boolean }>('/api/profile', {
      method: 'DELETE',
    });
  } catch {
    // ignore if cold serverless instance
  }
}

export interface ParsedResumeFileResponse {
  filename: string;
  text: string;
  pageCount?: number;
  charCount: number;
}

export async function parseResumeFile(
  file: File
): Promise<ParsedResumeFileResponse> {
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetchWithTimeout(`${API_BASE}/api/profile/parse-file`, {
    method: 'POST',
    body: formData,
    timeoutMs: 25000,
  });

  if (!response.ok) {
    return parseErrorAndThrow(response, 'Unable to extract file');
  }

  return (await response.json()) as ParsedResumeFileResponse;
}

export async function ingestProfile(
  payload: IngestProfileRequest
): Promise<IngestProfileResponse> {
  const result = await requestJson<IngestProfileResponse>('/api/profile/ingest', {
    method: 'POST',
    body: JSON.stringify(payload),
    timeoutMs: 25000,
  });
  removeLocal('profile_cleared_at');
  writeLocal('profile', result.profile);
  emitWorkspaceUpdate();
  return result;
}

export async function intakeJobPost(
  payload: JobIntakeRequest
): Promise<ParsedJobPost> {
  const cachedProfile = readLocal<CandidateProfile | null>('profile', null);
  const body = API_BASE
    ? payload
    : { ...payload, profile: cachedProfile ?? undefined };

  const parsed = await requestJson<ParsedJobPost>('/api/jobs/intake', {
    method: 'POST',
    body: JSON.stringify(body),
    timeoutMs: 25000,
  });

  if (parsed.rawText) {
    removeDeletedId('deleted_jobs', parsed.id);
    const existing = readLocal<ParsedJobPost[]>('jobs', []);
    writeLocal(
      'jobs',
      [parsed, ...existing.filter((item) => item.id !== parsed.id)].slice(0, 40)
    );
    emitWorkspaceUpdate();
  }
  return parsed;
}

export async function fetchJobs(): Promise<ParsedJobPost[]> {
  const deletedIds = readDeletedIds('deleted_jobs');
  const local = readLocal<ParsedJobPost[]>('jobs', []).filter(
    (item) => !deletedIds.has(item.id)
  );
  try {
    const data = await requestJson<{ jobs: ParsedJobPost[] }>('/api/jobs');
    const mergedMap = new Map<string, ParsedJobPost>();
    for (const j of data.jobs) {
      if (!deletedIds.has(j.id)) mergedMap.set(j.id, j);
    }
    for (const j of local) {
      const existing = mergedMap.get(j.id);
      if (
        !existing ||
        parseTimestamp(j.createdAt) > parseTimestamp(existing.createdAt)
      ) {
        mergedMap.set(j.id, j);
      }
    }
    const merged = Array.from(mergedMap.values()).sort(
      (a, b) => parseTimestamp(b.createdAt) - parseTimestamp(a.createdAt)
    );
    writeLocal('jobs', merged);
    emitWorkspaceUpdate();
    return merged;
  } catch {
    return local;
  }
}

export async function deleteJob(id: string): Promise<void> {
  addDeletedId('deleted_jobs', id);
  const existing = readLocal<ParsedJobPost[]>('jobs', []);
  writeLocal(
    'jobs',
    existing.filter((item) => item.id !== id)
  );
  emitWorkspaceUpdate();
  try {
    await requestJson<{ deleted: boolean; id: string }>(
      `/api/jobs/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
  } catch {
    // ignore if cold serverless instance didn't have id
  }
}

export async function generateApplication(
  payload: GenerateApplicationRequest
): Promise<ApplicationPacket> {
  const cachedProfile = readLocal<CandidateProfile | null>('profile', null);
  const body: GenerateApplicationRequest = {
    ...payload,
    profile: payload.profile ?? cachedProfile ?? undefined,
  };

  const packet = await requestJson<ApplicationPacket>(
    '/api/applications/generate',
    {
      method: 'POST',
      body: JSON.stringify(body),
      timeoutMs: 25000,
    }
  );

  removeDeletedId('deleted_applications', packet.id);
  const existing = readLocal<ApplicationPacket[]>('applications', []);
  writeLocal(
    'applications',
    [packet, ...existing.filter((item) => item.id !== packet.id)].slice(0, 50)
  );
  saveActivePacketId(packet.id);
  emitWorkspaceUpdate();
  return packet;
}

export async function fetchApplications(options?: {
  signal?: AbortSignal;
}): Promise<ApplicationPacket[]> {
  const deletedIds = readDeletedIds('deleted_applications');
  const local = readLocal<ApplicationPacket[]>('applications', []).filter(
    (item) => !deletedIds.has(item.id)
  );
  if (options?.signal?.aborted) {
    return local;
  }
  try {
    const data = await requestJson<{ applications: ApplicationPacket[] }>(
      '/api/applications',
      { signal: options?.signal }
    );
    if (options?.signal?.aborted) {
      return local;
    }
    const mergedMap = new Map<string, ApplicationPacket>();
    for (const a of data.applications) {
      if (!deletedIds.has(a.id)) mergedMap.set(a.id, a);
    }
    for (const a of local) {
      const existing = mergedMap.get(a.id);
      if (
        !existing ||
        parseTimestamp(a.updatedAt) > parseTimestamp(existing.updatedAt)
      ) {
        mergedMap.set(a.id, a);
      }
    }
    const merged = Array.from(mergedMap.values()).sort(
      (a, b) => parseTimestamp(b.updatedAt) - parseTimestamp(a.updatedAt)
    );
    writeLocal('applications', merged);
    emitWorkspaceUpdate();
    return merged;
  } catch {
    return local;
  }
}

export async function updateApplication(
  id: string,
  payload: UpdateApplicationRequest
): Promise<ApplicationPacket> {
  const existing = readLocal<ApplicationPacket[]>('applications', []);
  const localMatch = existing.find((a) => a.id === id);

  try {
    const updated = await requestJson<ApplicationPacket>(
      `/api/applications/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          ...payload,
          packet: payload.packet ?? localMatch,
        }),
      }
    );
    const nextList = existing.some((a) => a.id === id)
      ? existing.map((a) => (a.id === id ? updated : a))
      : [updated, ...existing];
    writeLocal('applications', nextList);
    emitWorkspaceUpdate();
    return updated;
  } catch (error) {
    if (isEntitlementError(error) || !localMatch) throw error;
    const nextMarkdown = payload.tailoredMarkdown ?? localMatch.tailoredMarkdown;
    const nextPlainText =
      payload.tailoredMarkdown !== undefined
        ? markdownToPlainText(payload.tailoredMarkdown)
        : localMatch.tailoredPlainText;
    const now = new Date().toISOString();
    const nextStatus =
      payload.status !== undefined
        ? normalizePacketStatus(payload.status)
        : localMatch.status;
    const statusChanged =
      payload.status !== undefined && nextStatus !== localMatch.status;

    const updatedLocal: ApplicationPacket = {
      ...localMatch,
      applicationEmail:
        payload.applicationEmail !== undefined
          ? payload.applicationEmail.trim() || undefined
          : localMatch.applicationEmail,
      tailoredMarkdown: nextMarkdown,
      tailoredPlainText: nextPlainText,
      coverLetter: payload.coverLetter ?? localMatch.coverLetter,
      shortPitch: payload.shortPitch ?? localMatch.shortPitch,
      emailSubject: payload.emailSubject ?? localMatch.emailSubject,
      emailBody: payload.emailBody ?? localMatch.emailBody,
      promptChecklist: payload.promptChecklist ?? localMatch.promptChecklist,
      status: nextStatus ?? 'draft_ready',
      statusUpdatedAt: statusChanged
        ? now
        : (localMatch.statusUpdatedAt ?? now),
      followUpNotes:
        payload.followUpNotes !== undefined
          ? payload.followUpNotes
          : localMatch.followUpNotes,
      followUpDate:
        payload.followUpDate !== undefined
          ? payload.followUpDate.trim() || undefined
          : localMatch.followUpDate,
      lastGmailDraftUrl:
        payload.lastGmailDraftUrl !== undefined
          ? payload.lastGmailDraftUrl.trim() || undefined
          : localMatch.lastGmailDraftUrl,
      lastGmailDraftedAt:
        payload.lastGmailDraftedAt !== undefined
          ? payload.lastGmailDraftedAt.trim() || undefined
          : localMatch.lastGmailDraftedAt,
      updatedAt: now,
    };
    writeLocal(
      'applications',
      existing.map((a) => (a.id === id ? updatedLocal : a))
    );
    emitWorkspaceUpdate();
    return updatedLocal;
  }
}

export async function answerPortalQuestion(
  packetId: string,
  payload: AnswerPortalQuestionRequest
): Promise<AnswerPortalQuestionResponse> {
  const existing = readLocal<ApplicationPacket[]>('applications', []);
  const localMatch = existing.find((a) => a.id === packetId);
  const cachedProfile = readLocal<CandidateProfile | null>('profile', null);

  const result = await requestJson<AnswerPortalQuestionResponse>(
    `/api/applications/${encodeURIComponent(packetId)}/answer-question`,
    {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        packet: payload.packet ?? localMatch,
        profile: payload.profile ?? cachedProfile ?? undefined,
      }),
      timeoutMs: 15000,
    }
  );

  if (result.packet) {
    const nextList = existing.some((a) => a.id === packetId)
      ? existing.map((a) => (a.id === packetId ? result.packet! : a))
      : [result.packet, ...existing];
    writeLocal('applications', nextList);
    emitWorkspaceUpdate();
  }
  return result;
}

export async function fetchGmailStatus(options?: {
  signal?: AbortSignal;
}): Promise<GmailConnectionStatus> {
  return requestJson<GmailConnectionStatus>('/api/gmail/status', {
    timeoutMs: 8000,
    signal: options?.signal,
  });
}

export async function fetchGmailAuthUrl(
  returnTo = '/packets'
): Promise<GmailAuthUrlResponse> {
  return requestJson<GmailAuthUrlResponse>(
    `/api/gmail/auth-url?returnTo=${encodeURIComponent(returnTo)}`,
    { timeoutMs: 8000 }
  );
}

export async function disconnectGmail(): Promise<{ disconnected: boolean }> {
  return requestJson<{ disconnected: boolean }>('/api/gmail/disconnect', {
    method: 'POST',
    timeoutMs: 10000,
  });
}

export async function createGmailDraft(
  payload: CreateGmailDraftRequest
): Promise<CreateGmailDraftResponse> {
  return requestJson<CreateGmailDraftResponse>('/api/gmail/draft', {
    method: 'POST',
    body: JSON.stringify(payload),
    timeoutMs: 30000,
  });
}

export async function deleteApplication(id: string): Promise<void> {
  addDeletedId('deleted_applications', id);
  const existing = readLocal<ApplicationPacket[]>('applications', []);
  writeLocal(
    'applications',
    existing.filter((item) => item.id !== id)
  );
  emitWorkspaceUpdate();
  try {
    await requestJson<{ deleted: boolean; id: string }>(
      `/api/applications/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
  } catch {
    // ignore if cold serverless instance didn't have id
  }
}

export function saveActivePacketId(id: string): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(storageKey('active_packet_id'), id);
}

export function readActivePacketId(): string | null {
  if (typeof window === 'undefined') return null;
  return (
    window.sessionStorage.getItem(storageKey('active_packet_id')) ??
    window.sessionStorage.getItem('jobcraft.active_packet_id')
  );
}

export function saveActivePacketTab(tab: string): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(storageKey('active_packet_tab'), tab);
}

export function readAndClearActivePacketTab(): string | null {
  if (typeof window === 'undefined') return null;
  const key = storageKey('active_packet_tab');
  const val = window.sessionStorage.getItem(key);
  if (val) window.sessionStorage.removeItem(key);
  return val;
}

export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function readCachedApplications(): ApplicationPacket[] {
  const deletedIds = readDeletedIds('deleted_applications');
  const list = readLocal<ApplicationPacket[]>('applications', []);
  return Array.isArray(list) ? list.filter((item) => !deletedIds.has(item.id)) : [];
}

export function readCachedRadarPreferences(): RadarPreferences {
  const stored = readLocal<Partial<RadarPreferences> | null>('radar_preferences', null);
  return stored ? normalizeRadarPreferences(stored) : { ...DEFAULT_RADAR_PREFERENCES };
}

export function readCachedRadarJobs(): RadarJobRecord[] {
  const list = readLocal<RadarJobRecord[]>('radar_jobs', []);
  return Array.isArray(list) ? list : [];
}

export function readCachedRadarQueue(): RadarQueueItem[] {
  const list = readLocal<RadarQueueItem[]>('radar_queue', []);
  return Array.isArray(list) ? list : [];
}

export function readCachedRadarNotifications(): RadarNotification[] {
  const list = readLocal<RadarNotification[]>('radar_notifications', []);
  return Array.isArray(list) ? list : [];
}

export function readCachedLastRadarScan(): RadarScanSummary | null {
  return readLocal<RadarScanSummary | null>('radar_last_scan', null);
}

function mergeRadarJobsLists(
  serverJobs: RadarJobRecord[],
  localJobs: RadarJobRecord[]
): RadarJobRecord[] {
  const map = new Map<string, RadarJobRecord>();
  for (const job of serverJobs) {
    if (job && job.fingerprint) map.set(job.fingerprint, job);
  }
  for (const localJob of localJobs) {
    if (!localJob || !localJob.fingerprint) continue;
    const existing = map.get(localJob.fingerprint);
    if (
      !existing ||
      (localJob.bucket === 'applied' && existing.bucket !== 'applied') ||
      parseTimestamp(localJob.scannedAt) > parseTimestamp(existing.scannedAt)
    ) {
      map.set(localJob.fingerprint, {
        ...localJob,
        saved: localJob.saved ?? existing?.saved,
        savedAt: localJob.savedAt ?? existing?.savedAt,
      });
    } else if (existing && localJob.saved !== undefined && existing.saved === undefined) {
      map.set(localJob.fingerprint, {
        ...existing,
        saved: localJob.saved,
        savedAt: localJob.savedAt,
      });
    }
  }
  return deduplicateRadarJobRecords(Array.from(map.values()));
}

function mergeRadarNotifications(
  serverNotifs: RadarNotification[],
  localNotifs: RadarNotification[]
): RadarNotification[] {
  const map = new Map<string, RadarNotification>();
  for (const n of serverNotifs) {
    map.set(n.jobId, n);
  }
  for (const n of localNotifs) {
    const existing = map.get(n.jobId);
    if (!existing) {
      map.set(n.jobId, n);
    } else if (n.read && !existing.read) {
      map.set(n.jobId, { ...existing, read: true });
    }
  }
  return Array.from(map.values())
    .sort((a, b) => parseTimestamp(b.createdAt) - parseTimestamp(a.createdAt))
    .slice(0, 60);
}

export async function fetchRadarState(options?: {
  signal?: AbortSignal;
}): Promise<RadarStateResponse> {
  const localPrefs = readCachedRadarPreferences();
  const localJobs = readCachedRadarJobs();
  const localQueue = readCachedRadarQueue();
  const localNotifs = readCachedRadarNotifications();
  const localScan = readCachedLastRadarScan();

  if (options?.signal?.aborted) {
    return {
      preferences: localPrefs,
      jobs: localJobs,
      queue: localQueue,
      notifications: localNotifs,
      lastScan: localScan,
      providers: [],
    };
  }

  try {
    const data = await requestJson<RadarStateResponse>('/api/radar/state', {
      timeoutMs: 8000,
      signal: options?.signal,
    });
    if (options?.signal?.aborted) {
      return {
        preferences: localPrefs,
        jobs: localJobs,
        queue: localQueue,
        notifications: localNotifs,
        lastScan: localScan,
        providers: [],
      };
    }
    const mergedPrefs =
      parseTimestamp(localPrefs.updatedAt) > parseTimestamp(data.preferences.updatedAt)
        ? localPrefs
        : data.preferences;
    const mergedJobs = mergeRadarJobsLists(data.jobs, localJobs);
    const queueMap = new Map<string, RadarQueueItem>();
    for (const q of [...data.queue, ...localQueue]) {
      if (q?.id && !queueMap.has(q.id)) queueMap.set(q.id, q);
    }
    const mergedQueue = Array.from(queueMap.values());
    const mergedNotifs = mergeRadarNotifications(data.notifications, localNotifs);
    const mergedScan =
      data.lastScan &&
      (!localScan ||
        parseTimestamp(data.lastScan.scannedAt) >= parseTimestamp(localScan.scannedAt))
        ? data.lastScan
        : localScan ?? data.lastScan;

    writeLocal('radar_preferences', mergedPrefs);
    writeLocal('radar_jobs', mergedJobs);
    writeLocal('radar_queue', mergedQueue);
    writeLocal('radar_notifications', mergedNotifs);
    if (mergedScan) writeLocal('radar_last_scan', mergedScan);
    emitWorkspaceUpdate();

    return {
      preferences: mergedPrefs,
      jobs: mergedJobs,
      queue: mergedQueue,
      notifications: mergedNotifs,
      lastScan: mergedScan,
      providers: data.providers ?? [],
    };
  } catch {
    return {
      preferences: localPrefs,
      jobs: localJobs,
      queue: localQueue,
      notifications: localNotifs,
      lastScan: localScan,
      providers: [],
    };
  }
}

export async function saveRadarPreferences(
  prefs: Partial<RadarPreferences>
): Promise<RadarPreferences> {
  const mergedLocal = normalizeRadarPreferences({
    ...readCachedRadarPreferences(),
    ...prefs,
    updatedAt: new Date().toISOString(),
  });
  writeLocal('radar_preferences', mergedLocal);
  emitRadarUpdate();

  try {
    const res = await requestJson<{ preferences: RadarPreferences }>(
      '/api/radar/preferences',
      {
        method: 'PUT',
        body: JSON.stringify(mergedLocal),
        timeoutMs: 8000,
      }
    );
    writeLocal('radar_preferences', res.preferences);
    emitRadarUpdate();
    return res.preferences;
  } catch (error) {
    if (isEntitlementError(error)) throw error;
    return mergedLocal;
  }
}

export async function addRadarQueueItem(payload: {
  kind: 'jd' | 'url';
  label?: string;
  sourceUrl?: string;
  pastedText?: string;
}): Promise<RadarQueueItem[]> {
  const res = await requestJson<{ queue: RadarQueueItem[] }>('/api/radar/queue', {
    method: 'POST',
    body: JSON.stringify(payload),
    timeoutMs: 8000,
  });
  const local = readCachedRadarQueue();
  const map = new Map<string, RadarQueueItem>();
  for (const q of [...res.queue, ...local]) {
    if (q?.id && !map.has(q.id)) map.set(q.id, q);
  }
  const merged = Array.from(map.values()).slice(0, 40);
  writeLocal('radar_queue', merged);
  emitRadarUpdate();
  return merged;
}

export async function removeRadarQueueItem(id: string): Promise<RadarQueueItem[]> {
  const nextLocal = readCachedRadarQueue().filter((q) => q.id !== id);
  writeLocal('radar_queue', nextLocal);
  emitRadarUpdate();
  try {
    await requestJson<{ deleted: boolean }>(`/api/radar/queue/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      timeoutMs: 8000,
    });
  } catch {
    // ignore if cold serverless instance didn't have queue item
  }
  return nextLocal;
}

export async function triggerRadarScan(
  options?: Partial<RadarScanRequest> & { signal?: AbortSignal }
): Promise<RadarScanResponse> {
  const cachedProfile = readLocal<CandidateProfile | null>('profile', null);
  const cachedPrefs = readCachedRadarPreferences();
  const cachedQueue = readCachedRadarQueue();
  const cachedJobs = readCachedRadarJobs();

  const body: RadarScanRequest = {
    profile: options?.profile ?? cachedProfile ?? undefined,
    preferences: options?.preferences ?? cachedPrefs,
    queue: options?.queue ?? cachedQueue,
    existingJobs: options?.existingJobs ?? cachedJobs,
    includeSavedIntakeJobs: options?.includeSavedIntakeJobs ?? true,
    sourcesOverride: options?.sourcesOverride,
  };

  const result = await requestJson<RadarScanResponse>('/api/radar/scan', {
    method: 'POST',
    body: JSON.stringify(body),
    timeoutMs: 45000,
    signal: options?.signal,
  });

  writeLocal('radar_preferences', result.preferences);
  writeLocal('radar_jobs', result.jobs);
  writeLocal('radar_queue', result.queue);
  writeLocal('radar_notifications', result.notifications);
  writeLocal('radar_last_scan', result.summary);

  if (Array.isArray(result.packets) && result.packets.length > 0) {
    const existingApps = readLocal<ApplicationPacket[]>('applications', []);
    const map = new Map<string, ApplicationPacket>();
    for (const p of result.packets) map.set(p.id, p);
    for (const p of existingApps) {
      const cur = map.get(p.id);
      if (!cur || parseTimestamp(p.updatedAt) > parseTimestamp(cur.updatedAt)) {
        map.set(p.id, p);
      }
    }
    writeLocal(
      'applications',
      Array.from(map.values())
        .sort((a, b) => parseTimestamp(b.updatedAt) - parseTimestamp(a.updatedAt))
        .slice(0, 80)
    );
  }

  emitWorkspaceUpdate();
  emitRadarUpdate();
  return result;
}

export async function updateRadarJob(
  id: string,
  payload: UpdateRadarJobRequest
): Promise<RadarJobRecord> {
  const current = readCachedRadarJobs();
  const localMatch = current.find((j) => j.id === id);

  let updated: RadarJobRecord;
  try {
    updated = await requestJson<RadarJobRecord>(
      `/api/radar/jobs/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          ...payload,
          job: payload.job ?? localMatch,
        }),
        timeoutMs: 12000,
      }
    );
  } catch (error) {
    if (isEntitlementError(error) || !localMatch) throw error;
    const now = new Date().toISOString();
    const nextBucket = payload.bucket ?? localMatch.bucket;
    updated = {
      ...localMatch,
      bucket: nextBucket,
      actionStatus:
        payload.actionStatus ??
        (nextBucket === 'applied'
          ? 'applied'
          : nextBucket === 'filtered'
            ? 'filtered_out'
            : localMatch.actionStatus),
      saved: payload.saved !== undefined ? payload.saved : localMatch.saved,
      savedAt:
        payload.saved !== undefined
          ? payload.saved
            ? localMatch.savedAt ?? now
            : undefined
          : localMatch.savedAt,
      appliedAt:
        nextBucket === 'applied'
          ? payload.appliedAt ?? localMatch.appliedAt ?? now
          : localMatch.appliedAt,
      followUpStatus: payload.followUpStatus ?? localMatch.followUpStatus,
      followUpDate: payload.followUpDate ?? localMatch.followUpDate,
      followUpNotes: payload.followUpNotes ?? localMatch.followUpNotes,
    };
  }

  const nextJobs = current.some((j) => j.id === updated.id)
    ? current.map((j) => (j.id === updated.id ? updated : j))
    : [updated, ...current];
  writeLocal('radar_jobs', nextJobs);

  if (updated.packetId) {
    const apps = readLocal<ApplicationPacket[]>('applications', []);
    const nextApps = apps.map((pkt) => {
      if (pkt.id !== updated.packetId) return pkt;
      return {
        ...pkt,
        status:
          updated.bucket === 'applied'
            ? updated.followUpStatus === 'interviewing'
              ? ('interview' as const)
              : updated.followUpStatus === 'follow_up_due'
                ? ('follow_up_due' as const)
                : ('applied' as const)
            : pkt.status,
        appliedAt: updated.appliedAt ?? pkt.appliedAt,
        followUpDate: updated.followUpDate ?? pkt.followUpDate,
        followUpNotes: updated.followUpNotes ?? pkt.followUpNotes,
      };
    });
    writeLocal('applications', nextApps);
  }

  emitWorkspaceUpdate();
  emitRadarUpdate();
  return updated;
}

export async function generateRadarJobKit(
  id: string,
  jobFallback?: RadarJobRecord
): Promise<{ job: RadarJobRecord; packet: ApplicationPacket }> {
  const cachedProfile = readLocal<CandidateProfile | null>('profile', null);
  const current = readCachedRadarJobs();
  const localMatch = jobFallback ?? current.find((j) => j.id === id);

  const res = await requestJson<{ job: RadarJobRecord; packet: ApplicationPacket }>(
    `/api/radar/jobs/${encodeURIComponent(id)}/kit`,
    {
      method: 'POST',
      body: JSON.stringify({
        job: localMatch,
        profile: cachedProfile ?? undefined,
      }),
      timeoutMs: 30000,
    }
  );

  const nextJobs = current.some((j) => j.id === res.job.id)
    ? current.map((j) => (j.id === res.job.id ? res.job : j))
    : [res.job, ...current];
  writeLocal('radar_jobs', nextJobs);

  const existingApps = readLocal<ApplicationPacket[]>('applications', []);
  writeLocal(
    'applications',
    [res.packet, ...existingApps.filter((a) => a.id !== res.packet.id)].slice(0, 80)
  );
  saveActivePacketId(res.packet.id);
  emitWorkspaceUpdate();
  emitRadarUpdate();
  return res;
}

export async function markRadarNotificationsRead(
  ids?: string[]
): Promise<RadarNotification[]> {
  const current = readCachedRadarNotifications();
  const idSet = ids && ids.length > 0 ? new Set(ids) : null;
  const optimistic = current.map((n) =>
    !idSet || idSet.has(n.id) ? { ...n, read: true } : n
  );
  writeLocal('radar_notifications', optimistic);
  emitWorkspaceUpdate();
  emitRadarUpdate();

  try {
    const res = await requestJson<{ notifications: RadarNotification[] }>(
      '/api/radar/notifications',
      {
        method: 'PATCH',
        body: JSON.stringify({ ids }),
        timeoutMs: 8000,
      }
    );
    const merged = mergeRadarNotifications(res.notifications, optimistic);
    writeLocal('radar_notifications', merged);
    emitWorkspaceUpdate();
    emitRadarUpdate();
    return merged;
  } catch {
    return optimistic;
  }
}

export async function createRadarDigestDraft(): Promise<RadarDigestResponse> {
  const cachedProfile = readLocal<CandidateProfile | null>('profile', null);
  const cachedJobs = readCachedRadarJobs();
  const cachedNotifs = readCachedRadarNotifications();

  return requestJson<RadarDigestResponse>('/api/radar/notifications/digest', {
    method: 'POST',
    body: JSON.stringify({
      jobs: cachedJobs,
      notifications: cachedNotifs,
      profile: cachedProfile ?? undefined,
    }),
    timeoutMs: 15000,
  });
}
