import type { SendEmailOtpRequest } from '@jobcraft/shared';
import { IsEmail, MaxLength } from 'class-validator';

export class SendEmailOtpDto implements SendEmailOtpRequest {
  @IsEmail({}, { message: 'Enter a valid email address.' })
  @MaxLength(254)
  email!: string;
}
