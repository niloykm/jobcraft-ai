import { Body, Controller, Get, Headers, Post, Query, Res } from '@nestjs/common';
import type {
  AuthSessionState,
  GmailAuthUrlResponse,
  SendEmailOtpResponse,
  VerifyEmailOtpResponse,
} from '@jobcraft/shared';
import type { Response } from 'express';
import { AuthService, OtpAuthException } from './auth.service';
import { SendEmailOtpDto } from './dto/send-email-otp.dto';
import { VerifyEmailOtpDto } from './dto/verify-email-otp.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Get('session')
  getSession(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Res({ passthrough: true }) res: Response
  ): AuthSessionState {
    res.setHeader('Cache-Control', 'no-store');
    return this.authService.resolveSession(headers).auth;
  }

  @Get('google/url')
  getGoogleUrl(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Res({ passthrough: true }) res: Response,
    @Query('returnTo') returnTo?: string,
    @Query('includeGmail') includeGmail?: string
  ): GmailAuthUrlResponse {
    res.setHeader('Cache-Control', 'no-store');
    const result = this.authService.createAuthStart({
      returnTo,
      includeGmail: includeGmail !== 'false',
      flow: 'signin',
      headers,
    });
    this.authService.applyCookies(res, result.cookies, headers);
    return { url: result.url, state: result.state };
  }

  @Get('google/start')
  startGoogleSignIn(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Res() res: Response,
    @Query('returnTo') returnTo?: string,
    @Query('includeGmail') includeGmail?: string
  ): void {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const result = this.authService.createAuthStart({
        returnTo,
        includeGmail: includeGmail !== 'false',
        flow: 'signin',
        headers,
      });
      this.authService.applyCookies(res, result.cookies, headers);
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
    res.setHeader('Cache-Control', 'no-store');
    const { redirectUrl, cookies } = await this.authService.handleCallback({
      headers,
      code,
      state,
      oauthError,
      defaultFlow: 'signin',
    });
    this.authService.applyCookies(res, cookies, headers);
    res.redirect(redirectUrl);
  }

  @Post('otp/send')
  async sendEmailOtp(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() body: SendEmailOtpDto,
    @Res({ passthrough: true }) res: Response
  ): Promise<SendEmailOtpResponse> {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const result = await this.authService.sendEmailOtp(headers, body.email);
      this.authService.applyCookies(res, result.cookies, headers);
      return result.response;
    } catch (error) {
      if (error instanceof OtpAuthException) {
        if (error.retryAfterSeconds) {
          res.setHeader('Retry-After', String(error.retryAfterSeconds));
        }
        if (error.cookies?.length) {
          this.authService.applyCookies(res, error.cookies, headers);
        }
      }
      throw error;
    }
  }

  @Post('otp/verify')
  async verifyEmailOtp(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Body() body: VerifyEmailOtpDto,
    @Res({ passthrough: true }) res: Response
  ): Promise<VerifyEmailOtpResponse> {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const result = await this.authService.verifyEmailOtp(headers, body);
      this.authService.applyCookies(res, result.cookies, headers);
      return result.response;
    } catch (error) {
      if (error instanceof OtpAuthException && error.cookies?.length) {
        this.authService.applyCookies(res, error.cookies, headers);
      }
      throw error;
    }
  }

  @Post('logout')
  async logout(
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Res({ passthrough: true }) res: Response
  ): Promise<{ signedOut: boolean }> {
    res.setHeader('Cache-Control', 'no-store');
    const result = await this.authService.signOut(headers);
    this.authService.applyCookies(res, result.cookies, headers);
    return { signedOut: result.signedOut };
  }
}
