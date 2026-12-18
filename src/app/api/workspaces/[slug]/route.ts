import fs from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, integer, jsonField, text, workspaceAccess } from '@/lib/api';
import { assetStatus } from '@/lib/assets';
import { assertTeamAssetVisible, hiddenTeamIdsForUser } from '@/lib/workspace-context';
import { storageBackendMode, storageRoot } from '@/lib/production-engine/storage';

type Context = { params: Promise<{ slug: string }> };
const safeMemberUser = { id: true, name: true, email: true, image: true } as const;

export const GET = api<Context>(async (_request, { params }) => {
  const { slug } = await params;
  const { workspace, role, user } = await workspaceAccess(slug);
  const admin = ['OWNER', 'ADMIN'].includes(role);
  const hiddenTeams = await hiddenTeamIdsForUser(workspace.id, user.id, role);
  const data = await prisma.workspace.findUnique({
    where: { id: workspace.id },
    include: {
      members: { include: { user: { select: safeMemberUser } } },
      teams: { include: { members: { include: { user: { select: safeMemberUser } } }, folders: true } },
      folders: true, brandKits: { orderBy: { createdAt: 'desc' } },
      flows: { orderBy: { updatedAt: 'desc' } }, promptVideos: { orderBy: { updatedAt: 'desc' } },
      visualProjects: { orderBy: { updatedAt: 'desc' } }, collections: { orderBy: { updatedAt: 'desc' } },
      leads: admin ? { orderBy: { createdAt: 'desc' }, take: 200 } : false,
      analyticsEvents: { orderBy: { createdAt: 'desc' }, take: 200 },
      creditTransactions: admin ? { orderBy: { createdAt: 'desc' }, take: 100 } : false,
      memories: { orderBy: { createdAt: 'desc' } },
      connectors: { select: { id: true, name: true, provider: true, status: true, lastSyncAt: true } },
      integrations: { select: { id: true, provider: true, status: true } },
      customLinks: true,
      notifications: { where: { OR: [{ userId: null }, { userId: user.id }] }, orderBy: { createdAt: 'desc' }, take: 100 },
    },
  });
  const filtered = data && hiddenTeams.size ? {
    ...data,
    teams: data.teams.filter((t) => !hiddenTeams.has(t.id)),
    flows: data.flows.filter((f) => !f.teamId || !hiddenTeams.has(f.teamId)),
    promptVideos: data.promptVideos.filter((v) => !v.teamId || !hiddenTeams.has(v.teamId)),
  } : data;
  return NextResponse.json({ workspace: { ...filtered, role }, user });
});

