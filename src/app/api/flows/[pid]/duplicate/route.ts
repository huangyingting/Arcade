import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, text, throttle } from '@/lib/api';
import { flowAccess } from '@/lib/assets';
import { resolveTeamId } from '@/lib/workspace-context';
import { recordAuditLog } from '@/lib/audit';

export const POST = api<{ params: Promise<{ pid: string }> }>(async (request, { params }) => {
  const { asset, workspace, user } = await flowAccess((await params).pid, true);
  await throttle(`create:${user.id}`, 30, 3600);
  const input = await body(request).catch(() => ({} as Record<string, unknown>));
  const name = typeof input.name === 'string' && input.name.trim()
    ? text(input.name, 'Demo name', 200)
    : `${asset.name} (Copy)`.slice(0, 200);
  const teamId = 'teamId' in input ? await resolveTeamId(workspace.id, input.teamId) : asset.teamId;
  const copy = await prisma.flow.create({
    data: {
      workspaceId: workspace.id,
      teamId,
      folderId: asset.folderId,
      brandKitId: asset.brandKitId,
      createdById: user.id,
      name,
      description: asset.description,
      status: 'DRAFT',
      visibility: 'PRIVATE',
      aspectRatio: asset.aspectRatio,
      thumbnailUrl: asset.thumbnailUrl,
      stepsJson: asset.stepsJson,
      designJson: asset.designJson,
      variablesJson: asset.variablesJson,
      translationsJson: asset.translationsJson,
      menuJson: asset.menuJson,
      tagsJson: asset.tagsJson,
      isTemplate: false,
    },
  });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'flow.duplicated', targetType: 'FLOW', targetId: copy.id, metadata: { sourceId: asset.id } });
  return NextResponse.json({ flow: copy }, { status: 201 });
});
