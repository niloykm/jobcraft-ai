import { IsObject, IsOptional, IsString } from 'class-validator';
import type {
  CandidateProfile,
  GenerateApplicationRequest,
  ParsedJobPost,
} from '@jobcraft/shared';

export class GenerateApplicationDto implements GenerateApplicationRequest {
  @IsOptional()
  @IsString()
  jobId?: string;

  @IsOptional()
  @IsObject()
  job?: ParsedJobPost;

  @IsOptional()
  @IsObject()
  profile?: CandidateProfile;
}
