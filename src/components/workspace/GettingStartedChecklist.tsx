'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Circle, Compass, ChevronRight, X } from 'lucide-react';
import type { WorkspaceData } from '@/types/product';

export function GettingStartedChecklist({
  workspaceSlug,
  workspace,
}: {
  workspaceSlug: string;
  workspace: WorkspaceData;
}) {
  const storageKey = `showreel-onboarding-dismissed:${workspaceSlug}`;
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(storageKey) === '1');
    } catch { /* ignore */ }
  }, [storageKey]);

  const totalAssets =
    workspace.flows.length +
    workspace.promptVideos.length +
    workspace.visualProjects.length +
    workspace.collections.length;
  const publishedCount = [
    ...workspace.flows,
    ...workspace.promptVideos,
    ...workspace.collections,
  ].filter((a) => a.status === 'PUBLISHED').length;

  const steps = [
    {
      id: 'brand',
      done: workspace.brandKits.length > 0,
      title: 'Extract a Brand Kit or add Brand Knowledge',
      description: 'Pull real colors and typography from your website so demos, videos, and AI copy stay on-brand.',
      href: `/workspaces/${workspaceSlug}/settings/brand-kits`,
      cta: 'Set up brand',
    },
    {
      id: 'create',
      done: totalAssets > 0,
      title: 'Create your first Interactive Demo, Video, or Visual',
      description: 'Capture a public URL, paste screenshots with Ctrl+V, or record authenticated apps with the Chrome extension.',
      href: `/workspaces/${workspaceSlug}#create`,
      cta: 'Create project',
    },
    {
      id: 'extension',
      done: workspace.flows.length > 0 && workspace.brandKits.length > 0,
      title: 'Configure Chrome Recorder or Brand Knowledge',
      description: 'Install the unpacked MV3 recorder extension or add product facts in Brand Knowledge for grounded AI writing.',
      href: `/workspaces/${workspaceSlug}/memory`,
      cta: 'Open knowledge',
    },
    {
      id: 'publish',
      done: publishedCount > 0,
      title: 'Publish & share your first interactive story',
      description: 'Review in Preview mode, publish a live snapshot, and copy a clean iframe embed or QR code.',
      href: workspace.flows[0]
        ? `/flows/${workspace.flows[0].id}/edit`
        : `/workspaces/${workspaceSlug}#create`,
      cta: workspace.flows[0] ? 'Open draft' : 'Start demo',
    },
  ];

  const completed = steps.filter((s) => s.done).length;
  const allDone = completed === steps.length;

  function toggleDismiss(next: boolean) {
    setDismissed(next);
    try {
      if (next) localStorage.setItem(storageKey, '1');
      else localStorage.removeItem(storageKey);
    } catch { /* ignore */ }
  }

  if (dismissed) {
    return (
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => toggleDismiss(false)}
          className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-[#fdfcf7] px-3 py-1 text-[11px] text-slate-600 hover:border-slate-500 hover:text-slate-900"
        >
          <Compass size={12} /> Show setup guide ({completed}/{steps.length})
        </button>
      </div>
    );
  }

  return (
    <section aria-label="Getting started guide" className="rounded-2xl border border-slate-300 bg-[#fdfcf7] p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow flex items-center gap-1.5"><Compass size={12} /> Quick start guide · {completed}/{steps.length} complete</p>
          <h2 className="mt-1.5 text-base font-semibold tracking-tight text-slate-900">
            {allDone ? 'Your studio is up and running.' : 'Get your first interactive story live in minutes.'}
          </h2>
        </div>
        <button
          type="button"
          onClick={() => toggleDismiss(true)}
          aria-label="Hide setup guide"
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        >
          Hide <X size={13} />
        </button>
      </div>
      <div className="mt-3 h-1 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full bg-[#b95030] transition-all duration-300" style={{ width: `${(completed / steps.length) * 100}%` }} />
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((step) => (
          <Link
            key={step.id}
            href={step.href}
            className={`group flex flex-col justify-between rounded-xl border p-3.5 transition ${
              step.done
                ? 'border-emerald-200 bg-emerald-50/40 text-slate-600'
                : 'border-slate-200 bg-white hover:border-slate-400'
            }`}
          >
            <div>
              <div className="flex items-start gap-2">
                {step.done ? (
                  <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-700" />
                ) : (
                  <Circle size={16} className="mt-0.5 shrink-0 text-slate-300 group-hover:text-[#b95030]" />
                )}
                <h3 className={`text-xs font-semibold leading-snug ${step.done ? 'line-through opacity-75' : 'text-slate-900'}`}>
                  {step.title}
                </h3>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">{step.description}</p>
            </div>
            <span className="mt-3 inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600">
              {step.done ? 'Completed' : step.cta} <ChevronRight size={12} />
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
