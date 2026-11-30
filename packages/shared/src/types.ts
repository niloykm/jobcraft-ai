import type { EntitlementMode } from './entitlements';

export interface VerifiedProject {
  id: string;
  name: string;
  source: 'github' | 'resume' | 'merged';
  url?: string;
  description: string;
  highlights: string[];
  technologies: string[];
  stars?: number;
  language?: string;
  updatedAt?: string;
  readmeExcerpt?: string;
}

export interface VerifiedExperience {
  id: string;
  role: string;
  company: string;
  period: string;
  location?: string;
  bullets: string[];
}

export interface VerifiedEducation {
  id: string;
  degree: string;
  institution: string;
  period: string;
  details?: string;
}

export interface CandidateProfile {
  id: string;
  fullName: string;
  email?: string;
  phone?: string;
  location?: string;
  githubUsername?: string;
  githubUrl?: string;
  links: string[];
  summary: string;
  skills: string[];
  experiences: VerifiedExperience[];
  projects: VerifiedProject[];
  education: VerifiedEducation[];
  rawResumeText?: string;
  isDefaultMaster?: boolean;
  savedAsDefaultAt?: string;
  updatedAt: string;
}

export interface IngestProfileRequest {
  resumeText?: string;
  githubUsername?: string;
  repoUrls?: string[];
  fullName?: string;
  email?: string;
  setAsDefaultMaster?: boolean;
}

export interface IngestProfileResponse {
  profile: CandidateProfile;
  warnings: string[];
}

export type IntakePlatform = 'linkedin' | 'facebook' | 'web' | 'pasted';

export type UrlFetchStatus =
  | 'not_provided'
  | 'ok'
  | 'blocked'
  | 'login_wall'
  | 'thin_html'
  | 'timeout'
  | 'invalid_url';

export type WorkMode = 'remote' | 'hybrid' | 'onsite' | 'unspecified';

export type EmploymentType =
  | 'full_time'
  | 'contract'
  | 'part_time'
  | 'freelance'
  | 'internship'
  | 'unspecified';

export type SeniorityLevel =
  | 'junior'
  | 'mid'
  | 'senior'
  | 'lead'
  | 'unspecified';

export type RoleFamilyOption =
  | 'full_stack'
  | 'frontend'
  | 'backend'
  | 'ai_automation';

export type FitTier = 'strong' | 'good' | 'partial' | 'stretch';

export interface TransparentMatchBreakdown {
  fitTier: FitTier;
  fitLabel: string;
  whyItFits: string[];
  whatsMissing: string[];
  adjacentBridges: Array<{ skill: string; supportedBy: string[] }>;
  evidenceHighlights: Array<{
    label: string;
    source: 'experience' | 'project' | 'github';
    matchedSkills: string[];
    url?: string;
  }>;
  requiredYearsExperience?: number;
  verifiedYearsExperience?: number;
  experienceGapNote?: string;
}

export interface JobIntakeRequest {
  sourceUrl?: string;
  pastedText?: string;
  manualTitle?: string;
  manualCompany?: string;
}

export interface AtsMatchBreakdown {
  fitScore: number;
  atsReadinessScore: number;
  matchedSkills: string[];
  adjacentSkills: string[];
  missingRequiredSkills: string[];
  missingNiceToHaveSkills: string[];
  formattingNotes: string[];
}

export interface ParsedJobPost {
  id: string;
  createdAt: string;
  sourceUrl?: string;
  platform: IntakePlatform;
  urlStatus: UrlFetchStatus;
  urlNotice?: string;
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
  rawText: string;
  extractionMode: 'gemini' | 'deterministic';
  atsPreview?: AtsMatchBreakdown;
}

export interface PromptAnswer {
  prompt: string;
  answer: string;
  evidenceUsed?: GroundingEvidenceRef[];
  answeredAt?: string;
}

export interface BulletGroundingRef {
  id: string;
  section: 'Experience' | 'Projects';
  heading: string;
  bullet: string;
  sourceId: string;
  sourceType: 'resume_experience' | 'resume_project' | 'github_repo';
  sourceLabel: string;
  url?: string;
  matchedSkills: string[];
  prioritized?: boolean;
}

export interface AnswerPortalQuestionRequest {
  question: string;
  tone?: 'concise' | 'detailed';
  maxWords?: number;
  packet?: ApplicationPacket;
  profile?: CandidateProfile;
}

export interface AnswerPortalQuestionResponse {
  question: string;
  answer: string;
  evidenceUsed: GroundingEvidenceRef[];
  wordCount: number;
  answeredAt: string;
  mode: 'gemini' | 'grounded';
  packet?: ApplicationPacket;
}

export type AuthMethod = 'google' | 'email_otp';
export type AuthSessionMode = AuthMethod | 'unauthenticated';
export type AuthProviderMode = AuthSessionMode;
export type OtpDeliveryMode = 'smtp' | 'local_preview' | 'unconfigured';

export interface AuthSessionUser {
  id: string;
  provider: AuthMethod;
  email?: string;
  name: string;
  avatarUrl?: string;
  gmailConnected: boolean;
  gmailScope?: string;
  signedInAt: string;
}

export interface AuthSessionState {
  mode: AuthSessionMode;
  authenticated: boolean;
  oauthConfigured: boolean;
  emailOtpEnabled: boolean;
  smtpConfigured: boolean;
  otpDeliveryMode?: OtpDeliveryMode;
  gmailConnected: boolean;
  user: AuthSessionUser | null;
  redirectUri: string;
  missingEnvVars?: string[];
  invalidEnvVars?: string[];
  missingSmtpEnvVars?: string[];
  invalidSmtpEnvVars?: string[];
}

export interface SendEmailOtpRequest {
  email: string;
}

