import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { accountAdmissionMode, accountAdmissionSecretLink, createAccountInvitation, listAccountInvitations } from '@/lib/account-admission';
import { api, body, requireAdmin, text, throttle } from '@/lib/api';
import { trySendEmail } from '@/lib/email';

export const GET = api(async () => {
  await requireAdmin();
  const [invitations, workspaces] = await Promise.all([
    listAccountInvitations(),
    prisma.workspace.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, slug: true } }),
  ]);
  return NextResponse.json({ mode: accountAdmissionMode(), invitations, workspaces });
});
export const POST = api(async (request) => {
  const user = await requireAdmin();
  await throttle(`invitation:${user.id}`, 50, 3600);
  const input = await body(request);
  const recipientEmail = text(input.email, 'Email', 254);

  let targetWorkspaceId: string | null = null;
  if (typeof input.targetWorkspaceId === 'string' && input.targetWorkspaceId.trim()) {
    targetWorkspaceId = input.targetWorkspaceId.trim();
  } else if (typeof input.targetWorkspaceSlug === 'string' && input.targetWorkspaceSlug.trim()) {
    const ws = await prisma.workspace.findUnique({ where: { slug: input.targetWorkspaceSlug.trim() }, select: { id: true } });
    targetWorkspaceId = ws?.id || null;
  }
  const targetWorkspaceRole = targetWorkspaceId && typeof input.targetWorkspaceRole === 'string'
    ? (input.targetWorkspaceRole.trim().toUpperCase() as 'ADMIN' | 'EDITOR' | 'VIEWER')
    : null;

  const grant = await createAccountInvitation({
    email: recipientEmail,
    invitedById: user.id,
    expiresAt: input.expiresAt ? new Date(text(input.expiresAt, 'Expiry', 100)) : undefined,
    targetWorkspaceId,
    targetWorkspaceRole,
  });
  const acceptUrl = accountAdmissionSecretLink('/invite', grant.token, request.url);
  const emailDelivered = input.sendEmail === true
    ? await trySendEmail({
      to: recipientEmail,
      subject: 'Your Arcade Studio invitation',
      text: `You have been invited to join Arcade Studio.\n\nUse this one-time link to create your account:\n${acceptUrl}\n\nThis link expires on ${new Date(grant.invitation.expiresAt).toUTCString()}.`,
    })
    : false;
  return NextResponse.json({
    ok: true,
    invitation: {
      id: grant.invitation.id,
      email: grant.invitation.email,
      status: grant.invitation.status,
      expiresAt: grant.invitation.expiresAt,
      createdAt: grant.invitation.createdAt,
      targetWorkspaceId: grant.invitation.targetWorkspaceId,
      targetWorkspaceRole: grant.invitation.targetWorkspaceRole,
    },
    acceptUrl, delivery: emailDelivered ? 'email_sent' : grant.delivery, emailDelivered,
  }, { status: 201 });
});
