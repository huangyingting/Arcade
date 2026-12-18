import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, text } from '@/lib/api';
import { collectionAccess, flowAccess, videoAccess, visualAccess } from '@/lib/assets';
import { createInboxNotification } from '@/lib/audit';

async function resolveAssetAccess(assetType: string, assetId: string) {
  if (assetType === 'FLOW') return flowAccess(assetId, false);
  if (assetType === 'VIDEO') return videoAccess(assetId, false);
  if (assetType === 'VISUAL') return visualAccess(assetId, false);
  if (assetType === 'COLLECTION') return collectionAccess(assetId, false);
  throw new HttpError(400, 'Invalid asset type.');
}

export const GET = api(async (request) => {
  const params = new URL(request.url).searchParams;
  const assetType = text(params.get('assetType'), 'Asset type', 20).toUpperCase();
  const assetId = text(params.get('assetId'), 'Asset ID', 100);
  const { workspace } = await resolveAssetAccess(assetType, assetId);
  const comments = await prisma.assetComment.findMany({
    where: { workspaceId: workspace.id, assetType, assetId },
    orderBy: { createdAt: 'asc' },
    take: 200,
  });
  return NextResponse.json({ comments });
});

export const POST = api(async (request) => {
  const input = await body(request);
  const assetType = text(input.assetType, 'Asset type', 20).toUpperCase();
  const assetId = text(input.assetId, 'Asset ID', 100);
  const { workspace, user, asset } = await resolveAssetAccess(assetType, assetId);
  const commentBody = text(input.body, 'Comment', 2000);
  const stepId = typeof input.stepId === 'string' && input.stepId.trim() ? input.stepId.trim().slice(0, 100) : null;

  const comment = await prisma.assetComment.create({
    data: {
      workspaceId: workspace.id,
      assetType,
      assetId,
      stepId,
      authorId: user.id,
      authorName: user.name || user.email,
      body: commentBody,
    },
  });

  const actionUrl = assetType === 'FLOW' ? `/flows/${assetId}/edit`
    : assetType === 'VIDEO' ? `/prompt-videos/custom/${assetId}/edit`
      : assetType === 'VISUAL' ? `/visual-projects/${assetId}/edit`
        : `/collections/${assetId}/edit`;
  await createInboxNotification({
    workspaceId: workspace.id,
    type: 'COMMENT_ADDED',
    title: `New review comment on "${asset.name}"`,
    body: `${user.name || user.email}: ${commentBody.slice(0, 160)}`,
    actionUrl,
  });
  return NextResponse.json({ comment }, { status: 201 });
});

export const PATCH = api(async (request) => {
  const input = await body(request);
  const commentId = text(input.commentId, 'Comment ID', 100);
  const existing = await prisma.assetComment.findUnique({ where: { id: commentId } });
  if (!existing) throw new HttpError(404, 'Comment not found.');
  const { role, user } = await resolveAssetAccess(existing.assetType, existing.assetId);
  if (existing.authorId !== user.id && !['OWNER', 'ADMIN', 'EDITOR'].includes(role)) {
    throw new HttpError(403, 'You cannot modify this comment.');
  }
  const resolved = Boolean(input.resolved);
  const comment = await prisma.assetComment.update({
    where: { id: existing.id },
    data: { resolved, resolvedAt: resolved ? new Date() : null },
  });
  return NextResponse.json({ comment });
});

export const DELETE = api(async (request) => {
  const input = await body(request);
  const commentId = text(input.commentId, 'Comment ID', 100);
  const existing = await prisma.assetComment.findUnique({ where: { id: commentId } });
  if (!existing) throw new HttpError(404, 'Comment not found.');
  const { role, user } = await resolveAssetAccess(existing.assetType, existing.assetId);
  if (existing.authorId !== user.id && !['OWNER', 'ADMIN'].includes(role)) {
    throw new HttpError(403, 'Only the author or a workspace administrator can delete this comment.');
  }
  await prisma.assetComment.delete({ where: { id: existing.id } });
  return NextResponse.json({ ok: true });
});
