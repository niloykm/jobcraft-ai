import { Controller, Get, Headers, Post, Query, Res } from '@nestjs/common';
import type { AuthSessionState, GmailAuthUrlResponse } from '@jobcraft/shared';
import type { Response } from 'express';
import { AuthService } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Get('session')
  getSession(
    @Headers() headers: Record<string, string | string[] | undefined>
  ): AuthSessionState {
    return this.authService.resolveSession(headers).auth;
  }

  @Get('google/url')
  getGoogleUrl(
    @Res({ passthrough: true }) res: Response,
    @Query('returnTo') returnTo?: string,
    @Query('includeGmail') includeGmail?: string
  ): GmailAuthUrlResponse {
    const result = this.authService.createAuthStart({
      returnTo,
      includeGmail: includeGmail !== 'false',
      flow: 'signin',
    });
    this.authService.applyCookies(res, result.cookies);
    return { url: result.url, state: result.state };
  }

  @Get('google/start')
  startGoogleSignIn(
    @Res() res: Response,
    @Query('returnTo') returnTo?: string,
    @Query('includeGmail') includeGmail?: string
  ): void {
    try {
      const result = this.authService.createAuthStart({
        returnTo,
        includeGmail: includeGmail !== 'false',
        flow: 'signin',
      });
      this.authService.applyCookies(res, result.cookies);
      res.redirect(result.url);
    } catch (error) {
      const reason =
        error instanceof Error
          ? error.message
          : 'Google OAuth is not configured.';
      res.redirect(
        this.authService.buildFrontendRedirectUrl(returnTo || '/', {
          auth: 'error',
          reason,
        })
      );
    }
  }

  @Get('google/callback')
  async googleCallback(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Res() res: Response,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') oauthError?: string
  ): Promise<void> {
    const { redirectUrl, cookies } = await this.authService.handleCallback({
      headers,
      code,
      state,
      oauthError,
      defaultFlow: 'signin',
    });
    this.authService.applyCookies(res, cookies);
    res.redirect(redirectUrl);
  }

  @Post('logout')
  async logout(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Res({ passthrough: true }) res: Response
  ): Promise<{ signedOut: boolean }> {
    const result = await this.authService.signOut(headers);
    this.authService.applyCookies(res, result.cookies);
    return { signedOut: result.signedOut };
  }
}
