import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { apiRequest } from './lib/api';
import { auth, logOut } from './lib/firebase';
import type { EnrichedBatch, SessionUser } from './lib/types';
import { Shell } from './components/Shell';
import { LoginView } from './components/LoginView';
import { DashboardView } from './components/DashboardView';
import { NewBatchView } from './components/NewBatchView';
import { BatchWorkspaceView } from './components/BatchWorkspaceView';
import { JoinFormView } from './components/JoinFormView';
import { ApprovalDecisionView, ApprovalsQueueView } from './components/ApprovalsView';
import { OfficeView } from './components/OfficeView';
import { SettingsView } from './components/SettingsView';
import { VerifyView } from './components/VerifyView';

export default function App() {
  const [path, setPath] = useState<string>(() => window.location.pathname || '/');
  const [user, setUser] = useState<SessionUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [batches, setBatches] = useState<EnrichedBatch[]>([]);

  const navigate = useCallback((nextPath: string) => {
    if (nextPath !== window.location.pathname) {
      window.history.pushState({}, '', nextPath);
    }
    setPath(nextPath);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname || '/');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUser(null);
        setAuthReady(true);
        return;
      }
      try {
        const res = await apiRequest<{ user: SessionUser }>('/api/auth/me');
        setUser(res.user);
        setAuthError(null);
      } catch (err) {
        setUser(null);
        setAuthError(err instanceof Error ? err.message : 'Unable to verify university session.');
        await logOut().catch(() => {});
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  const refreshBatches = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiRequest<{ batches: EnrichedBatch[] }>('/api/batches');
      setBatches(res.batches);
    } catch {
      // handled in views
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      void refreshBatches();
    } else {
      setBatches([]);
    }
  }, [user, refreshBatches]);

  const handleLoginSuccess = (signedInUser: SessionUser) => {
    setAuthError(null);
    setUser(signedInUser);
    if (!path.startsWith('/join/')) {
      navigate(
        signedInUser.role === 'DOC_OFFICE_ADMIN'
          ? '/office'
          : signedInUser.role === 'FACULTY_COORDINATOR' || signedInUser.role === 'ASSOCIATE_HOD'
          ? '/approvals'
          : '/dashboard'
      );
    }
  };

  const handleLogout = async () => {
    await logOut().catch(() => {});
    setUser(null);
    setBatches([]);
    setAuthError(null);
    navigate('/');
  };

  const pendingApprovalsCount = useMemo(() => {
    if (!user) return 0;
    if (user.role === 'FACULTY_COORDINATOR') {
      return batches.filter(
        (b) => b.status === 'PENDING_L1_PRE' || b.status === 'PENDING_L1_POST'
      ).length;
    }
    if (user.role === 'ASSOCIATE_HOD') {
      return batches.filter(
        (b) =>
          b.status === 'PENDING_L2_PRE' ||
          b.status === 'PENDING_L2_DELTA' ||
          b.status === 'EXPIRED_LOCKED'
      ).length;
    }
    return 0;
  }, [batches, user]);

  const readyOfficeCount = useMemo(
    () => batches.filter((b) => b.status === 'READY_FOR_OFFICE').length,
    [batches]
  );

  // Public route: /verify/:batchCode (no login required)
  const verifyMatch = /^\/verify\/([^/]+)$/.exec(path);
  if (verifyMatch) {
    return (
      <VerifyView
        batchCode={decodeURIComponent(verifyMatch[1])}
        onBack={() => navigate(user ? '/dashboard' : '/')}
      />
    );
  }

  // Mobile-first volunteer invite link: /join/:inviteToken
  const joinMatch = /^\/join\/([^/]+)$/.exec(path);
  if (joinMatch) {
    return (
      <JoinFormView
        token={decodeURIComponent(joinMatch[1])}
        user={user}
        onLoginSuccess={handleLoginSuccess}
        onBack={() => navigate(user ? '/dashboard' : '/')}
      />
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FA] text-sm text-slate-500">
        Loading DoC Claims Portal...
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        externalError={authError}
        onSuccess={handleLoginSuccess}
        onOpenVerify={(code) => navigate(`/verify/${code}`)}
      />
    );
  }

  let breadcrumb: string[] = ['Dashboard'];
  let content = (
    <DashboardView
      user={user}
      batches={batches}
      onNavigate={navigate}
      onRefresh={() => void refreshBatches()}
    />
  );

  const batchMatch = /^\/batches\/([^/]+)$/.exec(path);
  const approvalMatch = /^\/approvals\/([^/]+)$/.exec(path);

  if (path === '/batches/new') {
    breadcrumb = ['Batches', 'New Event Batch'];
    content = (
      <NewBatchView
        user={user}
        onCancel={() => navigate('/dashboard')}
        onCreated={(created) => {
          void refreshBatches();
          navigate(`/batches/${created.id}`);
        }}
      />
    );
  } else if (batchMatch) {
    breadcrumb = ['Dashboard', 'Batch Workspace'];
    content = (
      <BatchWorkspaceView
        batchId={decodeURIComponent(batchMatch[1])}
        user={user}
        onNavigate={navigate}
        onBatchUpdated={() => void refreshBatches()}
      />
    );
  } else if (path === '/approvals') {
    breadcrumb = ['Approvals'];
    content = <ApprovalsQueueView user={user} batches={batches} onNavigate={navigate} />;
  } else if (approvalMatch) {
    breadcrumb = ['Approvals', 'Decision Review'];
    content = (
      <ApprovalDecisionView
        batchId={decodeURIComponent(approvalMatch[1])}
        user={user}
        onNavigate={navigate}
        onBatchUpdated={() => void refreshBatches()}
      />
    );
  } else if (path === '/office') {
    breadcrumb = ['Office Queue'];
    if (user.role !== 'DOC_OFFICE_ADMIN' && user.role !== 'ASSOCIATE_HOD') {
      content = (
        <div className="bg-white border border-slate-200 rounded-lg p-6 text-sm text-slate-700">
          Access restricted to DoC Office Admin and Associate HoD.
        </div>
      );
    } else {
      content = (
        <OfficeView
          user={user}
          batches={batches}
          onNavigate={navigate}
          onRefresh={() => void refreshBatches()}
        />
      );
    }
  } else if (path === '/office/settings') {
    breadcrumb = ['Office', 'Settings'];
    if (user.role !== 'DOC_OFFICE_ADMIN' && user.role !== 'ASSOCIATE_HOD') {
      content = (
        <div className="bg-white border border-slate-200 rounded-lg p-6 text-sm text-slate-700">
          Access restricted to DoC Office Admin and Associate HoD.
        </div>
      );
    } else {
      content = <SettingsView />;
    }
  }

  return (
    <Shell
      user={user}
      currentPath={path}
      breadcrumb={breadcrumb}
      onNavigate={navigate}
      onLogout={() => void handleLogout()}
      pendingApprovalsCount={pendingApprovalsCount}
      readyOfficeCount={readyOfficeCount}
    >
      {content}
    </Shell>
  );
}
