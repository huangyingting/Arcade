import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, text } from '@/lib/api';
import { assetStatus, collectionAccess, validateCollectionItems, validateContent } from '@/lib/assets';
import { publicShareSettingsSummary, sanitizeShareSettingsPatch } from '@/lib/share-access';
import { createInboxNotification, recordAuditLog } from '@/lib/audit';
import { dispatchWorkspaceEvent } from '@/lib/webhooks';

type Context = { params: Promise<{ pid: string }> };
export const GET = api<Context>(async (_request, { params }) => {
  const { asset, workspace, role } = await collectionAccess((await params).pid);
  const [flows, videos] = await Promise.all([
    prisma.flow.findMany({ where: { workspaceId: workspace.id, status: 'PUBLISHED', visibility: { not: 'PRIVATE' } } }),
    prisma.promptVideo.findMany({ where: { workspaceId: workspace.id, status: 'PUBLISHED' } }),
  ]);
  return NextResponse.json({
    collection: { ...asset, workspace: { slug: workspace.slug }, role, shareSettingsSummary: publicShareSettingsSummary(asset.shareSettingsJson) },
    flows,
    videos,
  });
});
export const PATCH = api<Context>(async (request, { params }) => {
  const { asset, workspace, user } = await collectionAccess((await params).pid, true);
  const input = await body(request);
  const data: Record<string, unknown> = {};
  if ('name' in input) data.name = text(input.name, 'Collection name', 200);
  if ('isTemplate' in input) data.isTemplate = Boolean(input.isTemplate);
  if ('header' in input) data.headerJson = validateContent(input.header, workspace.id);
  if ('items' in input) data.itemsJson = await validateCollectionItems(input.items, workspace.id);
  if ('shareSettings' in input) data.shareSettingsJson = await sanitizeShareSettingsPatch(input.shareSettings, asset.shareSettingsJson);
  let didPublish = false;
  if ('status' in input) {
    data.status = assetStatus(input.status);
    if (data.status === 'PUBLISHED') {
      const items = input.items ?? JSON.parse(asset.itemsJson);
      if (!Array.isArray(items) || !items.length) throw new HttpError(400, 'Add at least one published asset before publishing this collection.');
      await validateCollectionItems(items, workspace.id);
      didPublish = true;
    }
  }
  const collection = await prisma.collection.update({ where: { id: asset.id }, data });
  if (didPublish) {
    await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'collection.published', targetType: 'COLLECTION', targetId: collection.id, metadata: { name: collection.name, shareId: collection.shareId } });
    await createInboxNotification({ workspaceId: workspace.id, type: 'ASSET_PUBLISHED', title: `Published collection "${collection.name}"`, body: `${user.name || user.email} published a curated collection.`, actionUrl: `/collections/${collection.id}/edit` });
    void dispatchWorkspaceEvent(workspace.id, workspace.name, 'asset.published', { assetType: 'COLLECTION', assetId: collection.id, name: collection.name, shareId: collection.shareId, summary: `Published collection "${collection.name}"` });
  }
  return NextResponse.json({ collection: { ...collection, shareSettingsSummary: publicShareSettingsSummary(collection.shareSettingsJson) } });
});
