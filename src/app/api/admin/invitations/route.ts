import { NextResponse } from 'next/server';
import { accountAdmissionSecretLink, createAccountInvitation, listAccountInvitations } from '@/lib/account-admission';
import { api, body, requireAdmin, text, throttle } from '@/lib/api';
import { trySendEmail } from '@/lib/email';

export const GET = api(async () => {
  await requireAdmin();
  return NextResponse.json({ mode: 'invitation-only', invitations: await listAccountInvitations() });
});
export const POST = api(async (request) => {
  const user = await requireAdmin();
  await throttle(`invitation:${user.id}`, 50, 3600);
  const input = await body(request);
  const recipientEmail = text(input.email, 'Email', 254);
  const grant = await createAccountInvitation({
    email: recipientEmail, invitedById: user.id,
    expiresAt: input.expiresAt ? new Date(text(input.expiresAt, 'Expiry', 100)) : undefined,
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
    ok: true, invitation: { id: grant.invitation.id, email: grant.invitation.email, status: grant.invitation.status, expiresAt: grant.invitation.expiresAt, createdAt: grant.invitation.createdAt },
    acceptUrl, delivery: emailDelivered ? 'email_sent' : grant.delivery, emailDelivered,
  }, { status: 201 });
});
