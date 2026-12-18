import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, HttpError, throttle } from '@/lib/api';
import { visualAccess } from '@/lib/assets';
import { renderVisualCardExport } from '@/lib/production-engine/media-renderer';
import { readAssetBuffer, withWorkspaceStorage, writeAsset } from '@/lib/production-engine/storage';
import { buildZipArchive } from '@/lib/zip';
import { enforceWorkspaceQuota, recordAuditLog, recordQuotaUsage } from '@/lib/audit';
import type { VisualCanvasItem } from '@/types/domain';

export const POST = api<{ params: Promise<{ pid: string }> }>(async (_request, { params }) => {
  const { asset, workspace, user } = await visualAccess((await params).pid, true);
  await throttle(`render:${user.id}`, 10, 3600);
  const visuals: VisualCanvasItem[] = JSON.parse(asset.visualsJson);
  if (!visuals.length) throw new HttpError(400, 'Add at least one canvas before batch exporting.');
  const limited = visuals.slice(0, 20);
  await enforceWorkspaceQuota(workspace.id, Math.max(1, Math.ceil(limited.length / 2)));

  const { fileUrl, fileSize, count } = await withWorkspaceStorage(workspace.id, async () => {
    const entries: Array<{ name: string; data: Uint8Array }> = [];
    for (const [index, visual] of limited.entries()) {
      const rendered = await renderVisualCardExport(visual, 'png');
      const pngBytes = await readAssetBuffer(rendered.fileUrl);
      const slug = `${String(index + 1).padStart(2, '0')}-${visual.platform}-${visual.presetName}-${visual.width}x${visual.height}`
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/-+/g, '-');
      entries.push({ name: `${slug}.png`, data: pngBytes });
    }
    const zipBuffer = buildZipArchive(entries);
    const url = await writeAsset('exports', zipBuffer, 'zip');
    const sizeLabel = zipBuffer.byteLength < 1024 * 1024
      ? `${(zipBuffer.byteLength / 1024).toFixed(1)} KB`
      : `${(zipBuffer.byteLength / (1024 * 1024)).toFixed(2)} MB`;
    return { fileUrl: url, fileSize: sizeLabel, count: entries.length };
  });

  const exportRecord = { id: crypto.randomUUID(), format: 'zip', presetName: `All ${count} canvases (ZIP)`, fileUrl, fileSize, createdAt: new Date().toISOString() };
  const exports = [exportRecord, ...JSON.parse(asset.exportsJson || '[]')].slice(0, 20);
  await prisma.visualProject.update({ where: { id: asset.id }, data: { exportsJson: JSON.stringify(exports) } });
  await recordQuotaUsage({ workspaceId: workspace.id, actorEmail: user.email, actionType: 'VISUAL_BATCH_EXPORT', cost: Math.max(1, Math.ceil(limited.length / 2)), description: `Batch exported ${count} visuals for "${asset.name}"` });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'visual.batch_exported', targetType: 'VISUAL', targetId: asset.id, metadata: { count, fileSize } });
  return NextResponse.json({ status: 'READY', fileUrl, fileSize, count, exports });
});
