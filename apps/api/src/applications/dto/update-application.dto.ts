import { IsArray, IsIn, IsObject, IsOptional, IsString } from 'class-validator';
import type {
  ApplicationPacket,
  PacketStatus,
  PromptAnswer,
  UpdateApplicationRequest,
} from '@jobcraft/shared';

export class UpdateApplicationDto implements UpdateApplicationRequest {
  @IsOptional()
  @IsString()
  applicationEmail?: string;

  @IsOptional()
  @IsString()
  tailoredMarkdown?: string;

  @IsOptional()
  @IsString()
  coverLetter?: string;

  @IsOptional()
  @IsString()
  shortPitch?: string;

  @IsOptional()
  @IsString()
  emailSubject?: string;

  @IsOptional()
  @IsString()
  emailBody?: string;

  @IsOptional()
  @IsIn(['draft_ready', 'gmail_drafted', 'applied', 'follow_up_due', 'interview'])
  status?: PacketStatus;

  @IsOptional()
  @IsString()
  followUpNotes?: string;

  @IsOptional()
  @IsString()
  followUpDate?: string;

  @IsOptional()
  @IsString()
  lastGmailDraftUrl?: string;

  @IsOptional()
  @IsString()
  lastGmailDraftedAt?: string;

  @IsOptional()
  @IsString()
  appliedAt?: string;

  @IsOptional()
  @IsArray()
  promptChecklist?: PromptAnswer[];

  @IsOptional()
  @IsObject()
  packet?: ApplicationPacket;
}
