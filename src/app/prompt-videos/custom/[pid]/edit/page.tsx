'use client';

import { use, useEffect, useRef, useState } from 'react';
import {
  Download, Film, Send, Volume2, Loader2, Globe, Upload, Play, Pause, Palette,
  Plus, Trash2, ArrowUp, ArrowDown, Music, Subtitles, MessageSquare, FolderOpen, Clock,
  Compass, Keyboard, Share2,
} from 'lucide-react';
import { requestJson, errorMessage } from '@/lib/client';
import { StudioHeader } from '@/components/studio/StudioHeader';
import { VideoScenePreview } from '@/components/studio/VideoScenePreview';
import { CommentsDrawer } from '@/components/studio/CommentsDrawer';
import { MediaLibraryPicker } from '@/components/studio/MediaLibraryPicker';
import { ShareAccessPanel, type ShareSettingsSummary } from '@/components/studio/ShareAccessPanel';
import { ShareEmbedModal } from '@/components/studio/ShareEmbedModal';
import { CoachmarkTour, ShortcutsModal, type TourStep } from '@/components/studio/CoachmarkTour';
import type { PromptVideoDesignValues, VideoSceneArchetype, VideoTimeline } from '@/types/domain';
import { ELEVENLABS_VOICES, TRANSLATION_LOCALES } from '@/types/domain';

const VIDEO_TOUR_STEPS: TourStep[] = [
  { target: 'video-rail', title: 'Storyboard scene rail', body: 'Add, reorder, or remove scenes on the left. Each scene controls its own duration, screenshot, and layout archetype.' },
  { target: 'video-stage', title: 'Live storyboard playback', body: 'Click Play all scenes to preview pacing and synced narration across your entire sequence before running an FFmpeg export.', tip: 'You can switch back and forth between Composition preview and your latest rendered MP4.' },
  { target: 'video-inspector', title: 'Voiceover, BGM & Export', body: 'Edit headlines, attach screenshots, upload auto-ducked background music, translate non-destructively, and export 720p/1080p MP4 with optional burned subtitles.' },
];

type Scene = { sceneId: string; sceneNumber: number; title: string; archetype: VideoSceneArchetype; screenshotUrl?: string; durationSec: number; startSec: number };
type ExportItem = { id: string; fileUrl: string; fileSize: string; resolution: string; fps: number; status: string; createdAt: string };
type Video = {
  id: string; name: string; status: string; role: string; shareId: string; durationSec: number; currentVersion: number;
  aspectRatio: string; scenesJson: string; designValuesJson: string; timelineJson: string; exportsJson: string;
  translationsJson?: string; shareSettingsSummary?: ShareSettingsSummary;
  workspace: { slug: string }; sessions?: { messagesJson: string }[];
};

function rebuildTiming(nextScenes: Scene[], currentTimeline: VideoTimeline | null): { scenes: Scene[]; timeline: VideoTimeline } {
  let cursor = 0;
  const normalized = nextScenes.map((s, idx) => {
    const dur = Math.max(1, Math.min(60, Number(s.durationSec) || 4));
    const item: Scene = { ...s, sceneNumber: idx + 1, startSec: Number(cursor.toFixed(2)), durationSec: dur };
    cursor += dur;
    return item;
  });
  const total = Number(cursor.toFixed(2));
  const ids = new Set(normalized.map((s) => s.sceneId));
  const base: VideoTimeline = currentTimeline || { totalDurationSec: total, fps: 30, scenesTrack: [], voiceoverTrack: [], panZoomTrack: [], musicTrack: [], sfxTrack: [] };
  return {
    scenes: normalized,
    timeline: {
      ...base,
      totalDurationSec: Math.max(1, total),
      scenesTrack: normalized.map((s) => ({ id: s.sceneId, sceneNumber: s.sceneNumber, title: s.title, archetype: s.archetype, startSec: s.startSec, durationSec: s.durationSec, screenshotUrl: s.screenshotUrl })),
      voiceoverTrack: (base.voiceoverTrack || []).filter((v) => ids.has(v.sceneId)).map((v) => {
        const match = normalized.find((s) => s.sceneId === v.sceneId);
        return match ? { ...v, sceneNumber: match.sceneNumber, startSec: match.startSec, endSec: Number((match.startSec + match.durationSec).toFixed(2)) } : v;
      }),
    },
  };
}

