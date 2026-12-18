import { NextResponse } from 'next/server';
import { api, HttpError } from '@/lib/api';
import { publishedFlow } from '@/lib/published';
import { checkShareGate } from '@/lib/share-access';
import { prisma } from '@/lib/prisma';

export const GET = api<{ params: Promise<{ id: string }> }>(async (_request, { params }) => {
  const { workspaceId, shareSettingsJson, ...flow } = await publishedFlow((await params).id);
  const gate = await checkShareGate('FLOW', flow.shareId, shareSettingsJson);
  if (!gate.allowed) {
    if (gate.reason === 'expired') throw new HttpError(410, 'This shared demo link has expired.');
    return NextResponse.json({
      locked: true,
      reason: gate.reason,
      name: flow.name,
      shareId: flow.shareId,
      settings: gate.settings,
    });
  }
  const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { privacySettingsJson: true } });
  const settings: { collectViewerAnalytics?: boolean; showCookieBanner?: boolean } = JSON.parse(workspace.privacySettingsJson);
  return NextResponse.json({
    flow: {
      ...flow,
      shareSettings: gate.settings,
      privacy: { enabled: settings.collectViewerAnalytics !== false, requireConsent: settings.showCookieBanner === true },
    },
  });
});
