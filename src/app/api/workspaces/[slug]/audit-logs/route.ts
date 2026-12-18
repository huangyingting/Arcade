import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { api, workspaceAccess } from '@/lib/api';

type Context = { params: Promise<{ slug: string }> };

export const GET = api<Context>(async (_request, { params }) => {
  const { workspace } = await workspaceAccess((await params).slug, false, true);
  const logs = await prisma.auditLog.findMany({
    where: { workspaceId: workspace.id },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  return NextResponse.json({ logs });
});
