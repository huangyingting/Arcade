import { NextResponse } from 'next/server';
import { api, body, text, throttle, workspaceAccess } from '@/lib/api';
import { synthesizeSpeechAudio } from '@/lib/production-engine/ai-provider';
import { withWorkspaceStorage } from '@/lib/production-engine/storage';
import { enforceWorkspaceQuota, recordQuotaUsage } from '@/lib/audit';
import { indexMediaAsset } from '@/lib/workspace-context';

export const POST = api(async (request) => {
  const input = await body(request);
  const { workspace, user } = await workspaceAccess(text(input.workspaceSlug, 'Workspace', 100), true);
  await throttle(`tts:${user.id}`, 30, 3600);
  await enforceWorkspaceQuota(workspace.id, 1);
  const rules: { word: string; replacement: string }[] = JSON.parse(workspace.pronunciationRulesJson);
  const result = await withWorkspaceStorage(workspace.id, () => synthesizeSpeechAudio(
    text(input.script, 'Narration script', 10000), text(input.voiceId ?? 'ava-natural', 'Voice', 100),
    rules, input.locale ? text(input.locale, 'Language', 30) : undefined,
  ));
  await indexMediaAsset({
    workspaceId: workspace.id,
    createdById: user.id,
    kind: 'audio',
    url: result.audioUrl,
    filename: `narration-${result.xmlLang}.mp3`,
    mimeType: 'audio/mpeg',
    sizeBytes: 0,
  });
  await recordQuotaUsage({ workspaceId: workspace.id, actorEmail: user.email, actionType: 'SPEECH_TTS', cost: 1, description: `Synthesized neural narration (${result.xmlLang})` });
  return NextResponse.json({ ...result, ok: true });
});
