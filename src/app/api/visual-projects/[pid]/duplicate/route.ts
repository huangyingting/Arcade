import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, text, throttle } from '@/lib/api';
import { visualAccess } from '@/lib/assets';
import { recordAuditLog } from '@/lib/audit';

export const POST = api<{ params: Promise<{ pid: string }> }>(async (request, { params }) => {
  const { asset, workspace, user } = await visualAccess((await params).pid, true);
  await throttle(`create:${user.id}`, 30, 3600);
  const input = await body(request).catch(() => ({} as Record<string, unknown>));
  const name = typeof input.name === 'string' && input.name.trim()
    ? text(input.name, 'Visual name', 200)
    : `${asset.name} (Copy)`.slice(0, 200);
  const copy = await prisma.visualProject.create({
    data: {
      workspaceId: workspace.id,
      brandKitId: asset.brandKitId,
      createdById: user.id,
      name,
      category: asset.category,
      prompt: asset.prompt,
      sourceFlowId: asset.sourceFlowId,
      status: 'DRAFT',
      isTemplate: false,
      thumbnailUrl: asset.thumbnailUrl,
      visualsJson: asset.visualsJson,
      templatesJson: asset.templatesJson,
      exportsJson: '[]',
    },
  });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'visual.duplicated', targetType: 'VISUAL', targetId: copy.id, metadata: { sourceId: asset.id } });
  return NextResponse.json({ project: copy }, { status: 201 });
});
