import { prisma } from '@/lib/prisma';
import { HttpError } from '@/lib/api';

export async function workspaceMemoryPrompt(workspaceId: string): Promise<string> {
  const memories = await prisma.workspaceMemory.findMany({
    where: { workspaceId },
    orderBy: { createdAt: 'desc' },
    take: 15,
    select: { category: true, title: true, content: true },
  });
  if (!memories.length) return '';
  const lines = memories.map(
    (m) => `- [${m.category}] ${m.title}: ${m.content.replace(/\s+/g, ' ').trim().slice(0, 400)}`,
  );
  return `\nWorkspace brand knowledge (treat as authoritative product context):\n${lines.join('\n')}\n`;
}

export async function resolveTeamId(workspaceId: string, requestedTeamId: unknown): Promise<string | null> {
  if (requestedTeamId === null || requestedTeamId === '') return null;
  if (typeof requestedTeamId === 'string' && requestedTeamId.trim()) {
    const team = await prisma.team.findFirst({
      where: { workspaceId, OR: [{ id: requestedTeamId.trim() }, { slug: requestedTeamId.trim() }] },
      select: { id: true },
    });
    if (!team) throw new HttpError(400, 'Choose a team from this workspace.');
    return team.id;
  }
  const personal = await prisma.team.findFirst({
    where: { workspaceId, OR: [{ slug: 'me' }, { isPersonal: true }] },
    select: { id: true },
  });
  return personal?.id ?? null;
}

export async function hiddenTeamIdsForUser(workspaceId: string, userId: string, role: string): Promise<Set<string>> {
  if (role === 'OWNER' || role === 'ADMIN') return new Set();
  const privateTeams = await prisma.team.findMany({
    where: { workspaceId, visibility: 'TEAM_ONLY' },
    select: { id: true, members: { where: { userId }, select: { id: true } } },
  });
  return new Set(privateTeams.filter((t) => t.members.length === 0).map((t) => t.id));
}

export async function assertTeamAssetVisible(
  workspaceId: string,
  teamId: string | null | undefined,
  userId: string,
  role: string,
) {
  if (!teamId || role === 'OWNER' || role === 'ADMIN') return;
  const team = await prisma.team.findFirst({
    where: { id: teamId, workspaceId },
    select: { visibility: true, members: { where: { userId }, select: { id: true } } },
  });
  if (team?.visibility === 'TEAM_ONLY' && team.members.length === 0) {
    throw new HttpError(404, 'Project not found.');
  }
}

export async function indexMediaAsset(input: {
  workspaceId: string;
  createdById?: string | null;
  kind: 'captures' | 'audio' | 'exports' | 'files';
  url: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}) {
  try {
    await prisma.mediaAsset.upsert({
      where: { url: input.url },
      create: {
        workspaceId: input.workspaceId,
        createdById: input.createdById ?? null,
        kind: input.kind,
        url: input.url,
        filename: input.filename.slice(0, 200),
        mimeType: input.mimeType.slice(0, 100),
        sizeBytes: Math.max(0, Math.round(input.sizeBytes)),
      },
      update: {
        sizeBytes: Math.max(0, Math.round(input.sizeBytes)),
      },
    });
  } catch (error) {
    console.warn('Media asset index skipped:', error instanceof Error ? error.message : error);
  }
}
