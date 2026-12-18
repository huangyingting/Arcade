'use client';

import { useState } from 'react';
import { Lock } from 'lucide-react';

export type ShareSettingsSummary = {
  passwordProtected: boolean;
  allowedDomains: string[];
  expiresAt: string | null;
  noindex: boolean;
  allowEmbed: boolean;
};

export function ShareAccessPanel({
  summary,
  disabled,
  onSave,
}: {
  summary?: ShareSettingsSummary;
  disabled?: boolean;
  onSave: (patch: Record<string, unknown>) => Promise<void>;
}) {
  const [password, setPassword] = useState('');
  const [domains, setDomains] = useState((summary?.allowedDomains || []).join(', '));
  const [expiresAt, setExpiresAt] = useState(summary?.expiresAt ? summary.expiresAt.slice(0, 16) : '');
  const [noindex, setNoindex] = useState(Boolean(summary?.noindex));
  const [allowEmbed, setAllowEmbed] = useState(summary?.allowEmbed !== false);

  return (
    <div className="space-y-3 border-t border-slate-700 pt-5">
      <h3 className="studio-label flex items-center gap-2"><Lock size={12} /> Access controls</h3>
      <label className="block">
        <span className="field-label">{summary?.passwordProtected ? 'Replace password (currently set)' : 'Require password (optional)'}</span>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="4–128 characters" className="field !text-xs" disabled={disabled} />
      </label>
      {summary?.passwordProtected && (
        <button type="button" disabled={disabled} onClick={() => void onSave({ clearPassword: true })} className="text-[10px] text-red-300 underline">
          Remove password protection
        </button>
      )}
      <label className="block">
        <span className="field-label">Restrict to email domains (optional)</span>
        <input value={domains} onChange={(e) => setDomains(e.target.value)} placeholder="acme.com, partner.org" className="field !text-xs" disabled={disabled} />
      </label>
      <label className="block">
        <span className="field-label">Link expiry (optional)</span>
        <input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} className="field !text-xs" disabled={disabled} />
      </label>
      <label className="flex items-center justify-between text-xs text-slate-300">
        <span>Hide from search engines (noindex)</span>
        <input type="checkbox" checked={noindex} onChange={(e) => setNoindex(e.target.checked)} disabled={disabled} />
      </label>
      <label className="flex items-center justify-between text-xs text-slate-300">
        <span>Allow iframe embedding</span>
        <input type="checkbox" checked={allowEmbed} onChange={(e) => setAllowEmbed(e.target.checked)} disabled={disabled} />
      </label>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          const parsedDomains = domains.split(',').map((d) => d.trim()).filter(Boolean);
          void onSave({
            ...(password.trim() ? { password: password.trim() } : {}),
            allowedDomains: parsedDomains,
            expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
            noindex,
            allowEmbed,
          }).then(() => setPassword(''));
        }}
        className="btn-secondary w-full !text-xs"
      >
        Save access controls
      </button>
    </div>
  );
}
