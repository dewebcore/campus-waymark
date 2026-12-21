import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { actionItems, areas, financePeriodEntries, financeSummary, initialWorkspace, localDate, makeEntry, money, spendingBreakdown, type Area, type Entry, type Workspace } from './model';
import { catalogEntry, relevantCatalog, type CatalogRecord } from './catalog';
import { campusDirectory, directoryEntry, orientationLinks, searchDirectory } from './oau';
import { AdminPayments, AdminRecovery, EmailVerification, OwnerClaim, PaymentsPanel, RecoveryPanel, entryLink } from './account';
import './style.css';

type Page = 'overview' | Area | 'profile';
type AccountUser = {id:string;email:string;name:string;faculty:string;department:string;level:string;university:string;roles?:string[]};
type CampusMapConfig = {name:string;map_center_lat:number|null;map_center_lon:number|null;map_zoom:number;map_center_status:string;map_center_source:string};
type TurnstileWidget = {render:(element:HTMLElement,options:{sitekey:string;action:string;callback:(token:string)=>void;'expired-callback':()=>void;'error-callback':()=>void})=>string;remove:(id:string)=>void};
declare global { interface Window { turnstile?:TurnstileWidget } }
const names: Record<Page,string> = { overview:'Overview',academic:'Academics',finance:'Finance',campus:'Campus guide',onboarding:'Fresher guide',community:'Community',opportunities:'Opportunities',announcements:'Announcements',actions:'Action centre',profile:'Profile & settings' };
const paths: Record<Page,React.ReactNode> = {
 overview:<><rect x="3" y="3" width="8" height="8" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="3" y="14" width="8" height="7" rx="2"/><rect x="14" y="11" width="7" height="10" rx="2"/></>,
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
function PasswordInput(props:React.ComponentProps<'input'>) {
 const [visible,setVisible]=useState(false);
 return <span className="password-input-row"><input {...props} type={visible?'text':'password'}/><button className="password-toggle" type="button" aria-label={visible?'Hide password':'Show password'} aria-pressed={visible} onClick={()=>setVisible(value=>!value)}>{visible?'Hide':'Show'}</button></span>;
}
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
const manualQuestion = 'What private phrase did you choose for manual student verification?';
const workerApiOrigin = 'https://campus-waymark-server.dewebcore.workers.dev';
function mapUrls(map:CampusMapConfig) {
 const lat=map.map_center_lat!,lon=map.map_center_lon!,span=0.04*2**(15-map.map_zoom);
 const params=new URLSearchParams({bbox:[lon-span,lat-span,lon+span,lat+span].join(','),layer:'mapnik',marker:lat+','+lon});
 return {embed:'https://www.openstreetmap.org/export/embed.html?'+params.toString(),full:'https://www.openstreetmap.org/?mlat='+lat+'&mlon='+lon+'#map='+map.map_zoom+'/'+lat+'/'+lon};
}
function getApiOrigin() {
 const configured=String(import.meta.env.VITE_API_URL||'').replace(/\/$/,'');
 if(configured)return configured;
 if(window.location.hostname==='dewebcore.github.io'||window.location.hostname==='campus-waymark.pages.dev')return workerApiOrigin;
 return window.location.origin;
}
function load(): Workspace { try { const raw=localStorage.getItem(storageKey); if(raw) { const parsed=JSON.parse(raw); if(parsed.profile && Array.isArray(parsed.entries)) return parsed; } } catch {} return structuredClone(initialWorkspace); }
function App() {
 const [workspace,setWorkspace]=useState<Workspace>(load);
 const [account,setAccount]=useState<AccountUser|null>(null);
 const [accountReady,setAccountReady]=useState(false);
 const [page,setPage]=useState<Page>(entryLink?'profile':'overview');
 const [editing,setEditing]=useState<Entry|null>(null);
 const [menu,setMenu]=useState(false);
 const [query,setQuery]=useState('');
 const [categoryFilter,setCategoryFilter]=useState('');
 const [period,setPeriod]=useState<'all'|'week'|'month'>('all');
 const [notice,setNotice]=useState('');
 const [catalog,setCatalog]=useState<Entry[]>([]);
 const [connection,setConnection]=useState('Local workspace');
 const [nextOffset,setNextOffset]=useState<number|null>(null);
 const [loadingCatalog,setLoadingCatalog]=useState(false);
 const [universities,setUniversities]=useState<string[]>([]);
 const [universityMaps,setUniversityMaps]=useState<Record<string,CampusMapConfig>>({});
 const apiBase=getApiOrigin();
 useEffect(()=>{let current=true;fetch(apiBase+'/api/universities').then(async response=>{if(!response.ok)throw Error();return await response.json() as {items?:CampusMapConfig[]}}).then(data=>{if(current){const items=data.items||[];setUniversities(items.map(item=>String(item.name||'')).filter(Boolean));setUniversityMaps(Object.fromEntries(items.map(item=>[item.name,item])))}}).catch(()=>{if(current)setNotice('University list is unavailable. You can still use the local planner.')});return()=>{current=false}},[apiBase]);
 useEffect(()=>{
  let current=true;
  fetch(apiBase+'/api/me',{credentials:'include'}).then(async response=>{
   if(!response.ok)return null;
   return await response.json() as {user:AccountUser&{entries:Entry[];readNoticeIds:string[]}};
  }).then(result=>{
   if(!current)return;
   if(result?.user){
    const user=result.user;
    setAccount(user);
    setWorkspace(old=>({profile:{name:user.name,university:user.university,faculty:user.faculty,department:user.department,level:user.level},
      entries:[...user.entries,...old.entries.filter(local=>!user.entries.some(remote=>remote.id===local.id))],
      readNoticeIds:[...new Set([...(user.readNoticeIds||[]),...(old.readNoticeIds||[])])]}));
   }
  }).catch(()=>{if(current)setConnection('Account service unavailable')})
   .finally(()=>{if(current)setAccountReady(true)});
  return()=>{current=false};
 },[]);
 useEffect(()=>{
  if(!account||!accountReady)return;
  const timer=window.setTimeout(()=>{
   fetch(apiBase+'/api/workspace',{method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(workspace)})
    .then(response=>{if(!response.ok)throw Error();setConnection('Account synced')})
    .catch(()=>setConnection('Sync unavailable'));
  },500);
  return()=>window.clearTimeout(timer);
 },[account,accountReady,workspace]);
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
  setCatalog([]);setNextOffset(null);setLoadingCatalog(true);
  const timer=window.setTimeout(()=>{
   fetch(catalogUrl(0)).then(r=>{if(!r.ok) throw Error();return r.json() as Promise<{items:CatalogRecord[];nextOffset:number|null}>})
    .then(d=>{if(current){setCatalog(decodeCatalog(d.items));setNextOffset(d.nextOffset);setConnection('Catalog connected')}})
    .catch(()=>{if(current)setConnection('Catalog unavailable')})
    .finally(()=>{if(current)setLoadingCatalog(false)});
  },200);
  return()=>{current=false;window.clearTimeout(timer)};
 },[workspace.profile.university,workspace.profile.faculty,workspace.profile.department,page,query]);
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
 const go=(p:Page)=>{setPage(p);setMenu(false);setQuery('');setCategoryFilter('');setNotice(''); window.scrollTo(0,0)};
 const all=useMemo(()=>[...workspace.entries,...catalog.filter(c=>!workspace.entries.some(e=>e.catalogId===c.id))],[workspace.entries,catalog]);
 const actions=actionItems(workspace.entries);
 const summary=financeSummary(workspace.entries);
 const periodEntries=financePeriodEntries(workspace.entries,period);
 const periodSummary=financeSummary(periodEntries);
 const spending=spendingBreakdown(periodEntries);
 const showOau=workspace.profile.university.trim().toLowerCase()==='obafemi awolowo university';
 const campusMap=universityMaps[workspace.profile.university];
 const campusMapLinks=campusMap&&campusMap.map_center_lat!==null&&campusMap.map_center_lon!==null?mapUrls(campusMap):null;
 const directoryResults=showOau?searchDirectory(campusDirectory,query,categoryFilter):[];
 const save=(entry:Entry)=>{setWorkspace(w=>({...w,entries:w.entries.some(e=>e.id===entry.id)?w.entries.map(e=>e.id===entry.id?entry:e):[...w.entries,entry]}));setEditing(null);setNotice('Saved to your workspace.');};
 const change=(id:string,status:string)=>{setWorkspace(w=>({...w,entries:w.entries.map(e=>e.id===id?{...e,status,snoozedUntil:undefined}:e)}));setNotice('Updated your workspace.')};
 const snooze=(id:string)=>{const next=new Date();next.setDate(next.getDate()+1);setWorkspace(w=>({...w,entries:w.entries.map(e=>e.id===id?{...e,snoozedUntil:next.toISOString().slice(0,10)}:e)}));setNotice('Reminder snoozed until tomorrow.')};
 const remove=(id:string)=>{setWorkspace(w=>({...w,entries:w.entries.filter(e=>e.id!==id&&e.parentId!==id)}));setEditing(null);setNotice('Entry removed.')};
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
  <button className="text-button" onClick={()=>setEditing(makeEntry('community',{parentId:e.id,category:'Reply',title:'Reply to '+e.title}))}>Add personal reply</button>
 </div>}
 </div></div>;
 return <div className="shell">
 <header className="mobile-bar"><button onClick={()=>setMenu(!menu)} aria-label="Toggle navigation">☰</button><Mark/><strong>Campus Waymark</strong></header>
 {menu&&<button className="scrim" aria-label="Close navigation" onClick={()=>setMenu(false)}/>}
 <aside className={'sidebar '+(menu?'shown':'')}><div className="brand"><Mark/><div><strong>Campus Waymark</strong><small>STUDENT WORKSPACE</small></div></div>
 <div className="nav-label">WORKSPACE</div><nav>{(['overview','actions','academic','finance'] as Page[]).map(nav)}</nav>
 <div className="nav-label">EXPLORE</div><nav>{(['campus','onboarding','community','opportunities','announcements'] as Page[]).map(nav)}</nav>
 <div className="side-bottom">{nav('profile')}<div className="side-note"><span className="dot"/>{connection}</div></div></aside>
 <main><div className="topbar"><div className="breadcrumb">Workspace <span>/</span> <b>{names[page]}</b></div><div className="top-actions"><button className="text-button" onClick={()=>go('announcements')}>Notices{unread.length?' · '+unread.length:''}</button><button className="avatar" onClick={()=>go('profile')} aria-label="Open profile">{workspace.profile.name.charAt(0).toUpperCase()}</button></div></div>
 <div className="content">
 {notice&&<div role="status" className="notice">{notice}</div>}
 {page==='overview'?<>
 <section className="hero"><div className="hero-copy"><div className="eyebrow light">YOUR STUDENT WORKSPACE</div><h1>Welcome, {workspace.profile.name}.</h1><p>Your university experience, connected. Keep your plans, priorities and campus life in one place.</p><button className="hero-button" onClick={()=>go('actions')}>Open action centre <span>→</span></button></div><CampusArt/></section>
 <div className="section-head"><div><div className="eyebrow">YOUR WORKSPACE</div><h2>At a glance</h2></div><button className="text-button" onClick={()=>go('profile')}>Edit profile →</button></div>
 <div className="stats"><button onClick={()=>go('actions')}><span className="stat-icon"><Icon page="actions"/></span><small>Open actions</small><strong>{actions.length}</strong><em>View priorities →</em></button>
 <button onClick={()=>go('academic')}><span className="stat-icon gold"><Icon page="academic"/></span><small>Academic entries</small><strong>{workspace.entries.filter(e=>e.area==='academic').length}</strong><em>Open planner →</em></button>
 <button onClick={()=>go('finance')}><span className="stat-icon blue"><Icon page="finance"/></span><small>Planned balance</small><strong>{money(summary.remaining)}</strong><em>View finance →</em></button></div>
 <div className="dashboard-grid"><section className="panel"><div className="panel-head"><h3>Priority actions</h3><button className="text-button" onClick={()=>go('actions')}>View all →</button></div>{actions.length?actions.slice(0,4).map(row):<div className="empty">No open actions. Add a task or explore the fresher guide.</div>}</section>
 <section className="panel"><div className="panel-head"><h3>Quick access</h3></div>{(['academic','campus','opportunities','community'] as Area[]).map(p=><button className="quick" key={p} onClick={()=>go(p)}><span className="entry-icon"><Icon page={p}/></span><strong>{names[p]}</strong><span>→</span></button>)}</section></div>
 {highlights.length>0&&<section className="panel directory-list"><div className="panel-head"><h3>From your campus</h3><span className="meta">Matched to your profile</span></div>{highlights.map(row)}</section>}
 </>:page==='profile'?<><div className="eyebrow">WORKSPACE</div><h1>Profile & settings</h1><p className="sub">{account?'Your account syncs planner data to Campus Waymark.':'Create an account to save your planner across devices.'}</p>
 <AccountPanel account={account} profile={workspace.profile} universities={universities} onAuthenticated={user=>{
  setAccount(user);setWorkspace(old=>({profile:{name:user.name,university:user.university,faculty:user.faculty,department:user.department,level:user.level},
   entries:[...user.entries,...old.entries.filter(local=>!user.entries.some(remote=>remote.id===local.id))],
   readNoticeIds:[...new Set([...(user.readNoticeIds||[]),...(old.readNoticeIds||[])])]}));setAccountReady(true);setNotice('Signed in. Your workspace is syncing.');
 }} onLogout={async()=>{
  await fetch(apiBase+'/api/auth/logout',{method:'POST',credentials:'include'});setAccount(null);setNotice('You are signed out. This browser keeps its local workspace.');
 }}/>
 {account&&(account.roles||[]).some(role=>['platform_admin','university_admin','moderator'].includes(role))&&<AdminConsole apiBase={apiBase} roles={account.roles||[]} universities={universities} currentUniversity={account.university} mapConfig={universityMaps} onMapSaved={map=>setUniversityMaps(old=>({...old,[map.name]:map}))}/>}
 <RecoveryPanel apiBase={apiBase}/>
 {account&&<EmailVerification apiBase={apiBase}/>}
 <OwnerClaim apiBase={apiBase}/>
 {account&&(account.roles||[]).some(role=>['platform_admin','university_admin'].includes(role))&&<><AdminRecovery apiBase={apiBase}/><AdminPayments apiBase={apiBase}/></>}
 <PaymentsPanel apiBase={apiBase} signedIn={!!account}/>
 {account&&<PasswordChangeForm apiBase={apiBase}/>}
 <ProfileForm profile={workspace.profile} lockedUniversity={!!account} universities={universities} onSave={profile=>{setWorkspace(w=>({...w,profile}));setNotice('Profile saved.')}}/></>:
 <><div className="eyebrow">STUDENT WORKSPACE</div><div className="page-title"><h1>{names[page]}</h1><button className="primary" onClick={()=>add(page)}>+ Add entry</button></div>
 <p className="sub">{descriptions[page]}</p>
 {page==='finance'&&<><div className="period-control"><label>Summary period <select value={period} onChange={e=>setPeriod(e.target.value as typeof period)}><option value="all">All time</option><option value="week">This week</option><option value="month">This month</option></select></label></div>
 <div className="stats finance-stats">{[['Income',periodSummary.income],['Spent',periodSummary.spent],['After obligations',periodSummary.projected]].map(([label,n])=><div className="stat" key={String(label)}><small>{label}</small><strong>{money(Number(n))}</strong></div>)}</div>
 {period!=='all'&&<p className="meta">Only dated financial entries are included in this period.</p>}
 {periodSummary.budget>0&&<div className="progress">Budget used · {money(periodSummary.spent)} of {money(periodSummary.budget)}<progress className="budget-progress" max={periodSummary.budget} value={periodSummary.spent}/></div>}
 {periodSummary.projected<0&&<div role="status" className="notice">Your expenses and outstanding obligations exceed recorded income by {money(-periodSummary.projected)}.</div>}
 {spending.length>0&&<section className="panel breakdown"><h3>Spending by category</h3>{spending.map(([category,amount])=><div key={category}><span>{category}</span><strong>{money(amount)}</strong></div>)}</section>}</>}
 {page==='academic'&&<section className="panel timetable"><div className="panel-head"><h3>Upcoming schedule</h3><span className="meta">From your planner</span></div>
 {workspace.entries.filter(e=>e.area==='academic'&&e.date>=localDate()&&e.status==='Open'&&['Lecture','Assessment','Assignment','Exam'].includes(e.category)).sort((a,b)=>a.date.localeCompare(b.date)||(a.time||'').localeCompare(b.time||'')).slice(0,5).map(row)}
 {!workspace.entries.some(e=>e.area==='academic'&&e.date>=localDate()&&e.status==='Open'&&['Lecture','Assessment','Assignment','Exam'].includes(e.category))&&<div className="empty">Add a dated lecture or assessment to see it here.</div>}</section>}
 {page==='onboarding'&&<div className="progress">Checklist progress · {workspace.entries.filter(e=>e.area==='onboarding'&&e.status==='Completed').length} of {workspace.entries.filter(e=>e.area==='onboarding').length} completed</div>}
 {page==='onboarding'&&showOau&&<section className="panel directory-list"><div className="panel-head"><h3>OAU orientation sources</h3></div>{orientationLinks.map(link=><a className="quick" href={link.source} target="_blank" rel="noreferrer" key={link.title}><strong>{link.title}</strong><span>↗</span></a>)}</section>}
 {page==='actions'&&<section className="panel"><div className="panel-head"><h3>Connected priorities</h3></div>{actions.length?actions.map(row):<div className="empty">Your action centre is clear.</div>}</section>}
 {page==='community'&&<CommunityPanel apiBase={apiBase} account={account} />}
 <div className="list-head"><h3>{page==='actions'?'Your tasks': 'Entries'}</h3><div className="list-filters"><select aria-label="Filter by category" value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}><option value="">All categories</option>{[...new Set([...blankCategory[page],...all.filter(e=>e.area===page).map(e=>e.category),...(page==='campus'&&showOau?campusDirectory.map(e=>e.category):[])])].map(c=><option key={c}>{c}</option>)}</select><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search entries" aria-label="Search entries"/></div></div>
 {page==='campus'&&campusMapLinks&&campusMap&&<section className="panel campus-map-panel"><div className="panel-head"><div><h3>Explore {campusMap.name}</h3><span className="meta">Pan and zoom to explore mapped campus roads and places.</span></div><a className="text-button" href={campusMapLinks.full} target="_blank" rel="noreferrer">Open full map ↗</a></div><iframe className="campus-map-frame" src={campusMapLinks.embed} title={'Interactive OpenStreetMap centered on '+campusMap.name} loading="lazy" allowFullScreen/><p className="map-note">Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>. {campusMap.map_center_status==='institution-verified'&&campusMap.map_center_source?<><a href={campusMap.map_center_source} target="_blank" rel="noreferrer">University map source ↗</a>. </>:<>Campus center has not been confirmed by a university operator. </>}Community-mapped building names and paths may be incomplete; check campus signs for current access and routes.</p></section>}
 {page==='campus'&&(!campusMap||!campusMapLinks)&&<section className="panel map-unavailable"><h3>Campus map center not configured</h3><p>The map center for {workspace.profile.university} has not been set by an operator. A university administrator can configure it in University operations.</p></section>}
 {page==='campus'&&showOau&&<section className="panel directory-list"><div className="panel-head"><h3>OAU directory</h3><span className="meta">{directoryResults.length} results</span></div>
 {directoryResults.length?directoryResults.map(item=><div className="entry" key={item.id}><div className="entry-icon"><Icon page="campus"/></div><div className="entry-body"><strong>{item.title}</strong><p>{item.detail}</p><div className="meta">{item.category} · <a href={item.source} target="_blank" rel="noreferrer">OAU source ↗</a></div><div className="row-actions"><button disabled={workspace.entries.some(e=>e.catalogId===item.id)} onClick={()=>save(directoryEntry(item))}>{workspace.entries.some(e=>e.catalogId===item.id)?'Saved':'Save to workspace'}</button></div></div></div>):<div className="empty">No directory matches.</div>}</section>}
 <section className="panel">{displayEntries.length?displayEntries.map(row):<div className="empty">No entries yet. Add an entry to start organising this area.</div>}</section>
 {loadingCatalog&&<p role="status" className="meta">Loading catalog…</p>}
 {nextOffset!==null&&<button className="text-button load-more" onClick={loadMore} disabled={loadingCatalog}>Load more catalog entries</button>}
 </>}
 <footer>Campus Waymark · Independent student workspace · {workspace.profile.university}</footer>
 </div></main>
 {editing&&<EntryEditor entry={editing} onSave={save} onClose={()=>setEditing(null)} onRemove={remove} existing={personal(editing)}/>}
 </div>
}
const descriptions: Record<Area,string> = {
 academic:'Organise courses, lectures, assessments, resources and important dates.',
 finance:'Track your own budgets, expenses and obligations. Figures are personal estimates.',
 campus:'Explore the interactive OAU map, browse the campus directory, and save useful places to your workspace.',
 onboarding:'Track your personal onboarding tasks. Confirm formal requirements with the university.',
 community:'Organise study groups, questions and replies in this browser. Shared discussions are not connected yet.',
 opportunities:'Save opportunities and track deadlines using their original sources.',
 announcements:'Keep important notices and their sources together.',
 actions:'Review tasks generated from your planner and manage personal reminders.'
};
type Community = {id:string;area:string;title:string;course_code:string;description:string;member_count:number};
type Post = {id:string;content:string;author:string;created_at:string;comment_count:number};
function CommunityPanel({apiBase,account}:{apiBase:string;account:AccountUser|null}) {
 const [communities,setCommunities]=useState<Community[]>([]),[selected,setSelected]=useState(''),[posts,setPosts]=useState<Post[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [showCreate,setShowCreate]=useState(false);
 const request=async(path:string,init?:RequestInit)=>{const response=await fetch(apiBase+path,{...init,credentials:'include',headers:{'Content-Type':'application/json',...(init?.headers||{})}});const data=await response.json() as {error?:string;id?:string;items?:unknown[];community?:Community};if(!response.ok)throw Error(data.error||'Request failed.');return data;};
 const refresh=async()=>{try{const data=await request('/api/communities');const items=(data.items||[]) as Community[];setCommunities(items);if(!items.some(c=>c.id===selected))setSelected(items[0]?.id||'');setError('')}catch(e){setError(e instanceof Error?e.message:'Community service unavailable.')}};
 useEffect(()=>{if(account)void refresh()},[account?.id]);
 useEffect(()=>{if(!selected)return;request('/api/communities/'+selected+'/posts').then(data=>setPosts((data.items||[]) as Post[])).catch(e=>setError(e instanceof Error?e.message:'Unable to load posts.'))},[selected]);
 const submit=async(event:React.FormEvent<HTMLFormElement>,kind:'community'|'post')=>{event.preventDefault();if(!account){setError('Sign in to join or post in a community.');return}const form=event.currentTarget;setBusy(true);setError('');try{const values=new FormData(form);if(kind==='community'){const data=await request('/api/communities',{method:'POST',body:JSON.stringify({area:values.get('area'),title:values.get('title'),courseCode:values.get('courseCode'),description:values.get('description')})});await refresh();setSelected(String(data.id||''));setShowCreate(false)}else{await request('/api/communities/'+selected+'/posts',{method:'POST',body:JSON.stringify({content:values.get('content')})});form.reset();const data=await request('/api/communities/'+selected+'/posts');setPosts((data.items||[]) as Post[])}}catch(e){setError(e instanceof Error?e.message:'Request failed.')}finally{setBusy(false)}};
 const join=async()=>{try{await request('/api/communities/'+selected+'/join',{method:'POST',body:'{}'});setError('Joined community. You can post now.')}catch(e){setError(e instanceof Error?e.message:'Unable to join.')}};
 const report=async(post:Post)=>{const reason=window.prompt('What should a moderator review?');if(!reason?.trim())return;try{await request('/api/posts/'+post.id+'/report',{method:'POST',body:JSON.stringify({reason})});setError('Report sent to campus moderators.')}catch(e){setError(e instanceof Error?e.message:'Unable to send report.')}};
 return <section className="panel directory-list"><div className="panel-head"><div><h3>Campus discussions</h3><span className="meta">Posts are visible to signed-in students at your university.</span></div><button className="text-button" onClick={()=>setShowCreate(!showCreate)}>{showCreate?'Cancel':'+ New community'}</button></div>
 {!account&&<div className="notice">Sign in from Profile & settings to browse and join shared student communities.</div>}
 {error&&<div className="notice" role="status">{error}</div>}
 {showCreate&&<form className="form" onSubmit={e=>void submit(e,'community')}><label>Community type<select name="area"><option value="course">Course</option><option value="faculty">Faculty</option><option value="department">Department</option><option value="study_group">Study group</option></select></label><label>Title<input name="title" required maxLength={120}/></label><label>Course code (optional)<input name="courseCode" maxLength={40}/></label><label>Description<textarea name="description" maxLength={1000}/></label><button className="primary" disabled={busy}>Create community</button></form>}
 {communities.length>0&&<div className="community-layout"><div className="community-list">{communities.map(c=><button key={c.id} className={'quick '+(selected===c.id?'community-selected':'')} onClick={()=>setSelected(c.id)}><strong>{c.title}</strong><span>{c.member_count} members</span></button>)}</div><div className="community-feed">{communities.find(c=>c.id===selected)&&<><h3>{communities.find(c=>c.id===selected)?.title}</h3><p className="meta">{communities.find(c=>c.id===selected)?.description}</p><div className="row-actions"><button onClick={()=>void join()}>Join community</button></div><form className="community-compose" onSubmit={e=>void submit(e,'post')}><label htmlFor="community-post">Start a discussion</label><textarea id="community-post" name="content" maxLength={8000} required placeholder="Share a question or useful update"/><button className="primary" disabled={busy||!account}>Post</button></form>{posts.length?posts.map(post=><article className="community-post" key={post.id}><strong>{post.author}</strong><span className="meta"> · {new Date(post.created_at).toLocaleDateString()}</span><p>{post.content}</p><button className="text-button" onClick={()=>void report(post)}>Report</button><CommunityThread apiBase={apiBase} postId={post.id} active={!!account}/></article>):<div className="empty">No posts yet. Start the discussion.</div>}</>}</div></div>}
 {account&&communities.length===0&&!showCreate&&<div className="empty">No communities yet. Start one for your course or study group.</div>}
 </section>;
}
function CommunityThread({apiBase,postId,active}:{apiBase:string;postId:string;active:boolean}) {
 const [open,setOpen]=useState(false),[items,setItems]=useState<{id:string;author:string;content:string}[]>([]),[error,setError]=useState('');
 const load=async()=>{const r=await fetch(apiBase+'/api/posts/'+postId+'/comments',{credentials:'include'});const data=await r.json() as {items?:{id:string;author:string;content:string}[];error?:string};if(!r.ok)throw Error(data.error||'Unable to load comments.');setItems(data.items||[])};
 const toggle=async()=>{if(!open){try{await load();setError('')}catch(e){setError(e instanceof Error?e.message:'Unable to load comments.')}}setOpen(!open)};
 const submit=async(e:React.FormEvent<HTMLFormElement>)=>{e.preventDefault();const form=e.currentTarget;const content=String(new FormData(form).get('content')||'');const r=await fetch(apiBase+'/api/posts/'+postId+'/comments',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({content})});const data=await r.json() as {error?:string};if(!r.ok){setError(data.error||'Unable to post comment.');return}form.reset();try{await load();setError('')}catch(err){setError(err instanceof Error?err.message:'Unable to refresh comments.')}};
 return <div className="community-thread"><button className="text-button" onClick={()=>void toggle()}>{open?'Hide':'View'} comments</button>{error&&<p className="meta" role="status">{error}</p>}{open&&<>{items.map(c=><p className="community-comment" key={c.id}><strong>{c.author}</strong> {c.content}</p>)}{active&&<form onSubmit={e=>void submit(e)}><label className="sr-only" htmlFor={'comment-'+postId}>Write a comment</label><input id={'comment-'+postId} name="content" required maxLength={4000} placeholder="Write a comment"/><button className="text-button">Reply</button></form>}</>}</div>;
}
function TurnstileChallenge({apiBase,action,onToken}:{apiBase:string;action:'login'|'register'|'manual-check'|'password-change';onToken:(token:string)=>void}) {
 const host=useRef<HTMLDivElement>(null),[siteKey,setSiteKey]=useState(''),[error,setError]=useState('');
 useEffect(()=>{let alive=true;fetch(apiBase+'/api/config').then(r=>r.json()).then(data=>{if(alive)setSiteKey(String((data as {turnstileSiteKey?:string}).turnstileSiteKey||''))}).catch(()=>{if(alive)setError('Security check configuration could not load.')});return()=>{alive=false}},[apiBase]);
 useEffect(()=>{
  if(!siteKey||!host.current)return;let widgetId:string|undefined,script=document.querySelector<HTMLScriptElement>('script[data-waymark-turnstile]'),created=false;
  const render=()=>{if(window.turnstile&&host.current){widgetId=window.turnstile.render(host.current,{sitekey:siteKey,action,callback:onToken,'expired-callback':()=>onToken(''),'error-callback':()=>{onToken('');setError('Security check failed to load. Refresh and try again.')}})}};
  if(window.turnstile)render();else if(script){script.addEventListener('load',render)}else{script=document.createElement('script');script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';script.async=true;script.defer=true;script.dataset.waymarkTurnstile='true';script.addEventListener('load',render);script.addEventListener('error',()=>setError('Cloudflare security check could not load.'));document.head.appendChild(script);created=true}
  return()=>{if(script)script.removeEventListener('load',render);if(widgetId&&window.turnstile)window.turnstile.remove(widgetId);if(created&&script&&!window.turnstile)script.remove()};
 },[siteKey,action,onToken]);
 return <div className="turnstile-box"><div ref={host}/>{!siteKey&&!error&&<span className="meta">Loading Cloudflare security check…</span>}{error&&<span className="meta" role="status">{error}</span>}</div>;
}
function AccountPanel({account,profile,universities,onAuthenticated,onLogout}:{account:AccountUser|null;profile:Workspace['profile'];universities:string[];onAuthenticated:(user:AccountUser&{entries:Entry[];readNoticeIds:string[]})=>void;onLogout:()=>Promise<void>}) {
 const [mode,setMode]=useState<'login'|'register'|'verify'>('login'),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[token,setToken]=useState(''),[challengeVersion,setChallengeVersion]=useState(0);
 const [selectedUniversity,setSelectedUniversity]=useState(profile.university);
 useEffect(()=>{if(universities.length&&!universities.includes(selectedUniversity))setSelectedUniversity(universities[0])},[universities,selectedUniversity]);
 const apiBase=getApiOrigin();
 if(account)return <section className="panel account-card"><div><span className="pill">Signed in</span><h2>{account.name}</h2><p>{account.email}</p><p className="meta">{account.university} · {account.department||'Department not set'}</p></div><button className="danger" onClick={()=>void onLogout()}>Sign out</button></section>;
 const submit=async(event:React.FormEvent<HTMLFormElement>)=>{
  event.preventDefault();setBusy(true);setError('');setMessage('');const form=new FormData(event.currentTarget),email=String(form.get('email')||'');
  if(!token){setError('Complete the Cloudflare security check first.');setBusy(false);return}
  const payload:Record<string,string>={email,turnstileToken:token};
  let endpoint='login';
  if(mode==='login')payload.password=String(form.get('password')||'');
  if(mode==='register'){endpoint='register';Object.assign(payload,{password:String(form.get('password')||''),name:String(form.get('name')||''),faculty:String(form.get('faculty')||''),department:String(form.get('department')||''),level:String(form.get('level')||''),university:selectedUniversity,securityQuestion:manualQuestion,securityAnswer:String(form.get('securityAnswer')||'')})}
  if(mode==='verify'){endpoint='verification/check';Object.assign(payload,{securityQuestion:manualQuestion,securityAnswer:String(form.get('securityAnswer')||'')})}
  try{
   const response=await fetch(apiBase+'/api/auth/'+endpoint,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
   const result=await response.json() as {user?:AccountUser&{entries:Entry[];readNoticeIds:string[]};verification?:{message:string};error?:string};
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
 {mode!=='verify'&&<label>Password<PasswordInput name="password" autoComplete={mode==='login'?'current-password':'new-password'} required minLength={mode==='register'?12:1} maxLength={128}/>{mode==='register'&&<span className="meta">Use at least 12 characters.</span>}</label>}
 {mode!=='login'&&<label>{manualQuestion}<PasswordInput name="securityAnswer" autoComplete="new-password" required minLength={12} maxLength={128}/><span className="meta">Use a unique phrase, not a biographical fact. It is hashed and used only as one manual review signal; it cannot approve or unlock an account.</span></label>}
 <TurnstileChallenge key={mode+challengeVersion} apiBase={apiBase} action={challengeAction} onToken={setToken}/>
 {message&&<div className="notice" role="status">{message}</div>}{error&&<div className="notice" role="alert">{error}</div>}
 <button className="primary" disabled={busy||!token||(mode==='register'&&universities.length===0)}>{busy?'Working…':mode==='login'?'Sign in':mode==='register'?'Submit for manual review':'Check verification details'}</button>
 <button className="text-button" type="button" onClick={()=>{setError('');setMessage('');setToken('');setMode(mode==='login'?'register':'login')}}>{mode==='login'?'New here? Create an account':'Back to sign in'}</button>
 {mode==='login'&&<button className="text-button" type="button" onClick={()=>{setError('');setMessage('');setMode('verify')}}>Check manual verification</button>}
 <p className="meta">Registration requires a manual student check. Email delivery and automated password recovery are not used.</p>
 </form></section>;
}
function PasswordChangeForm({apiBase}:{apiBase:string}) {
 const [token,setToken]=useState(''),[version,setVersion]=useState(0),[message,setMessage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const submit=async(e:React.FormEvent<HTMLFormElement>)=>{e.preventDefault();const form=e.currentTarget;if(!token){setError('Complete the Cloudflare security check first.');return}const values=new FormData(form);setBusy(true);setError('');setMessage('');try{const response=await fetch(apiBase+'/api/auth/password/change',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({currentPassword:values.get('currentPassword'),newPassword:values.get('newPassword'),turnstileToken:token})});const data=await response.json() as {error?:string;message?:string};if(!response.ok)throw Error(data.error||'Unable to change password.');setMessage(data.message||'Password changed.');form.reset()}catch(err){setError(err instanceof Error?err.message:'Unable to change password.')}finally{setToken('');setVersion(v=>v+1);setBusy(false)}};
 return <section className="panel account-panel"><div className="panel-head"><h2>Password</h2><span className="meta">Change your account password</span></div><form className="form" onSubmit={submit}><label>Current password<PasswordInput name="currentPassword" autoComplete="current-password" required maxLength={128}/></label><label>New password<PasswordInput name="newPassword" autoComplete="new-password" required minLength={12} maxLength={128}/><span className="meta">Use at least 12 characters.</span></label><TurnstileChallenge key={version} apiBase={apiBase} action="password-change" onToken={setToken}/>{message&&<div className="notice" role="status">{message}</div>}{error&&<div className="notice" role="alert">{error}</div>}<button className="primary" disabled={busy||!token}>{busy?'Working…':'Change password'}</button></form></section>;
}
type VerificationRequest={request_id:string;user_id:string;name:string;email:string;faculty:string;department:string;level:string;university:string;security_question_passed_at:string;submitted_at:string};
type ContentReport={id:string;target_type:string;target_id:string;reason:string;status:string;created_at:string;reporter:string;university:string;target_content:string};
function AdminConsole({apiBase,roles,universities,currentUniversity,mapConfig,onMapSaved}:{apiBase:string;roles:string[];universities:string[];currentUniversity:string;mapConfig:Record<string,CampusMapConfig>;onMapSaved:(map:CampusMapConfig)=>void}) {
 const [verification,setVerification]=useState<VerificationRequest[]>([]),[reports,setReports]=useState<ContentReport[]>([]),[catalogItems,setCatalogItems]=useState<CatalogRecord[]>([]),[name,setName]=useState(''),[slug,setSlug]=useState(''),[catalogUniversity,setCatalogUniversity]=useState(''),[catalogTitle,setCatalogTitle]=useState(''),[catalogDetail,setCatalogDetail]=useState(''),[catalogSource,setCatalogSource]=useState(''),[catalogArea,setCatalogArea]=useState<Area>('announcements'),[operatorEmail,setOperatorEmail]=useState(''),[operatorUniversity,setOperatorUniversity]=useState(''),[operatorRole,setOperatorRole]=useState('moderator'),[mapUniversity,setMapUniversity]=useState(currentUniversity),[mapLatitude,setMapLatitude]=useState(''),[mapLongitude,setMapLongitude]=useState(''),[mapZoom,setMapZoom]=useState('15'),[mapSource,setMapSource]=useState(''),[mapVerified,setMapVerified]=useState(false),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0);
 const [identityConfirmed,setIdentityConfirmed]=useState<Record<string,boolean>>({});
 const platform=roles.includes('platform_admin'),canReview=platform||roles.includes('university_admin'),canModerate=canReview||roles.includes('moderator');
 useEffect(()=>{const config=mapConfig[platform?mapUniversity:currentUniversity];if(config){setMapLatitude(config.map_center_lat===null?'':String(config.map_center_lat));setMapLongitude(config.map_center_lon===null?'':String(config.map_center_lon));setMapZoom(String(config.map_zoom));setMapSource(config.map_center_source||'');setMapVerified(config.map_center_status==='institution-verified')}},[mapConfig,mapUniversity,currentUniversity,platform]);
 useEffect(()=>{let current=true;const load=async(path:string)=>{const response=await fetch(apiBase+path,{credentials:'include'});if(response.status===403)return [] as never[];const data=await response.json() as {items?:never[];error?:string};if(!response.ok)throw Error(data.error||'Unable to load operator queue.');return data.items||[]};Promise.all([load('/api/admin/verification'),load('/api/admin/reports'),load('/api/admin/catalog')]).then(([v,r,c])=>{if(current){setVerification(v as VerificationRequest[]);setReports(r as ContentReport[]);setCatalogItems(c as CatalogRecord[])}}).catch(error=>{if(current)setMessage(error instanceof Error?error.message:'Operator queue unavailable.')});return()=>{current=false}},[apiBase,refresh]);
 const review=async(path:string,payload:Record<string,unknown>)=>{setBusy(true);setMessage('');try{const response=await fetch(apiBase+path,{method:'PATCH',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const data=await response.json() as {error?:string};if(!response.ok)throw Error(data.error||'Review action failed.');setMessage('Review saved and recorded in the audit log.');setRefresh(value=>value+1)}catch(error){setMessage(error instanceof Error?error.message:'Review action failed.')}finally{setBusy(false)}};
 const provision=async(event:React.FormEvent<HTMLFormElement>)=>{event.preventDefault();setBusy(true);setMessage('');try{const response=await fetch(apiBase+'/api/admin/universities',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,slug})});const data=await response.json() as {error?:string};if(!response.ok)throw Error(data.error||'Unable to provision university.');setName('');setSlug('');setMessage('University tenant created. Add reviewed content and operators before opening registration.')}catch(error){setMessage(error instanceof Error?error.message:'Unable to provision university.')}finally{setBusy(false)}};
 const submitCatalog=async(event:React.FormEvent<HTMLFormElement>)=>{event.preventDefault();setBusy(true);setMessage('');try{const response=await fetch(apiBase+'/api/admin/catalog',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({university:platform?catalogUniversity:undefined,area:catalogArea,title:catalogTitle,detail:catalogDetail,source:catalogSource})});const data=await response.json() as {error?:string};if(!response.ok)throw Error(data.error||'Unable to submit catalog item.');setCatalogTitle('');setCatalogDetail('');setCatalogSource('');setMessage('Catalog item submitted for an administrator review.');setRefresh(value=>value+1)}catch(error){setMessage(error instanceof Error?error.message:'Unable to submit catalog item.')}finally{setBusy(false)}};
 const submitOperator=async(event:React.FormEvent<HTMLFormElement>)=>{event.preventDefault();setBusy(true);setMessage('');try{const response=await fetch(apiBase+'/api/admin/roles',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:operatorEmail,university:platform?operatorUniversity:undefined,role:operatorRole})});const data=await response.json() as {error?:string};if(!response.ok)throw Error(data.error||'Unable to assign operator.');setOperatorEmail('');setMessage('Operator role granted and recorded in the audit log.')}catch(error){setMessage(error instanceof Error?error.message:'Unable to assign operator.')}finally{setBusy(false)}};
 const saveMap=async(event:React.FormEvent<HTMLFormElement>)=>{event.preventDefault();setBusy(true);setMessage('');try{const response=await fetch(apiBase+'/api/admin/universities/map',{method:'PUT',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify({university:platform?mapUniversity:undefined,latitude:Number(mapLatitude),longitude:Number(mapLongitude),zoom:Number(mapZoom),institutionVerified:mapVerified,source:mapSource})});const data=await response.json() as {error?:string;status?:string};if(!response.ok)throw Error(data.error||'Unable to save map center.');onMapSaved({name:platform?mapUniversity:currentUniversity,map_center_lat:Number(mapLatitude),map_center_lon:Number(mapLongitude),map_zoom:Number(mapZoom),map_center_status:data.status||'unverified',map_center_source:mapVerified?mapSource:''});setMessage('University map center saved and audited.');setRefresh(value=>value+1)}catch(error){setMessage(error instanceof Error?error.message:'Unable to save map center.')}finally{setBusy(false)}};
 return <section className="panel directory-list"><div className="panel-head"><div><h2>University operations</h2><span className="meta">{platform?'Platform administrator':roles.includes('university_admin')?'University administrator':'Moderator'} · actions are audited</span></div><button className="text-button" onClick={()=>setRefresh(value=>value+1)}>Refresh</button></div>{message&&<div className="notice" role="status">{message}</div>}
 {platform&&<form className="form" onSubmit={event=>void provision(event)}><h3>Provision university</h3><label>University name<input value={name} onChange={event=>setName(event.target.value)} required maxLength={160}/></label><label>URL-safe slug<input value={slug} onChange={event=>setSlug(event.target.value.toLowerCase())} pattern="[a-z0-9]+(-[a-z0-9]+)*" required maxLength={80}/></label><button className="primary" disabled={busy}>Create tenant</button><p className="meta">This creates an empty tenant. Add verified local content and assign trusted operators before inviting students.</p></form>}
 {canReview&&<form className="form" onSubmit={event=>void submitOperator(event)}><h3>Assign a university operator</h3>{platform&&<label>University<select required value={operatorUniversity} onChange={event=>setOperatorUniversity(event.target.value)}><option value="">Select university</option>{universities.map(item=><option key={item} value={item}>{item}</option>)}</select></label>}<label>Verified account email<input type="email" value={operatorEmail} onChange={event=>setOperatorEmail(event.target.value)} required maxLength={254}/></label><label>Role<select value={operatorRole} onChange={event=>setOperatorRole(event.target.value)}><option value="moderator">Moderator</option>{platform&&<option value="university_admin">University administrator</option>}</select></label><button className="primary" disabled={busy||platform&&!operatorUniversity}>Assign role</button><p className="meta">The account must already be approved in this university. Platform administrator access remains a manual trusted bootstrap.</p></form>}
 {canReview&&<form className="form" onSubmit={event=>void saveMap(event)}><h3>Campus map center</h3>{platform&&<label>University<select required value={mapUniversity} onChange={event=>setMapUniversity(event.target.value)}><option value="">Select university</option>{universities.map(item=><option key={item} value={item}>{item}</option>)}</select></label>}<p className="meta">Use the university’s official map or a trusted campus source to locate the center. Current status: {mapConfig[platform?mapUniversity:currentUniversity]?.map_center_status||'unconfigured'}.</p><label>Latitude<input type="number" min="-90" max="90" step="any" required value={mapLatitude} onChange={event=>setMapLatitude(event.target.value)}/></label><label>Longitude<input type="number" min="-180" max="180" step="any" required value={mapLongitude} onChange={event=>setMapLongitude(event.target.value)}/></label><label>Zoom level<input type="number" min="10" max="18" required value={mapZoom} onChange={event=>setMapZoom(event.target.value)}/></label><label><input type="checkbox" checked={mapVerified} onChange={event=>setMapVerified(event.target.checked)}/> I confirmed this center from a university map or trusted institutional source</label>{mapVerified&&<label>Institutional map source URL<input type="url" required value={mapSource} onChange={event=>setMapSource(event.target.value)} placeholder="https://university.edu/campus-map"/></label>}<button className="primary" disabled={busy||platform&&!mapUniversity}>Save map center</button></form>}
 {canReview&&<><h3>Student verification requests</h3>{verification.length?verification.map(item=><article className="community-post" key={item.request_id}><strong>{item.name}</strong><p>{item.email} · {item.university}</p><p>{item.faculty} / {item.department} · Level {item.level}</p><p className="meta">Private phrase check: {item.security_question_passed_at?'passed':'not passed'} · Submitted {new Date(item.submitted_at).toLocaleDateString()}</p><label><input type="checkbox" checked={!!identityConfirmed[item.request_id]} onChange={event=>setIdentityConfirmed(old=>({...old,[item.request_id]:event.target.checked}))}/> I checked this student through the institution’s trusted offline process</label><div className="row-actions"><button className="primary" disabled={busy||!identityConfirmed[item.request_id]||!item.security_question_passed_at} onClick={()=>void review('/api/admin/verification/'+item.request_id,{status:'approved',identityConfirmed:true,note:'Student identity checked through the institution trusted process'})}>Approve account</button><button className="danger" disabled={busy} onClick={()=>{const note=window.prompt('Brief non-sensitive reason for rejection:');if(note?.trim())void review('/api/admin/verification/'+item.request_id,{status:'rejected',note:note.trim()})}}>Reject request</button></div></article>):<p className="empty">No pending student requests.</p>}</>}
 {canModerate&&<><h3>Content reports</h3>{reports.length?reports.map(report=><article className="community-post" key={report.id}><strong>{report.university} · {report.target_type}</strong><p>Reported by {report.reporter} · {new Date(report.created_at).toLocaleDateString()}</p><p>{report.reason}</p><blockquote>{report.target_content||'Reported content is no longer available.'}</blockquote><div className="row-actions"><button disabled={busy} onClick={()=>{const note=window.prompt('Brief moderation note:');if(note?.trim())void review('/api/admin/reports/'+report.id,{status:'resolved',targetStatus:'hidden',note:note.trim()})}}>Resolve and hide</button><button disabled={busy} onClick={()=>{const note=window.prompt('Brief dismissal note:');if(note?.trim())void review('/api/admin/reports/'+report.id,{status:'dismissed',note:note.trim()})}}>Dismiss report</button></div></article>):<p className="empty">No open content reports.</p>}</>}
 {canReview&&<><h3>Institution catalog</h3><form className="form" onSubmit={event=>void submitCatalog(event)}>{platform&&<label>University<select required value={catalogUniversity} onChange={event=>setCatalogUniversity(event.target.value)}><option value="">Select university</option>{universities.map(item=><option key={item} value={item}>{item}</option>)}</select></label>}<label>Content area<select value={catalogArea} onChange={event=>setCatalogArea(event.target.value as Area)}>{(['academic','campus','onboarding','opportunities','announcements'] as Area[]).map(area=><option key={area} value={area}>{names[area]}</option>)}</select></label><label>Title<input value={catalogTitle} onChange={event=>setCatalogTitle(event.target.value)} required maxLength={200}/></label><label>Details<textarea value={catalogDetail} onChange={event=>setCatalogDetail(event.target.value)} maxLength={8000}/></label><label>Source URL<input type="url" value={catalogSource} onChange={event=>setCatalogSource(event.target.value)} placeholder="https://university.edu/..." required/></label><button className="primary" disabled={busy||platform&&!catalogUniversity}>Submit catalog item</button></form><p className="meta">Items remain pending until an administrator publishes them as verified.</p>{catalogItems.length?catalogItems.map(item=><article className="community-post" key={item.id}><strong>{item.university} · {item.title}</strong><p>{item.detail}</p><a href={item.source} target="_blank" rel="noreferrer">Review source ↗</a><div className="row-actions"><button disabled={busy} onClick={()=>void review('/api/admin/catalog/'+item.id,{status:'Published'})}>Verify and publish</button><button disabled={busy} onClick={()=>void review('/api/admin/catalog/'+item.id,{status:'Rejected'})}>Reject</button></div></article>):<p className="empty">No pending catalog items.</p>}</>}
 </section>;
}
function ProfileForm({profile,lockedUniversity,universities,onSave}:{profile:Workspace['profile'];lockedUniversity:boolean;universities:string[];onSave:(p:Workspace['profile'])=>void}) {
 const [draft,setDraft]=useState(profile);
 return <form className="panel form" onSubmit={e=>{e.preventDefault();onSave(draft)}}>{(['name','university','faculty','department','level'] as const).map(k=><label key={k}>{k[0].toUpperCase()+k.slice(1)}{k==='university'?<select required disabled={lockedUniversity||universities.length===0} value={draft.university} onChange={e=>setDraft({...draft,university:e.target.value})}>{!universities.includes(draft.university)&&<option value={draft.university}>{draft.university}</option>}{universities.map(name=><option key={name} value={name}>{name}</option>)}</select>:<input required={k==='name'} value={draft[k]} onChange={e=>setDraft({...draft,[k]:e.target.value})}/>}</label>)}<button className="primary">Save profile</button><p className="meta">Planner entries stay in this browser while signed out.</p></form>
}
function EntryEditor({entry,onSave,onClose,onRemove,existing}:{entry:Entry;onSave:(e:Entry)=>void;onClose:()=>void;onRemove:(id:string)=>void;existing:boolean}) {
 const [draft,setDraft]=useState(entry);
 useEffect(()=>{const fn=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose()};window.addEventListener('keydown',fn);return()=>window.removeEventListener('keydown',fn)},[onClose]);
 return <div className="overlay" onMouseDown={onClose}><div role="dialog" aria-modal="true" aria-label="Edit entry" className="modal" onMouseDown={e=>e.stopPropagation()}><div className="panel-head"><h2>{existing?'Edit':'Add'} {names[entry.area]}</h2><button className="text-button" onClick={onClose}>Close</button></div>
 <form className="form" onSubmit={e=>{
  e.preventDefault();
  const fields=new FormData(e.currentTarget);
  onSave({...draft,date:String(fields.get('date')||''),time:String(fields.get('time')||''),
   amount:entry.area==='finance'?Number(fields.get('amount')):draft.amount});
 }}>
 <label>Title<input autoFocus required value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
 <label>Category<select value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value})}>{blankCategory[entry.area].filter(c=>c!=='Reply'||!!draft.parentId).map(c=><option key={c}>{c}</option>)}</select></label>
 <label>Details<textarea value={draft.detail} onChange={e=>setDraft({...draft,detail:e.target.value})}/></label>
 {['academic','community','finance'].includes(entry.area)&&<label>{entry.area==='academic'?'Course code':entry.area==='community'?'Study group':'Spending category'}<input value={draft.group||''} onChange={e=>setDraft({...draft,group:e.target.value})}/></label>}
 <label>Date<input name="date" type="date" defaultValue={draft.date}/></label>
 {entry.area==='academic'&&<label>Time<input name="time" type="time" defaultValue={draft.time||''}/></label>}
 {entry.area==='opportunities'&&<label>Application progress<select value={draft.progress||'Saved'} onChange={e=>setDraft({...draft,progress:e.target.value})}>{['Saved','Preparing','Applied','Outcome received'].map(s=><option key={s}>{s}</option>)}</select></label>}
 {entry.area==='finance'&&<label>Amount (NGN)<input name="amount" type="number" min="0" step="0.01" required defaultValue={draft.amount}/></label>}
 <label>Source URL (optional)<input type="url" pattern="https?://.+" value={draft.source} onChange={e=>setDraft({...draft,source:e.target.value})}/></label>
 <label>Status<select value={draft.status} onChange={e=>setDraft({...draft,status:e.target.value})}>{['Open','Completed','Dismissed','Archived'].map(s=><option key={s}>{s}</option>)}</select></label>
 <div className="form-actions"><button className="primary">Save entry</button>{existing&&<button type="button" className="danger" onClick={()=>{if(window.confirm('Remove this entry?'))onRemove(entry.id)}}>Remove</button>}</div>
 </form></div></div>
}
createRoot(document.getElementById('root')!).render(<App/>);

if (import.meta.env.PROD && 'serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register(import.meta.env.BASE_URL+'sw.js',{scope:import.meta.env.BASE_URL}).catch(() => {}); });

