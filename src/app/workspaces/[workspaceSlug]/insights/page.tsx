'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { WorkspaceShell } from '@/components/workspace/WorkspaceShell';
import { useI18n } from '@/lib/i18n';

type Event = { id: string; assetTitle: string; assetType: string; eventType: string; createdAt: string; deviceType?: string; durationMs?: number };
type AnalyticsResponse = {
  range: string;
  totals: { events: number; views: number; completions: number; leads: number; uniqueVisitors: number; completionRatePct: number };
  daily: Array<{ date: string; views: number; completions: number; plays: number; leads: number }>;
  funnelAsset: { id: string; name: string } | null;
  stepFunnel: Array<{ stepIndex: number; title: string; viewers: number; avgDurationMs: number; retentionPct: number }>;
  flows: Array<{ id: string; name: string; viewsCount: number; completionsCount: number }>;
  videos: Array<{ id: string; name: string; viewsCount: number }>;
  collections: Array<{ id: string; name: string; viewsCount: number }>;
  events: Event[];
};

export default function InsightsPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug } = use(params);
  const { t } = useI18n();
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [range, setRange] = useState('30d');
  const [assetId, setAssetId] = useState('');
  const [filter, setFilter] = useState('');

  useEffect(() => {
    let active = true; setLoading(true); setError('');
    void (async () => {
      try {
        const qs = new URLSearchParams({ workspaceSlug, range, ...(assetId ? { assetId } : {}) });
        const response = await fetch(`/api/analytics?${qs.toString()}`);
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Unable to load workspace analytics.');
        if (active) setData(payload);
      } catch (err) { if (active) setError(err instanceof Error ? err.message : 'Unable to load analytics.'); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [workspaceSlug, range, assetId]);

  const events = data?.events || [];
  const visible = events.filter((ev) => !filter || ev.eventType === filter);
  const totals = data?.totals || { events: 0, views: 0, completions: 0, leads: 0, uniqueVisitors: 0, completionRatePct: 0 };

  return (
    <WorkspaceShell workspaceSlug={workspaceSlug}>
      <main className="page-wrap">
        <header className="mb-8 flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="eyebrow">03 / Audience insights</p>
            <h1 className="page-title mt-3">{t.insightsTitle}</h1>
            <p className="page-intro mt-4">Server-aggregated viewer activity across published walkthroughs, videos, and collections.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <select aria-label="Date range" className="field !text-xs" value={range} onChange={(e) => setRange(e.target.value)}>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="90d">Last 90 days</option>
              <option value="all">All recorded history</option>
            </select>
            <select aria-label="Filter by project" className="field !text-xs" value={assetId} onChange={(e) => setAssetId(e.target.value)}>
              <option value="">All published projects</option>
              {(data?.flows || []).map((f) => <option key={f.id} value={f.id}>Demo · {f.name}</option>)}
              {(data?.videos || []).map((v) => <option key={v.id} value={v.id}>Video · {v.name}</option>)}
              {(data?.collections || []).map((c) => <option key={c.id} value={c.id}>Collection · {c.name}</option>)}
            </select>
            <Link href={`/workspaces/${workspaceSlug}/impact-analysis`} className="btn-secondary !text-xs">Summary →</Link>
          </div>
        </header>

        {error && <p className="status-error" role="alert">{error}</p>}
        {loading ? <p role="status">Loading recorded activity…</p> : !error && (
          <>
            <section className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                [t.views, totals.views],
                [t.uniqueVisitors, totals.uniqueVisitors],
                [t.completions, totals.completions],
                [t.completionRate, `${totals.completionRatePct}%`],
              ].map(([label, value]) => (
                <div key={String(label)} className="panel"><p className="text-sm text-slate-500">{label}</p><p className="stat-number mt-3">{value}</p></div>
              ))}
            </section>

            {data?.stepFunnel && data.stepFunnel.length > 0 && (
              <section className="panel mb-8">
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="panel-heading">{t.stepFunnel} · {data.funnelAsset?.name}</h2>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">{data.stepFunnel.length} steps</span>
                </div>
                <div className="space-y-3">
                  {data.stepFunnel.map((step) => (
                    <div key={step.stepIndex} className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-800"><span className="mr-2 font-mono text-[10px] text-slate-400">{String(step.stepIndex + 1).padStart(2, '0')}</span>{step.title}</span>
                        <span className="font-mono text-[11px] text-slate-500">{step.viewers} viewers · {step.retentionPct}%{step.avgDurationMs > 0 ? ` · ${(step.avgDurationMs / 1000).toFixed(1)}s avg` : ''}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                        <div className="h-full rounded-full bg-[#b95030]" style={{ width: `${Math.max(step.viewers > 0 ? 4 : 0, step.retentionPct)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {data?.daily && data.daily.length > 0 && (
              <section className="panel mb-8">
                <h2 className="panel-heading mb-4">Daily activity trend</h2>
                <div className="overflow-x-auto">
                  <table className="data-table w-full text-left">
                    <thead><tr><th>Date (UTC)</th><th>Views</th><th>Video plays</th><th>Completions</th><th>Leads</th></tr></thead>
                    <tbody>
                      {data.daily.slice(-14).map((d) => (
                        <tr key={d.date}><td className="font-mono text-xs">{d.date}</td><td>{d.views}</td><td>{d.plays}</td><td>{d.completions}</td><td>{d.leads}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <section className="panel">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
                <h2 className="panel-heading">Recent events ({visible.length})</h2>
                <label htmlFor="event-filter" className="field-label flex items-center gap-3">Event type
                  <select id="event-filter" className="field" value={filter} onChange={(e) => setFilter(e.target.value)}>
                    <option value="">All events</option>
                    {Array.from(new Set(events.map((ev) => ev.eventType))).map((type) => <option key={type} value={type}>{type}</option>)}
                  </select>
                </label>
              </div>
              {!visible.length ? (
                <div className="empty-state">
                  <h3 className="font-semibold">{events.length ? 'No events match this filter.' : 'Your audience story starts here.'}</h3>
                  <p className="mt-2 text-sm">Publish and share a walkthrough, video, or collection to record viewer activity.</p>
                  <Link className="btn-secondary mt-5" href={`/workspaces/${workspaceSlug}`}>Back to projects</Link>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="data-table w-full text-left">
                    <thead><tr><th>Project</th><th>Event</th><th>Device</th><th>Dwell</th><th>Recorded</th></tr></thead>
                    <tbody>
                      {visible.map((ev) => (
                        <tr key={ev.id}>
                          <td><span className="block font-medium">{ev.assetTitle || 'Untitled project'}</span><span className="text-xs text-slate-500">{ev.assetType}</span></td>
                          <td>{ev.eventType}</td>
                          <td>{ev.deviceType || 'Not recorded'}</td>
                          <td className="font-mono text-xs">{ev.durationMs ? `${(ev.durationMs / 1000).toFixed(1)}s` : '—'}</td>
                          <td className="whitespace-nowrap">{new Date(ev.createdAt).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </WorkspaceShell>
  );
}
