'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { WorkspaceShell } from '@/components/workspace/WorkspaceShell';

type Member = { id: string; userId: string; user: { id: string; name?: string; email?: string } };
type Team = { id: string; slug: string; name: string; isPersonal?: boolean; visibility?: string; members?: Member[] };
type Asset = { id: string; teamId: string | null; name: string; status: string; updatedAt: string; shareId?: string };

export default function TeamLibraryPage({ params }: { params: Promise<{ workspaceSlug: string; teamSlug: string }> }) {
  const { workspaceSlug, teamSlug } = use(params);
  const [workspace, setWorkspace] = useState<{ teams: Team[]; members: Member[]; flows: Asset[]; promptVideos: Asset[]; role: string } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [addUserId, setAddUserId] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    setError('');
    try {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(workspaceSlug)}`);
      const data = await response.json();
      if (!response.ok || !data.workspace) throw new Error(data.error || 'Unable to load this team.');
      setWorkspace(data.workspace);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load the team library.');
    }
  }

  useEffect(() => { void load(); }, [workspaceSlug, teamSlug]);

  const team = workspace?.teams.find((item) => item.slug === teamSlug);
  const flows = (workspace?.flows || []).filter((flow) => flow.teamId === team?.id && flow.status !== 'DELETED' && flow.status !== 'ARCHIVED' && flow.name.toLowerCase().includes(query.toLowerCase()));
  const videos = (workspace?.promptVideos || []).filter((v) => v.teamId === team?.id && v.status !== 'DELETED' && v.status !== 'ARCHIVED' && v.name.toLowerCase().includes(query.toLowerCase()));
  const editable = workspace?.role !== 'VIEWER';
  const isAdmin = workspace?.role === 'OWNER' || workspace?.role === 'ADMIN';
  const teamMemberIds = new Set((team?.members || []).map((m) => m.user.id));
  const addableMembers = (workspace?.members || []).filter((m) => !teamMemberIds.has(m.user.id));

  async function addMember(e: React.FormEvent) {
    e.preventDefault();
    if (!addUserId) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await fetch(`/api/workspaces/${encodeURIComponent(workspaceSlug)}/teams/${encodeURIComponent(teamSlug)}/members`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: addUserId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to add team member.');
      setAddUserId(''); setNotice('Member added to team.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to add team member.'); }
    finally { setBusy(false); }
  }

  async function removeMember(userId: string) {
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await fetch(`/api/workspaces/${encodeURIComponent(workspaceSlug)}/teams/${encodeURIComponent(teamSlug)}/members`, {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to remove team member.');
      setNotice('Member removed from team.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to remove team member.'); }
    finally { setBusy(false); }
  }

  async function toggleVisibility(nextVisibility: 'WORKSPACE' | 'TEAM_ONLY') {
    if (!team) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await fetch(`/api/workspaces/${encodeURIComponent(workspaceSlug)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updateTeamVisibility: { teamId: team.id, visibility: nextVisibility } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to update team visibility.');
      setNotice(nextVisibility === 'TEAM_ONLY' ? 'Team is now private to team members and workspace admins.' : 'Team is now visible across the workspace.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to update visibility.'); }
    finally { setBusy(false); }
  }

  return (
    <WorkspaceShell workspaceSlug={workspaceSlug}>
      <main className="page-wrap">
        <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">02 / Team library {team?.visibility === 'TEAM_ONLY' ? '· Private (Team-only)' : ''}</p>
            <h1 className="page-title mt-3">{team?.name || 'Team library'}</h1>
            <p className="page-intro mt-4">Interactive walkthroughs and launch videos assigned to this team.</p>
          </div>
          {isAdmin && team && !team.isPersonal && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void toggleVisibility(team.visibility === 'TEAM_ONLY' ? 'WORKSPACE' : 'TEAM_ONLY')}
              className="btn-secondary !text-xs"
            >
              {team.visibility === 'TEAM_ONLY' ? 'Switch to Workspace-wide' : 'Restrict to Team-only'}
            </button>
          )}
        </header>
        {error && <p role="alert" className="status-error mb-4">{error}</p>}
        {notice && <p role="status" className="status-success mb-4">{notice}</p>}
        {!workspace ? !error && <p role="status">Loading team library…</p> : !team ? (
          <section className="empty-state"><h2 className="text-xl font-semibold">This team was not found.</h2><p className="mt-3 text-sm">The team may have been removed, or this address may be incorrect.</p><Link href={`/workspaces/${workspaceSlug}`} className="btn-primary mt-5">Back to workspace</Link></section>
        ) : (
          <>
            <section className="panel">
              <div className="mb-6 flex flex-wrap items-end justify-between gap-5">
                <h2 className="panel-heading">Team projects · {flows.length + videos.length}</h2>
                <label htmlFor="team-search" className="field-label">Search projects<input id="team-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} className="field mt-2 w-full" /></label>
              </div>
              {!flows.length && !videos.length ? (
                <div className="empty-state">
                  <h3 className="font-semibold">{query ? 'No matching projects.' : 'A clear space for your team’s work.'}</h3>
                  <p className="mt-2 text-sm">New demos and videos assigned to {team.name} appear here automatically.</p>
                  <Link href={`/workspaces/${workspaceSlug}#create`} className="btn-secondary mt-5">Create project →</Link>
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {flows.map((flow) => (
                    <article className="flex flex-wrap items-center justify-between gap-4 py-5" key={`flow-${flow.id}`}>
                      <div><p className="eyebrow">Demo / {flow.status}</p><h3 className="mt-2 text-xl font-semibold">{flow.name}</h3><p className="mt-2 text-sm text-slate-500">Updated {new Date(flow.updatedAt).toLocaleDateString()}</p></div>
                      <div className="flex gap-2">{editable && <Link className="btn-secondary" href={`/flows/${flow.id}/edit`}>Open editor ↗</Link>}{flow.status === 'PUBLISHED' && flow.shareId && <Link className="btn-quiet" href={`/share/${flow.shareId}`}>View published</Link>}</div>
                    </article>
                  ))}
                  {videos.map((v) => (
                    <article className="flex flex-wrap items-center justify-between gap-4 py-5" key={`video-${v.id}`}>
                      <div><p className="eyebrow">Launch video / {v.status}</p><h3 className="mt-2 text-xl font-semibold">{v.name}</h3><p className="mt-2 text-sm text-slate-500">Updated {new Date(v.updatedAt).toLocaleDateString()}</p></div>
                      <div className="flex gap-2">{editable && <Link className="btn-secondary" href={`/prompt-videos/custom/${v.id}/edit`}>Open editor ↗</Link>}{v.status === 'PUBLISHED' && v.shareId && <Link className="btn-quiet" href={`/share/videos/${v.shareId}`}>View published</Link>}</div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="panel mt-6">
              <h2 className="panel-heading">Team members · {team.members?.length || 0}</h2>
              {isAdmin && addableMembers.length > 0 && (
                <form onSubmit={addMember} className="mt-4 flex flex-wrap items-end gap-3 border-b border-slate-200 pb-5">
                  <label className="min-w-56 flex-1"><span className="field-label">Add workspace member</span>
                    <select className="field mt-1" value={addUserId} onChange={(e) => setAddUserId(e.target.value)} disabled={busy}>
                      <option value="">Choose a member</option>
                      {addableMembers.map((m) => <option key={m.user.id} value={m.user.id}>{m.user.name || m.user.email}</option>)}
                    </select>
                  </label>
                  <button disabled={busy || !addUserId} className="btn-primary !min-h-10 !text-xs">Add to team</button>
                </form>
              )}
              {!team.members?.length ? <p className="mt-4 text-sm text-slate-500">No team members are recorded.</p> : (
                <ul className="mt-4 divide-y divide-slate-200">
                  {team.members.map((member) => (
                    <li key={member.id} className="flex items-center justify-between py-3 text-sm">
                      <span>{member.user.name || member.user.email || 'Member'}</span>
                      {isAdmin && <button disabled={busy} onClick={() => void removeMember(member.user.id)} className="text-xs text-red-700 hover:underline">Remove</button>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </WorkspaceShell>
  );
}
