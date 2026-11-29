import type { VerifyEmailOtpRequest } from '@jobcraft/shared';
import { IsEmail, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class VerifyEmailOtpDto implements VerifyEmailOtpRequest {
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  email!: string;

  @IsString()
  @Matches(/^\d{6}$/, {
    message: 'Enter the 6-digit numeric verification code.',
  })
  code!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;
}
