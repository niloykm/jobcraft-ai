import { createHash, randomUUID } from 'crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'fs';
import { dirname, join } from 'path';
import {
  DEFAULT_RADAR_PREFERENCES,
  normalizeRadarPreferences,
  type ApplicationPacket,
  type CandidateProfile,
  type ConsumedOAuthStateResult,
  type EmailOtpChallengeEntry,
  type EntitlementFeature,
  type GmailOAuthTokens,
  type OtpConsumedReason,
  type ParsedJobPost,
  type RadarJobRecord,
  type RadarNotification,
  type RadarPreferences,
  type RadarQueueItem,
  type RadarScanSummary,
  type UsageEvent,
  type UsageSummary,
  type WorkspaceRepository,
} from '@jobcraft/shared';

export const DEFAULT_WORKSPACE_KEY = 'default';

export type {
  ConsumedOAuthStateResult,
  EmailOtpChallengeEntry,
  OtpConsumedReason,
};

interface GmailOAuthStateEntry {
  state: string;
  returnTo: string;
  flow?: 'signin' | 'gmail';
  includeGmail?: boolean;
  createdAt: number;
  consumed?: boolean;
}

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
  usageEvents?: UsageEvent[];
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

function getWorkspaceDirPath(storePath: string): string {
  return `${storePath}.workspaces`;
}

function getWorkspaceFilePath(storePath: string, workspaceKey: string): string {
  const digest = createHash('sha256').update(workspaceKey).digest('hex');
  return join(getWorkspaceDirPath(storePath), `${digest}.json`);
}

