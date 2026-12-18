import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, text } from '@/lib/api';
import { assetStatus, brandKitForWorkspace, flowAccess, validateContent } from '@/lib/assets';
import { validateDesign, validateSteps } from '@/lib/validation';
import { resolveTeamId } from '@/lib/workspace-context';
import { publicShareSettingsSummary, sanitizeShareSettingsPatch } from '@/lib/share-access';
import { createInboxNotification, recordAuditLog } from '@/lib/audit';
import { dispatchWorkspaceEvent } from '@/lib/webhooks';
import type { FlowStep } from '@/types/domain';

type Context = { params: Promise<{ pid: string }> };

function buildPublishedSnapshot(flow: {
  name: string;
  description: string | null;
  thumbnailUrl: string | null;
  stepsJson: string;
  designJson: string;
  variablesJson: string;
  translationsJson: string;
  menuJson: string;
}) {
  return JSON.stringify({
    name: flow.name,
    description: flow.description,
    thumbnailUrl: flow.thumbnailUrl,
    stepsJson: flow.stepsJson,
    designJson: flow.designJson,
    variablesJson: flow.variablesJson,
    translationsJson: flow.translationsJson,
    menuJson: flow.menuJson,
  });
}

export const GET = api<Context>(async (_request, { params }) => {
  const { asset, workspace, role } = await flowAccess((await params).pid);
  const [versions, teams] = await Promise.all([
    prisma.flowVersion.findMany({
      where: { flowId: asset.id },
      orderBy: { versionNumber: 'desc' },
      take: 20,
      select: { id: true, versionNumber: true, createdAt: true },
    }),
    prisma.team.findMany({
      where: { workspaceId: workspace.id },
      select: { id: true, name: true, slug: true },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  const hasUnpublishedChanges = asset.status === 'PUBLISHED' && Boolean(asset.publishedSnapshotJson) &&
    asset.publishedSnapshotJson !== buildPublishedSnapshot(asset);
  return NextResponse.json({
    flow: {
      ...asset,
      workspace: { slug: workspace.slug, name: workspace.name },
      role,
      teams,
      versions,
      shareSettingsSummary: publicShareSettingsSummary(asset.shareSettingsJson),
      hasUnpublishedChanges,
    },
  });
});

export const PATCH = api<Context>(async (request, { params }) => {
  const { asset, workspace, user } = await flowAccess((await params).pid, true);
  const input = await body(request);

  if (typeof input.expectedVersion === 'number' && input.expectedVersion !== asset.version) {
    throw new HttpError(409, 'This demo was updated in another session. Reload before saving to avoid overwriting changes.', 'version_conflict');
  }

  // Optional restore from saved FlowVersion snapshot
  if (typeof input.restoreVersionId === 'string' && input.restoreVersionId) {
    const version = await prisma.flowVersion.findFirst({ where: { id: input.restoreVersionId, flowId: asset.id } });
    if (!version) throw new HttpError(404, 'Saved version not found.');
    const restored = await prisma.flow.update({
      where: { id: asset.id },
      data: {
        stepsJson: version.stepsJson,
        designJson: version.designJson,
        version: { increment: 1 },
      },
    });
    await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'flow.version_restored', targetType: 'FLOW', targetId: asset.id, metadata: { versionNumber: version.versionNumber } });
    return NextResponse.json({ flow: restored });
  }

  const data: Record<string, unknown> = {};
  if ('name' in input) data.name = text(input.name, 'Demo name', 200);
  if ('description' in input) data.description = text(input.description, 'Description', 4000, false);
  if ('brandKitId' in input) data.brandKitId = (await brandKitForWorkspace(input.brandKitId, workspace.id))?.id ?? null;
  if ('teamId' in input) data.teamId = await resolveTeamId(workspace.id, input.teamId);
  if ('isTemplate' in input) data.isTemplate = Boolean(input.isTemplate);
  if ('folderId' in input) {
    if (!input.folderId) data.folderId = null;
    else {
      const folder = await prisma.folder.findFirst({ where: { id: text(input.folderId, 'Folder', 100), workspaceId: workspace.id } });
      if (!folder) throw new HttpError(400, 'Choose a folder from this workspace.');
      data.folderId = folder.id;
    }
  }
  if ('shareSettings' in input) {
    data.shareSettingsJson = await sanitizeShareSettingsPatch(input.shareSettings, asset.shareSettingsJson);
  }
  if ('visibility' in input) {
    if (!['PUBLIC', 'LINK_ONLY', 'PRIVATE'].includes(String(input.visibility))) throw new HttpError(400, 'Invalid visibility.');
    data.visibility = input.visibility;
  }
  for (const [key, kind] of Object.entries({ steps: 'array', design: 'object', variables: 'array', translations: 'object', menu: 'object', tags: 'array' }) as [string, 'array' | 'object'][]) {
    if (key in input) data[`${key}Json`] = validateContent(input[key], workspace.id, kind);
  }
  if ('steps' in input) data.stepsJson = validateSteps(input.steps, workspace.id);
  if (typeof data.stepsJson === 'string') {
    const steps: FlowStep[] = JSON.parse(data.stepsJson);
    data.thumbnailUrl = steps.find((step) => step.type === 'IMAGE' && step.mediaUrl)?.mediaUrl || null;
  }
  if ('design' in input) data.designJson = validateDesign(input.design, workspace.id);
  if ('translations' in input && 'status' in input) throw new HttpError(400, 'Use the translation endpoint to generate validated translations.');

  const stepsChanged = typeof data.stepsJson === 'string' && data.stepsJson !== asset.stepsJson;
  if (stepsChanged && !('translations' in input) && input.preserveTranslations !== true) {
    // Only invalidate draft translations when steps change; published snapshot retains its own copy until republished.
    data.translationsJson = '{}';
  }

  let didPublish = false;
  let didUnpublish = false;
  const nextStatus = 'status' in input ? assetStatus(input.status) : undefined;
  const draftOnly = input.draftOnly === true;
  const touchesSnapshotField = ['name', 'description', 'steps', 'design', 'variables', 'menu'].some((k) => k in input);
  const shouldUpdateLiveSnapshot = nextStatus === 'PUBLISHED'
    || input.publishSnapshot === true
    || (asset.status === 'PUBLISHED' && nextStatus === undefined && !draftOnly && touchesSnapshotField);

  if (nextStatus) {
    data.status = nextStatus;
    if (nextStatus === 'PUBLISHED') {
      const stepsToPublish = input.steps ?? JSON.parse(asset.stepsJson);
      validateSteps(stepsToPublish, workspace.id, true);
      data.visibility = input.visibility || (asset.visibility === 'PRIVATE' ? 'LINK_ONLY' : asset.visibility);
      didPublish = true;
    } else if (asset.status === 'PUBLISHED') {
      data.publishedSnapshotJson = null;
      didUnpublish = true;
    }
  }

  const nextState = {
    name: typeof data.name === 'string' ? data.name : asset.name,
    description: 'description' in data ? (data.description as string | null) : asset.description,
    thumbnailUrl: 'thumbnailUrl' in data ? (data.thumbnailUrl as string | null) : asset.thumbnailUrl,
    stepsJson: typeof data.stepsJson === 'string' ? data.stepsJson : asset.stepsJson,
    designJson: typeof data.designJson === 'string' ? data.designJson : asset.designJson,
    variablesJson: typeof data.variablesJson === 'string' ? data.variablesJson : asset.variablesJson,
    translationsJson: typeof data.translationsJson === 'string' ? data.translationsJson : asset.translationsJson,
    menuJson: typeof data.menuJson === 'string' ? data.menuJson : asset.menuJson,
  };

  if (shouldUpdateLiveSnapshot) {
    validateSteps(JSON.parse(nextState.stepsJson), workspace.id, true);
    data.publishedSnapshotJson = buildPublishedSnapshot(nextState);
    data.publishedAt = new Date();
  }

  const contentMutated = stepsChanged || (typeof data.designJson === 'string' && data.designJson !== asset.designJson);
  data.version = { increment: 1 };

  const flow = await prisma.$transaction(async (tx) => {
    const updated = await tx.flow.update({ where: { id: asset.id }, data });
    if (contentMutated || shouldUpdateLiveSnapshot) {
      await tx.flowVersion.create({
        data: {
          flowId: asset.id,
          versionNumber: updated.version,
          stepsJson: updated.stepsJson,
          designJson: updated.designJson,
        },
      });
    }
    return updated;
  });

  if (didPublish || input.publishSnapshot === true) {
    await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'flow.published', targetType: 'FLOW', targetId: flow.id, metadata: { name: flow.name, shareId: flow.shareId } });
    await createInboxNotification({ workspaceId: workspace.id, type: 'ASSET_PUBLISHED', title: `Published "${flow.name}"`, body: `${user.name || user.email} published an interactive walkthrough.`, actionUrl: `/flows/${flow.id}/edit` });
    void dispatchWorkspaceEvent(workspace.id, workspace.name, 'asset.published', { assetType: 'FLOW', assetId: flow.id, name: flow.name, shareId: flow.shareId, summary: `Published interactive demo "${flow.name}"` });
  } else if (didUnpublish) {
    await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'flow.unpublished', targetType: 'FLOW', targetId: flow.id, metadata: { name: flow.name } });
    void dispatchWorkspaceEvent(workspace.id, workspace.name, 'asset.unpublished', { assetType: 'FLOW', assetId: flow.id, name: flow.name, summary: `Unpublished interactive demo "${flow.name}"` });
  }

  const hasUnpublishedChanges = flow.status === 'PUBLISHED' && Boolean(flow.publishedSnapshotJson) &&
    flow.publishedSnapshotJson !== buildPublishedSnapshot(flow);

  return NextResponse.json({
    flow: {
      ...flow,
      shareSettingsSummary: publicShareSettingsSummary(flow.shareSettingsJson),
      hasUnpublishedChanges,
    },
  });
});

export const PUT = PATCH;
export const DELETE = api<Context>(async (_request, { params }) => {
  const { asset, workspace, user } = await flowAccess((await params).pid, true);
  await prisma.flow.update({ where: { id: asset.id }, data: { status: 'DELETED', visibility: 'PRIVATE', publishedSnapshotJson: null } });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'flow.deleted', targetType: 'FLOW', targetId: asset.id, metadata: { name: asset.name } });
  return NextResponse.json({ ok: true });
});
