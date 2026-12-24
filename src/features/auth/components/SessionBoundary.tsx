import { createContext, useContext, useEffect, useLayoutEffect, useState, useSyncExternalStore, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle } from 'lucide-react';
import { AuthToast } from './AuthToast';
import { authService } from '../../../services/authService';
import { syncBrowserUrl } from '../../../utils/navigationRouter';
import { SessionDialog, sessionPrimary, sessionSecondary } from '../../../components/common/SessionDialog';
import { AccountAvatarProvider } from '../../../components/common/AccountAvatar';
import { authCopy } from '../authMessages';
import { loginErrorFeedback } from '../loginFeedback';

const ToastHostContext = createContext<Dispatch<SetStateAction<HTMLDialogElement | null>> | null>(null);

export function useSessionToastHost(dialog: RefObject<HTMLDialogElement | null>) {
  const setHost = useContext(ToastHostContext);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!setHost || !element) return;
    setHost(element);
    return () => setHost(current => current === element ? null : current);
  }, [dialog, setHost]);
}

export function SessionBoundary({ children }: { children: React.ReactNode }) {
  const state = useSyncExternalStore(authService.subscribe, authService.getSnapshot);
  const [toastHost, setToastHost] = useState<HTMLDialogElement | null>(null);
  useEffect(() => { void authService.restore(); return () => authService.dispose(); }, []);
  useEffect(() => {
    if (state.status === 'authenticated') return authService.startActivity();
  }, [state.status]);
  const storeInactive = state.notice === authCopy.storeInactive;
  const inLogin = toastHost?.classList.contains('login-page') && !toastHost.classList.contains('auth-flow-page');
  const provider = inLogin && window.history.state?.loginFeedbackProvider === 'google' ? 'google' : 'email';
  const accountSessionEnded = state.notice === 'Your account session is no longer available. Please sign in again.';
  const feedback = storeInactive ? loginErrorFeedback(state.notice) : {
    kind: 'warning' as const,
    title: accountSessionEnded ? 'Session expired' : 'Session notice',
    message: accountSessionEnded && inLogin ? 'Please sign in again.' : state.notice,
  };
  const warning = state.status === 'anonymous' && state.notice && state.noticeKind === 'message' ? (
    <AuthToast key={authService.getSessionId() + state.notice} source="session-warning"
      id={inLogin ? `login-${provider}-feedback` : undefined} {...feedback} duration={inLogin && storeInactive ? 6000 : null}
      dismissLabel={inLogin ? 'Dismiss login notification' : 'Dismiss session notification'} onDismiss={authService.dismissWarningNotice} />
  ) : null;
  if (state.status === 'recovering' || state.status === 'offline') return (
    <main className="flex min-h-dvh items-center justify-center bg-[#FAF8F5] p-5">
      <div className="w-full max-w-md rounded-2xl border border-[#E7E2D8] bg-white p-6">
        <h1 className="text-xl font-semibold text-[#1E3A2F]">{state.status === 'recovering' ? 'Checking your session…' : 'Unable to verify your session'}</h1>
        <p role="status" className="mt-3 text-sm text-[#57534E]">{state.status === 'recovering' ? 'Please wait while we securely restore your account.' : state.notice}</p>
        {state.status === 'offline' && <div className="mt-5 flex flex-wrap gap-3">
          <button className={sessionPrimary} onClick={() => void authService.restore()}>Retry session recovery</button>
          <button className={sessionSecondary} onClick={() => authService.endLocal()}>Go to sign in</button>
        </div>}
      </div>
    </main>
  );
  return <>
    <ToastHostContext.Provider value={setToastHost}>
      <AccountAvatarProvider key={authService.getSessionId()} avatarUrl={state.user?.avatarUrl}>{children}</AccountAvatarProvider>
    </ToastHostContext.Provider>
    {state.status === 'anonymous' && state.notice && state.noticeKind === 'success' &&
      <AuthToast key={authService.getSessionId() + state.notice} kind="success" title={state.notice} message=""
        source="session-success" dismissLabel="Dismiss sign-out notification" onDismiss={authService.dismissSuccessNotice} />}
    {toastHost ? createPortal(warning, toastHost) : warning}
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
