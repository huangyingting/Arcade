import type { Metadata } from 'next';
import { PublishedVideo } from '@/components/studio/PublishedVideo';
import { publishedVideo } from '@/lib/published';
import { parseShareSettings } from '@/lib/share-access';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  try {
    const video = await publishedVideo(id);
    const settings = parseShareSettings(video.shareSettingsJson);
    const ogImage = `/api/public/og/video/${encodeURIComponent(id)}`;
    return {
      title: `${video.name} · Arcade Studio`,
      description: `${video.durationSec}s launch film (${video.aspectRatio}) on Arcade Studio.`,
      robots: settings.noindex ? { index: false, follow: false } : undefined,
      openGraph: { title: video.name, images: [{ url: ogImage, width: 1200, height: 630 }] },
      twitter: { card: 'summary_large_image', title: video.name, images: [ogImage] },
    };
  } catch {
    return { title: 'Shared video · Arcade Studio', robots: { index: false, follow: false } };
  }
}

export default async function VideoShare({ params }: { params: Promise<{ id: string }> }) {
  return <PublishedVideo id={(await params).id} />;
}
