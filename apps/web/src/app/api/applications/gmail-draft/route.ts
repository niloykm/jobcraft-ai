import type { CreateGmailDraftRequest } from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import { enforceEntitlement } from '@/lib/server/entitlements';
import {
  createGmailDraftServer,
  getRequestOrigin,
  GmailApiError,
} from '@/lib/server/gmail';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const denied = await enforceEntitlement(req, 'gmail_draft');
  if (denied) return denied;

  try {
    const dto = (await req.json()) as CreateGmailDraftRequest;
    const result = await createGmailDraftServer(dto, getRequestOrigin(req));
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof GmailApiError) {
      return NextResponse.json(
        { message: error.message, code: error.code },
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      {
        message:
          error instanceof Error ? error.message : 'Unable to create Gmail draft.',
      },
      { status: 400 }
    );
  }
}