function atomicWriteJson(filePath: string, data: unknown): void {
  const dir = dirname(filePath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const tmpPath = `${filePath}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(data, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  renameSync(tmpPath, filePath);
}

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
    usageEvents: [],
  };
}

function normalizeWorkspaceData(ws?: Partial<WorkspaceData> | null): WorkspaceData {
  if (!ws || typeof ws !== 'object') return emptyWorkspace();
  return {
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
    usageEvents: Array.isArray(ws.usageEvents) ? ws.usageEvents : [],
  };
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
let memoryStore: StoreData = emptyStore();
const workspaceMemoryCache = new Map<string, WorkspaceData>();
let warnedDatabaseUrlUnused = false;

function maybeWarnDatabaseUrl(): void {
  if (warnedDatabaseUrlUnused) return;
  if (process.env.DATABASE_URL?.trim()) {
    warnedDatabaseUrlUnused = true;
    console.info(
      '[Store:web] DATABASE_URL is configured; using isolated per-session JSON file persistence by default. Wire prisma/schema.example.prisma via registerWorkspaceRepository() for durable PostgreSQL storage.'
    );
  }
}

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
      workspaces[targetKey] = normalizeWorkspaceData(ws);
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
      usageEvents: [],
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

function syncStorePath(storePath: string): void {
  if (storePath !== lastLoadedStorePath) {
    memoryStore = emptyStore();
    workspaceMemoryCache.clear();
    lastLoadedStorePath = storePath;
  }
}

function readStore(): StoreData {
  maybeWarnDatabaseUrl();
  const storePath = getStorePath();
  syncStorePath(storePath);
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
  syncStorePath(storePath);
  memoryStore = next;
  try {
    atomicWriteJson(storePath, next);
  } catch {
    // keep in-memory store if /tmp write is unavailable
  }
}

function readWorkspace(workspaceKey?: string): WorkspaceData {
  maybeWarnDatabaseUrl();
  const key = sanitizeWorkspaceKey(workspaceKey);
  const storePath = getStorePath();
  syncStorePath(storePath);
  const wsPath = getWorkspaceFilePath(storePath, key);

  try {
    if (existsSync(wsPath)) {
      const raw = readFileSync(wsPath, 'utf8');
      const normalized = normalizeWorkspaceData(
        JSON.parse(raw) as Partial<WorkspaceData>
      );
      workspaceMemoryCache.set(key, normalized);
      return normalized;
    }
  } catch {
    const cached = workspaceMemoryCache.get(key);
    if (cached) return cached;
  }

  const cached = workspaceMemoryCache.get(key);
  if (cached) return cached;

  // Fallback to legacy root store entry if present
  const rootStore = readStore();
  const legacy = rootStore.workspaces?.[key];
  if (legacy) {
    const normalized = normalizeWorkspaceData(legacy);
    workspaceMemoryCache.set(key, normalized);
    return normalized;
  }

  return emptyWorkspace();
}

function getWorkspace(_store: StoreData, workspaceKey?: string): WorkspaceData {
  return readWorkspace(workspaceKey);
}

function updateWorkspace(
  workspaceKey: string | undefined,
  updater: (ws: WorkspaceData) => WorkspaceData
): WorkspaceData {
  const key = sanitizeWorkspaceKey(workspaceKey);
  const storePath = getStorePath();
  syncStorePath(storePath);
  const current = readWorkspace(key);
  const updated = normalizeWorkspaceData(updater(current));
  workspaceMemoryCache.set(key, updated);
  try {
    atomicWriteJson(getWorkspaceFilePath(storePath, key), updated);
  } catch {
    // keep in-memory workspace cache if /tmp write is unavailable
  }
  return updated;
}

function capRadarJobsPreservingApplied(jobs: RadarJobRecord[]): RadarJobRecord[] {
  const applied = jobs.filter((j) => j.bucket === 'applied');
  const nonApplied = jobs.filter((j) => j.bucket !== 'applied');
  const remainingSlots = Math.max(20, 120 - applied.length);
  return [...applied, ...nonApplied.slice(0, remainingSlots)];
}

function summarizeUsage(
  workspaceKey: string,
  events: UsageEvent[]
): UsageSummary {
  const countsByFeature: Partial<Record<EntitlementFeature, number>> = {};
  for (const ev of events) {
    countsByFeature[ev.feature] =
      (countsByFeature[ev.feature] ?? 0) + (ev.units ?? 1);
  }
  return {
    workspaceKey: sanitizeWorkspaceKey(workspaceKey),
    totalEvents: events.length,
    countsByFeature,
    lastRecordedAt: events[events.length - 1]?.timestamp,
  };
}

/**
 * Default JSON-backed WorkspaceRepository adapter.
 * Buyers can swap in PostgreSQL/Prisma via `registerWorkspaceRepository()`.
 */
export class JsonFileWorkspaceRepository implements WorkspaceRepository {
  getProfile(workspaceKey = DEFAULT_WORKSPACE_KEY): CandidateProfile | null {
    const store = readStore();
    return getWorkspace(store, workspaceKey).profile;
  }

  saveProfile(
    profile: CandidateProfile,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): CandidateProfile {
    updateWorkspace(workspaceKey, (ws) => ({ ...ws, profile }));
    return profile;
  }

  clearProfile(workspaceKey = DEFAULT_WORKSPACE_KEY): void {
    updateWorkspace(workspaceKey, (ws) => ({ ...ws, profile: null }));
  }

  getJobs(workspaceKey = DEFAULT_WORKSPACE_KEY): ParsedJobPost[] {
    const store = readStore();
    return getWorkspace(store, workspaceKey).jobs;
  }

  getJobById(
    id: string,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): ParsedJobPost | undefined {
    return this.getJobs(workspaceKey).find((j) => j.id === id);
  }

  saveJob(
    job: ParsedJobPost,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): ParsedJobPost {
    updateWorkspace(workspaceKey, (ws) => ({
      ...ws,
      jobs: [job, ...ws.jobs.filter((item) => item.id !== job.id)].slice(0, 40),
    }));
    return job;
  }

  deleteJob(id: string, workspaceKey = DEFAULT_WORKSPACE_KEY): boolean {
    let deleted = false;
    updateWorkspace(workspaceKey, (ws) => {
      const next = ws.jobs.filter((item) => item.id !== id);
      if (next.length !== ws.jobs.length) deleted = true;
      return { ...ws, jobs: next };
    });
    return deleted;
  }

  getApplications(workspaceKey = DEFAULT_WORKSPACE_KEY): ApplicationPacket[] {
    const store = readStore();
    return getWorkspace(store, workspaceKey).applications;
  }

  getApplicationById(
    id: string,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): ApplicationPacket | undefined {
    return this.getApplications(workspaceKey).find((a) => a.id === id);
  }

  saveApplication(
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

  deleteApplication(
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

  getGmailTokens(workspaceKey = DEFAULT_WORKSPACE_KEY): GmailOAuthTokens | null {
    const store = readStore();
    return getWorkspace(store, workspaceKey).gmailTokens ?? null;
  }

  saveGmailTokens(
    tokens: GmailOAuthTokens,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): GmailOAuthTokens {
    updateWorkspace(workspaceKey, (ws) => ({ ...ws, gmailTokens: tokens }));
    return tokens;
  }

  clearGmailTokens(workspaceKey = DEFAULT_WORKSPACE_KEY): void {
    updateWorkspace(workspaceKey, (ws) => ({ ...ws, gmailTokens: null }));
  }

  saveGmailOAuthState(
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

  recordConsumedGmailOAuthState(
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

  consumeGmailOAuthState(state: string): ConsumedOAuthStateResult {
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

  getEmailOtpRateTimestamps(email: string, windowMs: number): number[] {
    const store = readStore();
    const now = Date.now();
    const normalized = email.trim().toLowerCase();
    const entry = (store.emailOtpRateLimits ?? []).find(
      (item) => item.email === normalized
    );
    if (!entry) return [];
    return entry.timestamps.filter((ts) => now - ts <= windowMs);
  }

  recordEmailOtpSend(email: string, now: number, windowMs: number): void {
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

  saveEmailOtpChallenge(entry: EmailOtpChallengeEntry): void {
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

  getEmailOtpChallenge(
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

  incrementEmailOtpAttempts(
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

  consumeEmailOtpChallenge(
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

  getRadarPreferences(workspaceKey = DEFAULT_WORKSPACE_KEY): RadarPreferences {
    const store = readStore();
    const raw = getWorkspace(store, workspaceKey).radarPreferences;
    return raw ? normalizeRadarPreferences(raw) : { ...DEFAULT_RADAR_PREFERENCES };
  }

  saveRadarPreferences(
    prefs: Partial<RadarPreferences>,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): RadarPreferences {
    const normalized = normalizeRadarPreferences({
      ...this.getRadarPreferences(workspaceKey),
      ...prefs,
      updatedAt: new Date().toISOString(),
    });
    updateWorkspace(workspaceKey, (ws) => ({
      ...ws,
      radarPreferences: normalized,
    }));
    return normalized;
  }

  getRadarJobs(workspaceKey = DEFAULT_WORKSPACE_KEY): RadarJobRecord[] {
    const store = readStore();
    return getWorkspace(store, workspaceKey).radarJobs ?? [];
  }

  getRadarJobById(
    id: string,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): RadarJobRecord | undefined {
    return this.getRadarJobs(workspaceKey).find((job) => job.id === id);
  }

  saveRadarJobs(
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

  upsertRadarJob(
    job: RadarJobRecord,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): RadarJobRecord {
    updateWorkspace(workspaceKey, (ws) => {
      const current = ws.radarJobs ?? [];
      const next = capRadarJobsPreservingApplied([
        job,
        ...current.filter(
          (item) => item.id !== job.id && item.fingerprint !== job.fingerprint
        ),
      ]);
      return {
        ...ws,
        radarJobs: next,
      };
    });
    return job;
  }

  getRadarQueue(workspaceKey = DEFAULT_WORKSPACE_KEY): RadarQueueItem[] {
    const store = readStore();
    return getWorkspace(store, workspaceKey).radarQueue ?? [];
  }

  saveRadarQueue(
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

  addRadarQueueItem(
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

  deleteRadarQueueItem(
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

  getRadarNotifications(
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): RadarNotification[] {
    const store = readStore();
    return getWorkspace(store, workspaceKey).radarNotifications ?? [];
  }

  saveRadarNotifications(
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

  getLastRadarScan(
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): RadarScanSummary | null {
    const store = readStore();
    return getWorkspace(store, workspaceKey).lastRadarScan ?? null;
  }

  saveLastRadarScan(
    summary: RadarScanSummary,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): RadarScanSummary {
    updateWorkspace(workspaceKey, (ws) => ({
      ...ws,
      lastRadarScan: summary,
    }));
    return summary;
  }

  recordUsage(workspaceKey: string, event: UsageEvent): UsageSummary {
    const key = sanitizeWorkspaceKey(workspaceKey);
    const normalized: UsageEvent = {
      ...event,
      workspaceKey: key,
      units: event.units ?? 1,
      timestamp: event.timestamp ?? new Date().toISOString(),
    };
    const updated = updateWorkspace(key, (ws) => ({
      ...ws,
      usageEvents: [...(ws.usageEvents ?? []), normalized].slice(-500),
    }));
    return summarizeUsage(key, updated.usageEvents ?? []);
  }

  getUsageSummary(workspaceKey = DEFAULT_WORKSPACE_KEY): UsageSummary {
    const key = sanitizeWorkspaceKey(workspaceKey);
    const store = readStore();
    return summarizeUsage(key, getWorkspace(store, key).usageEvents ?? []);
  }
}

export const jsonFileWorkspaceRepository = new JsonFileWorkspaceRepository();

let activeRepository: WorkspaceRepository = jsonFileWorkspaceRepository;

export function registerWorkspaceRepository(repo: WorkspaceRepository): void {
  activeRepository = repo;
}

export function resetWorkspaceRepository(): void {
  activeRepository = jsonFileWorkspaceRepository;
}

export function getWorkspaceRepository(): WorkspaceRepository {
  return activeRepository;
}

export function getStoredProfile(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): CandidateProfile | null {
  return activeRepository.getProfile(workspaceKey);
}

export function saveStoredProfile(
  profile: CandidateProfile,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): CandidateProfile {
  return activeRepository.saveProfile(profile, workspaceKey);
}

export function clearStoredProfile(workspaceKey = DEFAULT_WORKSPACE_KEY): void {
  activeRepository.clearProfile(workspaceKey);
}

export function getStoredJobs(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): ParsedJobPost[] {
  return activeRepository.getJobs(workspaceKey);
}

export function getStoredJobById(
  id: string,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): ParsedJobPost | undefined {
  return activeRepository.getJobById(id, workspaceKey);
}

export function saveStoredJob(
  job: ParsedJobPost,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): ParsedJobPost {
  return activeRepository.saveJob(job, workspaceKey);
}

export function deleteStoredJob(
  id: string,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): boolean {
  return activeRepository.deleteJob(id, workspaceKey);
}

export function getStoredApplications(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): ApplicationPacket[] {
  return activeRepository.getApplications(workspaceKey);
}

export function getStoredApplicationById(
  id: string,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): ApplicationPacket | undefined {
  return activeRepository.getApplicationById(id, workspaceKey);
}

export function saveStoredApplication(
  packet: ApplicationPacket,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): ApplicationPacket {
  return activeRepository.saveApplication(packet, workspaceKey);
}

export function deleteStoredApplication(
  id: string,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): boolean {
  return activeRepository.deleteApplication(id, workspaceKey);
}

export function getStoredGmailTokens(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): GmailOAuthTokens | null {
  return activeRepository.getGmailTokens(workspaceKey);
}

export function saveStoredGmailTokens(
  tokens: GmailOAuthTokens,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): GmailOAuthTokens {
  return activeRepository.saveGmailTokens(tokens, workspaceKey);
}

export function clearStoredGmailTokens(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): void {
  activeRepository.clearGmailTokens(workspaceKey);
}

export function saveStoredGmailOAuthState(
  state: string,
  returnTo: string,
  flow: 'signin' | 'gmail' = 'gmail',
  includeGmail = true
): void {
  activeRepository.saveGmailOAuthState(state, returnTo, flow, includeGmail);
}

export function recordConsumedGmailOAuthState(
  state: string,
  returnTo: string,
  flow: 'signin' | 'gmail' = 'gmail',
  includeGmail = true
): void {
  activeRepository.recordConsumedGmailOAuthState(
    state,
    returnTo,
    flow,
    includeGmail
  );
}

export function consumeStoredGmailOAuthState(
  state: string
): ConsumedOAuthStateResult {
  return activeRepository.consumeGmailOAuthState(state);
}

export function getEmailOtpRateTimestamps(
  email: string,
  windowMs: number
): number[] {
  return activeRepository.getEmailOtpRateTimestamps(email, windowMs);
}

export function recordEmailOtpSend(
  email: string,
  now: number,
  windowMs: number
): void {
  activeRepository.recordEmailOtpSend(email, now, windowMs);
}

export function saveEmailOtpChallenge(entry: EmailOtpChallengeEntry): void {
  activeRepository.saveEmailOtpChallenge(entry);
}

export function getEmailOtpChallenge(
  email: string,
  challengeId?: string
): EmailOtpChallengeEntry | null {
  return activeRepository.getEmailOtpChallenge(email, challengeId);
}

export function incrementEmailOtpAttempts(
  challengeId: string,
  fallback?: Omit<EmailOtpChallengeEntry, 'consumed' | 'consumedReason'>
): EmailOtpChallengeEntry | null {
  return activeRepository.incrementEmailOtpAttempts(challengeId, fallback);
}

export function consumeEmailOtpChallenge(
  challengeId: string,
  reason: OtpConsumedReason = 'used',
  fallback?: Omit<EmailOtpChallengeEntry, 'consumed' | 'consumedReason'>
): void {
  activeRepository.consumeEmailOtpChallenge(challengeId, reason, fallback);
}

export function getStoredRadarPreferences(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarPreferences {
  return activeRepository.getRadarPreferences(workspaceKey);
}

export function saveStoredRadarPreferences(
  prefs: Partial<RadarPreferences>,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarPreferences {
  return activeRepository.saveRadarPreferences(prefs, workspaceKey);
}

export function getStoredRadarJobs(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarJobRecord[] {
  return activeRepository.getRadarJobs(workspaceKey);
}

export function getStoredRadarJobById(
  id: string,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarJobRecord | undefined {
  return activeRepository.getRadarJobById(id, workspaceKey);
}

export function saveStoredRadarJobs(
  jobs: RadarJobRecord[],
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarJobRecord[] {
  return activeRepository.saveRadarJobs(jobs, workspaceKey);
}

export function upsertStoredRadarJob(
  job: RadarJobRecord,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarJobRecord {
  return activeRepository.upsertRadarJob(job, workspaceKey);
}

export function getStoredRadarQueue(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarQueueItem[] {
  return activeRepository.getRadarQueue(workspaceKey);
}

export function saveStoredRadarQueue(
  queue: RadarQueueItem[],
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarQueueItem[] {
  return activeRepository.saveRadarQueue(queue, workspaceKey);
}

export function addStoredRadarQueueItem(
  item: RadarQueueItem,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarQueueItem[] {
  return activeRepository.addRadarQueueItem(item, workspaceKey);
}

export function deleteStoredRadarQueueItem(
  id: string,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): boolean {
  return activeRepository.deleteRadarQueueItem(id, workspaceKey);
}

export function getStoredRadarNotifications(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarNotification[] {
  return activeRepository.getRadarNotifications(workspaceKey);
}

export function saveStoredRadarNotifications(
  notifications: RadarNotification[],
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarNotification[] {
  return activeRepository.saveRadarNotifications(notifications, workspaceKey);
}

export function getStoredLastRadarScan(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarScanSummary | null {
  return activeRepository.getLastRadarScan(workspaceKey);
}

export function saveStoredLastRadarScan(
  summary: RadarScanSummary,
  workspaceKey = DEFAULT_WORKSPACE_KEY
): RadarScanSummary {
  return activeRepository.saveLastRadarScan(summary, workspaceKey);
}

export function recordWorkspaceUsage(
  workspaceKey: string,
  event: UsageEvent
): UsageSummary {
  return activeRepository.recordUsage(workspaceKey, event);
}

export function getWorkspaceUsageSummary(
  workspaceKey = DEFAULT_WORKSPACE_KEY
): UsageSummary {
  return activeRepository.getUsageSummary(workspaceKey);
}
