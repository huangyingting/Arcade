import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, text, throttle } from '@/lib/api';
import { collectionAccess } from '@/lib/assets';
import { recordAuditLog } from '@/lib/audit';

export const POST = api<{ params: Promise<{ pid: string }> }>(async (request, { params }) => {
  const { asset, workspace, user } = await collectionAccess((await params).pid, true);
  await throttle(`create:${user.id}`, 30, 3600);
  const input = await body(request).catch(() => ({} as Record<string, unknown>));
  const name = typeof input.name === 'string' && input.name.trim()
    ? text(input.name, 'Collection name', 200)
    : `${asset.name} (Copy)`.slice(0, 200);
  const copy = await prisma.collection.create({
    data: {
      workspaceId: workspace.id,
      createdById: user.id,
      name,
      status: 'DRAFT',
      isTemplate: false,
      headerJson: asset.headerJson,
      itemsJson: asset.itemsJson,
    },
  });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'collection.duplicated', targetType: 'COLLECTION', targetId: copy.id, metadata: { sourceId: asset.id } });
  return NextResponse.json({ collection: copy }, { status: 201 });
});
