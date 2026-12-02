import {useEffect,useId,useLayoutEffect,useRef,useState,type InputHTMLAttributes,type KeyboardEvent} from 'react';
import {createPortal} from 'react-dom';
import {Clock} from 'lucide-react';
import {validTime} from '../../utils/dateTime';

type Props=Omit<InputHTMLAttributes<HTMLInputElement>,'value'|'onChange'|'type'> & {value:string;onChange:(value:string)=>void};
const nowTime=()=>{const now=new Date();return String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0');};
const pad=(value:number)=>String(value).padStart(2,'0');

export function AppTimePicker({value,onChange,required,disabled,readOnly,className='',id,...props}:Props){
 const uid=useId(),input=useRef<HTMLInputElement>(null),root=useRef<HTMLSpanElement>(null),popup=useRef<HTMLDivElement>(null);
 const [open,setOpen]=useState(false),[pending,setPending]=useState('00:00'),[touched,setTouched]=useState(false);
 const label=props['aria-label']||'time',error=value&&!validTime(value)?'Enter a valid time as HH:mm (00:00 to 23:59).':required&&!value?'Please enter a time.':'';
 const liveError=useRef(error);liveError.current=error;
 const unavailable=()=>disabled||readOnly||input.current?.matches(':disabled');
 const close=(restore=true)=>{setOpen(false);if(restore)input.current?.focus({preventScroll:true});};
 const show=()=>{if(unavailable())return;setPending(validTime(value)?value:nowTime());setOpen(true);};
 const commit=(next:string)=>{if(unavailable())return;onChange(next);};
 useLayoutEffect(()=>{input.current?.setCustomValidity(error);},[error]);
 useEffect(()=>{
  const node=input.current,form=node?.form;
  const guard=(event:Event)=>{if(!node||node.matches(':disabled')||readOnly||!liveError.current)return;event.preventDefault();event.stopImmediatePropagation();setTouched(true);node.focus();node.reportValidity();};
  form?.addEventListener('submit',guard,true);return()=>form?.removeEventListener('submit',guard,true);
 },[readOnly]);
 useEffect(()=>{if(open&&unavailable())close(false);});
 useLayoutEffect(()=>{
  if(!open||!popup.current||!input.current)return;
  const panel=popup.current;
  if(typeof panel.showPopover==='function')panel.showPopover();
  const position=()=>{
   const rect=input.current!.getBoundingClientRect(),width=Math.min(300,window.innerWidth-16);
   panel.style.width=width+'px';
   const height=panel.getBoundingClientRect().height,below=window.innerHeight-rect.bottom-8,above=rect.top-8;
   const top=height<=below?rect.bottom+6:height<=above?rect.top-height-6:Math.max(8,Math.min(rect.bottom+6,window.innerHeight-height-8));
   panel.style.left=Math.max(8,Math.min(rect.left,window.innerWidth-width-8))+'px';panel.style.top=Math.max(8,top)+'px';
  };
  position();
  for(const list of panel.querySelectorAll<HTMLElement>('.app-time-options')){const item=list.querySelector<HTMLElement>('[aria-selected=true]');if(item)list.scrollTop=item.offsetTop-list.clientHeight/2+item.clientHeight/2;}
  panel.querySelector<HTMLElement>('[data-part=hour][aria-selected=true]')?.focus({preventScroll:true});
  const outside=(event:PointerEvent)=>{if(!panel.contains(event.target as Node)&&!root.current?.contains(event.target as Node))close(false);};
  document.addEventListener('pointerdown',outside);window.addEventListener('resize',position);window.addEventListener('scroll',position,true);
  return()=>{if(typeof panel.hidePopover==='function'&&panel.matches(':popover-open'))panel.hidePopover();document.removeEventListener('pointerdown',outside);window.removeEventListener('resize',position);window.removeEventListener('scroll',position,true);};
 },[open]);
 useLayoutEffect(()=>{
  if(!open)return;
  for(const list of popup.current?.querySelectorAll<HTMLElement>('.app-time-options')||[]){const item=list.querySelector<HTMLElement>('[aria-selected=true]');if(item)list.scrollTop=item.offsetTop-list.clientHeight/2+item.clientHeight/2;}
 },[open,pending]);
 const choose=(part:'hour'|'minute',number:number)=>setPending(current=>part==='hour'?pad(number)+current.slice(2):current.slice(0,3)+pad(number));
 const popupKey=(event:KeyboardEvent<HTMLDivElement>)=>{
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();return;}
  if(event.key==='Tab'){
   const controls=[...popup.current!.querySelectorAll<HTMLElement>('button')].filter(el=>el.tabIndex!==-1);
   if(event.shiftKey?event.target===controls[0]:event.target===controls.at(-1)){event.preventDefault();(event.shiftKey?controls.at(-1):controls[0])?.focus();}return;
  }
  const target=event.target as HTMLElement,part=target.dataset.part as 'hour'|'minute'|undefined;if(!part)return;
  let number=Number(target.dataset.number),nextPart=part;
  if(event.key==='ArrowUp')number--;else if(event.key==='ArrowDown')number++;else if(event.key==='Home')number=0;else if(event.key==='End')number=part==='hour'?23:59;
  else if(event.key==='ArrowLeft'||event.key==='ArrowRight'){nextPart=part==='hour'?'minute':'hour';number=Number(pending.split(':')[nextPart==='hour'?0:1]);}else return;
  event.preventDefault();event.stopPropagation();number=Math.max(0,Math.min(nextPart==='hour'?23:59,number));choose(nextPart,number);
  const option=popup.current?.querySelector<HTMLElement>(`[data-part=${nextPart}][data-number="${number}"]`);option?.focus({preventScroll:true});
  if(option){const list=option.parentElement!;list.scrollTop=Math.max(0,option.offsetTop-list.clientHeight/2+option.clientHeight/2);}
 };
 return <span ref={root} className="app-time-field"><span className="app-time-control">
  <input {...props} id={id||uid} ref={input} type="text" inputMode="numeric" placeholder="HH:mm" autoComplete="off" spellCheck={false} required={required} disabled={disabled} readOnly={readOnly} value={value} className={'app-time-input '+className} aria-invalid={Boolean((touched&&error)||props['aria-invalid'])} aria-describedby={[props['aria-describedby'],`${uid}-help`,touched&&error?`${uid}-error`:''].filter(Boolean).join(' ')} onChange={e=>commit(e.target.value)} onInvalid={e=>{setTouched(true);props.onInvalid?.(e);}} onBlur={e=>{setTouched(true);props.onBlur?.(e);}} onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();show();}else if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();close();}props.onKeyDown?.(e);}}/>
  <button type="button" className="app-time-trigger" aria-label={'Open time picker for '+label} aria-haspopup="dialog" aria-expanded={open} aria-controls={open?`${uid}-popup`:undefined} disabled={disabled||readOnly} onClick={e=>{e.preventDefault();open?close():show();}}><Clock size={17} aria-hidden="true"/></button>
 </span><span id={`${uid}-help`} className="sr-only">24-hour time, HH:mm. Arrow Down opens the time picker.</span>{touched&&error&&<span id={`${uid}-error`} role="alert" className="app-time-error">{error}</span>}
 {open&&typeof document!=='undefined'&&createPortal(<div id={`${uid}-popup`} ref={popup} popover="manual" role="dialog" aria-modal="true" aria-label="Select time" className="app-time-popup" onKeyDown={popupKey}>
  <header><h3>Select time</h3><button type="button" onClick={()=>setPending(nowTime())}>Now</button></header>
  <div className="app-time-columns">{(['hour','minute'] as const).map((part,index)=><div key={part}><p id={`${uid}-${part}`}>{part==='hour'?'Hour':'Minute'}</p><div role="listbox" aria-labelledby={`${uid}-${part}`} className="app-time-options" data-column={part}>{Array.from({length:part==='hour'?24:60},(_,number)=>{const selected=Number(pending.split(':')[index])===number;return <button key={number} type="button" role="option" aria-selected={selected} tabIndex={selected?0:-1} data-part={part} data-number={number} onClick={()=>choose(part,number)}>{pad(number)}</button>;})}</div></div>)}</div>
  <p className="app-time-selected" aria-live="polite">Selected time <strong>{pending}</strong></p>
  <footer><button type="button" onClick={()=>close()}>Cancel</button><button type="button" className="app-time-apply" onClick={()=>{commit(pending);setTouched(true);close();}}>Apply</button></footer>
 </div>,input.current?.closest('dialog,[role="dialog"]')||document.body)}
 </span>;
}
