import { IsOptional, IsString } from 'class-validator';
import type { UpdateApplicationRequest } from '@jobcraft/shared';

export class UpdateApplicationDto implements UpdateApplicationRequest {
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
}
