import { prisma } from '@/lib/prisma';
import { AccountAdmissionError } from './errors';
import { hashPassword } from './passwords';
import {
  isEmailDomainAllowedForSignup,
  isValidAccountEmail,
  normalizeAccountEmail,
} from './policy';
import { createDatabaseSession } from './session';
import { hashOpaqueToken } from './tokens';
import { createInboxNotification, recordAuditLog } from '@/lib/audit';

export type RegistrationInput = {
  email: string;
  password: string;
  name?: string | null;
};

export type InvitationRegistrationInput = RegistrationInput & {
  token: string;
};

function normalizedName(name: string | null | undefined): string {
  const value = name?.trim();
  return value ? value.slice(0, 120) : 'Showreel Creator';
}

function registrationEmail(email: string): string {
  if (!isValidAccountEmail(email)) {
    throw new AccountAdmissionError(
      400,
      'invalid_email',
      'Enter a valid email address.'
    );
  }
  return normalizeAccountEmail(email);
}

export async function registerWithInvitation(
  input: InvitationRegistrationInput
) {
  const normalizedEmail = registrationEmail(input.email);
  const tokenHash = hashOpaqueToken(input.token);
  const passwordHash = await hashPassword(input.password);
  const now = new Date();

  const invitation = await prisma.accountInvitation.findUnique({
    where: { tokenHash },
    include: { targetWorkspace: { select: { id: true, slug: true, name: true } } },
  });
  if (!invitation || invitation.status !== 'PENDING') {
    throw new AccountAdmissionError(
      410,
      'invalid_invitation',
      'This invitation is invalid or no longer active.'
    );
  }

  if (invitation.expiresAt <= now) {
    await prisma.accountInvitation.updateMany({
      where: { id: invitation.id, tokenHash, status: 'PENDING', expiresAt: { lte: now } },
      data: {
        status: 'EXPIRED',
        activeForEmail: null,
        tokenHash: null,
      },
    });
    throw new AccountAdmissionError(
      410,
      'expired',
      'This invitation has expired.'
    );
  }

  if (invitation.normalizedEmail !== normalizedEmail) {
    throw new AccountAdmissionError(
      403,
      'email_mismatch',
      'The invitation does not match this email address.'
    );
  }

  const existing = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true },
  });
  if (existing) {
    throw new AccountAdmissionError(
      409,
      'already_member',
      'A Showreel account already exists for this email.'
    );
  }

  const { user, joinedWorkspace } = await prisma.$transaction(async (tx) => {
    const claimed = await tx.accountInvitation.updateMany({
      where: { id: invitation.id, status: 'PENDING', tokenHash, expiresAt: { gt: now } },
      data: { status: 'ACCEPTED', acceptedAt: now, activeForEmail: null, tokenHash: null },
    });
    if (!claimed.count) throw new AccountAdmissionError(410, 'invalid_invitation', 'This invitation is no longer active.');
    const created = await tx.user.create({
      data: {
        email: normalizedEmail,
        emailVerified: now,
        name: normalizedName(input.name),
        role: 'Creator',
        passwordCredential: {
          create: { passwordHash, passwordChangedAt: now },
        },
      },
    });
    await tx.accountInvitation.update({ where: { id: invitation.id }, data: { acceptedById: created.id } });

    let joined: { id: string; slug: string; name: string; role: string } | null = null;
    if (invitation.targetWorkspace) {
      const role = invitation.targetWorkspaceRole && ['ADMIN', 'EDITOR', 'VIEWER'].includes(invitation.targetWorkspaceRole)
        ? invitation.targetWorkspaceRole
        : 'EDITOR';
      await tx.workspaceMember.create({
        data: { workspaceId: invitation.targetWorkspace.id, userId: created.id, role },
      });
      joined = { ...invitation.targetWorkspace, role };
    }
    return { user: created, joinedWorkspace: joined };
  });

  if (joinedWorkspace) {
    await recordAuditLog({
      workspaceId: joinedWorkspace.id,
      actorId: user.id,
      actorEmail: user.email,
      action: 'member.joined_via_invitation',
      targetType: 'MEMBER',
      targetId: user.id,
      metadata: { role: joinedWorkspace.role },
    });
    await createInboxNotification({
      workspaceId: joinedWorkspace.id,
      type: 'MEMBER_ADDED',
      title: `${user.name || user.email} joined via invitation`,
      body: `Accepted their invitation and joined as ${joinedWorkspace.role}.`,
      actionUrl: `/workspaces/${joinedWorkspace.slug}/settings/members`,
    });
  }

  const session = await createDatabaseSession(user.id, now);
  return { user, session, joinedWorkspace };
}

export async function registerWithAllowedDomain(input: RegistrationInput) {
  const normalizedEmail = registrationEmail(input.email);
  if (!isEmailDomainAllowedForSignup(normalizedEmail)) {
    throw new AccountAdmissionError(
      403,
      'invitation_required',
      'New accounts require an invitation from a platform administrator.'
    );
  }
  if (!input.password || input.password.length < 12 || input.password.length > 128) {
    throw new AccountAdmissionError(400, 'invalid_password', 'Password must be between 12 and 128 characters.');
  }
  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } });
  if (existing) {
    throw new AccountAdmissionError(409, 'already_member', 'A Showreel account already exists for this email.');
  }
  const passwordHash = await hashPassword(input.password);
  const now = new Date();
  const user = await prisma.user.create({
    data: {
      email: normalizedEmail,
      emailVerified: now,
      name: normalizedName(input.name),
      role: 'Creator',
      passwordCredential: { create: { passwordHash, passwordChangedAt: now } },
    },
  });
  const session = await createDatabaseSession(user.id, now);
  return { user, session };
}
