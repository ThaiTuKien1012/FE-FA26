import React, { useCallback, useEffect, useId, useRef } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import { AuthModalHeader } from './AuthModalHeader';
import { useSessionToastHost } from './SessionBoundary';
import { AuthToast } from './AuthToast';
import { useTranslate } from '../../../i18n/LanguageProvider';
import type { PlainKey } from '../../../i18n/translate';
import './LoginCard.css';
import './AuthFlowLayout.css';
export function AuthFlowLayout({children,title,subtitle,steps,step,onNavigateLogin,onNavigateHome,completedThrough = step - 1,busy = false}: {children:React.ReactNode;title:PlainKey;subtitle:PlainKey;steps:PlainKey[];step:number;onNavigateLogin:()=>void;onNavigateHome:()=>void;completedThrough?:number;busy?:boolean}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const t = useTranslate();
  useSessionToastHost(dialog);
  const titleId = useId();
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.showModal();
    return () => { dialog.current?.close(); document.body.style.overflow = previous; };
  }, []);
  return <dialog ref={dialog} className="login-modal login-page auth-flow-page" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); if (!busy) onNavigateHome(); }}>
    <div className="login-card auth-flow-card">
      <AuthModalHeader closeLabel={t('auth.closeAccount')} disabled={busy} onClose={onNavigateHome} />
      <a href="/login" className="login-back" aria-disabled={busy} onClick={event => {
        if (busy) { event.preventDefault(); return; }
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault(); onNavigateLogin();
      }}><span className="login-back-icon"><ArrowLeft aria-hidden="true" /></span>{t('auth.backToSignIn')}</a>
      <ol className="auth-flow-steps" aria-label={t('auth.progress')}>{steps.map((label,index)=><li key={label} data-completed={index < completedThrough || undefined} aria-current={step===index+1?'step':undefined}><span className="auth-step-circle">{index < completedThrough ? <Check aria-hidden="true"/> : index+1}</span><span className="auth-step-label">{t(label)}</span></li>)}</ol>
      <h1 id={titleId}>{t(title)}</h1><p className="login-subtitle">{t(subtitle)}</p>{children}
    </div>
  </dialog>;
}
export function AuthFlowFeedback({error,success,onDismiss,errorTitle}: {error:PlainKey|null;success:PlainKey|null;onDismiss:()=>void;errorTitle:PlainKey}) {
 const t=useTranslate();
 const dismiss=useCallback(onDismiss,[onDismiss]);
 if(error==='auth.codeRejected') return <p role="alert" className="auth-flow-otp-error">{t('auth.otpRejected')}</p>;
 if(error) {
  const offline=error==='auth.network';
  return <AuthToast key={error} kind="error" title={t(offline?'auth.connectionTitle':errorTitle)} message={t(offline?'auth.connection':error)} onDismiss={dismiss}/>;
 }
 return success&&<AuthToast key={success} kind="success" message={t(success)} onDismiss={dismiss}/>;
}
