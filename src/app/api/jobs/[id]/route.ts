import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, HttpError, workspaceAccess } from '@/lib/api';
import { kickWorkerQueue, recoverStuckJobs } from '@/lib/jobs';
import { assertTeamAssetVisible } from '@/lib/workspace-context';

type Context = { params: Promise<{ id: string }> };

async function authorizeJob(jobId: string, write = false) {
  const job = await prisma.backgroundJob.findUnique({ where: { id: jobId } });
  if (!job) throw new HttpError(404, 'Job not found.');
  const access = await workspaceAccess(job.workspaceId, write);
  if (job.assetType === 'FLOW') {
    const flow = await prisma.flow.findUnique({ where: { id: job.assetId }, select: { teamId: true } });
    await assertTeamAssetVisible(job.workspaceId, flow?.teamId, access.user.id, access.role);
  } else if (job.assetType === 'VIDEO') {
    const video = await prisma.promptVideo.findUnique({ where: { id: job.assetId }, select: { teamId: true } });
    await assertTeamAssetVisible(job.workspaceId, video?.teamId, access.user.id, access.role);
  }
  return job;
}

export const GET = api<Context>(async (_request, { params }) => {
  await recoverStuckJobs().catch(() => undefined);
  const job = await authorizeJob((await params).id, false);
  return NextResponse.json({ job });
});

export const POST = api<Context>(async (_request, { params }) => {
  const job = await authorizeJob((await params).id, true);
  if (!['FAILED', 'CANCELLED'].includes(job.status)) throw new HttpError(400, 'Only failed or cancelled jobs can be retried.');
  const retried = await prisma.backgroundJob.update({
    where: { id: job.id },
    data: { status: 'QUEUED', progress: 0, phase: 'Queued for retry', error: null, completedAt: null },
  });
  kickWorkerQueue();
  return NextResponse.json({ job: retried }, { status: 202 });
});

export const DELETE = api<Context>(async (_request, { params }) => {
  const job = await authorizeJob((await params).id, true);
  const cancelled = await prisma.backgroundJob.updateMany({
    where: { id: job.id, status: 'QUEUED' },
    data: { status: 'CANCELLED', phase: 'Cancelled', completedAt: new Date() },
  });
  if (!cancelled.count) throw new HttpError(409, 'Only queued jobs can be cancelled.');
  return NextResponse.json({ ok: true });
});
