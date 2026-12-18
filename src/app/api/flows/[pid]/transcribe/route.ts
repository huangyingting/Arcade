import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, text, throttle } from '@/lib/api';
import { flowAccess } from '@/lib/assets';
import { transcribeWorkspaceMedia, type TranscriptSegment } from '@/lib/production-engine/ai-provider';
import { extractVideoKeyframes } from '@/lib/production-engine/media-renderer';
import { withWorkspaceStorage } from '@/lib/production-engine/storage';
import { blankStep } from '@/lib/content';
import { indexMediaAsset } from '@/lib/workspace-context';
import { enforceWorkspaceQuota, recordAuditLog, recordQuotaUsage } from '@/lib/audit';
import type { FlowStep } from '@/types/domain';

function groupTranscriptBeats(segments: TranscriptSegment[], maxSteps = 10): TranscriptSegment[] {
  if (segments.length <= maxSteps) return segments;
  const groupSize = Math.ceil(segments.length / maxSteps);
  const grouped: TranscriptSegment[] = [];
  for (let i = 0; i < segments.length; i += groupSize) {
    const chunk = segments.slice(i, i + groupSize);
    grouped.push({
      start: chunk[0].start,
      end: chunk[chunk.length - 1].end,
      text: chunk.map((c) => c.text).join(' ').trim().slice(0, 2000),
    });
  }
  return grouped;
}

export const POST = api<{ params: Promise<{ pid: string }> }>(async (request, { params }) => {
  const { asset, workspace, user } = await flowAccess((await params).pid, true);
  await throttle(`stt:${user.id}`, 15, 3600);
  const input = await body(request);
  const mode = text(input.mode ?? 'caption', 'Transcription mode', 30);
  if (!['caption', 'split-steps'].includes(mode)) {
    throw new HttpError(400, 'Choose "caption" or "split-steps".');
  }
  const stepId = text(input.stepId, 'Step ID', 100);
  const language = text(input.language, 'Language', 20, false) || undefined;
  const steps: FlowStep[] = JSON.parse(asset.stepsJson);
  const stepIndex = steps.findIndex((s) => s.id === stepId);
  if (stepIndex < 0) throw new HttpError(404, 'Step not found.');
  const target = steps[stepIndex];
  if (target.type !== 'VIDEO' || !target.mediaUrl) {
    throw new HttpError(400, 'Select a video (MP4) step before transcribing.');
  }

  const cost = mode === 'split-steps' ? 3 : 2;
  await enforceWorkspaceQuota(workspace.id, cost);

  const transcript = await withWorkspaceStorage(workspace.id, () =>
    transcribeWorkspaceMedia(target.mediaUrl!, { language }),
  );
  if (!transcript.text && !transcript.segments.length) {
    throw new HttpError(422, 'No spoken words were detected in this video.');
  }

  if (mode === 'caption') {
    const updatedStep: FlowStep = {
      ...target,
      voiceover: { ...target.voiceover, script: transcript.text.slice(0, 10000) },
    };
    const nextSteps = steps.map((s, i) => (i === stepIndex ? updatedStep : s));
    const flow = await prisma.flow.update({
      where: { id: asset.id },
      data: { stepsJson: JSON.stringify(nextSteps), version: { increment: 1 } },
    });
    await recordQuotaUsage({ workspaceId: workspace.id, actorEmail: user.email, actionType: 'STT_TRANSCRIBE', cost, description: `Transcribed video step in "${asset.name}"` });
    await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'flow.video_transcribed', targetType: 'FLOW', targetId: asset.id, metadata: { stepId, provider: transcript.provider } });
    return NextResponse.json({ flow, steps: nextSteps, transcript });
  }

  // mode === 'split-steps': group transcript beats, extract real FFmpeg PNG keyframes, and create IMAGE steps
  const beats = groupTranscriptBeats(transcript.segments, 10);
  const midpoints = beats.map((seg) => Number(((seg.start + seg.end) / 2).toFixed(2)));
  const frameUrls = await withWorkspaceStorage(workspace.id, () =>
    extractVideoKeyframes(target.mediaUrl!, midpoints),
  );

  const createdSteps: FlowStep[] = [];
  for (const [i, beat] of beats.entries()) {
    const url = frameUrls[i];
    await indexMediaAsset({
      workspaceId: workspace.id,
      createdById: user.id,
      kind: 'captures',
      url,
      filename: `video-split-step-${i + 1}.png`,
      mimeType: 'image/png',
      sizeBytes: 0,
    });
    const firstSentence = beat.text.split(/[.!?。！？]/)[0]?.trim() || `Step ${i + 1}`;
    createdSteps.push({
      ...blankStep(steps.length + i),
      title: firstSentence.slice(0, 120) || `Step ${i + 1}`,
      mediaUrl: url,
      type: 'IMAGE',
      voiceover: { enabled: false, script: beat.text.slice(0, 4000), voiceId: 'ava-natural', speed: 1 },
    });
  }

  const nextSteps = [...steps, ...createdSteps].map((s, idx) => ({ ...s, order: idx }));
  const flow = await prisma.flow.update({
    where: { id: asset.id },
    data: {
      stepsJson: JSON.stringify(nextSteps),
      thumbnailUrl: asset.thumbnailUrl || frameUrls[0] || null,
      version: { increment: 1 },
    },
  });
  await recordQuotaUsage({ workspaceId: workspace.id, actorEmail: user.email, actionType: 'STT_SPLIT_VIDEO', cost, description: `Auto-split video into ${createdSteps.length} steps in "${asset.name}"` });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'flow.video_split_steps', targetType: 'FLOW', targetId: asset.id, metadata: { stepId, createdSteps: createdSteps.length } });
  return NextResponse.json({ flow, steps: nextSteps, createdStepsCount: createdSteps.length, transcript });
});
