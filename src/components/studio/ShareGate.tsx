'use client';

import { useState } from 'react';
import { Lock } from 'lucide-react';
import { requestJson, errorMessage } from '@/lib/client';

export function ShareGate({
  assetType,
  shareId,
  name,
  reason,
  allowedDomains,
  onUnlocked,
}: {
  assetType: 'FLOW' | 'VIDEO' | 'COLLECTION';
  shareId: string;
  name: string;
  reason?: string;
  allowedDomains?: string[];
  onUnlocked: () => void;
}) {
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const needsPassword = reason === 'password_required';
  const needsEmail = Boolean(allowedDomains?.length);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await requestJson('/api/public/access', {
        method: 'POST',
        body: JSON.stringify({
          assetType,
          shareId,
          ...(needsPassword ? { password } : {}),
          ...(needsEmail ? { email } : {}),
        }),
      });
      onUnlocked();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main id="main-content" className="grid min-h-screen place-items-center bg-[#efeee6] px-6 py-12">
      <form onSubmit={submit} className="panel w-full max-w-md space-y-5">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-slate-900 text-[#eef4df]"><Lock size={16} /></span>
          <div>
            <p className="eyebrow">Protected shared story</p>
            <h1 className="text-lg font-semibold tracking-tight">{name}</h1>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-slate-500">
          {needsPassword && needsEmail
            ? `Enter the access password and your approved work email (${allowedDomains!.join(', ')}) to view this story.`
            : needsPassword
              ? 'This shared story requires an access password.'
              : `Access is restricted to approved email domains (${allowedDomains?.join(', ')}).`}
        </p>
        {needsPassword && (
          <label className="block">
            <span className="field-label">Access password</span>
            <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="field" autoFocus />
          </label>
        )}
        {needsEmail && (
          <label className="block">
            <span className="field-label">Work email</span>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={`you@${allowedDomains?.[0] || 'company.com'}`} className="field" />
          </label>
        )}
        {error && <p role="alert" className="status-error">{error}</p>}
        <button disabled={busy} className="btn-primary w-full">{busy ? 'Verifying…' : 'Unlock & continue'}</button>
      </form>
    </main>
  );
}
