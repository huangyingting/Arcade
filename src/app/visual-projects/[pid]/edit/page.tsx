'use client';

import { use, useEffect, useState } from 'react';
import { Download, Upload, Sparkles, Globe, Loader2, Trash2, Package, MessageSquare, FolderOpen, Compass, Keyboard } from 'lucide-react';
import { requestJson, errorMessage } from '@/lib/client';
import { blankVisual } from '@/lib/content';
import { StudioHeader } from '@/components/studio/StudioHeader';
import { VisualPreview } from '@/components/studio/VisualPreview';
import { CommentsDrawer } from '@/components/studio/CommentsDrawer';
import { MediaLibraryPicker } from '@/components/studio/MediaLibraryPicker';
import { CoachmarkTour, ShortcutsModal, type TourStep } from '@/components/studio/CoachmarkTour';
import { VISUAL_SIZE_PRESETS, TRANSLATION_LOCALES, type VisualCanvasItem } from '@/types/domain';

const VISUAL_TOUR_STEPS: TourStep[] = [
  { target: 'visual-presets', title: 'Multi-platform size presets', body: 'Click any preset on the left (LinkedIn, X, Instagram, YouTube, Ads) to copy your current visual direction into exact pixel dimensions.' },
  { target: 'visual-canvas', title: 'Live composition & instant paste', body: 'Preview typography, contrast, and framing in real time. Press Ctrl+V or drop an image file directly onto the canvas to swap the product screenshot.', tip: 'Click Export all (ZIP) to render every canvas size in one download.' },
  { target: 'visual-inspector', title: 'Content, templates & exports', body: 'Switch between Content and Layout & Export tabs to pick from 5 layout templates, tune brand colors, refine/translate copy, or export PNG/MP4.' },
];

type ExportRecord = { id: string; format: string; presetName: string; fileUrl: string; fileSize: string; createdAt: string };
type Project = { id: string; name: string; status: string; role: string; visualsJson: string; exportsJson?: string; workspace: { slug: string } };

