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
import { AuthService } from '../auth/auth.service';
import { assertApiEntitlement } from '../common/entitlements';
import { CreateGmailDraftDto } from './dto/create-gmail-draft.dto';
import { GmailService } from './gmail.service';

@Controller('gmail')
export class GmailController {
  constructor(
    private readonly gmailService: GmailService,
    private readonly authService: AuthService
  ) {}

  @Get('status')
  getStatus(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Res({ passthrough: true }) res: Response
  ): GmailConnectionStatus {
    res.setHeader('Cache-Control', 'no-store');
    return this.gmailService.getStatus(headers);
  }

  @Get('auth-url')
  getAuthUrl(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Res({ passthrough: true }) res: Response,
    @Query('returnTo') returnTo?: string
  ): GmailAuthUrlResponse {
    res.setHeader('Cache-Control', 'no-store');
    const result = this.gmailService.createAuthUrl(returnTo, headers);
    this.authService.applyCookies(res, result.cookies, headers);
    return { url: result.url, state: result.state };
  }

  @Get('connect')
  connect(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Res() res: Response,
    @Query('returnTo') returnTo?: string
  ): void {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const result = this.gmailService.createAuthUrl(returnTo, headers);
      this.authService.applyCookies(res, result.cookies, headers);
      res.redirect(result.url);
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
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Res() res: Response,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') oauthError?: string
  ): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    const { redirectUrl, cookies } = await this.gmailService.handleCallback(
      headers,
      code,
      state,
      oauthError
    );
    this.authService.applyCookies(res, cookies, headers);
    res.redirect(redirectUrl);
  }

  @Post('draft')
  async createDraft(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() dto: CreateGmailDraftDto,
    @Res({ passthrough: true }) res: Response
  ): Promise<CreateGmailDraftResponse> {
    res.setHeader('Cache-Control', 'no-store');
    await assertApiEntitlement(headers, 'gmail_draft');
    const result = await this.gmailService.createDraft(dto, headers);
    this.authService.applyCookies(res, result.cookies, headers);
    return {
      draftId: result.draftId,
      messageId: result.messageId,
      gmailDraftUrl: result.gmailDraftUrl,
    };
  }

  @Post('disconnect')
  async disconnect(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Res({ passthrough: true }) res: Response
  ): Promise<{ disconnected: boolean }> {
    res.setHeader('Cache-Control', 'no-store');
    const result = await this.gmailService.disconnect(headers);
    this.authService.applyCookies(res, result.cookies, headers);
    return { disconnected: result.disconnected };
  }
}
