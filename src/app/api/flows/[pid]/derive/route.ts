import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, text, throttle } from '@/lib/api';
import { brandAccent, brandKitForWorkspace, flowAccess } from '@/lib/assets';
import { callAzureOpenAiJson } from '@/lib/production-engine/ai-provider';
import { workspaceMemoryPrompt } from '@/lib/workspace-context';
import { enforceWorkspaceQuota, recordAuditLog, recordQuotaUsage } from '@/lib/audit';
import { VISUAL_SIZE_PRESETS, type FlowStep, type VideoSceneArchetype, type VisualCanvasItem } from '@/types/domain';

export const POST = api<{ params: Promise<{ pid: string }> }>(async (request, { params }) => {
  const { asset, workspace, user } = await flowAccess((await params).pid, true);
  await throttle(`create:${user.id}`, 30, 3600);
  const input = await body(request);
  const target = text(input.target, 'Derivation target', 20);
  if (!['video', 'visuals'].includes(target)) throw new HttpError(400, 'Choose video or visuals.');

  const steps: FlowStep[] = JSON.parse(asset.stepsJson);
  if (!steps.length) throw new HttpError(400, 'Add at least one step to this walkthrough before deriving new assets.');
  const brandKit = await brandKitForWorkspace(asset.brandKitId, workspace.id);
  const accent = brandAccent(brandKit) || '#b95030';
  const enhanceWithAi = input.enhanceWithAi === true;

  if (target === 'video') {
    const selected = steps.slice(0, 8);
    let sceneDrafts = selected.map((step) => ({
      title: step.chapter?.title || step.title || asset.name,
      subtitle: step.chapter?.subtitle || step.callouts[0]?.body || step.hotspots[0]?.tooltipText || asset.description || '',
      narration: step.voiceover?.script || step.callouts[0]?.body || step.title,
      screenshotUrl: step.mediaUrl || '',
    }));

    if (enhanceWithAi) {
      await enforceWorkspaceQuota(workspace.id, 2);
      const memory = await workspaceMemoryPrompt(workspace.id);
      const refined = await callAzureOpenAiJson<{ scenes: { title: string; subtitle: string; narration: string }[] }>(
        `Turn these product walkthrough steps into concise, high-impact launch video scenes without inventing claims.${memory}Return JSON {"scenes":[{"title":"...","subtitle":"...","narration":"..."}]} with exact count ${sceneDrafts.length}.`,
        JSON.stringify({ demoName: asset.name, scenes: sceneDrafts.map(({ title, subtitle, narration }) => ({ title, subtitle, narration })) }),
      );
      if (refined.data.scenes?.length === sceneDrafts.length) {
        sceneDrafts = sceneDrafts.map((d, i) => ({
          ...d,
          title: text(refined.data.scenes[i].title, 'Scene title', 200),
          subtitle: text(refined.data.scenes[i].subtitle, 'Scene subtitle', 1500, false),
          narration: text(refined.data.scenes[i].narration, 'Narration', 2000, false),
        }));
      }
      await recordQuotaUsage({ workspaceId: workspace.id, actorEmail: user.email, actionType: 'AI_DERIVE_VIDEO', cost: 2, description: `Derived launch video from "${asset.name}"` });
    }

    const durationSec = Math.min(60, Math.max(15, sceneDrafts.length * 5));
    const perScene = Number((durationSec / sceneDrafts.length).toFixed(2));
    const scenes = sceneDrafts.map((s, index) => ({
      sceneId: `scene_${index + 1}`,
      sceneNumber: index + 1,
      title: s.title.slice(0, 200),
      archetype: (index === 0 ? 'HERO_SPLIT' : index === sceneDrafts.length - 1 ? 'END_CARD_CTA' : 'BROWSER_SPOTLIGHT') as VideoSceneArchetype,
      screenshotUrl: s.screenshotUrl,
      startSec: Number((index * perScene).toFixed(2)),
      durationSec: perScene,
    }));
    const totalDurationSec = Number(scenes.reduce((sum, s) => sum + s.durationSec, 0).toFixed(2));
    const colors = {
      BackgroundPrimary: '#24251f',
      BackgroundSecondary: '#eeece4',
      TextPrimary: '#faf8ef',
      TextSecondary: '#bcbbae',
      AccentPrimary: accent,
      AccentSecondary: '#a9b796',
    };
    const sceneFields = Object.fromEntries(
      sceneDrafts.map((s, index) => [
        scenes[index].sceneId,
        { TitleText: s.title.slice(0, 200), SubtitleText: s.subtitle.slice(0, 1500), NarrationText: s.narration.slice(0, 2000), CtaUrl: '' },
      ]),
    );

    const video = await prisma.promptVideo.create({
      data: {
        workspaceId: workspace.id,
        teamId: asset.teamId,
        brandKitId: brandKit?.id,
        createdById: user.id,
        name: `${asset.name} — Launch film`.slice(0, 200),
        prompt: `Derived from interactive demo "${asset.name}" (${steps.length} steps).`,
        aspectRatio: '16:9',
        durationSec: Math.round(totalDurationSec),
        thumbnailUrl: scenes.find((s) => s.screenshotUrl)?.screenshotUrl || asset.thumbnailUrl,
        scenesJson: JSON.stringify(scenes),
        designValuesJson: JSON.stringify({ colors, scenes: sceneFields }),
        designSchemaJson: JSON.stringify({
          colors: Object.entries(colors).map(([key, defaultHex]) => ({ key, label: key.replace(/([A-Z])/g, ' $1').trim(), defaultHex })),
          scenes: scenes.map((scene) => ({
            ...scene,
            fields: [
              { key: 'TitleText', label: 'Headline', type: 'text' },
              { key: 'SubtitleText', label: 'Supporting copy', type: 'textarea' },
              { key: 'NarrationText', label: 'Narration script', type: 'textarea' },
              { key: 'CtaUrl', label: 'Destination', type: 'url' },
            ],
          })),
        }),
        timelineJson: JSON.stringify({
          totalDurationSec,
          fps: 30,
          scenesTrack: scenes.map((s) => ({ ...s, id: s.sceneId })),
          voiceoverTrack: [],
          panZoomTrack: [],
          musicTrack: [],
          sfxTrack: [],
        }),
      },
    });
    await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'flow.derived_video', targetType: 'VIDEO', targetId: video.id, metadata: { sourceFlowId: asset.id } });
    return NextResponse.json({ video }, { status: 201 });
  }

  // target === 'visuals'
  const imageSteps = steps.filter((s) => s.type === 'IMAGE' && s.mediaUrl);
  const chosenPresets = VISUAL_SIZE_PRESETS.slice(0, 4);
  const visuals: VisualCanvasItem[] = chosenPresets.map((preset, index) => {
    const sourceStep = imageSteps[index % Math.max(1, imageSteps.length)] || steps[0];
    return {
      id: crypto.randomUUID(),
      presetId: preset.id,
      platform: preset.platform,
      presetName: preset.name,
      width: preset.width,
      height: preset.height,
      templateId: 'split',
      isAnimated: false,
      showLogo: false,
      backgroundType: 'color',
      backgroundImageUrl: '',
      headline: (sourceStep.chapter?.title || sourceStep.title || asset.name).slice(0, 300),
      subheadline: (sourceStep.chapter?.subtitle || sourceStep.callouts[0]?.body || asset.description || '').slice(0, 1000),
      ctaLabel: 'Explore the walkthrough',
      screenshotUrl: sourceStep.mediaUrl || '',
      backgroundColor: '#24251f',
      headlineColor: '#faf8ef',
      ctaBgColor: accent,
      ctaTextColor: '#ffffff',
      showShadows: true,
    };
  });

  const project = await prisma.visualProject.create({
    data: {
      workspaceId: workspace.id,
      brandKitId: brandKit?.id,
      createdById: user.id,
      sourceFlowId: asset.id,
      name: `${asset.name} — Campaign visuals`.slice(0, 200),
      prompt: `Derived from interactive demo "${asset.name}".`,
      thumbnailUrl: imageSteps[0]?.mediaUrl || asset.thumbnailUrl,
      visualsJson: JSON.stringify(visuals),
    },
  });
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'flow.derived_visuals', targetType: 'VISUAL', targetId: project.id, metadata: { sourceFlowId: asset.id } });
  return NextResponse.json({ project }, { status: 201 });
});