export const PATCH = api<Context>(async (request, { params }) => {
  const { slug } = await params;
  const input = await body(request);
  const onlyInboxMark = Object.keys(input).every((k) => ['markNotificationReadId', 'markAllNotificationsRead'].includes(k));
  const adminKeys = ['name', 'slug', 'privacySettings', 'translationSettings', 'pronunciationRules', 'syntheticVoices', 'advancedSettings', 'monthlyCreditsQuota', 'resetUsedCredits', 'updateTeamVisibility'];
  const needsAdmin = adminKeys.some((key) => key in input);
  const { workspace, user, role } = await workspaceAccess(slug, !onlyInboxMark, needsAdmin);
  const data: {
    name?: string; slug?: string; privacySettingsJson?: string; translationSettingsJson?: string;
    pronunciationRulesJson?: string; monthlyCreditsQuota?: number; usedCreditsThisCycle?: number;
  } = {};
  if ('name' in input) data.name = text(input.name, 'Workspace name', 100);
  if ('slug' in input) {
    const next = text(input.slug, 'Workspace URL', 64);
    if (!/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(next) || ['create', 'admin'].includes(next)) throw new HttpError(400, 'Invalid workspace URL.');
    data.slug = next;
  }
  if ('monthlyCreditsQuota' in input) data.monthlyCreditsQuota = integer(input.monthlyCreditsQuota, 'Monthly quota', 0, 1_000_000);
  if (input.resetUsedCredits === true) data.usedCreditsThisCycle = 0;
  if ('privacySettings' in input) {
    jsonField(input.privacySettings, 'object');
    const settings = input.privacySettings as Record<string, unknown>;
    if (settings.retentionDays !== undefined) integer(settings.retentionDays, 'Retention days', 1, 730);
    if (settings.collectViewerAnalytics !== undefined && typeof settings.collectViewerAnalytics !== 'boolean') throw new HttpError(400, 'Analytics collection must be enabled or disabled.');
    data.privacySettingsJson = JSON.stringify({ ...JSON.parse(workspace.privacySettingsJson), ...settings });
  }
  if ('translationSettings' in input) data.translationSettingsJson = jsonField(input.translationSettings, 'object');
  if ('pronunciationRules' in input) data.pronunciationRulesJson = jsonField(input.pronunciationRules, 'array', 100);
  if ('advancedSettings' in input || 'syntheticVoices' in input || 'toggleConnectorId' in input || 'toggleIntegrationId' in input || 'newCustomLink' in input) {
    throw new HttpError(501, 'This integration is not configured. Contact your deployment administrator.');
  }
  await prisma.$transaction(async (tx) => {
    if (input.newMemory) {
      const memory = input.newMemory as Record<string, unknown>;
      await tx.workspaceMemory.create({ data: {
        workspaceId: workspace.id, category: text(memory.category, 'Category', 80),
        title: text(memory.title, 'Title', 200), content: text(memory.content, 'Content', 10000), source: 'Manual entry',
      } });
    }
    if (input.deleteMemoryId) await tx.workspaceMemory.deleteMany({ where: { id: text(input.deleteMemoryId, 'Memory', 100), workspaceId: workspace.id } });
    if (input.markNotificationReadId || input.markAllNotificationsRead) await tx.inboxNotification.updateMany({
      where: { workspaceId: workspace.id, OR: [{ userId: null }, { userId: user.id }], ...(input.markNotificationReadId ? { id: text(input.markNotificationReadId, 'Notification', 100) } : {}) },
      data: { isRead: true },
    });
    if (input.createTeamName) {
      const name = text(input.createTeamName, 'Team name', 80);
      const teamSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      if (!teamSlug) throw new HttpError(400, 'Team name needs at least one letter or number.');
      const visibility = input.createTeamVisibility === 'TEAM_ONLY' ? 'TEAM_ONLY' : 'WORKSPACE';
      await tx.team.create({ data: { workspaceId: workspace.id, name, slug: teamSlug, visibility, members: { create: { userId: user.id } } } });
    }
    if (input.updateTeamVisibility) {
      const patch = input.updateTeamVisibility as Record<string, unknown>;
      const teamId = text(patch.teamId, 'Team ID', 100);
      const visibility = patch.visibility === 'TEAM_ONLY' ? 'TEAM_ONLY' : patch.visibility === 'WORKSPACE' ? 'WORKSPACE' : '';
      if (!visibility) throw new HttpError(400, 'Choose WORKSPACE or TEAM_ONLY visibility.');
      const res = await tx.team.updateMany({ where: { id: teamId, workspaceId: workspace.id, isPersonal: false }, data: { visibility } });
      if (!res.count) throw new HttpError(404, 'Team not found or visibility cannot be changed on Personal library.');
    }
    if (input.createFolderName) {
      const name = text(input.createFolderName, 'Folder name', 80);
      await tx.folder.create({ data: { workspaceId: workspace.id, name } });
    }
    if (input.deleteFolderId) {
      await tx.folder.deleteMany({ where: { id: text(input.deleteFolderId, 'Folder', 100), workspaceId: workspace.id } });
    }
    if (input.assetTemplateToggle) {
      const toggle = input.assetTemplateToggle as Record<string, unknown>;
      const id = text(toggle.assetId, 'Asset ID', 100);
      const isTemplate = Boolean(toggle.isTemplate);
      const where = { id, workspaceId: workspace.id };
      if (toggle.assetType === 'FLOW') {
        const found = await tx.flow.findFirst({ where, select: { teamId: true } });
        if (!found) throw new HttpError(404, 'Asset not found.');
        await assertTeamAssetVisible(workspace.id, found.teamId, user.id, role);
      } else if (toggle.assetType === 'VIDEO') {
        const found = await tx.promptVideo.findFirst({ where, select: { teamId: true } });
        if (!found) throw new HttpError(404, 'Asset not found.');
        await assertTeamAssetVisible(workspace.id, found.teamId, user.id, role);
      }
      const result = toggle.assetType === 'FLOW' ? await tx.flow.updateMany({ where, data: { isTemplate } })
        : toggle.assetType === 'VIDEO' ? await tx.promptVideo.updateMany({ where, data: { isTemplate } })
        : toggle.assetType === 'VISUAL' ? await tx.visualProject.updateMany({ where, data: { isTemplate } })
        : toggle.assetType === 'COLLECTION' ? await tx.collection.updateMany({ where, data: { isTemplate } }) : null;
      if (!result?.count) throw new HttpError(404, 'Asset not found.');
    }
    if (input.assetStatusChange) {
      const change = input.assetStatusChange as Record<string, unknown>;
      const id = text(change.assetId, 'Asset ID', 100);
      const status = assetStatus(change.status);
      if (status === 'PUBLISHED') throw new HttpError(400, 'Publish from the asset editor after reviewing its content.');
      const where = { id, workspaceId: workspace.id };
      if (change.assetType === 'FLOW') {
        const found = await tx.flow.findFirst({ where, select: { teamId: true } });
        if (!found) throw new HttpError(404, 'Asset not found.');
        await assertTeamAssetVisible(workspace.id, found.teamId, user.id, role);
      } else if (change.assetType === 'VIDEO') {
        const found = await tx.promptVideo.findFirst({ where, select: { teamId: true } });
        if (!found) throw new HttpError(404, 'Asset not found.');
        await assertTeamAssetVisible(workspace.id, found.teamId, user.id, role);
      }
      const result = change.assetType === 'FLOW' ? await tx.flow.updateMany({ where, data: { status, ...(status !== 'DRAFT' ? { publishedSnapshotJson: null } : {}) } })
        : change.assetType === 'VIDEO' ? await tx.promptVideo.updateMany({ where, data: { status } })
        : change.assetType === 'VISUAL' ? await tx.visualProject.updateMany({ where, data: { status } })
        : change.assetType === 'COLLECTION' ? await tx.collection.updateMany({ where, data: { status } }) : null;
      if (!result?.count) throw new HttpError(404, 'Asset not found.');
    }
    if (Object.keys(data).length) await tx.workspace.update({ where: { id: workspace.id }, data });
  });
  return GET(new Request(request.url), { params: Promise.resolve({ slug: data.slug || slug }) });
});

export const DELETE = api<Context>(async (request, { params }) => {
  const { slug } = await params;
  const { workspace, role } = await workspaceAccess(slug, true, true);
  if (role !== 'OWNER') {
    throw new HttpError(403, 'Only the workspace owner can delete this workspace.');
  }
  const input = await body(request);
  const confirmSlug = text(input.confirmSlug, 'Confirmation workspace address', 100);
  if (confirmSlug !== workspace.slug) {
    throw new HttpError(400, `Type "${workspace.slug}" exactly to confirm permanent deletion.`);
  }
  await prisma.workspace.delete({ where: { id: workspace.id } });
  if (storageBackendMode() === 'local' && /^[a-zA-Z0-9_-]{1,100}$/.test(workspace.id)) {
    const root = storageRoot();
    const wsDir = path.join(root, workspace.id);
    if (wsDir.startsWith(`${root}${path.sep}`)) {
      await fs.rm(wsDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
  return NextResponse.json({ ok: true });
});
