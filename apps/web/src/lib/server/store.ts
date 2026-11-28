import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import type {
  ApplicationPacket,
  CandidateProfile,
  GmailOAuthTokens,
  ParsedJobPost,
} from '@jobcraft/shared';

interface GmailOAuthStateEntry {
  state: string;
  returnTo: string;
  createdAt: number;
}

interface StoreData {
  profile: CandidateProfile | null;
  jobs: ParsedJobPost[];
  applications: ApplicationPacket[];
  gmailTokens?: GmailOAuthTokens | null;
  gmailOAuthStates?: GmailOAuthStateEntry[];
}

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

const STORE_PATH =
  process.env.STORE_FILE_PATH?.trim() || '/tmp/jobcraft-ats-store.json';

let memoryStore: StoreData = {
  profile: null,
  jobs: [],
  applications: [],
  gmailTokens: null,
  gmailOAuthStates: [],
};

function readStore(): StoreData {
  try {
    if (!existsSync(STORE_PATH)) return memoryStore;
    const raw = readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    memoryStore = {
      profile: parsed.profile ?? null,
      jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
      applications: Array.isArray(parsed.applications) ? parsed.applications : [],
      gmailTokens: parsed.gmailTokens ?? null,
      gmailOAuthStates: Array.isArray(parsed.gmailOAuthStates)
        ? parsed.gmailOAuthStates
        : [],
    };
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

export function getStoredProfile(): CandidateProfile | null {
  return readStore().profile;
}

export function saveStoredProfile(profile: CandidateProfile): CandidateProfile {
  const store = readStore();
  writeStore({ ...store, profile });
  return profile;
}

export function clearStoredProfile(): void {
  const store = readStore();
  writeStore({ ...store, profile: null });
}

export function getStoredJobs(): ParsedJobPost[] {
  return readStore().jobs;
}

export function getStoredJobById(id: string): ParsedJobPost | undefined {
  return readStore().jobs.find((j) => j.id === id);
}

export function saveStoredJob(job: ParsedJobPost): ParsedJobPost {
  const store = readStore();
  const jobs = [job, ...store.jobs.filter((item) => item.id !== job.id)].slice(0, 40);
  writeStore({ ...store, jobs });
  return job;
}

export function deleteStoredJob(id: string): boolean {
  const store = readStore();
  const next = store.jobs.filter((item) => item.id !== id);
  if (next.length === store.jobs.length) return false;
  writeStore({ ...store, jobs: next });
  return true;
}

export function getStoredApplications(): ApplicationPacket[] {
  return readStore().applications;
}

export function getStoredApplicationById(id: string): ApplicationPacket | undefined {
  return readStore().applications.find((a) => a.id === id);
}

export function saveStoredApplication(packet: ApplicationPacket): ApplicationPacket {
  const store = readStore();
  const applications = [
    packet,
    ...store.applications.filter((item) => item.id !== packet.id),
  ].slice(0, 50);
  writeStore({ ...store, applications });
  return packet;
}

export function deleteStoredApplication(id: string): boolean {
  const store = readStore();
  const next = store.applications.filter((item) => item.id !== id);
  if (next.length === store.applications.length) return false;
  writeStore({ ...store, applications: next });
  return true;
}

export function getStoredGmailTokens(): GmailOAuthTokens | null {
  return readStore().gmailTokens ?? null;
}

export function saveStoredGmailTokens(tokens: GmailOAuthTokens): GmailOAuthTokens {
  const store = readStore();
  writeStore({ ...store, gmailTokens: tokens });
  return tokens;
}

export function clearStoredGmailTokens(): void {
  const store = readStore();
  writeStore({ ...store, gmailTokens: null });
}

export function saveStoredGmailOAuthState(state: string, returnTo: string): void {
  const store = readStore();
  const now = Date.now();
  const fresh = (store.gmailOAuthStates ?? []).filter(
    (entry) => now - entry.createdAt <= OAUTH_STATE_TTL_MS && entry.state !== state
  );
  writeStore({
    ...store,
    gmailOAuthStates: [...fresh.slice(-19), { state, returnTo, createdAt: now }],
  });
}

export function consumeStoredGmailOAuthState(
  state: string
): { returnTo: string } | null {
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
  return match ? { returnTo: match.returnTo } : null;
}
