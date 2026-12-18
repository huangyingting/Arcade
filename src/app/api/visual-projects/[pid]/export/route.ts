import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, throttle } from '@/lib/api';
import { visualAccess } from '@/lib/assets';
import { renderVisualCardExport } from '@/lib/production-engine/media-renderer';
import { withWorkspaceStorage } from '@/lib/production-engine/storage';
import { enforceWorkspaceQuota, recordAuditLog, recordQuotaUsage } from '@/lib/audit';
import type { VisualCanvasItem } from '@/types/domain';

export const POST = api<{ params: Promise<{ pid: string }> }>(async (request, { params }) => {
  const { asset, workspace, user } = await visualAccess((await params).pid, true);
  await throttle(`render:${user.id}`, 10, 3600);
  await enforceWorkspaceQuota(workspace.id, 1);
  const input = await body(request);
  if (!['png', 'mp4'].includes(String(input.format))) throw new HttpError(400, 'Choose PNG or MP4.');
  const visuals: VisualCanvasItem[] = JSON.parse(asset.visualsJson);
  const visual = visuals.find((v) => v.id === input.visualId);
  if (!visual) throw new HttpError(404, 'Save and select a visual before exporting.');
  const rendered = await withWorkspaceStorage(workspace.id, () => renderVisualCardExport(visual, input.format as 'png' | 'mp4'));
  const exportRecord = { id: crypto.randomUUID(), format: input.format, presetName: `${visual.platform} ${visual.presetName}`, ...rendered, createdAt: new Date().toISOString() };
  const exports = [exportRecord, ...JSON.parse(asset.exportsJson || '[]')].slice(0, 20);
  await prisma.visualProject.update({ where: { id: asset.id }, data: { exportsJson: JSON.stringify(exports) } });
  await recordQuotaUsage({ workspaceId: workspace.id, actorEmail: user.email, actionType: 'VISUAL_EXPORT', cost: 1, description: `Exported ${String(input.format).toUpperCase()} for "${asset.name}"` });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'visual.exported', targetType: 'VISUAL', targetId: asset.id, metadata: { format: input.format, fileSize: rendered.fileSize } });
  return NextResponse.json({ status: 'READY', ...rendered, exports });
});
