import { prisma } from '@/lib/prisma';
import { HttpError } from '@/lib/api';

export async function recordAuditLog(input: {
  workspaceId: string;
  actorId?: string | null;
  actorEmail?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  try {
    await prisma.auditLog.create({
      data: {
        workspaceId: input.workspaceId,
        actorId: input.actorId ?? null,
        actorEmail: input.actorEmail ?? null,
        action: input.action.slice(0, 100),
        targetType: input.targetType.slice(0, 50),
        targetId: input.targetId?.slice(0, 100) ?? null,
        metadataJson: JSON.stringify(input.metadata || {}).slice(0, 10_000),
      },
    });
  } catch (error) {
    console.warn('Audit log write skipped:', error instanceof Error ? error.message : error);
  }
}

export async function createInboxNotification(input: {
  workspaceId: string;
  userId?: string | null;
  type: string;
  title: string;
  body: string;
  actionUrl?: string | null;
}) {
  try {
    await prisma.inboxNotification.create({
      data: {
        workspaceId: input.workspaceId,
        userId: input.userId ?? null,
        type: input.type.slice(0, 50),
        title: input.title.slice(0, 200),
        body: input.body.slice(0, 1000),
        actionUrl: input.actionUrl?.startsWith('/') ? input.actionUrl.slice(0, 500) : null,
      },
    });
  } catch (error) {
    console.warn('Inbox notification write skipped:', error instanceof Error ? error.message : error);
  }
}

export async function enforceWorkspaceQuota(workspaceId: string, cost: number) {
  if (cost <= 0) return;
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { monthlyCreditsQuota: true, bonusCreditsBalance: true, usedCreditsThisCycle: true },
  });
  if (!workspace) throw new HttpError(404, 'Workspace not found.');
  const limit = workspace.monthlyCreditsQuota + workspace.bonusCreditsBalance;
  // Quota of 0 means unlimited (unmetered self-hosted mode); positive limit enforces ceiling.
  if (limit > 0 && workspace.usedCreditsThisCycle + cost > limit) {
    throw new HttpError(
      429,
      `Workspace monthly usage limit reached (${workspace.usedCreditsThisCycle}/${limit} credits). Ask a workspace administrator to adjust the quota.`,
      'quota_exceeded',
    );
  }
}

export async function recordQuotaUsage(input: {
  workspaceId: string;
  actorEmail: string;
  actionType: string;
  cost: number;
  description: string;
}) {
  if (input.cost <= 0) return;
  try {
    await prisma.$transaction([
      prisma.workspace.update({
        where: { id: input.workspaceId },
        data: { usedCreditsThisCycle: { increment: input.cost } },
      }),
      prisma.creditTransaction.create({
        data: {
          workspaceId: input.workspaceId,
          actorEmail: input.actorEmail,
          actionType: input.actionType,
          creditsDelta: -input.cost,
          description: input.description.slice(0, 500),
        },
      }),
    ]);
  } catch (error) {
    console.warn('Usage transaction skipped:', error instanceof Error ? error.message : error);
  }
}
