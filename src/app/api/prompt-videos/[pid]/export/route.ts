import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, throttle } from '@/lib/api';
import { videoAccess } from '@/lib/assets';
import { generateVideoSrt, renderPromptVideoMp4 } from '@/lib/production-engine/media-renderer';
import { withWorkspaceStorage } from '@/lib/production-engine/storage';
import { createInboxNotification, enforceWorkspaceQuota, recordAuditLog, recordQuotaUsage } from '@/lib/audit';
import { dispatchWorkspaceEvent } from '@/lib/webhooks';

export const POST = api<{ params: Promise<{ pid: string }> }>(async (request, { params }) => {
  const { asset, workspace, user } = await videoAccess((await params).pid, true);
  await throttle(`render:${user.id}`, 10, 3600);
  await enforceWorkspaceQuota(workspace.id, 3);
  const input = await body(request);
  const resolution = input.resolution ?? '1080p';
  const fps = input.fps ?? 30;
  if (!['720p', '1080p'].includes(String(resolution)) || ![30, 60].includes(Number(fps))) {
    throw new HttpError(400, 'Choose 720p or 1080p resolution and 30 or 60 fps.');
  }
  const timeline = JSON.parse(asset.timelineJson);
  if (typeof input.captionsEnabled === 'boolean') {
    timeline.captionsEnabled = input.captionsEnabled;
  }
  const renderInput = { ...asset, timelineJson: JSON.stringify(timeline) };
  const rendered = await withWorkspaceStorage(workspace.id, () => renderPromptVideoMp4(renderInput, resolution as '720p' | '1080p', Number(fps)));
  const exportItem = { id: crypto.randomUUID(), resolution, fps, captionsEnabled: Boolean(timeline.captionsEnabled), status: 'READY', ...rendered, createdAt: new Date().toISOString() };
  const exports = [exportItem, ...JSON.parse(asset.exportsJson)].slice(0, 20);
  const saved = await prisma.promptVideo.updateMany({ where: { id: asset.id, currentVersion: asset.currentVersion }, data: { exportsJson: JSON.stringify(exports) } });
  if (!saved.count) throw new HttpError(409, 'The composition changed while rendering. Render the latest version before publishing.');
  const srt = generateVideoSrt(JSON.parse(asset.scenesJson), JSON.parse(asset.designValuesJson).scenes || {});
  await recordQuotaUsage({ workspaceId: workspace.id, actorEmail: user.email, actionType: 'VIDEO_EXPORT', cost: 3, description: `Rendered ${resolution} MP4 for "${asset.name}"` });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'video.exported', targetType: 'VIDEO', targetId: asset.id, metadata: { resolution, fps, fileSize: rendered.fileSize } });
  await createInboxNotification({ workspaceId: workspace.id, userId: user.id, type: 'EXPORT_READY', title: `Video ready: "${asset.name}"`, body: `${resolution} (${rendered.fileSize}) finished rendering.`, actionUrl: `/prompt-videos/custom/${asset.id}/edit` });
  void dispatchWorkspaceEvent(workspace.id, workspace.name, 'export.completed', { assetType: 'VIDEO', assetId: asset.id, name: asset.name, resolution, fileSize: rendered.fileSize, summary: `Rendered ${resolution} video for "${asset.name}"` });
  return NextResponse.json({ exportItem, exports, srt });
});
