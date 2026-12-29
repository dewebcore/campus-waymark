import React, { useEffect, useState } from 'react';
import { allowed, topics } from './guide-content';

export const openGuide=(id:string)=>window.dispatchEvent(new CustomEvent('cw-guide',{detail:id}));
export function Help({id}:{id:string}){const name=topics.find(x=>x.id===id)?.title;return <button type="button" className="help-dot" aria-label={'Help: '+name} title={'How to use '+name} onClick={e=>{e.preventDefault();openGuide(id)}}>?</button>}

type Memory={seen:string[];off:boolean};
const key='cw-guide-v1';
const read=():Memory=>{try{const m=JSON.parse(localStorage.getItem(key)||'');if(Array.isArray(m.seen))return m}catch{}return {seen:[],off:false}};

export function Guide({page,roles,hidden}:{page:string;roles:string[];hidden:boolean}){
 const [id,setId]=useState(''),[step,setStep]=useState(0),[memory,setMemory]=useState(read),[missing,setMissing]=useState(false);
 const remember=(next:Memory)=>{setMemory(next);try{localStorage.setItem(key,JSON.stringify(next))}catch{}};
 const topic=topics.find(x=>x.id===id&&allowed(x.who,roles));
 useEffect(()=>{const on=(e:Event)=>{setId((e as CustomEvent<string>).detail);setStep(0)};window.addEventListener('cw-guide',on);return()=>window.removeEventListener('cw-guide',on)},[]);
 // Leaving the feature closes its walkthrough.
 useEffect(()=>{setId(current=>topics.find(x=>x.id===current)?.page===page?current:'')},[page]);
 const anchor=topic?.steps[step]?.[0];
 useEffect(()=>{
  if(!topic)return;let found:Element|null=null,first=true;
  // Panels load late and dialogs open mid walkthrough, so keep looking.
  const mark=()=>{const next=anchor?document.querySelector('[data-guide="'+anchor+'"]'):null;setMissing(!!anchor&&!next);if(next===found)return;found?.classList.remove('guide-target');found=next;found?.classList.add('guide-target');if(found&&(first||anchor==='editor')){first=false;found.scrollIntoView({block:'start',behavior:'smooth'})}};
  mark();const timer=window.setInterval(mark,400);
  const esc=(e:KeyboardEvent)=>{if(e.key==='Escape')setId('')};window.addEventListener('keydown',esc);
  return()=>{clearInterval(timer);window.removeEventListener('keydown',esc);found?.classList.remove('guide-target')};
 },[topic,anchor,step]);
 if(hidden)return null;
 // Offer the most specific unseen introduction for this page, once. Never opens by itself.
 const offer=!memory.off&&!memory.seen.includes(page)?[...topics].filter(x=>x.page===page&&allowed(x.who,roles)).sort((a,b)=>Number(a.who==='all')-Number(b.who==='all'))[0]:undefined;
 const seen=()=>remember({...memory,seen:[...new Set([...memory.seen,page])]});
 const close=()=>{seen();setId('')};
 if(!topic)return offer?<aside className="guide" aria-label="Guidance offer"><strong>{offer.title}</strong><p>{offer.about}</p><div className="guide-actions"><button className="primary" onClick={()=>{seen();openGuide(offer.id)}}>Show me how</button><button onClick={seen}>Don’t show again</button><button onClick={()=>remember({...memory,off:true})}>Turn off all tips</button></div></aside>:null;
 const last=step===topic.steps.length-1;
 return <aside className="guide" role="dialog" aria-label={topic.title+' walkthrough'}>
  <div className="guide-head"><strong>{topic.title}</strong><button aria-label="Close guidance" onClick={close}>×</button></div>
  {step===0&&<p className="meta">{topic.about}</p>}
  <p aria-live="polite">{topic.steps[step][1]}</p>
  {missing&&<p className="meta">That part is not on screen yet. It may need you to sign in, open an item or wait for it to load.</p>}
  <div className="guide-actions"><span className="meta">Step {step+1} of {topic.steps.length}</span>
   {step>0&&<><button onClick={()=>setStep(step-1)}>Back</button><button onClick={()=>setStep(0)}>Restart</button></>}
   {!last&&<button onClick={close}>Skip</button>}
   <button className="primary" onClick={()=>last?close():setStep(step+1)}>{last?'Done':'Next'}</button></div>
 </aside>;
}
