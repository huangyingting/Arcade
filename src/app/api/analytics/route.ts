import { randomUUID, createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, integer, text, throttle, workspaceAccess, workspaceQuery } from '@/lib/api';
import { publishedCollection, publishedFlow, publishedVideo } from '@/lib/published';
import { checkShareGate } from '@/lib/share-access';
import type { FlowStep } from '@/types/domain';

function rangeSince(range: string | null): Date | null {
  const now = Date.now();
  if (range === '7d') return new Date(now - 7 * 86_400_000);
  if (range === '30d') return new Date(now - 30 * 86_400_000);
  if (range === '90d') return new Date(now - 90 * 86_400_000);
  return null;
}

export const GET = api(async (request) => {
  const { workspace } = await workspaceAccess(workspaceQuery(request));
  const params = new URL(request.url).searchParams;
  const range = params.get('range') || '30d';
  const assetId = params.get('assetId') || '';
  const since = rangeSince(range);

  const eventWhere: Prisma.AnalyticsEventWhereInput = {
    workspaceId: workspace.id,
    ...(since ? { createdAt: { gte: since } } : {}),
    ...(assetId ? { assetId } : {}),
  };
  const leadWhere: Prisma.LeadCaptureWhereInput = {
    workspaceId: workspace.id,
    ...(since ? { createdAt: { gte: since } } : {}),
    ...(assetId ? { flowId: assetId } : {}),
  };

  const [events, allInRange, flows, videos, collections, leads, totalEventsCount, totalViewsCount, totalCompletionsCount, totalLeadsCount] = await Promise.all([
    prisma.analyticsEvent.findMany({ where: eventWhere, orderBy: { createdAt: 'desc' }, take: 200 }),
    prisma.analyticsEvent.findMany({
      where: eventWhere,
      select: { assetType: true, assetId: true, visitorId: true, eventType: true, stepIndex: true, durationMs: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 10_000,
    }),
    prisma.flow.findMany({
      where: { workspaceId: workspace.id, status: { not: 'DELETED' } },
      select: { id: true, name: true, viewsCount: true, completionsCount: true, shareId: true, stepsJson: true },
    }),
    prisma.promptVideo.findMany({
      where: { workspaceId: workspace.id, status: { not: 'DELETED' } },
      select: { id: true, name: true, viewsCount: true, shareId: true },
    }),
    prisma.collection.findMany({
      where: { workspaceId: workspace.id, status: { not: 'DELETED' } },
      select: { id: true, name: true, viewsCount: true, shareId: true },
    }),
    prisma.leadCapture.findMany({ where: leadWhere, select: { id: true, flowId: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 500 }),
    prisma.analyticsEvent.count({ where: eventWhere }),
    prisma.analyticsEvent.count({ where: { ...eventWhere, eventType: 'VIEW' } }),
    prisma.analyticsEvent.count({ where: { ...eventWhere, eventType: 'COMPLETED' } }),
    prisma.leadCapture.count({ where: leadWhere }),
  ]);

  // Daily trend buckets
  const dailyMap = new Map<string, { date: string; views: number; completions: number; plays: number; leads: number }>();
  for (const ev of allInRange) {
    const day = ev.createdAt.toISOString().slice(0, 10);
    const bucket = dailyMap.get(day) || { date: day, views: 0, completions: 0, plays: 0, leads: 0 };
    if (ev.eventType === 'VIEW') bucket.views++;
    else if (ev.eventType === 'COMPLETED') bucket.completions++;
    else if (ev.eventType === 'PLAY') bucket.plays++;
    dailyMap.set(day, bucket);
  }
  for (const lead of leads) {
    const day = lead.createdAt.toISOString().slice(0, 10);
    const bucket = dailyMap.get(day) || { date: day, views: 0, completions: 0, plays: 0, leads: 0 };
    bucket.leads++;
    dailyMap.set(day, bucket);
  }
  const daily = [...dailyMap.values()].sort((a, b) => a.date.localeCompare(b.date));

  // Step drop-off funnel for a selected flow (or most viewed flow if none selected)
  const targetFlow = assetId
    ? flows.find((f) => f.id === assetId)
    : flows.slice().sort((a, b) => b.viewsCount - a.viewsCount)[0];

  const stepFunnel: Array<{ stepIndex: number; title: string; viewers: number; avgDurationMs: number; retentionPct: number }> = [];
  if (targetFlow) {
    const parsedSteps: FlowStep[] = (() => { try { return JSON.parse(targetFlow.stepsJson); } catch { return []; } })();
    const flowEvents = allInRange.filter((ev) => ev.assetType === 'FLOW' && ev.assetId === targetFlow.id);
    const stepVisitors = new Map<number, Set<string>>();
    const stepDurations = new Map<number, { total: number; count: number }>();
    for (const ev of flowEvents) {
      const idx = ev.stepIndex ?? 0;
      if (!stepVisitors.has(idx)) stepVisitors.set(idx, new Set());
      stepVisitors.get(idx)!.add(ev.visitorId);
      if (ev.durationMs > 0) {
        const cur = stepDurations.get(idx) || { total: 0, count: 0 };
        cur.total += ev.durationMs;
        cur.count++;
        stepDurations.set(idx, cur);
      }
    }
    const baseViewers = Math.max(1, stepVisitors.get(0)?.size || 0);
    for (const [idx, step] of parsedSteps.entries()) {
      const viewers = stepVisitors.get(idx)?.size || 0;
      const dur = stepDurations.get(idx);
      stepFunnel.push({
        stepIndex: idx,
        title: step.title || `Step ${idx + 1}`,
        viewers,
        avgDurationMs: dur && dur.count ? Math.round(dur.total / dur.count) : 0,
        retentionPct: stepVisitors.get(0)?.size ? Math.min(100, Math.round((viewers / baseViewers) * 100)) : 0,
      });
    }
  }

  return NextResponse.json({
    range,
    totals: {
      events: totalEventsCount,
      views: totalViewsCount,
      completions: totalCompletionsCount,
      leads: totalLeadsCount,
      uniqueVisitors: new Set(allInRange.map((e) => e.visitorId)).size,
      completionRatePct: totalViewsCount > 0 ? Math.min(100, Math.round((totalCompletionsCount / totalViewsCount) * 100)) : 0,
    },
    daily,
    funnelAsset: targetFlow ? { id: targetFlow.id, name: targetFlow.name } : null,
    stepFunnel,
    events,
    flows: flows.map(({ stepsJson: _s, ...f }) => f),
    videos,
    collections,
    leads,
  });
});

export const POST = api(async (request) => {
  const input = await body(request);
  const assetType = typeof input.assetType === 'string' && ['FLOW', 'VIDEO', 'COLLECTION'].includes(input.assetType.toUpperCase())
    ? (input.assetType.toUpperCase() as 'FLOW' | 'VIDEO' | 'COLLECTION')
    : 'FLOW';
  const shareId = text(input.assetId, 'Published asset', 100);
  const eventType = String(input.eventType);

  let workspaceId = '';
  let resolvedId = '';
  let assetTitle = '';
  let maxStepIndex = 0;

  let shareSettingsJson = '{}';

  if (assetType === 'FLOW') {
    const flow = await publishedFlow(shareId);
    workspaceId = flow.workspaceId;
    resolvedId = flow.id;
    assetTitle = flow.name;
    shareSettingsJson = flow.shareSettingsJson;
    const steps: unknown[] = JSON.parse(flow.stepsJson);
    maxStepIndex = Math.max(0, steps.length - 1);
    if (!['VIEW', 'STEP_VIEW', 'COMPLETED'].includes(eventType)) throw new HttpError(400, 'Invalid event type.');
  } else if (assetType === 'VIDEO') {
    const video = await publishedVideo(shareId);
    workspaceId = video.workspaceId;
    resolvedId = video.id;
    assetTitle = video.name;
    shareSettingsJson = video.shareSettingsJson;
    if (!['VIEW', 'PLAY', 'COMPLETED'].includes(eventType)) throw new HttpError(400, 'Invalid event type.');
  } else {
    const collection = await publishedCollection(shareId);
    workspaceId = collection.workspaceId;
    resolvedId = collection.id;
    assetTitle = collection.name;
    shareSettingsJson = collection.shareSettingsJson;
    if (!['VIEW', 'ITEM_CLICK'].includes(eventType)) throw new HttpError(400, 'Invalid event type.');
  }

  const gate = await checkShareGate(assetType, shareId, shareSettingsJson);
  if (!gate.allowed) {
    throw new HttpError(gate.reason === 'expired' ? 410 : 403, gate.reason === 'expired' ? 'This shared link has expired.' : 'Unlock this shared story before recording activity.');
  }

  const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
  const privacy = JSON.parse(workspace.privacySettingsJson);
  if (privacy.collectViewerAnalytics === false || request.headers.get('dnt') === '1') return new NextResponse(null, { status: 204 });
  if (privacy.showCookieBanner === true && input.consent !== true) return new NextResponse(null, { status: 204 });

  const jar = await cookies();
  const stored = jar.get('showreel-visitor')?.value;
  const visitorId = stored && /^[a-f0-9-]{36}$/.test(stored) ? stored : randomUUID();
  await throttle(`view:${createHash('sha256').update(resolvedId + visitorId).digest('hex')}`, 200, 3600);

  const stepIndex = assetType === 'FLOW' ? integer(input.stepIndex ?? 0, 'Step index', 0, maxStepIndex) : 0;
  const durationMs = integer(input.durationMs ?? 0, 'Duration', 0, 3_600_000);
  if (assetType === 'FLOW' && eventType === 'COMPLETED' && stepIndex !== maxStepIndex) {
    throw new HttpError(400, 'Complete the final step first.');
  }
  const ua = request.headers.get('user-agent') || '';
  const deviceType = /Mobile|Android|iPhone/i.test(ua) ? 'Mobile' : /iPad|Tablet/i.test(ua) ? 'Tablet' : 'Desktop';

  const dedupeKey = ['VIEW', 'COMPLETED', 'PLAY'].includes(eventType)
    ? createHash('sha256').update(`${assetType}:${resolvedId}:${visitorId}:${eventType}:${Math.floor(Date.now() / 86_400_000)}`).digest('hex')
    : null;

  try {
    await prisma.$transaction(async (tx) => {
      await tx.analyticsEvent.create({
        data: {
          workspaceId,
          assetType,
          assetId: resolvedId,
          assetTitle,
          visitorId,
          deviceType,
          eventType,
          stepIndex,
          durationMs,
          dedupeKey,
        },
      });
      if (assetType === 'FLOW') {
        if (eventType === 'VIEW') await tx.flow.update({ where: { id: resolvedId }, data: { viewsCount: { increment: 1 } } });
        if (eventType === 'COMPLETED' && stepIndex === maxStepIndex) await tx.flow.update({ where: { id: resolvedId }, data: { completionsCount: { increment: 1 } } });
      } else if (assetType === 'VIDEO' && eventType === 'VIEW') {
        await tx.promptVideo.update({ where: { id: resolvedId }, data: { viewsCount: { increment: 1 } } });
      } else if (assetType === 'COLLECTION' && eventType === 'VIEW') {
        await tx.collection.update({ where: { id: resolvedId }, data: { viewsCount: { increment: 1 } } });
      }
    });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' && dedupeKey)) throw error;
  }

  const secure = (process.env.NEXTAUTH_URL || '').startsWith('https://');
  const response = NextResponse.json({ ok: true });
  response.cookies.set('showreel-visitor', visitorId, { httpOnly: true, sameSite: 'lax', path: '/', secure, maxAge: 86400 });
  return response;
});
