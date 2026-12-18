import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, text, workspaceAccess, workspaceQuery } from '@/lib/api';
import { hashOpaqueToken } from '@/lib/account-admission/tokens';
import { recordAuditLog } from '@/lib/audit';

export const GET = api(async (request) => {
  const { workspace } = await workspaceAccess(workspaceQuery(request), false, true);
  const tokens = await prisma.captureToken.findMany({
    where: { workspaceId: workspace.id },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, name: true, tokenPrefix: true, lastUsedAt: true, revokedAt: true, expiresAt: true, createdAt: true,
      user: { select: { name: true, email: true } },
    },
  });
  return NextResponse.json({ tokens });
});

export const POST = api(async (request) => {
  const input = await body(request);
  const { workspace, user } = await workspaceAccess(text(input.workspaceSlug, 'Workspace', 100), true, false);
  const name = text(input.name, 'Token name', 100);
  const activeCount = await prisma.captureToken.count({ where: { workspaceId: workspace.id, revokedAt: null } });
  if (activeCount >= 25) throw new HttpError(400, 'Revoke an existing capture token before creating another.');

  const rawToken = `shr_cap_${randomBytes(24).toString('base64url')}`;
  const expiresAt = typeof input.expiresInDays === 'number' && input.expiresInDays > 0 && input.expiresInDays <= 365
    ? new Date(Date.now() + Math.round(input.expiresInDays) * 86_400_000)
    : new Date(Date.now() + 90 * 86_400_000);

  const record = await prisma.captureToken.create({
    data: {
      workspaceId: workspace.id,
      userId: user.id,
      name,
      tokenPrefix: rawToken.slice(0, 14),
      tokenHash: hashOpaqueToken(rawToken),
      expiresAt,
    },
    select: { id: true, name: true, tokenPrefix: true, expiresAt: true, createdAt: true },
  });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'capture_token.created', targetType: 'CAPTURE_TOKEN', targetId: record.id, metadata: { name } });
  return NextResponse.json({ token: record, rawToken }, { status: 201 });
});

export const DELETE = api(async (request) => {
  const input = await body(request);
  const { workspace, user } = await workspaceAccess(text(input.workspaceSlug, 'Workspace', 100), true, false);
  const id = text(input.tokenId, 'Token ID', 100);
  const existing = await prisma.captureToken.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!existing) throw new HttpError(404, 'Capture token not found.');
  await prisma.captureToken.update({ where: { id: existing.id }, data: { revokedAt: new Date() } });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'capture_token.revoked', targetType: 'CAPTURE_TOKEN', targetId: existing.id });
  return NextResponse.json({ ok: true });
});
