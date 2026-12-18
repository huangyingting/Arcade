import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, HttpError } from '@/lib/api';
import { publishedCollection } from '@/lib/published';
import { checkShareGate } from '@/lib/share-access';

export const GET = api<{ params: Promise<{ id: string }> }>(async (_request, { params }) => {
  const collection = await publishedCollection((await params).id);
  const gate = await checkShareGate('COLLECTION', collection.shareId, collection.shareSettingsJson);
  if (!gate.allowed) {
    if (gate.reason === 'expired') throw new HttpError(410, 'This shared collection link has expired.');
    return NextResponse.json({ locked: true, reason: gate.reason, name: collection.name, shareId: collection.shareId, settings: gate.settings });
  }
  const items: { assetType: string; assetId: string }[] = JSON.parse(collection.itemsJson);
  const [flows, videos] = await Promise.all([
    prisma.flow.findMany({ where: { id: { in: items.filter((i) => i.assetType === 'FLOW').map((i) => i.assetId) }, workspaceId: collection.workspaceId, status: 'PUBLISHED', visibility: { in: ['PUBLIC', 'LINK_ONLY'] } }, select: { id: true, shareId: true, name: true, description: true, thumbnailUrl: true } }),
    prisma.promptVideo.findMany({ where: { id: { in: items.filter((i) => i.assetType === 'VIDEO').map((i) => i.assetId) }, workspaceId: collection.workspaceId, status: 'PUBLISHED' }, select: { id: true, shareId: true, name: true, durationSec: true, thumbnailUrl: true } }),
  ]);
  const { workspaceId: _ws, shareSettingsJson: _ss, ...safeCollection } = collection;
  return NextResponse.json({ collection: { ...safeCollection, shareSettings: gate.settings }, flows, videos });
});
