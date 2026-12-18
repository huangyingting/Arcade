import { NextResponse } from 'next/server';
import { api, HttpError } from '@/lib/api';
import { publishedVideo } from '@/lib/published';
import { checkShareGate } from '@/lib/share-access';

export const GET = api<{ params: Promise<{ id: string }> }>(async (_request, { params }) => {
  const { workspaceId: _ws, shareSettingsJson, ...video } = await publishedVideo((await params).id);
  const gate = await checkShareGate('VIDEO', video.shareId, shareSettingsJson);
  if (!gate.allowed) {
    if (gate.reason === 'expired') throw new HttpError(410, 'This shared video link has expired.');
    return NextResponse.json({ locked: true, reason: gate.reason, name: video.name, shareId: video.shareId, settings: gate.settings });
  }
  return NextResponse.json({ video: { ...video, shareSettings: gate.settings } });
});
