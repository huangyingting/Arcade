import type { Metadata } from 'next';
import { PublishedCollection } from '@/components/studio/PublishedCollection';
import { publishedCollection } from '@/lib/published';
import { parseShareSettings } from '@/lib/share-access';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  try {
    const col = await publishedCollection(id);
    const settings = parseShareSettings(col.shareSettingsJson);
    const header = JSON.parse(col.headerJson || '{}');
    const ogImage = `/api/public/og/collection/${encodeURIComponent(id)}`;
    return {
      title: `${header.title || col.name} · Arcade Studio`,
      description: header.subtitle || 'Curated product stories on Arcade Studio.',
      robots: settings.noindex ? { index: false, follow: false } : undefined,
      openGraph: { title: header.title || col.name, images: [{ url: ogImage, width: 1200, height: 630 }] },
      twitter: { card: 'summary_large_image', title: header.title || col.name, images: [ogImage] },
    };
  } catch {
    return { title: 'Shared collection · Arcade Studio', robots: { index: false, follow: false } };
  }
}

export default async function CollectionShare({ params }: { params: Promise<{ id: string }> }) {
  return <PublishedCollection id={(await params).id} />;
}
