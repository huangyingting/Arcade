import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, text, throttle } from '@/lib/api';
import { videoAccess } from '@/lib/assets';
import { recordAuditLog } from '@/lib/audit';

export const POST = api<{ params: Promise<{ pid: string }> }>(async (request, { params }) => {
  const { asset, workspace, user } = await videoAccess((await params).pid, true);
  await throttle(`create:${user.id}`, 30, 3600);
  const input = await body(request).catch(() => ({} as Record<string, unknown>));
  const name = typeof input.name === 'string' && input.name.trim()
    ? text(input.name, 'Video name', 200)
    : `${asset.name} (Copy)`.slice(0, 200);
  const copy = await prisma.promptVideo.create({
    data: {
      workspaceId: workspace.id,
      teamId: asset.teamId,
      brandKitId: asset.brandKitId,
      createdById: user.id,
      name,
      prompt: asset.prompt,
      sourceUrl: asset.sourceUrl,
      aspectRatio: asset.aspectRatio,
      durationSec: asset.durationSec,
      fps: asset.fps,
      status: 'DRAFT',
      isTemplate: false,
      thumbnailUrl: asset.thumbnailUrl,
      scenesJson: asset.scenesJson,
      designSchemaJson: asset.designSchemaJson,
      designValuesJson: asset.designValuesJson,
      timelineJson: asset.timelineJson,
      pronunciationJson: asset.pronunciationJson,
      translationsJson: asset.translationsJson,
      exportsJson: '[]',
    },
  });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'video.duplicated', targetType: 'VIDEO', targetId: copy.id, metadata: { sourceId: asset.id } });
  return NextResponse.json({ video: copy }, { status: 201 });
});