export default function VideoEditor({ params }: { params: Promise<{ pid: string }> }) {
  const { pid } = use(params);
  const [video, setVideo] = useState<Video | null>(null);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [values, setValues] = useState<PromptVideoDesignValues>({ colors: {}, scenes: {} });
  const [timeline, setTimeline] = useState<VideoTimeline | null>(null);
  const [exports, setExports] = useState<ExportItem[]>([]);
  const [translations, setTranslations] = useState<Record<string, { name: string; scenes: Record<string, Record<string, string>> }>>({});
  const [index, setIndex] = useState(0);
  const [tab, setTab] = useState<'design' | 'ai' | 'export'>('design');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [dirty, setDirty] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [locale, setLocale] = useState('zh-CN');
  const [voiceId, setVoiceId] = useState('ava-natural');
  const [resolution, setResolution] = useState('1080p');
  const [fps, setFps] = useState(30);
  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [lastSrt, setLastSrt] = useState('');
  const [showRendered, setShowRendered] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [mediaFilter, setMediaFilter] = useState<'image' | 'audio' | null>(null);
  const [activeJob, setActiveJob] = useState<{ id: string; status: string; progress: number; phase: string } | null>(null);
  const [playingPreview, setPlayingPreview] = useState(false);
  const [previewElapsed, setPreviewElapsed] = useState(0);
  const [tourOpen, setTourOpen] = useState(false);
  const [tourStep, setTourStep] = useState(0);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const previewAudioRef = useRef<HTMLAudioElement>(null);
  const lastPlayedSceneId = useRef('');

  const active = scenes[index] || null;
  const fields = active ? values.scenes[active.sceneId] || {} : {};
  const canEdit = Boolean(video && video.role !== 'VIEWER');

  function hydrate(data: Video) {
    setVideo((old) => ({ ...old, ...data }));
    setScenes(JSON.parse(data.scenesJson));
    setValues(JSON.parse(data.designValuesJson));
    const tl = JSON.parse(data.timelineJson);
    setTimeline(tl);
    setCaptionsEnabled(Boolean(tl.captionsEnabled));
    setExports(JSON.parse(data.exportsJson));
    setTranslations(() => { try { return JSON.parse(data.translationsJson || '{}'); } catch { return {}; } });
    setDirty(false);
  }

  useEffect(() => {
    requestJson<{ video: Video }>(`/api/prompt-videos/${pid}`).then((data) => hydrate(data.video)).catch((e) => setError(errorMessage(e)));
  }, [pid]);

  useEffect(() => {
    const listener = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', listener); return () => window.removeEventListener('beforeunload', listener);
  }, [dirty]);

  // Keyboard shortcuts: Ctrl+S save, Space play/pause preview, ? shortcuts
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const inField = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's' && canEdit) {
        e.preventDefault();
        void run('Saving', () => save());
      } else if (e.key === '?' && !inField) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      } else if (e.key === ' ' && !inField && scenes.length > 0 && !showRendered) {
        e.preventDefault();
        setPlayingPreview((p) => !p);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Client-side storyboard playback engine (steps through scenes by durationSec + plays synced narration)
  useEffect(() => {
    if (!playingPreview || !scenes.length) {
      previewAudioRef.current?.pause();
      lastPlayedSceneId.current = '';
      return;
    }
    const totalSec = scenes.reduce((sum, s) => sum + Math.max(0.5, s.durationSec || 4), 0);
    const startWall = Date.now() - previewElapsed * 1000;
    const timer = setInterval(() => {
      const elapsed = (Date.now() - startWall) / 1000;
      if (elapsed >= totalSec) {
        setPreviewElapsed(0);
        setPlayingPreview(false);
        return;
      }
      setPreviewElapsed(elapsed);
      let cursor = 0;
      for (let i = 0; i < scenes.length; i++) {
        const dur = Math.max(0.5, scenes[i].durationSec || 4);
        if (elapsed >= cursor && elapsed < cursor + dur) {
          setIndex(i);
          const sc = scenes[i];
          if (lastPlayedSceneId.current !== sc.sceneId) {
            lastPlayedSceneId.current = sc.sceneId;
            const clip = timeline?.voiceoverTrack.find((v) => v.sceneId === sc.sceneId);
            if (previewAudioRef.current) {
              previewAudioRef.current.pause();
              if (clip?.audioUrl) {
                previewAudioRef.current.src = clip.audioUrl;
                void previewAudioRef.current.play().catch(() => undefined);
              }
            }
          }
          break;
        }
        cursor += dur;
      }
    }, 100);
    return () => clearInterval(timer);
  }, [playingPreview, scenes, timeline]);

  // Poll background render job if queued
  useEffect(() => {
    if (!activeJob || ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(activeJob.status)) return;
    const timer = setInterval(() => {
      void requestJson<{ job: { id: string; status: string; progress: number; phase: string; resultJson?: string; error?: string } }>(`/api/jobs/${activeJob.id}`)
        .then(({ job }) => {
          setActiveJob({ id: job.id, status: job.status, progress: job.progress, phase: job.phase });
          if (job.status === 'SUCCEEDED') {
            const res = job.resultJson ? JSON.parse(job.resultJson) : {};
            if (res.exports) setExports(res.exports);
            if (res.srt) setLastSrt(res.srt);
            setNotice('Background render completed.');
            setShowRendered(true);
          } else if (job.status === 'FAILED') {
            setError(job.error || 'Background render failed.');
          }
        })
        .catch(() => undefined);
    }, 2000);
    return () => clearInterval(timer);
  }, [activeJob]);

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label); setError(''); setNotice('');
    try { await action(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(''); }
  }

  async function save(status?: string) {
    const nextTl = timeline ? { ...timeline, captionsEnabled } : null;
    const data = await requestJson<{ video: Video }>(`/api/prompt-videos/${pid}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: video?.name, currentVersion: video?.currentVersion, scenes, designValues: values, timeline: nextTl, ...(status ? { status } : {}) }),
    });
    hydrate(data.video);
    setNotice(status === 'PUBLISHED' ? 'Published. Your rendered video is available at its share link.' : status === 'DRAFT' ? 'Unpublished. Public access has been revoked.' : 'Changes saved. Render a fresh export after changing the composition.');
  }

  function applyScenes(nextScenes: Scene[], nextValues = values) {
    const rebuilt = rebuildTiming(nextScenes, timeline);
    setScenes(rebuilt.scenes);
    setTimeline(rebuilt.timeline);
    setValues(nextValues);
    setDirty(true);
    setShowRendered(false);
  }

  function addScene() {
    if (scenes.length >= 20) return;
    const newId = `scene_${crypto.randomUUID().slice(0, 8)}`;
    const nextScene: Scene = { sceneId: newId, sceneNumber: scenes.length + 1, title: `Scene ${scenes.length + 1}`, archetype: 'HERO_SPLIT', screenshotUrl: '', durationSec: 5, startSec: 0 };
    const nextValues: PromptVideoDesignValues = {
      ...values,
      scenes: { ...values.scenes, [newId]: { TitleText: `Scene ${scenes.length + 1}`, SubtitleText: '', NarrationText: '', CtaUrl: '' } },
    };
    applyScenes([...scenes, nextScene], nextValues);
    setIndex(scenes.length);
  }

  function moveScene(dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= scenes.length) return;
    const next = [...scenes];
    [next[index], next[target]] = [next[target], next[index]];
    applyScenes(next);
    setIndex(target);
  }

  function deleteScene() {
    if (scenes.length <= 1 || !active) return;
    const nextScenes = scenes.filter((_, i) => i !== index);
    const nextSceneValues = { ...values.scenes };
    delete nextSceneValues[active.sceneId];
    applyScenes(nextScenes, { ...values, scenes: nextSceneValues });
    setIndex(Math.max(0, index - 1));
  }

  function update(key: string, value: string) {
    if (!active) return;
    setValues({ ...values, scenes: { ...values.scenes, [active.sceneId]: { ...fields, [key]: value } } });
    setDirty(true);
    setShowRendered(false);
    if (key === 'NarrationText' && timeline) {
      setTimeline({ ...timeline, voiceoverTrack: timeline.voiceoverTrack.filter((v) => v.sceneId !== active.sceneId) });
    }
  }

  function downloadSrt() {
    const content = lastSrt || scenes.map((s, idx) => {
      const text = (values.scenes[s.sceneId]?.NarrationText || values.scenes[s.sceneId]?.TitleText || s.title || '').trim();
      const fmt = (sec: number) => {
        const ms = Math.round(sec * 1000);
        return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor((ms % 3600000) / 60000)).padStart(2, '0')}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
      };
      return `${idx + 1}\n${fmt(s.startSec)} --> ${fmt(s.startSec + s.durationSec)}\n${text}\n`;
    }).join('\n');
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `${(video?.name || 'subtitles').replace(/[^a-z0-9-_]+/gi, '-')}.srt`; a.click(); URL.revokeObjectURL(url);
  }

  const shareUrl = typeof window === 'undefined' || !video ? '' : `${window.location.origin}/share/videos/${video.shareId}`;
  const bgm = timeline?.musicTrack?.[0] || null;

  return (
    <div className="studio">
      <StudioHeader
        kind="Launch video / Studio"
        name={video?.name || ''}
        workspaceSlug={video?.workspace.slug}
        status={video?.status}
        canEdit={canEdit}
        busy={Boolean(busy)}
        onName={(name) => { if (video) setVideo({ ...video, name }); setDirty(true); }}
        onSave={() => run('Saving', () => save())}
        onPublish={() => run('Publishing', () => save(video?.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED'))}
        shareUrl={shareUrl}
      >
        <button type="button" onClick={() => { setTourStep(0); setTourOpen((v) => !v); }} className="btn-secondary !min-h-10 !px-3 !text-xs" title="Toggle interactive guide"><Compass size={13} /> Guide</button>
        <button type="button" onClick={() => setShortcutsOpen(true)} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" className="rounded p-2 text-slate-300 hover:bg-slate-800"><Keyboard size={14} /></button>
        <button type="button" onClick={() => setShareOpen(true)} className="btn-secondary !min-h-10 !px-3 !text-xs"><Share2 size={13} /> Share / QR</button>
        <button className="btn-secondary !min-h-10 !text-xs" onClick={() => setCommentsOpen(true)}><MessageSquare size={13} /> Comments</button>
        <button className="btn-secondary !min-h-10 !text-xs" onClick={() => setTab('export')}><Download size={13} /> Export</button>
      </StudioHeader>

      <div aria-live="polite" className={error || notice || busy || activeJob ? 'border-b border-slate-800 px-5 py-3' : ''}>
        {error && <p role="alert" className="status-error">{error}</p>}
        {notice && <p className="text-xs text-emerald-300">{notice}</p>}
        {busy && <p className="flex items-center gap-2 text-xs text-orange-200"><Loader2 size={13} className="animate-spin" /> {busy}… Actual processing is in progress.</p>}
        {activeJob && !['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(activeJob.status) && (
          <p className="mt-1 flex items-center gap-2 text-xs text-orange-200"><Clock size={13} /> Background render: {activeJob.phase} ({activeJob.progress}%)</p>
        )}
      </div>

      <main id="main-content" className="studio-layout">
        <aside data-tour="video-rail" className="studio-panel border-b lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between">
            <h2 className="studio-label">Storyboard / {scenes.length} scenes</h2>
            {canEdit && <button aria-label="Add scene" onClick={addScene} className="rounded p-1 text-slate-300 hover:bg-slate-700"><Plus size={16} /></button>}
          </div>
          <div className="flex gap-2 overflow-x-auto lg:flex-col">
            {scenes.map((scene, i) => (
              <button
                aria-pressed={index === i}
                key={scene.sceneId}
                onClick={() => { setIndex(i); setShowRendered(false); }}
                className={`min-w-32 rounded-lg border p-3 text-left lg:w-full ${i === index ? 'border-indigo-400 bg-slate-800' : 'border-slate-700'}`}
              >
                <div className="mb-3 flex h-20 items-center justify-center overflow-hidden rounded bg-slate-800">
                  {scene.screenshotUrl ? <img src={scene.screenshotUrl} alt="" className="h-full w-full object-cover" /> : <Film size={23} className="text-slate-600" />}
                </div>
                <p className="truncate text-[11px]">{values.scenes[scene.sceneId]?.TitleText || scene.title}</p>
                <p className="mt-2 font-mono text-[9px] text-slate-500">{String(i + 1).padStart(2, '0')} / {scene.durationSec.toFixed(1)}s</p>
              </button>
            ))}
          </div>
          {canEdit && active && (
            <div className="flex gap-2 border-t border-slate-700 pt-4">
              <button aria-label="Move scene earlier" disabled={index === 0} onClick={() => moveScene(-1)} className="btn-quiet"><ArrowUp size={13} /></button>
              <button aria-label="Move scene later" disabled={index === scenes.length - 1} onClick={() => moveScene(1)} className="btn-quiet"><ArrowDown size={13} /></button>
              <button aria-label="Delete scene" disabled={scenes.length <= 1} onClick={deleteScene} className="btn-quiet !text-red-300"><Trash2 size={13} /></button>
            </div>
          )}
        </aside>

        <section data-tour="video-stage" className="flex min-w-0 flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
            <span className="studio-label">{showRendered ? 'Rendered video' : playingPreview ? 'Live storyboard playback' : 'Composition preview'} / {video?.aspectRatio || '16:9'}</span>
            <div className="flex items-center gap-3">
              {!showRendered && scenes.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (playingPreview) {
                      setPlayingPreview(false);
                    } else {
                      const startOfActive = scenes.slice(0, index).reduce((s, item) => s + Math.max(0.5, item.durationSec || 4), 0);
                      setPreviewElapsed(index === scenes.length - 1 ? 0 : startOfActive);
                      if (index === scenes.length - 1) setIndex(0);
                      setPlayingPreview(true);
                    }
                  }}
                  className="btn-secondary !min-h-8 !px-3 !text-[11px]"
                >
                  {playingPreview ? <><Pause size={12} /> Stop preview</> : <><Play size={12} /> Play all scenes</>}
                </button>
              )}
              {!!exports.length && (
                <button className="flex items-center gap-2 text-[11px] text-orange-200" onClick={() => { setPlayingPreview(false); setShowRendered(!showRendered); }}>
                  <Play size={12} /> {showRendered ? 'Edit composition' : 'Play latest render'}
                </button>
              )}
            </div>
          </div>
          <audio ref={previewAudioRef} className="hidden" />
          <div className="studio-canvas flex-1">
            {showRendered && exports[0] ? <video className="max-h-[620px] w-full rounded-xl" controls src={exports[0].fileUrl} /> : <VideoScenePreview scene={active} values={values} aspectRatio={video?.aspectRatio} />}
          </div>
          <div className="border-t border-slate-800 px-5 py-5">
            <div className="mb-3 flex justify-between">
              <span className="studio-label">Scene sequence</span>
              <span className="font-mono text-[10px] text-slate-400">
                {playingPreview ? `${previewElapsed.toFixed(1)}s / ` : ''}
                {(timeline?.totalDurationSec || video?.durationSec || 0).toFixed(1)}s / {dirty ? 'Unsaved edits' : `Revision ${video?.currentVersion || 1}`}
              </span>
            </div>
            {playingPreview && (
              <div className="mb-2 h-1 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-orange-400 transition-all duration-100"
                  style={{ width: `${Math.min(100, (previewElapsed / Math.max(0.5, timeline?.totalDurationSec || video?.durationSec || 1)) * 100)}%` }}
                />
              </div>
            )}
            <div className="flex h-12 gap-1">
              {scenes.map((scene, i) => (
                <button
                  key={scene.sceneId}
                  aria-label={`Select scene ${i + 1}`}
                  aria-pressed={index === i}
                  style={{ flex: scene.durationSec }}
                  onClick={() => { setPlayingPreview(false); setIndex(i); setShowRendered(false); }}
                  className={`min-w-0 truncate rounded px-2 text-left font-mono text-[9px] ${index === i ? 'border border-orange-300 bg-[#b9503033] text-orange-100' : 'border border-slate-700 bg-slate-800 text-slate-400'}`}
                >
                  {String(i + 1).padStart(2, '0')}
                  <span className="ml-2 hidden xl:inline">{scene.durationSec.toFixed(1)}s</span>
                </button>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-4 text-[10px] text-slate-400">
              <span className="flex items-center gap-1.5"><Volume2 size={12} /> {timeline?.voiceoverTrack.length || 0} narration clip(s)</span>
              {bgm && <span className="flex items-center gap-1.5 text-orange-200"><Music size={12} /> BGM: {bgm.trackName} ({Math.round(bgm.volume * 100)}%, auto-ducked)</span>}
              {captionsEnabled && <span className="flex items-center gap-1.5 text-emerald-300"><Subtitles size={12} /> Burned subtitles enabled</span>}
            </div>
          </div>
        </section>

        <aside data-tour="video-inspector" className="studio-panel border-t lg:border-l lg:border-t-0">
          <div className="flex gap-5 border-b border-slate-700 pb-4">
            {(['design', 'ai', 'export'] as const).map((t) => (
              <button className={`text-xs ${tab === t ? 'text-orange-200' : 'text-slate-400'}`} key={t} onClick={() => setTab(t)}>
                {t === 'ai' ? 'AI & Languages' : t === 'design' ? 'Scene & Audio' : 'Export & Share'}
              </button>
            ))}
          </div>

          <fieldset disabled={!canEdit || Boolean(busy)} className="space-y-5">
            {tab === 'design' && active && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="field-label">Layout</span>
                    <select
                      className="field !text-xs"
                      value={active.archetype}
                      onChange={(e) => applyScenes(scenes.map((s) => s.sceneId === active.sceneId ? { ...s, archetype: e.target.value as VideoSceneArchetype } : s))}
                    >
                      <option value="HERO_SPLIT">Hero split</option>
                      <option value="BROWSER_SPOTLIGHT">Browser spotlight</option>
                      <option value="END_CARD_CTA">End card CTA</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="field-label">Duration (sec)</span>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      step={0.5}
                      className="field !text-xs"
                      value={active.durationSec}
                      onChange={(e) => applyScenes(scenes.map((s) => s.sceneId === active.sceneId ? { ...s, durationSec: Math.max(1, Math.min(60, Number(e.target.value) || 1)) } : s))}
                    />
                  </label>
                </div>

                <label className="block"><span className="field-label">Headline</span><textarea className="field" rows={3} value={fields.TitleText || ''} onChange={(e) => update('TitleText', e.target.value)} /></label>
                <label className="block"><span className="field-label">Supporting copy</span><textarea className="field" rows={3} value={fields.SubtitleText || ''} onChange={(e) => update('SubtitleText', e.target.value)} /></label>
                <label className="block"><span className="field-label">Destination URL</span><input type="url" className="field" value={fields.CtaUrl || ''} onChange={(e) => update('CtaUrl', e.target.value)} placeholder="https://your-product.com" /></label>

                <div className="space-y-2">
                  <label className="btn-secondary w-full !text-xs"><Upload size={13} /> Upload scene image<input className="hidden" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file && video) run('Uploading image', async () => { const form = new FormData(); form.append('file', file); form.append('workspaceSlug', video.workspace.slug); const data = await requestJson<{ url: string }>('/api/uploads', { method: 'POST', body: form }); applyScenes(scenes.map((s) => s.sceneId === active.sceneId ? { ...s, screenshotUrl: data.url } : s)); }); e.target.value = ''; }} /></label>
                  <button type="button" className="btn-secondary w-full !text-xs" onClick={() => setMediaFilter('image')}><FolderOpen size={13} /> Choose from media library</button>
                </div>

                <div className="space-y-3 border-t border-slate-700 pt-5">
                  <h3 className="studio-label flex gap-2"><Palette size={12} /> Composition palette</h3>
                  {Object.entries(values.colors).map(([key, value]) => (
                    <label key={key} className="flex items-center justify-between text-[11px] text-slate-300">
                      <span>{key.replace(/([A-Z])/g, ' $1').trim()}</span>
                      <input aria-label={key} type="color" value={value} className="h-6 w-8 bg-transparent" onChange={(e) => { setValues({ ...values, colors: { ...values.colors, [key]: e.target.value } }); setDirty(true); }} />
                    </label>
                  ))}
                </div>

                <div className="space-y-3 border-t border-slate-700 pt-5">
                  <label className="block"><span className="field-label">Narration voice</span>
                    <select className="field !text-xs" value={voiceId} onChange={(e) => setVoiceId(e.target.value)}>
                      {ELEVENLABS_VOICES.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                    </select>
                  </label>
                  <label className="block"><span className="field-label">Narration script</span><textarea className="field" rows={3} value={fields.NarrationText || ''} onChange={(e) => update('NarrationText', e.target.value)} /></label>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" className="btn-secondary !text-[11px]" disabled={!fields.NarrationText} onClick={() => run('Generating narration', async () => { await save(); const data = await requestJson<{ video: Video }>(`/api/prompt-videos/${pid}/narration`, { method: 'POST', body: JSON.stringify({ sceneId: active.sceneId, voiceId }) }); hydrate(data.video); setNotice('Scene narration ready.'); })}><Volume2 size={12} /> This scene</button>
                    <button type="button" className="btn-secondary !text-[11px]" onClick={() => run('Narrating all scenes', async () => { await save(); const data = await requestJson<{ video: Video }>(`/api/prompt-videos/${pid}/narration`, { method: 'POST', body: JSON.stringify({ sceneId: 'ALL', voiceId }) }); hydrate(data.video); setNotice('All scripted scenes narrated.'); })}><Volume2 size={12} /> Narrate all</button>
                  </div>
                  {timeline?.voiceoverTrack.find((v) => v.sceneId === active.sceneId)?.audioUrl && (
                    <audio controls className="w-full" src={timeline.voiceoverTrack.find((v) => v.sceneId === active.sceneId)?.audioUrl} />
                  )}
                </div>

                <div className="space-y-3 border-t border-slate-700 pt-5">
                  <h3 className="studio-label flex items-center gap-2"><Music size={12} /> Background music (BGM)</h3>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="btn-secondary !text-[11px]"><Upload size={12} /> Upload MP3/WAV<input className="hidden" type="file" accept="audio/mpeg,audio/wav" onChange={(e) => { const file = e.target.files?.[0]; if (file && video && timeline) run('Uploading BGM', async () => { const form = new FormData(); form.append('file', file); form.append('workspaceSlug', video.workspace.slug); const data = await requestJson<{ url: string }>('/api/uploads', { method: 'POST', body: form }); setTimeline({ ...timeline, musicTrack: [{ id: crypto.randomUUID(), trackName: file.name, genre: 'Uploaded', startSec: 0, durationSec: timeline.totalDurationSec, volume: 0.3, audioUrl: data.url }] }); setDirty(true); }); e.target.value = ''; }} /></label>
                    <button type="button" className="btn-secondary !text-[11px]" onClick={() => setMediaFilter('audio')}><FolderOpen size={12} /> Library</button>
                  </div>
                  {bgm && timeline && (
                    <div className="space-y-2 rounded-lg border border-slate-700 p-3 text-xs">
                      <p className="truncate font-medium">{bgm.trackName}</p>
                      <label className="block text-[10px] text-slate-400">Volume ({Math.round(bgm.volume * 100)}%)<input type="range" min={5} max={100} value={Math.round(bgm.volume * 100)} onChange={(e) => { setTimeline({ ...timeline, musicTrack: [{ ...bgm, volume: +e.target.value / 100 }] }); setDirty(true); }} /></label>
                      <button type="button" className="text-[10px] text-red-300" onClick={() => { setTimeline({ ...timeline, musicTrack: [] }); setDirty(true); }}>Remove BGM</button>
                    </div>
                  )}
                </div>
              </>
            )}

            {tab === 'ai' && (
              <>
                <p className="text-xs leading-relaxed text-slate-400">Refine this scene with your connected AI provider and workspace brand knowledge.</p>
                <label className="block"><span className="field-label">What should change?</span><textarea className="field" rows={5} placeholder="Make the opening more concise without changing the product claims." value={instruction} onChange={(e) => setInstruction(e.target.value)} /></label>
                <button type="button" className="btn-primary w-full !text-xs" disabled={!instruction || !active} onClick={() => run('Refining scene', async () => { await save(); const data = await requestJson<{ video: Video }>(`/api/prompt-videos/${pid}/chat`, { method: 'POST', body: JSON.stringify({ message: instruction, targetSceneId: active?.sceneId }) }); hydrate(data.video); setInstruction(''); setNotice('Scene refined and saved.'); })}><Send size={13} /> Apply scene edit</button>

                <div className="space-y-3 border-t border-slate-700 pt-5">
                  <label><span className="field-label">Create translated language variant</span>
                    <select className="field" value={locale} onChange={(e) => setLocale(e.target.value)}>
                      {TRANSLATION_LOCALES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
                    </select>
                  </label>
                  <p className="text-[10px] leading-relaxed text-slate-500">Saved non-destructively as a language variant so your master draft is preserved.</p>
                  <button type="button" className="btn-secondary w-full !text-xs" onClick={() => run('Translating storyboard', async () => { await save(); const data = await requestJson<{ video: Video }>(`/api/prompt-videos/${pid}/translate`, { method: 'POST', body: JSON.stringify({ locale, replaceMaster: false }) }); hydrate(data.video); setNotice(`Saved ${locale} variant without overwriting master.`); })}><Globe size={13} /> Save language variant</button>
                  {Object.keys(translations).length > 0 && (
                    <div className="space-y-2 pt-2">
                      <p className="studio-label">Saved variants</p>
                      {Object.entries(translations).map(([code, variant]) => (
                        <div key={code} className="flex items-center justify-between rounded border border-slate-700 px-3 py-2 text-[11px]">
                          <span>{code}: {variant.name}</span>
                          <button type="button" className="text-orange-200 hover:underline" onClick={() => { setValues({ ...values, scenes: variant.scenes }); if (video) setVideo({ ...video, name: variant.name }); setDirty(true); setNotice(`Loaded ${code} variant into editor. Save & narrate before rendering.`); }}>Load into editor</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {tab === 'export' && (
              <>
                <p className="text-xs leading-relaxed text-slate-400">Render your saved scenes into an MP4. Supports 720p and 1080p with optional burned subtitles and BGM ducking.</p>
                <label className="block"><span className="field-label">Resolution</span><select className="field" value={resolution} onChange={(e) => setResolution(e.target.value)}><option value="720p">720p (HD)</option><option value="1080p">1080p (Full HD)</option></select></label>
                <label className="block"><span className="field-label">Frame rate</span><select className="field" value={fps} onChange={(e) => setFps(Number(e.target.value))}><option value={30}>30 fps</option><option value={60}>60 fps</option></select></label>
                <label className="flex items-center justify-between text-xs text-slate-300">
                  <span>Burn subtitles into video</span>
                  <input type="checkbox" checked={captionsEnabled} onChange={(e) => { setCaptionsEnabled(e.target.checked); setDirty(true); }} />
                </label>
                <button type="button" className="btn-primary w-full !text-xs" disabled={!scenes.length} onClick={() => run('Rendering MP4', async () => { await save(); const data = await requestJson<{ exports: ExportItem[]; srt?: string }>(`/api/prompt-videos/${pid}/export`, { method: 'POST', body: JSON.stringify({ resolution, fps, captionsEnabled }) }); setExports(data.exports); if (data.srt) setLastSrt(data.srt); setNotice('Your MP4 is ready. Review the render, then publish.'); setShowRendered(true); })}><Download size={13} /> Render MP4 now</button>
                <button type="button" className="btn-secondary w-full !text-xs" disabled={!scenes.length || !video} onClick={() => run('Queueing background render', async () => { await save(); const { job } = await requestJson<{ job: { id: string; status: string; progress: number; phase: string } }>('/api/jobs', { method: 'POST', body: JSON.stringify({ workspaceSlug: video!.workspace.slug, type: 'VIDEO_EXPORT', assetId: pid, payload: { resolution, fps, captionsEnabled } }) }); setActiveJob(job); setNotice('Render queued in background. You can keep browsing; Inbox will notify you on completion.'); })}><Clock size={13} /> Queue background render</button>
                <button type="button" className="btn-secondary w-full !text-xs" disabled={!scenes.length} onClick={downloadSrt}><Subtitles size={13} /> Download SRT subtitles</button>

                <ShareAccessPanel
                  summary={video?.shareSettingsSummary}
                  disabled={!canEdit || Boolean(busy)}
                  onSave={async (patch) => {
                    await run('Updating access controls', async () => {
                      const data = await requestJson<{ video: Video }>(`/api/prompt-videos/${pid}`, { method: 'PATCH', body: JSON.stringify({ shareSettings: patch }) });
                      hydrate(data.video); setNotice('Access controls saved.');
                    });
                  }}
                />
              </>
            )}
          </fieldset>

          {tab === 'export' && (
            <div className="space-y-3 border-t border-slate-700 pt-5">
              <h3 className="studio-label">Rendered files</h3>
              {!exports.length && <p className="text-xs text-slate-500">No exports for this composition yet.</p>}
              {exports.map((item) => (
                <a key={item.id} href={`${item.fileUrl}?download=1`} className="block rounded-lg border border-slate-700 p-3 text-xs hover:border-slate-500">
                  <span className="flex justify-between">{item.resolution} / {item.fps} fps<Download size={13} /></span>
                  <span className="mt-2 block text-[10px] text-slate-400">{item.fileSize} · {new Date(item.createdAt).toLocaleString()}</span>
                </a>
              ))}
            </div>
          )}
        </aside>
      </main>

      <CommentsDrawer open={commentsOpen} onClose={() => setCommentsOpen(false)} assetType="VIDEO" assetId={pid} activeStepId={active?.sceneId} />
      <MediaLibraryPicker
        open={mediaFilter !== null}
        onClose={() => setMediaFilter(null)}
        workspaceSlug={video?.workspace.slug}
        filter={mediaFilter || 'all'}
        onSelect={(item) => {
          if (mediaFilter === 'image' && active) {
            applyScenes(scenes.map((s) => s.sceneId === active.sceneId ? { ...s, screenshotUrl: item.url } : s));
          } else if (mediaFilter === 'audio' && timeline) {
            setTimeline({ ...timeline, musicTrack: [{ id: crypto.randomUUID(), trackName: item.filename, genre: 'Library', startSec: 0, durationSec: timeline.totalDurationSec, volume: 0.3, audioUrl: item.url }] });
            setDirty(true);
          }
        }}
      />
      <ShareEmbedModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title={video?.name || ''}
        shareUrl={shareUrl}
        kind="video"
        isPublished={video?.status === 'PUBLISHED'}
      />
      <CoachmarkTour open={tourOpen} steps={VIDEO_TOUR_STEPS} index={tourStep} onIndex={setTourStep} onClose={() => setTourOpen(false)} />
      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        shortcuts={[
          { keys: ['Space'], description: 'Play / stop live storyboard preview' },
          { keys: ['Ctrl', 'S'], description: 'Save video storyboard' },
          { keys: ['?'], description: 'Toggle keyboard shortcuts' },
        ]}
      />
    </div>
  );
}
