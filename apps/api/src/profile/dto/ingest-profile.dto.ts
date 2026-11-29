import { IsArray, IsBoolean, IsOptional, IsString } from 'class-validator';
import type { IngestProfileRequest } from '@jobcraft/shared';

export class IngestProfileDto implements IngestProfileRequest {
  @IsOptional()
  @IsString()
  resumeText?: string;

  @IsOptional()
  @IsString()
  githubUsername?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  repoUrls?: string[];

  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsBoolean()
  setAsDefaultMaster?: boolean;
}
