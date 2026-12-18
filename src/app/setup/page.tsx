'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, Circle, ShieldCheck, ArrowRight, ArrowLeft } from 'lucide-react';
import { UI_LANGUAGES, useI18n, type SupportedUiLang } from '@/lib/i18n';

type SetupState = {
  setupRequired: boolean;
  tokenRequired: boolean;
  readiness: {
    database: boolean;
    storage: string;
    ai: boolean;
    aiProvider?: string | null;
    speech: boolean;
    speechProvider?: string | null;
    stt?: boolean;
    googleOAuth: boolean;
    email: boolean;
  };
};

export default function SetupWizardPage() {
  const router = useRouter();
  const { lang, setLang } = useI18n();
  const [state, setState] = useState<SetupState | null>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch('/api/setup');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Unable to check setup status.');
        if (!active) return;
        if (!data.setupRequired) {
          router.replace('/auth');
          return;
        }
        setState(data);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to check setup status.');
      }
    })();
    return () => { active = false; };
  }, [router]);

  function nextFromStep1(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 12) { setError('Password must be at least 12 characters.'); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    if (state?.tokenRequired && !setupToken.trim()) { setError('Enter the Setup Token from your server environment or startup logs.'); return; }
    setStep(2);
  }

  async function finishSetup() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          password,
          workspaceName: workspaceName.trim() || undefined,
          setupToken: setupToken.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Initial setup could not be completed.');
      router.replace(data.redirectUrl || '/workspaces');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-layout">
      <section className="auth-story [&_.page-title]:text-white [&_.page-intro]:text-slate-300 [&_.eyebrow]:text-orange-300">
        <Link href="/" className="text-2xl font-bold tracking-tight">Showreel<span className="text-orange-600">.</span></Link>
        <div className="my-auto py-16">
          <p className="eyebrow">00 / Self-hosted initialization</p>
          <h1 className="page-title mt-5">Claim your studio.<br />Own every frame.</h1>
          <p className="page-intro mt-6">This first-run wizard runs once on an empty database, creates the root platform administrator, and permanently locks itself afterwards.</p>
          <ol className="mt-10 space-y-3 font-mono text-xs text-slate-300">
            <li className={step === 1 ? 'text-orange-200' : 'opacity-60'}>01 / Root administrator account</li>
            <li className={step === 2 ? 'text-orange-200' : 'opacity-60'}>02 / First workspace &amp; language</li>
            <li className={step === 3 ? 'text-orange-200' : 'opacity-60'}>03 / Environment readiness</li>
          </ol>
        </div>
        <p className="text-xs text-slate-500">CLI alternative: <code className="font-mono">npm run bootstrap:admin</code></p>
      </section>

      <section className="auth-card">
        <p className="eyebrow">Step 0{step} / 03</p>
        <h2 className="mt-3 text-3xl font-semibold tracking-tight">
          {step === 1 ? 'Create root administrator' : step === 2 ? 'Configure your workspace' : 'Verify deployment readiness'}
        </h2>
        {error && <p role="alert" className="status-error mt-5">{error}</p>}
        {!state ? !error && <p role="status" className="mt-6 text-sm text-slate-500">Checking installation status…</p> : (
          <>
            {step === 1 && (
              <form onSubmit={nextFromStep1} className="mt-6 space-y-4">
                {state.tokenRequired && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
                    <p className="flex items-center gap-2 font-semibold"><ShieldCheck size={14} /> Public host protection active</p>
                    <p className="mt-1 leading-relaxed">Enter <code className="font-mono">SHOWREEL_SETUP_TOKEN</code> (or the one-time token printed to your server startup logs) to prevent unauthorized first-run hijack.</p>
                    <input
                      aria-label="Setup token"
                      type="password"
                      required
                      value={setupToken}
                      onChange={(e) => setSetupToken(e.target.value)}
                      placeholder="Paste server setup token"
                      className="field mt-3 w-full font-mono text-xs"
                    />
                  </div>
                )}
                <label className="field-label block" htmlFor="setup-name">Full name
                  <input id="setup-name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="Studio owner" className="field mt-1.5 w-full" />
                </label>
                <label className="field-label block" htmlFor="setup-email">Administrator email
                  <input id="setup-email" type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="owner@your-company.com" className="field mt-1.5 w-full" />
                </label>
                <label className="field-label block" htmlFor="setup-pw">Password · at least 12 characters
                  <input id="setup-pw" type="password" required minLength={12} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} className="field mt-1.5 w-full" />
                </label>
                <label className="field-label block" htmlFor="setup-confirm">Confirm password
                  <input id="setup-confirm" type="password" required minLength={12} maxLength={128} value={confirm} onChange={(e) => setConfirm(e.target.value)} className="field mt-1.5 w-full" />
                </label>
                <button className="btn-primary mt-2 w-full">Continue <ArrowRight size={15} /></button>
              </form>
            )}

            {step === 2 && (
              <div className="mt-6 space-y-5">
                <label className="field-label block" htmlFor="setup-ws">First workspace name
                  <input id="setup-ws" maxLength={100} value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} placeholder="Product Studio" className="field mt-1.5 w-full" />
                </label>
                <label className="field-label block" htmlFor="setup-lang">Preferred studio language
                  <select id="setup-lang" value={lang} onChange={(e) => setLang(e.target.value as SupportedUiLang)} className="field mt-1.5 w-full">
                    {UI_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.nativeName}</option>)}
                  </select>
                </label>
                <p className="text-xs leading-relaxed text-slate-500">You will become both the root Platform Administrator (can invite users and manage platform accounts) and the OWNER of this first workspace.</p>
                <div className="flex gap-3 pt-2">
                  <button type="button" onClick={() => setStep(1)} className="btn-secondary"><ArrowLeft size={14} /> Back</button>
                  <button type="button" onClick={() => setStep(3)} className="btn-primary flex-1">Review readiness <ArrowRight size={15} /></button>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="mt-6 space-y-5">
                <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs">
                  {[
                    ['Database connection', true, 'Connected'],
                    ['Private media storage', true, state.readiness.storage === 's3' ? 'S3-compatible object storage' : 'Local private disk'],
                    ['LLM & Vision AI (storyboards, refine, PII scan)', state.readiness.ai, state.readiness.ai ? `Configured (${state.readiness.aiProvider || 'active'})` : 'Optional · not configured'],
                    ['Neural Speech TTS (voiceover)', state.readiness.speech, state.readiness.speech ? `Configured (${state.readiness.speechProvider || 'active'})` : 'Optional · not configured'],
                    ['Whisper Speech-to-Text (video split)', Boolean(state.readiness.stt), state.readiness.stt ? 'Configured' : 'Optional · not configured'],
                    ['Google OAuth sign-in', state.readiness.googleOAuth, state.readiness.googleOAuth ? 'Configured' : 'Optional · not configured'],
                    ['Outbound email delivery', state.readiness.email, state.readiness.email ? 'Configured' : 'Manual invitation links'],
                  ].map(([label, ok, detail]) => (
                    <li key={String(label)} className="flex items-center justify-between gap-3 py-3">
                      <span className="flex items-center gap-2 font-medium text-slate-800">
                        {ok ? <CheckCircle2 size={14} className="text-emerald-700" /> : <Circle size={14} className="text-slate-400" />}
                        {label}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">{detail}</span>
                    </li>
                  ))}
                </ul>
                <div className="flex gap-3">
                  <button type="button" disabled={busy} onClick={() => setStep(2)} className="btn-secondary"><ArrowLeft size={14} /> Back</button>
                  <button type="button" disabled={busy} onClick={() => void finishSetup()} className="btn-primary flex-1">
                    {busy ? 'Initializing studio…' : 'Complete setup & enter studio →'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </main>
  );
}
