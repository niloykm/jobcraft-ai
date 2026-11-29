import type { VerifyEmailOtpRequest } from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import {
  applyCookieMutations,
  getRequestOrigin,
  GmailApiError,
  verifyEmailOtpChallenge,
} from '@/lib/server/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const origin = getRequestOrigin(req);
  const body = (await req.json().catch(() => null)) as Partial<VerifyEmailOtpRequest> | null;

  if (!body || typeof body.email !== 'string' || typeof body.code !== 'string') {
    return NextResponse.json(
      {
        message: 'Email address and 6-digit verification code are required.',
        code: 'OTP_INVALID_FORMAT',
      },
      { status: 400 }
    );
  }

  try {
    const result = await verifyEmailOtpChallenge(req, {
      email: body.email,
      code: body.code,
      name: typeof body.name === 'string' ? body.name : undefined,
    });
    const res = NextResponse.json(result.response);
    applyCookieMutations(res, origin, result.cookies);
    return res;
  } catch (error) {
    if (error instanceof GmailApiError) {
      const res = NextResponse.json(
        {
          message: error.message,
          code: error.code,
          retryAfterSeconds: error.retryAfterSeconds,
        },
        { status: error.statusCode }
      );
      if (error.cookies?.length) {
        applyCookieMutations(res, origin, error.cookies);
      }
      return res;
    }

    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Unable to verify verification code.',
      },
      { status: 500 }
    );
  }
}
