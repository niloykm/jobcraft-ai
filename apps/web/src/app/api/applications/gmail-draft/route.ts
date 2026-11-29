import type { CreateGmailDraftRequest } from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import { applyCookieMutations, getRequestOrigin } from '@/lib/server/auth';
import { enforceEntitlement } from '@/lib/server/entitlements';
import { createGmailDraftServer, GmailApiError } from '@/lib/server/gmail';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const denied = await enforceEntitlement(req, 'gmail_draft');
  if (denied) return denied;

  const origin = getRequestOrigin(req);
  try {
    const dto = (await req.json()) as CreateGmailDraftRequest;
    const { cookies, ...result } = await createGmailDraftServer(dto, req);
    const res = NextResponse.json(result, {
      headers: { 'Cache-Control': 'no-store' },
    });
    applyCookieMutations(res, origin, cookies);
    return res;
  } catch (error) {
    if (error instanceof GmailApiError) {
      return NextResponse.json(
        { message: error.message, code: error.code },
        { status: error.statusCode, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    return NextResponse.json(
      {
        message:
          error instanceof Error ? error.message : 'Unable to create Gmail draft.',
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
