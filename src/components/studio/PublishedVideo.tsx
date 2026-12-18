'use client';

import { useEffect, useRef, useState } from 'react';
import { requestJson, errorMessage } from '@/lib/client';
import { ShareGate } from './ShareGate';

type Video = { name: string; durationSec: number; aspectRatio: string; exportsJson: string };
type Locked = { locked: true; reason?: string; name: string; settings?: { allowedDomains?: string[] } };

export function PublishedVideo({ id }: { id: string }) {
  const [video, setVideo] = useState<Video | null>(null);
  const [locked, setLocked] = useState<Locked | null>(null);
  const [error, setError] = useState('');
  const trackedView = useRef(false);

  function load() {
    setError('');
    setLocked(null);
    requestJson<{ video?: Video } & Partial<Locked>>(`/api/public/videos/${id}`)
      .then((d) => {
        if (d.locked) { setLocked(d as Locked); return; }
        if (d.video) {
          setVideo(d.video);
          if (!trackedView.current && navigator.doNotTrack !== '1') {
            trackedView.current = true;
            void requestJson('/api/analytics', { method: 'POST', body: JSON.stringify({ assetType: 'VIDEO', assetId: id, eventType: 'VIEW', durationMs: 0 }) }).catch(() => undefined);
          }
        }
      })
      .catch((e) => setError(errorMessage(e)));
  }

  useEffect(() => { load(); }, [id]);

  if (locked) {
    return <ShareGate assetType="VIDEO" shareId={id} name={locked.name} reason={locked.reason} allowedDomains={locked.settings?.allowedDomains} onUnlocked={load} />;
  }

  const exports: { status: string; fileUrl: string; format?: string }[] = video ? JSON.parse(video.exportsJson) : [];
  const file = exports.find((e) => e.status === 'READY' && (e.format === 'mp4' || e.fileUrl?.endsWith('.mp4')));

  return (
    <main id="main-content" className="flex min-h-screen flex-col bg-[#171e16] text-[#f2f1e8]">
      <header className="border-b border-white/10 px-6 py-6 md:px-12">
        <p className="eyebrow !text-orange-200">Launch film</p>
        <h1 className="mt-2 text-xl font-medium tracking-tight">{video?.name || 'Shared video'}</h1>
      </header>
      <div className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-5 py-10">
        {error ? <p role="alert" className="status-error">{error}</p>
          : file ? (
            <video
              className="max-h-[75vh] w-full rounded-xl bg-black shadow-2xl"
              src={file.fileUrl}
              controls
              playsInline
              aria-label={video?.name}
              onPlay={() => {
                if (navigator.doNotTrack !== '1') {
                  void requestJson('/api/analytics', { method: 'POST', body: JSON.stringify({ assetType: 'VIDEO', assetId: id, eventType: 'PLAY', durationMs: 0 }) }).catch(() => undefined);
                }
              }}
              onEnded={() => {
                if (navigator.doNotTrack !== '1') {
                  void requestJson('/api/analytics', { method: 'POST', body: JSON.stringify({ assetType: 'VIDEO', assetId: id, eventType: 'COMPLETED', durationMs: (video?.durationSec || 0) * 1000 }) }).catch(() => undefined);
                }
              }}
            />
          ) : <p className="text-sm text-slate-400">{video ? 'No rendered video is available.' : 'Loading shared video…'}</p>}
      </div>
      {video && <footer className="px-6 py-5 text-center font-mono text-[9px] uppercase tracking-widest text-slate-500">{video.durationSec} seconds · {video.aspectRatio}</footer>}
    </main>
  );
}
