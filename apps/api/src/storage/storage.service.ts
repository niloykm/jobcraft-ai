import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { Injectable } from '@nestjs/common';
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
export const WORKSPACE_REPOSITORY = Symbol('WORKSPACE_REPOSITORY');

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

const DEFAULT_STORE: StoreData = {
  workspaces: {
    [DEFAULT_WORKSPACE_KEY]: emptyWorkspace(),
  },
  gmailOAuthStates: [],
  emailOtpChallenges: [],
  emailOtpRateLimits: [],
};

function sanitizeWorkspaceKey(raw?: string): string {
  const cleaned = raw?.trim();
  if (!cleaned) return DEFAULT_WORKSPACE_KEY;
  return cleaned.slice(0, 128);
}

@Injectable()
export class StorageService implements WorkspaceRepository {
  private readonly storePath: string;

  constructor() {
    this.storePath =
      process.env.API_STORE_FILE_PATH?.trim() ||
      resolve(__dirname, '..', '..', 'data', 'store.json');
    this.ensureStore();
  }

  private ensureStore(): void {
    const dir = dirname(this.storePath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    if (!existsSync(this.storePath)) {
      writeFileSync(this.storePath, JSON.stringify(DEFAULT_STORE, null, 2), 'utf8');
    }
  }

  private normalizeStore(parsed: Partial<StoreData>): StoreData {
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
          usageEvents: Array.isArray(ws.usageEvents) ? ws.usageEvents : [],
        };
      }
    }

    if (!workspaces[DEFAULT_WORKSPACE_KEY]) {
      workspaces[DEFAULT_WORKSPACE_KEY] = {
        profile: parsed.profile ?? null,
        jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
        applications: Array.isArray(parsed.applications)
          ? parsed.applications
          : [],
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

  private readStore(): StoreData {
    this.ensureStore();
    try {
      const raw = readFileSync(this.storePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      return this.normalizeStore(parsed);
    } catch {
      return { ...DEFAULT_STORE };
    }
  }

  private writeStore(data: StoreData): void {
    this.ensureStore();
    writeFileSync(this.storePath, JSON.stringify(data, null, 2), 'utf8');
  }

  private getWorkspace(store: StoreData, workspaceKey?: string): WorkspaceData {
    const key = sanitizeWorkspaceKey(workspaceKey);
    return store.workspaces?.[key] ?? emptyWorkspace();
  }

  private updateWorkspace(
    workspaceKey: string | undefined,
    updater: (ws: WorkspaceData) => WorkspaceData
  ): WorkspaceData {
    const key = sanitizeWorkspaceKey(workspaceKey);
    const store = this.readStore();
    const current = this.getWorkspace(store, key);
    const updated = updater(current);
    this.writeStore({
      ...store,
      workspaces: {
        ...(store.workspaces ?? {}),
        [key]: updated,
      },
    });
    return updated;
  }

  getProfile(workspaceKey = DEFAULT_WORKSPACE_KEY): CandidateProfile | null {
    return this.getWorkspace(this.readStore(), workspaceKey).profile;
  }

  saveProfile(
    profile: CandidateProfile,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): CandidateProfile {
    this.updateWorkspace(workspaceKey, (ws) => ({ ...ws, profile }));
    return profile;
  }

  clearProfile(workspaceKey = DEFAULT_WORKSPACE_KEY): void {
    this.updateWorkspace(workspaceKey, (ws) => ({ ...ws, profile: null }));
  }

  getJobs(workspaceKey = DEFAULT_WORKSPACE_KEY): ParsedJobPost[] {
    return this.getWorkspace(this.readStore(), workspaceKey).jobs;
  }

  getJobById(
    id: string,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): ParsedJobPost | undefined {
    return this.getJobs(workspaceKey).find((job) => job.id === id);
  }

  saveJob(
    job: ParsedJobPost,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): ParsedJobPost {
    this.updateWorkspace(workspaceKey, (ws) => ({
      ...ws,
      jobs: [job, ...ws.jobs.filter((item) => item.id !== job.id)].slice(0, 40),
    }));
    return job;
  }

  deleteJob(id: string, workspaceKey = DEFAULT_WORKSPACE_KEY): boolean {
    let deleted = false;
    this.updateWorkspace(workspaceKey, (ws) => {
      const next = ws.jobs.filter((item) => item.id !== id);
      if (next.length !== ws.jobs.length) deleted = true;
      return { ...ws, jobs: next };
    });
    return deleted;
  }

  getApplications(workspaceKey = DEFAULT_WORKSPACE_KEY): ApplicationPacket[] {
    return this.getWorkspace(this.readStore(), workspaceKey).applications;
  }

  getApplicationById(
    id: string,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): ApplicationPacket | undefined {
    return this.getApplications(workspaceKey).find((app) => app.id === id);
  }

  saveApplication(
    packet: ApplicationPacket,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): ApplicationPacket {
    this.updateWorkspace(workspaceKey, (ws) => ({
      ...ws,
      applications: [
        packet,
        ...ws.applications.filter((item) => item.id !== packet.id),
      ].slice(0, 80),
    }));
    return packet;
  }

  deleteApplication(id: string, workspaceKey = DEFAULT_WORKSPACE_KEY): boolean {
    let deleted = false;
    this.updateWorkspace(workspaceKey, (ws) => {
      const next = ws.applications.filter((item) => item.id !== id);
      if (next.length !== ws.applications.length) deleted = true;
      return { ...ws, applications: next };
    });
    return deleted;
  }

  getGmailTokens(workspaceKey = DEFAULT_WORKSPACE_KEY): GmailOAuthTokens | null {
    return this.getWorkspace(this.readStore(), workspaceKey).gmailTokens ?? null;
  }

  saveGmailTokens(
    tokens: GmailOAuthTokens,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): GmailOAuthTokens {
    this.updateWorkspace(workspaceKey, (ws) => ({ ...ws, gmailTokens: tokens }));
    return tokens;
  }

  clearGmailTokens(workspaceKey = DEFAULT_WORKSPACE_KEY): void {
    this.updateWorkspace(workspaceKey, (ws) => ({ ...ws, gmailTokens: null }));
  }

  saveGmailOAuthState(
    state: string,
    returnTo: string,
    flow: 'signin' | 'gmail' = 'gmail',
    includeGmail = true
  ): void {
    const store = this.readStore();
    const now = Date.now();
    const fresh = (store.gmailOAuthStates ?? []).filter(
      (entry) => now - entry.createdAt <= OAUTH_STATE_TTL_MS && entry.state !== state
    );
    store.gmailOAuthStates = [
      ...fresh.slice(-39),
      { state, returnTo, flow, includeGmail, createdAt: now, consumed: false },
    ];
    this.writeStore(store);
  }

  recordConsumedGmailOAuthState(
    state: string,
    returnTo: string,
    flow: 'signin' | 'gmail' = 'gmail',
    includeGmail = true
  ): void {
    const store = this.readStore();
    const now = Date.now();
    const fresh = (store.gmailOAuthStates ?? []).filter(
      (entry) => now - entry.createdAt <= OAUTH_STATE_TTL_MS && entry.state !== state
    );
    store.gmailOAuthStates = [
      ...fresh.slice(-39),
      { state, returnTo, flow, includeGmail, createdAt: now, consumed: true },
    ];
    this.writeStore(store);
  }

  consumeGmailOAuthState(state: string): ConsumedOAuthStateResult {
    const store = this.readStore();
    const now = Date.now();
    const entries = store.gmailOAuthStates ?? [];
    const fresh = entries.filter(
      (entry) => now - entry.createdAt <= OAUTH_STATE_TTL_MS
    );
    const match = fresh.find((entry) => entry.state === state);

    if (!match) {
      if (fresh.length !== entries.length) {
        store.gmailOAuthStates = fresh;
        this.writeStore(store);
      }
      return { status: 'missing' };
    }

    if (match.consumed) {
      if (fresh.length !== entries.length) {
        store.gmailOAuthStates = fresh;
        this.writeStore(store);
      }
      return { status: 'consumed' };
    }

    store.gmailOAuthStates = fresh.map((entry) =>
      entry.state === state ? { ...entry, consumed: true } : entry
    );
    this.writeStore(store);

    return {
      status: 'valid',
      returnTo: match.returnTo,
      flow: match.flow ?? 'gmail',
      includeGmail: match.includeGmail ?? true,
    };
  }

  getEmailOtpRateTimestamps(email: string, windowMs: number): number[] {
    const store = this.readStore();
    const now = Date.now();
    const normalized = email.trim().toLowerCase();
    const entry = (store.emailOtpRateLimits ?? []).find(
      (item) => item.email === normalized
    );
    if (!entry) return [];
    return entry.timestamps.filter((ts) => now - ts <= windowMs);
  }

  recordEmailOtpSend(email: string, now: number, windowMs: number): void {
    const store = this.readStore();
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

    store.emailOtpRateLimits = nextLimits.slice(-200);
    this.writeStore(store);
  }

  saveEmailOtpChallenge(entry: EmailOtpChallengeEntry): void {
    const store = this.readStore();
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
    store.emailOtpChallenges = [
      ...fresh.slice(-199),
      { ...entry, email: normalizedEmail },
    ];
    this.writeStore(store);
  }

  getEmailOtpChallenge(
    email: string,
    challengeId?: string
  ): EmailOtpChallengeEntry | null {
    const store = this.readStore();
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
    const store = this.readStore();
    let updatedEntry: EmailOtpChallengeEntry | null = null;
    store.emailOtpChallenges = (store.emailOtpChallenges ?? []).map((item) => {
      if (item.challengeId !== challengeId) return item;
      updatedEntry = { ...item, attempts: item.attempts + 1 };
      return updatedEntry;
    });
    if (updatedEntry) {
      this.writeStore(store);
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
      store.emailOtpChallenges = [...fresh.slice(-199), updatedEntry];
      this.writeStore(store);
    }
    return updatedEntry;
  }

  consumeEmailOtpChallenge(
    challengeId: string,
    reason: OtpConsumedReason = 'used',
    fallback?: Omit<EmailOtpChallengeEntry, 'consumed' | 'consumedReason'>
  ): void {
    const store = this.readStore();
    let changed = false;
    store.emailOtpChallenges = (store.emailOtpChallenges ?? []).map((item) => {
      if (item.challengeId !== challengeId) return item;
      changed = true;
      return {
        ...item,
        consumed: true,
        consumedReason: item.consumedReason ?? reason,
      };
    });
    if (changed) {
      this.writeStore(store);
      return;
    }
    if (fallback) {
      const now = Date.now();
      const fresh = (store.emailOtpChallenges ?? []).filter(
        (item) =>
          now - item.expiresAt <= OTP_CHALLENGE_RETENTION_MS &&
          item.challengeId !== challengeId
      );
      store.emailOtpChallenges = [
        ...fresh.slice(-199),
        {
          ...fallback,
          email: fallback.email.trim().toLowerCase(),
          consumed: true,
          consumedReason: reason,
        },
      ];
      this.writeStore(store);
    }
  }

  getRadarPreferences(workspaceKey = DEFAULT_WORKSPACE_KEY): RadarPreferences {
    const raw = this.getWorkspace(this.readStore(), workspaceKey).radarPreferences;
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
    this.updateWorkspace(workspaceKey, (ws) => ({
      ...ws,
      radarPreferences: normalized,
    }));
    return normalized;
  }

  getRadarJobs(workspaceKey = DEFAULT_WORKSPACE_KEY): RadarJobRecord[] {
    return this.getWorkspace(this.readStore(), workspaceKey).radarJobs ?? [];
  }

  getRadarJobById(
    id: string,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): RadarJobRecord | undefined {
    return this.getRadarJobs(workspaceKey).find((j) => j.id === id);
  }

  private capRadarJobsPreservingApplied(jobs: RadarJobRecord[]): RadarJobRecord[] {
    const applied = jobs.filter((j) => j.bucket === 'applied');
    const nonApplied = jobs.filter((j) => j.bucket !== 'applied');
    const remainingSlots = Math.max(20, 120 - applied.length);
    return [...applied, ...nonApplied.slice(0, remainingSlots)];
  }

  saveRadarJobs(
    jobs: RadarJobRecord[],
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): RadarJobRecord[] {
    const capped = this.capRadarJobsPreservingApplied(jobs);
    this.updateWorkspace(workspaceKey, (ws) => ({
      ...ws,
      radarJobs: capped,
    }));
    return capped;
  }

  upsertRadarJob(
    job: RadarJobRecord,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): RadarJobRecord {
    this.updateWorkspace(workspaceKey, (ws) => {
      const current = ws.radarJobs ?? [];
      const next = this.capRadarJobsPreservingApplied([
        job,
        ...current.filter(
          (item) => item.id !== job.id && item.fingerprint !== job.fingerprint
        ),
      ]);
      return { ...ws, radarJobs: next };
    });
    return job;
  }

  getRadarQueue(workspaceKey = DEFAULT_WORKSPACE_KEY): RadarQueueItem[] {
    return this.getWorkspace(this.readStore(), workspaceKey).radarQueue ?? [];
  }

  saveRadarQueue(
    queue: RadarQueueItem[],
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): RadarQueueItem[] {
    const capped = queue.slice(0, 40);
    this.updateWorkspace(workspaceKey, (ws) => ({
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
    this.updateWorkspace(workspaceKey, (ws) => {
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
    this.updateWorkspace(workspaceKey, (ws) => {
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
    return (
      this.getWorkspace(this.readStore(), workspaceKey).radarNotifications ?? []
    );
  }

  saveRadarNotifications(
    notifications: RadarNotification[],
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): RadarNotification[] {
    const capped = notifications.slice(0, 60);
    this.updateWorkspace(workspaceKey, (ws) => ({
      ...ws,
      radarNotifications: capped,
    }));
    return capped;
  }

  getLastRadarScan(
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): RadarScanSummary | null {
    return (
      this.getWorkspace(this.readStore(), workspaceKey).lastRadarScan ?? null
    );
  }

  saveLastRadarScan(
    summary: RadarScanSummary,
    workspaceKey = DEFAULT_WORKSPACE_KEY
  ): RadarScanSummary {
    this.updateWorkspace(workspaceKey, (ws) => ({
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
    const updated = this.updateWorkspace(key, (ws) => ({
      ...ws,
      usageEvents: [...(ws.usageEvents ?? []), normalized].slice(-500),
    }));
    return this.summarizeUsage(key, updated.usageEvents ?? []);
  }

  getUsageSummary(workspaceKey = DEFAULT_WORKSPACE_KEY): UsageSummary {
    const key = sanitizeWorkspaceKey(workspaceKey);
    const ws = this.getWorkspace(this.readStore(), key);
    return this.summarizeUsage(key, ws.usageEvents ?? []);
  }

  private summarizeUsage(
    workspaceKey: string,
    events: UsageEvent[]
  ): UsageSummary {
    const countsByFeature: Partial<Record<EntitlementFeature, number>> = {};
    for (const ev of events) {
      countsByFeature[ev.feature] =
        (countsByFeature[ev.feature] ?? 0) + (ev.units ?? 1);
    }
    return {
      workspaceKey,
      totalEvents: events.length,
      countsByFeature,
      lastRecordedAt: events[events.length - 1]?.timestamp,
    };
  }
}
