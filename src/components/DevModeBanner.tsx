import { AlertTriangle } from 'lucide-react';
import {
  DEV_CLUB_LEAD_ACCOUNTS,
  DEV_FACULTY_ACCOUNTS,
  DEV_ROLE_PRESETS,
  findDevAccount,
} from '../lib/dev-auth';
import type { UserRole } from '../lib/types';

interface DevModeBannerProps {
  activeEmail: string;
  switching?: boolean;
  onSwitchEmail: (email: string) => void;
}

export function DevModeBanner({
  activeEmail,
  switching = false,
  onSwitchEmail,
}: DevModeBannerProps) {
  const activeAccount = findDevAccount(activeEmail);
  const rolePresetValue =
    DEV_ROLE_PRESETS.find((p) => p.role === activeAccount.role)?.email ?? activeEmail;

  const handleRoleChange = (roleEmail: string) => {
    onSwitchEmail(roleEmail);
  };

  const clubOptions: { email: string; label: string }[] =
    activeAccount.role === 'CLUB_LEAD'
      ? DEV_CLUB_LEAD_ACCOUNTS.map((a) => ({
          email: a.email,
          label: `${a.clubLabel ?? a.fullName} (${a.fullName.split(' ')[0]})`,
        }))
      : activeAccount.role === 'FACULTY_COORDINATOR'
      ? DEV_FACULTY_ACCOUNTS.map((a) => ({
          email: a.email,
          label: `${a.fullName} — ${a.clubLabel ?? ''}`,
        }))
      : [];

  const showClubSwitcher = clubOptions.length > 0;

  return (
    <div
      role="region"
      aria-label="Development Auth Bypass Role Switcher"
      className="sticky top-0 z-50 w-full min-h-9 bg-amber-100 border-b border-amber-300 text-amber-950 px-3 lg:px-6 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <span className="inline-flex items-center gap-1.5 font-semibold tracking-tight whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
          <span>DEV MODE — Bypassing Login</span>
        </span>
        <span className="text-amber-500 hidden sm:inline">|</span>
        <label
          htmlFor="dev-role-switcher"
          className="text-amber-900 font-medium whitespace-nowrap"
        >
          Acting as:
        </label>
        <select
          id="dev-role-switcher"
          disabled={switching}
          value={rolePresetValue}
          onChange={(e) => handleRoleChange(e.target.value)}
          className="h-7 px-2 rounded border border-amber-400 bg-white text-amber-950 font-medium text-xs focus:outline-none focus:ring-2 focus:ring-amber-500/40 disabled:opacity-60"
        >
          {DEV_ROLE_PRESETS.map((preset) => (
            <option key={preset.role} value={preset.email}>
              {preset.roleLabel} — {preset.email}
            </option>
          ))}
        </select>

        {showClubSwitcher && (
          <>
            <label
              htmlFor="dev-club-switcher"
              className="text-amber-900 font-medium whitespace-nowrap ml-1"
            >
              Club:
            </label>
            <select
              id="dev-club-switcher"
              disabled={switching}
              value={activeAccount.email}
              onChange={(e) => onSwitchEmail(e.target.value)}
              className="h-7 px-2 rounded border border-amber-400 bg-white text-amber-950 font-medium text-xs focus:outline-none focus:ring-2 focus:ring-amber-500/40 disabled:opacity-60"
            >
              {clubOptions.map((opt) => (
                <option key={opt.email} value={opt.email}>
                  {opt.label}
                </option>
              ))}
            </select>
          </>
        )}
      </div>

      <span className="font-mono text-[11px] text-amber-900 hidden md:inline truncate">
        {switching ? 'Switching role...' : `${activeAccount.role as UserRole} · ${activeAccount.email}`}
      </span>
    </div>
  );
}
