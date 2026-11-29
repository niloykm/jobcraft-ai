import { IsIn, IsObject, IsOptional, IsString } from 'class-validator';
import type {
  ApplicationPacket,
  PacketStatus,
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
  @IsIn(['draft_ready', 'gmail_drafted', 'applied', 'follow_up_due'])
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
  @IsObject()
  packet?: ApplicationPacket;
}
