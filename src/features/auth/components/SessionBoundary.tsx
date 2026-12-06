import { useEffect, useSyncExternalStore } from 'react';
import { AlertCircle } from 'lucide-react';
import { AuthToast } from './AuthToast';
import { authService } from '../../../services/authService';
import { syncBrowserUrl } from '../../../utils/navigationRouter';
import { SessionDialog, sessionPrimary, sessionSecondary } from '../../../components/common/SessionDialog';
import { AccountAvatarProvider } from '../../../components/common/AccountAvatar';

export function SessionBoundary({ children }: { children: React.ReactNode }) {
  const state = useSyncExternalStore(authService.subscribe, authService.getSnapshot);
  useEffect(() => { void authService.restore(); return () => authService.dispose(); }, []);
  useEffect(() => {
    if (state.status === 'authenticated') return authService.startActivity();
  }, [state.status]);
  if (state.status === 'recovering' || state.status === 'offline') return (
    <main className="flex min-h-dvh items-center justify-center bg-[#FAF8F5] p-5">
      <div className="w-full max-w-md rounded-2xl border border-[#E7E2D8] bg-white p-6">
        <h1 className="text-xl font-semibold text-[#1E3A2F]">{state.status === 'recovering' ? 'Checking your session…' : 'Unable to verify your session'}</h1>
        <p role="status" className="mt-3 text-sm text-[#57534E]">{state.status === 'recovering' ? 'Please wait while we securely restore your account.' : state.notice}</p>
        {state.status === 'offline' && <div className="mt-5 flex flex-wrap gap-3">
          <button className={sessionPrimary} onClick={() => void authService.restore()}>Retry session recovery</button>
          <button className={sessionSecondary} onClick={() => authService.endLocal('Session recovery cancelled. Please sign in.')}>Go to sign in</button>
        </div>}
      </div>
    </main>
  );
  return <>
    <AccountAvatarProvider key={authService.getSessionId()} avatarUrl={state.user?.avatarUrl}>{children}</AccountAvatarProvider>
    {state.status === 'anonymous' && state.notice && (state.noticeKind === 'success' ?
      <AuthToast key={authService.getSessionId() + state.notice} kind="success" title={state.notice} message=""
        source="session-success" dismissLabel="Dismiss sign-out notification" onDismiss={authService.dismissSuccessNotice} /> :
      <div data-session-notice role="status" className="fixed inset-x-4 top-4 z-[100] mx-auto max-w-2xl rounded-xl border border-[#E7E2D8] bg-white p-4 text-sm text-[#57534E] shadow-lg">{state.notice}</div>)}
    {state.status === 'authenticated' && state.attention && <SessionDialog title="Are you still there?">
      <p className="text-pretty">Stay signed in to continue where you left off.</p>
      {state.notice && <p role="alert" className="mt-3 text-[#7A5A00]">{state.notice}</p>}
      <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-[#E7E2D8] bg-[#F5F5F2] px-3 py-2.5">
        <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#707973]" />
        <p className="text-pretty text-xs font-medium leading-5 text-[#57534E]">You may lose any unsaved changes.</p>
      </div>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row-reverse" aria-busy={state.busy}>
        <button autoFocus disabled={state.busy} className={sessionPrimary} onClick={() => void authService.refresh(true).catch(() => {})}>{state.busy ? 'Checking session…' : 'Stay signed in'}</button>
        <button disabled={state.busy} className={sessionSecondary} onClick={() => { syncBrowserUrl('login'); void authService.logout(); }}>Sign out</button>
      </div>
    </SessionDialog>}
  </>;
}
