import { prisma } from '@/lib/prisma';
import { HttpError } from '@/lib/api';

export async function publishedFlow(shareId: string) {
  const flow = await prisma.flow.findFirst({
    where: { shareId, status: 'PUBLISHED', visibility: { in: ['PUBLIC', 'LINK_ONLY'] } },
    select: {
      id: true, shareId: true, workspaceId: true, name: true, description: true, thumbnailUrl: true,
      stepsJson: true, designJson: true, variablesJson: true, translationsJson: true, menuJson: true,
      publishedSnapshotJson: true, shareSettingsJson: true,
    },
  });
  if (!flow) throw new HttpError(404, 'This demo is unavailable or no longer published.');
  if (flow.publishedSnapshotJson) {
    try {
      const snap = JSON.parse(flow.publishedSnapshotJson) as Record<string, unknown>;
      return {
        id: flow.id,
        shareId: flow.shareId,
        workspaceId: flow.workspaceId,
        name: typeof snap.name === 'string' ? snap.name : flow.name,
        description: typeof snap.description === 'string' || snap.description === null ? snap.description : flow.description,
        thumbnailUrl: typeof snap.thumbnailUrl === 'string' || snap.thumbnailUrl === null ? snap.thumbnailUrl : flow.thumbnailUrl,
        stepsJson: typeof snap.stepsJson === 'string' ? snap.stepsJson : flow.stepsJson,
        designJson: typeof snap.designJson === 'string' ? snap.designJson : flow.designJson,
        variablesJson: typeof snap.variablesJson === 'string' ? snap.variablesJson : flow.variablesJson,
        translationsJson: typeof snap.translationsJson === 'string' ? snap.translationsJson : flow.translationsJson,
        menuJson: typeof snap.menuJson === 'string' ? snap.menuJson : flow.menuJson,
        shareSettingsJson: flow.shareSettingsJson,
      };
    } catch {
      // Fall through to live fields if snapshot is malformed
    }
  }
  const { publishedSnapshotJson: _snap, ...rest } = flow;
  return rest;
}

export async function publishedVideo(shareId: string) {
  const video = await prisma.promptVideo.findFirst({
    where: { shareId, status: 'PUBLISHED' },
    select: {
      id: true, shareId: true, workspaceId: true, name: true, durationSec: true, aspectRatio: true,
      exportsJson: true, thumbnailUrl: true, translationsJson: true, shareSettingsJson: true,
    },
  });
  if (!video) throw new HttpError(404, 'This video is unavailable or no longer published.');
  return video;
}

export async function publishedCollection(shareId: string) {
  const collection = await prisma.collection.findFirst({
    where: { shareId, status: 'PUBLISHED' },
    select: {
      id: true, shareId: true, workspaceId: true, name: true, headerJson: true, itemsJson: true, shareSettingsJson: true,
    },
  });
  if (!collection) throw new HttpError(404, 'This collection is unavailable or no longer published.');
  return collection;
}
