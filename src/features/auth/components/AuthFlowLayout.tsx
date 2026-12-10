import React, { useCallback, useEffect, useId, useRef } from 'react';
import { ArrowLeft, Check, X } from 'lucide-react';
import { AppWordmark } from '../../../components/common/AppLogo';
import { AuthToast } from './AuthToast';
import { authCopy, authRequestMessage } from '../authMessages';
import './LoginCard.css';
import './AuthFlowLayout.css';
export function AuthFlowLayout({children,title,subtitle,steps,step,onNavigateLogin,onNavigateHome,completedThrough = step - 1,busy = false}: {children:React.ReactNode;title:string;subtitle:string;steps:string[];step:number;onNavigateLogin:()=>void;onNavigateHome:()=>void;completedThrough?:number;busy?:boolean}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.showModal();
    return () => { dialog.current?.close(); document.body.style.overflow = previous; };
  }, []);
  return <dialog ref={dialog} className="login-modal login-page auth-flow-page" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); if (!busy) onNavigateHome(); }}>
    <div className="login-card auth-flow-card">
      <button type="button" className="login-modal-close" aria-label="Close account dialog" disabled={busy} onClick={onNavigateHome}><X size={21} /></button>
      <div className="login-modal-brand"><AppWordmark /></div>
      <a href="/login" className="login-back" aria-disabled={busy} onClick={event => {
        if (busy) { event.preventDefault(); return; }
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault(); onNavigateLogin();
      }}><span className="login-back-icon"><ArrowLeft aria-hidden="true" /></span>Back to sign in</a>
      <ol className="auth-flow-steps" aria-label="Progress">{steps.map((label,index)=><li key={label} data-completed={index < completedThrough || undefined} aria-current={step===index+1?'step':undefined}><span className="auth-step-circle">{index < completedThrough ? <Check aria-hidden="true"/> : index+1}</span><span className="auth-step-label">{label}</span></li>)}</ol>
      <h1 id={titleId}>{title}</h1><p className="login-subtitle">{subtitle}</p>{children}
    </div>
  </dialog>;
}
export function AuthFlowFeedback({error,success,onDismiss,errorTitle}: {error:string|null;success:string|null;onDismiss:()=>void;errorTitle:string}) {
 const dismiss=useCallback(onDismiss,[onDismiss]);
 const otpError=error===authRequestMessage('verify',400);
 if(otpError) return <p role="alert" className="auth-flow-otp-error">Unable to verify this code. Try again or request a new code.</p>;
 if(!error&&!success)return null;
 return <AuthToast key={(error||success)!} kind={error?'error':'success'} title={error ? error === authCopy.network ? 'Connection problem' : errorTitle : undefined} message={error === authCopy.network ? 'Unable to connect. Please try again.' : (error||success)!} onDismiss={dismiss}/>;
}
