import type { AnswerPortalQuestionRequest } from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import { answerApplicationPortalQuestion } from '@/lib/server/applications';
import { resolveRequestSession } from '@/lib/server/auth';
import { enforceEntitlement, recordEntitlementUsage } from '@/lib/server/entitlements';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await enforceEntitlement(req, 'portal_qa');
  if (denied) return denied;

  try {
    const { id } = await context.params;
    const { workspaceKey } = resolveRequestSession(req);
    const body = (await req.json().catch(() => null)) as Partial<AnswerPortalQuestionRequest> | null;
    if (!body || typeof body.question !== 'string' || body.question.trim().length < 3) {
      return NextResponse.json(
        { message: 'Enter a screening question between 3 and 1000 characters.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const result = await answerApplicationPortalQuestion(
      id,
      body as AnswerPortalQuestionRequest,
      workspaceKey
    );
    await recordEntitlementUsage(req, 'portal_qa', { packetId: id });
    return NextResponse.json(result, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error
            ? error.message
            : 'Unable to answer screening question right now.',
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
