import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { Injectable } from '@nestjs/common';
import type {
  ApplicationPacket,
  CandidateProfile,
  GmailOAuthTokens,
  ParsedJobPost,
} from '@jobcraft/shared';

export const DEFAULT_WORKSPACE_KEY = 'demo';

interface GmailOAuthStateEntry {
  state: string;
  returnTo: string;
  flow?: 'signin' | 'gmail';
  includeGmail?: boolean;
  createdAt: number;
}

interface WorkspaceData {
  profile: CandidateProfile | null;
  jobs: ParsedJobPost[];
  applications: ApplicationPacket[];
  gmailTokens?: GmailOAuthTokens | null;
}

interface StoreData {
  workspaces?: Record<string, WorkspaceData>;
  profile?: CandidateProfile | null;
  jobs?: ParsedJobPost[];
  applications?: ApplicationPacket[];
  gmailTokens?: GmailOAuthTokens | null;
  gmailOAuthStates?: GmailOAuthStateEntry[];
}

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

function emptyWorkspace(): WorkspaceData {
  return {
    profile: null,
    jobs: [],
    applications: [],
    gmailTokens: null,
  };
}

const DEFAULT_STORE: StoreData = {
  workspaces: {
    [DEFAULT_WORKSPACE_KEY]: emptyWorkspace(),
  },
  gmailOAuthStates: [],
};

function sanitizeWorkspaceKey(raw?: string): string {
  const cleaned = raw?.trim();
  if (!cleaned) return DEFAULT_WORKSPACE_KEY;
  return cleaned.slice(0, 128);
}

@Injectable()
export class StorageService {
  private readonly storePath: string;

  constructor() {
    this.storePath = resolve(__dirname, '..', '..', 'data', 'store.json');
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
        workspaces[key] = {
          profile: ws.profile ?? null,
          jobs: Array.isArray(ws.jobs) ? ws.jobs : [],
          applications: Array.isArray(ws.applications) ? ws.applications : [],
          gmailTokens: ws.gmailTokens ?? null,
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
      };
    }

    return {
      workspaces,
      gmailOAuthStates: Array.isArray(parsed.gmailOAuthStates)
        ? parsed.gmailOAuthStates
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
      ].slice(0, 50),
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
      ...fresh.slice(-19),
      { state, returnTo, flow, includeGmail, createdAt: now },
    ];
    this.writeStore(store);
  }

  consumeGmailOAuthState(state: string): {
    returnTo: string;
    flow: 'signin' | 'gmail';
    includeGmail: boolean;
  } | null {
    const store = this.readStore();
    const now = Date.now();
    const entries = store.gmailOAuthStates ?? [];
    const match = entries.find(
      (entry) => entry.state === state && now - entry.createdAt <= OAUTH_STATE_TTL_MS
    );
    store.gmailOAuthStates = entries.filter(
      (entry) => entry.state !== state && now - entry.createdAt <= OAUTH_STATE_TTL_MS
    );
    this.writeStore(store);
    return match
      ? {
          returnTo: match.returnTo,
          flow: match.flow ?? 'gmail',
          includeGmail: match.includeGmail ?? true,
        }
      : null;
  }
}
