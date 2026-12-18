import { prisma } from '@/lib/prisma';
import { HttpError } from '@/lib/api';
import { renderFlowVideoOrGif, renderPromptVideoMp4, renderVisualCardExport, generateVideoSrt } from '@/lib/production-engine/media-renderer';
import { crawlAndCaptureWebsite } from '@/lib/production-engine/live-crawler';
import { readAssetBuffer, withWorkspaceStorage, writeAsset } from '@/lib/production-engine/storage';
import { capturedSteps } from '@/lib/content';
import { buildZipArchive } from '@/lib/zip';
import { createInboxNotification, recordAuditLog, recordQuotaUsage } from '@/lib/audit';
import { dispatchWorkspaceEvent } from '@/lib/webhooks';
import type { VisualCanvasItem } from '@/types/domain';

export type JobType = 'VIDEO_EXPORT' | 'FLOW_EXPORT' | 'SITE_CAPTURE' | 'VISUAL_EXPORT_ALL';

const maxConcurrent = Math.max(1, Math.min(4, Number(process.env.SHOWREEL_MAX_CONCURRENT_JOBS || 2)));
const activeJobs = new Set<string>();

async function updateProgress(jobId: string, progress: number, phase: string) {
  await prisma.backgroundJob.update({
    where: { id: jobId },
    data: { progress: Math.max(0, Math.min(100, progress)), phase: phase.slice(0, 120) },
  }).catch(() => undefined);
}

