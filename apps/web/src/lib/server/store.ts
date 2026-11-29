import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import {
  DEFAULT_RADAR_PREFERENCES,
  normalizeRadarPreferences,
  type ApplicationPacket,
  type CandidateProfile,
  type GmailOAuthTokens,
  type ParsedJobPost,
  type RadarJobRecord,
  type RadarNotification,
  type RadarPreferences,
  type RadarQueueItem,
  type RadarScanSummary,
} from '@jobcraft/shared';

export const DEFAULT_WORKSPACE_KEY = 'default';

interface GmailOAuthStateEntry {
  state: string;
  returnTo: string;
  flow?: 'signin' | 'gmail';
  includeGmail?: boolean;
  createdAt: number;
  consumed?: boolean;
}

export type OtpConsumedReason = 'used' | 'locked' | 'expired' | 'superseded';

export interface EmailOtpChallengeEntry {
  challengeId: string;
  email: string;
  salt: string;
  codeHash: string;
  expiresAt: number;
  issuedAt: number;
  attempts: number;
  consumed?: boolean;
  consumedReason?: OtpConsumedReason;
}

export type ConsumedOAuthStateResult =
  | {
      status: 'valid';
      returnTo: string;
      flow: 'signin' | 'gmail';
      includeGmail: boolean;
    }
  | { status: 'consumed' }
  | { status: 'missing' };

export interface EmailOtpRateLimitEntry {
  email: string;
  timestamps: number[];
}

interface WorkspaceData {
  profile: CandidateProfile | null;
  jobs: ParsedJobPost[];
  applications: ApplicationPacket[];
  gmailTokens?: GmailOAuthTokens | null;
  radarPreferences?: RadarPreferences | null;
  radarJobs?: RadarJobRecord[];
  radarQueue?: RadarQueueItem[];
  radarNotifications?: RadarNotification[];
  lastRadarScan?: RadarScanSummary | null;
}

interface StoreData {
  workspaces?: Record<string, WorkspaceData>;
  profile?: CandidateProfile | null;
  jobs?: ParsedJobPost[];
  applications?: ApplicationPacket[];
  gmailTokens?: GmailOAuthTokens | null;
  gmailOAuthStates?: GmailOAuthStateEntry[];
  emailOtpChallenges?: EmailOtpChallengeEntry[];
  emailOtpRateLimits?: EmailOtpRateLimitEntry[];
}

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const OTP_CHALLENGE_RETENTION_MS = 20 * 60 * 1000;

function getStorePath(): string {
  return process.env.STORE_FILE_PATH?.trim() || '/tmp/jobcraft-ats-store.json';
}

function emptyStore(): StoreData {
  return {
    workspaces: {
      [DEFAULT_WORKSPACE_KEY]: emptyWorkspace(),
    },
    gmailOAuthStates: [],
    emailOtpChallenges: [],
    emailOtpRateLimits: [],
  };
}

let lastLoadedStorePath: string | null = null;

function emptyWorkspace(): WorkspaceData {
  return {
    profile: null,
    jobs: [],
    applications: [],
    gmailTokens: null,
    radarPreferences: null,
    radarJobs: [],
    radarQueue: [],
    radarNotifications: [],
    lastRadarScan: null,
  };
}

let memoryStore: StoreData = emptyStore();

function sanitizeWorkspaceKey(raw?: string): string {
  const cleaned = raw?.trim();
  if (!cleaned) return DEFAULT_WORKSPACE_KEY;
  return cleaned.slice(0, 128);
}

