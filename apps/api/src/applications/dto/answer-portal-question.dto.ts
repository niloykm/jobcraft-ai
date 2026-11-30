import type {
  AnswerPortalQuestionRequest,
  ApplicationPacket,
  CandidateProfile,
} from '@jobcraft/shared';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class AnswerPortalQuestionDto implements AnswerPortalQuestionRequest {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(3, {
    message: 'Enter a screening question with at least 3 characters.',
  })
  @MaxLength(1000)
  question!: string;

  @IsOptional()
  @IsIn(['concise', 'detailed'])
  tone?: 'concise' | 'detailed';

  @IsOptional()
  @IsInt()
  @Min(30)
  @Max(500)
  maxWords?: number;

  @IsOptional()
  @IsObject()
  packet?: ApplicationPacket;

  @IsOptional()
  @IsObject()
  profile?: CandidateProfile;
}
