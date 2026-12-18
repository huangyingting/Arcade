import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, HttpError, throttle, workspaceAccess } from '@/lib/api';
import { deliverSingleWebhook } from '@/lib/webhooks';

type Context = { params: Promise<{ slug: string; id: string }> };

export const POST = api<Context>(async (_request, { params }) => {
  const { slug, id } = await params;
  const { workspace, user } = await workspaceAccess(slug, true, true);
  await throttle(`webhook-test:${user.id}`, 20, 900);
  const hook = await prisma.workspaceWebhook.findFirst({ where: { id, workspaceId: workspace.id }, select: { id: true } });
  if (!hook) throw new HttpError(404, 'Webhook not found.');
  const result = await deliverSingleWebhook(hook.id, 'webhook.test', workspace.name, {
    summary: `Test webhook triggered by ${user.name || user.email}`,
    workspaceSlug: workspace.slug,
  });
  return NextResponse.json({ delivery: result });
});
