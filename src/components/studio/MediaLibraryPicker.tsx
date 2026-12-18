'use client';

import { useEffect, useState } from 'react';
import { Image as ImageIcon, Volume2, X, Search } from 'lucide-react';
import { requestJson, errorMessage } from '@/lib/client';

type MediaItem = {
  id: string;
  kind: string;
  url: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
};

export function MediaLibraryPicker({
  open,
  onClose,
  workspaceSlug,
  filter,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  workspaceSlug?: string;
  filter: 'image' | 'audio' | 'all';
  onSelect: (item: MediaItem) => void;
}) {
  const [assets, setAssets] = useState<MediaItem[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !workspaceSlug) return;
    setLoading(true);
    setError('');
    requestJson<{ assets: MediaItem[] }>(`/api/media-library?workspaceSlug=${encodeURIComponent(workspaceSlug)}`)
      .then((d) => setAssets(d.assets || []))
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setLoading(false));
  }, [open, workspaceSlug]);

  if (!open) return null;
  const visible = assets.filter((item) => {
    if (filter === 'image' && !item.mimeType.startsWith('image/')) return false;
    if (filter === 'audio' && !item.mimeType.startsWith('audio/')) return false;
    if (q.trim() && !item.filename.toLowerCase().includes(q.trim().toLowerCase())) return false;
    return true;
  });

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4">
      <div className="flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-[#1a2218] text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-700 px-6 py-4">
          <h2 className="font-mono text-[11px] uppercase tracking-widest text-orange-200">Workspace media library</h2>
          <button aria-label="Close media library" onClick={onClose} className="rounded p-1 text-slate-400 hover:text-white"><X size={16} /></button>
        </div>
        <div className="border-b border-slate-800 px-6 py-3">
          <label className="flex items-center gap-2 text-xs text-slate-400">
            <Search size={14} />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search uploaded screenshots, visuals, or audio…"
              className="field flex-1 !text-xs"
            />
          </label>
        </div>
        <div className="flex-1 overflow-y-auto p-6">
          {error && <p className="status-error mb-4">{error}</p>}
          {loading ? <p className="text-xs text-slate-400">Loading workspace media…</p>
            : !visible.length ? <p className="text-xs text-slate-400">No matching {filter === 'all' ? 'media' : filter} assets yet. Upload files from any editor to reuse them here.</p>
              : (
                <div className="grid gap-4 sm:grid-cols-3">
                  {visible.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => { onSelect(item); onClose(); }}
                      className="group overflow-hidden rounded-xl border border-slate-700 bg-slate-900/60 text-left transition hover:border-orange-300"
                    >
                      <div className="grid h-28 place-items-center overflow-hidden bg-slate-950">
                        {item.mimeType.startsWith('image/')
                          ? <img src={item.url} alt="" className="h-full w-full object-cover" />
                          : item.mimeType.startsWith('audio/')
                            ? <Volume2 size={24} className="text-orange-200" />
                            : <ImageIcon size={24} className="text-slate-500" />}
                      </div>
                      <div className="p-3">
                        <p className="truncate text-[11px] font-medium text-slate-100">{item.filename}</p>
                        <p className="mt-1 font-mono text-[9px] text-slate-400">{(item.sizeBytes / 1024).toFixed(1)} KB · {item.kind}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
        </div>
      </div>
    </div>
  );
}
