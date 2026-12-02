import React, { useCallback } from 'react';
import { ArrowLeft, Check } from 'lucide-react';
import { AuthToast } from './AuthToast';
import { authCopy, authRequestMessage } from '../authMessages';
import './LoginCard.css';
import './AuthFlowLayout.css';
export function AuthFlowLayout({children,title,subtitle,steps,step,onNavigateLogin,onNavigateHome,completedThrough = step - 1}: {children:React.ReactNode;title:string;subtitle:string;steps:string[];step:number;onNavigateLogin:()=>void;onNavigateHome:()=>void;completedThrough?:number}) {
return <div className="login-page auth-flow-page relative bg-[#102019] text-[#191C1B] antialiased font-sans">
<video className="fixed inset-0 w-full h-full object-cover z-0" src="/videos/login-hero.mp4" autoPlay muted loop playsInline preload="auto" />
<div className="fixed inset-0 z-0 pointer-events-none bg-gradient-to-r from-[#0B1812]/80 via-[#0B1812]/25 to-transparent" />
<div className="fixed inset-x-0 bottom-0 h-1/3 z-0 pointer-events-none bg-gradient-to-t from-[#0B1812]/75 to-transparent" />
<div className="login-screen relative z-10">
        <header className="login-header flex items-center justify-between" data-purpose="brand-header">
          <a href="/customer-home" className="login-brand flex items-center gap-3 text-white" onClick={event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            onNavigateHome();
          }}>
            <div className="w-11 h-11 rounded-xl bg-white/15 backdrop-blur-md border border-white/25 flex items-center justify-center shadow-lg">
              <svg className="w-5 h-5 text-emerald-100" fill="currentColor" viewBox="0 0 24 24">
                <path d="M4 4h7v7H4V4zm9 0h7v7h-7V4zm-9 9h7v7H4v-7zm9 0h7v7h-7v-7z"></path>
              </svg>
            </div>
            <div>
              <span className="block text-sm font-bold tracking-[0.2em] uppercase leading-tight">RetailSpace</span>
              <span className="block text-[10px] font-medium tracking-wide uppercase text-white/65">Operations Platform</span>
            </div>
          </a>
          <span className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-[10px] font-semibold tracking-wider uppercase text-white">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-300" />
            Online system
          </span>
        </header>

<div className="login-content grid grid-cols-1">
          <section className="hidden lg:block text-white" data-purpose="hero-text">
            <h2 className="text-5xl xl:text-6xl font-bold tracking-tight leading-[1.05] drop-shadow-[0_4px_24px_rgba(0,0,0,0.35)]">
              Retail operations{' '}
              <span className="bg-gradient-to-r from-emerald-200 via-[#CAEADA] to-white bg-clip-text text-transparent">
                precise &amp; optimized.
              </span>
            </h2>
            <p className="mt-6 text-base text-white/75 max-w-xl leading-relaxed">
              Access catalog administration, optimize retail floor layouts, and monitor inventory performance in real time.
            </p>

            <div className="mt-10 grid grid-cols-3 gap-4 max-w-xl">
              {[
                { v: '100%', l: 'Role-based access' },
                { v: 'Instant', l: 'Data synchronization' },
                { v: 'Secure', l: 'Multi-layer protection' }
              ].map((it) => (
                <div key={it.l} className="rounded-2xl bg-white/10 backdrop-blur-xl border border-white/20 px-4 py-4 shadow-[0_8px_30px_rgba(0,0,0,0.25)] hover:bg-white/15 hover:-translate-y-0.5 transition-all duration-300">
                  <div className="text-2xl font-bold leading-none">{it.v}</div>
                  <div className="mt-2 text-[10px] uppercase tracking-wider text-white/65">{it.l}</div>
                </div>
              ))}
            </div>
          </section>

<main className="login-auth-container w-full mx-auto lg:mr-0"><div className="login-card auth-flow-card">
<a href="/login" className="login-back" onClick={event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  onNavigateLogin();
}}><span className="login-back-icon"><ArrowLeft aria-hidden="true" /></span>Back to sign in</a>
<ol className="auth-flow-steps" aria-label="Progress">{steps.map((label,index)=><li key={label} data-completed={index < completedThrough || undefined} aria-current={step===index+1?'step':undefined}><span className="auth-step-circle">{index < completedThrough ? <Check aria-hidden="true"/> : index+1}</span><span className="auth-step-label">{label}</span></li>)}</ol>
<h1>{title}</h1><p className="login-subtitle">{subtitle}</p>{children}
</div></main></div><footer className="login-footer text-xs text-white/60 border-t border-white/10"><p>RetailSpace Operations Platform &copy; 2026 | Smart retail operations platform</p></footer></div></div>;
}
export function AuthFlowFeedback({error,success,onDismiss,errorTitle}: {error:string|null;success:string|null;onDismiss:()=>void;errorTitle:string}) {
 const dismiss=useCallback(onDismiss,[onDismiss]);
 const otpError=error===authRequestMessage('verify',400);
 if(otpError) return <p role="alert" className="auth-flow-otp-error">Unable to verify this code. Try again or request a new code.</p>;
 if(!error&&!success)return null;
 return <AuthToast key={(error||success)!} kind={error?'error':'success'} title={error ? error === authCopy.network ? 'Connection problem' : errorTitle : undefined} message={error === authCopy.network ? 'Unable to connect. Please try again.' : (error||success)!} onDismiss={dismiss}/>;
}
