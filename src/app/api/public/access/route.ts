import { NextResponse } from 'next/server';
import { api, body, HttpError, text, throttle } from '@/lib/api';
import { publishedCollection, publishedFlow, publishedVideo } from '@/lib/published';
import { SHARE_ACCESS_COOKIE, verifyShareUnlock } from '@/lib/share-access';

export const POST = api(async (request) => {
  const input = await body(request);
  const assetType = text(input.assetType, 'Asset type', 20).toUpperCase();
  const shareId = text(input.shareId, 'Share ID', 100);
  if (!['FLOW', 'VIDEO', 'COLLECTION'].includes(assetType)) throw new HttpError(400, 'Invalid asset type.');
  await throttle(`share-unlock:${assetType}:${shareId}`, 20, 900);

  const asset = assetType === 'FLOW'
    ? await publishedFlow(shareId)
    : assetType === 'VIDEO'
      ? await publishedVideo(shareId)
      : await publishedCollection(shareId);

  const { cookieValue } = await verifyShareUnlock({
    assetType: assetType as 'FLOW' | 'VIDEO' | 'COLLECTION',
    shareId,
    settingsRaw: asset.shareSettingsJson,
    password: typeof input.password === 'string' ? input.password : undefined,
    email: typeof input.email === 'string' ? input.email : undefined,
  });

  const secure = (process.env.NEXTAUTH_URL || '').startsWith('https://');
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SHARE_ACCESS_COOKIE, cookieValue, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure,
    maxAge: 86400,
  });
  return response;
});
