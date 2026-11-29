import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname } from 'path';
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

const STORE_PATH =
  process.env.STORE_FILE_PATH?.trim() || '/tmp/jobcraft-ats-store.json';

function emptyWorkspace(): WorkspaceData {
  return {
    profile: null,
    jobs: [],
    applications: [],
    gmailTokens: null,
  };
}

let memoryStore: StoreData = {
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

function normalizeStore(parsed: Partial<StoreData>): StoreData {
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

  // Migrate legacy top-level single-user data into default workspace if not already present
  if (!workspaces[DEFAULT_WORKSPACE_KEY]) {
    workspaces[DEFAULT_WORKSPACE_KEY] = {
      profile: parsed.profile ?? null,
      jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
      applications: Array.isArray(parsed.applications) ? parsed.applications : [],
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

function readStore(): StoreData {
  try {
    if (!existsSync(STORE_PATH)) return memoryStore;
    const raw = readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    memoryStore = normalizeStore(parsed);
    return memoryStore;
  } catch {
    return memoryStore;
  }
}

function writeStore(next: StoreData): void {
  memoryStore = next;
  try {
    const dir = dirname(STORE_PATH);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(STORE_PATH, JSON.stringify(next, null, 2), 'utf8');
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
    ].slice(0, 50),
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
      ...fresh.slice(-19),
      { state, returnTo, flow, includeGmail, createdAt: now },
    ],
  });
}

export function consumeStoredGmailOAuthState(state: string): {
  returnTo: string;
  flow: 'signin' | 'gmail';
  includeGmail: boolean;
} | null {
  const store = readStore();
  const now = Date.now();
  const entries = store.gmailOAuthStates ?? [];
  const match = entries.find(
    (entry) => entry.state === state && now - entry.createdAt <= OAUTH_STATE_TTL_MS
  );
  const remaining = entries.filter(
    (entry) => entry.state !== state && now - entry.createdAt <= OAUTH_STATE_TTL_MS
  );
  writeStore({ ...store, gmailOAuthStates: remaining });
  return match
    ? {
        returnTo: match.returnTo,
        flow: match.flow ?? 'gmail',
        includeGmail: match.includeGmail ?? true,
      }
    : null;
}
