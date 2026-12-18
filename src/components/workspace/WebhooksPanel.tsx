'use client';

import { useEffect, useState } from 'react';
import { requestJson, errorMessage } from '@/lib/client';

type Delivery = { id: string; eventType: string; statusCode: number | null; ok: boolean; error: string | null; createdAt: string };
type Webhook = {
  id: string; name: string; url: string; format: string; eventsJson: string; enabled: boolean;
  lastStatus: number | null; lastError: string | null; lastDeliveredAt: string | null;
  deliveries?: Delivery[];
};

const ALL_EVENTS = ['lead.created', 'asset.published', 'asset.unpublished', 'export.completed', 'member.added'] as const;

export function WebhooksPanel({ workspaceSlug, canManage }: { workspaceSlug: string; canManage: boolean }) {
  const [hooks, setHooks] = useState<Webhook[]>([]);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [format, setFormat] = useState<'json' | 'slack' | 'feishu' | 'hubspot'>('json');
  const [events, setEvents] = useState<string[]>(['lead.created', 'asset.published', 'export.completed']);
  const [latestSecret, setLatestSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    if (!canManage) return;
    setError('');
    try {
      const data = await requestJson<{ webhooks: Webhook[] }>(`/api/workspaces/${encodeURIComponent(workspaceSlug)}/webhooks`);
      setHooks(data.webhooks || []);
    } catch (e) { setError(errorMessage(e)); }
  }

  useEffect(() => { void load(); }, [workspaceSlug, canManage]);

  if (!canManage) {
    return <p className="mt-4 text-sm text-slate-500">Workspace owners and administrators can configure signed HTTPS outbound webhooks.</p>;
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(''); setNotice(''); setLatestSecret('');
    try {
      const data = await requestJson<{ webhook: Webhook; signingSecret: string }>(`/api/workspaces/${encodeURIComponent(workspaceSlug)}/webhooks`, {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), url: url.trim(), format, events }),
      });
      setLatestSecret(data.signingSecret);
      setName(''); setUrl('');
      setNotice('Webhook created. Save the HMAC signing secret shown below — it is displayed once.');
      await load();
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  async function testHook(id: string) {
    setBusy(true); setError(''); setNotice('');
    try {
      const data = await requestJson<{ delivery: { ok: boolean; statusCode: number; error?: string } }>(`/api/workspaces/${encodeURIComponent(workspaceSlug)}/webhooks/${encodeURIComponent(id)}/test`, { method: 'POST' });
      setNotice(data.delivery.ok ? `Test delivered (HTTP ${data.delivery.statusCode}).` : `Test failed: ${data.delivery.error || `HTTP ${data.delivery.statusCode}`}`);
      await load();
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  async function toggleHook(hook: Webhook) {
    setBusy(true); setError(''); setNotice('');
    try {
      await requestJson(`/api/workspaces/${encodeURIComponent(workspaceSlug)}/webhooks`, {
        method: 'PATCH',
        body: JSON.stringify({ id: hook.id, enabled: !hook.enabled }),
      });
      await load();
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  async function deleteHook(id: string) {
    setBusy(true); setError(''); setNotice('');
    try {
      await requestJson(`/api/workspaces/${encodeURIComponent(workspaceSlug)}/webhooks`, {
        method: 'DELETE',
        body: JSON.stringify({ id }),
      });
      setNotice('Webhook removed.');
      await load();
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  return (
    <div className="mt-6 space-y-6">
      <p className="text-sm text-slate-600">
        Deliver signed HTTPS webhooks (<code className="font-mono text-xs">X-Showreel-Signature: sha256=…</code>) in Standard JSON, Slack, Feishu/Lark, or HubSpot Contact format.
      </p>
      {error && <p role="alert" className="status-error">{error}</p>}
      {notice && <p role="status" className="status-success">{notice}</p>}
      {latestSecret && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          <p className="font-semibold">One-time HMAC signing secret</p>
          <input readOnly value={latestSecret} onFocus={(e) => e.target.select()} className="field mt-2 w-full font-mono text-xs" />
        </div>
      )}

      <form onSubmit={create} className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-5">
        <h3 className="font-semibold">Add outbound webhook</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="field-label">Name<input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="Sales Slack alerts" className="field mt-1 w-full" /></label>
          <label className="field-label">Payload format
            <select value={format} onChange={(e) => setFormat(e.target.value as typeof format)} className="field mt-1 w-full">
              <option value="json">Standard JSON (Zapier / Make / Custom)</option>
              <option value="slack">Slack Incoming Webhook</option>
              <option value="feishu">Feishu / Lark Bot Card</option>
              <option value="hubspot">HubSpot Contact JSON</option>
            </select>
          </label>
        </div>
        <label className="field-label block">HTTPS destination URL
          <input required type="url" maxLength={1000} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://hooks.example.com/showreel" className="field mt-1 w-full" />
        </label>
        <fieldset>
          <legend className="field-label mb-2">Subscribed events</legend>
          <div className="flex flex-wrap gap-4 text-xs">
            {ALL_EVENTS.map((ev) => (
              <label key={ev} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={events.includes(ev)}
                  onChange={(e) => setEvents((prev) => e.target.checked ? [...prev, ev] : prev.filter((x) => x !== ev))}
                />
                <span className="font-mono">{ev}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <button disabled={busy || !name.trim() || !url.trim() || !events.length} className="btn-primary !text-xs">
          {busy ? 'Saving…' : 'Create webhook'}
        </button>
      </form>

      <div className="divide-y divide-slate-200">
        {!hooks.length && <p className="empty-state">No outbound webhooks configured yet.</p>}
        {hooks.map((hook) => (
          <article key={hook.id} className="space-y-3 py-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-semibold">{hook.name} <span className="tag ml-2">{hook.format}</span> <span className="tag ml-1">{hook.enabled ? 'active' : 'paused'}</span></p>
                <p className="mt-1 break-all font-mono text-xs text-slate-500">{hook.url}</p>
                {hook.lastDeliveredAt && (
                  <p className="mt-1 text-xs text-slate-500">
                    Last delivery: {hook.lastStatus ? `HTTP ${hook.lastStatus}` : 'Error'} · {new Date(hook.lastDeliveredAt).toLocaleString()}
                    {hook.lastError ? ` — ${hook.lastError}` : ''}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => void testHook(hook.id)} className="btn-secondary !min-h-9 !text-xs">Send test</button>
                <button type="button" disabled={busy} onClick={() => void toggleHook(hook)} className="btn-quiet !text-xs">{hook.enabled ? 'Pause' : 'Enable'}</button>
                <button type="button" disabled={busy} onClick={() => void deleteHook(hook.id)} className="btn-quiet !text-xs !text-red-700">Delete</button>
              </div>
            </div>
            {!!hook.deliveries?.length && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px]">
                <p className="mb-2 font-mono text-[10px] uppercase tracking-wider text-slate-500">Recent deliveries</p>
                <ul className="space-y-1">
                  {hook.deliveries.slice(0, 5).map((d) => (
                    <li key={d.id} className="flex flex-wrap justify-between gap-2 font-mono">
                      <span>{d.eventType} · {d.ok ? `OK (${d.statusCode})` : `FAIL (${d.statusCode || d.error})`}</span>
                      <span className="text-slate-400">{new Date(d.createdAt).toLocaleString()}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
