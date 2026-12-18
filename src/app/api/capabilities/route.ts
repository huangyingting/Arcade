import { NextResponse } from 'next/server';
import { api, requireUser } from '@/lib/api';
import { isEmailDeliveryConfigured } from '@/lib/email';
import { storageBackendMode } from '@/lib/production-engine/storage';
import { getActiveAiProvider, getActiveSpeechProvider, getActiveSttProvider } from '@/lib/production-engine/ai-provider';

export const GET = api(async () => {
  await requireUser();
  const ai = getActiveAiProvider();
  const speech = getActiveSpeechProvider();
  const stt = getActiveSttProvider();
  return NextResponse.json({
    ai: Boolean(ai),
    aiProvider: ai?.provider ?? null,
    aiModel: ai?.model ?? null,
    vision: Boolean(ai),
    speech: Boolean(speech),
    speechProvider: speech,
    stt: Boolean(stt),
    sttProvider: stt,
    email: isEmailDeliveryConfigured(),
    webhooks: true,
    storage: storageBackendMode(),
    billing: false,
    integrations: false,
  });
});
