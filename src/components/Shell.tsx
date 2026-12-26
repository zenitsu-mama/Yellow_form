import { useState, type ReactNode } from 'react';
import {
  CheckSquare,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  PlusCircle,
  Settings,
  X,
} from 'lucide-react';
import type { SessionUser } from '../lib/types';
import { cn, ROLE_LABELS } from '../lib/utils';

interface ShellProps {
  user: SessionUser;
  currentPath: string;
  breadcrumb: string[];
  onNavigate: (path: string) => void;
  onLogout: () => void;
  pendingApprovalsCount?: number;
  readyOfficeCount?: number;
  headerAction?: ReactNode;
  devBanner?: ReactNode;
  devBypassMode?: boolean;
  children: ReactNode;
}

export function Shell({
  user,
  currentPath,
  breadcrumb,
  onNavigate,
  onLogout,
  pendingApprovalsCount = 0,
  readyOfficeCount = 0,
  headerAction,
  devBanner,
  devBypassMode = false,
  children,
}: ShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems: {
    label: string;
    path: string;
    icon: typeof LayoutDashboard;
    show: boolean;
    count?: number;
  }[] = [
    {
      label: 'Dashboard',
      path: '/dashboard',
      icon: LayoutDashboard,
      show: true,
    },
    {
      label: 'New Batch',
      path: '/batches/new',
      icon: PlusCircle,
      show: user.role === 'CLUB_LEAD',
    },
    {
      label: 'Approvals',
      path: '/approvals',
      icon: CheckSquare,
      show:
        user.role === 'FACULTY_COORDINATOR' || user.role === 'ASSOCIATE_HOD',
      count: pendingApprovalsCount,
    },
    {
      label: 'Office Queue',
      path: '/office',
      icon: FileSpreadsheet,
      show:
        user.role === 'DOC_OFFICE_ADMIN' || user.role === 'ASSOCIATE_HOD',
      count: readyOfficeCount,
    },
    {
      label: 'Settings',
      path: '/office/settings',
      icon: Settings,
      show:
        user.role === 'DOC_OFFICE_ADMIN' || user.role === 'ASSOCIATE_HOD',
    },
  ].filter((item) => item.show);

  const handleNav = (path: string) => {
    setMobileOpen(false);
    onNavigate(path);
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#0B2545] text-white">
      <div className="px-5 py-5 border-b border-white/10">
        <button
          onClick={() => handleNav('/dashboard')}
          className="text-left focus-visible:outline-yellow-400"
        >
          <div className="text-[15px] font-bold tracking-tight text-white leading-tight whitespace-nowrap">
            DoC Claims Portal
          </div>
          <div className="text-[11px] text-slate-300 mt-1 leading-snug">
            CHRIST (Deemed to be University)
          </div>
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const active =
            currentPath === item.path ||
            (item.path === '/approvals' && currentPath.startsWith('/approvals/')) ||
            (item.path === '/dashboard' && currentPath.startsWith('/batches/') && currentPath !== '/batches/new');
          const Icon = item.icon;
          return (
            <button
              key={item.path}
              onClick={() => handleNav(item.path)}
              className={cn(
                'w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap shrink-0',
                active
                  ? 'bg-white/14 text-white'
                  : 'text-slate-300 hover:bg-white/8 hover:text-white'
              )}
            >
              <span className="flex items-center gap-2.5">
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span className="font-mono tabular-nums text-[11px] font-semibold px-1.5 py-0.5 rounded bg-[#EAB308] text-[#0B2545]">
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-4 py-4 border-t border-white/10">
        <div className="text-[12px] font-semibold text-white truncate">{user.fullName}</div>
        <div className="text-[11px] text-slate-300 truncate">{user.email}</div>
        <div className="text-[11px] font-medium text-[#FEF08A] mt-1">
          {ROLE_LABELS[user.role]}
        </div>
        <button
          onClick={onLogout}
          className="mt-3 w-full flex items-center justify-center gap-2 px-3 py-2 rounded-md text-xs font-medium text-slate-200 bg-white/8 hover:bg-white/15 transition-colors whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>{devBypassMode ? 'Reset to Office Admin' : 'Sign out / Switch role'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8FA]">
      {devBanner}
      <div className="flex-1 flex min-h-0">
        {/* Desktop Sidebar */}
        <aside
          className={cn(
            'hidden lg:block w-[248px] shrink-0 sticky',
            devBanner ? 'top-9 h-[calc(100vh-2.25rem)]' : 'top-0 h-screen'
          )}
        >
          {renderSidebarContent()}
        </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[260px] max-w-[82vw] h-full shadow-xl relative z-10">
            <button
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation"
              className="absolute top-4 right-3 p-1.5 text-slate-300 hover:text-white rounded"
            >
              <X className="w-5 h-5" />
            </button>
            {renderSidebarContent()}
          </div>
          <button
            onClick={() => setMobileOpen(false)}
            aria-label="Close overlay"
            className="flex-1 bg-slate-950/40"
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header
          className={cn(
            'sticky z-30 h-14 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4',
            devBanner ? 'top-9' : 'top-0'
          )}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 -ml-1.5 text-slate-600 hover:text-slate-900 rounded"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-2 text-sm text-slate-500 min-w-0 truncate"
            >
              {breadcrumb.map((crumb, idx) => (
                <span key={`${crumb}-${idx}`} className="flex items-center gap-2 min-w-0">
                  {idx > 0 && <span className="text-slate-300">/</span>}
                  <span
                    className={cn(
                      'truncate',
                      idx === breadcrumb.length - 1
                        ? 'font-semibold text-[#0B2545]'
                        : 'text-slate-500'
                    )}
                  >
                    {crumb}
                  </span>
                </span>
              ))}
            </nav>
          </div>
          {headerAction && (
            <div className="flex items-center gap-2 shrink-0">{headerAction}</div>
          )}
        </header>

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-5 lg:px-10 py-8">
          {children}
        </main>
      </div>
      </div>
    </div>
  );
}
