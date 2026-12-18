import fs from 'node:fs/promises';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, text, workspaceAccess, workspaceQuery } from '@/lib/api';
import { resolveAssetPath, storageBackendMode, withWorkspaceStorage } from '@/lib/production-engine/storage';

export const GET = api(async (request) => {
  const { workspace } = await workspaceAccess(workspaceQuery(request));
  const params = new URL(request.url).searchParams;
  const kind = params.get('kind') || '';
  const q = (params.get('q') || '').trim().toLowerCase();
  const assets = await prisma.mediaAsset.findMany({
    where: {
      workspaceId: workspace.id,
      ...(kind && ['files', 'captures', 'audio', 'exports'].includes(kind) ? { kind } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  const filtered = q ? assets.filter((a) => a.filename.toLowerCase().includes(q) || a.mimeType.toLowerCase().includes(q)) : assets;
  return NextResponse.json({ assets: filtered });
});

export const DELETE = api(async (request) => {
  const input = await body(request);
  const { workspace } = await workspaceAccess(text(input.workspaceSlug, 'Workspace', 100), true, true);
  const id = text(input.assetId, 'Media asset ID', 100);
  const asset = await prisma.mediaAsset.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!asset) throw new HttpError(404, 'Media asset not found.');

  // Ensure the asset is not currently referenced by any active Flow, Video, Visual or BrandKit
  const [flowRef, videoRef, visualRef, brandRef] = await Promise.all([
    prisma.flow.findFirst({ where: { workspaceId: workspace.id, status: { not: 'DELETED' }, OR: [{ stepsJson: { contains: asset.url } }, { publishedSnapshotJson: { contains: asset.url } }] }, select: { id: true } }),
    prisma.promptVideo.findFirst({ where: { workspaceId: workspace.id, status: { not: 'DELETED' }, OR: [{ scenesJson: { contains: asset.url } }, { timelineJson: { contains: asset.url } }, { exportsJson: { contains: asset.url } }] }, select: { id: true } }),
    prisma.visualProject.findFirst({ where: { workspaceId: workspace.id, status: { not: 'DELETED' }, visualsJson: { contains: asset.url } }, select: { id: true } }),
    prisma.brandKit.findFirst({ where: { workspaceId: workspace.id, OR: [{ logosJson: { contains: asset.url } }, { photographyJson: { contains: asset.url } }] }, select: { id: true } }),
  ]);
  if (flowRef || videoRef || visualRef || brandRef) {
    throw new HttpError(409, 'This file is still referenced by a project or brand kit. Remove references before deleting.');
  }

  await prisma.mediaAsset.delete({ where: { id: asset.id } });
  if (storageBackendMode() === 'local') {
    const file = await withWorkspaceStorage(workspace.id, () => resolveAssetPath(asset.url)).catch(() => null);
    if (file) await fs.unlink(file).catch(() => undefined);
  }
  return NextResponse.json({ ok: true });
});
