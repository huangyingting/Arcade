import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, text, throttle, workspaceAccess, workspaceQuery } from '@/lib/api';
import { brandKitForWorkspace, brandAccent } from '@/lib/assets';
import { validateSteps } from '@/lib/validation';
import { crawlAndCaptureWebsite } from '@/lib/production-engine/live-crawler';
import { withWorkspaceStorage } from '@/lib/production-engine/storage';
import { capturedSteps, defaultDesign } from '@/lib/content';
import { hiddenTeamIdsForUser, resolveTeamId } from '@/lib/workspace-context';
import { recordAuditLog } from '@/lib/audit';

export const GET = api(async (request) => {
  const { workspace, user, role } = await workspaceAccess(workspaceQuery(request));
  const hiddenTeams = await hiddenTeamIdsForUser(workspace.id, user.id, role);
  const params = new URL(request.url).searchParams;
  const teamSlug = params.get('teamSlug') || '';
  const status = params.get('status') || '';
  const templateOnly = params.get('templateOnly') === '1';
  const where: Record<string, unknown> = {
    workspaceId: workspace.id,
    status: status && ['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(status) ? status : { not: 'DELETED' },
  };
  if (templateOnly) where.isTemplate = true;
  if (teamSlug) {
    const team = await prisma.team.findFirst({ where: { workspaceId: workspace.id, slug: teamSlug }, select: { id: true } });
    where.teamId = team && !hiddenTeams.has(team.id) ? team.id : '__none__';
  }
  const flows = await prisma.flow.findMany({ where, orderBy: { updatedAt: 'desc' }, include: { brandKit: true, team: { select: { id: true, name: true, slug: true } } } });
  return NextResponse.json({ flows: hiddenTeams.size ? flows.filter((f) => !f.teamId || !hiddenTeams.has(f.teamId)) : flows });
});
export const POST = api(async (request) => {
  const input = await body(request);
  const { workspace, user } = await workspaceAccess(text(input.workspaceSlug, 'Workspace', 100), true);
  await throttle(`create:${user.id}`, 30, 3600);
  const brandKit = await brandKitForWorkspace(input.brandKitId, workspace.id);
  const teamId = await resolveTeamId(workspace.id, input.teamId);
  const target = text(input.sourceUrl, 'Source URL', 2000, false);
  const crawl = target ? await withWorkspaceStorage(workspace.id, () => crawlAndCaptureWebsite(target)) : null;
  const steps = input.steps === undefined ? capturedSteps(crawl?.screenshots || []) : input.steps;
  const tags = Array.isArray(input.tags)
    ? input.tags.filter((t): t is string => typeof t === 'string' && Boolean(t.trim())).map((t) => t.trim().slice(0, 40)).slice(0, 20)
    : [];
  const flow = await prisma.flow.create({ data: {
    workspaceId: workspace.id, teamId, createdById: user.id, brandKitId: brandKit?.id,
    isTemplate: Boolean(input.isTemplate),
    tagsJson: JSON.stringify(tags),
    name: input.name ? text(input.name, 'Demo name', 200) : crawl ? `${crawl.hostname} walkthrough` : 'Untitled walkthrough',
    description: crawl?.description || '', thumbnailUrl: crawl?.screenshots[0]?.url || null,
    stepsJson: validateSteps(steps, workspace.id), designJson: JSON.stringify({ ...defaultDesign, primaryColor: brandAccent(brandKit) || defaultDesign.primaryColor }),
  } });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'flow.created', targetType: 'FLOW', targetId: flow.id, metadata: { name: flow.name, teamId } });
  return NextResponse.json({ flow }, { status: 201 });
});
