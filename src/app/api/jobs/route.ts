import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, text, throttle, workspaceAccess, workspaceQuery } from '@/lib/api';
import { enqueueBackgroundJob, type JobType } from '@/lib/jobs';
import { enforceWorkspaceQuota } from '@/lib/audit';

export const GET = api(async (request) => {
  const { workspace } = await workspaceAccess(workspaceQuery(request));
  const assetId = new URL(request.url).searchParams.get('assetId') || '';
  const jobs = await prisma.backgroundJob.findMany({
    where: { workspaceId: workspace.id, ...(assetId ? { assetId } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  return NextResponse.json({ jobs });
});

export const POST = api(async (request) => {
  const input = await body(request);
  const { workspace, user } = await workspaceAccess(text(input.workspaceSlug, 'Workspace', 100), true);
  await throttle(`job:${user.id}`, 30, 3600);
  const type = text(input.type, 'Job type', 40) as JobType;
  if (!['VIDEO_EXPORT', 'FLOW_EXPORT', 'SITE_CAPTURE', 'VISUAL_EXPORT_ALL'].includes(type)) {
    throw new HttpError(400, 'Unsupported background job type.');
  }
  const assetId = text(input.assetId, 'Asset ID', 100);
  const assetType = type === 'VIDEO_EXPORT' ? 'VIDEO' : type === 'VISUAL_EXPORT_ALL' ? 'VISUAL' : 'FLOW';

  // Confirm asset ownership inside this workspace before queueing
  const exists = assetType === 'VIDEO'
    ? await prisma.promptVideo.findFirst({ where: { id: assetId, workspaceId: workspace.id }, select: { id: true } })
    : assetType === 'VISUAL'
      ? await prisma.visualProject.findFirst({ where: { id: assetId, workspaceId: workspace.id }, select: { id: true } })
      : await prisma.flow.findFirst({ where: { id: assetId, workspaceId: workspace.id }, select: { id: true } });
  if (!exists) throw new HttpError(404, 'Asset not found in this workspace.');

  await enforceWorkspaceQuota(workspace.id, type === 'VIDEO_EXPORT' ? 3 : 2);
  const payload = input.payload && typeof input.payload === 'object' && !Array.isArray(input.payload)
    ? (input.payload as Record<string, unknown>)
    : {};
  const job = await enqueueBackgroundJob({ workspaceId: workspace.id, userId: user.id, type, assetType, assetId, payload });
  return NextResponse.json({ job }, { status: 202 });
});
