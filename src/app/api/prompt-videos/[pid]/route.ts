import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, text } from '@/lib/api';
import { assetStatus, validateContent, videoAccess } from '@/lib/assets';
import { validateVideo } from '@/lib/validation';
import { resolveTeamId } from '@/lib/workspace-context';
import { publicShareSettingsSummary, sanitizeShareSettingsPatch } from '@/lib/share-access';
import { createInboxNotification, recordAuditLog } from '@/lib/audit';
import { dispatchWorkspaceEvent } from '@/lib/webhooks';
import type { VideoTimeline, PromptVideoDesignValues } from '@/types/domain';

type Context = { params: Promise<{ pid: string }> };
export const GET = api<Context>(async (_request, { params }) => {
  const { asset, workspace, role } = await videoAccess((await params).pid);
  const [video, teams] = await Promise.all([
    prisma.promptVideo.findUnique({ where: { id: asset.id }, include: { sessions: { orderBy: { versionNumber: 'desc' } }, brandKit: true } }),
    prisma.team.findMany({ where: { workspaceId: workspace.id }, select: { id: true, name: true, slug: true }, orderBy: { createdAt: 'asc' } }),
  ]);
  return NextResponse.json({
    video: {
      ...video,
      workspace: { slug: workspace.slug },
      role,
      teams,
      shareSettingsSummary: publicShareSettingsSummary(asset.shareSettingsJson),
    },
  });
});
export const PATCH = api<Context>(async (request, { params }) => {
  const { asset, workspace, user } = await videoAccess((await params).pid, true);
  const input = await body(request);
  const data: Record<string, unknown> = {};
  if ('name' in input) data.name = text(input.name, 'Video name', 200);
  if ('teamId' in input) data.teamId = await resolveTeamId(workspace.id, input.teamId);
  if ('isTemplate' in input) data.isTemplate = Boolean(input.isTemplate);
  if ('shareSettings' in input) data.shareSettingsJson = await sanitizeShareSettingsPatch(input.shareSettings, asset.shareSettingsJson);
  for (const [key, kind] of Object.entries({ scenes: 'array', designSchema: 'object', designValues: 'object', timeline: 'object', pronunciation: 'array' }) as [string, 'array' | 'object'][]) {
    if (key in input) data[`${key}Json`] = validateContent(input[key], workspace.id, kind);
  }
  const scenes = input.scenes ?? JSON.parse(asset.scenesJson);
  const values = input.designValues ?? JSON.parse(asset.designValuesJson);
  const timeline = input.timeline ?? JSON.parse(asset.timelineJson);
  validateVideo(scenes, values, timeline, workspace.id);
  if (Array.isArray(scenes)) {
    const totalDur = Math.round(scenes.reduce((sum: number, s: { durationSec?: number }) => sum + Number(s.durationSec || 0), 0));
    if (totalDur > 0) data.durationSec = totalDur;
    const firstThumb = scenes.find((s: { screenshotUrl?: string }) => s.screenshotUrl)?.screenshotUrl || null;
    if (firstThumb !== undefined) data.thumbnailUrl = firstThumb;
  }
  const nextValues: PromptVideoDesignValues = JSON.parse(typeof data.designValuesJson === 'string' ? data.designValuesJson : asset.designValuesJson);
  const nextTimeline: VideoTimeline = JSON.parse(typeof data.timelineJson === 'string' ? data.timelineJson : asset.timelineJson);
  const voices = nextTimeline.voiceoverTrack.filter((clip) => clip.script === nextValues.scenes[clip.sceneId]?.NarrationText);
  if (voices.length !== nextTimeline.voiceoverTrack.length) data.timelineJson = JSON.stringify({ ...nextTimeline, voiceoverTrack: voices });
  if (input.currentVersion !== undefined && input.currentVersion !== asset.currentVersion) throw new HttpError(409, 'This video changed in another session. Reload before saving.');
  const compositionChanged = ['scenesJson', 'designValuesJson', 'timelineJson'].some((key) => key in data && data[key] !== asset[key as keyof typeof asset]);
  if (compositionChanged) {
    data.exportsJson = '[]'; data.status = 'DRAFT'; data.currentVersion = { increment: 1 };
  }
  let didPublish = false;
  let didUnpublish = false;
  if ('status' in input) {
    data.status = assetStatus(input.status);
    if (data.status === 'PUBLISHED') {
      if (compositionChanged || !JSON.parse(asset.exportsJson).some((item: { status: string }) => item.status === 'READY')) {
        throw new HttpError(400, 'Render an up-to-date export before publishing this video.');
      }
      didPublish = true;
    } else if (asset.status === 'PUBLISHED') {
      didUnpublish = true;
    }
  }
  const video = await prisma.promptVideo.update({ where: { id: asset.id, currentVersion: asset.currentVersion }, data, include: { sessions: { orderBy: { versionNumber: 'desc' } }, brandKit: true } });
  if (didPublish) {
    await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'video.published', targetType: 'VIDEO', targetId: video.id, metadata: { name: video.name, shareId: video.shareId } });
    await createInboxNotification({ workspaceId: workspace.id, type: 'ASSET_PUBLISHED', title: `Published "${video.name}"`, body: `${user.name || user.email} published a launch video.`, actionUrl: `/prompt-videos/custom/${video.id}/edit` });
    void dispatchWorkspaceEvent(workspace.id, workspace.name, 'asset.published', { assetType: 'VIDEO', assetId: video.id, name: video.name, shareId: video.shareId, summary: `Published launch video "${video.name}"` });
  } else if (didUnpublish) {
    await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'video.unpublished', targetType: 'VIDEO', targetId: video.id, metadata: { name: video.name } });
    void dispatchWorkspaceEvent(workspace.id, workspace.name, 'asset.unpublished', { assetType: 'VIDEO', assetId: video.id, name: video.name, summary: `Unpublished launch video "${video.name}"` });
  }
  return NextResponse.json({ video: { ...video, shareSettingsSummary: publicShareSettingsSummary(video.shareSettingsJson) } });
});
export const DELETE = api<Context>(async (_request, { params }) => {
  const { asset, workspace, user } = await videoAccess((await params).pid, true);
  await prisma.promptVideo.update({ where: { id: asset.id }, data: { status: 'DELETED' } });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'video.deleted', targetType: 'VIDEO', targetId: asset.id, metadata: { name: asset.name } });
  return NextResponse.json({ ok: true });
});
