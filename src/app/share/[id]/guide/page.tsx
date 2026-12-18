import type { Metadata } from 'next';
import { PublishedFlow } from '@/components/studio/PublishedFlow';
import { publishedFlow } from '@/lib/published';
import { parseShareSettings } from '@/lib/share-access';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  try {
    const flow = await publishedFlow(id);
    const settings = parseShareSettings(flow.shareSettingsJson);
    const ogImage = `/api/public/og/flow/${encodeURIComponent(id)}`;
    return {
      title: `${flow.name} · Guide · Arcade Studio`,
      description: flow.description || 'Step-by-step product guide on Arcade Studio.',
      robots: settings.noindex ? { index: false, follow: false } : undefined,
      openGraph: { title: `${flow.name} (Guide)`, images: [{ url: ogImage, width: 1200, height: 630 }] },
    };
  } catch {
    return { title: 'Step-by-step guide · Arcade Studio', robots: { index: false, follow: false } };
  }
}

export default async function FlowGuide({ params }: { params: Promise<{ id: string }> }) {
  return <PublishedFlow id={(await params).id} guide />;
}
