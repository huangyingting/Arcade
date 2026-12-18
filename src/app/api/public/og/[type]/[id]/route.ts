import { api, HttpError } from '@/lib/api';
import { publishedCollection, publishedFlow, publishedVideo } from '@/lib/published';
import { parseShareSettings } from '@/lib/share-access';

function esc(value: string) {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
}

export const GET = api<{ params: Promise<{ type: string; id: string }> }>(async (_request, { params }) => {
  const { type, id } = await params;
  let badge = 'ARCADE STUDIO';
  let title = '';
  let subtitle = '';
  let restricted = false;

  if (type === 'flow') {
    const flow = await publishedFlow(id);
    const settings = parseShareSettings(flow.shareSettingsJson);
    restricted = Boolean(settings.passwordHash || settings.allowedDomains?.length);
    badge = 'INTERACTIVE WALKTHROUGH';
    title = flow.name;
    subtitle = restricted ? 'Protected shared walkthrough' : (flow.description || 'Explore this interactive product walkthrough step by step.');
  } else if (type === 'video') {
    const video = await publishedVideo(id);
    const settings = parseShareSettings(video.shareSettingsJson);
    restricted = Boolean(settings.passwordHash || settings.allowedDomains?.length);
    badge = `LAUNCH FILM · ${video.durationSec}S · ${video.aspectRatio}`;
    title = video.name;
    subtitle = restricted ? 'Protected shared launch film' : 'Watch the narrated product film on Arcade Studio.';
  } else if (type === 'collection') {
    const col = await publishedCollection(id);
    const settings = parseShareSettings(col.shareSettingsJson);
    restricted = Boolean(settings.passwordHash || settings.allowedDomains?.length);
    const header = JSON.parse(col.headerJson || '{}');
    badge = 'CURATED COLLECTION';
    title = header.title || col.name;
    subtitle = restricted ? 'Protected shared collection' : (header.subtitle || 'Explore the curated product stories inside.');
  } else {
    throw new HttpError(404, 'Preview not found.');
  }

  const safeTitle = esc(title.slice(0, 80));
  const safeSub = esc(subtitle.slice(0, 140));
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#232c20"/>
  <rect x="44" y="44" width="1112" height="542" rx="28" fill="#f5f4ec"/>
  <rect x="88" y="96" width="12" height="12" rx="6" fill="#b95030"/>
  <text x="116" y="108" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="18" letter-spacing="3" fill="#6b7164">${esc(badge)}</text>
  <text x="88" y="250" font-family="system-ui, -apple-system, sans-serif" font-size="60" font-weight="600" fill="#171e16">${safeTitle}</text>
  <text x="88" y="325" font-family="system-ui, -apple-system, sans-serif" font-size="26" fill="#525a4d">${safeSub}</text>
  <line x1="88" y1="470" x2="1112" y2="470" stroke="#d5d3c6" stroke-width="2"/>
  <text x="88" y="528" font-family="system-ui, -apple-system, sans-serif" font-size="28" font-weight="700" fill="#171e16">a/ arcade studio</text>
  <rect x="935" y="494" width="177" height="46" rx="23" fill="#b95030"/>
  <text x="1023" y="524" text-anchor="middle" font-family="system-ui, sans-serif" font-size="18" font-weight="600" fill="#ffffff">Open story →</text>
</svg>`;

  return new Response(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
  });
});