function normalizeStore(parsed: Partial<StoreData>): StoreData {
  const workspaces: Record<string, WorkspaceData> = {};

  if (parsed.workspaces && typeof parsed.workspaces === 'object') {
    for (const [key, ws] of Object.entries(parsed.workspaces)) {
      if (!ws || typeof ws !== 'object') continue;
      const targetKey = key === 'demo' ? DEFAULT_WORKSPACE_KEY : key;
      if (key === 'demo' && workspaces[DEFAULT_WORKSPACE_KEY]) continue;
      workspaces[targetKey] = {
        profile: ws.profile ?? null,
        jobs: Array.isArray(ws.jobs) ? ws.jobs : [],
        applications: Array.isArray(ws.applications) ? ws.applications : [],
        gmailTokens: ws.gmailTokens ?? null,
        radarPreferences: ws.radarPreferences ?? null,
        radarJobs: Array.isArray(ws.radarJobs) ? ws.radarJobs : [],
        radarQueue: Array.isArray(ws.radarQueue) ? ws.radarQueue : [],
        radarNotifications: Array.isArray(ws.radarNotifications)
          ? ws.radarNotifications
          : [],
        lastRadarScan: ws.lastRadarScan ?? null,
      };
    }
  }

  // Migrate legacy top-level single-user data into default workspace if not already present
  if (!workspaces[DEFAULT_WORKSPACE_KEY]) {
    workspaces[DEFAULT_WORKSPACE_KEY] = {
      profile: parsed.profile ?? null,
      jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
      applications: Array.isArray(parsed.applications) ? parsed.applications : [],
      gmailTokens: parsed.gmailTokens ?? null,
      radarPreferences: null,
      radarJobs: [],
      radarQueue: [],
      radarNotifications: [],
      lastRadarScan: null,
    };
  }

  return {
    workspaces,
    gmailOAuthStates: Array.isArray(parsed.gmailOAuthStates)
      ? parsed.gmailOAuthStates
      : [],
    emailOtpChallenges: Array.isArray(parsed.emailOtpChallenges)
      ? parsed.emailOtpChallenges
      : [],
    emailOtpRateLimits: Array.isArray(parsed.emailOtpRateLimits)
      ? parsed.emailOtpRateLimits
      : [],
  };
}

