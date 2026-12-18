import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, text, throttle } from '@/lib/api';
import { flowAccess } from '@/lib/assets';
import { callVisionJson } from '@/lib/production-engine/ai-provider';
import { readScopedAsset } from '@/lib/production-engine/runtime';
import { withWorkspaceStorage } from '@/lib/production-engine/storage';
import { workspaceMemoryPrompt } from '@/lib/workspace-context';
import { enforceWorkspaceQuota, recordAuditLog, recordQuotaUsage } from '@/lib/audit';
import type { AreaOverlay, FlowStep } from '@/types/domain';

function detectImageMime(bytes: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}

export const POST = api<{ params: Promise<{ pid: string }> }>(async (request, { params }) => {
  const { asset, workspace, user } = await flowAccess((await params).pid, true);
  await throttle(`ai:${user.id}`, 30, 3600);
  await enforceWorkspaceQuota(workspace.id, 2);

  const input = await body(request);
  const mode = text(input.mode, 'Vision mode', 30);
  if (!['author', 'redact-pii'].includes(mode)) {
    throw new HttpError(400, 'Choose "author" or "redact-pii".');
  }
  const stepId = text(input.stepId, 'Step ID', 100);
  const steps: FlowStep[] = JSON.parse(asset.stepsJson);
  const stepIndex = steps.findIndex((s) => s.id === stepId);
  if (stepIndex < 0) throw new HttpError(404, 'Step not found.');
  const target = steps[stepIndex];
  if (target.type !== 'IMAGE' || !target.mediaUrl) {
    throw new HttpError(400, 'Select an image step with an uploaded or captured screenshot.');
  }

  const imageBytes = await withWorkspaceStorage(workspace.id, () => readScopedAsset(target.mediaUrl!, undefined, 12 * 1024 * 1024));
  const mime = detectImageMime(imageBytes);
  if (!mime) throw new HttpError(422, 'Vision analysis supports PNG, JPEG, and WebP screenshots.');
  const dataUrl = `data:${mime};base64,${imageBytes.toString('base64')}`;

  if (mode === 'author') {
    const memory = await workspaceMemoryPrompt(workspace.id);
    const extra = text(input.instruction, 'Instruction', 1000, false);
    const result = await callVisionJson<{
      title: string;
      tooltipText: string;
      calloutTitle: string;
      calloutBody: string;
      voiceoverScript: string;
    }>(
      `You are a product walkthrough writer inspecting a real UI screenshot. Describe ONLY what is visibly shown on the screen without inventing metrics or capabilities.${memory}Return strict JSON: {"title":"concise step title (max 80 chars)","tooltipText":"short action label (max 80 chars)","calloutTitle":"key insight heading (max 80 chars)","calloutBody":"1-2 concise sentences (max 240 chars)","voiceoverScript":"natural 1-2 sentence spoken narration (max 400 chars)"}.`,
      `Demo name: ${asset.name}\nCurrent step title: ${target.title}\n${extra ? `User instruction: ${extra}` : 'Write clear onboarding copy grounded in this screenshot.'}`,
      [dataUrl],
    );

    const nextTitle = text(result.data.title || target.title, 'Step title', 200);
    const nextTooltip = text(result.data.tooltipText, 'Tooltip', 500, false);
    const nextCalloutTitle = text(result.data.calloutTitle, 'Callout title', 200, false);
    const nextCalloutBody = text(result.data.calloutBody, 'Callout body', 1000, false);
    const nextVoiceover = text(result.data.voiceoverScript, 'Narration script', 4000, false);

    const updatedStep: FlowStep = {
      ...target,
      title: nextTitle,
      hotspots: target.hotspots.length
        ? target.hotspots.map((h, i) => (i === 0 && nextTooltip ? { ...h, tooltipText: nextTooltip } : h))
        : target.hotspots,
      callouts: nextCalloutTitle
        ? (target.callouts.length
            ? target.callouts.map((c, i) => (i === 0 ? { ...c, title: nextCalloutTitle, body: nextCalloutBody } : c))
            : [{ id: crypto.randomUUID(), x: 0.56, y: 0.14, title: nextCalloutTitle, body: nextCalloutBody, theme: 'light', pointerDirection: 'none', showNavButtons: false, primaryButtonLabel: 'Next' }])
        : target.callouts,
      voiceover: { ...target.voiceover, script: nextVoiceover, audioUrl: undefined, enabled: false },
    };
    const nextSteps = steps.map((s, i) => (i === stepIndex ? updatedStep : s));
    const flow = await prisma.flow.update({
      where: { id: asset.id },
      data: { stepsJson: JSON.stringify(nextSteps), version: { increment: 1 } },
    });
    await recordQuotaUsage({ workspaceId: workspace.id, actorEmail: user.email, actionType: 'AI_VISION_AUTHOR', cost: 2, description: `Vision-authored step "${nextTitle}" in "${asset.name}"` });
    await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'flow.vision_authored', targetType: 'FLOW', targetId: asset.id, metadata: { stepId, model: result.model } });
    return NextResponse.json({ flow, steps: nextSteps, step: updatedStep, provider: result.provider, model: result.model });
  }

  // mode === 'redact-pii'
  const result = await callVisionJson<{
    regions: Array<{ label?: string; x: number; y: number; width: number; height: number }>;
  }>(
    'You are a privacy auditor inspecting a software screenshot for sensitive PII or confidential business data: email addresses, phone numbers, street addresses, credit card numbers, API keys/secrets/tokens, customer names, account IDs, or private revenue/pricing figures. Return strict JSON {"regions":[{"label":"short reason","x":0.1,"y":0.2,"width":0.2,"height":0.05}]} using normalized coordinates in [0, 1] relative to full image width and height. Return {"regions":[]} if no sensitive data is visible.',
    'Locate all visible sensitive PII or confidential values that should be blurred before public sharing.',
    [dataUrl],
  );

  const rawRegions = Array.isArray(result.data.regions) ? result.data.regions.slice(0, 20) : [];
  const addedMasks: AreaOverlay[] = [];
  const labels: string[] = [];
  for (const r of rawRegions) {
    if (!r || typeof r.x !== 'number' || typeof r.y !== 'number' || typeof r.width !== 'number' || typeof r.height !== 'number') continue;
    if (![r.x, r.y, r.width, r.height].every(Number.isFinite)) continue;
    const x = Math.max(0, Math.min(0.98, Number(r.x.toFixed(4))));
    const y = Math.max(0, Math.min(0.98, Number(r.y.toFixed(4))));
    const width = Math.max(0.02, Math.min(1 - x, Number(r.width.toFixed(4))));
    const height = Math.max(0.02, Math.min(1 - y, Number(r.height.toFixed(4))));
    addedMasks.push({ id: crypto.randomUUID(), mode: 'blur', x, y, width, height, intensity: 16 });
    if (typeof r.label === 'string' && r.label.trim()) labels.push(r.label.trim().slice(0, 80));
  }

  const updatedStep: FlowStep = {
    ...target,
    areas: [...(target.areas || []), ...addedMasks].slice(0, 50),
  };
  const nextSteps = steps.map((s, i) => (i === stepIndex ? updatedStep : s));
  const flow = await prisma.flow.update({
    where: { id: asset.id },
    data: { stepsJson: JSON.stringify(nextSteps), version: { increment: 1 } },
  });
  await recordQuotaUsage({ workspaceId: workspace.id, actorEmail: user.email, actionType: 'AI_VISION_PII', cost: 2, description: `Detected ${addedMasks.length} PII region(s) in "${asset.name}"` });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'flow.vision_pii_scan', targetType: 'FLOW', targetId: asset.id, metadata: { stepId, detectedCount: addedMasks.length } });
  return NextResponse.json({
    flow,
    steps: nextSteps,
    step: updatedStep,
    detectedCount: addedMasks.length,
    labels,
    provider: result.provider,
    model: result.model,
  });
});
