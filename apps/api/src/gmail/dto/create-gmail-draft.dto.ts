import { IsOptional, IsString, MinLength } from 'class-validator';
import type { CreateGmailDraftRequest } from '@jobcraft/shared';

export class CreateGmailDraftDto implements CreateGmailDraftRequest {
  @IsOptional()
  @IsString()
  to?: string;

  @IsString()
  @MinLength(1)
  subject!: string;

  @IsString()
  @MinLength(1)
  body!: string;

  @IsOptional()
  @IsString()
  pdfBase64?: string;

  @IsOptional()
  @IsString()
  filename?: string;

  @IsOptional()
  @IsString()
  resumeMarkdown?: string;
}
