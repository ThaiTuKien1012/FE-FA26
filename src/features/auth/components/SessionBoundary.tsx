import { createContext, useContext, useEffect, useLayoutEffect, useState, useSyncExternalStore, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle } from 'lucide-react';
import { AuthToast } from './AuthToast';
import { authService } from '../../../services/authService';
import { SessionDialog, sessionPrimary, sessionSecondary } from '../../../components/common/SessionDialog';
import { AccountAvatarProvider } from '../../../components/common/AccountAvatar';
import { SessionLanguage } from '../../../i18n/LanguageProvider';
import type { Translate } from '../../../i18n/translate';
import { loginErrorFeedback } from '../loginFeedback';
import { logoutToStorefront } from '../logoutToStorefront';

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
  return <SessionLanguage>{t => <Boundary t={t}>{children}</Boundary>}</SessionLanguage>;
}

function Boundary({ t, children }: { t: Translate; children: React.ReactNode }) {
  const state = useSyncExternalStore(authService.subscribe, authService.getSnapshot);
  const [toastHost, setToastHost] = useState<HTMLDialogElement | null>(null);
  useEffect(() => { void authService.restore(); return () => authService.dispose(); }, []);
  useEffect(() => {
    if (state.status === 'authenticated') return authService.startActivity();
  }, [state.status]);
  const storeInactive = state.noticeCode === 'auth.storeInactive';
  const inLogin = toastHost?.classList.contains('login-page') && !toastHost.classList.contains('auth-flow-page');
  const provider = inLogin && window.history.state?.loginFeedbackProvider === 'google' ? 'google' : 'email';
  const accountSessionEnded = state.noticeCode === 'session.gone';
  // Without a code it is the browser's own message, or a sentence from an older tab.
  const notice = state.noticeCode ? t(state.noticeCode) : state.status === 'offline' && t.language !== 'en' ? t('session.verifyFailed') : state.notice;
  const noticeKey = authService.getSessionId() + (state.noticeCode ?? state.notice);
  const inactive = loginErrorFeedback('auth.storeInactive');
  const feedback = storeInactive ? { kind: inactive.kind, title: t(inactive.title), message: t(inactive.message) } : {
    kind: 'warning' as const,
    title: t(accountSessionEnded ? 'session.expiredTitle' : 'session.noticeTitle'),
    message: accountSessionEnded && inLogin ? t('session.signInAgain') : notice,
  };
  const warning = state.status === 'anonymous' && state.notice && state.noticeKind === 'message' ? (
    <AuthToast key={noticeKey} source="session-warning"
      id={inLogin ? `login-${provider}-feedback` : undefined} {...feedback} duration={inLogin && storeInactive ? 6000 : null}
      dismissLabel={t(inLogin ? 'login.dismiss' : 'session.dismiss')} onDismiss={authService.dismissWarningNotice} />
  ) : null;
  if (state.status === 'recovering' || state.status === 'offline') return (
    <main className="flex min-h-dvh items-center justify-center bg-[#FAF8F5] p-5">
      <div className="w-full max-w-md rounded-2xl border border-[#E7E2D8] bg-white p-6">
        <h1 className="text-xl font-semibold text-[#1E3A2F]">{t(state.status === 'recovering' ? 'session.checkingTitle' : 'session.offlineTitle')}</h1>
        <p role="status" className="mt-3 text-sm text-[#57534E]">{state.status === 'recovering' ? t('session.checkingHint') : notice}</p>
        {state.status === 'offline' && <div className="mt-5 flex flex-wrap gap-3">
          <button className={sessionPrimary} onClick={() => void authService.restore()}>{t('session.retry')}</button>
          <button className={sessionSecondary} onClick={() => authService.endLocal()}>{t('session.goToSignIn')}</button>
        </div>}
      </div>
    </main>
  );
  return <>
    <ToastHostContext.Provider value={setToastHost}>
      <AccountAvatarProvider key={authService.getSessionId()} avatarUrl={state.user?.avatarUrl}>{children}</AccountAvatarProvider>
    </ToastHostContext.Provider>
    {state.status === 'anonymous' && state.notice && state.noticeKind === 'success' &&
      <AuthToast key={noticeKey} kind="success" title={notice} message=""
        source="session-success" dismissLabel={t('session.dismissSignOut')} onDismiss={authService.dismissSuccessNotice} />}
    {toastHost ? createPortal(warning, toastHost) : warning}
    {state.status === 'authenticated' && state.attention && <SessionDialog title={t('session.stillThere')}>
      <p className="text-pretty">{t('session.stayHint')}</p>
      {state.notice && <p role="alert" className="mt-3 text-[#7A5A00]">{notice}</p>}
      <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-[#E7E2D8] bg-[#F5F5F2] px-3 py-2.5">
        <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#707973]" />
        <p className="text-pretty text-xs font-medium leading-5 text-[#57534E]">{t('session.unsaved')}</p>
      </div>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row-reverse" aria-busy={state.busy}>
        <button autoFocus disabled={state.busy} className={sessionPrimary} onClick={() => void authService.refresh(true).catch(() => {})}>{t(state.busy ? 'session.checking' : 'session.stay')}</button>
        <button disabled={state.busy} className={sessionSecondary} onClick={() => void logoutToStorefront()}>{t('common.signOut')}</button>
      </div>
    </SessionDialog>}
  </>;
}
