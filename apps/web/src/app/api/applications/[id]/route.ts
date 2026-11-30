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
  getStoredRadarJobs,
  saveStoredApplication,
  upsertStoredRadarJob,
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
  const nextAppliedAt =
    dto.appliedAt !== undefined
      ? dto.appliedAt.trim() || undefined
      : nextStatus === 'applied' && !existing.appliedAt
        ? now
        : existing.appliedAt;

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
      promptChecklist: Array.isArray(dto.promptChecklist)
        ? dto.promptChecklist
            .filter(
              (item) =>
                item &&
                typeof item.prompt === 'string' &&
                typeof item.answer === 'string' &&
                item.prompt.trim().length > 0 &&
                item.answer.trim().length > 0
            )
            .slice(0, 20)
        : existing.promptChecklist,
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
      appliedAt: nextAppliedAt,
      updatedAt: now,
    },
    workspaceKey
  );

  // Sync linked Radar tracker record if present
  const linkedRadar = getStoredRadarJobs(workspaceKey).find(
    (job) => job.packetId === updated.id || job.id === updated.radarJobId
  );
  if (linkedRadar) {
    const isApplied =
      updated.status === 'applied' ||
      updated.status === 'follow_up_due' ||
      updated.status === 'interview';
    upsertStoredRadarJob(
      {
        ...linkedRadar,
        bucket: isApplied ? 'applied' : linkedRadar.bucket,
        actionStatus: isApplied
          ? 'applied'
          : updated.status === 'gmail_drafted'
            ? 'gmail_draft_ready'
            : linkedRadar.actionStatus,
        appliedAt: isApplied ? (updated.appliedAt ?? now) : linkedRadar.appliedAt,
        followUpStatus:
          updated.status === 'interview'
            ? 'interviewing'
            : updated.status === 'follow_up_due'
              ? 'follow_up_due'
              : linkedRadar.followUpStatus,
        followUpDate: updated.followUpDate ?? linkedRadar.followUpDate,
        followUpNotes: updated.followUpNotes ?? linkedRadar.followUpNotes,
        resumeSnapshotMarkdown: updated.tailoredMarkdown,
        gmailDraftUrl: updated.lastGmailDraftUrl ?? linkedRadar.gmailDraftUrl,
        gmailDraftedAt:
          updated.lastGmailDraftedAt ?? linkedRadar.gmailDraftedAt,
      },
      workspaceKey
    );
  }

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
