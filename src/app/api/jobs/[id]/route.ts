import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, HttpError, workspaceAccess } from '@/lib/api';
import { kickWorkerQueue } from '@/lib/jobs';

type Context = { params: Promise<{ id: string }> };

export const GET = api<Context>(async (_request, { params }) => {
  const job = await prisma.backgroundJob.findUnique({ where: { id: (await params).id } });
  if (!job) throw new HttpError(404, 'Job not found.');
  await workspaceAccess(job.workspaceId);
  return NextResponse.json({ job });
});

export const POST = api<Context>(async (_request, { params }) => {
  const job = await prisma.backgroundJob.findUnique({ where: { id: (await params).id } });
  if (!job) throw new HttpError(404, 'Job not found.');
  await workspaceAccess(job.workspaceId, true);
  if (!['FAILED', 'CANCELLED'].includes(job.status)) throw new HttpError(400, 'Only failed or cancelled jobs can be retried.');
  const retried = await prisma.backgroundJob.update({
    where: { id: job.id },
    data: { status: 'QUEUED', progress: 0, phase: 'Queued for retry', error: null, completedAt: null },
  });
  kickWorkerQueue();
  return NextResponse.json({ job: retried }, { status: 202 });
});

export const DELETE = api<Context>(async (_request, { params }) => {
  const job = await prisma.backgroundJob.findUnique({ where: { id: (await params).id } });
  if (!job) throw new HttpError(404, 'Job not found.');
  await workspaceAccess(job.workspaceId, true);
  const cancelled = await prisma.backgroundJob.updateMany({
    where: { id: job.id, status: 'QUEUED' },
    data: { status: 'CANCELLED', phase: 'Cancelled', completedAt: new Date() },
  });
  if (!cancelled.count) throw new HttpError(409, 'Only queued jobs can be cancelled.');
  return NextResponse.json({ ok: true });
});
