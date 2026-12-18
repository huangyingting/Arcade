import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, text, workspaceAccess } from '@/lib/api';
import { createInboxNotification, recordAuditLog } from '@/lib/audit';

type Context = { params: Promise<{ slug: string }> };

export const POST = api<Context>(async (request, { params }) => {
  const { workspace, role, user } = await workspaceAccess((await params).slug, true, true);
  if (role !== 'OWNER') {
    throw new HttpError(403, 'Only the current workspace owner can transfer ownership.');
  }
  const input = await body(request);
  const targetUserId = text(input.targetUserId, 'New owner', 100);
  if (targetUserId === user.id) {
    throw new HttpError(400, 'You are already the workspace owner.');
  }

  const targetMember = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId: workspace.id, userId: targetUserId } },
    include: { user: { select: { id: true, name: true, email: true, disabledAt: true } } },
  });
  if (!targetMember || targetMember.user.disabledAt) {
    throw new HttpError(404, 'Choose an active workspace administrator to receive ownership.');
  }
  if (targetMember.role !== 'ADMIN') {
    throw new HttpError(400, 'Promote this member to workspace Administrator before transferring ownership.');
  }

  await prisma.$transaction([
    prisma.workspaceMember.update({
      where: { workspaceId_userId: { workspaceId: workspace.id, userId: user.id } },
      data: { role: 'ADMIN' },
    }),
    prisma.workspaceMember.update({
      where: { id: targetMember.id },
      data: { role: 'OWNER' },
    }),
  ]);

  await recordAuditLog({
    workspaceId: workspace.id,
    actorId: user.id,
    actorEmail: user.email,
    action: 'workspace.ownership_transferred',
    targetType: 'WORKSPACE',
    targetId: workspace.id,
    metadata: { fromUserId: user.id, toUserId: targetUserId, toEmail: targetMember.user.email },
  });
  await createInboxNotification({
    workspaceId: workspace.id,
    type: 'OWNERSHIP_TRANSFERRED',
    title: `Workspace ownership transferred to ${targetMember.user.name || targetMember.user.email}`,
    body: `${user.name || user.email} transferred OWNER privileges.`,
    actionUrl: `/workspaces/${workspace.slug}/settings/members`,
  });

  return NextResponse.json({ ok: true, newOwnerId: targetUserId });
});
