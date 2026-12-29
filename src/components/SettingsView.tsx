import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Clock, Mail, Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { EmailLog, UserRole, UserRoleRecord } from '../lib/types';
import { formatIST, ROLE_LABELS } from '../lib/utils';

interface ClubWithFaculty {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  activeFacultyCount: number;
  faculty: { mapId: string; email: string; fullName: string }[];
}

export function SettingsView() {
  const [clubs, setClubs] = useState<ClubWithFaculty[]>([]);
  const [users, setUsers] = useState<UserRoleRecord[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailLog[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Add club
  const [newClubCode, setNewClubCode] = useState('');
  const [newClubName, setNewClubName] = useState('');

  // Assign faculty
  const [selectedClubForFaculty, setSelectedClubForFaculty] = useState<Record<string, string>>({});

  // Add user role
  const [uEmail, setUEmail] = useState('');
  const [uName, setUName] = useState('');
  const [uRole, setURole] = useState<UserRole>('FACULTY_COORDINATOR');
  const [uClubId, setUClubId] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [clubsRes, usersRes, logsRes] = await Promise.all([
        apiRequest<{ clubs: ClubWithFaculty[] }>('/api/clubs'),
        apiRequest<{ usersRoles: UserRoleRecord[] }>('/api/users-roles'),
        apiRequest<{ logs: EmailLog[] }>('/api/email-logs'),
      ]);
      setClubs(clubsRes.clubs);
      setUsers(usersRes.usersRoles);
      setEmailLogs(logsRes.logs);
      if (!uClubId && clubsRes.clubs.length > 0) setUClubId(clubsRes.clubs[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load settings.');
    }
  }, [uClubId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleAddClub = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/clubs', {
        method: 'POST',
        body: JSON.stringify({ code: newClubCode, name: newClubName }),
      });
      setNewClubCode('');
      setNewClubName('');
      setNotice('Club created.');
      void loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add club.');
    }
  };

  const handleToggleClub = async (club: ClubWithFaculty) => {
    setError(null);
    try {
      await apiRequest(`/api/clubs/${club.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !club.isActive }),
      });
      void loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update club.');
    }
  };

  const handleAssignFaculty = async (clubId: string) => {
    const email = selectedClubForFaculty[clubId];
    if (!email) return;
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/club-faculty-map', {
        method: 'POST',
        body: JSON.stringify({ clubId, facultyEmail: email }),
      });
      setNotice('Faculty coordinator assigned.');
      void loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot assign faculty coordinator.');
    }
  };

  const handleRemoveFaculty = async (mapId: string) => {
    setError(null);
    try {
      await apiRequest(`/api/club-faculty-map/${mapId}`, { method: 'DELETE' });
      void loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove mapping.');
    }
  };

  const handleAddUser = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/users-roles', {
        method: 'POST',
        body: JSON.stringify({
          email: uEmail,
          fullName: uName,
          role: uRole,
          clubId: uRole === 'CLUB_LEAD' ? uClubId : null,
        }),
      });
      setUEmail('');
      setUName('');
      setNotice('Allowlist role saved.');
      void loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save user role.');
    }
  };

  const handleRunDeadlineSweep = async () => {
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ expiredCount: number; expiredBatchCodes: string[] }>(
        '/api/cron/deadlines',
        { method: 'POST' }
      );
      setNotice(
        res.expiredCount > 0
          ? `Locked ${res.expiredCount} overdue batch(es): ${res.expiredBatchCodes.join(', ')}.`
          : 'Deadline check complete — no overdue batches to lock.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Deadline check failed.');
    }
  };

  const facultyPool = users.filter((u) => u.isActive && u.role === 'FACULTY_COORDINATOR');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0B2545]">
            Department Settings &amp; Allowlists
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Configure DoC clubs, enforce up to 3 active Faculty Coordinators per club, and manage the @christuniversity.in role allowlist.
          </p>
        </div>
        <button
          onClick={() => void handleRunDeadlineSweep()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B2545] whitespace-nowrap shrink-0"
        >
          <Clock className="w-3.5 h-3.5" />
          <span>Run 3-Day Deadline Check</span>
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-md bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {/* Clubs & Max 3 Faculty Coordinators */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#0B2545]">
              Clubs &amp; Faculty Coordinator Mappings (Max 3 Active / Club)
            </h2>
          </div>
          <form onSubmit={handleAddClub} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              required
              value={newClubCode}
              onChange={(e) => setNewClubCode(e.target.value)}
              placeholder="Code (e.g. FIN_CLUB)"
              className="h-9 px-3 border border-slate-300 rounded-md text-xs font-mono w-36"
            />
            <input
              type="text"
              required
              value={newClubName}
              onChange={(e) => setNewClubName(e.target.value)}
              placeholder="Club Display Name"
              className="h-9 px-3 border border-slate-300 rounded-md text-xs w-44"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 h-9 px-3 rounded-md bg-[#0B2545] text-white text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Club</span>
            </button>
          </form>
        </div>

        <div className="divide-y divide-slate-100">
          {clubs.map((club) => (
            <div key={club.id} className="p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <span className="font-bold text-[#0B2545]">{club.name}</span>
                  <span className="font-mono text-xs text-slate-500">{club.code}</span>
                  <span className="font-mono text-xs font-semibold text-slate-700">
                    {club.activeFacultyCount} / 3 Faculty Assigned
                  </span>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {club.faculty.map((f) => (
                    <span
                      key={f.mapId}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-200 bg-slate-50 text-xs text-slate-800"
                    >
                      <span>{f.fullName}</span>
                      <button
                        onClick={() => void handleRemoveFaculty(f.mapId)}
                        className="text-slate-400 hover:text-red-700"
                        title="Remove coordinator"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  {club.faculty.length === 0 && (
                    <span className="text-xs text-slate-400">No faculty mapped yet.</span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <select
                  value={selectedClubForFaculty[club.id] ?? ''}
                  onChange={(e) =>
                    setSelectedClubForFaculty((prev) => ({ ...prev, [club.id]: e.target.value }))
                  }
                  className="h-9 px-2.5 border border-slate-300 rounded-md text-xs bg-white"
                >
                  <option value="">Select faculty...</option>
                  {facultyPool.map((fp) => (
                    <option key={fp.email} value={fp.email}>
                      {fp.fullName}
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => void handleAssignFaculty(club.id)}
                  className="h-9 px-3 rounded-md border border-[#0B2545] text-[#0B2545] hover:bg-[#EEF3F9] text-xs font-semibold whitespace-nowrap"
                >
                  Assign
                </button>
                <button
                  onClick={() => void handleToggleClub(club)}
                  className="h-9 px-3 rounded-md border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                >
                  {club.isActive ? 'Disable' : 'Enable'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Privileged Users Allowlist */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-bold text-[#0B2545]">
            Server-Side Role Allowlist (@christuniversity.in)
          </h2>
          <form onSubmit={handleAddUser} className="mt-3 grid sm:grid-cols-12 gap-2">
            <input
              type="email"
              required
              value={uEmail}
              onChange={(e) => setUEmail(e.target.value)}
              placeholder="name@christuniversity.in"
              className="sm:col-span-4 h-9 px-3 border border-slate-300 rounded-md text-xs"
            />
            <input
              type="text"
              required
              value={uName}
              onChange={(e) => setUName(e.target.value)}
              placeholder="Full Name"
              className="sm:col-span-3 h-9 px-3 border border-slate-300 rounded-md text-xs"
            />
            <select
              value={uRole}
              onChange={(e) => setURole(e.target.value as UserRole)}
              className="sm:col-span-2 h-9 px-2 border border-slate-300 rounded-md text-xs bg-white"
            >
              <option value="FACULTY_COORDINATOR">Faculty Coordinator</option>
              <option value="CLUB_LEAD">Club Lead</option>
              <option value="ASSOCIATE_HOD">Associate HoD</option>
              <option value="DOC_OFFICE_ADMIN">Office Admin</option>
            </select>
            {uRole === 'CLUB_LEAD' ? (
              <select
                value={uClubId}
                onChange={(e) => setUClubId(e.target.value)}
                className="sm:col-span-2 h-9 px-2 border border-slate-300 rounded-md text-xs bg-white"
              >
                {clubs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            ) : (
              <div className="sm:col-span-2" />
            )}
            <button
              type="submit"
              className="sm:col-span-1 h-9 px-3 rounded-md bg-[#0B2545] text-white text-xs font-semibold"
            >
              Save
            </button>
          </form>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs [&_th:not(:last-child)]:border-r [&_th:not(:last-child)]:border-slate-200 [&_td:not(:last-child)]:border-r [&_td:not(:last-child)]:border-slate-200">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">Email</th>
                <th className="py-2.5 px-4">Full Name</th>
                <th className="py-2.5 px-4">Role</th>
                <th className="py-2.5 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {users.map((u) => (
                <tr key={u.email}>
                  <td className="py-2.5 px-4 font-mono text-slate-800">{u.email}</td>
                  <td className="py-2.5 px-4 font-semibold text-slate-900">{u.fullName}</td>
                  <td className="py-2.5 px-4 text-slate-700">{ROLE_LABELS[u.role]}</td>
                  <td className="py-2.5 px-4 text-slate-600">
                    {u.isActive ? 'Active' : 'Revoked'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Email Notifications Outbox */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
          <Mail className="w-4 h-4 text-[#0B2545]" />
          <h2 className="text-sm font-bold text-[#0B2545]">
            Transactional Email Alert Log ({emailLogs.length})
          </h2>
        </div>
        <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
          {emailLogs.map((log) => (
            <div key={log.id} className="px-5 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">{log.subject}</span>
                <span className="font-mono text-[11px] text-slate-500">
                  {log.mode} · {formatIST(log.sentAt)}
                </span>
              </div>
              <div className="text-[11px] font-mono text-slate-500 mt-0.5 truncate">
                To: {log.to.join(', ')}
              </div>
              <div className="text-slate-600 mt-0.5">{log.bodyPreview}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
