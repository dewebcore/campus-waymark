import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { actionItems, areas, financePeriodEntries, financeSummary, initialWorkspace, localDate, makeEntry, money, spendingBreakdown, type AccountUser, type Area, type Entry, type Workspace } from './model';
import { PasswordInput, Skeleton, useAsk, useDialogFocus, useMedia, useToasts } from './ui';
import { CommunityPanel } from './communities';
import { AnalyticsPanel, NotificationsPanel, OperatorsPanel, PaymentSettingsPanel, RedeemInvitation } from './operations';
import { StudyWorkspace } from './study';
import { CampusNavigator } from './campus-map';
import { CampusAdmin } from './campus-admin';
import { type CampusLocation } from './map-utils';
import { catalogEntry, relevantCatalog, type CatalogRecord } from './catalog';
import { campusDirectory, directoryEntry, orientationLinks, searchDirectory } from './oau';
import { TurnstileChallenge } from './turnstile';
import { AdminPayments, AdminRecovery, EmailVerification, PaymentsAttention, AssistantPanel, OwnerClaim, PaymentsPanel, RecoveryPanel, entryLink, paymentReturn } from './account';
import { Guide, Help, openGuide } from './guide';
import { FooterLinks, InfoPage, useInfoPage, closeInfo } from './info';
import './style.css';

// One loading bar for every request the app makes. It waits 200ms so quick requests don't flash.
let pending=0,timer=0;
const plainFetch=window.fetch.bind(window);
window.fetch=async(...args)=>{
  if(pending++===0)timer=window.setTimeout(()=>document.documentElement.classList.add('is-loading'),200);
  try{return await plainFetch(...args)}
  finally{if(--pending===0){clearTimeout(timer);document.documentElement.classList.remove('is-loading')}}
};

type Page = 'overview' | Area | 'profile' | 'study';
const names: Record<Page,string> = { overview:'Overview',academic:'Academics',finance:'Finance',campus:'Campus guide',onboarding:'Fresher guide',community:'Community',opportunities:'Opportunities',announcements:'Announcements',actions:'Action centre',profile:'Profile & settings',study:'Study workspace' };
const paths: Record<Page,React.ReactNode> = {
 overview:<><rect x="3" y="3" width="8" height="8" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="3" y="14" width="8" height="7" rx="2"/><rect x="14" y="11" width="7" height="10" rx="2"/></>,
 study:<><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M9 8h6M9 12h4"/></>,
 academic:<><path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v6c4 3 8 3 12 0v-6M22 9v7"/></>,
 finance:<><rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 9h18M15 14h3"/></>,
 campus:<><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15"/></>,
 onboarding:<><path d="M6 3h12v18H6zM9 8h6M9 12h6M9 16h4"/></>,
 community:<><circle cx="9" cy="8" r="3"/><path d="M2 20c0-5 3-7 7-7s7 2 7 7M16 5a3 3 0 0 1 0 6M18 14c3 1 4 3 4 6"/></>,
 opportunities:<><path d="m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z"/></>,
 announcements:<><path d="M3 10v5h4l10 4V5L7 10zM7 15l2 6h4l-2-5M20 9v6"/></>,
 actions:<><rect x="4" y="5" width="16" height="16" rx="3"/><path d="m8 13 3 3 5-7M8 3v4M16 3v4"/></>,
 profile:<><circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 3-8 8-8s8 3 8 8"/></>
};
function Icon({page}:{page:Page}) { return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[page]}</svg> }
function Mark() { return <svg className="mark" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="12" fill="#d3ed91"/><path d="M9 27 18 10l5 10 4-7 5 14H9Z" fill="#173d35"/><path d="m15 27 5-10 5 10" stroke="#d3ed91" strokeWidth="2" fill="none"/></svg> }
function CampusArt() { return <svg className="campus-art" viewBox="0 0 440 210" fill="none" aria-hidden="true">
 <circle cx="319" cy="54" r="43" fill="#d4eb94" opacity=".88"/><path d="M0 172c78-34 112-15 174-22s108-29 266-3v63H0z" fill="#709f77"/>
 <path d="M0 188c101-34 165-18 244-20s131-20 196-12v54H0z" fill="#487d60"/>
 <g stroke="#244e3d" strokeWidth="2" strokeLinejoin="round">
 <path d="M122 150V91l88-24 88 24v60z" fill="#e7d7a9"/><path d="m110 92 100-31 101 31-8 8-93-25-94 25z" fill="#b6905d"/>
 <path d="M142 103h132v48H142z" fill="#f2e5c2"/><path d="M151 107h9v43h-9zM178 107h9v43h-9zM205 107h9v43h-9zM232 107h9v43h-9zM259 107h9v43h-9z" fill="#c8b585"/>
 <path d="M193 151v-25c0-16 31-16 31 0v25" fill="#46745a"/><path d="M131 151h155l13 8H117z" fill="#d4be8a"/>
 <path d="M67 166v-38m-16 12 16 9 17-10M356 153v-47m-18 17 18 12 20-16" strokeWidth="4"/>
 <path d="M44 132c-5-18 10-32 23-30 19-2 31 17 24 33-6 16-40 18-47-3z" fill="#8cba73"/>
 <path d="M329 111c-5-22 10-38 28-38 22-3 37 20 30 41-6 19-51 23-58-3z" fill="#88b574"/>
 </g><path d="M185 163c-17 16-33 29-50 47h98c-8-20-14-33-23-47" fill="#c7b586" opacity=".85"/>
 </svg> }
