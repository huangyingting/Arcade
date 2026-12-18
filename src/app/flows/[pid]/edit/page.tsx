'use client';

import { use, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Plus, Image as ImageIcon, Upload, Layers, MousePointer2, MessageSquare, ArrowUp, ArrowDown,
  Trash2, Loader2, Download, Globe, Sparkles, Copy, Eye, Undo2, Redo2, EyeOff, Film,
  FolderOpen, History, RefreshCw, Play, ArrowLeft, ArrowRight, RotateCcw, Compass, Keyboard, Share2,
} from 'lucide-react';
import { requestJson, errorMessage } from '@/lib/client';
import { blankStep, defaultDesign } from '@/lib/content';
import { StudioHeader } from '@/components/studio/StudioHeader';
import { FlowCanvas, type SelectedOverlay } from '@/components/studio/FlowCanvas';
import { CommentsDrawer } from '@/components/studio/CommentsDrawer';
import { MediaLibraryPicker } from '@/components/studio/MediaLibraryPicker';
import { ShareAccessPanel, type ShareSettingsSummary } from '@/components/studio/ShareAccessPanel';
import { ShareEmbedModal } from '@/components/studio/ShareEmbedModal';
import { CoachmarkTour, ShortcutsModal, type TourStep } from '@/components/studio/CoachmarkTour';
import { useI18n } from '@/lib/i18n';
import type { FlowStep, FlowDesignConfig, ChapterFormField } from '@/types/domain';
import { ELEVENLABS_VOICES, TRANSLATION_LOCALES } from '@/types/domain';
import type { DynamicVariable } from '@/lib/variables';

const FLOW_TOUR_STEPS: TourStep[] = [
  { target: 'flow-rail', title: 'Story rail: drag steps & capture', body: 'Drag step thumbnails to reorder your walkthrough, batch upload screenshots, or capture any public website URL directly into steps.' },
  { target: 'flow-tools', title: 'Direct canvas tools & instant paste', body: 'Place clickable Hotspots, Callouts, or PII Blur Masks. Drag any overlay to move, drag the bottom-right corner of blur masks to resize, or press Ctrl+V / drop images straight onto the canvas.', tip: 'Click an overlay to select it, use Arrow keys to nudge, and press Delete to remove.' },
  { target: 'flow-inspector', title: 'Vision AI, Whisper & Branching', body: 'Use Vision copy to write grounded step narration from screenshots, Auto-blur PII to mask sensitive data, or Transcribe/Auto-split MP4 recordings into steps.' },
  { target: 'flow-actions', title: 'Preview before publishing & Share QR', body: 'Toggle Preview to test hotspots, variables, and forms live without publishing. Click Share / QR for direct links, iframe embeds, and a local mobile QR code.' },
];

type Flow = {
  id: string; name: string; description?: string | null; status: string; shareId: string; role: string;
  version: number; teamId?: string | null; isTemplate?: boolean;
  stepsJson: string; designJson: string; variablesJson?: string; menuJson?: string; tagsJson?: string;
  translationsJson: string; hasUnpublishedChanges?: boolean;
  shareSettingsSummary?: ShareSettingsSummary;
  teams?: { id: string; name: string; slug: string }[];
  versions?: { id: string; versionNumber: number; createdAt: string }[];
  workspace: { slug: string };
};

const FORM_FIELD_PRESETS: Array<{ key: ChapterFormField['key']; label: string; placeholder: string }> = [
  { key: 'email', label: 'Work email', placeholder: 'you@company.com' },
  { key: 'fullName', label: 'Full name', placeholder: 'Alex Rivera' },
  { key: 'company', label: 'Company', placeholder: 'Acme Corp' },
  { key: 'role', label: 'Role / title', placeholder: 'Product Marketing Lead' },
];

