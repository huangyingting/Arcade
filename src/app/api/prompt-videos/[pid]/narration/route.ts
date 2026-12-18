import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, text, throttle } from '@/lib/api';
import { videoAccess } from '@/lib/assets';
import { recommendedVoiceForLocale, synthesizeSpeechAudio } from '@/lib/production-engine/ai-provider';
import { withWorkspaceStorage } from '@/lib/production-engine/storage';
import { enforceWorkspaceQuota, recordQuotaUsage } from '@/lib/audit';
import type { VideoTimeline, PromptVideoDesignValues } from '@/types/domain';

export const POST = api<{ params: Promise<{ pid: string }> }>(async (request, { params }) => {
  const { asset, workspace, user } = await videoAccess((await params).pid, true);
  await throttle(`tts:${user.id}`, 30, 3600);
  const input = await body(request);
  const sceneId = text(input.sceneId, 'Scene', 100);
  const locale = typeof input.locale === 'string' && input.locale ? input.locale : undefined;
  const voiceId = typeof input.voiceId === 'string' && input.voiceId ? input.voiceId : recommendedVoiceForLocale(locale);
  const values: PromptVideoDesignValues = JSON.parse(asset.designValuesJson);
  const timeline: VideoTimeline = JSON.parse(asset.timelineJson);
  const rules: { word: string; replacement: string }[] = JSON.parse(workspace.pronunciationRulesJson);

  const targets = sceneId === 'ALL'
    ? timeline.scenesTrack.filter((clip) => Boolean(values.scenes[clip.id]?.NarrationText?.trim()))
    : timeline.scenesTrack.filter((clip) => clip.id === sceneId);
  if (!targets.length) throw new HttpError(400, 'Add a narration script to at least one scene first.');

  await enforceWorkspaceQuota(workspace.id, targets.length);
  const generated = [];
  for (const clip of targets) {
    const script = values.scenes[clip.id]?.NarrationText;
    if (!script) continue;
    const speech = await withWorkspaceStorage(workspace.id, () => synthesizeSpeechAudio(script, voiceId, rules, locale));
    timeline.voiceoverTrack = [...timeline.voiceoverTrack.filter((v) => v.sceneId !== clip.id), {
      id: crypto.randomUUID(), sceneId: clip.id, sceneNumber: clip.sceneNumber, startSec: clip.startSec,
      endSec: clip.startSec + clip.durationSec, script, voiceId,
      voiceName: speech.neuralVoice || 'Azure Speech', speed: 1, volume: 1, audioUrl: speech.audioUrl,
    }];
    generated.push({ sceneId: clip.id, ...speech });
  }
  const video = await prisma.promptVideo.update({
    where: { id: asset.id },
    data: { timelineJson: JSON.stringify(timeline), exportsJson: '[]', status: 'DRAFT', currentVersion: { increment: 1 } },
  });
  await recordQuotaUsage({ workspaceId: workspace.id, actorEmail: user.email, actionType: 'SPEECH_VIDEO', cost: generated.length, description: `Synthesized ${generated.length} narration clip(s) for "${asset.name}"` });
  return NextResponse.json({ video, speech: generated[0], generated });
});
