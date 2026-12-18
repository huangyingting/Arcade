import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, text, workspaceAccess } from '@/lib/api';
import { recordAuditLog } from '@/lib/audit';

type Context = { params: Promise<{ slug: string; teamSlug: string }> };

export const POST = api<Context>(async (request, { params }) => {
  const { slug, teamSlug } = await params;
  const { workspace, user } = await workspaceAccess(slug, true, true);
  const team = await prisma.team.findFirst({ where: { workspaceId: workspace.id, slug: teamSlug } });
  if (!team) throw new HttpError(404, 'Team not found.');
  const input = await body(request);
  const targetUserId = text(input.userId, 'Workspace member', 100);
  const wsMember = await prisma.workspaceMember.findFirst({
    where: { workspaceId: workspace.id, userId: targetUserId },
    include: { user: { select: { id: true, name: true, email: true } } },
  });
  if (!wsMember) throw new HttpError(404, 'User must be a member of this workspace first.');
  const member = await prisma.teamMember.upsert({
    where: { teamId_userId: { teamId: team.id, userId: targetUserId } },
    create: { teamId: team.id, userId: targetUserId, role: 'MEMBER' },
    update: {},
    include: { user: { select: { id: true, name: true, email: true } } },
  });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'team.member_added', targetType: 'TEAM', targetId: team.id, metadata: { memberUserId: targetUserId } });
  return NextResponse.json({ member }, { status: 201 });
});

export const DELETE = api<Context>(async (request, { params }) => {
  const { slug, teamSlug } = await params;
  const { workspace, user } = await workspaceAccess(slug, true, true);
  const team = await prisma.team.findFirst({ where: { workspaceId: workspace.id, slug: teamSlug } });
  if (!team) throw new HttpError(404, 'Team not found.');
  const input = await body(request);
  const targetUserId = text(input.userId, 'Team member', 100);
  const deleted = await prisma.teamMember.deleteMany({ where: { teamId: team.id, userId: targetUserId } });
  if (!deleted.count) throw new HttpError(404, 'Team member not found.');
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'team.member_removed', targetType: 'TEAM', targetId: team.id, metadata: { memberUserId: targetUserId } });
  return NextResponse.json({ ok: true });
});
