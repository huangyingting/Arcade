'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { WorkspaceShell } from '@/components/workspace/WorkspaceShell';
import { useI18n } from '@/lib/i18n';

type Lead = {
  id: string; email: string; fullName?: string; company?: string; role?: string;
  flowTitle?: string; status: string; notes: string; utmSource?: string; referrer?: string;
  createdAt: string; stepsCompleted: number; totalSteps: number;
};

export default function LeadsPage({ params }: { params: Promise<{ workspaceSlug: string }> }) {
  const { workspaceSlug } = use(params);
  const { t } = useI18n();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true; setLoading(true); setError(''); setLeads([]);
    void (async () => {
      try {
        const response = await fetch(`/api/leads?workspaceSlug=${encodeURIComponent(workspaceSlug)}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to load captured leads.');
        if (active) setLeads(data.leads || []);
      } catch (err) { if (active) setError(err instanceof Error ? err.message : 'Unable to load leads.'); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [workspaceSlug]);

  async function updateLead(leadId: string, patch: { status?: string; notes?: string }) {
    setSavingId(leadId); setError(''); setNotice('');
    try {
      const res = await fetch('/api/leads', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceSlug, leadId, ...patch }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to update lead.');
      setLeads((prev) => prev.map((l) => (l.id === leadId ? { ...l, ...data.lead } : l)));
      setNotice('Lead updated.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to update lead.'); }
    finally { setSavingId(null); }
  }

  const filtered = leads
    .filter((lead) => !statusFilter || lead.status === statusFilter)
    .filter((lead) => `${lead.email} ${lead.fullName || ''} ${lead.company || ''} ${lead.utmSource || ''}`.toLowerCase().includes(query.toLowerCase()));

  function download() {
    const cell = (value: unknown) => {
      const text = String(value ?? '');
      return `"${(/^[=+\-@\t\r]/.test(text) ? "'" + text : text).replaceAll('"', '""')}"`;
    };
    const rows = [['Email', 'Name', 'Company', 'Role', 'Status', 'Project', 'Steps', 'UTM', 'Notes', 'Captured at'], ...filtered.map((lead) => [lead.email, lead.fullName, lead.company, lead.role, lead.status, lead.flowTitle, `${lead.stepsCompleted}/${lead.totalSteps}`, lead.utmSource, lead.notes, lead.createdAt])];
    const url = URL.createObjectURL(new Blob([rows.map((row) => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `${workspaceSlug}-leads.csv`; anchor.click(); URL.revokeObjectURL(url);
  }

  return (
    <WorkspaceShell workspaceSlug={workspaceSlug}>
      <main className="page-wrap">
        <header className="mb-8 flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="eyebrow">05 / Captured leads</p>
            <h1 className="page-title mt-3">{t.leadsTitle}</h1>
            <p className="page-intro mt-4">Consented contacts submitted through your workspace’s published walkthrough forms.</p>
          </div>
          <div className="flex gap-3">
            <Link href={`/workspaces/${workspaceSlug}/settings/integrations`} className="btn-secondary !text-xs">Configure Webhooks →</Link>
            <button className="btn-secondary !text-xs" disabled={loading || !!error || !filtered.length} onClick={download}>{t.exportCsv}</button>
          </div>
        </header>
        {error && <p role="alert" className="status-error mb-4">{error}</p>}
        {notice && <p role="status" className="status-success mb-4">{notice}</p>}
        {loading ? <p role="status">Loading captured leads…</p> : !error && (
          <section className="panel">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-5">
              <h2 className="panel-heading">{filtered.length} / {leads.length} leads</h2>
              <div className="flex flex-wrap gap-3">
                <select aria-label="Filter lead status" className="field !text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="">All statuses</option>
                  <option value="NEW">NEW</option>
                  <option value="CONTACTED">CONTACTED</option>
                  <option value="QUALIFIED">QUALIFIED</option>
                  <option value="ARCHIVED">ARCHIVED</option>
                </select>
                <input id="lead-search" aria-label="Find a contact" className="field !text-xs" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, email, company, UTM" />
              </div>
            </div>
            {!filtered.length ? (
              <div className="empty-state">
                <h3 className="font-semibold">{leads.length ? 'No matching contacts.' : 'No leads captured yet.'}</h3>
                <p className="mt-2 text-sm">Enable a lead form on any chapter step in a published demo to collect consented submissions.</p>
                <Link className="btn-secondary mt-5" href={`/workspaces/${workspaceSlug}`}>Back to projects</Link>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table w-full text-left">
                  <thead><tr><th>Contact</th><th>Company</th><th>Project &amp; Progress</th><th>Status</th><th>Notes</th><th>Captured</th></tr></thead>
                  <tbody>
                    {filtered.map((lead) => (
                      <tr key={lead.id}>
                        <td>
                          <p className="font-medium">{lead.fullName || lead.email}</p>
                          {lead.fullName && <p className="text-xs text-slate-500">{lead.email}</p>}
                          {lead.utmSource && <span className="mt-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[9px] text-slate-600">utm:{lead.utmSource}</span>}
                        </td>
                        <td>{lead.company || '—'}{lead.role ? <span className="block text-xs text-slate-500">{lead.role}</span> : null}</td>
                        <td>{lead.flowTitle || '—'}<span className="block font-mono text-[10px] text-slate-500">Step {lead.stepsCompleted}/{lead.totalSteps}</span></td>
                        <td>
                          <select
                            aria-label={`Status for ${lead.email}`}
                            disabled={savingId === lead.id}
                            value={lead.status || 'NEW'}
                            onChange={(e) => void updateLead(lead.id, { status: e.target.value })}
                            className="field !min-h-8 !py-1 !text-xs"
                          >
                            <option value="NEW">NEW</option>
                            <option value="CONTACTED">CONTACTED</option>
                            <option value="QUALIFIED">QUALIFIED</option>
                            <option value="ARCHIVED">ARCHIVED</option>
                          </select>
                        </td>
                        <td>
                          <input
                            aria-label={`Notes for ${lead.email}`}
                            defaultValue={lead.notes || ''}
                            placeholder="Add follow-up note…"
                            onBlur={(e) => { if (e.target.value !== (lead.notes || '')) void updateLead(lead.id, { notes: e.target.value }); }}
                            className="field !min-h-8 !py-1 !text-xs"
                          />
                        </td>
                        <td className="whitespace-nowrap text-xs">{new Date(lead.createdAt).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-6 border-t border-slate-200 pt-5 text-xs text-slate-500">Configure signed Outbound Webhooks (JSON, Slack, Feishu, or HubSpot format) under Settings → Integrations to push new leads automatically.</p>
          </section>
        )}
      </main>
    </WorkspaceShell>
  );
}
