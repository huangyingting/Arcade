'use client';

import { useMemo, useState } from 'react';
import { X, Copy, Check, Code2, QrCode, ExternalLink, FileText, Download, Sparkles } from 'lucide-react';
import { generateQrSvg } from '@/lib/qrcode';
import type { DynamicVariable } from '@/lib/variables';

export function ShareEmbedModal({
  open,
  onClose,
  title,
  shareUrl,
  guideUrl,
  kind = 'flow',
  isPublished,
  variables = [],
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  shareUrl: string;
  guideUrl?: string;
  kind?: 'flow' | 'video' | 'collection';
  isPublished: boolean;
  variables?: DynamicVariable[];
}) {
  const [autoplay, setAutoplay] = useState(false);
  const [startStep, setStartStep] = useState('');
  const [varValues, setVarValues] = useState<Record<string, string>>({});
  const [copiedKey, setCopiedKey] = useState('');

  const builtUrl = useMemo(() => {
    if (!shareUrl) return '';
    try {
      const url = new URL(shareUrl);
      if (kind === 'flow' && autoplay) url.searchParams.set('autoplay', '1');
      if (kind === 'flow' && startStep && Number(startStep) >= 1) url.searchParams.set('step', String(Math.floor(Number(startStep))));
      for (const v of variables) {
        const val = varValues[v.key]?.trim();
        if (val) url.searchParams.set(v.key, val);
      }
      return url.toString();
    } catch {
      return shareUrl;
    }
  }, [shareUrl, kind, autoplay, startStep, variables, varValues]);

  const embedUrl = useMemo(() => {
    if (!builtUrl) return '';
    try {
      const url = new URL(builtUrl);
      url.searchParams.set('embed', '1');
      return url.toString();
    } catch {
      return `${builtUrl}${builtUrl.includes('?') ? '&' : '?'}embed=1`;
    }
  }, [builtUrl]);

  const iframeSnippet = useMemo(() => {
    const safeTitle = title.replace(/"/g, '&quot;') || 'Showreel interactive demo';
    return `<iframe src="${embedUrl}" title="${safeTitle}" style="width:100%;min-height:620px;border:0;border-radius:12px;" allow="fullscreen" loading="lazy"></iframe>`;
  }, [embedUrl, title]);

  const qrSvg = useMemo(() => {
    if (!builtUrl) return '';
    try {
      return generateQrSvg(builtUrl, { fg: '#171e16', bg: '#fdfcf7', quietZone: 3 });
    } catch {
      return '';
    }
  }, [builtUrl]);

  if (!open) return null;

  async function copy(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 2000);
    } catch { /* clipboard unavailable */ }
  }

  function downloadQr() {
    if (!qrSvg) return;
    const blob = new Blob([qrSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() || 'showreel'}-qr.svg`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label="Share and embed">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-[#171e16] p-6 text-slate-100 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-widest text-orange-200">Share &amp; Distribute</p>
            <h2 className="mt-1 text-lg font-semibold text-white">{title || 'Untitled story'}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close share dialog" className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white">
            <X size={18} />
          </button>
        </div>

        {!isPublished && (
          <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-950/40 px-4 py-3 text-xs text-amber-200">
            This project is currently a <strong>private draft</strong>. Click <strong>Publish</strong> in the header before sharing these links externally.
          </div>
        )}

        <div className="mt-5 grid gap-6 md:grid-cols-[1fr_196px]">
          <div className="space-y-4">
            <div>
              <span className="field-label !text-slate-300">Direct share link</span>
              <div className="mt-1.5 flex gap-2">
                <input readOnly aria-label="Direct share URL" className="field !bg-[#1f281d] !text-xs !text-slate-100" value={builtUrl} />
                <button type="button" onClick={() => void copy('link', builtUrl)} className="btn-primary !min-h-10 shrink-0 !px-3 !text-xs">
                  {copiedKey === 'link' ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy</>}
                </button>
              </div>
            </div>

            {kind === 'flow' && (
              <div className="space-y-3 rounded-xl border border-slate-800 bg-[#1c251b] p-3.5">
                <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">Link options &amp; personalization</p>
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="flex items-center gap-2 text-slate-200">
                    <input type="checkbox" checked={autoplay} onChange={(e) => setAutoplay(e.target.checked)} />
                    Start in Guided Autoplay (<code>?autoplay=1</code>)
                  </label>
                  <label className="flex items-center gap-2 text-slate-300">
                    <span>Start step</span>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      placeholder="1"
                      value={startStep}
                      onChange={(e) => setStartStep(e.target.value)}
                      className="w-16 rounded border border-slate-700 bg-[#171e16] px-2 py-1 text-xs text-white"
                    />
                  </label>
                </div>
                {!!variables.length && (
                  <div className="grid gap-2 pt-1 sm:grid-cols-2">
                    {variables.map((v) => (
                      <label key={v.key} className="block">
                        <span className="flex items-center gap-1 text-[10px] text-slate-400"><Sparkles size={10} /> {'{{'}{v.key}{'}}'}</span>
                        <input
                          className="field mt-1 !bg-[#171e16] !py-1.5 !text-xs !text-white"
                          placeholder={v.defaultValue || `Value for ${v.key}`}
                          value={varValues[v.key] || ''}
                          onChange={(e) => setVarValues((prev) => ({ ...prev, [v.key]: e.target.value }))}
                        />
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between">
                <span className="field-label flex items-center gap-1.5 !text-slate-300"><Code2 size={12} /> Responsive iframe embed</span>
                <button type="button" onClick={() => void copy('iframe', iframeSnippet)} className="text-[11px] font-medium text-orange-200 hover:underline">
                  {copiedKey === 'iframe' ? 'Copied embed code' : 'Copy snippet'}
                </button>
              </div>
              <textarea readOnly rows={3} aria-label="Iframe embed code" className="field mt-1.5 !bg-[#1f281d] font-mono !text-[11px] !text-slate-200" value={iframeSnippet} />
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              {builtUrl && (
                <a href={builtUrl} target="_blank" rel="noreferrer" className="btn-secondary !min-h-9 !text-xs">
                  <ExternalLink size={13} /> Open viewer
                </a>
              )}
              {guideUrl && (
                <a href={guideUrl} target="_blank" rel="noreferrer" className="btn-secondary !min-h-9 !text-xs">
                  <FileText size={13} /> Open step-by-step guide
                </a>
              )}
            </div>
          </div>

          <div className="flex flex-col items-center justify-between rounded-xl border border-slate-800 bg-[#1c251b] p-4 text-center">
            <div>
              <p className="flex items-center justify-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-slate-400">
                <QrCode size={12} /> Mobile preview
              </p>
              {qrSvg ? (
                <div
                  className="mx-auto mt-3 h-40 w-40 overflow-hidden rounded-lg bg-[#fdfcf7] p-1 shadow"
                  dangerouslySetInnerHTML={{ __html: qrSvg }}
                />
              ) : (
                <p className="mt-4 text-[11px] text-slate-400">Link is too long for a compact QR code.</p>
              )}
              <p className="mt-2.5 text-[10px] leading-relaxed text-slate-400">
                Generated locally with zero external network calls.
              </p>
            </div>
            {qrSvg && (
              <button type="button" onClick={downloadQr} className="btn-secondary mt-3 w-full !min-h-8 !text-[11px]">
                <Download size={12} /> Download QR SVG
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
