import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, text, throttle } from '@/lib/api';
import { validateContent, videoAccess } from '@/lib/assets';
import { callAzureOpenAiJson } from '@/lib/production-engine/ai-provider';
import { workspaceMemoryPrompt } from '@/lib/workspace-context';
import { enforceWorkspaceQuota, recordQuotaUsage } from '@/lib/audit';
import { TRANSLATION_LOCALES, type PromptVideoDesignValues } from '@/types/domain';

export const POST = api<{ params: Promise<{ pid: string }> }>(async (request, { params }) => {
  const { asset, workspace, user } = await videoAccess((await params).pid, true);
  await throttle(`ai:${user.id}`, 30, 3600);
  await enforceWorkspaceQuota(workspace.id, 1);
  const input = await body(request);
  const locale = text(input.locale, 'Language', 30);
  const replaceMaster = input.replaceMaster === true;
  if (!['en', ...TRANSLATION_LOCALES.map((l) => l.code)].includes(locale)) throw new HttpError(400, 'Unsupported language.');
  const values: PromptVideoDesignValues = JSON.parse(asset.designValuesJson);
  const memory = await workspaceMemoryPrompt(workspace.id);
  const result = await callAzureOpenAiJson<{ name: string; scenes: Record<string, Record<string, string>> }>(
    `Translate text into ${locale}. Preserve field keys and URLs.${memory}Return JSON {"name":"...","scenes":{...}} using the same scene and field keys.`,
    JSON.stringify({ name: asset.name, scenes: values.scenes }),
    { name: '', scenes: {} },
  );
  const translatedScenes: Record<string, Record<string, string>> = {};
  for (const [sceneId, fields] of Object.entries(values.scenes)) {
    translatedScenes[sceneId] = { ...fields };
    for (const key of Object.keys(fields)) {
      if (key.toLowerCase().includes('url')) continue;
      if (typeof result.data.scenes?.[sceneId]?.[key] !== 'string') throw new HttpError(502, 'The translation is incomplete.');
      translatedScenes[sceneId][key] = text(result.data.scenes[sceneId][key], 'Translated text', 3000, false);
    }
  }
  const translatedName = text(result.data.name, 'Translated title', 200);
  const translations = JSON.parse(asset.translationsJson || '{}');
  translations[locale] = {
    name: translatedName,
    scenes: translatedScenes,
    updatedAt: new Date().toISOString(),
    provider: result.provider,
  };

  const data: Record<string, unknown> = {
    translationsJson: validateContent(translations, workspace.id),
  };
  if (replaceMaster) {
    data.name = translatedName;
    data.designValuesJson = validateContent({ ...values, scenes: translatedScenes }, workspace.id);
    data.currentVersion = { increment: 1 };
    data.exportsJson = '[]';
    data.status = 'DRAFT';
    data.timelineJson = JSON.stringify({ ...JSON.parse(asset.timelineJson), voiceoverTrack: [] });
  }
  const video = await prisma.promptVideo.update({
    where: { id: asset.id },
    data,
    include: { sessions: { orderBy: { versionNumber: 'desc' } } },
  });
  await recordQuotaUsage({ workspaceId: workspace.id, actorEmail: user.email, actionType: 'AI_TRANSLATE_VIDEO', cost: 1, description: `Translated video "${asset.name}" to ${locale}` });
  return NextResponse.json({ video, translations, locale });
});
