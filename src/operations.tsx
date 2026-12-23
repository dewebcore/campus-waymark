import React, { useCallback, useEffect, useState } from 'react';
import { api, useTask } from './account';
import { Skeleton, useAsk } from './ui';

type Notice={id:string;kind:string;title:string;detail:string;read_at:string;created_at:string};
type Pref={kind:string;label:string;enabled:boolean};

// Persistent notifications from the server, shared by every session of the same student.
export function NotificationsPanel({apiBase,signedIn}:{apiBase:string;signedIn:boolean}) {
  const [items,setItems]=useState<Notice[]|null>(null),[prefs,setPrefs]=useState<Pref[]>([]),[showPrefs,setShowPrefs]=useState(false),[failed,setFailed]=useState(false),{busy,run,status}=useTask();
  const load=useCallback(()=>api<{items:Notice[];preferences:Pref[]}>(apiBase+'/api/notifications').then(d=>{setItems(d.items);setPrefs(d.preferences);setFailed(false)}).catch(()=>setFailed(true)),[apiBase]);
  useEffect(()=>{
    if(!signedIn){setItems(null);return}
    void load();
    const refresh=()=>{if(document.visibilityState==='visible')void load()};
    document.addEventListener('visibilitychange',refresh);window.addEventListener('online',refresh);
    return()=>{document.removeEventListener('visibilitychange',refresh);window.removeEventListener('online',refresh)};
  },[signedIn,load]);
  if(!signedIn)return null;
  const unread=items?.filter(i=>!i.read_at).length||0;
  const markRead=(body:object)=>run(async()=>{await api(apiBase+'/api/notifications/read',body);await load();return ''});
  const toggle=(kind:string,enabled:boolean)=>run(async()=>{setPrefs(p=>p.map(x=>x.kind===kind?{...x,enabled}:x));try{await api(apiBase+'/api/notifications/preferences',{kind,enabled})}catch(e){await load();throw e}return ''});
  return <section className="panel"><div className="panel-head"><h3>Notifications{unread>0&&<span className="pill"> {unread} new</span>}</h3>
    <span><button className="text-button" disabled={busy||!unread} onClick={()=>void markRead({all:true})}>Mark all read</button> <button className="text-button" aria-expanded={showPrefs} onClick={()=>setShowPrefs(!showPrefs)}>Settings</button></span></div>
    {status}
    {failed&&<div className="notice" role="alert">Notifications could not be loaded. <button className="text-button" onClick={()=>void load()}>Retry</button></div>}
    {showPrefs&&<fieldset className="form"><legend>Tell me about</legend>{prefs.map(p=><label key={p.kind}><input type="checkbox" checked={p.enabled} onChange={e=>void toggle(p.kind,e.target.checked)}/> {p.label}</label>)}</fieldset>}
    {items===null&&!failed?<Skeleton rows={2}/>:items?.length===0?<div className="empty">Nothing yet. Payment results, verification decisions and role changes will appear here.</div>:items?.map(n=>
      <article className="community-post" key={n.id} style={n.read_at?{opacity:.7}:undefined}><strong>{n.title}</strong>{!n.read_at&&<span className="pill"> new</span>}{n.detail&&<p>{n.detail}</p>}<span className="meta">{new Date(n.created_at).toLocaleString()} </span>{!n.read_at&&<button className="text-button" disabled={busy} onClick={()=>void markRead({ids:[n.id]})}>Mark read</button>}</article>)}
  </section>;
}

export function RedeemInvitation({apiBase}:{apiBase:string}) {
  const {busy,run,status}=useTask();
  const submit=(e:React.FormEvent<HTMLFormElement>)=>{e.preventDefault();const form=e.currentTarget,code=String(new FormData(form).get('code')||'').trim();
    void run(async()=>{await api(apiBase+'/api/invitations/redeem',{code});form.reset();return 'Invitation accepted. Reload the app to see your new permissions.'})};
  return <form className="form panel account-panel" onSubmit={submit}><h3>Accept an invitation</h3><label>Invitation code<input name="code" required maxLength={128} autoComplete="off"/></label>{status}<button className="primary" aria-busy={busy} disabled={busy}>Accept invitation</button></form>;
}