export default function FlowEditor({ params }: { params: Promise<{ pid: string }> }) {
  const { pid } = use(params);
  const router = useRouter();
  const { t } = useI18n();
  const [flow, setFlow] = useState<Flow | null>(null);
  const [steps, setSteps] = useState<FlowStep[]>([]);
  const [design, setDesign] = useState<Partial<FlowDesignConfig>>(defaultDesign);
  const [variables, setVariables] = useState<DynamicVariable[]>([]);
  const [menuEnabled, setMenuEnabled] = useState(true);
  const [tagsText, setTagsText] = useState('');
  const [teamId, setTeamId] = useState('');
  const [isTemplate, setIsTemplate] = useState(false);
  const [index, setIndex] = useState(0);
  const [tab, setTab] = useState<'step' | 'theme' | 'share'>('step');
  const [tool, setTool] = useState<'select' | 'hotspot' | 'callout' | 'blur'>('select');
  const [sourceUrl, setSourceUrl] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [autosave, setAutosave] = useState(false);
  const [exportUrl, setExportUrl] = useState('');
  const [exportLabel, setExportLabel] = useState('MP4');
  const [locale, setLocale] = useState('zh-CN');
  const [translateAudio, setTranslateAudio] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [mediaOpen, setMediaOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [previewCompleted, setPreviewCompleted] = useState(false);
  const [selectedOverlay, setSelectedOverlay] = useState<SelectedOverlay | null>(null);
  const [dragStepIndex, setDragStepIndex] = useState<number | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [tourStep, setTourStep] = useState(0);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const active = steps[index] || null;
  const canEdit = Boolean(flow && flow.role !== 'VIEWER');

  function hydrate(loaded: Flow) {
    setFlow((prev) => ({ ...prev, ...loaded, teams: loaded.teams || prev?.teams, versions: loaded.versions || prev?.versions }));
    setSteps(JSON.parse(loaded.stepsJson));
    setDesign({ ...defaultDesign, ...JSON.parse(loaded.designJson) });
    setVariables(() => { try { return JSON.parse(loaded.variablesJson || '[]'); } catch { return []; } });
    setMenuEnabled(() => { try { return JSON.parse(loaded.menuJson || '{"enabled":true}').enabled !== false; } catch { return true; } });
    setTagsText(() => { try { return (JSON.parse(loaded.tagsJson || '[]') as string[]).join(', '); } catch { return ''; } });
    setTeamId(loaded.teamId || '');
    setIsTemplate(Boolean(loaded.isTemplate));
    setDirty(false);
  }

  useEffect(() => {
    requestJson<{ flow: Flow }>(`/api/flows/${pid}`).then(({ flow }) => hydrate(flow)).catch((e) => setError(errorMessage(e)));
  }, [pid]);

  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault(); };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  // Clear overlay selection when switching steps
  useEffect(() => { setSelectedOverlay(null); }, [index]);

  // Keyboard shortcuts (Undo/Redo, Save, Shortcuts ?, Overlay Delete & Arrow nudge) + Clipboard Ctrl+V screenshot paste
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const inField = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's' && canEdit) {
        e.preventDefault();
        void perform(() => save());
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !inField) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (e.key === '?' && !inField) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape') {
        setSelectedOverlay(null);
        setTool('select');
        return;
      }
      if (canEdit && !previewMode && !inField && selectedOverlay && active) {
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          if (selectedOverlay.kind === 'hotspot') update({ hotspots: active.hotspots.filter((h) => h.id !== selectedOverlay.id) });
          else if (selectedOverlay.kind === 'callout') update({ callouts: active.callouts.filter((c) => c.id !== selectedOverlay.id) });
          else update({ areas: active.areas.filter((a) => a.id !== selectedOverlay.id) });
          setSelectedOverlay(null);
          return;
        }
        const delta = e.shiftKey ? 0.02 : 0.005;
        let dx = 0; let dy = 0;
        if (e.key === 'ArrowLeft') dx = -delta;
        else if (e.key === 'ArrowRight') dx = delta;
        else if (e.key === 'ArrowUp') dy = -delta;
        else if (e.key === 'ArrowDown') dy = delta;
        if (dx !== 0 || dy !== 0) {
          e.preventDefault();
          const clamp = (val: number, max: number) => Number(Math.max(0.01, Math.min(max, val)).toFixed(4));
          if (selectedOverlay.kind === 'hotspot') {
            update({ hotspots: active.hotspots.map((h) => h.id === selectedOverlay.id ? { ...h, x: clamp(h.x + dx, 0.96), y: clamp(h.y + dy, 0.94) } : h) });
          } else if (selectedOverlay.kind === 'callout') {
            update({ callouts: active.callouts.map((c) => c.id === selectedOverlay.id ? { ...c, x: clamp(c.x + dx, 0.96), y: clamp(c.y + dy, 0.94) } : c) });
          } else {
            update({ areas: active.areas.map((a) => a.id === selectedOverlay.id ? { ...a, x: clamp(a.x + dx, 0.96), y: clamp(a.y + dy, 0.94) } : a) });
          }
        }
      }
    }
    function onPaste(e: ClipboardEvent) {
      if (!canEdit || !flow || previewMode) return;
      const inField = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (inField) return;
      const item = Array.from(e.clipboardData?.items || []).find((it) => it.type.startsWith('image/'));
      const file = item?.getAsFile();
      if (!file) return;
      e.preventDefault();
      void perform(async () => {
        const form = new FormData();
        form.append('file', file, file.name || `pasted-${Date.now()}.png`);
        form.append('workspaceSlug', flow.workspace.slug);
        const { url } = await requestJson<{ url: string }>('/api/uploads', { method: 'POST', body: form });
        if (active && active.type !== 'CHAPTER' && !active.mediaUrl) {
          update({ mediaUrl: url, type: 'IMAGE' });
          setNotice('Pasted screenshot into the current step.');
        } else {
          const nextStep = { ...blankStep(steps.length), title: `Screenshot ${steps.length + 1}`, mediaUrl: url, type: 'IMAGE' as const };
          pushUndo([...steps, nextStep]);
          setIndex(steps.length);
          setNotice('Pasted screenshot as a new step.');
        }
      });
    }
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('paste', onPaste); };
  });

  // Optional debounced autosave (saves draft only; never alters live published snapshot)
  useEffect(() => {
    if (!autosave || !dirty || busy || !canEdit || !flow) return;
    const timer = setTimeout(() => { void perform(() => save()); }, 2500);
    return () => clearTimeout(timer);
  }, [autosave, dirty, steps, design, variables, menuEnabled, tagsText, teamId, isTemplate]);

  function pushUndo(nextSteps: FlowStep[]) {
    setUndoStack((prev) => [...prev.slice(-29), JSON.stringify(steps)]);
    setRedoStack([]);
    setSteps(nextSteps);
    setDirty(true);
  }
  function undo() {
    if (!undoStack.length) return;
    const previous = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r.slice(-29), JSON.stringify(steps)]);
    setUndoStack((u) => u.slice(0, -1));
    setSteps(JSON.parse(previous));
    setDirty(true);
  }
  function redo() {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u.slice(-29), JSON.stringify(steps)]);
    setRedoStack((r) => r.slice(0, -1));
    setSteps(JSON.parse(next));
    setDirty(true);
  }

  async function perform(action: () => Promise<void>) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  async function save(status?: string, publishSnapshot = false) {
    const tags = tagsText.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 20);
    const keepLiveFrozen = !status && !publishSnapshot && flow?.status === 'PUBLISHED';
    const { flow: updated } = await requestJson<{ flow: Flow }>(`/api/flows/${pid}`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: flow?.name,
        expectedVersion: flow?.version,
        teamId: teamId || null,
        isTemplate,
        tags,
        variables,
        menu: { enabled: menuEnabled, items: [] },
        steps,
        design,
        ...(keepLiveFrozen ? { draftOnly: true } : {}),
        ...(publishSnapshot ? { publishSnapshot: true } : {}),
        ...(status ? { status } : {}),
      }),
    });
    hydrate(updated);
    setNotice(
      status === 'PUBLISHED'
        ? 'Published. Anyone with access can view this demo.'
        : publishSnapshot
          ? 'Live published version updated with your latest draft.'
          : status === 'DRAFT'
            ? 'Unpublished. This demo is now private.'
            : 'All changes saved.',
    );
  }

  function update(patch: Partial<FlowStep>) {
    pushUndo(steps.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  }
  function add(chapter = false) {
    pushUndo([...steps, blankStep(steps.length, chapter)]);
    setIndex(steps.length);
  }
  function move(direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= steps.length) return;
    const next = [...steps];
    [next[index], next[target]] = [next[target], next[index]];
    pushUndo(next.map((s, i) => ({ ...s, order: i })));
    setIndex(target);
  }
  function reorderStep(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || from >= steps.length || to >= steps.length) return;
    const next = [...steps];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    pushUndo(next.map((s, i) => ({ ...s, order: i })));
    setIndex(to);
  }
  function duplicateActiveStep() {
    if (!active) return;
    const cloned: FlowStep = {
      ...JSON.parse(JSON.stringify(active)),
      id: crypto.randomUUID(),
      title: `${active.title} (Copy)`.slice(0, 120),
      hotspots: active.hotspots.map((h) => ({ ...h, id: crypto.randomUUID() })),
      callouts: active.callouts.map((c) => ({ ...c, id: crypto.randomUUID() })),
      areas: active.areas.map((a) => ({ ...a, id: crypto.randomUUID() })),
    };
    const next = [...steps.slice(0, index + 1), cloned, ...steps.slice(index + 1)].map((s, i) => ({ ...s, order: i }));
    pushUndo(next);
    setIndex(index + 1);
    setNotice('Duplicated step.');
  }
  function handleResizeArea(id: string, width: number, height: number) {
    setSteps((prev) => prev.map((s, i) => (
      i !== index ? s : { ...s, areas: s.areas.map((a) => (a.id === id ? { ...a, width, height } : a)) }
    )));
    setDirty(true);
  }
  function annotate(event: React.MouseEvent<HTMLDivElement>) {
    if (!canEdit || !active || tool === 'select') return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.max(0.03, Math.min(0.9, (event.clientX - rect.left) / rect.width));
    const y = Math.max(0.03, Math.min(0.85, (event.clientY - rect.top) / rect.height));
    if (tool === 'hotspot') {
      update({
        hotspots: [
          ...active.hotspots,
          { id: crypto.randomUUID(), x, y, style: 'beacon', color: design.primaryColor || '#b95030', tooltipText: 'Continue', tooltipPosition: 'bottom', trigger: 'click', targetType: 'next_step' },
        ],
      });
    } else if (tool === 'callout') {
      update({
        callouts: [
          ...active.callouts,
          { id: crypto.randomUUID(), x, y, title: 'Add context', body: '', theme: 'light', pointerDirection: 'none', showNavButtons: false, primaryButtonLabel: 'Next' },
        ],
      });
    } else if (tool === 'blur') {
      update({
        areas: [
          ...active.areas,
          { id: crypto.randomUUID(), mode: 'blur', x: Math.max(0.01, x - 0.1), y: Math.max(0.01, y - 0.05), width: 0.22, height: 0.1, intensity: 14 },
        ],
      });
    }
    setTool('select');
  }

  function handleDragOverlay(kind: 'hotspot' | 'callout' | 'area', id: string, x: number, y: number) {
    setSteps((prev) => prev.map((s, i) => {
      if (i !== index) return s;
      if (kind === 'hotspot') return { ...s, hotspots: s.hotspots.map((h) => (h.id === id ? { ...h, x, y } : h)) };
      if (kind === 'callout') return { ...s, callouts: s.callouts.map((c) => (c.id === id ? { ...c, x, y } : c)) };
      return { ...s, areas: s.areas.map((a) => (a.id === id ? { ...a, x, y } : a)) };
    }));
    setDirty(true);
  }

  async function uploadFiles(files: FileList) {
    if (!flow || !files.length) return;
    const list = Array.from(files);
    if (list.length === 1 && active && active.type !== 'CHAPTER') {
      const file = list[0];
      const form = new FormData(); form.append('file', file); form.append('workspaceSlug', flow.workspace.slug);
      const { url } = await requestJson<{ url: string }>('/api/uploads', { method: 'POST', body: form });
      update({ mediaUrl: url, type: file.type === 'video/mp4' ? 'VIDEO' : 'IMAGE' });
      return;
    }
    const appended: FlowStep[] = [];
    for (const file of list) {
      const form = new FormData(); form.append('file', file); form.append('workspaceSlug', flow.workspace.slug);
      const { url } = await requestJson<{ url: string }>('/api/uploads', { method: 'POST', body: form });
      appended.push({
        ...blankStep(steps.length + appended.length),
        title: file.name.replace(/\.[^.]+$/, '').slice(0, 120) || `Step ${steps.length + appended.length + 1}`,
        mediaUrl: url,
        type: file.type === 'video/mp4' ? 'VIDEO' : 'IMAGE',
      });
    }
    pushUndo([...steps, ...appended]);
    setIndex(steps.length);
    setNotice(`Uploaded ${appended.length} step${appended.length === 1 ? '' : 's'}.`);
  }

  const shareUrl = typeof window === 'undefined' || !flow ? '' : `${window.location.origin}/share/${flow.shareId}`;

  return (
    <div className="studio">
      <StudioHeader
        kind="Interactive demo / Studio"
        name={flow?.name || ''}
        workspaceSlug={flow?.workspace.slug}
        status={flow?.status}
        busy={busy}
        canEdit={canEdit}
        onName={(name) => { if (flow) setFlow({ ...flow, name }); setDirty(true); }}
        onSave={() => perform(() => save())}
        onPublish={() => perform(() => save(flow?.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED'))}
        shareUrl={shareUrl}
      >
        <span className="mr-1 hidden text-[10px] text-slate-400 xl:inline">
          {dirty ? 'Unsaved draft' : flow?.hasUnpublishedChanges ? t.unpublishedEdits : notice ? t.saved : ''}
        </span>
        <div data-tour="flow-actions" className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={previewMode}
            disabled={!steps.length}
            onClick={() => {
              if (!previewMode) { setPreviewIndex(index); setPreviewCompleted(false); }
              setPreviewMode((p) => !p);
            }}
            className={`btn-secondary !min-h-10 !px-3 !text-xs ${previewMode ? '!border-orange-400 !text-orange-200' : ''}`}
          >
            <Play size={13} /> {previewMode ? 'Exit preview' : 'Preview'}
          </button>
          <button type="button" onClick={() => setShareOpen(true)} className="btn-secondary !min-h-10 !px-3 !text-xs">
            <Share2 size={13} /> Share / QR
          </button>
          <button type="button" onClick={() => { setTourStep(0); setTourOpen((v) => !v); }} className="btn-secondary !min-h-10 !px-3 !text-xs" title="Toggle interactive guide">
            <Compass size={13} /> Guide
          </button>
          <button type="button" onClick={() => setShortcutsOpen(true)} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" className="rounded p-2 text-slate-300 hover:bg-slate-800">
            <Keyboard size={14} />
          </button>
        </div>
        {canEdit && flow?.status === 'PUBLISHED' && (flow.hasUnpublishedChanges || dirty) && (
          <button disabled={busy} onClick={() => perform(() => save(undefined, true))} className="btn-primary !min-h-10 !px-3 !text-xs">
            <RefreshCw size={12} /> {t.updateLive}
          </button>
        )}
        {canEdit && (
          <>
            <button aria-label={t.undo} title={t.undo} disabled={!undoStack.length} onClick={undo} className="rounded p-2 text-slate-300 hover:bg-slate-800 disabled:opacity-30"><Undo2 size={14} /></button>
            <button aria-label={t.redo} title={t.redo} disabled={!redoStack.length} onClick={redo} className="rounded p-2 text-slate-300 hover:bg-slate-800 disabled:opacity-30"><Redo2 size={14} /></button>
          </>
        )}
        <button onClick={() => setCommentsOpen(true)} className="btn-secondary !min-h-10 !px-3 !text-xs">
          <MessageSquare size={13} /> {t.comments}
        </button>
        <button
          disabled={busy || !steps.length || !canEdit}
          onClick={() => perform(async () => {
            await save();
            const data = await requestJson<{ downloadUrl: string }>(`/api/flows/${pid}/export-video`, { method: 'POST', body: JSON.stringify({ format: 'mp4' }) });
            setExportUrl(data.downloadUrl); setExportLabel('MP4');
          })}
          className="btn-secondary !min-h-10 !px-3 !text-xs"
        >
          <Download size={13} /> MP4
        </button>
        <button
          disabled={busy || !steps.length || !canEdit}
          onClick={() => perform(async () => {
            await save();
            const data = await requestJson<{ downloadUrl: string }>(`/api/flows/${pid}/export-video`, { method: 'POST', body: JSON.stringify({ format: 'gif' }) });
            setExportUrl(data.downloadUrl); setExportLabel('GIF');
          })}
          className="btn-secondary !min-h-10 !px-3 !text-xs"
        >
          <Download size={13} /> GIF
        </button>
      </StudioHeader>

      {(error || notice || exportUrl) && (
        <div className="space-y-2 border-b border-slate-800 px-5 py-3" aria-live="polite">
          {error && <p className="status-error" role="alert">{error}</p>}
          {notice && <p className="text-xs text-emerald-300">{notice}</p>}
          {exportUrl && <a href={`${exportUrl}?download=1`} download className="inline-flex items-center gap-2 text-xs text-orange-200"><Download size={13} /> Download rendered {exportLabel}</a>}
        </div>
      )}

      <main id="main-content" className="studio-layout">
        <aside data-tour="flow-rail" className="studio-panel border-b lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between">
            <h2 className="studio-label">Story / {steps.length} steps</h2>
            {canEdit && <button aria-label="Add step" onClick={() => add()} className="rounded p-1 text-slate-300 hover:bg-slate-700"><Plus size={16} /></button>}
          </div>
          <div className="flex gap-2 overflow-x-auto lg:flex-col">
            {steps.map((step, i) => (
              <button
                key={step.id}
                draggable={canEdit}
                onDragStart={() => setDragStepIndex(i)}
                onDragOver={(e) => { if (canEdit && dragStepIndex !== null) e.preventDefault(); }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragStepIndex !== null) reorderStep(dragStepIndex, i);
                  setDragStepIndex(null);
                }}
                onDragEnd={() => setDragStepIndex(null)}
                onClick={() => { setIndex(i); if (previewMode) { setPreviewIndex(i); setPreviewCompleted(false); } }}
                aria-pressed={(previewMode ? previewIndex : index) === i}
                title={canEdit ? 'Click to edit · drag to reorder' : undefined}
                className={`min-w-32 rounded-lg border p-2 text-left transition lg:w-full ${(previewMode ? previewIndex : index) === i ? 'border-indigo-400 bg-slate-800' : 'border-slate-700 hover:border-slate-500'} ${dragStepIndex === i ? 'opacity-50' : ''}`}
              >
                <div className="grid h-20 place-items-center overflow-hidden rounded bg-slate-800">
                  {step.mediaUrl ? <img src={step.mediaUrl} alt="" className="h-20 w-full object-cover" /> : step.type === 'CHAPTER' ? <Layers size={20} className="text-slate-500" /> : <ImageIcon size={20} className="text-slate-500" />}
                </div>
                <span className="mt-2 block truncate text-[11px] text-slate-200">
                  <span className="mr-2 font-mono text-[9px] text-slate-500">{String(i + 1).padStart(2, '0')}</span>
                  {step.title}
                </span>
              </button>
            ))}
          </div>
          {canEdit && (
            <div className="space-y-3 border-t border-slate-700 pt-5">
              <button className="btn-secondary w-full !text-xs" onClick={() => add(true)}><Plus size={13} /> Add chapter</button>
              <button className="btn-secondary w-full !text-xs" onClick={() => fileInput.current?.click()}><Upload size={13} /> Batch upload images</button>
              <label className="block">
                <span className="studio-label mb-2 block">Capture your website</span>
                <input aria-label="Capture website URL" type="url" className="field !text-xs" placeholder="https://your-product.com" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} />
              </label>
              <button
                disabled={busy || !sourceUrl}
                onClick={() => perform(async () => {
                  await save();
                  const data = await requestJson<{ steps: FlowStep[] }>(`/api/flows/${pid}/capture`, { method: 'POST', body: JSON.stringify({ url: sourceUrl }) });
                  pushUndo(data.steps); setIndex(data.steps.length - 1); setNotice('Website captured. Review each step before publishing.');
                })}
                className="btn-secondary w-full !text-xs"
              >
                {busy ? <Loader2 size={13} className="animate-spin" /> : <Globe size={13} />} Capture website
              </button>
              <label className="flex items-center justify-between pt-2 text-[11px] text-slate-400">
                <span>{t.autosaveOn}</span>
                <input type="checkbox" checked={autosave} onChange={(e) => setAutosave(e.target.checked)} />
              </label>
            </div>
          )}
        </aside>

        <section
          className={`flex min-w-0 flex-col ${dropActive ? 'ring-2 ring-inset ring-orange-400' : ''}`}
          onDragOver={(e) => { if (canEdit && !previewMode && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropActive(true); } }}
          onDragLeave={() => setDropActive(false)}
          onDrop={(e) => {
            if (!e.dataTransfer.files?.length) return;
            e.preventDefault();
            setDropActive(false);
            if (canEdit && !previewMode) void perform(() => uploadFiles(e.dataTransfer.files));
          }}
        >
          <div data-tour="flow-tools" className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3">
            {previewMode ? (
              <>
                <span className="studio-label text-orange-200">
                  Interactive preview — Step {Math.min(previewIndex + 1, Math.max(1, steps.length))} / {steps.length} (draft changes included)
                </span>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => { setPreviewIndex(0); setPreviewCompleted(false); }} className="btn-secondary !min-h-8 !px-2.5 !text-[11px]"><RotateCcw size={12} /> Restart</button>
                  <button type="button" onClick={() => setPreviewMode(false)} className="btn-primary !min-h-8 !px-3 !text-[11px]">Back to editor</button>
                </div>
              </>
            ) : (
              <>
                <span className="studio-label">
                  {active ? `Step ${index + 1} / ${steps.length}` : 'Canvas'}
                  {tool !== 'select'
                    ? ` — Click canvas to place ${tool}`
                    : selectedOverlay
                      ? ' — Selected: Arrow keys to nudge · Delete to remove'
                      : ' — Drag overlays · Ctrl+V or drop images to upload'}
                </span>
                <div className="flex gap-1">
                  {canEdit && [
                    { id: 'select', icon: MousePointer2, label: 'Select / Drag' },
                    { id: 'hotspot', icon: Plus, label: 'Hotspot' },
                    { id: 'callout', icon: MessageSquare, label: 'Callout' },
                    { id: 'blur', icon: EyeOff, label: 'PII Blur Mask' },
                  ].map(({ id, icon: Icon, label }) => (
                    <button
                      key={id}
                      aria-label={`${id} tool`}
                      title={label}
                      aria-pressed={tool === id}
                      onClick={() => setTool(id as typeof tool)}
                      className={`flex items-center gap-1 rounded px-2.5 py-1.5 text-[11px] ${tool === id ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'}`}
                    >
                      <Icon size={14} /> <span className="hidden xl:inline">{label}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          <div className="studio-canvas flex-1">
            {previewMode ? (
              previewCompleted ? (
                <div className="grid aspect-video w-full place-items-center rounded-xl border border-slate-700 bg-[#1c251b] p-8 text-center">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-widest text-orange-200">Preview complete</p>
                    <h3 className="mt-2 text-xl font-medium text-white">You’ve reached the end of this walkthrough.</h3>
                    <div className="mt-5 flex justify-center gap-3">
                      <button type="button" className="btn-primary !text-xs" onClick={() => { setPreviewIndex(0); setPreviewCompleted(false); }}><RotateCcw size={13} /> Replay preview</button>
                      <button type="button" className="btn-secondary !text-xs" onClick={() => setPreviewMode(false)}>Return to editor</button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="w-full space-y-4">
                  <FlowCanvas
                    step={steps[previewIndex] || null}
                    design={design}
                    variables={variables}
                    editing={false}
                    onNext={() => {
                      if (previewIndex + 1 >= steps.length) setPreviewCompleted(true);
                      else setPreviewIndex(previewIndex + 1);
                    }}
                    onChapterButton={(b) => {
                      if (b.action === 'replay') { setPreviewIndex(0); setPreviewCompleted(false); }
                      else if (b.action === 'jump_to_step') setPreviewIndex(Math.max(0, steps.findIndex((s) => s.id === b.targetStepId)));
                      else if (previewIndex + 1 >= steps.length) setPreviewCompleted(true);
                      else setPreviewIndex(previewIndex + 1);
                    }}
                    onHotspot={(hotspotId) => {
                      const current = steps[previewIndex];
                      const hotspot = current?.hotspots.find((h) => h.id === hotspotId);
                      if (hotspot?.targetType === 'external_url' && hotspot.targetUrl) window.open(hotspot.targetUrl, '_blank', 'noopener,noreferrer');
                      else if (hotspot?.targetType === 'specific_step') setPreviewIndex(Math.max(0, steps.findIndex((s) => s.id === hotspot.targetStepId)));
                      else if (previewIndex + 1 >= steps.length) setPreviewCompleted(true);
                      else setPreviewIndex(previewIndex + 1);
                    }}
                  />
                  {steps[previewIndex]?.voiceover?.enabled && steps[previewIndex]?.voiceover?.audioUrl && (
                    <audio key={steps[previewIndex].voiceover.audioUrl} controls className="h-10 w-full" src={steps[previewIndex].voiceover.audioUrl} />
                  )}
                  {steps[previewIndex]?.chapter?.interactionMode === 'form' && (
                    <div className="rounded-xl border border-slate-700 bg-[#1c251b] p-4 text-xs text-slate-300">
                      <p className="font-semibold text-white">Lead form preview (dry run — submissions are not recorded in preview)</p>
                      <p className="mt-1 text-slate-400">Fields: {steps[previewIndex].chapter!.formFields.map((f) => f.label).join(', ') || 'Work email'}</p>
                      <button type="button" className="btn-primary mt-3 !min-h-8 !text-xs" onClick={() => { if (previewIndex + 1 >= steps.length) setPreviewCompleted(true); else setPreviewIndex(previewIndex + 1); }}>
                        Simulate submit &amp; continue
                      </button>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-3 pt-1">
                    <button type="button" disabled={previewIndex === 0} onClick={() => setPreviewIndex(Math.max(0, previewIndex - 1))} className="btn-secondary !min-h-9 !text-xs"><ArrowLeft size={13} /> Previous</button>
                    <span className="text-xs text-slate-400">{previewIndex + 1} / {steps.length} · {steps[previewIndex]?.title}</span>
                    <button type="button" onClick={() => { if (previewIndex + 1 >= steps.length) setPreviewCompleted(true); else setPreviewIndex(previewIndex + 1); }} className="btn-primary !min-h-9 !text-xs">{previewIndex === steps.length - 1 ? 'Finish' : 'Next'} <ArrowRight size={13} /></button>
                  </div>
                </div>
              )
            ) : (
              <FlowCanvas
                step={active}
                design={design}
                variables={variables}
                editing
                selectedOverlay={selectedOverlay}
                onSelectOverlay={(overlay) => { setSelectedOverlay(overlay); if (overlay) setTab('step'); }}
                onCanvasClick={(e) => {
                  if (tool === 'select') setSelectedOverlay(null);
                  annotate(e);
                }}
                onDragOverlay={canEdit ? handleDragOverlay : undefined}
                onResizeArea={canEdit ? handleResizeArea : undefined}
              />
            )}
          </div>
          {active && !previewMode && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 px-5 py-4">
              <div className="flex gap-2">
                <button aria-label="Move step earlier" disabled={!canEdit || index === 0} onClick={() => move(-1)} className="btn-quiet"><ArrowUp size={14} /></button>
                <button aria-label="Move step later" disabled={!canEdit || index === steps.length - 1} onClick={() => move(1)} className="btn-quiet"><ArrowDown size={14} /></button>
                <button aria-label="Duplicate step" title="Duplicate step" disabled={!canEdit} onClick={duplicateActiveStep} className="btn-quiet"><Copy size={14} /></button>
                <button aria-label="Delete step" disabled={!canEdit} onClick={() => { pushUndo(steps.filter((_, i) => i !== index)); setIndex(Math.max(0, index - 1)); }} className="btn-quiet !text-red-300"><Trash2 size={14} /></button>
              </div>
              <span className="text-[10px] text-slate-500">Drag steps to reorder · drag blur corners to resize · press ? for shortcuts.</span>
            </div>
          )}
        </section>

        <aside data-tour="flow-inspector" className="studio-panel border-t lg:border-l lg:border-t-0">
          <div className="flex gap-4 border-b border-slate-700 pb-3">
            {(['step', 'theme', 'share'] as const).map((id) => (
              <button key={id} onClick={() => setTab(id)} className={`text-xs capitalize ${tab === id ? 'text-orange-200' : 'text-slate-400'}`}>{id}</button>
            ))}
          </div>

          <input
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp,video/mp4"
            ref={fileInput}
            className="hidden"
            onChange={(e) => { if (e.target.files?.length) void perform(() => uploadFiles(e.target.files!)); e.target.value = ''; }}
          />

          <fieldset disabled={!canEdit || busy} className="space-y-5 disabled:opacity-70">
            {tab === 'step' && active && (
              <>
                <label className="block"><span className="field-label">Step title</span><input className="field" value={active.title} onChange={(e) => update({ title: e.target.value })} /></label>

                {active.type === 'CHAPTER' && active.chapter ? (
                  <>
                    <label className="block"><span className="field-label">Headline</span><input className="field" value={active.chapter.title} onChange={(e) => update({ chapter: { ...active.chapter!, title: e.target.value } })} /></label>
                    <label className="block"><span className="field-label">Supporting copy</span><textarea className="field" rows={3} value={active.chapter.subtitle} onChange={(e) => update({ chapter: { ...active.chapter!, subtitle: e.target.value } })} /></label>
                    <label className="flex items-center justify-between text-xs"><span>Chapter background</span><input type="color" aria-label="Chapter background color" value={active.chapter.backgroundValue.startsWith('#') ? active.chapter.backgroundValue : '#252d22'} onChange={(e) => update({ chapter: { ...active.chapter!, backgroundValue: e.target.value } })} /></label>
                    <label className="flex items-center justify-between gap-3 text-xs">
                      <span>Collect contact details (Lead form)</span>
                      <input
                        type="checkbox"
                        checked={active.chapter.interactionMode === 'form'}
                        onChange={(e) => update({
                          chapter: {
                            ...active.chapter!,
                            interactionMode: e.target.checked ? 'form' : 'buttons',
                            formFields: e.target.checked
                              ? [{ id: crypto.randomUUID(), key: 'email', label: 'Work email', placeholder: 'you@company.com', required: true }]
                              : [],
                          },
                        })}
                      />
                    </label>

                    {active.chapter.interactionMode === 'form' ? (
                      <div className="space-y-3 rounded-lg border border-slate-700 p-3">
                        <p className="studio-label">Lead form fields</p>
                        {FORM_FIELD_PRESETS.map((preset) => {
                          const enabled = active.chapter!.formFields.some((f) => f.key === preset.key);
                          return (
                            <label key={preset.key} className="flex items-center justify-between text-xs text-slate-300">
                              <span>{preset.label}</span>
                              <input
                                type="checkbox"
                                checked={enabled}
                                disabled={preset.key === 'email'}
                                onChange={(e) => {
                                  const next = e.target.checked
                                    ? [...active.chapter!.formFields, { id: crypto.randomUUID(), key: preset.key, label: preset.label, placeholder: preset.placeholder, required: preset.key === 'email' }]
                                    : active.chapter!.formFields.filter((f) => f.key !== preset.key);
                                  update({ chapter: { ...active.chapter!, formFields: next } });
                                }}
                              />
                            </label>
                          );
                        })}
                        <label className="flex items-center justify-between text-xs text-slate-300">
                          <span>Allow viewers to skip</span>
                          <input type="checkbox" checked={Boolean(active.chapter.allowSkipForm)} onChange={(e) => update({ chapter: { ...active.chapter!, allowSkipForm: e.target.checked } })} />
                        </label>
                        <label className="block">
                          <span className="field-label">Submit label</span>
                          <input className="field !text-xs" value={active.chapter.formSubmitLabel || 'Continue'} onChange={(e) => update({ chapter: { ...active.chapter!, formSubmitLabel: e.target.value } })} />
                        </label>
                      </div>
                    ) : (
                      <div className="space-y-2 rounded-lg border border-slate-700 p-3">
                        <div className="flex items-center justify-between">
                          <p className="studio-label">Chapter CTA buttons</p>
                          <button type="button" onClick={() => update({ chapter: { ...active.chapter!, buttons: [...active.chapter!.buttons, { id: crypto.randomUUID(), label: 'Continue', variant: 'primary', action: 'next_step' }] } })} className="text-[10px] text-orange-200">+ Add button</button>
                        </div>
                        {active.chapter.buttons.map((btn) => (
                          <div key={btn.id} className="space-y-2 border-t border-slate-800 pt-2">
                            <input className="field !text-xs" value={btn.label} onChange={(e) => update({ chapter: { ...active.chapter!, buttons: active.chapter!.buttons.map((b) => b.id === btn.id ? { ...b, label: e.target.value } : b) } })} />
                            <select className="field !text-xs" value={btn.action} onChange={(e) => update({ chapter: { ...active.chapter!, buttons: active.chapter!.buttons.map((b) => b.id === btn.id ? { ...b, action: e.target.value as typeof b.action } : b) } })}>
                              <option value="next_step">Go to next step</option>
                              <option value="jump_to_step">Jump to specific step</option>
                              <option value="external_url">Open external URL</option>
                              <option value="replay">Replay walkthrough</option>
                            </select>
                            {btn.action === 'jump_to_step' && (
                              <select className="field !text-xs" value={btn.targetStepId || ''} onChange={(e) => update({ chapter: { ...active.chapter!, buttons: active.chapter!.buttons.map((b) => b.id === btn.id ? { ...b, targetStepId: e.target.value } : b) } })}>
                                <option value="">Choose target step</option>
                                {steps.map((s, si) => <option key={s.id} value={s.id}>{si + 1}. {s.title}</option>)}
                              </select>
                            )}
                            {btn.action === 'external_url' && (
                              <input type="url" placeholder="https://your-product.com" className="field !text-xs" value={btn.targetUrl || ''} onChange={(e) => update({ chapter: { ...active.chapter!, buttons: active.chapter!.buttons.map((b) => b.id === btn.id ? { ...b, targetUrl: e.target.value } : b) } })} />
                            )}
                            <button type="button" className="text-[10px] text-red-300" onClick={() => update({ chapter: { ...active.chapter!, buttons: active.chapter!.buttons.filter((b) => b.id !== btn.id) } })}>Remove button</button>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="space-y-2">
                    <button type="button" className="btn-secondary w-full !text-xs" onClick={() => fileInput.current?.click()}><Upload size={14} /> {active.mediaUrl ? 'Replace media' : 'Upload screenshot or MP4'}</button>
                    <button type="button" className="btn-secondary w-full !text-xs" onClick={() => setMediaOpen(true)}><FolderOpen size={14} /> {t.mediaLibrary}</button>
                    {active.mediaUrl && active.type === 'IMAGE' && (
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          className="btn-secondary !text-[11px]"
                          onClick={() => perform(async () => {
                            await save();
                            const data = await requestJson<{ steps: FlowStep[] }>(`/api/flows/${pid}/ai-vision`, { method: 'POST', body: JSON.stringify({ stepId: active.id, mode: 'author' }) });
                            pushUndo(data.steps);
                            setNotice('Vision AI authored step copy and narration from your screenshot.');
                          })}
                        ><Sparkles size={12} /> Vision copy</button>
                        <button
                          type="button"
                          className="btn-secondary !text-[11px]"
                          onClick={() => perform(async () => {
                            await save();
                            const data = await requestJson<{ steps: FlowStep[]; detectedCount: number }>(`/api/flows/${pid}/ai-vision`, { method: 'POST', body: JSON.stringify({ stepId: active.id, mode: 'redact-pii' }) });
                            pushUndo(data.steps);
                            setNotice(data.detectedCount ? `Added ${data.detectedCount} PII blur mask(s). Review and adjust positions on the canvas.` : 'No sensitive PII regions were detected on this screenshot.');
                          })}
                        ><EyeOff size={12} /> Auto-blur PII</button>
                      </div>
                    )}
                    {active.mediaUrl && active.type === 'VIDEO' && (
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          className="btn-secondary !text-[11px]"
                          onClick={() => perform(async () => {
                            await save();
                            const data = await requestJson<{ steps: FlowStep[] }>(`/api/flows/${pid}/transcribe`, { method: 'POST', body: JSON.stringify({ stepId: active.id, mode: 'caption' }) });
                            pushUndo(data.steps);
                            setNotice('Video audio transcribed into this step’s narration script.');
                          })}
                        ><Sparkles size={12} /> Transcribe MP4</button>
                        <button
                          type="button"
                          className="btn-secondary !text-[11px]"
                          onClick={() => perform(async () => {
                            await save();
                            const data = await requestJson<{ steps: FlowStep[]; createdStepsCount: number }>(`/api/flows/${pid}/transcribe`, { method: 'POST', body: JSON.stringify({ stepId: active.id, mode: 'split-steps' }) });
                            pushUndo(data.steps);
                            setIndex(data.steps.length - 1);
                            setNotice(`Split video into ${data.createdStepsCount} screenshot step(s) with transcripts.`);
                          })}
                        ><Layers size={12} /> Auto-split steps</button>
                      </div>
                    )}
                  </div>
                )}

                {!!active.hotspots.length && (
                  <div>
                    <h3 className="studio-label mb-3">Hotspots (drag on canvas)</h3>
                    {active.hotspots.map((hotspot) => (
                      <div key={hotspot.id} onClick={() => setSelectedOverlay({ kind: 'hotspot', id: hotspot.id })} className={`mb-3 space-y-2 rounded-lg border p-3 ${selectedOverlay?.kind === 'hotspot' && selectedOverlay.id === hotspot.id ? 'border-orange-400 bg-slate-800/60' : 'border-slate-700'}`}>
                        <input aria-label="Hotspot tooltip" className="field !text-xs" value={hotspot.tooltipText} onChange={(e) => update({ hotspots: active.hotspots.map((h) => h.id === hotspot.id ? { ...h, tooltipText: e.target.value } : h) })} />
                        <div className="grid grid-cols-2 gap-2">
                          <select className="field !text-xs" value={hotspot.style} onChange={(e) => update({ hotspots: active.hotspots.map((h) => h.id === hotspot.id ? { ...h, style: e.target.value as typeof h.style } : h) })}>
                            <option value="beacon">Beacon</option>
                            <option value="highlight">Highlight ring</option>
                            <option value="invisible">Invisible click area</option>
                          </select>
                          <select className="field !text-xs" value={hotspot.targetType} onChange={(e) => update({ hotspots: active.hotspots.map((h) => h.id === hotspot.id ? { ...h, targetType: e.target.value as typeof h.targetType } : h) })}>
                            <option value="next_step">Next step</option>
                            <option value="specific_step">Branch to step</option>
                            <option value="external_url">External URL</option>
                          </select>
                        </div>
                        {hotspot.targetType === 'specific_step' && (
                          <select className="field !text-xs" value={hotspot.targetStepId || ''} onChange={(e) => update({ hotspots: active.hotspots.map((h) => h.id === hotspot.id ? { ...h, targetStepId: e.target.value } : h) })}>
                            <option value="">Choose target step</option>
                            {steps.map((s, si) => <option key={s.id} value={s.id}>{si + 1}. {s.title}</option>)}
                          </select>
                        )}
                        {hotspot.targetType === 'external_url' && (
                          <input type="url" placeholder="https://..." className="field !text-xs" value={hotspot.targetUrl || ''} onChange={(e) => update({ hotspots: active.hotspots.map((h) => h.id === hotspot.id ? { ...h, targetUrl: e.target.value } : h) })} />
                        )}
                        <button type="button" className="text-[10px] text-red-300" onClick={() => update({ hotspots: active.hotspots.filter((h) => h.id !== hotspot.id) })}>Remove hotspot</button>
                      </div>
                    ))}
                  </div>
                )}

                {!!active.callouts.length && (
                  <div>
                    <h3 className="studio-label mb-3">Callouts (drag on canvas)</h3>
                    {active.callouts.map((callout) => (
                      <div key={callout.id} onClick={() => setSelectedOverlay({ kind: 'callout', id: callout.id })} className={`mb-3 space-y-2 rounded-lg border p-3 ${selectedOverlay?.kind === 'callout' && selectedOverlay.id === callout.id ? 'border-orange-400 bg-slate-800/60' : 'border-slate-700'}`}>
                        <input aria-label="Callout title" className="field !text-xs" value={callout.title} onChange={(e) => update({ callouts: active.callouts.map((c) => c.id === callout.id ? { ...c, title: e.target.value } : c) })} />
                        <textarea aria-label="Callout body" className="field !text-xs" value={callout.body} onChange={(e) => update({ callouts: active.callouts.map((c) => c.id === callout.id ? { ...c, body: e.target.value } : c) })} />
                        <select className="field !text-xs" value={callout.theme} onChange={(e) => update({ callouts: active.callouts.map((c) => c.id === callout.id ? { ...c, theme: e.target.value as typeof c.theme } : c) })}>
                          <option value="light">Light card</option>
                          <option value="dark">Dark card</option>
                          <option value="brand">Brand accent</option>
                        </select>
                        <button type="button" className="text-[10px] text-red-300" onClick={() => update({ callouts: active.callouts.filter((c) => c.id !== callout.id) })}>Remove callout</button>
                      </div>
                    ))}
                  </div>
                )}

                {!!active.areas?.length && (
                  <div>
                    <h3 className="studio-label mb-3">Blur / Redaction Masks</h3>
                    {active.areas.map((area) => (
                      <div key={area.id} onClick={() => setSelectedOverlay({ kind: 'area', id: area.id })} className={`mb-3 space-y-2 rounded-lg border p-3 ${selectedOverlay?.kind === 'area' && selectedOverlay.id === area.id ? 'border-orange-400 bg-slate-800/60' : 'border-slate-700'}`}>
                        <select className="field !text-xs" value={area.mode} onChange={(e) => update({ areas: active.areas.map((a) => a.id === area.id ? { ...a, mode: e.target.value as typeof a.mode } : a) })}>
                          <option value="blur">PII Blur / Redact</option>
                          <option value="highlight">Spotlight Highlight</option>
                        </select>
                        <label className="block text-[10px] text-slate-400">Width ({Math.round(area.width * 100)}%)<input type="range" min={5} max={90} value={Math.round(area.width * 100)} onChange={(e) => update({ areas: active.areas.map((a) => a.id === area.id ? { ...a, width: +e.target.value / 100 } : a) })} /></label>
                        <label className="block text-[10px] text-slate-400">Height ({Math.round(area.height * 100)}%)<input type="range" min={4} max={80} value={Math.round(area.height * 100)} onChange={(e) => update({ areas: active.areas.map((a) => a.id === area.id ? { ...a, height: +e.target.value / 100 } : a) })} /></label>
                        <button type="button" className="text-[10px] text-red-300" onClick={() => update({ areas: active.areas.filter((a) => a.id !== area.id) })}>Remove mask</button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2 border-t border-slate-700 pt-4">
                  <label className="flex items-center justify-between text-xs">
                    <span>Pan &amp; Zoom spotlight</span>
                    <input type="checkbox" checked={Boolean(active.panAndZoom?.enabled)} onChange={(e) => update({ panAndZoom: { ...(active.panAndZoom || { x: 0.5, y: 0.5, width: 1, height: 1, scale: 1.4 }), enabled: e.target.checked, scale: e.target.checked ? Math.max(1.25, active.panAndZoom?.scale || 1.4) : 1 } })} />
                  </label>
                  {active.panAndZoom?.enabled && (
                    <div className="space-y-2 pt-1 text-[10px] text-slate-400">
                      <label className="block">Zoom ({(active.panAndZoom.scale || 1.4).toFixed(2)}×)<input type="range" min={110} max={240} value={Math.round((active.panAndZoom.scale || 1.4) * 100)} onChange={(e) => update({ panAndZoom: { ...active.panAndZoom, scale: +e.target.value / 100 } })} /></label>
                      <label className="block">Focus X ({Math.round((active.panAndZoom.x ?? 0.5) * 100)}%)<input type="range" min={0} max={100} value={Math.round((active.panAndZoom.x ?? 0.5) * 100)} onChange={(e) => update({ panAndZoom: { ...active.panAndZoom, x: +e.target.value / 100 } })} /></label>
                      <label className="block">Focus Y ({Math.round((active.panAndZoom.y ?? 0.5) * 100)}%)<input type="range" min={0} max={100} value={Math.round((active.panAndZoom.y ?? 0.5) * 100)} onChange={(e) => update({ panAndZoom: { ...active.panAndZoom, y: +e.target.value / 100 } })} /></label>
                    </div>
                  )}
                </div>

                <div className="border-t border-slate-700 pt-4">
                  <label><span className="field-label">Narration voice</span>
                    <select className="field !text-xs" value={active.voiceover.voiceId || 'ava-natural'} onChange={(e) => update({ voiceover: { ...active.voiceover, voiceId: e.target.value } })}>
                      {ELEVENLABS_VOICES.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                    </select>
                  </label>
                  <label className="mt-3 block"><span className="field-label">Narration script</span><textarea className="field" rows={3} value={active.voiceover.script} onChange={(e) => update({ voiceover: { ...active.voiceover, script: e.target.value, audioUrl: undefined, enabled: false } })} /></label>
                  <button
                    type="button"
                    className="btn-secondary mt-3 w-full !text-xs"
                    disabled={!active.voiceover.script}
                    onClick={() => perform(async () => {
                      const speech = await requestJson<{ audioUrl: string }>('/api/tts', { method: 'POST', body: JSON.stringify({ script: active.voiceover.script, voiceId: active.voiceover.voiceId, workspaceSlug: flow?.workspace.slug }) });
                      update({ voiceover: { ...active.voiceover, audioUrl: speech.audioUrl, enabled: true } }); setNotice('Narration generated. Save to keep this audio.');
                    })}
                  >Generate narration</button>
                  {active.voiceover.audioUrl && <audio className="mt-3 w-full" controls src={active.voiceover.audioUrl} />}
                </div>
              </>
            )}

            {tab === 'step' && !active && <p className="text-xs leading-relaxed text-slate-400">Add a step or batch-upload screenshots to begin editing.</p>}

            {tab === 'theme' && (
              <>
                <label className="block"><span className="field-label">Device / Browser frame</span>
                  <select className="field !text-xs" value={design.wrapperStyle || 'none'} onChange={(e) => { setDesign({ ...design, wrapperStyle: e.target.value as FlowDesignConfig['wrapperStyle'] }); setDirty(true); }}>
                    <option value="none">Frameless</option>
                    <option value="browser_light">Browser chrome (Light)</option>
                    <option value="browser_dark">Browser chrome (Dark)</option>
                  </select>
                </label>
                <label className="flex items-center justify-between text-xs">Accent color<input aria-label="Accent color" type="color" value={design.primaryColor} onChange={(e) => { setDesign({ ...design, primaryColor: e.target.value }); setDirty(true); }} /></label>
                <label className="flex items-center justify-between text-xs">Background<input aria-label="Canvas background" type="color" value={design.backgroundColor} onChange={(e) => { setDesign({ ...design, backgroundColor: e.target.value }); setDirty(true); }} /></label>
                <label className="block"><span className="field-label">Canvas padding</span><input type="range" aria-label="Canvas padding" min={0} max={64} value={design.padding} onChange={(e) => { setDesign({ ...design, padding: +e.target.value }); setDirty(true); }} /></label>
                <label className="block"><span className="field-label">Corner radius</span><input type="range" aria-label="Corner radius" min={0} max={32} value={design.borderRadius} onChange={(e) => { setDesign({ ...design, borderRadius: +e.target.value }); setDirty(true); }} /></label>
                <label className="flex items-center justify-between text-xs"><span>Show step outline menu</span><input type="checkbox" checked={menuEnabled} onChange={(e) => { setMenuEnabled(e.target.checked); setDirty(true); }} /></label>
                <label className="flex items-center justify-between text-xs"><span>Show progress bar</span><input type="checkbox" checked={design.showProgressBar !== false} onChange={(e) => { setDesign({ ...design, showProgressBar: e.target.checked }); setDirty(true); }} /></label>
                <label className="flex items-center justify-between text-xs"><span>Show footer watermark</span><input type="checkbox" checked={design.showWatermark !== false} onChange={(e) => { setDesign({ ...design, showWatermark: e.target.checked }); setDirty(true); }} /></label>

                <div className="space-y-3 border-t border-slate-700 pt-4">
                  <p className="studio-label">Organization &amp; Template</p>
                  {!!flow?.teams?.length && (
                    <label className="block"><span className="field-label">Assigned team</span>
                      <select className="field !text-xs" value={teamId} onChange={(e) => { setTeamId(e.target.value); setDirty(true); }}>
                        <option value="">Workspace-wide (no team)</option>
                        {flow.teams.map((tm) => <option key={tm.id} value={tm.id}>{tm.name}</option>)}
                      </select>
                    </label>
                  )}
                  <label className="block"><span className="field-label">Tags (comma-separated)</span><input className="field !text-xs" value={tagsText} onChange={(e) => { setTagsText(e.target.value); setDirty(true); }} placeholder="onboarding, launch, enterprise" /></label>
                  <label className="flex items-center justify-between text-xs"><span>Mark as reusable template</span><input type="checkbox" checked={isTemplate} onChange={(e) => { setIsTemplate(e.target.checked); setDirty(true); }} /></label>
                </div>

                <div className="space-y-2 border-t border-slate-700 pt-4">
                  <div className="flex items-center justify-between">
                    <p className="studio-label">Dynamic variables ({'{{key}}'})</p>
                    <button type="button" className="text-[10px] text-orange-200" onClick={() => { setVariables([...variables, { key: 'company', defaultValue: 'your team' }]); setDirty(true); }}>+ Add</button>
                  </div>
                  <p className="text-[10px] text-slate-500">Use {'{{company}}'} in titles or callouts; override via ?company=Acme on the share URL.</p>
                  {variables.map((v, vi) => (
                    <div key={vi} className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
                      <input className="field !text-xs" placeholder="key" value={v.key} onChange={(e) => { setVariables(variables.map((item, j) => j === vi ? { ...item, key: e.target.value.replace(/[^a-zA-Z0-9_.-]/g, '') } : item)); setDirty(true); }} />
                      <input className="field !text-xs" placeholder="default" value={v.defaultValue} onChange={(e) => { setVariables(variables.map((item, j) => j === vi ? { ...item, defaultValue: e.target.value } : item)); setDirty(true); }} />
                      <button type="button" className="px-1 text-xs text-red-300" onClick={() => { setVariables(variables.filter((_, j) => j !== vi)); setDirty(true); }}>×</button>
                    </div>
                  ))}
                </div>

                <div className="border-t border-slate-700 pt-4">
                  <label><span className="field-label">Refine demo copy with AI</span><textarea className="field" value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="Make the instructions clearer for first-time visitors." rows={3} /></label>
                  <button type="button" className="btn-secondary mt-3 w-full !text-xs" disabled={!instruction || !steps.length} onClick={() => perform(async () => { await save(); const data = await requestJson<{ steps: FlowStep[] }>(`/api/flows/${pid}/ai-generate`, { method: 'POST', body: JSON.stringify({ prompt: instruction }) }); pushUndo(data.steps); setNotice('Copy refined using workspace brand knowledge.'); })}><Sparkles size={13} /> Refine copy</button>
                </div>

                {!!flow?.versions?.length && (
                  <div className="space-y-2 border-t border-slate-700 pt-4">
                    <h3 className="studio-label flex items-center gap-2"><History size={12} /> {t.versionHistory}</h3>
                    <div className="max-h-40 space-y-1.5 overflow-y-auto">
                      {flow.versions.slice(0, 8).map((v) => (
                        <div key={v.id} className="flex items-center justify-between rounded border border-slate-800 px-2.5 py-1.5 text-[10px]">
                          <span>v{v.versionNumber} · {new Date(v.createdAt).toLocaleString()}</span>
                          <button type="button" onClick={() => perform(async () => { const { flow: restored } = await requestJson<{ flow: Flow }>(`/api/flows/${pid}`, { method: 'PATCH', body: JSON.stringify({ restoreVersionId: v.id }) }); hydrate(restored); setNotice(`Restored version v${v.versionNumber} into draft.`); })} className="text-orange-200 hover:underline">{t.restoreVersion}</button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {tab === 'share' && (
              <>
                <div className="space-y-2">
                  <p className="studio-label">Cross-studio derivation</p>
                  <p className="text-[10px] leading-relaxed text-slate-400">Turn this walkthrough’s real screenshots and copy into a launch film or campaign visual kit.</p>
                  <button
                    type="button"
                    disabled={!steps.length}
                    className="btn-secondary w-full !text-xs"
                    onClick={() => perform(async () => {
                      await save();
                      const data = await requestJson<{ video: { id: string } }>(`/api/flows/${pid}/derive`, { method: 'POST', body: JSON.stringify({ target: 'video' }) });
                      router.push(`/prompt-videos/custom/${data.video.id}/edit`);
                    })}
                  ><Film size={13} /> {t.deriveVideo}</button>
                  <button
                    type="button"
                    disabled={!steps.length}
                    className="btn-secondary w-full !text-xs"
                    onClick={() => perform(async () => {
                      await save();
                      const data = await requestJson<{ project: { id: string } }>(`/api/flows/${pid}/derive`, { method: 'POST', body: JSON.stringify({ target: 'visuals' }) });
                      router.push(`/visual-projects/${data.project.id}/edit`);
                    })}
                  ><ImageIcon size={13} /> {t.deriveVisuals}</button>
                </div>

                <div className="space-y-3 border-t border-slate-700 pt-4">
                  <label className="block"><span className="field-label">Translate published text</span>
                    <select value={locale} className="field" onChange={(e) => setLocale(e.target.value)}>
                      {TRANSLATION_LOCALES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
                    </select>
                  </label>
                  <label className="flex items-center justify-between text-xs text-slate-300">
                    <span>Also generate translated voiceover</span>
                    <input type="checkbox" checked={translateAudio} onChange={(e) => setTranslateAudio(e.target.checked)} />
                  </label>
                  <button type="button" className="btn-secondary w-full !text-xs" disabled={!steps.length} onClick={() => perform(async () => { await save(); await requestJson(`/api/flows/${pid}/translate`, { method: 'POST', body: JSON.stringify({ locale, generateAudio: translateAudio }) }); setNotice('Translation saved. Update live version to expose it to viewers.'); })}><Globe size={13} /> Generate translation</button>
                </div>

                <ShareAccessPanel
                  summary={flow?.shareSettingsSummary}
                  disabled={!canEdit || busy}
                  onSave={async (patch) => {
                    await perform(async () => {
                      const { flow: updated } = await requestJson<{ flow: Flow }>(`/api/flows/${pid}`, { method: 'PATCH', body: JSON.stringify({ shareSettings: patch }) });
                      hydrate(updated); setNotice('Access controls updated.');
                    });
                  }}
                />
              </>
            )}
          </fieldset>

          {tab === 'share' && flow?.status === 'PUBLISHED' && (
            <div className="space-y-3 border-t border-slate-700 pt-5">
              <label><span className="field-label">Share link</span><input readOnly className="field !text-xs" value={shareUrl} onFocus={(e) => e.target.select()} /></label>
              <button className="btn-secondary w-full !text-xs" onClick={() => perform(async () => { await navigator.clipboard.writeText(shareUrl); setNotice('Share link copied.'); })}><Copy size={13} /> Copy share link</button>
              <button className="btn-secondary w-full !text-xs" onClick={() => perform(async () => { await navigator.clipboard.writeText(`<iframe src="${shareUrl}?embed=1" width="100%" height="620" style="border:0;border-radius:12px" title="${flow.name.replace(/[<>&"]/g, '')}" allowfullscreen></iframe>`); setNotice('Clean embed code copied (?embed=1).'); })}><Eye size={13} /> Copy clean embed code</button>
            </div>
          )}
        </aside>
      </main>

      <CommentsDrawer open={commentsOpen} onClose={() => setCommentsOpen(false)} assetType="FLOW" assetId={pid} activeStepId={active?.id} />
      <MediaLibraryPicker
        open={mediaOpen}
        onClose={() => setMediaOpen(false)}
        workspaceSlug={flow?.workspace.slug}
        filter="image"
        onSelect={(item) => {
          if (!active) {
            pushUndo([...steps, { ...blankStep(steps.length), title: item.filename.replace(/\.[^.]+$/, ''), mediaUrl: item.url, type: 'IMAGE' }]);
            setIndex(steps.length);
          } else {
            update({ mediaUrl: item.url, type: 'IMAGE' });
          }
        }}
      />
      <ShareEmbedModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title={flow?.name || ''}
        shareUrl={shareUrl}
        guideUrl={shareUrl ? `${shareUrl}/guide` : undefined}
        kind="flow"
        isPublished={flow?.status === 'PUBLISHED'}
        variables={variables}
      />
      <CoachmarkTour open={tourOpen} steps={FLOW_TOUR_STEPS} index={tourStep} onIndex={setTourStep} onClose={() => setTourOpen(false)} />
      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        shortcuts={[
          { keys: ['Ctrl', 'S'], description: 'Save current draft' },
          { keys: ['Ctrl', 'Z'], description: 'Undo step/overlay edit' },
          { keys: ['Ctrl', 'Shift', 'Z'], description: 'Redo edit' },
          { keys: ['Ctrl', 'V'], description: 'Paste screenshot from clipboard' },
          { keys: ['↑ ↓ ← →'], description: 'Nudge selected overlay (Shift for larger step)' },
          { keys: ['Delete'], description: 'Remove selected overlay' },
          { keys: ['Esc'], description: 'Deselect overlay / return to Select tool' },
          { keys: ['?'], description: 'Toggle keyboard shortcuts' },
        ]}
      />
    </div>
  );
}
