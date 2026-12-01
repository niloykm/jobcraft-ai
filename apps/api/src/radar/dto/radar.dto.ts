import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
} from 'class-validator';
import type {
  CandidateProfile,
  RadarActionStatus,
  RadarDecisionBucket,
  RadarEmploymentTypeOption,
  RadarFeedId,
  RadarFilterPreset,
  RadarFollowUpStatus,
  RadarJobRecord,
  RadarNotification,
  RadarPreferences,
  RadarQueueItem,
  RadarRoleFamilyOption,
  RadarScanRequest,
  RadarSeniorityOption,
  RadarWorkModeOption,
  UpdateRadarJobRequest,
} from '@jobcraft/shared';

export class UpdateRadarPreferencesDto implements Partial<RadarPreferences> {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  targetKeywords?: string[];

  @IsOptional()
  @IsNumber()
  minEligibilityThreshold?: number;

  @IsOptional()
  @IsArray()
  @IsIn(['remote', 'hybrid', 'onsite'], { each: true })
  workModes?: RadarWorkModeOption[];

  @IsOptional()
  @IsArray()
  @IsIn(['full_time', 'contract', 'part_time', 'freelance', 'internship'], {
    each: true,
  })
  employmentTypes?: RadarEmploymentTypeOption[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  locations?: string[];

  @IsOptional()
  @IsArray()
  @IsIn(['full_stack', 'frontend', 'backend', 'ai_automation'], {
    each: true,
  })
  roleFamilies?: RadarRoleFamilyOption[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  techStacks?: string[];

  @IsOptional()
  @IsArray()
  @IsIn(['junior', 'mid', 'senior', 'lead'], { each: true })
  seniorityLevels?: RadarSeniorityOption[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  excludedKeywords?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  excludedCompanies?: string[];

  @IsOptional()
  @IsNumber()
  minSalaryUsd?: number | null;

  @IsOptional()
  @IsNumber()
  postedWithinDays?: number | null;

  @IsOptional()
  @IsBoolean()
  remoteBangladeshOnly?: boolean;

  @IsOptional()
  @IsArray()
  savedPresets?: RadarFilterPreset[];

  @IsOptional()
  @IsNumber()
  maxAutoDraftsPerScan?: number;

  @IsOptional()
  @IsBoolean()
  autoGenerateKits?: boolean;

  @IsOptional()
  @IsBoolean()
  autoDraftGmail?: boolean;

  @IsOptional()
  @IsBoolean()
  scheduledScanEnabled?: boolean;

  @IsOptional()
  @IsNumber()
  scheduledScanIntervalMinutes?: number;

  @IsOptional()
  @IsArray()
  @IsIn(
    [
      'google_jobs',
      'linkedin_jobs',
      'remotive',
      'arbeitnow',
      'himalayas',
      'greenhouse',
      'lever',
      'ashby',
      'queued',
    ],
    { each: true }
  )
  enabledSources?: RadarFeedId[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  greenhouseBoards?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  leverBoards?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  ashbyBoards?: string[];

  @IsOptional()
  @IsString()
  updatedAt?: string;
}

export class EnqueueRadarItemDto {
  @IsOptional()
  @IsIn(['jd', 'url'])
  kind?: 'jd' | 'url';

  @IsOptional()
  @IsString()
  label?: string;

  @IsOptional()
  @IsString()
  sourceUrl?: string;

  @IsOptional()
  @IsString()
  pastedText?: string;
}

export class RadarScanDto implements RadarScanRequest {
  @IsOptional()
  @IsObject()
  profile?: CandidateProfile;

  @IsOptional()
  @IsObject()
  preferences?: Partial<RadarPreferences>;

  @IsOptional()
  @IsArray()
  queue?: RadarQueueItem[];

  @IsOptional()
  @IsArray()
  existingJobs?: RadarJobRecord[];

  @IsOptional()
  @IsBoolean()
  includeSavedIntakeJobs?: boolean;

  @IsOptional()
  @IsArray()
  @IsIn(
    [
      'google_jobs',
      'linkedin_jobs',
      'remotive',
      'arbeitnow',
      'himalayas',
      'greenhouse',
      'lever',
      'ashby',
      'queued',
    ],
    { each: true }
  )
  sourcesOverride?: RadarFeedId[];
}

export class UpdateRadarJobDto implements UpdateRadarJobRequest {
  @IsOptional()
  @IsIn(['applied', 'eligible', 'filtered'])
  bucket?: RadarDecisionBucket;

  @IsOptional()
  @IsIn([
    'new_match',
    'gmail_draft_ready',
    'portal_action_ready',
    'applied',
    'filtered_out',
  ])
  actionStatus?: RadarActionStatus;

  @IsOptional()
  @IsBoolean()
  saved?: boolean;

  @IsOptional()
  @IsIn(['none', 'scheduled', 'follow_up_due', 'interviewing', 'closed'])
  followUpStatus?: RadarFollowUpStatus;

  @IsOptional()
  @IsString()
  followUpDate?: string;

  @IsOptional()
  @IsString()
  followUpNotes?: string;

  @IsOptional()
  @IsString()
  appliedAt?: string;

  @IsOptional()
  @IsObject()
  job?: RadarJobRecord;
}

export class GenerateRadarJobKitDto {
  @IsOptional()
  @IsObject()
  job?: RadarJobRecord;

  @IsOptional()
  @IsObject()
  profile?: CandidateProfile;

  @IsOptional()
  @IsBoolean()
  createGmailDraft?: boolean;
}

export class MarkRadarNotificationsDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  ids?: string[];
}

export class CreateRadarDigestDto {
  @IsOptional()
  @IsArray()
  jobs?: RadarJobRecord[];

  @IsOptional()
  @IsArray()
  notifications?: RadarNotification[];

  @IsOptional()
  @IsObject()
  profile?: CandidateProfile;
}