async function runJob(jobId: string) {
  const job = await prisma.backgroundJob.findUnique({
    where: { id: jobId },
    include: { workspace: { select: { id: true, name: true, slug: true } }, user: { select: { id: true, email: true } } },
  });
  if (!job || job.status !== 'QUEUED') return;

  const claimed = await prisma.backgroundJob.updateMany({
    where: { id: job.id, status: 'QUEUED' },
    data: { status: 'RUNNING', startedAt: new Date(), attempts: { increment: 1 }, progress: 10, phase: 'Preparing assets' },
  });
  if (!claimed.count) return;

  try {
    const input = JSON.parse(job.inputJson || '{}') as Record<string, unknown>;
    let result: Record<string, unknown> = {};

    if (job.type === 'VIDEO_EXPORT') {
      const video = await prisma.promptVideo.findFirst({ where: { id: job.assetId, workspaceId: job.workspaceId } });
      if (!video) throw new HttpError(404, 'Video not found.');
      const resolution = input.resolution === '720p' ? '720p' : '1080p';
      const fps = Number(input.fps) === 60 ? 60 : 30;
      const timeline = JSON.parse(video.timelineJson);
      if (typeof input.captionsEnabled === 'boolean') timeline.captionsEnabled = input.captionsEnabled;
      await updateProgress(job.id, 35, `Rendering ${resolution} frames & audio`);
      const rendered = await withWorkspaceStorage(job.workspaceId, () =>
        renderPromptVideoMp4({ ...video, timelineJson: JSON.stringify(timeline) }, resolution, fps),
      );
      await updateProgress(job.id, 85, 'Finalizing video export');
      const exportItem = { id: crypto.randomUUID(), resolution, fps, captionsEnabled: Boolean(timeline.captionsEnabled), status: 'READY', ...rendered, createdAt: new Date().toISOString() };
      const exports = [exportItem, ...JSON.parse(video.exportsJson)].slice(0, 20);
      await prisma.promptVideo.updateMany({ where: { id: video.id, currentVersion: video.currentVersion }, data: { exportsJson: JSON.stringify(exports) } });
      const srt = generateVideoSrt(JSON.parse(video.scenesJson), JSON.parse(video.designValuesJson).scenes || {});
      result = { exportItem, exports, srt };
      await recordQuotaUsage({ workspaceId: job.workspaceId, actorEmail: job.user.email, actionType: 'VIDEO_EXPORT', cost: 3, description: `Rendered ${resolution} MP4 for "${video.name}"` });
      await recordAuditLog({ workspaceId: job.workspaceId, actorId: job.userId, actorEmail: job.user.email, action: 'video.exported', targetType: 'VIDEO', targetId: video.id, metadata: { resolution, fps, fileSize: rendered.fileSize, jobId: job.id } });
      await createInboxNotification({ workspaceId: job.workspaceId, userId: job.userId, type: 'JOB_SUCCEEDED', title: `Video export ready: "${video.name}"`, body: `${resolution} MP4 (${rendered.fileSize}) finished rendering.`, actionUrl: `/prompt-videos/custom/${video.id}/edit` });
      void dispatchWorkspaceEvent(job.workspaceId, job.workspace.name, 'export.completed', { assetType: 'VIDEO', assetId: video.id, name: video.name, resolution, fileSize: rendered.fileSize, summary: `Rendered ${resolution} video for "${video.name}"` });
    } else if (job.type === 'FLOW_EXPORT') {
      const flow = await prisma.flow.findFirst({ where: { id: job.assetId, workspaceId: job.workspaceId } });
      if (!flow) throw new HttpError(404, 'Walkthrough not found.');
      const format = input.format === 'gif' ? 'gif' : 'mp4';
      await updateProgress(job.id, 40, `Encoding ${format.toUpperCase()} walkthrough`);
      const rendered = await withWorkspaceStorage(job.workspaceId, () => renderFlowVideoOrGif(flow, format));
      result = { format, ...rendered };
      await recordQuotaUsage({ workspaceId: job.workspaceId, actorEmail: job.user.email, actionType: 'FLOW_EXPORT', cost: 2, description: `Exported ${format.toUpperCase()} for "${flow.name}"` });
      await createInboxNotification({ workspaceId: job.workspaceId, userId: job.userId, type: 'JOB_SUCCEEDED', title: `Walkthrough ${format.toUpperCase()} ready: "${flow.name}"`, body: `Export (${rendered.fileSize}) is ready to download.`, actionUrl: `/flows/${flow.id}/edit` });
      void dispatchWorkspaceEvent(job.workspaceId, job.workspace.name, 'export.completed', { assetType: 'FLOW', assetId: flow.id, name: flow.name, format, fileSize: rendered.fileSize, summary: `Exported ${format.toUpperCase()} for "${flow.name}"` });
    } else if (job.type === 'SITE_CAPTURE') {
      const flow = await prisma.flow.findFirst({ where: { id: job.assetId, workspaceId: job.workspaceId } });
      if (!flow) throw new HttpError(404, 'Walkthrough not found.');
      const url = String(input.url || '');
      await updateProgress(job.id, 30, 'Capturing website screenshots');
      const crawl = await withWorkspaceStorage(job.workspaceId, () => crawlAndCaptureWebsite(url));
      const existing = JSON.parse(flow.stepsJson);
      const steps = [...existing, ...capturedSteps(crawl.screenshots, existing.length)];
      await prisma.flow.update({
        where: { id: flow.id },
        data: { stepsJson: JSON.stringify(steps), thumbnailUrl: flow.thumbnailUrl || crawl.screenshots[0]?.url || null, version: { increment: 1 } },
      });
      result = { capturedPages: crawl.screenshots.length, steps };
      await createInboxNotification({ workspaceId: job.workspaceId, userId: job.userId, type: 'JOB_SUCCEEDED', title: `Website capture complete: "${flow.name}"`, body: `Added ${crawl.screenshots.length} screenshot step(s) from ${crawl.hostname}.`, actionUrl: `/flows/${flow.id}/edit` });
    } else if (job.type === 'VISUAL_EXPORT_ALL') {
      const project = await prisma.visualProject.findFirst({ where: { id: job.assetId, workspaceId: job.workspaceId } });
      if (!project) throw new HttpError(404, 'Visual project not found.');
      const visuals: VisualCanvasItem[] = JSON.parse(project.visualsJson).slice(0, 20);
      if (!visuals.length) throw new HttpError(400, 'Add at least one canvas before batch exporting.');
      const archive = await withWorkspaceStorage(job.workspaceId, async () => {
        const entries: Array<{ name: string; data: Uint8Array }> = [];
        for (const [index, visual] of visuals.entries()) {
          await updateProgress(job.id, 15 + Math.round(((index + 1) / visuals.length) * 70), `Rendering canvas ${index + 1}/${visuals.length}`);
          const rendered = await renderVisualCardExport(visual, 'png');
          const pngBytes = await readAssetBuffer(rendered.fileUrl);
          const slug = `${String(index + 1).padStart(2, '0')}-${visual.platform}-${visual.presetName}-${visual.width}x${visual.height}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
          entries.push({ name: `${slug}.png`, data: pngBytes });
        }
        const zipBuf = buildZipArchive(entries);
        const fileUrl = await writeAsset('exports', zipBuf, 'zip');
        const fileSize = zipBuf.byteLength < 1024 * 1024 ? `${(zipBuf.byteLength / 1024).toFixed(1)} KB` : `${(zipBuf.byteLength / (1024 * 1024)).toFixed(2)} MB`;
        return { fileUrl, fileSize, count: entries.length };
      });
      const record = { id: crypto.randomUUID(), format: 'zip', presetName: `All ${archive.count} canvases (ZIP)`, ...archive, createdAt: new Date().toISOString() };
      const exports = [record, ...JSON.parse(project.exportsJson || '[]')].slice(0, 20);
      await prisma.visualProject.update({ where: { id: project.id }, data: { exportsJson: JSON.stringify(exports) } });
      result = { ...archive, exports };
      await createInboxNotification({ workspaceId: job.workspaceId, userId: job.userId, type: 'JOB_SUCCEEDED', title: `Visual bundle ready: "${project.name}"`, body: `${archive.count} canvases packaged (${archive.fileSize}).`, actionUrl: `/visual-projects/${project.id}/edit` });
    } else {
      throw new HttpError(400, `Unsupported job type: ${job.type}`);
    }

    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: { status: 'SUCCEEDED', progress: 100, phase: 'Completed', resultJson: JSON.stringify(result), completedAt: new Date() },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : 'Background job failed.';
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: { status: 'FAILED', phase: 'Failed', error: message, completedAt: new Date() },
    }).catch(() => undefined);
    await createInboxNotification({
      workspaceId: job.workspaceId,
      userId: job.userId,
      type: 'JOB_FAILED',
      title: `Background job failed (${job.type})`,
      body: message,
      actionUrl: `/workspaces/${job.workspace.slug}`,
    });
  }
}

export async function recoverStuckJobs(staleMs = 15 * 60 * 1000) {
  const cutoff = new Date(Date.now() - Math.max(1000, staleMs));
  const recovered = await prisma.backgroundJob.updateMany({
    where: {
      status: 'RUNNING',
      id: { notIn: [...activeJobs] },
      OR: [{ startedAt: { lte: cutoff } }, { startedAt: null, updatedAt: { lte: cutoff } }],
    },
    data: {
      status: 'FAILED',
      phase: 'Interrupted',
      error: 'Job exceeded runtime window or server restarted while running. Retry to run again.',
      completedAt: new Date(),
    },
  });
  kickWorkerQueue();
  return recovered.count;
}

export function kickWorkerQueue() {
  if (activeJobs.size >= maxConcurrent) return;
  void (async () => {
    try {
      const slots = maxConcurrent - activeJobs.size;
      if (slots <= 0) return;
      const queued = await prisma.backgroundJob.findMany({
        where: { status: 'QUEUED', id: { notIn: [...activeJobs] } },
        orderBy: { createdAt: 'asc' },
        take: slots,
        select: { id: true },
      });
      for (const item of queued) {
        if (activeJobs.size >= maxConcurrent || activeJobs.has(item.id)) continue;
        activeJobs.add(item.id);
        void runJob(item.id).finally(() => {
          activeJobs.delete(item.id);
          kickWorkerQueue();
        });
      }
    } catch (error) {
      console.warn('Worker queue poll skipped:', error instanceof Error ? error.message : error);
    }
  })();
}

export async function enqueueBackgroundJob(input: {
  workspaceId: string;
  userId: string;
  type: JobType;
  assetType: 'FLOW' | 'VIDEO' | 'VISUAL';
  assetId: string;
  payload: Record<string, unknown>;
}) {
  const job = await prisma.backgroundJob.create({
    data: {
      workspaceId: input.workspaceId,
      userId: input.userId,
      type: input.type,
      assetType: input.assetType,
      assetId: input.assetId,
      status: 'QUEUED',
      progress: 0,
      phase: 'Queued',
      inputJson: JSON.stringify(input.payload),
    },
  });
  kickWorkerQueue();
  return job;
}