export default function VisualEditor({ params }: { params: Promise<{ pid: string }> }) {
  const { pid } = use(params);
  const [project, setProject] = useState<Project | null>(null);
  const [visuals, setVisuals] = useState<VisualCanvasItem[]>([]);
  const [exports, setExports] = useState<ExportRecord[]>([]);
  const [index, setIndex] = useState(0);
  const [tab, setTab] = useState<'content' | 'style'>('content');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [download, setDownload] = useState<{ url: string; size: string; label?: string } | null>(null);
  const [locale, setLocale] = useState('zh-CN');
  const [dirty, setDirty] = useState(false);
  const [format, setFormat] = useState<'png' | 'mp4'>('png');
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [mediaOpen, setMediaOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [tourStep, setTourStep] = useState(0);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const active = visuals[index] || null;
  const canEdit = Boolean(project && project.role !== 'VIEWER');

  useEffect(() => {
    requestJson<{ project: Project }>(`/api/visual-projects/${pid}`).then(({ project }) => {
      setProject(project);
      setVisuals(JSON.parse(project.visualsJson));
      setExports(() => { try { return JSON.parse(project.exportsJson || '[]'); } catch { return []; } });
    }).catch((e) => setError(errorMessage(e)));
  }, [pid]);

  useEffect(() => {
    const listener = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', listener); return () => window.removeEventListener('beforeunload', listener);
  }, [dirty]);

  // Ctrl+S save, ? shortcuts, and Ctrl+V paste product screenshot
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const inField = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's' && canEdit) {
        e.preventDefault();
        void run('Saving', save);
      } else if (e.key === '?' && !inField) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    }
    function onPaste(e: ClipboardEvent) {
      if (!canEdit || !project || !active) return;
      const inField = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (inField) return;
      const item = Array.from(e.clipboardData?.items || []).find((it) => it.type.startsWith('image/'));
      const file = item?.getAsFile();
      if (!file) return;
      e.preventDefault();
      void run('Uploading pasted image', async () => {
        const form = new FormData();
        form.append('file', file, file.name || 'pasted-image.png');
        form.append('workspaceSlug', project.workspace.slug);
        const data = await requestJson<{ url: string }>('/api/uploads', { method: 'POST', body: form });
        update({ screenshotUrl: data.url });
        setNotice('Pasted image uploaded to canvas.');
      });
    }
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('paste', onPaste); };
  });

  function update(patch: Partial<VisualCanvasItem>) { setVisuals((prev) => prev.map((v, i) => i === index ? { ...v, ...patch } : v)); setDirty(true); setDownload(null); }
  async function run(label: string, task: () => Promise<void>) {
    setBusy(label); setError(''); setNotice('');
    try { await task(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(''); }
  }
  async function save() {
    const data = await requestJson<{ project: Project }>(`/api/visual-projects/${pid}`, { method: 'PATCH', body: JSON.stringify({ name: project?.name, visuals }) });
    setProject((old) => ({ ...old, ...data.project })); setDirty(false); setNotice('Your canvases are saved.');
  }
  function selectPreset(preset: typeof VISUAL_SIZE_PRESETS[number]) {
    const found = visuals.findIndex((v) => v.presetId === preset.id);
    if (found >= 0) { setIndex(found); return; }
    const next = { ...(active || blankVisual()), id: crypto.randomUUID(), presetId: preset.id, platform: preset.platform, presetName: preset.name, width: preset.width, height: preset.height };
    setVisuals([...visuals, next]); setIndex(visuals.length); setDirty(true); setDownload(null);
  }

  return (
    <div className="studio">
      <StudioHeader
        kind="Campaign visuals / Studio"
        name={project?.name || ''}
        workspaceSlug={project?.workspace.slug}
        status={project?.status}
        canEdit={canEdit}
        busy={Boolean(busy)}
        onName={(name) => { if (project) setProject({ ...project, name }); setDirty(true); }}
        onSave={() => run('Saving', save)}
      >
        <button type="button" onClick={() => { setTourStep(0); setTourOpen((v) => !v); }} className="btn-secondary !min-h-10 !px-3 !text-xs" title="Toggle interactive guide"><Compass size={13} /> Guide</button>
        <button type="button" onClick={() => setShortcutsOpen(true)} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" className="rounded p-2 text-slate-300 hover:bg-slate-800"><Keyboard size={14} /></button>
        <button className="btn-secondary !min-h-10 !text-xs" onClick={() => setCommentsOpen(true)}><MessageSquare size={13} /> Comments</button>
        {canEdit && visuals.length > 1 && (
          <button
            className="btn-secondary !min-h-10 !text-xs"
            disabled={Boolean(busy)}
            onClick={() => run('Packaging all canvases as ZIP', async () => {
              await save();
              const data = await requestJson<{ fileUrl: string; fileSize: string; count: number; exports?: ExportRecord[] }>(`/api/visual-projects/${pid}/export-all`, { method: 'POST' });
              if (data.exports) setExports(data.exports);
              setDownload({ url: data.fileUrl, size: data.fileSize, label: `Download ZIP (${data.count} PNGs)` });
              setNotice(`Packaged ${data.count} canvases into a ZIP archive.`);
            })}
          >
            <Package size={13} /> Export all (ZIP)
          </button>
        )}
        {canEdit && (
          <button
            className="btn-primary !min-h-10 !text-xs"
            disabled={Boolean(busy) || !active}
            onClick={() => run('Rendering your visual', async () => {
              await save();
              const data = await requestJson<{ fileUrl: string; fileSize: string; exports?: ExportRecord[] }>(`/api/visual-projects/${pid}/export`, { method: 'POST', body: JSON.stringify({ format, visualId: active?.id }) });
              if (data.exports) setExports(data.exports);
              setDownload({ url: data.fileUrl, size: data.fileSize, label: `Download ${format.toUpperCase()}` });
              setNotice('Your export is ready to download.');
            })}
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} Export {format.toUpperCase()}
          </button>
        )}
      </StudioHeader>

      <div aria-live="polite" className={error || notice || busy || download ? 'border-b border-slate-800 px-5 py-3' : ''}>
        {error && <p role="alert" className="status-error">{error}</p>}
        {notice && <p className="text-xs text-emerald-300">{notice}</p>}
        {busy && <p className="mt-1 text-xs text-orange-200">{busy}…</p>}
        {download && <a className="mt-2 inline-flex items-center gap-2 text-xs text-orange-200" href={`${download.url}?download=1`}><Download size={13} /> {download.label || 'Download export'} · {download.size}</a>}
      </div>

      <main id="main-content" className="studio-layout">
        <aside data-tour="visual-presets" className="studio-panel border-b lg:border-b-0 lg:border-r">
          <h2 className="studio-label">Canvas formats</h2>
          <p className="text-[10px] leading-relaxed text-slate-500">Choose a size. Your current design is copied into the new canvas so you can adapt its layout.</p>
          <div className="max-h-96 space-y-6 overflow-y-auto lg:max-h-none">
            {[...new Set(VISUAL_SIZE_PRESETS.map((p) => p.platform))].map((platform) => (
              <div key={platform}>
                <h3 className="mb-2 text-[11px] font-medium text-slate-300">{platform}</h3>
                <div className="space-y-1">
                  {VISUAL_SIZE_PRESETS.filter((p) => p.platform === platform).map((preset) => (
                    <button
                      key={preset.id}
                      className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-[10px] ${preset.id === active?.presetId ? 'border-indigo-400 bg-slate-800 text-orange-100' : 'border-transparent text-slate-400 hover:bg-slate-800'}`}
                      onClick={() => canEdit ? selectPreset(preset) : setIndex(Math.max(0, visuals.findIndex((v) => v.presetId === preset.id)))}
                    >
                      <span>{preset.name}</span>
                      <span className="ml-2 shrink-0 font-mono text-[8px] text-slate-500">{preset.width}×{preset.height}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </aside>

        <section
          data-tour="visual-canvas"
          className={`flex min-w-0 flex-col ${dropActive ? 'ring-2 ring-inset ring-orange-400' : ''}`}
          onDragOver={(e) => { if (canEdit) { e.preventDefault(); setDropActive(true); } }}
          onDragLeave={() => setDropActive(false)}
          onDrop={(e) => {
            e.preventDefault(); setDropActive(false);
            const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'));
            if (file && project && canEdit) {
              void run('Uploading dropped image', async () => {
                const form = new FormData(); form.append('file', file); form.append('workspaceSlug', project.workspace.slug);
                const data = await requestJson<{ url: string }>('/api/uploads', { method: 'POST', body: form });
                update({ screenshotUrl: data.url });
              });
            }
          }}
        >
          <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
            <span className="studio-label">{active?.platform || 'Canvas'} / {active ? `${active.width} × ${active.height}` : 'No canvas'}</span>
            <span className="text-[10px] text-slate-500">{dirty ? 'Unsaved changes · Ctrl+V or drop image' : 'Composition preview · Ctrl+V or drop image'}</span>
          </div>
          <div className="studio-canvas flex-1"><VisualPreview visual={active} /></div>
          <div className="flex gap-2 overflow-x-auto border-t border-slate-800 px-5 py-4">
            {visuals.map((v, i) => (
              <button key={v.id} onClick={() => { setIndex(i); setDownload(null); }} className={`whitespace-nowrap rounded-lg border px-4 py-2 text-[10px] ${i === index ? 'border-indigo-400 text-orange-100' : 'border-slate-700 text-slate-400'}`}>
                {v.platform} / {v.width}×{v.height}
              </button>
            ))}
          </div>
        </section>

        <aside data-tour="visual-inspector" className="studio-panel border-t lg:border-l lg:border-t-0">
          <div className="flex gap-5 border-b border-slate-700 pb-4">
            <button className={`text-xs ${tab === 'content' ? 'text-orange-200' : 'text-slate-400'}`} onClick={() => setTab('content')}>Content</button>
            <button className={`text-xs ${tab === 'style' ? 'text-orange-200' : 'text-slate-400'}`} onClick={() => setTab('style')}>Layout &amp; Export</button>
          </div>
          <fieldset disabled={!canEdit || Boolean(busy)} className="space-y-5">
            {active && tab === 'content' && (
              <>
                <label className="block"><span className="field-label">Headline</span><textarea className="field" rows={4} value={active.headline} onChange={(e) => update({ headline: e.target.value })} maxLength={300} /></label>
                <label className="block"><span className="field-label">Supporting copy</span><textarea className="field" rows={3} value={active.subheadline} onChange={(e) => update({ subheadline: e.target.value })} maxLength={1000} /></label>
                <label className="block"><span className="field-label">Call to action</span><input className="field" value={active.ctaLabel} onChange={(e) => update({ ctaLabel: e.target.value })} maxLength={100} placeholder="Optional" /></label>
                <div className="space-y-2">
                  <label className="btn-secondary w-full !text-xs"><Upload size={13} /> Upload product image<input type="file" className="hidden" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file && project) run('Uploading image', async () => { const form = new FormData(); form.append('file', file); form.append('workspaceSlug', project.workspace.slug); const data = await requestJson<{ url: string }>('/api/uploads', { method: 'POST', body: form }); update({ screenshotUrl: data.url }); }); e.target.value = ''; }} /></label>
                  <button type="button" className="btn-secondary w-full !text-xs" onClick={() => setMediaOpen(true)}><FolderOpen size={13} /> Choose from media library</button>
                </div>
                {active.screenshotUrl && <button type="button" className="text-[10px] text-slate-400" onClick={() => update({ screenshotUrl: '' })}>Remove product image</button>}
                <div className="space-y-3 border-t border-slate-700 pt-5">
                  <h3 className="studio-label">Refine with AI</h3>
                  <button type="button" className="btn-secondary w-full !text-xs" disabled={!active.headline} onClick={() => run('Refining copy', async () => { await save(); const data = await requestJson<{ project: Project }>(`/api/visual-projects/${pid}`, { method: 'PATCH', body: JSON.stringify({ averyAction: 'headline', visualId: active.id }) }); setVisuals(JSON.parse(data.project.visualsJson)); setNotice('Copy refined with workspace brand knowledge.'); })}><Sparkles size={13} /> Refine this copy</button>
                  <select aria-label="Translation language" value={locale} onChange={(e) => setLocale(e.target.value)} className="field">{TRANSLATION_LOCALES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select>
                  <button type="button" className="btn-secondary w-full !text-xs" onClick={() => run('Translating copy', async () => { await save(); const data = await requestJson<{ project: Project }>(`/api/visual-projects/${pid}`, { method: 'PATCH', body: JSON.stringify({ averyAction: 'translate', visualId: active.id, locale }) }); setVisuals(JSON.parse(data.project.visualsJson)); setNotice('This canvas has been translated and saved.'); })}><Globe size={13} /> Translate copy</button>
                </div>
              </>
            )}
            {active && tab === 'style' && (
              <>
                <label className="block"><span className="field-label">Layout template</span>
                  <select className="field !text-xs" value={active.templateId || 'capture'} onChange={(e) => update({ templateId: e.target.value as VisualCanvasItem['templateId'] })}>
                    <option value="capture">Editorial stack (Default)</option>
                    <option value="split">50/50 Split showcase</option>
                    <option value="spotlight">Framed product spotlight</option>
                    <option value="minimal">Centered typographic statement</option>
                    <option value="bento">Structured card</option>
                  </select>
                </label>
                {([{ key: 'backgroundColor', label: 'Background' }, { key: 'headlineColor', label: 'Text' }, { key: 'ctaBgColor', label: 'Accent / CTA' }, { key: 'ctaTextColor', label: 'CTA text' }] as const).map(({ key, label }) => (
                  <label key={key} className="flex items-center justify-between text-xs text-slate-300">
                    {label}
                    <input aria-label={`${label} color`} type="color" value={active[key]} onChange={(e) => update({ [key]: e.target.value })} />
                  </label>
                ))}
                <label className="block border-t border-slate-700 pt-5"><span className="field-label">Single-canvas format</span>
                  <select className="field" value={format} onChange={(e) => setFormat(e.target.value as typeof format)}>
                    <option value="png">PNG / Still image</option>
                    <option value="mp4">MP4 / Motion card</option>
                  </select>
                </label>
                <button type="button" className="btn-secondary w-full !text-xs !text-red-300" onClick={() => { setVisuals(visuals.filter((_, i) => i !== index)); setIndex(Math.max(0, index - 1)); setDirty(true); }}><Trash2 size={13} /> Remove canvas</button>
              </>
            )}
          </fieldset>
          {tab === 'style' && exports.length > 0 && (
            <div className="space-y-2 border-t border-slate-700 pt-5">
              <h3 className="studio-label">Recent exports</h3>
              {exports.slice(0, 6).map((item) => (
                <a key={item.id} href={`${item.fileUrl}?download=1`} className="block rounded-lg border border-slate-700 p-2.5 text-[11px] hover:border-slate-500">
                  <span className="flex justify-between"><span>{item.presetName}</span><Download size={12} /></span>
                  <span className="mt-1 block text-[9px] text-slate-400">{item.fileSize} · {new Date(item.createdAt).toLocaleString()}</span>
                </a>
              ))}
            </div>
          )}
        </aside>
      </main>

      <CommentsDrawer open={commentsOpen} onClose={() => setCommentsOpen(false)} assetType="VISUAL" assetId={pid} activeStepId={active?.id} />
      <MediaLibraryPicker open={mediaOpen} onClose={() => setMediaOpen(false)} workspaceSlug={project?.workspace.slug} filter="image" onSelect={(item) => update({ screenshotUrl: item.url })} />
      <CoachmarkTour open={tourOpen} steps={VISUAL_TOUR_STEPS} index={tourStep} onIndex={setTourStep} onClose={() => setTourOpen(false)} />
      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        shortcuts={[
          { keys: ['Ctrl', 'S'], description: 'Save all canvases' },
          { keys: ['Ctrl', 'V'], description: 'Paste screenshot from clipboard' },
          { keys: ['?'], description: 'Toggle keyboard shortcuts' },
        ]}
      />
    </div>
  );
}