const blankCategory: Record<Area,string[]> = {
 academic:['Lecture','Assessment','Assignment','Course','Resource','Exam'],finance:['Expense','Income','Budget','Obligation'],campus:['Building','Office','Library','Service','Other'],
 onboarding:['Personal checklist'],community:['Study group','Question','Discussion','Resource','Reply'],opportunities:['Scholarship','Internship','Training','Event','Other'],announcements:['Personal note'],actions:['Task','Reminder']
};
const storageKey = 'campus-waymark-workspace-v1';
const ownerKey = 'campus-waymark-workspace-owner';
// Never merge one account's locally cached planner into another account on a shared device.
function mergeAccount(old:Workspace,user:AccountUser&{entries:Entry[];readNoticeIds:string[]}):Workspace {
 let owner:string|null=null;try{owner=localStorage.getItem(ownerKey);localStorage.setItem(ownerKey,user.id)}catch{}
 const local=owner&&owner!==user.id?{entries:[] as Entry[],readNoticeIds:[] as string[]}:old;
 return {profile:{name:user.name,university:user.university,faculty:user.faculty,department:user.department,level:user.level},
  entries:[...user.entries,...local.entries.filter(mine=>!user.entries.some(remote=>remote.id===mine.id))],
  readNoticeIds:[...new Set([...(user.readNoticeIds||[]),...(local.readNoticeIds||[])])]};
}
const manualQuestion = 'What private phrase did you choose for manual student verification?';
const workerApiOrigin = 'https://campus-waymark-server.dewebcore.workers.dev';
function getApiOrigin() {
 const configured=String(import.meta.env.VITE_API_URL||'').replace(/\/$/,'');
 if(configured)return configured;
 if(window.location.hostname==='dewebcore.github.io'||window.location.hostname==='campus-waymark.pages.dev')return workerApiOrigin;
 return window.location.origin;
}
function load(): Workspace { try { const raw=localStorage.getItem(storageKey); if(raw) { const parsed=JSON.parse(raw); if(parsed.profile && Array.isArray(parsed.entries)) { if(!localStorage.getItem('cw-neutral')){localStorage.setItem('cw-neutral','1');if(parsed.profile.university==='Obafemi Awolowo University')parsed.profile.university='';} return parsed; } } } catch {} return structuredClone(initialWorkspace); }
function App() {
 const [workspace,setWorkspace]=useState<Workspace>(load);
 const [account,setAccount]=useState<AccountUser|null>(null);
 const [accountReady,setAccountReady]=useState(false);
 const [page,setPage]=useState<Page>(entryLink?'profile':paymentReturn?'finance':'overview');
 const info=useInfoPage();
 const [editing,setEditing]=useState<Entry|null>(null);
 const confirmDialog=useAsk();
 const [menu,setMenu]=useState(false);
 const [query,setQuery]=useState('');
 const [categoryFilter,setCategoryFilter]=useState('');
 const [period,setPeriod]=useState<'all'|'week'|'month'>('all');
 const toasts=useToasts(),[showRecovery,setShowRecovery]=useState(entryLink?.kind==='recover'||entryLink?.kind==='verify-email');
 const setNotice=useCallback((text:string)=>{if(text)toasts.push(text,/unable|unavailable|failed|may not persist|not sent/i.test(text)?'error':'success')},[toasts.push]);
 const [sync,setSync]=useState<'local'|'saving'|'saved'|'error'>('local');
 const revRef=useRef(0),dirtyRef=useRef(false),skipDirtyRef=useRef(false),inflightRef=useRef(false),retriesRef=useRef(0),deletedRef=useRef(new Set<string>()),workspaceRef=useRef<Workspace>(null as unknown as Workspace);
 const [retryTick,setRetryTick]=useState(0),[catalogTick,setCatalogTick]=useState(0),[catalogFailed,setCatalogFailed]=useState(false);
 const mobile=useMedia('(max-width:720px)');
 const [updateWorker,setUpdateWorker]=useState<ServiceWorker|null>(null);
 useEffect(()=>{const listen=(event:Event)=>setUpdateWorker((event as CustomEvent<ServiceWorker>).detail);window.addEventListener('waymark-update',listen);return()=>window.removeEventListener('waymark-update',listen)},[]);
 const [catalog,setCatalog]=useState<Entry[]>([]);
 const [connection,setConnection]=useState('Local workspace');
 const [nextOffset,setNextOffset]=useState<number|null>(null);
 const [loadingCatalog,setLoadingCatalog]=useState(false);
 const [universities,setUniversities]=useState<string[]>([]);
 const apiBase=getApiOrigin();
 workspaceRef.current=workspace;
 useEffect(()=>{let current=true;fetch(apiBase+'/api/universities').then(async response=>{if(!response.ok)throw Error();return await response.json() as {items?:{name?:string}[]}}).then(data=>{if(current)setUniversities((data.items||[]).map(item=>String(item.name||'')).filter(Boolean))}).catch(()=>{if(current)setNotice('University list is unavailable. You can still use the local planner.')});return()=>{current=false}},[apiBase]);
 useEffect(()=>{
  let current=true;
  fetch(apiBase+'/api/me',{credentials:'include'}).then(async response=>{
   if(!response.ok)return null;
   return await response.json() as {user:AccountUser&{entries:Entry[];readNoticeIds:string[]}};
  }).then(result=>{
   if(!current)return;
   if(result?.user){
    const user=result.user;
    revRef.current=user.workspaceRev||0;
    setAccount(user);
    setWorkspace(old=>mergeAccount(old,user));
   }
  }).catch(()=>{if(current)setConnection('Account service unavailable')})
   .finally(()=>{if(current)setAccountReady(true)});
  return()=>{current=false};
 },[]);
 // Local first: every change is on this device at once. Signed in changes are then pushed with a
 // revision check, retried with backoff on failure, and merged (never overwritten) on conflict.
 useEffect(()=>{if(!account||!accountReady)return;if(skipDirtyRef.current){skipDirtyRef.current=false;return}dirtyRef.current=true},[workspace]);
 useEffect(()=>{
  if(!account||!accountReady||!dirtyRef.current)return;
  setSync('saving');
  const timer=window.setTimeout(async()=>{
   if(inflightRef.current){setRetryTick(t=>t+1);return}
   inflightRef.current=true;const snapshot=workspaceRef.current;
   try{
    const response=await fetch(apiBase+'/api/workspace',{method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({...snapshot,baseRev:revRef.current})});
    if(response.status===409){
     const remote=await response.json() as {workspaceRev:number;entries:Entry[];readNoticeIds:string[]};
     revRef.current=remote.workspaceRev;
     setWorkspace(w=>({...w,entries:[...remote.entries.filter(r=>!deletedRef.current.has(r.id)&&!w.entries.some(l=>l.id===r.id)),...w.entries],readNoticeIds:[...new Set([...(remote.readNoticeIds||[]),...(w.readNoticeIds||[])])]}));
     setNotice('Merged changes saved from another device.');return;
    }
    if(!response.ok)throw Error();
    const saved=await response.json() as {workspaceRev:number};
    revRef.current=saved.workspaceRev;retriesRef.current=0;
    if(workspaceRef.current===snapshot){dirtyRef.current=false;setSync('saved')}
   }catch{
    setSync('error');
    window.setTimeout(()=>setRetryTick(t=>t+1),Math.min(30000,2000*2**Math.min(retriesRef.current++,4)));
   }finally{inflightRef.current=false}
  },600);
  return()=>window.clearTimeout(timer);
 },[account,accountReady,workspace,retryTick]);
 // Pick up changes made on another device when the tab regains focus, but only when nothing is waiting to upload.
 useEffect(()=>{
  if(!account)return;
  const refresh=async()=>{
   if(document.visibilityState==='hidden')return;
   if(dirtyRef.current){setRetryTick(t=>t+1);return}
   try{
    const response=await fetch(apiBase+'/api/me',{credentials:'include'});if(!response.ok)return;
    const {user}=await response.json() as {user:AccountUser&{entries:Entry[];readNoticeIds:string[]}};
    if((user.workspaceRev||0)>revRef.current&&!dirtyRef.current){revRef.current=user.workspaceRev||0;skipDirtyRef.current=true;setWorkspace(w=>({profile:{...w.profile,name:user.name,faculty:user.faculty,department:user.department,level:user.level},entries:user.entries,readNoticeIds:user.readNoticeIds||[]}));setNotice('Updated from your account.')}
   }catch{}
  };
  document.addEventListener('visibilitychange',refresh);window.addEventListener('online',refresh);
  return()=>{document.removeEventListener('visibilitychange',refresh);window.removeEventListener('online',refresh)};
 },[account?.id,apiBase]);
 useEffect(()=>{try {localStorage.setItem(storageKey,JSON.stringify(workspace));} catch {setNotice('Storage is unavailable. Changes may not persist.');}},[workspace]);
 const catalogUrl=(offset:number)=>{
  const base=getApiOrigin();
  const params=new URLSearchParams({university:workspace.profile.university,offset:String(offset),q:query});
  if (areas.includes(page as Area)) params.set('area',page);
  return base+'/api/catalog?'+params;
 };
 const decodeCatalog=(records:CatalogRecord[])=>relevantCatalog(records,workspace.profile,new Date().toISOString().slice(0,10))
   .map(catalogEntry).filter((e):e is Entry=>e!==null);
 useEffect(()=>{
  if (!import.meta.env.PROD && !import.meta.env.VITE_API_URL) return;
  let current=true;
  setCatalog([]);setNextOffset(null);setLoadingCatalog(true);setCatalogFailed(false);
  const timer=window.setTimeout(()=>{
   fetch(catalogUrl(0)).then(r=>{if(!r.ok) throw Error();return r.json() as Promise<{items:CatalogRecord[];nextOffset:number|null}>})
    .then(d=>{if(current){setCatalog(decodeCatalog(d.items));setNextOffset(d.nextOffset);setConnection('Catalog connected')}})
    .catch(()=>{if(current){setConnection('Catalog unavailable');setCatalogFailed(true)}})
    .finally(()=>{if(current)setLoadingCatalog(false)});
  },200);
  return()=>{current=false;window.clearTimeout(timer)};
 },[workspace.profile.university,workspace.profile.faculty,workspace.profile.department,page,query,catalogTick]);
 const loadMore=async()=>{
  if(nextOffset===null||loadingCatalog)return;
  setLoadingCatalog(true);
  try{
   const r=await fetch(catalogUrl(nextOffset));if(!r.ok)throw Error();
   const d=await r.json() as {items:CatalogRecord[];nextOffset:number|null};
   setCatalog(old=>[...old,...decodeCatalog(d.items)]);setNextOffset(d.nextOffset);
  }catch{setNotice('Unable to load more catalog entries. Please try again.');}
  finally{setLoadingCatalog(false)}
 };
 const go=(p:Page)=>{closeInfo();setPage(p);setMenu(false);setQuery('');setCategoryFilter('');setNotice(''); window.scrollTo(0,0)};
 const all=useMemo(()=>[...workspace.entries,...catalog.filter(c=>!workspace.entries.some(e=>e.catalogId===c.id))],[workspace.entries,catalog]);
 const actions=actionItems(workspace.entries);
 const summary=financeSummary(workspace.entries);
 const periodEntries=financePeriodEntries(workspace.entries,period);
 const periodSummary=financeSummary(periodEntries);
 const spending=spendingBreakdown(periodEntries);
 const showOau=workspace.profile.university.trim().toLowerCase()==='obafemi awolowo university';
 const directoryResults=showOau?searchDirectory(campusDirectory,query,categoryFilter):[];
 const save=(entry:Entry)=>{setWorkspace(w=>({...w,entries:w.entries.some(e=>e.id===entry.id)?w.entries.map(e=>e.id===entry.id?entry:e):[...w.entries,entry]}));setEditing(null);setNotice('Saved to your workspace.');};
 const change=(id:string,status:string)=>{setWorkspace(w=>({...w,entries:w.entries.map(e=>e.id===id?{...e,status,snoozedUntil:undefined}:e)}));setNotice('Updated your workspace.')};
 const snooze=(id:string)=>{const next=new Date();next.setDate(next.getDate()+1);setWorkspace(w=>({...w,entries:w.entries.map(e=>e.id===id?{...e,snoozedUntil:next.toISOString().slice(0,10)}:e)}));setNotice('Reminder snoozed until tomorrow.')};
 const remove=(id:string)=>{workspace.entries.filter(e=>e.id===id||e.parentId===id).forEach(e=>deletedRef.current.add(e.id));setWorkspace(w=>({...w,entries:w.entries.filter(e=>e.id!==id&&e.parentId!==id)}));setEditing(null);setNotice('Entry removed.')};
 const saveCatalog=(e:Entry)=>{
  const id=crypto.randomUUID();
  const copy={...e,id,catalogId:e.id,status:'Open',progress:e.area==='opportunities'?'Saved':undefined};
  setWorkspace(w=>({...w,entries:[...w.entries.map(r=>r.parentId===e.id?{...r,parentId:id}:r),copy]}));
  setNotice('Saved to your workspace.');
 };
 const readNotice=(id:string)=>{setWorkspace(w=>({...w,readNoticeIds:[...new Set([...(w.readNoticeIds||[]),id])]}))};
 const unread=catalog.filter(e=>e.area==='announcements'&&!workspace.readNoticeIds?.includes(e.catalogId||e.id));
 const highlights=catalog.filter(e=>['announcements','opportunities','academic'].includes(e.area)).slice(0,3);
 const add=(area:Area)=>setEditing(makeEntry(area,{category:blankCategory[area][0]}));
 const nav=(p:Page)=><button key={p} className={'nav-item '+(page===p?'active':'')} onClick={()=>go(p)}><Icon page={p}/><span>{names[p]}</span>{p==='actions'&&actions.length>0&&<b className="nav-count">{actions.length}</b>}</button>;
 const displayEntries=page in blankCategory ? all.filter(e=>e.area===page && !e.parentId && (!categoryFilter||e.category===categoryFilter) && (!query || (e.title+' '+e.detail+' '+e.category+' '+(e.group||'')).toLowerCase().includes(query.toLowerCase()))).sort((a,b)=>page==='academic'?(a.date||'9999').localeCompare(b.date||'9999')||(a.time||'').localeCompare(b.time||''):0) : [];
 const personal=(e:Entry)=>workspace.entries.some(x=>x.id===e.id);
 const row=(e:Entry)=><div className="entry" key={e.id}><div className="entry-icon"><Icon page={e.area}/></div><div className="entry-body"><div className="entry-top"><strong>{e.title}</strong><span className="pill">{personal(e)?e.status:e.verification||'Unverified'}</span></div><p>{e.detail || e.category}</p>{e.eligibility&&<p>Eligibility · {e.eligibility}</p>}<div className="meta">{[e.category,e.group,e.date,e.time,e.area==='finance'?money(e.amount):'',e.progress,e.updatedAt?'Updated '+e.updatedAt.slice(0,10):''].filter(Boolean).join(' · ')}{e.source && <a href={/^https?:\/\//i.test(e.source)?e.source:undefined} target="_blank" rel="noreferrer"> · Source</a>}</div>
 {!personal(e)&&<div className="row-actions"><button onClick={()=>saveCatalog(e)}>Save to workspace</button>{e.area==='announcements'&&<button onClick={()=>readNotice(e.id)}>{workspace.readNoticeIds?.includes(e.id)?'Read':'Mark as read'}</button>}</div>}
 {personal(e)&&<div className="row-actions"><button onClick={()=>setEditing(e)}>Edit</button>{!['Completed','Dismissed'].includes(e.status)&&<><button onClick={()=>change(e.id,'Completed')}>Complete</button><button onClick={()=>snooze(e.id)}>Snooze</button></>}{(e.area==='actions'||e.area==='onboarding')&&<button onClick={()=>change(e.id,'Dismissed')}>Dismiss</button>}{e.area==='announcements'&&e.catalogId&&<button onClick={()=>readNotice(e.catalogId!)}>{workspace.readNoticeIds?.includes(e.catalogId)?'Read':'Mark as read'}</button>}</div>}
 {e.area==='community'&&!e.parentId&&<div className="thread">
  {workspace.entries.filter(r=>r.parentId===e.id).map(r=><div className="reply" key={r.id}><p>{r.detail||r.title}</p><button className="text-button" onClick={()=>setEditing(r)}>Edit reply</button></div>)}
 </div>}
 </div></div>;
 return <div className="shell">
 <header className="mobile-bar"><button onClick={()=>setMenu(!menu)} aria-label="Toggle navigation" aria-expanded={menu}>☰</button><Mark/><strong>Campus Waymark</strong></header>
 {menu&&<button className="scrim" aria-label="Close navigation" onClick={()=>setMenu(false)}/>}
 <aside className={'sidebar '+(menu?'shown':'')} {...(mobile&&!menu?{inert:''} as object:{})}><div className="brand"><Mark/><div><strong>Campus Waymark</strong><small>STUDENT WORKSPACE</small></div></div>
 <div className="nav-label">WORKSPACE</div><nav data-guide="menu">{(['overview','actions','study','academic','finance'] as Page[]).map(nav)}</nav>
 <div className="nav-label">EXPLORE</div><nav>{(['campus','onboarding','community','opportunities','announcements'] as Page[]).map(nav)}</nav>
 <div className="side-bottom">{nav('profile')}<a data-guide="help" className="nav-item" href="#help" onClick={()=>setMenu(false)}>? Help centre</a><div className="side-note" role="status"><span className={'dot '+(sync==='error'?'bad':sync==='saving'||!accountReady?'busy':'')}/><span>{!accountReady?'Checking your account…':account?(sync==='saving'?'Saving to your account…':sync==='error'?'Not synced yet. Saved on this device.':'Synced to your account'):'Saved on this device'}{sync==='error'&&<> <button className="text-button" onClick={()=>setRetryTick(t=>t+1)}>Retry</button></>}<small>{connection}</small></span></div></div></aside>
 <main>{!account&&!info&&<section data-guide="university" className="panel"><form className="form" onSubmit={e=>e.preventDefault()}><label>{workspace.profile.university?'Your university':'Campus Waymark serves universities across Nigeria. Find yours'}<select value={universities.includes(workspace.profile.university)?workspace.profile.university:''} onChange={e=>{const university=e.target.value;setWorkspace(w=>({...w,profile:{...w.profile,university}}))}}><option value="">Select your university</option>{universities.map(u=><option key={u} value={u}>{u}</option>)}</select><span className="meta">Not listed? Your university has not joined Campus Waymark yet.</span></label></form></section>}<div className="topbar"><div className="breadcrumb">Workspace <span>/</span> <b>{names[page]}</b></div><div className="top-actions"><button className="text-button" onClick={()=>go('announcements')}>Notices{unread.length?' · '+unread.length:''}</button><button className="avatar" onClick={()=>go('profile')} aria-label="Open profile">{workspace.profile.name.charAt(0).toUpperCase()}</button></div></div>
 <div className="topline" role="progressbar" aria-label="Loading" hidden={accountReady&&!loadingCatalog&&sync!=='saving'}/>
 <div className="content">
 {info?<InfoPage id={info} roles={account?.roles||[]} start={t=>{go(t.page as Page);setTimeout(()=>openGuide(t.id))}}/>:page==='overview'?<>
 <section className="hero"><div className="hero-copy"><div className="eyebrow light">YOUR STUDENT WORKSPACE</div><h1>Welcome, {workspace.profile.name}.<Help id="start"/></h1><p>Your university experience, connected. Keep your plans, priorities and campus life in one place.</p><button className="hero-button" onClick={()=>go('actions')}>Open action centre <span>→</span></button></div><CampusArt/></section>
 <div className="section-head"><div><div className="eyebrow">YOUR WORKSPACE</div><h2>At a glance</h2></div><button className="text-button" onClick={()=>go('profile')}>Edit profile →</button></div>
 <div className="stats"><button onClick={()=>go('actions')}><span className="stat-icon"><Icon page="actions"/></span><small>Open actions</small><strong>{actions.length}</strong><em>View priorities →</em></button>
 <button onClick={()=>go('academic')}><span className="stat-icon gold"><Icon page="academic"/></span><small>Academic entries</small><strong>{workspace.entries.filter(e=>e.area==='academic').length}</strong><em>Open planner →</em></button>
 <button onClick={()=>go('finance')}><span className="stat-icon blue"><Icon page="finance"/></span><small>Planned balance</small><strong>{money(summary.remaining)}</strong><em>View finance →</em></button></div>
 <div className="dashboard-grid"><section className="panel"><div className="panel-head"><h3>Priority actions</h3><button className="text-button" onClick={()=>go('actions')}>View all →</button></div>{actions.length?actions.slice(0,4).map(row):<div className="empty">No open actions. Add a task or explore the fresher guide.</div>}</section>
 <section className="panel"><div className="panel-head"><h3>Quick access</h3></div>{(['academic','campus','opportunities','community'] as Area[]).map(p=><button className="quick" key={p} onClick={()=>go(p)}><span className="entry-icon"><Icon page={p}/></span><strong>{names[p]}</strong><span>→</span></button>)}</section></div>
 {loadingCatalog&&!highlights.length&&<section className="panel directory-list" aria-busy="true"><div className="panel-head"><h3>From your campus</h3></div><Skeleton rows={2}/></section>}
 {highlights.length>0&&<section className="panel directory-list"><div className="panel-head"><h3>From your campus</h3><span className="meta">Matched to your profile</span></div>{highlights.map(row)}</section>}
 </>:page==='study'?<><div className="eyebrow">STUDY WORKSPACE</div><h1>Study workspace<Help id="study"/></h1><p className="sub">Keep your course materials in one place, turn them into summaries, flashcards and practice questions, and ask questions grounded in your own notes.</p>
 <div data-guide="study"><StudyWorkspace apiBase={apiBase} account={account} toast={toasts.push} onUpgrade={()=>go('finance')}/></div></>:page==='profile'?<><div className="eyebrow">WORKSPACE</div><h1>Profile & settings<Help id="account"/></h1><p className="sub">{account?'Your account syncs planner data to Campus Waymark.':'Create an account to save your planner across devices.'}</p>
 <div data-guide="account"><AccountPanel account={account} profile={workspace.profile} universities={universities} onForgot={()=>setShowRecovery(true)} onAuthenticated={user=>{
  revRef.current=user.workspaceRev||0;setAccount(user);setWorkspace(old=>mergeAccount(old,user));setAccountReady(true);setNotice('Signed in. Your workspace is syncing.');
 }} onLogout={async()=>{
  await fetch(apiBase+'/api/auth/logout',{method:'POST',credentials:'include'});setAccount(null);dirtyRef.current=false;revRef.current=0;setSync('local');setNotice('You are signed out. This browser keeps its local workspace.');
 }}/></div>
 {account&&(account.roles||[]).some(role=>['platform_admin','university_admin','moderator'].includes(role))&&<AdminConsole apiBase={apiBase} roles={account.roles||[]} universities={universities}/>}
 {account&&<PasswordChangeForm apiBase={apiBase}/>}
 {account&&<EmailVerification apiBase={apiBase}/>}
 {account&&<RedeemInvitation apiBase={apiBase}/>}
 {((!account&&showRecovery)||entryLink?.kind==='verify-email')&&<RecoveryPanel apiBase={apiBase}/>}
 {account&&<AssistantPanel apiBase={apiBase}/>}
 {entryLink?.kind==='owner-claim'&&<OwnerClaim apiBase={apiBase}/>}
 <div data-guide="profile"><ProfileForm profile={workspace.profile} lockedUniversity={!!account} universities={universities} onSave={profile=>{setWorkspace(w=>({...w,profile}));setNotice('Profile saved.')}}/></div></>:
 <><div className="eyebrow">STUDENT WORKSPACE</div><div className="page-title"><h1>{names[page]}<Help id={page}/></h1>{page!=='community'&&<button data-guide="add" className="primary" onClick={()=>add(page)}>+ Add entry</button>}</div>
 <p className="sub">{descriptions[page]}</p>
 {page==='finance'&&<div data-guide="payments"><PaymentsPanel apiBase={apiBase} signedIn={!!account}/></div>}
 {page==='finance'&&<><div className="period-control"><label>Summary period <select value={period} onChange={e=>setPeriod(e.target.value as typeof period)}><option value="all">All time</option><option value="week">This week</option><option value="month">This month</option></select></label></div>
 <div className="stats finance-stats">{[['Income',periodSummary.income],['Spent',periodSummary.spent],['After obligations',periodSummary.projected]].map(([label,n])=><div className="stat" key={String(label)}><small>{label}</small><strong>{money(Number(n))}</strong></div>)}</div>
 {period!=='all'&&<p className="meta">Only dated financial entries are included in this period.</p>}
 {periodSummary.budget>0&&<div className="progress">Budget used · {money(periodSummary.spent)} of {money(periodSummary.budget)}<progress className="budget-progress" max={periodSummary.budget} value={periodSummary.spent}/></div>}
 {periodSummary.projected<0&&<div role="status" className="notice">Your expenses and outstanding obligations exceed recorded income by {money(-periodSummary.projected)}.</div>}
 {spending.length>0&&<section className="panel breakdown"><h3>Spending by category</h3>{spending.map(([category,amount])=><div key={category}><span>{category}</span><strong>{money(amount)}</strong></div>)}</section>}</>}
 {page==='academic'&&<section data-guide="schedule" className="panel timetable"><div className="panel-head"><h3>Upcoming schedule</h3><span className="meta">From your planner</span></div>
 {workspace.entries.filter(e=>e.area==='academic'&&e.date>=localDate()&&e.status==='Open'&&['Lecture','Assessment','Assignment','Exam'].includes(e.category)).sort((a,b)=>a.date.localeCompare(b.date)||(a.time||'').localeCompare(b.time||'')).slice(0,5).map(row)}
 {!workspace.entries.some(e=>e.area==='academic'&&e.date>=localDate()&&e.status==='Open'&&['Lecture','Assessment','Assignment','Exam'].includes(e.category))&&<div className="empty">Add a dated lecture or assessment to see it here.</div>}</section>}
 {page==='onboarding'&&<div className="progress">Checklist progress · {workspace.entries.filter(e=>e.area==='onboarding'&&e.status==='Completed').length} of {workspace.entries.filter(e=>e.area==='onboarding').length} completed</div>}
 {page==='onboarding'&&showOau&&<section className="panel directory-list"><div className="panel-head"><h3>OAU orientation sources</h3></div>{orientationLinks.map(link=><a className="quick" href={link.source} target="_blank" rel="noreferrer" key={link.title}><strong>{link.title}</strong><span>↗</span></a>)}</section>}
 {page==='actions'&&<section className="panel"><div className="panel-head"><h3>Connected priorities</h3></div>{actions.length?actions.map(row):<div className="empty">Your action centre is clear.</div>}</section>}
 {page==='community'&&<div data-guide="community"><CommunityPanel apiBase={apiBase} account={account} toast={toasts.push}/></div>}
 {(page!=='community'||displayEntries.length>0)&&<><div className="list-head"><h3>{page==='actions'?'Your tasks':page==='community'?'Your saved notes':'Entries'}</h3><div data-guide="filters" className="list-filters"><select aria-label="Filter by category" value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}><option value="">All categories</option>{[...new Set([...blankCategory[page],...all.filter(e=>e.area===page).map(e=>e.category),...(page==='campus'&&showOau?campusDirectory.map(e=>e.category):[])])].map(c=><option key={c}>{c}</option>)}</select><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search entries" aria-label="Search entries"/></div></div>
 {page==='campus'&&!workspace.profile.university&&<div className="notice" role="status">Select your university to see campus information.</div>}
 {page==='campus'&&workspace.profile.university&&<div data-guide="map"><CampusNavigator apiBase={apiBase} university={workspace.profile.university} onSave={(l:CampusLocation)=>save(makeEntry('campus',{title:l.name,category:'Building',detail:(l.description||'')+(l.verified?'':' (unverified location)'),source:'',catalogId:'campus-location-'+l.id,verification:l.verified?'Verified by your university':'Unverified location'}))}/></div>}
 {page==='campus'&&showOau&&<section className="panel directory-list"><div className="panel-head"><h3>OAU directory</h3><span className="meta">{directoryResults.length} results</span></div>
 {directoryResults.length?directoryResults.map(item=><div className="entry" key={item.id}><div className="entry-icon"><Icon page="campus"/></div><div className="entry-body"><strong>{item.title}</strong><p>{item.detail}</p><div className="meta">{item.category} · <a href={item.source} target="_blank" rel="noreferrer">OAU source ↗</a></div><div className="row-actions"><button disabled={workspace.entries.some(e=>e.catalogId===item.id)} onClick={()=>save(directoryEntry(item))}>{workspace.entries.some(e=>e.catalogId===item.id)?'Saved':'Save to workspace'}</button></div></div></div>):<div className="empty">No directory matches.</div>}</section>}
 <section className="panel">{displayEntries.length?displayEntries.map(row):<div className="empty">{query||categoryFilter?'No entries match your search.':'No entries yet. Add an entry to start organising this area.'}</div>}</section></>}
 {page==='actions'&&<NotificationsPanel apiBase={apiBase} signedIn={!!account}/>}
 {page==='actions'&&<PaymentsAttention apiBase={apiBase} signedIn={!!account}/>}
 {loadingCatalog&&<div role="status" aria-label="Loading catalog"><Skeleton rows={2}/></div>}
 {catalogFailed&&<div className="notice" role="alert">Campus content could not be loaded. Your own entries are unaffected. <button className="text-button" onClick={()=>setCatalogTick(t=>t+1)}>Retry</button></div>}
 {nextOffset!==null&&<button className="text-button load-more" onClick={loadMore} disabled={loadingCatalog}>Load more catalog entries</button>}
 </>}
 {updateWorker&&<div className="notice" role="status" style={{position:'fixed',left:12,right:12,bottom:12,zIndex:50}}>A new version of Campus Waymark is ready. <button className="text-button" onClick={()=>applyUpdate(updateWorker)}>Reload now</button></div>}
 {toasts.host}
 <Guide page={info?'info':page} roles={account?.roles||[]} hidden={!accountReady}/>
 <footer><FooterLinks/>Campus Waymark · Built for students across Nigeria · build {typeof __BUILD_ID__==='string'?__BUILD_ID__:'dev'}</footer>
 </div></main>
 {editing&&<EntryEditor entry={editing} onSave={save} onClose={()=>setEditing(null)} onRemove={id=>void confirmDialog.ask('Remove this entry? This cannot be undone.',true).then(ok=>{if(ok)remove(id)})} existing={personal(editing)}/>}
 {confirmDialog.dialog}
 </div>
}
const descriptions: Record<Area,string> = {
 academic:'Organise courses, lectures, assessments, resources and important dates.',
 finance:'Track your own budgets, expenses and obligations. Figures are personal estimates.',
 campus:'Explore the map configured for your university, browse available campus information, and save useful places to your workspace.',
 onboarding:'Track your personal onboarding tasks. Confirm formal requirements with the university.',
 community:'Join course, faculty, department and study group communities at your university and take part in discussions.',
 opportunities:'Save opportunities and track deadlines using their original sources.',
 announcements:'Keep important notices and their sources together.',
 actions:'Review tasks generated from your planner and manage personal reminders.'
};
function AccountPanel({account,profile,universities,onAuthenticated,onLogout,onForgot}:{account:AccountUser|null;profile:Workspace['profile'];universities:string[];onForgot:()=>void;onAuthenticated:(user:AccountUser&{entries:Entry[];readNoticeIds:string[]})=>void;onLogout:()=>Promise<void>}) {
 const [mode,setMode]=useState<'login'|'register'|'verify'>('login'),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[token,setToken]=useState(''),[challengeVersion,setChallengeVersion]=useState(0),[challenge,setChallenge]=useState(false);
 const needsWidget=mode!=='login'||challenge;
 const [selectedUniversity,setSelectedUniversity]=useState(profile.university);
 useEffect(()=>setSelectedUniversity(profile.university),[profile.university]);
 useEffect(()=>{if(universities.length&&!universities.includes(selectedUniversity))setSelectedUniversity(universities[0])},[universities,selectedUniversity]);
 const apiBase=getApiOrigin();
 if(account)return <section className="panel account-card"><div><span className="pill">Signed in</span><h2>{account.name}</h2><p>{account.email}</p><p className="meta">{account.university} · {account.department||'Department not set'}</p></div><button className="danger" onClick={()=>void onLogout()}>Sign out</button></section>;
 const submit=async(event:React.FormEvent<HTMLFormElement>)=>{
  event.preventDefault();setBusy(true);setError('');setMessage('');const form=new FormData(event.currentTarget),email=String(form.get('email')||'');
  if(needsWidget&&!token){setError('Complete the security check first.');setBusy(false);return}
  // Signing in carries no challenge unless the server has seen suspicious activity.
  const payload:Record<string,string>={email};if(token)payload.turnstileToken=token;
  let endpoint='login';
  if(mode==='login')payload.password=String(form.get('password')||'');
  if(mode==='register'){endpoint='register';Object.assign(payload,{password:String(form.get('password')||''),name:String(form.get('name')||''),faculty:String(form.get('faculty')||''),department:String(form.get('department')||''),level:String(form.get('level')||''),university:selectedUniversity,securityQuestion:manualQuestion,securityAnswer:String(form.get('securityAnswer')||'')})}
  if(mode==='verify'){endpoint='verification/check';Object.assign(payload,{securityQuestion:manualQuestion,securityAnswer:String(form.get('securityAnswer')||'')})}
  try{
   const response=await fetch(apiBase+'/api/auth/'+endpoint,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
   const result=await response.json() as {user?:AccountUser&{entries:Entry[];readNoticeIds:string[]};verification?:{message:string};error?:string;challengeRequired?:boolean};
   if(mode==='login'&&(response.status===428||result.challengeRequired))setChallenge(true);
   if(mode==='register'&&response.status===202&&result.verification){setMessage(result.verification.message);setMode('verify');return}
   if(mode==='verify'&&response.status===202&&result.verification){setMessage(result.verification.message);return}
   if(!response.ok||!result.user)throw Error(result.error||'Unable to sign in.');onAuthenticated(result.user);
  }catch(e){setError(e instanceof Error?e.message:'Account service unavailable.');}
  finally{setBusy(false);setToken('');setChallengeVersion(v=>v+1);}
 };
 const challengeAction=mode==='verify'?'manual-check':mode;
 return <section className="panel account-panel"><div className="panel-head"><h2>{mode==='login'?'Sign in':mode==='register'?'Create your student account':'Manual verification check'}</h2><span className="meta">Private planner sync</span></div>
 <form className="form" onSubmit={submit}>
 {mode==='register'&&<><label>University<select name="university" required value={universities.includes(selectedUniversity)?selectedUniversity:''} onChange={e=>setSelectedUniversity(e.target.value)}><option value="" disabled>Select your university</option>{universities.map(name=><option key={name} value={name}>{name}</option>)}</select>{universities.length===0&&<span className="meta">University options could not load. Try again when online.</span>}</label><label>Full name<input name="name" required maxLength={100}/></label><label>Faculty<input name="faculty" required maxLength={160} defaultValue={profile.faculty}/></label><label>Department<input name="department" required maxLength={160} defaultValue={profile.department}/></label><label>Academic level<input name="level" required maxLength={40} defaultValue={profile.level}/></label></>}
 <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254}/></label>
 {mode!=='verify'&&<label>Password<PasswordInput aria-label="Password" name="password" autoComplete={mode==='login'?'current-password':'new-password'} required minLength={mode==='register'?12:1} maxLength={128}/>{mode==='register'&&<span className="meta">Use at least 12 characters.</span>}</label>}
 {mode!=='login'&&<label>{manualQuestion}<PasswordInput aria-label={manualQuestion} name="securityAnswer" autoComplete="new-password" required minLength={12} maxLength={128}/><span className="meta">Use a unique phrase, not a biographical fact. It is hashed and used only as one manual review signal; it cannot approve or unlock an account.</span></label>}
 {needsWidget&&<TurnstileChallenge key={mode+challengeVersion} apiBase={apiBase} action={challengeAction} onToken={setToken}/>}
 {message&&<div className="notice" role="status">{message}</div>}{error&&<div className="notice" role="alert">{error}</div>}
 <button className="primary" aria-busy={busy} disabled={busy||(needsWidget&&!token)||(mode==='register'&&universities.length===0)}>{busy?'Working…':mode==='login'?'Sign in':mode==='register'?'Submit for manual review':'Check verification details'}</button>
 <button className="text-button" type="button" onClick={()=>{setError('');setMessage('');setToken('');setMode(mode==='login'?'register':'login')}}>{mode==='login'?'New here? Create an account':'Back to sign in'}</button>
 {mode==='login'&&<button className="text-button" type="button" onClick={()=>{setError('');setMessage('');setMode('verify')}}>Check manual verification</button>}
 {mode==='login'&&<button className="text-button" type="button" onClick={onForgot}>Forgot your password?</button>}
 <p className="meta">Registration requires a manual student check by your university administrator.</p>
 </form></section>;
}
function PasswordChangeForm({apiBase}:{apiBase:string}) {
 const [message,setMessage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const submit=async(e:React.FormEvent<HTMLFormElement>)=>{
  e.preventDefault();const form=e.currentTarget,values=new FormData(form);setBusy(true);setError('');setMessage('');
  try{
   const response=await fetch(apiBase+'/api/auth/password/change',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({currentPassword:values.get('currentPassword'),newPassword:values.get('newPassword')})});
   const data=await response.json() as {error?:string;message?:string};
   if(!response.ok)throw Error(data.error||'Unable to change password.');
   setMessage(data.message||'Password changed. Other devices were signed out.');form.reset();
  }catch(e){setError(e instanceof Error?e.message:'Unable to change password.')}finally{setBusy(false)}
 };
 return <section className="panel account-panel"><div className="panel-head"><h2>Password</h2><span className="meta">Change your account password</span></div><form className="form" onSubmit={submit}><label>Current password<PasswordInput aria-label="Current password" name="currentPassword" autoComplete="current-password" required maxLength={128}/></label><label>New password<PasswordInput aria-label="New password" name="newPassword" autoComplete="new-password" required minLength={12} maxLength={128}/><span className="meta">Use at least 12 characters.</span></label>{message&&<div className="notice" role="status">{message}</div>}{error&&<div className="notice" role="alert">{error}</div>}<button className="primary" aria-busy={busy} disabled={busy}>{busy?'Saving…':'Change password'}</button></form></section>;
}
type VerificationRequest={request_id:string;user_id:string;name:string;email:string;faculty:string;department:string;level:string;university:string;security_question_passed_at:string;submitted_at:string};
type ContentReport={id:string;target_type:string;target_id:string;reason:string;status:string;created_at:string;reporter:string;university:string;target_content:string};
function AdminConsole({apiBase,roles,universities}:{apiBase:string;roles:string[];universities:string[]}) {
 const {ask,dialog}=useAsk(),[loadingQueues,setLoadingQueues]=useState(true);
 const [verification,setVerification]=useState<VerificationRequest[]>([]),[reports,setReports]=useState<ContentReport[]>([]),[catalogItems,setCatalogItems]=useState<CatalogRecord[]>([]),[name,setName]=useState(''),[slug,setSlug]=useState(''),[catalogUniversity,setCatalogUniversity]=useState(''),[catalogTitle,setCatalogTitle]=useState(''),[catalogDetail,setCatalogDetail]=useState(''),[catalogSource,setCatalogSource]=useState(''),[catalogArea,setCatalogArea]=useState<Area>('announcements'),[operatorEmail,setOperatorEmail]=useState(''),[operatorUniversity,setOperatorUniversity]=useState(''),[operatorRole,setOperatorRole]=useState('moderator'),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0);
 const [identityConfirmed,setIdentityConfirmed]=useState<Record<string,boolean>>({});
 const platform=roles.includes('platform_admin'),canReview=platform||roles.includes('university_admin'),canModerate=canReview||roles.includes('moderator');
 useEffect(()=>{let current=true;const load=async(path:string)=>{const response=await fetch(apiBase+path,{credentials:'include'});if(response.status===403)return [] as never[];const data=await response.json() as {items?:never[];error?:string};if(!response.ok)throw Error(data.error||'Unable to load operator queue.');return data.items||[]};Promise.all([load('/api/admin/verification'),load('/api/admin/reports'),load('/api/admin/catalog')]).then(([v,r,c])=>{if(current){setVerification(v as VerificationRequest[]);setReports(r as ContentReport[]);setCatalogItems(c as CatalogRecord[])}}).catch(error=>{if(current)setMessage(error instanceof Error?error.message:'Operator queue unavailable.')}).finally(()=>{if(current)setLoadingQueues(false)});return()=>{current=false}},[apiBase,refresh]);
 const review=async(path:string,payload:Record<string,unknown>)=>{setBusy(true);setMessage('');try{const response=await fetch(apiBase+path,{method:'PATCH',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const data=await response.json() as {error?:string};if(!response.ok)throw Error(data.error||'Review action failed.');setMessage('Review saved and recorded in the audit log.');setRefresh(value=>value+1)}catch(error){setMessage(error instanceof Error?error.message:'Review action failed.')}finally{setBusy(false)}};
 const provision=async(event:React.FormEvent<HTMLFormElement>)=>{event.preventDefault();setBusy(true);setMessage('');try{const response=await fetch(apiBase+'/api/admin/universities',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,slug})});const data=await response.json() as {error?:string};if(!response.ok)throw Error(data.error||'Unable to provision university.');setName('');setSlug('');setMessage('University tenant created. Add reviewed content and operators before opening registration.')}catch(error){setMessage(error instanceof Error?error.message:'Unable to provision university.')}finally{setBusy(false)}};
 const submitCatalog=async(event:React.FormEvent<HTMLFormElement>)=>{event.preventDefault();setBusy(true);setMessage('');try{const response=await fetch(apiBase+'/api/admin/catalog',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({university:platform?catalogUniversity:undefined,area:catalogArea,title:catalogTitle,detail:catalogDetail,source:catalogSource})});const data=await response.json() as {error?:string};if(!response.ok)throw Error(data.error||'Unable to submit catalog item.');setCatalogTitle('');setCatalogDetail('');setCatalogSource('');setMessage('Catalog item submitted for an administrator review.');setRefresh(value=>value+1)}catch(error){setMessage(error instanceof Error?error.message:'Unable to submit catalog item.')}finally{setBusy(false)}};
 const submitOperator=async(event:React.FormEvent<HTMLFormElement>)=>{event.preventDefault();setBusy(true);setMessage('');try{const response=await fetch(apiBase+'/api/admin/roles',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:operatorEmail,university:platform?operatorUniversity:undefined,role:operatorRole})});const data=await response.json() as {error?:string};if(!response.ok)throw Error(data.error||'Unable to assign operator.');setOperatorEmail('');setMessage('Operator role granted and recorded in the audit log.')}catch(error){setMessage(error instanceof Error?error.message:'Unable to assign operator.')}finally{setBusy(false)}};
 return <section className="panel directory-list"><div className="panel-head"><div><h2>University operations</h2><span className="meta">{platform?'Platform administrator':roles.includes('university_admin')?'University administrator':'Moderator'} · actions are audited</span></div><button className="text-button" onClick={()=>setRefresh(value=>value+1)}>Refresh</button></div>{message&&<div className="notice" role="status">{message}</div>}{loadingQueues&&<Skeleton rows={2}/>}{dialog}
 {platform&&<form className="form" onSubmit={event=>void provision(event)}><h3 data-guide="provision">Provision university<Help id="institutions"/></h3><label>University name<input value={name} onChange={event=>setName(event.target.value)} required maxLength={160}/></label><label>URL-safe slug<input value={slug} onChange={event=>setSlug(event.target.value.toLowerCase())} pattern="[a-z0-9]+(-[a-z0-9]+)*" required maxLength={80}/></label><button className="primary" aria-busy={busy} disabled={busy}>Create tenant</button><p className="meta">This creates an empty tenant. Add verified local content and assign trusted operators before inviting students.</p></form>}
 {canReview&&<form className="form" onSubmit={event=>void submitOperator(event)}><h3 data-guide="assign">Assign a university operator<Help id="operators"/></h3>{platform&&<label>University<select required value={operatorUniversity} onChange={event=>setOperatorUniversity(event.target.value)}><option value="">Select university</option>{universities.map(item=><option key={item} value={item}>{item}</option>)}</select></label>}<label>Verified account email<input type="email" value={operatorEmail} onChange={event=>setOperatorEmail(event.target.value)} required maxLength={254}/></label><label>Role<select value={operatorRole} onChange={event=>setOperatorRole(event.target.value)}><option value="moderator">Moderator</option>{platform&&<option value="university_admin">University administrator</option>}</select></label><button className="primary" aria-busy={busy} disabled={busy||platform&&!operatorUniversity}>Assign role</button><p className="meta">The account must already be approved in this university. Platform administrator access is granted once through the secret protected owner claim.</p></form>}
 {canReview&&<><><div data-guide="recovery"><Help id="recovery"/><AdminRecovery apiBase={apiBase}/></div></><><div data-guide="payadmin"><Help id="payadmin"/><AdminPayments apiBase={apiBase}/><PaymentSettingsPanel apiBase={apiBase}/></div></></>}
 {(platform||roles.includes('university_admin'))&&<><div data-guide="operators"><Help id="operators"/><OperatorsPanel apiBase={apiBase} platform={platform} universities={universities}/></div></>}
 {platform&&<><div data-guide="analytics"><Help id="analytics"/><AnalyticsPanel apiBase={apiBase}/></div></>}
 {(platform||roles.includes('university_admin'))&&<><div data-guide="locations"><Help id="locations"/><CampusAdmin apiBase={apiBase} platform={platform} universities={universities}/></div></>}
 {canReview&&<><h3 data-guide="verify">Student verification requests<Help id="verify"/></h3>{verification.length?verification.map(item=><article className="community-post" key={item.request_id}><strong>{item.name}</strong><p>{item.email} · {item.university}</p><p>{item.faculty} / {item.department} · Level {item.level}</p><p className="meta">Private phrase check: {item.security_question_passed_at?'passed':'not passed'} · Submitted {new Date(item.submitted_at).toLocaleDateString()}</p><label><input type="checkbox" checked={!!identityConfirmed[item.request_id]} onChange={event=>setIdentityConfirmed(old=>({...old,[item.request_id]:event.target.checked}))}/> I checked this student through the institution’s trusted offline process</label><div className="row-actions"><button className="primary" aria-busy={busy} disabled={busy||!identityConfirmed[item.request_id]||!item.security_question_passed_at} onClick={()=>void review('/api/admin/verification/'+item.request_id,{status:'approved',identityConfirmed:true,note:'Student identity checked through the institution trusted process'})}>Approve account</button><button className="danger" disabled={busy} onClick={()=>{void ask('Brief non-sensitive reason for rejection:').then(note=>{if(note)void review('/api/admin/verification/'+item.request_id,{status:'rejected',note})})}}>Reject request</button></div></article>):<p className="empty">No pending student requests.</p>}</>}
 {canModerate&&<><h3 data-guide="reports">Content reports<Help id="moderate"/></h3>{reports.length?reports.map(report=><article className="community-post" key={report.id}><strong>{report.university} · {report.target_type}</strong><p>Reported by {report.reporter} · {new Date(report.created_at).toLocaleDateString()}</p><p>{report.reason}</p><blockquote>{report.target_content||'Reported content is no longer available.'}</blockquote><div className="row-actions"><button disabled={busy} onClick={()=>{void ask('Brief moderation note:').then(note=>{if(note)void review('/api/admin/reports/'+report.id,{status:'resolved',targetStatus:'hidden',note})})}}>Resolve and hide</button><button disabled={busy} onClick={()=>{void ask('Brief dismissal note:').then(note=>{if(note)void review('/api/admin/reports/'+report.id,{status:'dismissed',note})})}}>Dismiss report</button></div></article>):<p className="empty">No open content reports.</p>}</>}
 {canReview&&<><h3 data-guide="publish">Institution catalog<Help id="publish"/></h3><form className="form" onSubmit={event=>void submitCatalog(event)}>{platform&&<label>University<select required value={catalogUniversity} onChange={event=>setCatalogUniversity(event.target.value)}><option value="">Select university</option>{universities.map(item=><option key={item} value={item}>{item}</option>)}</select></label>}<label>Content area<select value={catalogArea} onChange={event=>setCatalogArea(event.target.value as Area)}>{(['academic','campus','onboarding','opportunities','announcements'] as Area[]).map(area=><option key={area} value={area}>{names[area]}</option>)}</select></label><label>Title<input value={catalogTitle} onChange={event=>setCatalogTitle(event.target.value)} required maxLength={200}/></label><label>Details<textarea value={catalogDetail} onChange={event=>setCatalogDetail(event.target.value)} maxLength={8000}/></label><label>Source URL<input type="url" value={catalogSource} onChange={event=>setCatalogSource(event.target.value)} placeholder="https://university.edu/..." required/></label><button className="primary" aria-busy={busy} disabled={busy||platform&&!catalogUniversity}>Submit catalog item</button></form><p className="meta">Items remain pending until an administrator publishes them as verified.</p>{catalogItems.length?catalogItems.map(item=><article className="community-post" key={item.id}><strong>{item.university} · {item.title}</strong><p>{item.detail}</p><a href={item.source} target="_blank" rel="noreferrer">Review source ↗</a><div className="row-actions"><button disabled={busy} onClick={()=>void review('/api/admin/catalog/'+item.id,{status:'Published'})}>Verify and publish</button><button disabled={busy} onClick={()=>void review('/api/admin/catalog/'+item.id,{status:'Rejected'})}>Reject</button></div></article>):<p className="empty">No pending catalog items.</p>}</>}
 </section>;
}
function ProfileForm({profile,lockedUniversity,universities,onSave}:{profile:Workspace['profile'];lockedUniversity:boolean;universities:string[];onSave:(p:Workspace['profile'])=>void}) {
 const [draft,setDraft]=useState(profile);
 return <form className="panel form" onSubmit={e=>{e.preventDefault();onSave(draft)}}>{(['name','university','faculty','department','level'] as const).map(k=><label key={k}>{k[0].toUpperCase()+k.slice(1)}{k==='university'?<select required disabled={lockedUniversity||universities.length===0} value={draft.university} onChange={e=>setDraft({...draft,university:e.target.value})}>{!universities.includes(draft.university)&&<option value={draft.university}>{draft.university}</option>}{universities.map(name=><option key={name} value={name}>{name}</option>)}</select>:<input required={k==='name'} value={draft[k]} onChange={e=>setDraft({...draft,[k]:e.target.value})}/>}</label>)}<button className="primary">Save profile</button><p className="meta">Planner entries stay in this browser while signed out.</p></form>
}
function EntryEditor({entry,onSave,onClose,onRemove,existing}:{entry:Entry;onSave:(e:Entry)=>void;onClose:()=>void;onRemove:(id:string)=>void;existing:boolean}) {
 const [draft,setDraft]=useState(entry),[problem,setProblem]=useState('');
 const dialogRef=useDialogFocus(onClose);
 return <div className="overlay" onMouseDown={onClose}><div data-guide="editor" ref={dialogRef} role="dialog" aria-modal="true" aria-label={(existing?'Edit ':'Add ')+names[entry.area]} className="modal" onMouseDown={e=>e.stopPropagation()}><div className="panel-head"><h2>{existing?'Edit':'Add'} {names[entry.area]}</h2><button className="text-button" onClick={onClose}>Close</button></div>
 <form className="form" onSubmit={e=>{
  e.preventDefault();
  const fields=new FormData(e.currentTarget),amount=entry.area==='finance'?Number(fields.get('amount')):draft.amount,title=draft.title.trim();
  if(!title){setProblem('Enter a title.');return}
  if(!Number.isFinite(amount)||amount<0||amount>1e12){setProblem('Enter a valid amount.');return}
  setProblem('');
  onSave({...draft,title,date:String(fields.get('date')||''),time:String(fields.get('time')||''),amount:Math.round(amount*100)/100});
 }}>
 <label>Title<input required maxLength={200} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
 <label>Category<select value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value})}>{blankCategory[entry.area].filter(c=>c!=='Reply'||!!draft.parentId).map(c=><option key={c}>{c}</option>)}</select></label>
 <label>Details<textarea maxLength={8000} value={draft.detail} onChange={e=>setDraft({...draft,detail:e.target.value})}/></label>
 {['academic','community','finance'].includes(entry.area)&&<label>{entry.area==='academic'?'Course code':entry.area==='community'?'Study group':'Spending category'}<input value={draft.group||''} onChange={e=>setDraft({...draft,group:e.target.value})}/></label>}
 <label>Date<input name="date" type="date" defaultValue={draft.date}/></label>
 {entry.area==='academic'&&<label>Time<input name="time" type="time" defaultValue={draft.time||''}/></label>}
 {entry.area==='opportunities'&&<label>Application progress<select value={draft.progress||'Saved'} onChange={e=>setDraft({...draft,progress:e.target.value})}>{['Saved','Preparing','Applied','Outcome received'].map(s=><option key={s}>{s}</option>)}</select></label>}
 {entry.area==='finance'&&<label>Amount (NGN)<input name="amount" type="number" min="0" step="0.01" required defaultValue={draft.amount}/></label>}
 <label>Source URL (optional)<input type="url" pattern="https?://.+" maxLength={2000} value={draft.source} onChange={e=>setDraft({...draft,source:e.target.value})}/></label>
 <label>Status<select value={draft.status} onChange={e=>setDraft({...draft,status:e.target.value})}>{['Open','Completed','Dismissed','Archived'].map(s=><option key={s}>{s}</option>)}</select></label>
 {problem&&<div className="notice" role="alert">{problem}</div>}
 <div className="form-actions"><button className="primary">Save entry</button>{existing&&<button type="button" className="danger" onClick={()=>onRemove(entry.id)}>Remove</button>}</div>
 </form></div></div>
}
// A rendering error must never leave a blank screen. Planner data is stored on the device and is not touched.
class ErrorBoundary extends React.Component<{children:React.ReactNode},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError() { return {failed:true}; }
  componentDidCatch(error:Error) { console.error('render_failed',error.name); }
  render() {
    if(!this.state.failed)return this.props.children;
    return <main style={{maxWidth:480,margin:'20vh auto',padding:24,fontFamily:'system-ui,sans-serif'}} role="alert"><h1>Something went wrong</h1><p>Your saved planner data is safe on this device. Reload to continue.</p><button className="primary" onClick={()=>window.location.reload()}>Reload</button></main>;
  }
}
createRoot(document.getElementById('root')!).render(<ErrorBoundary><App/></ErrorBoundary>);

// A new build waits until the student chooses to reload, so nothing in progress is interrupted.
let reloadRequested = false;
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloadRequested) window.location.reload(); });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(import.meta.env.BASE_URL+'sw.js',{scope:import.meta.env.BASE_URL,updateViaCache:'none'}).then(registration => {
      const announce = () => { if (registration.waiting && navigator.serviceWorker.controller) window.dispatchEvent(new CustomEvent('waymark-update',{detail:registration.waiting})); };
      announce();
      registration.addEventListener('updatefound', () => { const worker = registration.installing; worker?.addEventListener('statechange', () => { if (worker.state === 'installed') announce(); }); });
    }).catch(() => {});
  });
}
export function applyUpdate(worker: ServiceWorker) { reloadRequested = true; worker.postMessage('skip-waiting'); }

