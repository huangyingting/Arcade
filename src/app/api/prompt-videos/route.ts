import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, body, HttpError, integer, text, throttle, workspaceAccess, workspaceQuery } from '@/lib/api';
import { brandKitForWorkspace, brandAccent } from '@/lib/assets';
import { crawlAndCaptureWebsite } from '@/lib/production-engine/live-crawler';
import { callAzureOpenAiJson } from '@/lib/production-engine/ai-provider';
import { withWorkspaceStorage } from '@/lib/production-engine/storage';
import { hiddenTeamIdsForUser, resolveTeamId, workspaceMemoryPrompt } from '@/lib/workspace-context';
import { enforceWorkspaceQuota, recordAuditLog, recordQuotaUsage } from '@/lib/audit';
import type { VideoSceneArchetype } from '@/types/domain';

export const GET = api(async (request) => {
  const { workspace, user, role } = await workspaceAccess(workspaceQuery(request));
  const hiddenTeams = await hiddenTeamIdsForUser(workspace.id, user.id, role);
  const videos = await prisma.promptVideo.findMany({ where: { workspaceId: workspace.id, status: { not: 'DELETED' } }, orderBy: { updatedAt: 'desc' } });
  return NextResponse.json({ videos: hiddenTeams.size ? videos.filter((v) => !v.teamId || !hiddenTeams.has(v.teamId)) : videos });
});
export const POST = api(async (request) => {
  const input = await body(request);
  const { workspace, user } = await workspaceAccess(text(input.workspaceSlug, 'Workspace', 100), true);
  const creationMode = input.mode === 'manual' ? 'manual' : 'ai';
  await throttle(`generate:${user.id}`, creationMode === 'manual' ? 30 : 10, 3600);
  if (creationMode === 'ai') await enforceWorkspaceQuota(workspace.id, 3);
  const brandKit = await brandKitForWorkspace(input.brandKitId, workspace.id);
  const teamId = await resolveTeamId(workspace.id, input.teamId);
  const explicitName = text(input.name, 'Video name', 200, false);
  const prompt = text(input.prompt, 'Creative brief', 5000, creationMode === 'ai');
  const durationSec = integer(input.durationSec ?? 30, 'Duration', 5, 120);
  const aspectRatio = text(input.aspectRatio ?? '16:9', 'Aspect ratio', 10);
  if (!['16:9', '9:16', '1:1'].includes(aspectRatio)) throw new HttpError(400, 'Unsupported aspect ratio.');
  const sourceUrl = text(input.sourceUrl, 'Source URL', 2000, false);
  const crawl = sourceUrl ? await withWorkspaceStorage(workspace.id, () => crawlAndCaptureWebsite(sourceUrl)) : null;

  let videoName: string;
  let generatedScenes: { title: string; subtitle: string; narration: string }[];
  let assistantSummary: string;

  if (creationMode === 'manual') {
    videoName = explicitName || crawl?.title || (prompt ? prompt.slice(0, 80) : 'Untitled Launch Video');
    const summaryLine = prompt || crawl?.description || 'Edit this scene headline, supporting copy, and visuals in the inspector.';
    generatedScenes = [
      { title: videoName.slice(0, 80), subtitle: summaryLine.slice(0, 300), narration: '' },
      { title: 'Product spotlight', subtitle: crawl?.headings[0] || 'Upload a screenshot or pick media from your workspace library.', narration: '' },
      { title: 'Get started', subtitle: sourceUrl ? `Explore more at ${sourceUrl}` : 'Add your closing call-to-action.', narration: '' },
    ];
    assistantSummary = 'Created a 3-scene manual storyboard. Add screenshots, customize copy or narration, and preview or render your export.';
  } else {
    const memory = await workspaceMemoryPrompt(workspace.id);
    const generated = await callAzureOpenAiJson<{ name: string; scenes: { title: string; subtitle: string; narration: string }[] }>(
      `You are a product video editor. Create 3 to 8 concise scenes using only the brief, workspace knowledge, and supplied website facts. Never invent metrics, testimonials or claims.${memory}Return JSON {"name":"...", "scenes":[{"title":"...", "subtitle":"...", "narration":"..."}]}. Scene titles must be under 80 characters. No markdown.`,
      JSON.stringify({ prompt, durationSec, brand: brandKit ? { product: JSON.parse(brandKit.productJson), voice: JSON.parse(brandKit.voiceJson) } : null, website: crawl ? { title: crawl.title, description: crawl.description, headings: crawl.headings, paragraphs: crawl.paragraphs } : null }),
      { name: '', scenes: [] },
    );
    if (!generated.data.name || !Array.isArray(generated.data.scenes) || generated.data.scenes.length < 1 || generated.data.scenes.length > 8) {
      throw new HttpError(502, 'The AI provider returned an invalid storyboard. Please retry.');
    }
    videoName = explicitName || text(generated.data.name, 'Video name', 200);
    generatedScenes = generated.data.scenes;
    assistantSummary = `Created ${generatedScenes.length} scenes from your brief using ${generated.model}. Review the copy, generate narration if needed, then render your export.`;
  }

  const sceneDuration = Number((durationSec / generatedScenes.length).toFixed(2));
  const scenes = generatedScenes.map((scene, index) => ({
    sceneId: `scene_${index + 1}`, sceneNumber: index + 1, title: text(scene.title, 'Scene title', 200),
    archetype: (index === 0 ? 'HERO_SPLIT' : index === generatedScenes.length - 1 ? 'END_CARD_CTA' : 'BROWSER_SPOTLIGHT') as VideoSceneArchetype,
    screenshotUrl: crawl?.screenshots[index % crawl.screenshots.length]?.url || '',
    startSec: Number((index * sceneDuration).toFixed(2)), durationSec: sceneDuration,
  }));
  const fields = generatedScenes.map((scene, index) => [
    scenes[index].sceneId,
    { TitleText: scene.title, SubtitleText: text(scene.subtitle, 'Scene description', 1500, false), NarrationText: text(scene.narration, 'Narration', 2000, false), CtaUrl: sourceUrl },
  ]);
  const colors = { BackgroundPrimary: '#24251f', BackgroundSecondary: '#eeece4', TextPrimary: '#faf8ef', TextSecondary: '#bcbbae', AccentPrimary: '#dc7250', AccentSecondary: '#a9b796' };
  if (brandAccent(brandKit)) colors.AccentPrimary = brandAccent(brandKit)!;
  const video = await prisma.promptVideo.create({ data: {
    workspaceId: workspace.id, teamId, createdById: user.id, brandKitId: brandKit?.id,
    name: videoName, prompt: prompt || videoName, sourceUrl: sourceUrl || null,
    aspectRatio, durationSec, thumbnailUrl: scenes[0]?.screenshotUrl || null,
    scenesJson: JSON.stringify(scenes), designValuesJson: JSON.stringify({ colors, scenes: Object.fromEntries(fields) }),
    designSchemaJson: JSON.stringify({
      colors: Object.entries(colors).map(([key, defaultHex]) => ({ key, label: key.replace(/([A-Z])/g, ' $1').trim(), defaultHex })),
      scenes: scenes.map((scene) => ({ ...scene, fields: [
        { key: 'TitleText', label: 'Headline', type: 'text' }, { key: 'SubtitleText', label: 'Supporting copy', type: 'textarea' },
        { key: 'NarrationText', label: 'Narration script', type: 'textarea' }, { key: 'CtaUrl', label: 'Destination', type: 'url' },
      ] })),
    }),
    timelineJson: JSON.stringify({ totalDurationSec: durationSec, fps: 30, scenesTrack: scenes.map((s) => ({ ...s, id: s.sceneId })), voiceoverTrack: [], panZoomTrack: [], musicTrack: [], sfxTrack: [] }),
    sessions: { create: { state: 'COMPLETED', summaryText: 'Storyboard created. Narration and export have not been rendered.', stagesJson: '[]', messagesJson: JSON.stringify([
      ...(prompt ? [{ id: crypto.randomUUID(), role: 'user', content: prompt, createdAt: new Date().toISOString() }] : []),
      { id: crypto.randomUUID(), role: 'assistant', content: assistantSummary, createdAt: new Date().toISOString() },
    ]) } },
  } });
  if (creationMode === 'ai') {
    await recordQuotaUsage({ workspaceId: workspace.id, actorEmail: user.email, actionType: 'AI_STORYBOARD', cost: 3, description: `Generated storyboard "${video.name}"` });
  }
  await recordAuditLog({ workspaceId: workspace.id, actorId: user.id, actorEmail: user.email, action: 'video.created', targetType: 'VIDEO', targetId: video.id, metadata: { name: video.name, mode: creationMode } });
  return NextResponse.json({ video }, { status: 201 });
});
