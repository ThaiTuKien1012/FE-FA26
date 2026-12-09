import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export function F02Dialog({ title, busy, onClose, children, formLayout = false, className = '' }: { title: string; busy: boolean; onClose: () => void; children: React.ReactNode; formLayout?: boolean; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const previous = document.activeElement as HTMLElement | null; ref.current?.showModal(); return () => { ref.current?.close(); previous?.focus(); }; }, []);
  return <dialog ref={ref} aria-label={title} onCancel={e => { e.preventDefault(); if (!busy) onClose(); }} className={'fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] rounded-2xl border border-[#e7e2d8] bg-white text-[#191c1b] shadow-2xl backdrop:bg-[#1e3a2f]/30 '+className+' '+(formLayout?'max-w-2xl overflow-hidden p-0 open:flex open:flex-col':'max-w-xl overflow-y-auto p-6')}>
    <div className={'flex shrink-0 items-center justify-between gap-4 '+(formLayout?'border-b border-[#E7E2D8] px-5 py-4 sm:px-6':'mb-4')}><h2 className="text-xl font-semibold text-[#1E3A2F]">{title}</h2><button type="button" aria-label="Close dialog" disabled={busy} onClick={onClose} className="rounded p-1 focus-visible:outline-2 focus-visible:outline-[#356B54] disabled:opacity-40"><X className="h-5 w-5" /></button></div>
    {children}
  </dialog>;
}
