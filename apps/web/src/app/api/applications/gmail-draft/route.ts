import { randomUUID } from 'crypto';
import {
  resolveBrandConfig,
  type CreateGmailDraftRequest,
  type CreateGmailDraftResponse,
} from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import { buildAtsResumePdfBytes } from '@/lib/pdf';
import { enforceEntitlement } from '@/lib/server/entitlements';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const denied = await enforceEntitlement(req, 'gmail_draft');
  if (denied) return denied;

  try {
    const dto = (await req.json()) as CreateGmailDraftRequest;
    const clientId = process.env.GMAIL_CLIENT_ID?.trim();
    const clientSecret = process.env.GMAIL_CLIENT_SECRET?.trim();
    const refreshToken = process.env.GMAIL_REFRESH_TOKEN?.trim();

    if (!clientId || !clientSecret || !refreshToken) {
      return NextResponse.json(
        {
          message:
            'Gmail OAuth credentials are not configured. Use "Open in Gmail" directly to compose in your browser, or set GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, and GMAIL_REFRESH_TOKEN.',
        },
        { status: 400 }
      );
    }

    if (!dto.to?.trim() || !dto.subject?.trim() || !dto.body?.trim()) {
      return NextResponse.json(
        { message: 'Recipient email, subject, and body are required.' },
        { status: 400 }
      );
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    });

    if (!tokenRes.ok) {
      return NextResponse.json(
        { message: `Unable to refresh Gmail OAuth token (HTTP ${tokenRes.status}).` },
        { status: 400 }
      );
    }

    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      return NextResponse.json(
        { message: 'Gmail OAuth token response omitted access_token.' },
        { status: 400 }
      );
    }

    const brand = resolveBrandConfig(process.env);
    const safeTo = dto.to.replace(/[\r\n]/g, '').trim();
    const safeSubject = dto.subject.replace(/[\r\n]/g, '').trim();
    const boundary = `${brand.storagePrefix}_${randomUUID().replace(/-/g, '')}`;
    const safeFilename = (dto.filename || 'tailored-resume.pdf')
      .replace(/[^A-Za-z0-9._-]/g, '-')
      .replace(/(\.pdf)?$/i, '.pdf');

    let rawMime: string;
    if (dto.resumeMarkdown?.trim()) {
      const pdfBytes = await buildAtsResumePdfBytes(dto.resumeMarkdown);
      const pdfBase64 = Buffer.from(pdfBytes).toString('base64');
      rawMime = [
        `To: ${safeTo}`,
        `Subject: ${safeSubject}`,
        'MIME-Version: 1.0',
        `Content-Type: multipart/mixed; boundary="${boundary}"`,
        '',
        `--${boundary}`,
        'Content-Type: text/plain; charset="UTF-8"',
        '',
        dto.body,
        '',
        `--${boundary}`,
        `Content-Type: application/pdf; name="${safeFilename}"`,
        `Content-Disposition: attachment; filename="${safeFilename}"`,
        'Content-Transfer-Encoding: base64',
        '',
        pdfBase64,
        `--${boundary}--`,
      ].join('\r\n');
    } else {
      rawMime = [
        `To: ${safeTo}`,
        `Subject: ${safeSubject}`,
        'Content-Type: text/plain; charset="UTF-8"',
        '',
        dto.body,
      ].join('\r\n');
    }

    const draftRes = await fetch(
      'https://gmail.googleapis.com/gmail/v1/users/me/drafts',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            raw: Buffer.from(rawMime, 'utf8').toString('base64url'),
          },
        }),
      }
    );

    if (!draftRes.ok) {
      return NextResponse.json(
        { message: `Gmail Draft creation failed (HTTP ${draftRes.status}).` },
        { status: 400 }
      );
    }

    const draftData = (await draftRes.json()) as { id?: string };
    const result: CreateGmailDraftResponse = {
      draftId: draftData.id || 'created',
      gmailDraftUrl: 'https://mail.google.com/mail/u/0/#drafts',
    };
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      {
        message:
          error instanceof Error ? error.message : 'Unable to create Gmail draft.',
      },
      { status: 400 }
    );
  }
}