type Operator={id:string;name:string;email:string;status:string;university:string;role:string};
type Invite={id:string;email:string;role:string;university:string;state:string;expires_at:string};
export function OperatorsPanel({apiBase,platform,universities}:{apiBase:string;platform:boolean;universities:string[]}) {
  const [ops,setOps]=useState<Operator[]|null>(null),[invites,setInvites]=useState<Invite[]>([]),[code,setCode]=useState<{code:string;expiresAt:string}|null>(null),{busy,run,status}=useTask(),{ask,dialog}=useAsk();
  const load=useCallback(async()=>{const [o,i]=await Promise.all([api<{items:Operator[]}>(apiBase+'/api/owner/operators'),api<{items:Invite[]}>(apiBase+'/api/admin/invitations')]);setOps(o.items);setInvites(i.items)},[apiBase]);
  useEffect(()=>{void load().catch(()=>setOps([]))},[load]);
  const act=(op:Operator,action:string)=>void ask(action==='remove'?'Remove all operator access for '+op.name+'?':(action==='suspend'?'Suspend ':'Reinstate ')+op.name+'?',true).then(ok=>{if(ok)void run(async()=>{await api(apiBase+'/api/owner/operators/'+op.id,{action});await load();return 'Done.'})});
  const invite=(e:React.FormEvent<HTMLFormElement>)=>{e.preventDefault();const form=e.currentTarget,v=new FormData(form);setCode(null);
    void run(async()=>{setCode(await api(apiBase+'/api/admin/invitations',{email:v.get('email'),role:v.get('role'),university:v.get('university')}));form.reset();await load();return 'Invitation created. The code is shown once.'})};
  return <div><h3>Administrators and moderators</h3>{status}
    {ops===null?<Skeleton rows={2}/>:ops.length===0?<div className="empty">No operators yet.</div>:ops.map(o=><article className="community-post" key={o.id+o.role}><strong>{o.name}</strong> <span className="pill">{o.role.replace('_',' ')}</span>{o.status!=='active'&&<span className="pill"> suspended</span>}<p className="meta">{o.email} · {o.university}</p>
      {o.status==='active'?<button className="text-button" disabled={busy} onClick={()=>act(o,'suspend')}>Suspend</button>:<button className="text-button" disabled={busy} onClick={()=>act(o,'reinstate')}>Reinstate</button>} <button className="text-button" disabled={busy} onClick={()=>act(o,'remove')}>Remove access</button></article>)}
    <form className="form" onSubmit={invite}><h3>Invite an operator</h3><p className="meta">The person must already have a verified account with this email. Send them the code through a trusted channel.</p>
      <label>Email<input name="email" type="email" required maxLength={254}/></label>
      <label>Role<select name="role"><option value="moderator">Moderator</option>{platform&&<option value="university_admin">University administrator</option>}</select></label>
      {platform&&<label>University<select name="university">{universities.map(u=><option key={u}>{u}</option>)}</select></label>}
      {code&&<div className="notice"><p>Invitation code (shown once, expires {new Date(code.expiresAt).toLocaleDateString()}):</p><code style={{wordBreak:'break-all',userSelect:'all'}}>{code.code}</code></div>}
      <button className="primary" aria-busy={busy} disabled={busy}>Create invitation</button></form>
    {invites.length>0&&<><h3>Invitations</h3>{invites.slice(0,10).map(i=><p className="meta" key={i.id}>{i.email} · {i.role.replace('_',' ')} · {i.state}</p>)}</>}
    {dialog}</div>;
}

