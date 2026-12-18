'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

type PlatformUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  disabledAt: string | null;
  createdAt: string;
  _count: { memberships: number; sessions: number; captureTokens: number };
};

export default function AdminUsersPage() {
  const [allowed, setAllowed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [currentUserId, setCurrentUserId] = useState('');
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const [query, setQuery] = useState('');
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function loadUsers() {
    const res = await fetch('/api/admin/users');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Unable to load platform users.');
    setCurrentUserId(data.currentUserId || '');
    setUsers(data.users || []);
  }

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch('/api/me');
        const data = await res.json();
        if (!res.ok || data.user?.role !== 'Admin') throw new Error('Only platform administrators can manage platform accounts.');
        if (!active) return;
        setAllowed(true);
        await loadUsers();
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load accounts.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  async function updateUser(userId: string, patch: { role?: 'Admin' | 'Creator'; disabled?: boolean }) {
    setPendingId(userId);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, ...patch }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to update account.');
      setUsers((prev) => prev.map((u) => (u.id === userId ? data.user : u)));
      setNotice(
        patch.disabled === true
          ? 'Account suspended. All active sessions and capture tokens have been revoked.'
          : patch.disabled === false
            ? 'Account reactivated.'
            : `Updated platform role to ${patch.role}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update account.');
    } finally {
      setPendingId(null);
    }
  }

  const visible = users.filter((u) => `${u.name} ${u.email} ${u.role}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <main className="page-wrap">
      <header className="mb-10 flex flex-wrap items-end justify-between gap-5">
        <div>
          <Link href="/" className="text-2xl font-bold tracking-tight">Showreel.</Link>
          <p className="eyebrow mt-10">00 / Platform administration</p>
          <h1 className="page-title mt-3">Platform accounts.</h1>
          <p className="page-intro mt-4">Promote backup platform administrators or suspend departed accounts to immediately revoke sessions and capture tokens.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link href="/admin/invitations" className="btn-secondary">Invitations</Link>
          <Link href="/workspaces" className="btn-secondary">Back to workspaces</Link>
        </div>
      </header>

      {error && <p role="alert" className="status-error mb-5">{error}</p>}
      {notice && <p role="status" className="status-success mb-5">{notice}</p>}

      {loading ? <p role="status">Checking platform access…</p> : !allowed ? (
        <section className="panel">
          <h2 className="panel-heading">Administrator access required</h2>
          <Link href="/auth" className="btn-primary mt-6">Sign in</Link>
        </section>
      ) : (
        <section className="panel">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <h2 className="panel-heading">{users.length} registered {users.length === 1 ? 'account' : 'accounts'}</h2>
            <input
              type="search"
              aria-label="Filter accounts"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or email…"
              className="field !text-xs"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="data-table w-full text-left">
              <thead>
                <tr><th>Account</th><th>Platform role</th><th>Status</th><th>Workspaces</th><th>Joined</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {visible.map((u) => {
                  const isSelf = u.id === currentUserId;
                  const isAdmin = u.role === 'Admin';
                  const suspended = Boolean(u.disabledAt);
                  return (
                    <tr key={u.id}>
                      <td>
                        <p className="font-medium">{u.name || u.email}{isSelf && <span className="ml-2 text-xs text-slate-400">(you)</span>}</p>
                        <p className="text-xs text-slate-500">{u.email}</p>
                      </td>
                      <td><span className="tag">{isAdmin ? 'Platform Admin' : 'Member'}</span></td>
                      <td>
                        <span className={`tag ${suspended ? '!bg-red-100 !text-red-800' : ''}`}>
                          {suspended ? 'Suspended' : 'Active'}
                        </span>
                      </td>
                      <td className="font-mono text-xs">{u._count.memberships}</td>
                      <td className="whitespace-nowrap text-xs">{new Date(u.createdAt).toLocaleDateString()}</td>
                      <td>
                        {isSelf ? (
                          <span className="text-xs text-slate-400">Current session</span>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={pendingId !== null}
                              onClick={() => void updateUser(u.id, { role: isAdmin ? 'Creator' : 'Admin' })}
                              className="btn-secondary !min-h-8 !px-3 !text-xs"
                            >
                              {isAdmin ? 'Remove Admin' : 'Make Admin'}
                            </button>
                            <button
                              type="button"
                              disabled={pendingId !== null}
                              onClick={() => void updateUser(u.id, { disabled: !suspended })}
                              className={`btn-quiet !min-h-8 !px-3 !text-xs ${suspended ? '!text-emerald-700' : '!text-red-700'}`}
                            >
                              {suspended ? 'Reactivate' : 'Suspend'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-6 border-t border-slate-200 pt-4 text-xs text-slate-500">
            Platform Administrator status grants invitation and account administration only; workspace privacy remains governed by per-workspace membership.
          </p>
        </section>
      )}
    </main>
  );
}
