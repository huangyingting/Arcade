import { NextResponse } from 'next/server';
import { api, body, HttpError, throttle } from '@/lib/api';
import { flowAccess } from '@/lib/assets';
import { renderFlowVideoOrGif } from '@/lib/production-engine/media-renderer';
import { withWorkspaceStorage } from '@/lib/production-engine/storage';
import { enforceWorkspaceQuota, recordAuditLog, recordQuotaUsage } from '@/lib/audit';
import { dispatchWorkspaceEvent } from '@/lib/webhooks';

export const POST = api<{ params: Promise<{ pid: string }> }>(async (request, { params }) => {
  const { asset, workspace, user } = await flowAccess((await params).pid, true);
  await throttle(`render:${user.id}`, 10, 3600);
  await enforceWorkspaceQuota(workspace.id, 2);
  const input = await body(request);
  if (!['mp4', 'gif'].includes(String(input.format))) throw new HttpError(400, 'Choose MP4 or GIF.');
  const rendered = await withWorkspaceStorage(workspace.id, () => renderFlowVideoOrGif(asset, input.format as 'mp4' | 'gif'));
  await recordQuotaUsage({ workspaceId: workspace.id, actorEmail: user.email, actionType: 'FLOW_EXPORT', cost: 2, description: `Exported ${String(input.format).toUpperCase()} for "${asset.name}"` });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'flow.exported', targetType: 'FLOW', targetId: asset.id, metadata: { format: input.format, fileSize: rendered.fileSize } });
  void dispatchWorkspaceEvent(workspace.id, workspace.name, 'export.completed', { assetType: 'FLOW', assetId: asset.id, name: asset.name, format: input.format, fileSize: rendered.fileSize, summary: `Exported ${String(input.format).toUpperCase()} for "${asset.name}"` });
  return NextResponse.json({ status: 'READY', ...rendered });
});
