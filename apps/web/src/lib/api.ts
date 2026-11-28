import {
  markdownToPlainText,
  type ApplicationPacket,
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
  type UpdateApplicationRequest,
} from '@jobcraft/shared';
import { brandConfig } from './brand';
import { EntitlementError, isEntitlementError } from './entitlements';

const API_BASE = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') || '';

const PREFIX = brandConfig.storagePrefix;
const PROFILE_KEY = `${PREFIX}.profile`;
const JOBS_KEY = `${PREFIX}.jobs`;
const APPS_KEY = `${PREFIX}.applications`;
const ACTIVE_PACKET_KEY = `${PREFIX}.active_packet_id`;
const ACTIVE_PACKET_TAB_KEY = `${PREFIX}.active_packet_tab`;
const DELETED_JOBS_KEY = `${PREFIX}.deleted_jobs`;
const DELETED_APPS_KEY = `${PREFIX}.deleted_applications`;
const PROFILE_CLEARED_AT_KEY = `${PREFIX}.profile_cleared_at`;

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

export const WORKSPACE_UPDATED_EVENT = `${PREFIX}:workspace-updated`;

const LEGACY_KEYS: Record<string, string> = {
  [PROFILE_KEY]: 'jobcraft.profile',
  [JOBS_KEY]: 'jobcraft.jobs',
  [APPS_KEY]: 'jobcraft.applications',
};

function emitWorkspaceUpdate(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(WORKSPACE_UPDATED_EVENT));
}

function readLocal<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as T;
    const legacyKey = LEGACY_KEYS[key];
    if (legacyKey && legacyKey !== key) {
      const legacyRaw = window.localStorage.getItem(legacyKey);
      if (legacyRaw) return JSON.parse(legacyRaw) as T;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function writeLocal<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

function removeLocal(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
    const legacyKey = LEGACY_KEYS[key];
    if (legacyKey && legacyKey !== key) {
      window.localStorage.removeItem(legacyKey);
    }
  } catch {
    // ignore storage errors
  }
}

function readDeletedIds(key: string): Set<string> {
  const list = readLocal<string[]>(key, []);
  return new Set(Array.isArray(list) ? list : []);
}

function addDeletedId(key: string, id: string): void {
  const existing = readLocal<string[]>(key, []);
  const next = [id, ...existing.filter((item) => item !== id)].slice(0, 100);
  writeLocal(key, next);
}

function removeDeletedId(key: string, id: string): void {
  const existing = readLocal<string[]>(key, []);
  if (!existing.includes(id)) return;
  writeLocal(
    key,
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
}

export function readWorkspaceSummary(): WorkspaceSummary {
  if (typeof window === 'undefined') {
    return {
      jobsCount: 0,
      hasProfile: false,
      skillsCount: 0,
      packetsCount: 0,
    };
  }
  const profile = readLocal<CandidateProfile | null>(PROFILE_KEY, null);
  const jobs = readLocal<ParsedJobPost[]>(JOBS_KEY, []);
  const apps = readLocal<ApplicationPacket[]>(APPS_KEY, []);
  return {
    jobsCount: Array.isArray(jobs) ? jobs.filter((j) => Boolean(j.rawText)).length : 0,
    hasProfile: Boolean(profile),
    skillsCount: profile?.skills?.length ?? 0,
    packetsCount: Array.isArray(apps) ? apps.length : 0,
  };
}

interface ApiErrorBody {
  message?: string | string[];
  code?: string;
  feature?: EntitlementFeature;
  upgradeUrl?: string;
}

async function parseErrorAndThrow(response: Response, fallbackPrefix: string): Promise<never> {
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
    (errBody?.code === 'GMAIL_NOT_CONNECTED' || errBody?.code === 'GMAIL_REAUTH_REQUIRED')
  ) {
    throw new GmailAuthError(message, errBody.code);
  }

  throw new Error(message);
}