function readStore(): StoreData {
  const storePath = getStorePath();
  if (storePath !== lastLoadedStorePath) {
    memoryStore = emptyStore();
    lastLoadedStorePath = storePath;
  }
  try {
    if (!existsSync(storePath)) return memoryStore;
    const raw = readFileSync(storePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    memoryStore = normalizeStore(parsed);
    return memoryStore;
  } catch {
    return memoryStore;
  }
}

function writeStore(next: StoreData): void {
  const storePath = getStorePath();
  lastLoadedStorePath = storePath;
  memoryStore = next;
  try {
    const dir = dirname(storePath);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(storePath, JSON.stringify(next, null, 2), 'utf8');
  } catch {
    // keep in-memory store if /tmp write is unavailable
  }
}

function getWorkspace(store: StoreData, workspaceKey?: string): WorkspaceData {
  const key = sanitizeWorkspaceKey(workspaceKey);
  return store.workspaces?.[key] ?? emptyWorkspace();
}

function updateWorkspace(
  workspaceKey: string | undefined,
  updater: (ws: WorkspaceData) => WorkspaceData
): WorkspaceData {
  const key = sanitizeWorkspaceKey(workspaceKey);
  const store = readStore();
  const current = getWorkspace(store, key);
  const updated = updater(current);
  writeStore({
    ...store,
    workspaces: {
      ...(store.workspaces ?? {}),
      [key]: updated,
    },
  });
  return updated;
}

export function getStoredProfile(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): CandidateProfile | null {
  const store = readStore();
  return getWorkspace(store, workspaceKey).profile;
}

export function saveStoredProfile(
  profile: CandidateProfile,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): CandidateProfile {
  updateWorkspace(workspaceKey, (ws) => ({ ...ws, profile }));
  return profile;
}

export function clearStoredProfile(workspaceKey = DEFAULT_WORKSPACE_KEY): void {
  updateWorkspace(workspaceKey, (ws) => ({ ...ws, profile: null }));
}

export function getStoredJobs(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): ParsedJobPost[] {
  const store = readStore();
  return getWorkspace(store, workspaceKey).jobs;
}

export function getStoredJobById(
  id: string,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): ParsedJobPost | undefined {
  return getStoredJobs(workspaceKey).find((j) => j.id === id);
}

export function saveStoredJob(
  job: ParsedJobPost,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): ParsedJobPost {
  updateWorkspace(workspaceKey, (ws) => ({
    ...ws,
    jobs: [job, ...ws.jobs.filter((item) => item.id !== job.id)].slice(0, 40),
  }));
  return job;
}

export function deleteStoredJob(
  id: string,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): boolean {
  let deleted = false;
  updateWorkspace(workspaceKey, (ws) => {
    const next = ws.jobs.filter((item) => item.id !== id);
    if (next.length !== ws.jobs.length) deleted = true;
    return { ...ws, jobs: next };
  });
  return deleted;
}

export function getStoredApplications(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): ApplicationPacket[] {
  const store = readStore();
  return getWorkspace(store, workspaceKey).applications;
}

export function getStoredApplicationById(
  id: string,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): ApplicationPacket | undefined {
  return getStoredApplications(workspaceKey).find((a) => a.id === id);
}

export function saveStoredApplication(
  packet: ApplicationPacket,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): ApplicationPacket {
  updateWorkspace(workspaceKey, (ws) => ({
    ...ws,
    applications: [
      packet,
      ...ws.applications.filter((item) => item.id !== packet.id),
    ].slice(0, 80),
  }));
  return packet;
}

export function deleteStoredApplication(
  id: string,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): boolean {
  let deleted = false;
  updateWorkspace(workspaceKey, (ws) => {
    const next = ws.applications.filter((item) => item.id !== id);
    if (next.length !== ws.applications.length) deleted = true;
    return { ...ws, applications: next };
  });
  return deleted;
}

export function getStoredGmailTokens(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): GmailOAuthTokens | null {
  const store = readStore();
  return getWorkspace(store, workspaceKey).gmailTokens ?? null;
}

export function saveStoredGmailTokens(
  tokens: GmailOAuthTokens,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): GmailOAuthTokens {
  updateWorkspace(workspaceKey, (ws) => ({ ...ws, gmailTokens: tokens }));
  return tokens;
}

export function clearStoredGmailTokens(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): void {
  updateWorkspace(workspaceKey, (ws) => ({ ...ws, gmailTokens: null }));
}

export function saveStoredGmailOAuthState(
  state: string,
  returnTo: string,
  flow: 'signin' | 'gmail' = 'gmail',
  includeGmail = true
): void {
  const store = readStore();
  const now = Date.now();
  const fresh = (store.gmailOAuthStates ?? []).filter(
    (entry) => now - entry.createdAt <= OAUTH_STATE_TTL_MS && entry.state !== state
  );
  writeStore({
    ...store,
    gmailOAuthStates: [
      ...fresh.slice(-39),
      { state, returnTo, flow, includeGmail, createdAt: now, consumed: false },
    ],
  });
}

export function recordConsumedGmailOAuthState(
  state: string,
  returnTo: string,
  flow: 'signin' | 'gmail' = 'gmail',
  includeGmail = true
): void {
  const store = readStore();
  const now = Date.now();
  const fresh = (store.gmailOAuthStates ?? []).filter(
    (entry) => now - entry.createdAt <= OAUTH_STATE_TTL_MS && entry.state !== state
  );
  writeStore({
    ...store,
    gmailOAuthStates: [
      ...fresh.slice(-39),
      { state, returnTo, flow, includeGmail, createdAt: now, consumed: true },
    ],
  });
}

export function consumeStoredGmailOAuthState(
  state: string
): ConsumedOAuthStateResult {
  const store = readStore();
  const now = Date.now();
  const entries = store.gmailOAuthStates ?? [];
  const fresh = entries.filter(
    (entry) => now - entry.createdAt <= OAUTH_STATE_TTL_MS
  );
  const match = fresh.find((entry) => entry.state === state);

  if (!match) {
    if (fresh.length !== entries.length) {
      writeStore({ ...store, gmailOAuthStates: fresh });
    }
    return { status: 'missing' };
  }

  if (match.consumed) {
    if (fresh.length !== entries.length) {
      writeStore({ ...store, gmailOAuthStates: fresh });
    }
    return { status: 'consumed' };
  }

  const nextStates = fresh.map((entry) =>
    entry.state === state ? { ...entry, consumed: true } : entry
  );
  writeStore({ ...store, gmailOAuthStates: nextStates });

  return {
    status: 'valid',
    returnTo: match.returnTo,
    flow: match.flow ?? 'gmail',
    includeGmail: match.includeGmail ?? true,
  };
}

export function getEmailOtpRateTimestamps(
  email: string,
  windowMs: number
): number[] {
  const store = readStore();
  const now = Date.now();
  const normalized = email.trim().toLowerCase();
  const entry = (store.emailOtpRateLimits ?? []).find(
    (item) => item.email === normalized
  );
  if (!entry) return [];
  return entry.timestamps.filter((ts) => now - ts <= windowMs);
}

export function recordEmailOtpSend(
  email: string,
  now: number,
  windowMs: number
): void {
  const store = readStore();
  const normalized = email.trim().toLowerCase();
  const nextLimits: EmailOtpRateLimitEntry[] = [];
  let currentTs: number[] = [];

  for (const item of store.emailOtpRateLimits ?? []) {
    const activeTs = item.timestamps.filter((ts) => now - ts <= windowMs);
    if (item.email === normalized) {
      currentTs = activeTs;
      continue;
    }
    if (activeTs.length > 0) {
      nextLimits.push({ email: item.email, timestamps: activeTs });
    }
  }

  nextLimits.push({
    email: normalized,
    timestamps: [...currentTs, now].slice(-20),
  });

  writeStore({
    ...store,
    emailOtpRateLimits: nextLimits.slice(-200),
  });
}

export function saveEmailOtpChallenge(entry: EmailOtpChallengeEntry): void {
  const store = readStore();
  const now = Date.now();
  const normalizedEmail = entry.email.trim().toLowerCase();
  const fresh = (store.emailOtpChallenges ?? [])
    .filter(
      (item) =>
        now - item.expiresAt <= OTP_CHALLENGE_RETENTION_MS &&
        item.challengeId !== entry.challengeId
    )
    .map((item) =>
      item.email === normalizedEmail && !item.consumed
        ? { ...item, consumed: true, consumedReason: 'superseded' as const }
        : item
    );
  writeStore({
    ...store,
    emailOtpChallenges: [...fresh.slice(-199), { ...entry, email: normalizedEmail }],
  });
}

export function getEmailOtpChallenge(
  email: string,
  challengeId?: string
): EmailOtpChallengeEntry | null {
  const store = readStore();
  const normalized = email.trim().toLowerCase();
  const challenges = store.emailOtpChallenges ?? [];
  if (challengeId) {
    const exact = challenges.find(
      (item) => item.challengeId === challengeId && item.email === normalized
    );
    if (exact) return exact;
  }
  const byEmail = challenges
    .filter((item) => item.email === normalized && !item.consumed)
    .sort((a, b) => b.issuedAt - a.issuedAt);
  return byEmail[0] ?? null;
}

export function incrementEmailOtpAttempts(
  challengeId: string,
  fallback?: Omit<EmailOtpChallengeEntry, 'consumed' | 'consumedReason'>
): EmailOtpChallengeEntry | null {
  const store = readStore();
  let updatedEntry: EmailOtpChallengeEntry | null = null;
  const nextChallenges = (store.emailOtpChallenges ?? []).map((item) => {
    if (item.challengeId !== challengeId) return item;
    updatedEntry = { ...item, attempts: item.attempts + 1 };
    return updatedEntry;
  });
  if (updatedEntry) {
    writeStore({ ...store, emailOtpChallenges: nextChallenges });
    return updatedEntry;
  }
  if (fallback) {
    const now = Date.now();
    const fresh = (store.emailOtpChallenges ?? []).filter(
      (item) =>
        now - item.expiresAt <= OTP_CHALLENGE_RETENTION_MS &&
        item.challengeId !== challengeId
    );
    updatedEntry = {
      ...fallback,
      email: fallback.email.trim().toLowerCase(),
      attempts: fallback.attempts + 1,
      consumed: false,
    };
    writeStore({
      ...store,
      emailOtpChallenges: [...fresh.slice(-199), updatedEntry],
    });
  }
  return updatedEntry;
}

export function consumeEmailOtpChallenge(
  challengeId: string,
  reason: OtpConsumedReason = 'used',
  fallback?: Omit<EmailOtpChallengeEntry, 'consumed' | 'consumedReason'>
): void {
  const store = readStore();
  let changed = false;
  const nextChallenges = (store.emailOtpChallenges ?? []).map((item) => {
    if (item.challengeId !== challengeId) return item;
    changed = true;
    return {
      ...item,
      consumed: true,
      consumedReason: item.consumedReason ?? reason,
    };
  });
  if (changed) {
    writeStore({ ...store, emailOtpChallenges: nextChallenges });
    return;
  }
  if (fallback) {
    const now = Date.now();
    const fresh = (store.emailOtpChallenges ?? []).filter(
      (item) =>
        now - item.expiresAt <= OTP_CHALLENGE_RETENTION_MS &&
        item.challengeId !== challengeId
    );
    writeStore({
      ...store,
      emailOtpChallenges: [
        ...fresh.slice(-199),
        {
          ...fallback,
          email: fallback.email.trim().toLowerCase(),
          consumed: true,
          consumedReason: reason,
        },
      ],
    });
  }
}

export function getStoredRadarPreferences(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarPreferences {
  const store = readStore();
  const raw = getWorkspace(store, workspaceKey).radarPreferences;
  return raw ? normalizeRadarPreferences(raw) : { ...DEFAULT_RADAR_PREFERENCES };
}

export function saveStoredRadarPreferences(
  prefs: Partial<RadarPreferences>,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarPreferences {
  const normalized = normalizeRadarPreferences({
    ...getStoredRadarPreferences(workspaceKey),
    ...prefs,
    updatedAt: new Date().toISOString(),
  });
  updateWorkspace(workspaceKey, (ws) => ({
    ...ws,
    radarPreferences: normalized,
  }));
  return normalized;
}

export function getStoredRadarJobs(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarJobRecord[] {
  const store = readStore();
  return getWorkspace(store, workspaceKey).radarJobs ?? [];
}

export function getStoredRadarJobById(
  id: string,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarJobRecord | undefined {
  return getStoredRadarJobs(workspaceKey).find((job) => job.id === id);
}

function capRadarJobsPreservingApplied(jobs: RadarJobRecord[]): RadarJobRecord[] {
  const applied = jobs.filter((j) => j.bucket === 'applied');
  const nonApplied = jobs.filter((j) => j.bucket !== 'applied');
  const remainingSlots = Math.max(20, 120 - applied.length);
  return [...applied, ...nonApplied.slice(0, remainingSlots)];
}

export function saveStoredRadarJobs(
  jobs: RadarJobRecord[],
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarJobRecord[] {
  const capped = capRadarJobsPreservingApplied(jobs);
  updateWorkspace(workspaceKey, (ws) => ({
    ...ws,
    radarJobs: capped,
  }));
  return capped;
}

export function upsertStoredRadarJob(
  job: RadarJobRecord,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarJobRecord {
  updateWorkspace(workspaceKey, (ws) => {
    const current = ws.radarJobs ?? [];
    const next = capRadarJobsPreservingApplied([
      job,
      ...current.filter((item) => item.id !== job.id && item.fingerprint !== job.fingerprint),
    ]);
    return {
      ...ws,
      radarJobs: next,
    };
  });
  return job;
}

export function getStoredRadarQueue(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarQueueItem[] {
  const store = readStore();
  return getWorkspace(store, workspaceKey).radarQueue ?? [];
}

export function saveStoredRadarQueue(
  queue: RadarQueueItem[],
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarQueueItem[] {
  const capped = queue.slice(0, 40);
  updateWorkspace(workspaceKey, (ws) => ({
    ...ws,
    radarQueue: capped,
  }));
  return capped;
}

export function addStoredRadarQueueItem(
  item: RadarQueueItem,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarQueueItem[] {
  let updated: RadarQueueItem[] = [];
  updateWorkspace(workspaceKey, (ws) => {
    const existing = ws.radarQueue ?? [];
    updated = [item, ...existing.filter((q) => q.id !== item.id)].slice(0, 40);
    return { ...ws, radarQueue: updated };
  });
  return updated;
}

export function deleteStoredRadarQueueItem(
  id: string,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): boolean {
  let deleted = false;
  updateWorkspace(workspaceKey, (ws) => {
    const current = ws.radarQueue ?? [];
    const next = current.filter((item) => item.id !== id);
    if (next.length !== current.length) deleted = true;
    return { ...ws, radarQueue: next };
  });
  return deleted;
}

export function getStoredRadarNotifications(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarNotification[] {
  const store = readStore();
  return getWorkspace(store, workspaceKey).radarNotifications ?? [];
}

export function saveStoredRadarNotifications(
  notifications: RadarNotification[],
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarNotification[] {
  const capped = notifications.slice(0, 60);
  updateWorkspace(workspaceKey, (ws) => ({
    ...ws,
    radarNotifications: capped,
  }));
  return capped;
}

export function getStoredLastRadarScan(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarScanSummary | null {
  const store = readStore();
  return getWorkspace(store, workspaceKey).lastRadarScan ?? null;
}

export function saveStoredLastRadarScan(
  summary: RadarScanSummary,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarScanSummary {
  updateWorkspace(workspaceKey, (ws) => ({
    ...ws,
    lastRadarScan: summary,
  }));
  return summary;
}
