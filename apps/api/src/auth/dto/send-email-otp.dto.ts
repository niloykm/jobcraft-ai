import type { SendEmailOtpRequest } from '@jobcraft/shared';
import { Transform } from 'class-transformer';
import { IsEmail, MaxLength } from 'class-validator';

export class SendEmailOtpDto implements SendEmailOtpRequest {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  email!: string;
}
