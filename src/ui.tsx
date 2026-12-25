import React, { useCallback, useEffect, useRef, useState } from 'react';

export type ToastKind='success'|'error'|'info';
export function useToasts() {
  const [items,setItems]=useState<{id:number;kind:ToastKind;text:string}[]>([]);
  const dismiss=useCallback((id:number)=>setItems(list=>list.filter(item=>item.id!==id)),[]);
  const push=useCallback((text:string,kind:ToastKind='success')=>{
    const id=Date.now()+Math.random();
    setItems(list=>[...list.slice(-2),{id,kind,text}]);
    // Errors stay longer than confirmations, but never indefinitely: a stuck toast can cover controls.
    window.setTimeout(()=>dismiss(id),kind==='error'?10000:5000);
  },[dismiss]);
  const host=<div className="toasts" role="region" aria-label="Notifications">{items.map(item=>
    <div key={item.id} className={'toast '+item.kind} role={item.kind==='error'?'alert':'status'}><span>{item.text}</span><button type="button" className="text-button" onClick={()=>dismiss(item.id)} aria-label="Dismiss notification">✕</button></div>)}</div>;
  return {push,host};
}

export function Skeleton({rows=3}:{rows?:number}) {
  return <div className="skeleton-list" aria-hidden="true">{Array.from({length:rows},(_,i)=><div className="skeleton-row" key={i}><span className="skeleton skeleton-icon"/><span className="skeleton-lines"><span className="skeleton"/><span className="skeleton short"/></span></div>)}</div>;
}

// Keeps keyboard focus inside a dialog, closes on Escape and returns focus afterwards.
export function useDialogFocus(onClose:()=>void) {
  const ref=useRef<HTMLDivElement>(null),close=useRef(onClose);close.current=onClose;
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null,node=ref.current;
    const focusable=()=>[...(node?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')||[])];
    if(node&&!node.contains(document.activeElement))(focusable()[0]||node).focus();
    const onKey=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.stopPropagation();close.current();return}
      if(event.key!=='Tab')return;
      const items=focusable();if(!items.length)return;
      const first=items[0],last=items[items.length-1];
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
    };
    document.addEventListener('keydown',onKey);
    return()=>{document.removeEventListener('keydown',onKey);previous?.focus?.()};
  },[]);
  return ref;
}

type AskRequest={label:string;confirmOnly:boolean;resolve:(value:string|null)=>void};
// Replacement for window.prompt and window.confirm: accessible, styled, usable on phones.
export function useAsk() {
  const [request,setRequest]=useState<AskRequest|null>(null);
  const ask=useCallback((label:string,confirmOnly=false)=>new Promise<string|null>(resolve=>setRequest({label,confirmOnly,resolve})),[]);
  const finish=(value:string|null)=>{request?.resolve(value);setRequest(null)};
  return {ask,dialog:request&&<AskDialog request={request} onDone={finish}/>};
}
function AskDialog({request,onDone}:{request:AskRequest;onDone:(value:string|null)=>void}) {
  const ref=useDialogFocus(()=>onDone(null));
  return <div className="overlay" onMouseDown={()=>onDone(null)}><div ref={ref} role="dialog" aria-modal="true" aria-label={request.label} className="modal small" onMouseDown={e=>e.stopPropagation()}>
    <form className="form" onSubmit={e=>{e.preventDefault();onDone(request.confirmOnly?'ok':String(new FormData(e.currentTarget).get('answer')||'').trim()||null)}}>
      {request.confirmOnly?<p>{request.label}</p>:<label>{request.label}<input name="answer" required maxLength={500} autoComplete="off"/></label>}
      <div className="form-actions"><button className={request.confirmOnly?'danger':'primary'}>{request.confirmOnly?'Confirm':'Submit'}</button><button type="button" className="text-button" onClick={()=>onDone(null)}>Cancel</button></div>
    </form></div></div>;
}

export function useMedia(query:string) {
  const [matches,setMatches]=useState(()=>window.matchMedia(query).matches);
  useEffect(()=>{const media=window.matchMedia(query),update=()=>setMatches(media.matches);update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update)},[query]);
  return matches;
}

// Password field with a show/hide toggle. Pass aria-label so the field keeps its own accessible name.
export function PasswordInput(props:React.InputHTMLAttributes<HTMLInputElement>) {
  const [visible,setVisible]=useState(false),what=String(props['aria-label']||'password').toLowerCase();
  return <span className="password-row"><input {...props} type={visible?'text':'password'}/><button type="button" className="text-button" aria-pressed={visible} aria-label={(visible?'Hide ':'Show ')+what} onClick={()=>setVisible(v=>!v)}>{visible?'Hide':'Show'}</button></span>;
}
