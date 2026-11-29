import {
  markdownToPlainText,
  normalizePacketStatus,
  type UpdateApplicationRequest,
} from '@jobcraft/shared';
import { NextResponse } from 'next/server';
import { resolveRequestSession } from '@/lib/server/auth';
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
  const { workspaceKey } = resolveRequestSession(req);
  const dto = (await req.json()) as UpdateApplicationRequest;
  const existing =
    getStoredApplicationById(id, workspaceKey) ??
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

  const now = new Date().toISOString();
  const nextStatus =
    dto.status !== undefined ? normalizePacketStatus(dto.status) : existing.status;
  const statusChanged =
    dto.status !== undefined && nextStatus !== existing.status;

  const updated = saveStoredApplication(
    {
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
      status: nextStatus ?? 'draft_ready',
      statusUpdatedAt: statusChanged ? now : (existing.statusUpdatedAt ?? now),
      followUpNotes:
        dto.followUpNotes !== undefined
          ? dto.followUpNotes
          : existing.followUpNotes,
      followUpDate:
        dto.followUpDate !== undefined
          ? dto.followUpDate.trim() || undefined
          : existing.followUpDate,
      lastGmailDraftUrl:
        dto.lastGmailDraftUrl !== undefined
          ? dto.lastGmailDraftUrl.trim() || undefined
          : existing.lastGmailDraftUrl,
      lastGmailDraftedAt:
        dto.lastGmailDraftedAt !== undefined
          ? dto.lastGmailDraftedAt.trim() || undefined
          : existing.lastGmailDraftedAt,
      updatedAt: now,
    },
    workspaceKey
  );
  return NextResponse.json(updated);
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const { workspaceKey } = resolveRequestSession(req);
  deleteStoredApplication(id, workspaceKey);
  return NextResponse.json({ deleted: true, id });
}
