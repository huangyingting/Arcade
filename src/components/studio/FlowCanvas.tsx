'use client';

import { useRef } from 'react';
import type { FlowStep, FlowDesignConfig, ChapterButtonItem } from '@/types/domain';
import { interpolateVariables, type DynamicVariable } from '@/lib/variables';

export function FlowCanvas({
  step,
  design,
  variables = [],
  variableOverrides = {},
  onNext,
  onHotspot,
  onChapterButton,
  editing = false,
  onCanvasClick,
  onDragOverlay,
}: {
  step: FlowStep | null;
  design: Partial<FlowDesignConfig>;
  variables?: DynamicVariable[];
  variableOverrides?: Record<string, string>;
  onNext?: () => void;
  onHotspot?: (id: string) => void;
  onChapterButton?: (button: ChapterButtonItem) => void;
  editing?: boolean;
  onCanvasClick?: (event: React.MouseEvent<HTMLDivElement>) => void;
  onDragOverlay?: (kind: 'hotspot' | 'callout' | 'area', id: string, x: number, y: number) => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const sub = (value?: string) => (editing ? value || '' : interpolateVariables(value || '', variables, variableOverrides));

  function startDrag(kind: 'hotspot' | 'callout' | 'area', id: string) {
    return (event: React.PointerEvent) => {
      if (!editing || !onDragOverlay || !stageRef.current) return;
      event.stopPropagation();
      event.preventDefault();
      const stage = stageRef.current;
      const move = (e: PointerEvent) => {
        const rect = stage.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const x = Math.max(0.02, Math.min(0.96, (e.clientX - rect.left) / rect.width));
        const y = Math.max(0.02, Math.min(0.94, (e.clientY - rect.top) / rect.height));
        onDragOverlay(kind, id, Number(x.toFixed(4)), Number(y.toFixed(4)));
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    };
  }

  if (!step) {
    return (
      <div className="grid aspect-video w-full place-items-center rounded-xl border border-dashed border-slate-600 px-10 text-center text-sm text-slate-400">
        Your story starts with the first step.<br />Capture a website, upload images or add a chapter.
      </div>
    );
  }

  const wrapperStyle = design.wrapperStyle || 'none';
  const zoomEnabled = Boolean(step.panAndZoom?.enabled);
  const zoomScale = zoomEnabled ? Math.max(1, Math.min(3, step.panAndZoom.scale || 1.35)) : 1;
  const zoomOriginX = zoomEnabled ? Math.round((step.panAndZoom.x ?? 0.5) * 100) : 50;
  const zoomOriginY = zoomEnabled ? Math.round((step.panAndZoom.y ?? 0.5) * 100) : 50;

  return (
    <div
      className="w-full overflow-hidden rounded-xl shadow-xl"
      style={{ background: design.backgroundColor || '#eae7de', padding: Math.min(64, Math.max(0, design.padding ?? 24)) }}
    >
      <div className="overflow-hidden shadow-lg" style={{ borderRadius: design.borderRadius ?? 12 }}>
        {wrapperStyle !== 'none' && (
          <div className={`flex items-center gap-2 px-4 py-2.5 text-[10px] font-mono ${wrapperStyle === 'browser_dark' ? 'bg-[#171e16] text-slate-400' : 'border-b border-slate-200 bg-[#f8f7f1] text-slate-500'}`}>
            <span className="h-2.5 w-2.5 rounded-full bg-[#e06c59]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#e5b55c]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#799d62]" />
            <span className="ml-3 truncate opacity-75">{sub(step.title)}</span>
          </div>
        )}
        <div
          ref={stageRef}
          className="relative min-h-52 overflow-hidden"
          onClick={onCanvasClick}
        >
          <div
            className="relative w-full transition-transform duration-500"
            style={zoomEnabled ? { transformOrigin: `${zoomOriginX}% ${zoomOriginY}%`, transform: `scale(${zoomScale})` } : undefined}
          >
            {step.type === 'CHAPTER' ? (
              <div
                className="flex aspect-video flex-col items-center justify-center px-8 py-12 text-center text-white"
                style={{ background: step.chapter?.backgroundValue?.startsWith('#') ? step.chapter.backgroundValue : '#252d22' }}
              >
                <p className="font-mono text-[10px] uppercase tracking-widest opacity-50">Chapter</p>
                <h2 className="mt-5 max-w-lg text-3xl font-medium leading-tight tracking-tight md:text-4xl">
                  {sub(step.chapter?.title || step.title)}
                </h2>
                {step.chapter?.subtitle && (
                  <p className="mt-4 max-w-md text-sm leading-relaxed opacity-75">{sub(step.chapter.subtitle)}</p>
                )}
                {!editing && step.chapter?.interactionMode !== 'form' && (
                  <div className="mt-6 flex flex-wrap justify-center gap-3">
                    {step.chapter?.buttons?.length ? (
                      step.chapter.buttons.map((button) =>
                        button.action === 'external_url' && button.targetUrl ? (
                          <a key={button.id} href={button.targetUrl} target="_blank" rel="noreferrer" className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-slate-900">
                            {sub(button.label)}
                          </a>
                        ) : (
                          <button
                            key={button.id}
                            onClick={() => (onChapterButton ? onChapterButton(button) : onNext?.())}
                            className={button.variant === 'secondary' ? 'rounded-lg border border-white/40 px-4 py-2 text-sm text-white' : 'rounded-lg bg-white px-4 py-2 text-sm font-medium text-slate-900'}
                          >
                            {sub(button.label)}
                          </button>
                        ),
                      )
                    ) : (
                      <button onClick={onNext} className="btn-primary">Continue</button>
                    )}
                  </div>
                )}
              </div>
            ) : step.mediaUrl ? (
              step.type === 'VIDEO' ? (
                <video className="block w-full" controls muted={step.muted} src={step.mediaUrl} />
              ) : (
                <img className="block w-full select-none" src={step.mediaUrl} alt={sub(step.title)} draggable={false} />
              )
            ) : (
              <div className="flex aspect-video flex-col items-center justify-center gap-3 bg-slate-800 text-xs text-slate-400">
                <span>No image for this step.</span>
                <span>Upload an image or pick one from the workspace media library.</span>
              </div>
            )}

            {step.areas?.map((area) => (
              <div
                key={area.id}
                onPointerDown={startDrag('area', area.id)}
                title={editing ? 'Drag to reposition mask' : undefined}
                style={{
                  position: 'absolute',
                  left: `${area.x * 100}%`,
                  top: `${area.y * 100}%`,
                  width: `${(area.width || 0.2) * 100}%`,
                  height: `${(area.height || 0.1) * 100}%`,
                  ...(area.mode === 'highlight'
                    ? { border: `3px solid ${design.primaryColor || '#b95030'}`, boxShadow: '0 0 0 9999px rgba(0,0,0,0.32)' }
                    : { background: 'rgba(20,24,20,0.86)', backdropFilter: `blur(${Math.max(6, area.intensity || 14)}px)` }),
                }}
                className={`rounded-md ${editing ? 'cursor-move ring-1 ring-orange-300/70' : 'pointer-events-none'}`}
              />
            ))}

            {step.hotspots?.map((hotspot) => (
              <button
                key={hotspot.id}
                type="button"
                onPointerDown={startDrag('hotspot', hotspot.id)}
                style={{
                  position: 'absolute',
                  left: `${hotspot.x * 100}%`,
                  top: `${hotspot.y * 100}%`,
                  background: hotspot.style === 'invisible' ? 'transparent' : hotspot.color || design.primaryColor || '#b95030',
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!editing) onHotspot?.(hotspot.id);
                }}
                aria-label={sub(hotspot.tooltipText) || 'Next step'}
                className={`group grid h-7 w-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full text-white ${
                  hotspot.style === 'invisible'
                    ? editing ? 'border-2 border-dashed border-orange-300' : ''
                    : hotspot.style === 'highlight'
                      ? 'h-9 w-9 border-2 border-white ring-4 ring-white/40'
                      : 'border-2 border-white shadow-[0_0_0_6px_#ffffff40]'
                } ${editing ? 'cursor-move' : ''}`}
              >
                {hotspot.style !== 'invisible' && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                {hotspot.tooltipText && (
                  <span className="pointer-events-none absolute left-1/2 top-full z-10 mt-3 w-max max-w-52 -translate-x-1/2 rounded-lg bg-[#171e16] px-3 py-2 text-left text-xs font-medium text-white shadow-lg">
                    {sub(hotspot.tooltipText)}
                  </span>
                )}
              </button>
            ))}

            {step.callouts?.map((callout) => (
              <div
                key={callout.id}
                onPointerDown={startDrag('callout', callout.id)}
                className={`absolute max-w-[42%] rounded-lg p-3 shadow-lg ${
                  callout.theme === 'dark'
                    ? 'bg-[#171e16] text-white'
                    : callout.theme === 'brand'
                      ? 'text-white'
                      : 'bg-[#fdfcf7] text-slate-900'
                } ${editing ? 'cursor-move ring-1 ring-orange-300/60' : 'pointer-events-none'}`}
                style={{
                  left: `${callout.x * 100}%`,
                  top: `${callout.y * 100}%`,
                  ...(callout.theme === 'brand' ? { background: design.primaryColor || '#b95030' } : {}),
                }}
              >
                <p className="text-xs font-semibold">{sub(callout.title)}</p>
                {callout.body && <p className="mt-1 text-[10px] leading-relaxed opacity-80">{sub(callout.body)}</p>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
