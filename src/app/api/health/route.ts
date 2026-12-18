import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { storageBackendMode, storageRoot } from '@/lib/production-engine/storage';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const storage = storageBackendMode();
    if (storage === 'local') storageRoot();
    return NextResponse.json(
      { ok: true, database: 'ok', storage, timestamp: new Date().toISOString() },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return NextResponse.json(
      { ok: false, database: 'error', timestamp: new Date().toISOString() },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
