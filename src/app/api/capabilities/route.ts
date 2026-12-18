import { NextResponse } from 'next/server';
import { api, requireUser } from '@/lib/api';
import { isEmailDeliveryConfigured } from '@/lib/email';
import { storageBackendMode } from '@/lib/production-engine/storage';

export const GET = api(async () => {
  await requireUser();
  return NextResponse.json({
    ai: Boolean(process.env.AZURE_OPENAI_ENDPOINT && process.env.AZURE_OPENAI_API_KEY && process.env.AZURE_OPENAI_DEPLOYMENT),
    speech: Boolean(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION),
    email: isEmailDeliveryConfigured(),
    webhooks: true,
    storage: storageBackendMode(),
    billing: false, integrations: false,
  });
});