type Analytics={generatedAt:string;users:{total:number;active:number;last7:number;last30:number};signedInNow:number;activeLast7Days:number;universities:{name:string;students:number}[];payments:{status:string;currency:string;count:number;amountMinor:number}[];subscriptions:{active:number|null;everSubscribed:number};features:Record<string,number>;ai:{last30Days:{outcome:string;requests:number}[];inputTokens:number;outputTokens:number;estimatedCostUsd:number|null}};
const money=(minor:number,currency:string)=>new Intl.NumberFormat('en',{style:'currency',currency}).format(minor/100);
export function AnalyticsPanel({apiBase}:{apiBase:string}) {
  const [data,setData]=useState<Analytics|null>(null),[failed,setFailed]=useState(false);
  const load=useCallback(()=>{setFailed(false);api<Analytics>(apiBase+'/api/owner/analytics').then(setData).catch(()=>setFailed(true))},[apiBase]);
  useEffect(load,[load]);
  if(failed)return <div className="notice" role="alert">Analytics could not be loaded. <button className="text-button" onClick={load}>Retry</button></div>;
  if(!data)return <Skeleton rows={3}/>;
  const verified=data.payments.filter(p=>p.status==='verified');
  return <div><h3>Platform analytics</h3><p className="meta">Counts from recorded data as of {new Date(data.generatedAt).toLocaleString()}. Nothing here is estimated unless labelled.</p>
    <div className="quick-grid">{[['Registered accounts',data.users.total],['Active accounts',data.users.active],['New in 7 days',data.users.last7],['New in 30 days',data.users.last30],['Signed in now',data.signedInNow],['Active in 7 days',data.activeLast7Days],['Premium now',data.subscriptions.active||0],['Ever subscribed',data.subscriptions.everSubscribed]].map(([label,value])=><div className="quick" key={String(label)}><strong>{String(value)}</strong><span>{label}</span></div>)}</div>
    <h4>Universities</h4>{data.universities.map(u=><p className="meta" key={u.name}>{u.name}: {u.students} accounts</p>)}
    <h4>Payments</h4>{data.payments.length===0?<p className="meta">No payment records yet.</p>:data.payments.map(p=><p className="meta" key={p.status+p.currency}>{p.status}: {p.count} · {money(p.amountMinor,p.currency)}</p>)}
    {verified.length>0&&<p><strong>Verified revenue:</strong> {verified.map(p=>money(p.amountMinor,p.currency)).join(', ')} (gross, as recorded, before provider fees)</p>}
    <h4>Feature use</h4><p className="meta">{Object.entries(data.features).map(([k,v])=>k.replace(/([A-Z])/g,' $1').toLowerCase()+': '+v).join(' · ')}</p>
    <h4>AI use, last 30 days</h4><p className="meta">{data.ai.last30Days.length?data.ai.last30Days.map(r=>r.outcome+': '+r.requests).join(' · ')+' · tokens in/out: '+data.ai.inputTokens+'/'+data.ai.outputTokens:'No AI requests recorded.'}<br/>{data.ai.estimatedCostUsd===null?'Cost estimate needs AI_COST_INPUT_USD_PER_M and AI_COST_OUTPUT_USD_PER_M to be set.':'Estimated cost: $'+data.ai.estimatedCostUsd.toFixed(2)}</p></div>;
}

type Settings={mode:string;paystack:{secretKeyPresent:boolean;secretKeyMatchesMode:boolean;webhookSecretPresent:boolean;webhookPath:string};remita:{available:boolean;reason:string};ai:{geminiKeyPresent:boolean;model:string};email:{relayConfigured:boolean};items:{id:string;label:string;amountMinor:number;currency:string;provider:string;grants:string}[]};
export function PaymentSettingsPanel({apiBase}:{apiBase:string}) {
  const [s,setS]=useState<Settings|null>(null),[failed,setFailed]=useState(false);
  useEffect(()=>{api<Settings>(apiBase+'/api/admin/payment-settings').then(setS).catch(()=>setFailed(true))},[apiBase]);
  if(failed)return <div className="notice" role="alert">Payment settings could not be loaded.</div>;
  if(!s)return <Skeleton rows={2}/>;
  const flag=(ok:boolean,yes:string,no:string)=><span className="pill">{ok?yes:no}</span>;
  return <div><h3>Payment and service settings</h3><p className="meta">Status only. Secret values are set with Wrangler and can never be read here.</p>
    <p>Mode: <strong>{s.mode}</strong>. Paystack secret key {flag(s.paystack.secretKeyPresent&&s.paystack.secretKeyMatchesMode,'ready','missing or wrong mode')} webhook secret {flag(s.paystack.webhookSecretPresent,'set','missing')}</p>
    <p className="meta">Webhook URL path to enter in the Paystack dashboard: {s.paystack.webhookPath}</p>
    <p>Remita: {flag(s.remita.available,'ready','not available')} <span className="meta">{s.remita.reason}</span></p>
    <p>Gemini AI {flag(s.ai.geminiKeyPresent,'key set','key missing')} · Email relay {flag(s.email.relayConfigured,'configured','not configured')}</p>
    <h4>Approved payment items</h4>{s.items.length===0?<p className="meta">None configured. Add them to PAYMENT_ITEMS in worker/wrangler.jsonc.</p>:s.items.map(i=><p className="meta" key={i.id}>{i.label} · {money(i.amountMinor,i.currency)} · {i.provider}{i.grants?' · grants '+i.grants:''}</p>)}</div>;
}
