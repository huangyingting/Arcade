'use client';

import { useEffect } from 'react';
import { ArrowLeft, ArrowRight, Compass, Keyboard, X } from 'lucide-react';

export type TourStep = {
  target?: string; // matches [data-tour="<target>"]
  title: string;
  body: string;
  tip?: string;
};

export function CoachmarkTour({
  open,
  steps,
  index,
  onIndex,
  onClose,
}: {
  open: boolean;
  steps: TourStep[];
  index: number;
  onIndex: (next: number) => void;
  onClose: () => void;
}) {
  const step = steps[index];

  useEffect(() => {
    if (!open || !step?.target) return;
    const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    el.classList.add('ring-2', 'ring-orange-400', 'ring-offset-2', 'ring-offset-[#171e16]');
    return () => {
      el.classList.remove('ring-2', 'ring-orange-400', 'ring-offset-2', 'ring-offset-[#171e16]');
    };
  }, [open, step?.target]);

  if (!open || !step) return null;

  return (
    <aside
      aria-label="Interactive studio guide"
      className="fixed bottom-5 right-5 z-50 w-[min(380px,calc(100vw-2.5rem))] rounded-2xl border border-orange-400/50 bg-[#171e16]/95 p-5 text-slate-100 shadow-2xl backdrop-blur-md"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest text-orange-200">
          <Compass size={13} /> Guided mode · {index + 1} / {steps.length}
        </div>
        <button type="button" onClick={onClose} aria-label="Close guide" className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white">
          <X size={15} />
        </button>
      </div>
      <h3 className="mt-2.5 text-sm font-semibold text-white">{step.title}</h3>
      <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{step.body}</p>
      {step.tip && (
        <p className="mt-2.5 rounded-lg border border-slate-700 bg-[#1f281d] px-3 py-2 text-[11px] text-orange-100">
          Tip: {step.tip}
        </p>
      )}
      <div className="mt-4 flex items-center justify-between gap-2">
        <button
          type="button"
          disabled={index === 0}
          onClick={() => onIndex(Math.max(0, index - 1))}
          className="btn-secondary !min-h-8 !px-2.5 !text-[11px] disabled:opacity-40"
        >
          <ArrowLeft size={12} /> Back
        </button>
        <div className="flex gap-1">
          {steps.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Guide step ${i + 1}`}
              onClick={() => onIndex(i)}
              className={`h-1.5 rounded-full transition-all ${i === index ? 'w-5 bg-orange-300' : 'w-1.5 bg-slate-600'}`}
            />
          ))}
        </div>
        {index < steps.length - 1 ? (
          <button
            type="button"
            onClick={() => onIndex(index + 1)}
            className="btn-primary !min-h-8 !px-3 !text-[11px]"
          >
            Next <ArrowRight size={12} />
          </button>
        ) : (
          <button type="button" onClick={onClose} className="btn-primary !min-h-8 !px-3 !text-[11px]">
            Done
          </button>
        )}
      </div>
    </aside>
  );
}

export type ShortcutItem = { keys: string[]; description: string };

export function ShortcutsModal({
  open,
  onClose,
  shortcuts,
}: {
  open: boolean;
  onClose: () => void;
  shortcuts: ShortcutItem[];
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#171e16] p-6 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <Keyboard size={16} className="text-orange-200" /> Keyboard shortcuts
          </h2>
          <button type="button" onClick={onClose} aria-label="Close shortcuts" className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X size={16} />
          </button>
        </div>
        <ul className="mt-4 space-y-2.5">
          {shortcuts.map((item, idx) => (
            <li key={idx} className="flex items-center justify-between gap-4 text-xs">
              <span className="text-slate-300">{item.description}</span>
              <span className="flex shrink-0 items-center gap-1">
                {item.keys.map((k) => (
                  <kbd key={k} className="rounded border border-slate-600 bg-[#1f281d] px-1.5 py-0.5 font-mono text-[10px] text-orange-100">
                    {k}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
