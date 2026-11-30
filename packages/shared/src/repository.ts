import type { UsageEvent, UsageSummary } from './entitlements';
import type {
  RadarJobRecord,
  RadarNotification,
  RadarPreferences,
  RadarQueueItem,
  RadarScanSummary,
} from './radar';
import type {
  ApplicationPacket,
  CandidateProfile,
  GmailOAuthTokens,
  ParsedJobPost,
} from './types';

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

/**
 * Storage adapter contract for JobCraft ATS workspaces (scoped by `workspaceKey` / user / tenant).
 * Ships with JSON-file persistence by default and maps 1:1 to a PostgreSQL + Prisma repository
 * (see `prisma/schema.example.prisma`) via `registerWorkspaceRepository()`.
 */
export interface WorkspaceRepository {
  getProfile(workspaceKey: string): CandidateProfile | null;
  saveProfile(profile: CandidateProfile, workspaceKey: string): CandidateProfile;
  clearProfile(workspaceKey: string): void;

  getJobs(workspaceKey: string): ParsedJobPost[];
  getJobById(id: string, workspaceKey: string): ParsedJobPost | undefined;
  saveJob(job: ParsedJobPost, workspaceKey: string): ParsedJobPost;
  deleteJob(id: string, workspaceKey: string): boolean;

  getApplications(workspaceKey: string): ApplicationPacket[];
  getApplicationById(
    id: string,
    workspaceKey: string
  ): ApplicationPacket | undefined;
  saveApplication(
    packet: ApplicationPacket,
    workspaceKey: string
  ): ApplicationPacket;
  deleteApplication(id: string, workspaceKey: string): boolean;

  getGmailTokens(workspaceKey: string): GmailOAuthTokens | null;
  saveGmailTokens(
    tokens: GmailOAuthTokens,
    workspaceKey: string
  ): GmailOAuthTokens;
  clearGmailTokens(workspaceKey: string): void;

  saveGmailOAuthState(
    state: string,
    returnTo: string,
    flow?: 'signin' | 'gmail',
    includeGmail?: boolean
  ): void;
  recordConsumedGmailOAuthState(
    state: string,
    returnTo: string,
    flow?: 'signin' | 'gmail',
    includeGmail?: boolean
  ): void;
  consumeGmailOAuthState(state: string): ConsumedOAuthStateResult;

  getEmailOtpRateTimestamps(email: string, windowMs: number): number[];
  recordEmailOtpSend(email: string, now: number, windowMs: number): void;
  saveEmailOtpChallenge(entry: EmailOtpChallengeEntry): void;
  getEmailOtpChallenge(
    email: string,
    challengeId?: string
  ): EmailOtpChallengeEntry | null;
  incrementEmailOtpAttempts(
    challengeId: string,
    fallback?: Omit<EmailOtpChallengeEntry, 'consumed' | 'consumedReason'>
  ): EmailOtpChallengeEntry | null;
  consumeEmailOtpChallenge(
    challengeId: string,
    reason?: OtpConsumedReason,
    fallback?: Omit<EmailOtpChallengeEntry, 'consumed' | 'consumedReason'>
  ): void;

  getRadarPreferences(workspaceKey: string): RadarPreferences;
  saveRadarPreferences(
    prefs: Partial<RadarPreferences>,
    workspaceKey: string
  ): RadarPreferences;
  getRadarJobs(workspaceKey: string): RadarJobRecord[];
  getRadarJobById(id: string, workspaceKey: string): RadarJobRecord | undefined;
  saveRadarJobs(
    jobs: RadarJobRecord[],
    workspaceKey: string
  ): RadarJobRecord[];
  upsertRadarJob(
    job: RadarJobRecord,
    workspaceKey: string
  ): RadarJobRecord;
  getRadarQueue(workspaceKey: string): RadarQueueItem[];
  saveRadarQueue(
    queue: RadarQueueItem[],
    workspaceKey: string
  ): RadarQueueItem[];
  addRadarQueueItem(
    item: RadarQueueItem,
    workspaceKey: string
  ): RadarQueueItem[];
  deleteRadarQueueItem(id: string, workspaceKey: string): boolean;
  getRadarNotifications(workspaceKey: string): RadarNotification[];
  saveRadarNotifications(
    notifications: RadarNotification[],
    workspaceKey: string
  ): RadarNotification[];
  getLastRadarScan(workspaceKey: string): RadarScanSummary | null;
  saveLastRadarScan(
    summary: RadarScanSummary,
    workspaceKey: string
  ): RadarScanSummary;

  recordUsage(workspaceKey: string, event: UsageEvent): UsageSummary;
  getUsageSummary(workspaceKey: string): UsageSummary;
}
