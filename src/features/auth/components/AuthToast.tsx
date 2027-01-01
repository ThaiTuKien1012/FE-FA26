import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { useTranslate } from '../../../i18n/LanguageProvider';
import './AuthToast.css';

interface AuthToastProps {
  id?: string;
  kind: 'error' | 'warning' | 'success';
  title?: string;
  message: string;
  onDismiss: () => void;
  dismissLabel?: string;
  /** Security notices can remain visible until explicitly dismissed. */
  duration?: number | null;
  source?: 'login' | 'session-success' | 'session-warning';
}

export function AuthToast({ id, kind, title, message, onDismiss, dismissLabel, duration = 6000, source = 'login' }: AuthToastProps) {
  const t = useTranslate();
  const progress = useRef<HTMLDivElement>(null);
  const animation = useRef<Animation | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;

  useEffect(() => {
    if (duration === null || !progress.current) return;
    // The bar and dismissal share one clock, including pause/resume.
    const timeline = progress.current.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration, fill: 'forwards' });
    animation.current = timeline;
    timeline.onfinish = onDismiss;
    return () => { timeline.onfinish = null; timeline.cancel(); animation.current = null; };
  }, [duration, onDismiss]);

  useEffect(() => {
    if (paused) animation.current?.pause();
    else animation.current?.play();
  }, [paused, duration, onDismiss]);

  const Icon = kind === 'success' ? CheckCircle2 : AlertCircle;
  return <div id={id} className={`auth-toast auth-toast-${kind} login-error-toast login-error-toast-${kind}`}
    role={kind === 'success' ? 'status' : 'alert'} aria-atomic="true"
    data-login-toast={source === 'login' || undefined} data-session-toast={source === 'session-success' || undefined} data-session-warning={source === 'session-warning' || undefined}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocus={() => setFocused(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
    <Icon aria-hidden="true" className="login-toast-icon" />
    <div className="login-toast-copy">{title && <strong>{title}</strong>}{message && <p>{message}</p>}</div>
    <button type="button" className="login-toast-close" aria-label={dismissLabel ?? t('login.dismiss')} onClick={onDismiss}><X aria-hidden="true" /></button>
    {duration !== null && <div className="auth-toast-progress-track" aria-hidden="true"><div ref={progress} className="auth-toast-progress" /></div>}
  </div>;
}
