'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, RotateCcw, FileText, Play, Pause, Maximize2, Minimize2, Globe, Check, Download, Printer, List } from 'lucide-react';
import { FlowCanvas } from './FlowCanvas';
import { ShareGate } from './ShareGate';
import { requestJson, errorMessage } from '@/lib/client';
import { interpolateVariables, type DynamicVariable } from '@/lib/variables';
import { useI18n } from '@/lib/i18n';
import { TRANSLATION_LOCALES, type FlowStep, type FlowDesignConfig } from '@/types/domain';

type PublishedDemo = {
  shareId: string; name: string; description: string | null; stepsJson: string; designJson: string;
  variablesJson?: string; translationsJson: string; menuJson?: string;
  shareSettings?: { allowEmbed?: boolean };
  privacy: { enabled: boolean; requireConsent: boolean };
};
type LockedPayload = { locked: true; reason?: string; name: string; shareId: string; settings?: { allowedDomains?: string[] } };
type Translation = {
  name?: string;
  steps?: { title?: string; voiceoverText?: string; audioUrl?: string; tooltips?: string[]; callouts?: { title: string; body: string }[]; chapter?: { title: string; subtitle: string } }[];
};

export function PublishedFlow({ id, guide = false }: { id: string; guide?: boolean }) {
  const { t } = useI18n();
  const [demo, setDemo] = useState<PublishedDemo | null>(null);
  const [locked, setLocked] = useState<LockedPayload | null>(null);
  const [error, setError] = useState('');
  const [index, setIndex] = useState(0);
  const [locale, setLocale] = useState('');
  const [completed, setCompleted] = useState(false);
  const [leadState, setLeadState] = useState('');
  const [leadError, setLeadError] = useState('');
  const [leadBusy, setLeadBusy] = useState(false);
  const [showConsent, setShowConsent] = useState(false);
  const [embed, setEmbed] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [autoplay, setAutoplay] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [varOverrides, setVarOverrides] = useState<Record<string, string>>({});
  const [utmSource, setUtmSource] = useState('');
  const playerRootRef = useRef<HTMLElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const consent = useRef(false);
  const analyticsAllowed = useRef(false);
  const loaded = useRef('');
  const started = useRef(Date.now());

  function loadDemo() {
    setError('');
    setLocked(null);
    requestJson<{ flow?: PublishedDemo } & Partial<LockedPayload>>(`/api/public/flows/${id}`).then((payload) => {
      if (payload.locked) {
        setLocked(payload as LockedPayload);
        return;
      }
      if (!payload.flow) throw new Error('Unable to load shared demo.');
      const flow = payload.flow;
      setDemo(flow);

      // Parse URL parameters for ?embed=1, ?step=N, ?utm_source=..., and dynamic variables
      if (typeof window !== 'undefined') {
        const sp = new URLSearchParams(window.location.search);
        setEmbed(sp.get('embed') === '1');
        if (sp.get('autoplay') === '1') setAutoplay(true);
        setUtmSource(sp.get('utm_source') || '');
        const overrides: Record<string, string> = {};
        sp.forEach((v, k) => {
          if (!['embed', 'step', 'utm_source', 'lang', 'autoplay'].includes(k)) overrides[k] = v;
        });
        setVarOverrides(overrides);
        const stepParam = Number(sp.get('step') || '0');
        const parsedSteps: FlowStep[] = JSON.parse(flow.stepsJson);
        if (Number.isInteger(stepParam) && stepParam >= 1 && stepParam <= parsedSteps.length) {
          setIndex(stepParam - 1);
        }
        // Auto-select matching saved translation based on ?lang= or browser language
        const savedTranslations: Record<string, Translation> = JSON.parse(flow.translationsJson || '{}');
        const availableCodes = Object.keys(savedTranslations);
        const reqLang = sp.get('lang') || navigator.language || '';
        const matched = availableCodes.find((c) => c.toLowerCase() === reqLang.toLowerCase())
          || availableCodes.find((c) => reqLang.toLowerCase().startsWith(c.toLowerCase().split('-')[0]));
        if (matched && sp.get('lang')) setLocale(matched);
      }

      const saved = localStorage.getItem(`showreel-analytics:${id}`);
      consent.current = saved === 'allow';
      analyticsAllowed.current = flow.privacy.enabled && (!flow.privacy.requireConsent || consent.current);
      setShowConsent(!guide && flow.privacy.enabled && flow.privacy.requireConsent && saved === null && navigator.doNotTrack !== '1');
      if (loaded.current !== id && !guide) { loaded.current = id; void record('VIEW', 0, 0); }
    }).catch((e) => setError(errorMessage(e)));
  }

  useEffect(() => { loadDemo(); }, [id, guide]);

  // Post height to parent iframe when embedded
  useEffect(() => {
    if (!embed || typeof window === 'undefined' || window.parent === window) return;
    const sendHeight = () => {
      window.parent.postMessage({ type: 'showreel:resize', shareId: id, height: document.documentElement.scrollHeight }, '*');
    };
    sendHeight();
    const observer = new ResizeObserver(sendHeight);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, [embed, id, index, completed]);

  async function record(eventType: string, stepIndex: number, durationMs: number) {
    if (navigator.doNotTrack === '1' || !analyticsAllowed.current) return;
    try {
      await requestJson('/api/analytics', {
        method: 'POST',
        body: JSON.stringify({ assetType: 'FLOW', assetId: id, eventType, stepIndex, durationMs: Math.min(3_600_000, durationMs), consent: consent.current }),
      });
    } catch (e) { console.warn('Viewer analytics could not be recorded:', errorMessage(e)); }
  }

  const activeDemo = demo;
  // Keyboard navigation in interactive mode (kept above early returns per Rules of Hooks)
  useEffect(() => {
    if (!activeDemo || guide) return;
    const stepsList: FlowStep[] = (() => { try { return JSON.parse(activeDemo.stepsJson); } catch { return []; } })();
    const currentStep = stepsList[index];
    if (currentStep?.chapter?.interactionMode === 'form') return;
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'ArrowRight') {
        if (index + 1 >= stepsList.length) setCompleted(true);
        else { setCompleted(false); setIndex(index + 1); }
      } else if (e.key === 'ArrowLeft' && index > 0) {
        setCompleted(false);
        setIndex(index - 1);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeDemo, guide, index]);

  // Track Fullscreen API state cleanly
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Guided Autoplay timer (respects step durationSec; defers to audio onEnded when narration audio plays)
  useEffect(() => {
    if (!autoplay || !activeDemo || guide || completed) return;
    const stepsList: FlowStep[] = (() => { try { return JSON.parse(activeDemo.stepsJson); } catch { return []; } })();
    const currentStep = stepsList[index];
    if (!currentStep || currentStep.chapter?.interactionMode === 'form') {
      setAutoplay(false);
      return;
    }
    if (currentStep.voiceover?.enabled && currentStep.voiceover.audioUrl) {
      // Attempt audio playback; if browser blocks autoplay, fall back to timer
      const el = audioRef.current;
      if (el) {
        const playPromise = el.play();
        if (playPromise) {
          playPromise.catch(() => {
            const ms = Math.max(2500, Math.min(20000, Math.round((currentStep.durationSec || 4.5) * 1000)));
            setTimeout(() => {
              setIndex((prev) => {
                if (prev + 1 >= stepsList.length) { setCompleted(true); setAutoplay(false); return prev; }
                return prev + 1;
              });
            }, ms);
          });
        }
        return;
      }
    }
    const ms = Math.max(2500, Math.min(20000, Math.round((currentStep.durationSec || 4.5) * 1000)));
    const timer = setTimeout(() => {
      if (index + 1 >= stepsList.length) {
        setCompleted(true);
        setAutoplay(false);
      } else {
        setIndex(index + 1);
      }
    }, ms);
    return () => clearTimeout(timer);
  }, [autoplay, activeDemo, guide, index, completed]);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await (playerRootRef.current || document.documentElement).requestFullscreen();
    } catch { /* Fullscreen unsupported in sandboxed iframe */ }
  }

  if (locked) {
    return (
      <ShareGate
        assetType="FLOW"
        shareId={id}
        name={locked.name}
        reason={locked.reason}
        allowedDomains={locked.settings?.allowedDomains}
        onUnlocked={loadDemo}
      />
    );
  }
  if (error) return <main id="main-content" className="grid min-h-screen place-items-center p-8"><div className="max-w-md text-center"><p className="eyebrow">Shared demo</p><h1 className="mt-4 text-3xl tracking-tight">This story isn’t available.</h1><p className="mt-4 text-sm text-slate-500">{error}</p></div></main>;
  if (!demo) return <main id="main-content" className="grid min-h-screen place-items-center"><p className="eyebrow">{t.loading}</p></main>;
  const inIframe = typeof window !== 'undefined' && window.self !== window.top;
  if (demo.shareSettings?.allowEmbed === false && (embed || inIframe)) {
    return (
      <main id="main-content" className="grid min-h-screen place-items-center bg-[#efeee6] p-8">
        <div className="panel max-w-md text-center">
          <p className="eyebrow">Embedding disabled</p>
          <h1 className="mt-3 text-xl font-semibold tracking-tight">{demo.name}</h1>
          <p className="mt-3 text-xs leading-relaxed text-slate-600">This walkthrough’s owner has disabled iframe embedding. Open it directly in a browser tab instead.</p>
          <a href={`/share/${id}`} target="_blank" rel="noreferrer" className="btn-primary mt-5">Open walkthrough ↗</a>
        </div>
      </main>
    );
  }

  const source: FlowStep[] = JSON.parse(demo.stepsJson);
  const design: FlowDesignConfig = JSON.parse(demo.designJson);
  const variables: DynamicVariable[] = (() => { try { return JSON.parse(demo.variablesJson || '[]'); } catch { return []; } })();
  const menuCfg: { enabled?: boolean } = (() => { try { return JSON.parse(demo.menuJson || '{"enabled":true}'); } catch { return { enabled: true }; } })();
  const translations: Record<string, Translation> = JSON.parse(demo.translationsJson || '{}');
  const translation = translations[locale];
  const steps = source.map((step, i) => {
    const tr = translation?.steps?.[i];
    if (!tr) return step;
    return {
      ...step,
      title: tr.title || step.title,
      hotspots: step.hotspots.map((h, j) => ({ ...h, tooltipText: tr.tooltips?.[j] ?? h.tooltipText })),
      callouts: step.callouts.map((c, j) => ({ ...c, ...tr.callouts?.[j] })),
      voiceover: tr.audioUrl
        ? { ...step.voiceover, script: tr.voiceoverText || step.voiceover.script, audioUrl: tr.audioUrl, enabled: true }
        : { ...step.voiceover, script: tr.voiceoverText || step.voiceover.script, enabled: false },
      chapter: step.chapter ? { ...step.chapter, title: tr.chapter?.title || step.chapter.title, subtitle: tr.chapter?.subtitle || step.chapter.subtitle } : undefined,
    };
  });
  const step = steps[index];
  const title = interpolateVariables(translation?.name || demo.name, variables, varOverrides);
  const form = step?.chapter?.interactionMode === 'form' ? step.chapter : null;

  function navigate(target: number) {
    const elapsed = Date.now() - started.current;
    void record('STEP_VIEW', index, elapsed);
    started.current = Date.now(); setLeadState(''); setLeadError('');
    if (target >= steps.length) { void record('COMPLETED', Math.max(0, steps.length - 1), elapsed); setCompleted(true); }
    else { setCompleted(false); setIndex(Math.max(0, target)); }
  }

  function exportGuideMarkdown() {
    const lines = [`# ${title}`, ''];
    if (demo?.description) lines.push(demo.description, '');
    steps.forEach((s, i) => {
      lines.push(`## ${i + 1}. ${interpolateVariables(s.title, variables, varOverrides)}`, '');
      if (s.chapter?.subtitle) lines.push(interpolateVariables(s.chapter.subtitle, variables, varOverrides), '');
      if (s.mediaUrl) lines.push(`![${s.title}](${window.location.origin}${s.mediaUrl})`, '');
      s.callouts.forEach((c) => lines.push(`> **${interpolateVariables(c.title, variables, varOverrides)}**: ${interpolateVariables(c.body, variables, varOverrides)}`, ''));
      if (s.voiceover?.script) lines.push(s.voiceover.script, '');
    });
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `${title.replace(/[^a-z0-9-_]+/gi, '-') || 'guide'}.md`; a.click(); URL.revokeObjectURL(url);
  }

  function exportGuideHtml() {
    const esc = (v: string) => v.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
    const body = steps.map((s, i) => `<section style="margin:32px 0;padding-bottom:24px;border-bottom:1px solid #d5d3c6"><p style="font:11px monospace;color:#666">STEP ${String(i + 1).padStart(2, '0')}</p><h2 style="margin:8px 0 12px">${esc(interpolateVariables(s.title, variables, varOverrides))}</h2>${s.mediaUrl ? `<img src="${esc(window.location.origin + s.mediaUrl)}" style="max-width:100%;border-radius:12px" />` : ''}${s.voiceover?.script ? `<p style="margin-top:12px;line-height:1.6;color:#444">${esc(s.voiceover.script)}</p>` : ''}</section>`).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title></head><body style="max-width:860px;margin:40px auto;padding:0 20px;font-family:system-ui,sans-serif;background:#f5f4ec;color:#171e16"><h1>${esc(title)}</h1>${demo?.description ? `<p>${esc(demo.description)}</p>` : ''}${body}</body></html>`;
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `${title.replace(/[^a-z0-9-_]+/gi, '-') || 'guide'}.html`; a.click(); URL.revokeObjectURL(url);
  }

  return (
    <main ref={playerRootRef} id="main-content" className={`flex min-h-screen flex-col ${embed ? 'bg-transparent' : 'bg-[#efeee6]'}`}>
      {showConsent && (
        <aside aria-label="Viewer analytics preferences" className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-300 bg-[#eaecdf] px-6 py-4">
          <p className="max-w-xl text-xs leading-relaxed text-slate-600">Allow anonymous walkthrough analytics? A short-lived visitor cookie helps this demo’s owner understand which steps are useful. Contact details are collected only when you explicitly submit a form.</p>
          <div className="flex gap-3">
            <button className="btn-secondary !min-h-9 !text-xs" onClick={() => { localStorage.setItem(`showreel-analytics:${id}`, 'decline'); setShowConsent(false); }}>Continue without</button>
            <button className="btn-primary !min-h-9 !text-xs" onClick={() => { localStorage.setItem(`showreel-analytics:${id}`, 'allow'); consent.current = true; analyticsAllowed.current = true; setShowConsent(false); void record('VIEW', index, 0); }}>Allow analytics</button>
          </div>
        </aside>
      )}

      {!embed && (
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-300 px-5 py-5 print:border-b-0 md:px-10">
          <div>
            <p className="eyebrow">{guide ? t.stepByStepGuide : t.interactiveWalkthrough}</p>
            <h1 className="mt-1 text-lg font-medium tracking-tight">{title}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-3 print:hidden">
            {Object.keys(translations).length > 0 && (
              <label className="flex items-center gap-2 text-xs">
                <Globe size={13} />
                <select aria-label="Demo language" className="bg-transparent" value={locale} onChange={(e) => { setLocale(e.target.value); setIndex(0); }}>
                  <option value="">Original language</option>
                  {Object.keys(translations).map((code) => <option key={code} value={code}>{TRANSLATION_LOCALES.find((l) => l.code === code)?.name || code}</option>)}
                </select>
              </label>
            )}
            {!guide && menuCfg.enabled !== false && steps.length > 1 && (
              <button className="btn-secondary !min-h-9 !text-xs" onClick={() => setShowMenu(!showMenu)}><List size={13} /> Outline</button>
            )}
            {guide && (
              <>
                <button className="btn-secondary !min-h-9 !text-xs" onClick={exportGuideMarkdown}><Download size={13} /> {t.exportMarkdown}</button>
                <button className="btn-secondary !min-h-9 !text-xs" onClick={exportGuideHtml}><Download size={13} /> {t.exportHtml}</button>
                <button className="btn-secondary !min-h-9 !text-xs" onClick={() => window.print()}><Printer size={13} /> {t.printPdf}</button>
              </>
            )}
            <Link href={guide ? `/share/${id}` : `/share/${id}/guide`} className="btn-secondary !min-h-9 !text-xs">
              {guide ? <Play size={13} /> : <FileText size={13} />} {guide ? t.interactiveDemo : t.readAsGuide}
            </Link>
          </div>
        </header>
      )}

      {guide ? (
        <article className="mx-auto w-full max-w-4xl space-y-12 px-5 py-12">
          {demo.description && <p className="page-intro">{interpolateVariables(demo.description, variables, varOverrides)}</p>}
          {steps.map((s, i) => (
            <section key={s.id} className="break-inside-avoid">
              <p className="eyebrow">Step {String(i + 1).padStart(2, '0')}</p>
              <h2 className="mb-5 mt-2 text-xl font-medium">{interpolateVariables(s.title, variables, varOverrides)}</h2>
              <FlowCanvas step={s} design={design} variables={variables} variableOverrides={varOverrides} />
              {s.voiceover?.script && <p className="mt-4 text-sm leading-relaxed text-slate-600">{s.voiceover.script}</p>}
            </section>
          ))}
        </article>
      ) : (
        <div className={`mx-auto flex w-full max-w-6xl flex-1 gap-6 ${embed ? 'p-2' : 'px-4 py-8 md:px-8'}`}>
          {showMenu && !embed && (
            <aside className="hidden w-64 shrink-0 rounded-xl border border-slate-300 bg-[#fdfcf7] p-4 md:block">
              <p className="eyebrow mb-3">Steps ({steps.length})</p>
              <ol className="space-y-1">
                {steps.map((s, i) => (
                  <li key={s.id}>
                    <button
                      onClick={() => navigate(i)}
                      className={`w-full rounded-lg px-3 py-2 text-left text-xs ${i === index && !completed ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
                    >
                      <span className="mr-2 font-mono text-[10px] opacity-60">{String(i + 1).padStart(2, '0')}</span>
                      {interpolateVariables(s.title, variables, varOverrides)}
                    </button>
                  </li>
                ))}
              </ol>
            </aside>
          )}
          <div className="flex min-w-0 flex-1 flex-col justify-center">
            {completed ? (
              <div className="empty-state !min-h-80">
                <span className="grid h-12 w-12 place-items-center rounded-full bg-slate-200"><Check size={22} /></span>
                <h2 className="text-2xl font-medium tracking-tight">You’ve reached the end.</h2>
                <button className="btn-primary mt-2" onClick={() => navigate(0)}><RotateCcw size={14} /> {t.replay}</button>
              </div>
            ) : (
              <>
                <FlowCanvas
                  step={step}
                  design={design}
                  variables={variables}
                  variableOverrides={varOverrides}
                  onNext={() => navigate(index + 1)}
                  onChapterButton={(b) => navigate(b.action === 'replay' ? 0 : b.action === 'jump_to_step' ? Math.max(0, steps.findIndex((s) => s.id === b.targetStepId)) : index + 1)}
                  onHotspot={(hotspotId) => {
                    const hotspot = step.hotspots.find((h) => h.id === hotspotId);
                    if (hotspot?.targetType === 'external_url' && hotspot.targetUrl) window.open(hotspot.targetUrl, '_blank', 'noopener,noreferrer');
                    else navigate(hotspot?.targetType === 'specific_step' ? Math.max(0, steps.findIndex((s) => s.id === hotspot.targetStepId)) : index + 1);
                  }}
                />
                {step?.voiceover?.enabled && step.voiceover.audioUrl && (
                  <audio
                    ref={audioRef}
                    key={step.voiceover.audioUrl}
                    controls
                    onEnded={() => {
                      if (autoplay) {
                        if (index + 1 >= steps.length) { setCompleted(true); setAutoplay(false); }
                        else navigate(index + 1);
                      }
                    }}
                    className="mt-4 h-10 w-full"
                    src={step.voiceover.audioUrl}
                    aria-label="Step narration"
                  />
                )}
                {form && (
                  <form
                    className="panel mx-auto mt-6 w-full max-w-xl space-y-4"
                    onSubmit={async (e) => {
                      e.preventDefault(); setLeadBusy(true); setLeadError('');
                      const data = Object.fromEntries(new FormData(e.currentTarget));
                      try {
                        await requestJson('/api/leads', {
                          method: 'POST',
                          body: JSON.stringify({ ...data, flowId: id, stepIndex: index, consent: data.consent === 'on', utmSource, referrer: document.referrer }),
                        });
                        setLeadState('Your details have been sent.'); navigate(index + 1);
                      } catch (err) { setLeadError(errorMessage(err)); } finally { setLeadBusy(false); }
                    }}
                  >
                    <h2 className="panel-heading">Keep the conversation going.</h2>
                    {form.formFields.map((field) => (
                      <label key={field.id} className="block">
                        <span className="field-label">{field.label}</span>
                        <input className="field" name={field.key} type={field.key === 'email' ? 'email' : 'text'} required={field.required} placeholder={field.placeholder} maxLength={254} />
                      </label>
                    ))}
                    {!form.formFields.some((f) => f.key === 'email') && (
                      <label className="block"><span className="field-label">Email</span><input className="field" name="email" type="email" required /></label>
                    )}
                    <label className="flex items-start gap-3 text-xs leading-relaxed text-slate-500">
                      <input className="mt-1" type="checkbox" name="consent" required />
                      I agree to share these contact details with this demo’s owner so they can follow up.
                    </label>
                    {leadError && <p className="status-error" role="alert">{leadError}</p>}
                    <div className="flex items-center gap-4">
                      <button className="btn-primary" disabled={leadBusy}>{leadBusy ? 'Sending…' : form.formSubmitLabel || 'Continue'}</button>
                      {form.allowSkipForm && <button type="button" className="btn-quiet" onClick={() => navigate(index + 1)}>Skip</button>}
                    </div>
                  </form>
                )}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-2">
                    <button disabled={index === 0} className="btn-secondary !min-h-10 !text-xs" onClick={() => { setAutoplay(false); navigate(index - 1); }}><ArrowLeft size={14} /> {t.previous}</button>
                    {steps.length > 1 && (!form || form.allowSkipForm) && (
                      <button
                        type="button"
                        aria-pressed={autoplay}
                        onClick={() => setAutoplay((a) => !a)}
                        className={`btn-secondary !min-h-10 !px-3 !text-xs ${autoplay ? '!border-[#b95030] !text-[#b95030]' : ''}`}
                        title={autoplay ? 'Pause guided autoplay' : 'Start guided autoplay'}
                      >
                        {autoplay ? <><Pause size={13} /> Pause tour</> : <><Play size={13} /> Autoplay</>}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void toggleFullscreen()}
                      aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                      title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                      className="btn-secondary !min-h-10 !px-2.5 !text-xs"
                    >
                      {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                    </button>
                  </div>
                  <p className="text-center text-xs text-slate-500">{index + 1} / {steps.length}<span className="ml-3 hidden sm:inline">{interpolateVariables(step?.title || '', variables, varOverrides)}</span></p>
                  {(!form || form.allowSkipForm) && (
                    <button className="btn-primary !min-h-10 !text-xs" onClick={() => { setAutoplay(false); navigate(index + 1); }}>{index === steps.length - 1 ? t.finish : t.next} <ArrowRight size={14} /></button>
                  )}
                </div>
                {design.showProgressBar && (
                  <div className="mt-5 h-0.5 overflow-hidden rounded-full bg-slate-300">
                    <div className="h-full transition-all" style={{ width: `${((index + 1) / Math.max(1, steps.length)) * 100}%`, background: design.primaryColor }} />
                  </div>
                )}
              </>
            )}
            {leadState && <p className="status-success mt-4" role="status">{leadState}</p>}
          </div>
        </div>
      )}

      {!embed && design.showWatermark && (
        <footer className="px-5 py-5 text-center font-mono text-[9px] uppercase tracking-widest text-slate-400 print:hidden">
          {design.watermarkText || 'Made with Showreel'}
        </footer>
      )}
    </main>
  );
}
