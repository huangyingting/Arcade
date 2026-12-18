'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

export default function RegisterPage() {
  const router = useRouter();
  const [setupRequired, setSetupRequired] = useState(false);
  const [domainSignup, setDomainSignup] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void fetch('/api/setup').then((r) => r.json()).then((d) => {
      if (!active) return;
      if (d?.setupRequired) setSetupRequired(true);
      if (d?.domainSignupEnabled) setDomainSignup(true);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), email: email.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Registration could not be completed.');
      router.replace(data.redirectUrl || '/workspaces/create');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-layout">
      <section className="auth-story [&_.page-title]:text-white [&_.page-intro]:text-slate-300 [&_.eyebrow]:text-orange-300">
        <Link href="/" className="text-2xl font-bold">Showreel.</Link>
        <div className="py-16">
          <p className="eyebrow">01 / Account access</p>
          <h1 className="page-title mt-5">Good work starts<br />with intention.</h1>
          <p className="page-intro mt-6">A considered space for the people building your product story.</p>
        </div>
      </section>
      <section className="auth-card">
        {setupRequired ? (
          <>
            <p className="eyebrow">Initial setup</p>
            <h2 className="mt-3 text-3xl font-semibold">Set up your installation</h2>
            <p className="mt-5 text-slate-600">No administrator exists yet. Complete the first-run setup wizard to claim this self-hosted instance.</p>
            <Link href="/setup" className="btn-primary mt-8">Launch setup wizard →</Link>
          </>
        ) : domainSignup ? (
          <>
            <p className="eyebrow">Organization sign-up</p>
            <h2 className="mt-3 text-3xl font-semibold">Create your account</h2>
            <p className="mt-4 text-sm text-slate-500">Use an approved company email domain configured by your deployment operator, or open an invitation link.</p>
            {error && <p role="alert" className="status-error mt-4">{error}</p>}
            <form onSubmit={submit} className="mt-6 space-y-4">
              <label htmlFor="reg-name" className="field-label block">Full name<input id="reg-name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className="field mt-1.5 w-full" /></label>
              <label htmlFor="reg-email" className="field-label block">Work email<input id="reg-email" type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} className="field mt-1.5 w-full" /></label>
              <label htmlFor="reg-pw" className="field-label block">Password · at least 12 characters<input id="reg-pw" type="password" required minLength={12} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} className="field mt-1.5 w-full" /></label>
              <label htmlFor="reg-confirm" className="field-label block">Confirm password<input id="reg-confirm" type="password" required minLength={12} maxLength={128} value={confirm} onChange={(e) => setConfirm(e.target.value)} className="field mt-1.5 w-full" /></label>
              <button disabled={busy} className="btn-primary w-full">{busy ? 'Creating account…' : 'Create account →'}</button>
            </form>
            <Link href="/auth" className="btn-quiet mt-4">Already have an account? Sign in</Link>
          </>
        ) : (
          <>
            <p className="eyebrow">Invitation-only</p>
            <h2 className="mt-3 text-3xl font-semibold">Join your team</h2>
            <p className="mt-5 text-slate-600">To create an account, open the one-time invitation link supplied by your platform administrator.</p>
            <p className="mt-4 text-sm text-slate-500">If your invitation has expired or was already used, ask the sender for a new link.</p>
            <Link href="/auth" className="btn-primary mt-8">Already have an account? Sign in →</Link>
            <Link href="/" className="btn-quiet mt-3">Back to Showreel</Link>
          </>
        )}
      </section>
    </main>
  );
}
