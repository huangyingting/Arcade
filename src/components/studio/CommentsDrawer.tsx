'use client';

import { useEffect, useState } from 'react';
import { MessageSquare, Check, Trash2, X, Send } from 'lucide-react';
import { requestJson, errorMessage } from '@/lib/client';

type Comment = {
  id: string;
  stepId: string | null;
  authorName: string;
  body: string;
  resolved: boolean;
  createdAt: string;
};

export function CommentsDrawer({
  open,
  onClose,
  assetType,
  assetId,
  activeStepId,
}: {
  open: boolean;
  onClose: () => void;
  assetType: 'FLOW' | 'VIDEO' | 'VISUAL' | 'COLLECTION';
  assetId: string;
  activeStepId?: string | null;
}) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [body, setBody] = useState('');
  const [filterStep, setFilterStep] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    setError('');
    try {
      const data = await requestJson<{ comments: Comment[] }>(
        `/api/comments?assetType=${assetType}&assetId=${encodeURIComponent(assetId)}`,
      );
      setComments(data.comments || []);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  useEffect(() => {
    if (open && assetId) void load();
  }, [open, assetId]);

  if (!open) return null;
  const visible = filterStep && activeStepId
    ? comments.filter((c) => c.stepId === activeStepId)
    : comments;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setError('');
    try {
      const data = await requestJson<{ comment: Comment }>('/api/comments', {
        method: 'POST',
        body: JSON.stringify({ assetType, assetId, stepId: activeStepId || undefined, body: body.trim() }),
      });
      setComments((prev) => [...prev, data.comment]);
      setBody('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleResolve(comment: Comment) {
    setBusy(true);
    try {
      const data = await requestJson<{ comment: Comment }>('/api/comments', {
        method: 'PATCH',
        body: JSON.stringify({ commentId: comment.id, resolved: !comment.resolved }),
      });
      setComments((prev) => prev.map((c) => (c.id === comment.id ? data.comment : c)));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    try {
      await requestJson('/api/comments', { method: 'DELETE', body: JSON.stringify({ commentId: id }) });
      setComments((prev) => prev.filter((c) => c.id !== id));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-sm flex-col border-l border-slate-700 bg-[#1a2218] text-slate-100 shadow-2xl">
      <div className="flex items-center justify-between border-b border-slate-700 px-5 py-4">
        <span className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest text-orange-200">
          <MessageSquare size={13} /> Review comments ({comments.filter((c) => !c.resolved).length})
        </span>
        <button aria-label="Close comments" onClick={onClose} className="rounded p-1 text-slate-400 hover:text-white">
          <X size={16} />
        </button>
      </div>
      {activeStepId && (
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-2 text-[11px] text-slate-400">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={filterStep} onChange={(e) => setFilterStep(e.target.checked)} />
            Current step only
          </label>
        </div>
      )}
      {error && <p className="m-4 rounded border border-red-400/40 bg-red-950/60 p-3 text-xs text-red-200">{error}</p>}
      <div className="flex-1 space-y-3 overflow-y-auto p-5">
        {!visible.length && <p className="text-xs text-slate-400">No review comments yet. Leave feedback before publishing.</p>}
        {visible.map((c) => (
          <article key={c.id} className={`rounded-lg border p-3 text-xs ${c.resolved ? 'border-slate-800 opacity-60' : 'border-slate-700 bg-slate-900/50'}`}>
            <div className="flex items-center justify-between gap-2">
              <strong className="text-slate-100">{c.authorName}</strong>
              <span className="font-mono text-[9px] text-slate-500">{new Date(c.createdAt).toLocaleDateString()}</span>
            </div>
            <p className="mt-2 whitespace-pre-wrap leading-relaxed text-slate-300">{c.body}</p>
            <div className="mt-3 flex items-center gap-3 text-[10px]">
              <button disabled={busy} onClick={() => void toggleResolve(c)} className="inline-flex items-center gap-1 text-emerald-300 hover:underline">
                <Check size={11} /> {c.resolved ? 'Reopen' : 'Resolve'}
              </button>
              <button disabled={busy} onClick={() => void remove(c.id)} className="inline-flex items-center gap-1 text-red-300 hover:underline">
                <Trash2 size={11} /> Delete
              </button>
            </div>
          </article>
        ))}
      </div>
      <form onSubmit={submit} className="border-t border-slate-700 p-4">
        <textarea
          rows={3}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={activeStepId ? 'Leave feedback on this step…' : 'Leave feedback on this project…'}
          className="field w-full !text-xs"
          maxLength={2000}
        />
        <button disabled={busy || !body.trim()} className="btn-primary mt-3 w-full !min-h-9 !text-xs">
          <Send size={12} /> Post comment
        </button>
      </form>
    </div>
  );
}
