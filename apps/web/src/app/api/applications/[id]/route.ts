import { markdownToPlainText, type UpdateApplicationRequest } from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import {
  deleteStoredApplication,
  getStoredApplicationById,
  saveStoredApplication,
} from '@/lib/server/store';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const dto = (await req.json()) as UpdateApplicationRequest;
  const existing =
    getStoredApplicationById(id) ??
    (dto.packet && dto.packet.id === id ? dto.packet : undefined);

  if (!existing) {
    return NextResponse.json(
      { message: `Application packet "${id}" was not found.` },
      { status: 404 }
    );
  }

  const nextMarkdown = dto.tailoredMarkdown ?? existing.tailoredMarkdown;
  const nextPlainText =
    dto.tailoredMarkdown !== undefined
      ? markdownToPlainText(dto.tailoredMarkdown)
      : existing.tailoredPlainText;

  const updated = saveStoredApplication({
    ...existing,
    applicationEmail:
      dto.applicationEmail !== undefined
        ? dto.applicationEmail.trim() || undefined
        : existing.applicationEmail,
    tailoredMarkdown: nextMarkdown,
    tailoredPlainText: nextPlainText,
    coverLetter: dto.coverLetter ?? existing.coverLetter,
    shortPitch: dto.shortPitch ?? existing.shortPitch,
    emailSubject: dto.emailSubject ?? existing.emailSubject,
    emailBody: dto.emailBody ?? existing.emailBody,
    updatedAt: new Date().toISOString(),
  });
  return NextResponse.json(updated);
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  deleteStoredApplication(id);
  return NextResponse.json({ deleted: true, id });
}
