import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type {
  CreateGmailDraftResponse,
  GmailAuthUrlResponse,
  GmailConnectionStatus,
} from '@jobcraft/shared';
import type { Response } from 'express';
import { assertApiEntitlement } from '../common/entitlements';
import { CreateGmailDraftDto } from './dto/create-gmail-draft.dto';
import { GmailService } from './gmail.service';

@Controller('gmail')
export class GmailController {
  constructor(private readonly gmailService: GmailService) {}

  @Get('status')
  getStatus(): GmailConnectionStatus {
    return this.gmailService.getStatus();
  }

  @Get('auth-url')
  getAuthUrl(@Query('returnTo') returnTo?: string): GmailAuthUrlResponse {
    return this.gmailService.createAuthUrl(returnTo);
  }

  @Get('connect')
  connect(
    @Res() res: Response,
    @Query('returnTo') returnTo?: string
  ): void {
    try {
      const { url } = this.gmailService.createAuthUrl(returnTo);
      res.redirect(url);
    } catch (error) {
      const reason =
        error instanceof Error
          ? error.message
          : 'Google OAuth is not configured.';
      res.redirect(
        this.gmailService.buildFrontendRedirectUrl(returnTo || '/packets', {
          gmail: 'error',
          reason,
        })
      );
    }
  }

  @Get('callback')
  async callback(
    @Res() res: Response,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') oauthError?: string
  ): Promise<void> {
    const { redirectUrl } = await this.gmailService.handleCallback(
      code,
      state,
      oauthError
    );
    res.redirect(redirectUrl);
  }

  @Post('draft')
  async createDraft(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() dto: CreateGmailDraftDto
  ): Promise<CreateGmailDraftResponse> {
    await assertApiEntitlement(headers, 'gmail_draft');
    return this.gmailService.createDraft(dto);
  }

  @Post('disconnect')
  async disconnect(): Promise<{ disconnected: boolean }> {
    return this.gmailService.disconnect();
  }
}
