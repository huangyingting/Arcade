import './environment';
import fs from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '../src/lib/prisma';
import { storageBackendMode, storageRoot } from '../src/lib/production-engine/storage';

const MEDIA_URL_RE = /\/api\/media\/([a-zA-Z0-9_-]{1,100})\/(captures|audio|exports|files)\/([a-f0-9-]{36}\.[a-z0-9]{2,5})/g;

function extractMediaUrls(blobs: Array<string | null | undefined>, out: Set<string>) {
  for (const blob of blobs) {
    if (!blob) continue;
    MEDIA_URL_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = MEDIA_URL_RE.exec(blob)) !== null) {
      out.add(m[0]);
    }
  }
}

async function collectOrphanMedia(dryRun: boolean, graceHours: number) {
  if (storageBackendMode() !== 'local') {
    return { scanned: 0, orphaned: 0, deleted: 0, bytesReclaimed: 0, dryRun, skipped: 'non-local storage backend' };
  }
  const referenced = new Set<string>();
  const [flows, versions, videos, visuals, brands, mediaAssets] = await Promise.all([
    prisma.flow.findMany({ select: { thumbnailUrl: true, stepsJson: true, designJson: true, translationsJson: true, publishedSnapshotJson: true } }),
    prisma.flowVersion.findMany({ select: { stepsJson: true, designJson: true } }),
    prisma.promptVideo.findMany({ select: { thumbnailUrl: true, scenesJson: true, designValuesJson: true, timelineJson: true, exportsJson: true } }),
    prisma.visualProject.findMany({ select: { thumbnailUrl: true, visualsJson: true, exportsJson: true } }),
    prisma.brandKit.findMany({ select: { logosJson: true, photographyJson: true, backgroundsJson: true, customElementsJson: true } }),
    prisma.mediaAsset.findMany({ select: { url: true } }),
  ]);
  for (const f of flows) extractMediaUrls([f.thumbnailUrl, f.stepsJson, f.designJson, f.translationsJson, f.publishedSnapshotJson], referenced);
  for (const v of versions) extractMediaUrls([v.stepsJson, v.designJson], referenced);
  for (const v of videos) extractMediaUrls([v.thumbnailUrl, v.scenesJson, v.designValuesJson, v.timelineJson, v.exportsJson], referenced);
  for (const v of visuals) extractMediaUrls([v.thumbnailUrl, v.visualsJson, v.exportsJson], referenced);
  for (const b of brands) extractMediaUrls([b.logosJson, b.photographyJson, b.backgroundsJson, b.customElementsJson], referenced);
  for (const m of mediaAssets) referenced.add(m.url);

  const root = storageRoot();
  const cutoffMs = Date.now() - graceHours * 3_600_000;
  let scanned = 0;
  let orphaned = 0;
  let deleted = 0;
  let bytesReclaimed = 0;

  const workspaceEntries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  for (const wsDir of workspaceEntries) {
    if (!wsDir.isDirectory() || ['database-backups', 'legacy-quarantine'].includes(wsDir.name)) continue;
    for (const kind of ['captures', 'audio', 'exports', 'files'] as const) {
      const kindDir = path.join(root, wsDir.name, kind);
      const files = await fs.readdir(kindDir, { withFileTypes: true }).catch(() => []);
      for (const entry of files) {
        if (!entry.isFile() || entry.name.startsWith('.')) continue;
        scanned++;
        const url = `/api/media/${wsDir.name}/${kind}/${entry.name}`;
        if (referenced.has(url)) continue;
        const fullPath = path.join(kindDir, entry.name);
        const st = await fs.stat(fullPath).catch(() => null);
        if (!st || st.mtimeMs > cutoffMs) continue;
        orphaned++;
        if (!dryRun) {
          await fs.unlink(fullPath).catch(() => undefined);
          deleted++;
          bytesReclaimed += st.size;
        }
      }
    }
  }
  return { scanned, orphaned, deleted, bytesReclaimed, dryRun };
}

async function main() {
  const now = new Date();
  const [sessions, limits, registrations, invitations] = await prisma.$transaction([
    prisma.session.deleteMany({ where: { expires: { lte: now } } }),
    prisma.requestLimit.deleteMany({ where: { resetsAt: { lte: now } } }),
    prisma.pendingRegistration.deleteMany({ where: { expiresAt: { lte: now } } }),
    prisma.accountInvitation.updateMany({ where: { status: 'PENDING', expiresAt: { lte: now } }, data: { status: 'EXPIRED', tokenHash: null, activeForEmail: null } }),
  ]);
  await prisma.passwordCredential.updateMany({ where: { resetExpiresAt: { lte: now } }, data: { resetExpiresAt: null, resetTokenHash: null } });

  const oldJobCutoff = new Date(now.getTime() - 30 * 86_400_000);
  const [oldJobs, oldDeliveries] = await prisma.$transaction([
    prisma.backgroundJob.deleteMany({ where: { status: { in: ['SUCCEEDED', 'FAILED', 'CANCELLED'] }, createdAt: { lt: oldJobCutoff } } }),
    prisma.workspaceWebhookDelivery.deleteMany({ where: { createdAt: { lt: oldJobCutoff } } }),
  ]);

  let events = 0; let leads = 0;
  const workspaces = await prisma.workspace.findMany({ select: { id: true, privacySettingsJson: true } });
  for (const workspace of workspaces) {
    const settings: { retentionDays?: number } = JSON.parse(workspace.privacySettingsJson);
    const days = settings.retentionDays ?? 365;
    if (!Number.isInteger(days) || days < 1 || days > 730) throw new Error(`Invalid privacy retention for workspace ${workspace.id}.`);
    const cutoff = new Date(now.getTime() - days * 86400000);
    const [e, l] = await prisma.$transaction([
      prisma.analyticsEvent.deleteMany({ where: { workspaceId: workspace.id, createdAt: { lt: cutoff } } }),
      prisma.leadCapture.deleteMany({ where: { workspaceId: workspace.id, createdAt: { lt: cutoff } } }),
    ]);
    events += e.count; leads += l.count;
  }

  const runOrphanGc = process.argv.includes('--orphan-gc');
  const dryRun = process.argv.includes('--dry-run');
  const graceArg = process.argv.find((a) => a.startsWith('--grace-hours='));
  const graceHours = graceArg ? Math.max(0, Number(graceArg.split('=')[1]) || 0) : 24;
  const orphanGc = runOrphanGc ? await collectOrphanMedia(dryRun, graceHours) : null;

  console.log(JSON.stringify({
    expiredSessions: sessions.count,
    expiredLimits: limits.count,
    expiredRegistrations: registrations.count,
    expiredInvitations: invitations.count,
    prunedJobs: oldJobs.count,
    prunedWebhookDeliveries: oldDeliveries.count,
    expiredEvents: events,
    expiredLeads: leads,
    ...(orphanGc ? { orphanGc } : {}),
  }));
}
main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
