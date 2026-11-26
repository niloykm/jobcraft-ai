import { IsOptional, IsString, MinLength } from 'class-validator';
import type { CreateGmailDraftRequest } from '@jobcraft/shared';

export class CreateGmailDraftDto implements CreateGmailDraftRequest {
  @IsString()
  @MinLength(3)
  to!: string;

  @IsString()
  @MinLength(1)
  subject!: string;

  @IsString()
  @MinLength(1)
  body!: string;

  @IsOptional()
  @IsString()
  resumeMarkdown?: string;

  @IsOptional()
  @IsString()
  filename?: string;
}
