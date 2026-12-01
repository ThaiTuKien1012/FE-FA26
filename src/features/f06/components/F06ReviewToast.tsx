import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle, XCircle, X } from 'lucide-react';

/** One presentation of the existing reviewToast; its expiry remains owned by the dashboard. */
export function F06ReviewToast({message,detailId,onDismiss}:{message:string;detailId:number|null;onDismiss:()=>void}) {
  const [host,setHost]=useState<HTMLElement|null>(null);
  const popup=useRef<HTMLDivElement>(null),lastMessage=useRef(message);
  useEffect(()=>{
    // A popover inside the active modal remains interactive and escapes the modal's clipping.
    setHost(document.querySelector<HTMLDialogElement>('dialog[data-recommendation-detail]')??document.body);
  },[detailId]);
  useEffect(()=>{
    if(message)lastMessage.current=message;
    const node=popup.current;
    // Wait until the parent Details dialog has entered the top layer before raising the toast.
    const timer=setTimeout(()=>{
      if(!node?.isConnected)return;
      if(message)node.showPopover();else if(node.matches(':popover-open'))node.hidePopover();
    },0);
    return()=>clearTimeout(timer);
  },[message,host]);
  const approved=(message||lastMessage.current)==='Recommendation approved.';
  const Icon=approved?CheckCircle:XCircle;
  return host?createPortal(<div ref={popup} popover="manual" role="status" aria-atomic="true" data-f06-review-toast data-kind={approved?'approved':'rejected'} className="f06-review-toast">
    <Icon aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0"/>
    <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{approved?'Recommendation approved':'Recommendation rejected'}</p><p className="mt-1 text-xs leading-5">{approved?'The recommendation is ready for layout design if eligible.':'This recommendation will not be used in layout design.'}</p></div>
    <button type="button" aria-label="Dismiss review notification" onClick={onDismiss} className="-mr-1 -mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-black/5 active:bg-black/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"><X aria-hidden="true" className="h-4 w-4"/></button>
  </div>,host):null;
}
