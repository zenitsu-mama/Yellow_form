import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { API_TIMEOUT_MS, ApiError, apiRequest } from './lib/api';
import {
  DEFAULT_DEV_USER_EMAIL,
  DEV_USER_EMAIL_HEADER,
  clearDevUserEmail,
  getDevUserEmail,
  isDevAuthBypassEnabled,
  setDevUserEmail,
} from './lib/dev-auth';
import { AUTH_TIMEOUT_MS, auth, logOut, withTimeout } from './lib/firebase';
import type { EnrichedBatch, SessionUser } from './lib/types';
import { Shell } from './components/Shell';
import { DevModeBanner } from './components/DevModeBanner';
import { LoginView } from './components/LoginView';
import { DashboardView } from './components/DashboardView';
import { NewBatchView } from './components/NewBatchView';
import { BatchWorkspaceView } from './components/BatchWorkspaceView';
import { JoinFormView } from './components/JoinFormView';
import { ApprovalDecisionView, ApprovalsQueueView } from './components/ApprovalsView';
import { OfficeView } from './components/OfficeView';
import { SettingsView } from './components/SettingsView';
import { VerifyView } from './components/VerifyView';

const DEV_BYPASS = isDevAuthBypassEnabled();

export default function App() {
  const [path, setPath] = useState<string>(() => {
    const initial = window.location.pathname || '/';
    if (DEV_BYPASS && initial === '/') {
      window.history.replaceState({}, '', '/dashboard');
      return '/dashboard';
    }
    return initial;
  });
  const [user, setUser] = useState<SessionUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [batches, setBatches] = useState<EnrichedBatch[]>([]);
  const [devEmail, setDevEmailState] = useState<string>(() => getDevUserEmail());
  const [devSwitching, setDevSwitching] = useState(false);
  const [devRoleVersion, setDevRoleVersion] = useState(0);
  const interactiveAuthRef = useRef(false);
  const skipNextRefreshRef = useRef(false);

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

  const loadDevSession = useCallback(
    async (targetEmail: string, options?: { bumpVersion?: boolean }) => {
      const normalized = setDevUserEmail(targetEmail);
      setDevEmailState(normalized);
      setDevSwitching(true);
      try {
        const maxAttempts = 2;
        let lastErr: unknown;
        let resolvedUser: SessionUser | null = null;
        let resolvedBatches: EnrichedBatch[] = [];

        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          try {
            const res = await apiRequest<{ user: SessionUser }>('/api/auth/me', {
              headers: { [DEV_USER_EMAIL_HEADER]: normalized },
              timeoutMs: API_TIMEOUT_MS,
            });
            resolvedUser = res.user;
            const batchRes = await apiRequest<{ batches: EnrichedBatch[] }>('/api/batches', {
              headers: { [DEV_USER_EMAIL_HEADER]: normalized },
              timeoutMs: API_TIMEOUT_MS,
            });
            resolvedBatches = batchRes.batches;
            lastErr = null;
            break;
          } catch (err) {
            lastErr = err;
            const isTransient =
              err instanceof ApiError &&
              (err.status === 408 ||
                err.status === 500 ||
                err.status === 502 ||
                err.status === 503 ||
                err.status === 504 ||
                err.code === 'NETWORK_ERROR' ||
                err.code === 'REQUEST_TIMEOUT' ||
                err.code === 'DATABASE_TIMEOUT');
            if (attempt < maxAttempts && isTransient) {
              console.warn(
                `[AUTH][DEV_BYPASS] Transient error (attempt ${attempt}/${maxAttempts}), retrying in 1.5s...`
              );
              await new Promise((resolve) => setTimeout(resolve, 1500));
              continue;
            }
            throw err;
          }
        }

        if (lastErr || !resolvedUser) {
          throw lastErr ?? new Error('Unable to load dev role session.');
        }

        skipNextRefreshRef.current = true;
        setUser(resolvedUser);
        setBatches(resolvedBatches);
        setAuthError(null);
        if (options?.bumpVersion) {
          setDevRoleVersion((v) => v + 1);
        }
      } catch (err) {
        if (
          err instanceof ApiError &&
          (err.code === 'PORTAL_ROLE_REQUIRED' || err.code === 'DOMAIN_RESTRICTED') &&
          normalized !== DEFAULT_DEV_USER_EMAIL
        ) {
          console.warn('[AUTH][DEV_BYPASS] Clearing stale non-portal role from sessionStorage:', normalized);
          clearDevUserEmail();
          void loadDevSession(DEFAULT_DEV_USER_EMAIL, { bumpVersion: true });
          return;
        }
        const message =
          err instanceof ApiError
            ? `${err.message} (HTTP ${err.status})`
            : err instanceof Error
            ? err.message
            : 'Unable to load dev role session from PostgreSQL.';
        console.error('[AUTH][DEV_BYPASS] Failed to resolve dev session:', message);
        setAuthError(message);
      } finally {
        setDevSwitching(false);
        setAuthReady(true);
      }
    },
    []
  );

  useEffect(() => {
    if (DEV_BYPASS) {
      // Skip Firebase Auth completely while DEV_AUTH_BYPASS is enabled
      void loadDevSession(getDevUserEmail());
      return;
    }

    let active = true;
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (interactiveAuthRef.current) {
        console.info('[AUTH] Skipping background onAuthStateChanged during interactive sign-in');
        return;
      }
      if (!fbUser) {
        if (active) {
          setUser(null);
          setAuthReady(true);
        }
        return;
      }
      console.info('[AUTH] 2. Existing Firebase session detected', {
        uid: fbUser.uid,
        email: fbUser.email,
      });
      try {
        const idToken = await withTimeout(
          fbUser.getIdToken(),
          AUTH_TIMEOUT_MS,
          'auth/timeout',
          `Timed out after ${Math.round(AUTH_TIMEOUT_MS / 1000)}s retrieving your existing Google ID token.`
        );
        console.info('[AUTH] 3. ID token obtained (session restore)', {
          tokenLength: idToken.length,
        });
        const res = await apiRequest<{ user: SessionUser }>('/api/auth/me', {
          bearerToken: idToken,
          timeoutMs: API_TIMEOUT_MS,
        });
        console.info('[AUTH] 4. Backend response status (session restore)', {
          status: 200,
          email: res.user.email,
          role: res.user.role,
        });
        if (active && !interactiveAuthRef.current) {
          setUser(res.user);
          setAuthError(null);
        }
      } catch (err) {
        if (!active || interactiveAuthRef.current) return;
        const message =
          err instanceof ApiError
            ? `${err.message} (${[err.status ? `HTTP ${err.status}` : null, err.code ?? null].filter(Boolean).join(' · ')})`
            : err instanceof Error
            ? err.message
            : 'Unable to verify university session.';
        console.error('[AUTH] 5. Error/Timeout (session restore)', { message });
        setUser(null);
        setAuthError(message);
        await logOut().catch(() => {});
      } finally {
        if (active) {
          setAuthReady(true);
        }
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [loadDevSession]);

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
      if (skipNextRefreshRef.current) {
        skipNextRefreshRef.current = false;
        return;
      }
      void refreshBatches();
    } else {
      setBatches([]);
    }
  }, [user, refreshBatches]);

  const handleLoginSuccess = (signedInUser: SessionUser) => {
    interactiveAuthRef.current = false;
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
    if (DEV_BYPASS) {
      clearDevUserEmail();
      await loadDevSession(DEFAULT_DEV_USER_EMAIL, { bumpVersion: true });
      navigate('/dashboard');
      return;
    }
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

  const devBannerNode = DEV_BYPASS ? (
    <DevModeBanner
      activeEmail={devEmail}
      switching={devSwitching}
      onSwitchEmail={(email) => void loadDevSession(email, { bumpVersion: true })}
    />
  ) : undefined;

  // Mobile-first volunteer invite link: /join/:inviteToken
  const joinMatch = /^\/join\/([^/]+)$/.exec(path);
  if (joinMatch) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F7F8FA]">
        {devBannerNode}
        <JoinFormView
          key={`join-${devRoleVersion}`}
          token={decodeURIComponent(joinMatch[1])}
          user={user}
          onSignInStart={() => {
            interactiveAuthRef.current = true;
          }}
          onSignInEnd={() => {
            interactiveAuthRef.current = false;
          }}
          onLoginSuccess={handleLoginSuccess}
          onBack={() => navigate(user ? '/dashboard' : '/')}
        />
      </div>
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F7F8FA]">
        {devBannerNode}
        <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
          {DEV_BYPASS ? 'Loading DoC Claims Portal...' : 'Loading DoC Claims Portal...'}
        </div>
      </div>
    );
  }

  if (!user && DEV_BYPASS) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F7F8FA]">
        {devBannerNode}
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-red-200 rounded-lg p-6 space-y-3">
            <h2 className="text-base font-bold text-[#0B2545]">Unable to load dev role</h2>
            <p className="text-xs text-red-800 leading-relaxed">
              {authError || 'Could not resolve the active test account from PostgreSQL users_roles.'}
            </p>
            <button
              type="button"
              onClick={() => void loadDevSession(DEFAULT_DEV_USER_EMAIL, { bumpVersion: true })}
              className="px-3.5 py-2 rounded-md bg-[#0B2545] text-white text-xs font-semibold"
            >
              Retry with Office Admin
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        externalError={authError}
        onSignInStart={() => {
          interactiveAuthRef.current = true;
        }}
        onSignInEnd={() => {
          interactiveAuthRef.current = false;
        }}
        onSuccess={handleLoginSuccess}
        onOpenVerify={(code) => navigate(`/verify/${code}`)}
      />
    );
  }

  let breadcrumb: string[] = ['Dashboard'];
  let content = (
    <DashboardView
      key={`dash-${devRoleVersion}`}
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
    content =
      user.role === 'CLUB_LEAD' ? (
        <NewBatchView
          key={`new-${devRoleVersion}`}
          user={user}
          onCancel={() => navigate('/dashboard')}
          onCreated={(created) => {
            void refreshBatches();
            navigate(`/batches/${created.id}`);
          }}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center max-w-lg mx-auto">
          <h2 className="text-base font-bold text-[#0B2545]">Club Lead Access Required</h2>
          <p className="text-sm text-slate-600 mt-2">
            Only Club Leads can create new event claim batches.
          </p>
          <button
            onClick={() => navigate('/dashboard')}
            className="mt-4 px-4 py-2 rounded-md bg-[#0B2545] hover:bg-[#133660] text-white text-xs font-semibold"
          >
            Back to Dashboard
          </button>
        </div>
      );
  } else if (batchMatch) {
    breadcrumb = ['Dashboard', 'Batch Workspace'];
    content = (
      <BatchWorkspaceView
        key={`batch-${decodeURIComponent(batchMatch[1])}-${devRoleVersion}`}
        batchId={decodeURIComponent(batchMatch[1])}
        user={user}
        onNavigate={navigate}
        onBatchUpdated={() => void refreshBatches()}
      />
    );
  } else if (path === '/approvals') {
    breadcrumb = ['Approvals'];
    if (user.role !== 'FACULTY_COORDINATOR' && user.role !== 'ASSOCIATE_HOD') {
      content = (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center max-w-lg mx-auto">
          <h2 className="text-base font-bold text-[#0B2545]">Approver Access Required</h2>
          <p className="text-sm text-slate-600 mt-2">
            Only Faculty Coordinators and the Associate HoD can access the Approvals queue.
          </p>
          <button
            onClick={() => navigate('/dashboard')}
            className="mt-4 px-4 py-2 rounded-md bg-[#0B2545] hover:bg-[#133660] text-white text-xs font-semibold"
          >
            Back to Dashboard
          </button>
        </div>
      );
    } else {
      content = (
        <ApprovalsQueueView
          key={`approvals-${devRoleVersion}`}
          user={user}
          batches={batches}
          onNavigate={navigate}
        />
      );
    }
  } else if (approvalMatch) {
    breadcrumb = ['Approvals', 'Decision Review'];
    if (user.role !== 'FACULTY_COORDINATOR' && user.role !== 'ASSOCIATE_HOD') {
      content = (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center max-w-lg mx-auto">
          <h2 className="text-base font-bold text-[#0B2545]">Approver Access Required</h2>
          <p className="text-sm text-slate-600 mt-2">
            Only Faculty Coordinators and the Associate HoD can review approval decisions.
          </p>
          <button
            onClick={() => navigate('/dashboard')}
            className="mt-4 px-4 py-2 rounded-md bg-[#0B2545] hover:bg-[#133660] text-white text-xs font-semibold"
          >
            Back to Dashboard
          </button>
        </div>
      );
    } else {
      content = (
        <ApprovalDecisionView
          key={`approval-${decodeURIComponent(approvalMatch[1])}-${devRoleVersion}`}
          batchId={decodeURIComponent(approvalMatch[1])}
          user={user}
          onNavigate={navigate}
          onBatchUpdated={() => void refreshBatches()}
        />
      );
    }
  } else if (path === '/office') {
    breadcrumb = ['Office Queue'];
    if (user.role !== 'DOC_OFFICE_ADMIN') {
      content = (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center max-w-lg mx-auto">
          <h2 className="text-base font-bold text-[#0B2545]">DoC Office Access Required</h2>
          <p className="text-sm text-slate-600 mt-2">
            The Office Queue is strictly restricted to DoC Office Admin staff.
          </p>
          <button
            onClick={() => navigate('/dashboard')}
            className="mt-4 px-4 py-2 rounded-md bg-[#0B2545] hover:bg-[#133660] text-white text-xs font-semibold"
          >
            Back to Dashboard
          </button>
        </div>
      );
    } else {
      content = (
        <OfficeView
          key={`office-${devRoleVersion}`}
          user={user}
          batches={batches}
          onNavigate={navigate}
          onRefresh={() => void refreshBatches()}
        />
      );
    }
  } else if (path === '/office/settings') {
    breadcrumb = ['Office', 'Settings'];
    if (user.role !== 'DOC_OFFICE_ADMIN') {
      content = (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center max-w-lg mx-auto">
          <h2 className="text-base font-bold text-[#0B2545]">DoC Office Access Required</h2>
          <p className="text-sm text-slate-600 mt-2">
            Portal settings are strictly restricted to DoC Office Admin staff.
          </p>
          <button
            onClick={() => navigate('/dashboard')}
            className="mt-4 px-4 py-2 rounded-md bg-[#0B2545] hover:bg-[#133660] text-white text-xs font-semibold"
          >
            Back to Dashboard
          </button>
        </div>
      );
    } else {
      content = <SettingsView key={`settings-${devRoleVersion}`} />;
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
      devBanner={devBannerNode}
      devBypassMode={DEV_BYPASS}
    >
      {content}
    </Shell>
  );
}
