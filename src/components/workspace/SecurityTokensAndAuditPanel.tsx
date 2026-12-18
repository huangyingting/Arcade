'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { requestJson, errorMessage } from '@/lib/client';

type CaptureTokenRow = {
  id: string; name: string; tokenPrefix: string; lastUsedAt: string | null; revokedAt: string | null;
  expiresAt: string | null; createdAt: string; user?: { name: string | null; email: string | null };
};
type AuditRow = {
  id: string; actorEmail: string | null; action: string; targetType: string; targetId: string | null;
  metadataJson: string; createdAt: string;
};

export function SecurityTokensAndAuditPanel({ workspaceSlug, canManage }: { workspaceSlug: string; canManage: boolean }) {
  const [tokens, setTokens] = useState<CaptureTokenRow[]>([]);
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [tokenName, setTokenName] = useState('');
  const [rawToken, setRawToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    if (!canManage) return;
    setError('');
    try {
      const [tk, au] = await Promise.all([
        requestJson<{ tokens: CaptureTokenRow[] }>(`/api/capture-tokens?workspaceSlug=${encodeURIComponent(workspaceSlug)}`),
        requestJson<{ logs: AuditRow[] }>(`/api/workspaces/${encodeURIComponent(workspaceSlug)}/audit-logs`),
      ]);
      setTokens(tk.tokens || []);
      setLogs(au.logs || []);
    } catch (e) { setError(errorMessage(e)); }
  }

  useEffect(() => { void load(); }, [workspaceSlug, canManage]);

  async function createToken(e: React.FormEvent) {
    e.preventDefault();
    if (!tokenName.trim()) return;
    setBusy(true); setError(''); setNotice(''); setRawToken('');
    try {
      const data = await requestJson<{ rawToken: string }>('/api/capture-tokens', {
        method: 'POST',
        body: JSON.stringify({ workspaceSlug, name: tokenName.trim(), expiresInDays: 90 }),
      });
      setRawToken(data.rawToken);
      setTokenName('');
      setNotice('Capture token issued. Paste it into the Showreel Chrome Recorder Extension.');
      await load();
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  async function revokeToken(tokenId: string) {
    setBusy(true); setError(''); setNotice('');
    try {
      await requestJson('/api/capture-tokens', { method: 'DELETE', body: JSON.stringify({ workspaceSlug, tokenId }) });
      setNotice('Capture token revoked.');
      await load();
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  return (
    <div className="mt-6 space-y-8">
      {error && <p role="alert" className="status-error">{error}</p>}
      {notice && <p role="status" className="status-success">{notice}</p>}

      <section className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold">Chrome Recorder Extension — Capture Tokens</h3>
            <p className="mt-1 text-xs text-slate-600">Scoped, revocable Bearer tokens allow the Showreel MV3 extension to upload authenticated browser walkthroughs into this workspace.</p>
          </div>
          <Link href="/download" className="btn-secondary !min-h-9 !text-xs">Extension setup ↗</Link>
        </div>

        <form onSubmit={createToken} className="flex flex-wrap items-end gap-3">
          <label className="field-label min-w-56 flex-1">Token label
            <input required maxLength={100} value={tokenName} onChange={(e) => setTokenName(e.target.value)} placeholder="Chrome recorder · Product laptop" className="field mt-1 w-full" disabled={busy} />
          </label>
          <button disabled={busy || !tokenName.trim()} className="btn-primary !min-h-10 !text-xs">{busy ? 'Issuing…' : 'Issue capture token'}</button>
        </form>

        {rawToken && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
            <p className="font-semibold">Copy your one-time capture token (shown only once):</p>
            <input readOnly value={rawToken} onFocus={(e) => e.target.select()} className="field mt-2 w-full font-mono text-xs" />
          </div>
        )}

        {canManage && (
          <div className="divide-y divide-slate-200 pt-2">
            {!tokens.length && <p className="text-xs text-slate-500">No capture tokens issued yet.</p>}
            {tokens.map((tk) => (
              <div key={tk.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                <div>
                  <p className="font-medium">{tk.name} <span className="ml-2 font-mono text-[10px] text-slate-500">{tk.tokenPrefix}…</span></p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {tk.revokedAt ? `Revoked ${new Date(tk.revokedAt).toLocaleDateString()}` : `Expires ${tk.expiresAt ? new Date(tk.expiresAt).toLocaleDateString() : 'Never'}`}
                    {tk.lastUsedAt ? ` · Last used ${new Date(tk.lastUsedAt).toLocaleString()}` : ' · Never used'}
                  </p>
                </div>
                {!tk.revokedAt && <button type="button" disabled={busy} onClick={() => void revokeToken(tk.id)} className="text-xs text-red-700 hover:underline">Revoke</button>}
              </div>
            ))}
          </div>
        )}
      </section>

      {canManage && (
        <section className="space-y-4">
          <h3 className="font-semibold">Workspace Audit Log ({logs.length})</h3>
          {!logs.length ? <p className="text-sm text-slate-500">No recorded audit events yet.</p> : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="data-table w-full text-left text-xs">
                <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th></tr></thead>
                <tbody>
                  {logs.slice(0, 60).map((log) => (
                    <tr key={log.id}>
                      <td className="whitespace-nowrap font-mono">{new Date(log.createdAt).toLocaleString()}</td>
                      <td>{log.actorEmail || 'System'}</td>
                      <td className="font-mono">{log.action}</td>
                      <td>{log.targetType}{log.targetId ? ` · ${log.targetId.slice(0, 12)}` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
