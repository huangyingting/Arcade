import Link from 'next/link';
import { MarketingHeader, MarketingFooter } from '@/components/marketing/MarketingChrome';

export default function DownloadPage() {
  return (
    <>
      <MarketingHeader />
      <main className="page-wrap">
        <section className="grid gap-10 border-b border-slate-200 pb-12 pt-8 lg:grid-cols-[1.3fr_1fr]">
          <div>
            <p className="eyebrow">01 / Authenticated browser capture</p>
            <h1 className="page-title mt-6">Record real apps.<br />Straight into the studio.</h1>
          </div>
          <div className="self-end">
            <p className="page-intro">Capture logged-in web dashboards and multi-click journeys with the open-source Manifest V3 Chrome extension in <code className="font-mono text-xs">extensions/chrome-recorder/</code>.</p>
            <Link href="/workspaces" className="btn-primary mt-8">Open your workspace ↗</Link>
          </div>
        </section>

        <section className="grid gap-8 py-12 md:grid-cols-3">
          {[
            ['Issue a capture token', 'Open Workspace Settings → Security and create a scoped, revocable Capture Token (shr_cap_...).'],
            ['Load the MV3 extension', 'Open chrome://extensions, enable Developer mode, click Load unpacked, and select extensions/chrome-recorder/ (or run npm run extension:build).'],
            ['Record & upload', 'Enter your Showreel server URL and token in the popup, click through your app, and upload real PNG frames with click-positioned hotspots.'],
          ].map(([title, body], index) => (
            <article key={title} className="border-t border-slate-300 pt-6">
              <p className="eyebrow">0{index + 1} / Capture workflow</p>
              <h2 className="mt-5 text-xl font-semibold">{title}</h2>
              <p className="mt-4 text-sm leading-7 text-slate-500">{body}</p>
            </article>
          ))}
        </section>

        <aside className="panel mb-12">
          <h2 className="panel-heading">Security &amp; distribution notes</h2>
          <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-500">
            The extension authenticates with revocable per-workspace Bearer tokens rather than browser session cookies. Captured screenshots land as private workspace drafts so you can apply PII Blur Masks before publishing. Chrome Web Store distribution is not published; load directly from repository source or your internal enterprise extension policy.
          </p>
          <Link href="/product/interactive-demos" className="btn-secondary mt-6">Explore walkthrough editing →</Link>
        </aside>
      </main>
      <MarketingFooter />
    </>
  );
}