async function fetchWithTimeout(
  url: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<Response> {
  const { timeoutMs = 15000, ...rest } = init ?? {};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...rest,
      signal: controller.signal,
      cache: 'no-store',
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('The request timed out. Please try again.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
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

export async function fetchProfile(): Promise<CandidateProfile | null> {
  const clearedAt = readLocal<string | null>(PROFILE_CLEARED_AT_KEY, null);
  try {
    const data = await requestJson<{ profile: CandidateProfile | null }>('/api/profile');
    if (data.profile) {
      const serverUpdated = parseTimestamp(data.profile.updatedAt);
      const clearedMs = parseTimestamp(clearedAt ?? undefined);
      if (clearedAt && serverUpdated <= clearedMs) {
        return null;
      }
      removeLocal(PROFILE_CLEARED_AT_KEY);
      writeLocal(PROFILE_KEY, data.profile);
      emitWorkspaceUpdate();
      return data.profile;
    }
  } catch {
    // fall back to browser cache
  }
  return readLocal<CandidateProfile | null>(PROFILE_KEY, null);
}

export async function clearProfile(): Promise<void> {
  writeLocal(PROFILE_CLEARED_AT_KEY, new Date().toISOString());
  removeLocal(PROFILE_KEY);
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
  removeLocal(PROFILE_CLEARED_AT_KEY);
  writeLocal(PROFILE_KEY, result.profile);
  emitWorkspaceUpdate();
  return result;
}

export async function intakeJobPost(
  payload: JobIntakeRequest
): Promise<ParsedJobPost> {
  const cachedProfile = readLocal<CandidateProfile | null>(PROFILE_KEY, null);
  const body = API_BASE
    ? payload
    : { ...payload, profile: cachedProfile ?? undefined };

  const parsed = await requestJson<ParsedJobPost>('/api/jobs/intake', {
    method: 'POST',
    body: JSON.stringify(body),
    timeoutMs: 25000,
  });

  if (parsed.rawText) {
    removeDeletedId(DELETED_JOBS_KEY, parsed.id);
    const existing = readLocal<ParsedJobPost[]>(JOBS_KEY, []);
    writeLocal(
      JOBS_KEY,
      [parsed, ...existing.filter((item) => item.id !== parsed.id)].slice(0, 40)
    );
    emitWorkspaceUpdate();
  }
  return parsed;
}

export async function fetchJobs(): Promise<ParsedJobPost[]> {
  const deletedIds = readDeletedIds(DELETED_JOBS_KEY);
  const local = readLocal<ParsedJobPost[]>(JOBS_KEY, []).filter(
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
      if (!existing || parseTimestamp(j.createdAt) > parseTimestamp(existing.createdAt)) {
        mergedMap.set(j.id, j);
      }
    }
    const merged = Array.from(mergedMap.values()).sort(
      (a, b) => parseTimestamp(b.createdAt) - parseTimestamp(a.createdAt)
    );
    writeLocal(JOBS_KEY, merged);
    emitWorkspaceUpdate();
    return merged;
  } catch {
    return local;
  }
}

export async function deleteJob(id: string): Promise<void> {
  addDeletedId(DELETED_JOBS_KEY, id);
  const existing = readLocal<ParsedJobPost[]>(JOBS_KEY, []);
  writeLocal(
    JOBS_KEY,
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
  const cachedProfile = readLocal<CandidateProfile | null>(PROFILE_KEY, null);
  const body: GenerateApplicationRequest = {
    ...payload,
    profile: payload.profile ?? cachedProfile ?? undefined,
  };

  const packet = await requestJson<ApplicationPacket>('/api/applications/generate', {
    method: 'POST',
    body: JSON.stringify(body),
    timeoutMs: 25000,
  });

  removeDeletedId(DELETED_APPS_KEY, packet.id);
  const existing = readLocal<ApplicationPacket[]>(APPS_KEY, []);
  writeLocal(
    APPS_KEY,
    [packet, ...existing.filter((item) => item.id !== packet.id)].slice(0, 50)
  );
  saveActivePacketId(packet.id);
  emitWorkspaceUpdate();
  return packet;
}

export async function fetchApplications(): Promise<ApplicationPacket[]> {
  const deletedIds = readDeletedIds(DELETED_APPS_KEY);
  const local = readLocal<ApplicationPacket[]>(APPS_KEY, []).filter(
    (item) => !deletedIds.has(item.id)
  );
  try {
    const data = await requestJson<{ applications: ApplicationPacket[] }>(
      '/api/applications'
    );
    const mergedMap = new Map<string, ApplicationPacket>();
    for (const a of data.applications) {
      if (!deletedIds.has(a.id)) mergedMap.set(a.id, a);
    }
    for (const a of local) {
      const existing = mergedMap.get(a.id);
      if (!existing || parseTimestamp(a.updatedAt) > parseTimestamp(existing.updatedAt)) {
        mergedMap.set(a.id, a);
      }
    }
    const merged = Array.from(mergedMap.values()).sort(
      (a, b) => parseTimestamp(b.updatedAt) - parseTimestamp(a.updatedAt)
    );
    writeLocal(APPS_KEY, merged);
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
  const existing = readLocal<ApplicationPacket[]>(APPS_KEY, []);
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
    writeLocal(APPS_KEY, nextList);
    emitWorkspaceUpdate();
    return updated;
  } catch (error) {
    if (isEntitlementError(error) || !localMatch) throw error;
    const nextMarkdown = payload.tailoredMarkdown ?? localMatch.tailoredMarkdown;
    const nextPlainText =
      payload.tailoredMarkdown !== undefined
        ? markdownToPlainText(payload.tailoredMarkdown)
        : localMatch.tailoredPlainText;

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
      updatedAt: new Date().toISOString(),
    };
    writeLocal(
      APPS_KEY,
      existing.map((a) => (a.id === id ? updatedLocal : a))
    );
    emitWorkspaceUpdate();
    return updatedLocal;
  }
}

export async function fetchGmailStatus(): Promise<GmailConnectionStatus> {
  return requestJson<GmailConnectionStatus>('/api/gmail/status', {
    timeoutMs: 8000,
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
  addDeletedId(DELETED_APPS_KEY, id);
  const existing = readLocal<ApplicationPacket[]>(APPS_KEY, []);
  writeLocal(
    APPS_KEY,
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
  window.sessionStorage.setItem(ACTIVE_PACKET_KEY, id);
}

export function readActivePacketId(): string | null {
  if (typeof window === 'undefined') return null;
  return (
    window.sessionStorage.getItem(ACTIVE_PACKET_KEY) ??
    window.sessionStorage.getItem('jobcraft.active_packet_id')
  );
}

export function saveActivePacketTab(tab: string): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(ACTIVE_PACKET_TAB_KEY, tab);
}

export function readAndClearActivePacketTab(): string | null {
  if (typeof window === 'undefined') return null;
  const val = window.sessionStorage.getItem(ACTIVE_PACKET_TAB_KEY);
  if (val) window.sessionStorage.removeItem(ACTIVE_PACKET_TAB_KEY);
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
