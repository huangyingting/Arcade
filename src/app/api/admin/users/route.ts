import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, requireAdmin, text } from '@/lib/api';

export const GET = api(async () => {
  const actor = await requireAdmin();
  const users = await prisma.user.findMany({
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      disabledAt: true,
      emailVerified: true,
      createdAt: true,
      _count: { select: { memberships: true, sessions: true, captureTokens: true } },
    },
  });
  return NextResponse.json({ currentUserId: actor.id, users });
});

export const PATCH = api(async (request) => {
  const actor = await requireAdmin();
  const input = await body(request);
  const userId = text(input.userId, 'User ID', 100);
  if (userId === actor.id) {
    throw new HttpError(400, 'You cannot change your own platform administrator status or suspend your own account.');
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, role: true, disabledAt: true },
  });
  if (!target) throw new HttpError(404, 'Account not found.');

  const nextRole = 'role' in input ? text(input.role, 'Platform role', 20) : undefined;
  if (nextRole !== undefined && !['Admin', 'Creator'].includes(nextRole)) {
    throw new HttpError(400, 'Choose Admin or Creator as the platform role.');
  }
  const nextDisabled = 'disabled' in input ? Boolean(input.disabled) : undefined;

  const removingAdmin = (target.role === 'Admin' && !target.disabledAt) &&
    ((nextRole !== undefined && nextRole !== 'Admin') || nextDisabled === true);

  const updated = await prisma.$transaction(async (tx) => {
    if (removingAdmin) {
      const activeAdmins = await tx.user.count({ where: { role: 'Admin', disabledAt: null } });
      if (activeAdmins <= 1) {
        throw new HttpError(409, 'At least one active platform administrator must remain.');
      }
    }

    const now = new Date();
    const user = await tx.user.update({
      where: { id: target.id },
      data: {
        ...(nextRole !== undefined ? { role: nextRole } : {}),
        ...(nextDisabled !== undefined ? { disabledAt: nextDisabled ? now : null } : {}),
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        disabledAt: true,
        emailVerified: true,
        createdAt: true,
        _count: { select: { memberships: true, sessions: true, captureTokens: true } },
      },
    });

    if (nextDisabled === true) {
      await tx.session.deleteMany({ where: { userId: target.id } });
      await tx.captureToken.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: { revokedAt: now },
      });
    }
    return user;
  });

  return NextResponse.json({ user: updated });
});