export interface SendEmailOtpResponse {
  sent: boolean;
  email: string;
  delivery: 'smtp' | 'local_fallback';
  expiresInSeconds: number;
  resendAfterSeconds: number;
  message: string;
  devCode?: string;
  missingSmtpEnvVars?: string[];
  invalidSmtpEnvVars?: string[];
}

export interface VerifyEmailOtpRequest {
  email: string;
  code: string;
  name?: string;
}

export interface VerifyEmailOtpResponse {
  authenticated: boolean;
  session: AuthSessionState;
}

export type PacketStatus =
  | 'draft_ready'
  | 'gmail_drafted'
  | 'applied'
  | 'follow_up_due'
  | 'interview';

export type GroundingSourceType =
  | 'resume_summary'
  | 'resume_experience'
  | 'resume_project'
  | 'github_repo'
  | 'resume_education'
  | 'verified_skills';

export interface GroundingEvidenceRef {
  sourceType: GroundingSourceType;
  label: string;
  detail?: string;
  url?: string;
}

export interface SectionGroundingProof {
  section:
    | 'Summary'
    | 'Experience'
    | 'Projects'
    | 'Technical Skills'
    | 'Education';
  claimSummary: string;
  sources: GroundingEvidenceRef[];
  verifiedCount: number;
}

export interface TailoringDiffSummary {
  prioritizedSkills: string[];
  prioritizedProjects: string[];
  excludedMissingSkills: string[];
  adjacentSkillsFramed: string[];
  summaryTailored: boolean;
  baseSummaryExcerpt?: string;
  tailoredSummaryExcerpt?: string;
  formattingFixesApplied: string[];
}

export interface InterviewTalkingPoint {
  topic: string;
  point: string;
  evidenceSource: string;
}

export interface InterviewQuestionItem {
  question: string;
  focusArea: string;
  suggestedApproach: string;
  supportingEvidence?: string;
}

export interface InterviewPrepKit {
  talkingPoints: InterviewTalkingPoint[];
  likelyQuestions: InterviewQuestionItem[];
  followUpAngles: string[];
}

export interface GenerateApplicationRequest {
  jobId?: string;
  job?: ParsedJobPost;
  profile?: CandidateProfile;
}

export interface UpdateApplicationRequest {
  applicationEmail?: string;
  tailoredMarkdown?: string;
  coverLetter?: string;
  shortPitch?: string;
  emailSubject?: string;
  emailBody?: string;
  status?: PacketStatus;
  followUpNotes?: string;
  followUpDate?: string;
  lastGmailDraftUrl?: string;
  lastGmailDraftedAt?: string;
  appliedAt?: string;
  promptChecklist?: PromptAnswer[];
  packet?: ApplicationPacket;
}

export interface ApplicationPacket {
  id: string;
  jobId: string;
  createdAt: string;
  updatedAt: string;
  jobTitle: string;
  company: string;
  location: string;
  workMode: WorkMode;
  employmentType?: EmploymentType;
  seniority?: SeniorityLevel;
  salary?: string;
  requiredYearsExperience?: number;
  sourceUrl?: string;
  applicationEmail?: string;
  applicationLink?: string;
  generationMode: 'gemini' | 'deterministic';
  modelUsed?: string;
  ats: AtsMatchBreakdown;
  tailoredSummary: string;
  tailoredMarkdown: string;
  tailoredPlainText: string;
  tailoredLatex: string;
  coverLetter: string;
  shortPitch: string;
  emailSubject: string;
  emailBody: string;
  promptChecklist: PromptAnswer[];
  groundingNotes: string[];
  status?: PacketStatus;
  statusUpdatedAt?: string;
  followUpNotes?: string;
  followUpDate?: string;
  lastGmailDraftUrl?: string;
  lastGmailDraftedAt?: string;
  groundingProof?: SectionGroundingProof[];
  bulletGrounding?: BulletGroundingRef[];
  diffSummary?: TailoringDiffSummary;
  interviewPrep?: InterviewPrepKit;
  radarJobId?: string;
  sourceLabel?: string;
  deliveryChannel?: 'gmail_draft' | 'portal';
  appliedAt?: string;
}

export interface CreateGmailDraftRequest {
  to?: string;
  subject: string;
  body: string;
  pdfBase64?: string;
  filename?: string;
  resumeMarkdown?: string;
}

export interface CreateGmailDraftResponse {
  draftId: string;
  messageId: string;
  gmailDraftUrl: string;
}

export interface GmailOAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiryDate?: number;
  scope?: string;
  accountEmail?: string;
  connectedAt: string;
}

export interface GmailConnectionStatus {
  oauthConfigured: boolean;
  connected: boolean;
  accountEmail?: string;
  scope?: string;
  connectedAt?: string;
  redirectUri: string;
  missingEnvVars?: string[];
  invalidEnvVars?: string[];
}

export interface GmailAuthUrlResponse {
  url: string;
  state: string;
}

export interface HealthResponse {
  status: 'ok';
  brandName?: string;
  entitlementMode?: EntitlementMode;
  geminiConfigured: boolean;
  extractionModel: string;
  generationModel: string;
  radarModel?: string;
  githubTokenConfigured: boolean;
  gmailConfigured: boolean;
  gmailOauthConfigured?: boolean;
  gmailConnected?: boolean;
  googleAuthConfigured?: boolean;
  emailOtpEnabled?: boolean;
  smtpConfigured?: boolean;
  otpDeliveryMode?: OtpDeliveryMode;
  sessionSecretConfigured?: boolean;
  missingGoogleEnvVars?: string[];
  invalidGoogleEnvVars?: string[];
  missingSmtpEnvVars?: string[];
  invalidSmtpEnvVars?: string[];
  timestamp: string;
}
