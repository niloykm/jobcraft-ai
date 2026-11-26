import { IsOptional, IsString } from 'class-validator';
import type { JobIntakeRequest } from '@jobcraft/shared';

export class JobIntakeDto implements JobIntakeRequest {
  @IsOptional()
  @IsString()
  sourceUrl?: string;

  @IsOptional()
  @IsString()
  pastedText?: string;

  @IsOptional()
  @IsString()
  manualTitle?: string;

  @IsOptional()
  @IsString()
  manualCompany?: string;
}
