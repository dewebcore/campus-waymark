import React, { useCallback, useEffect, useState } from 'react';
import { TurnstileChallenge } from './turnstile';
import { PasswordInput } from './ui';

// Read one-time codes from the URL fragment (never sent to a server) and remove them from history.
export const entryLink=(()=>{
  const match=window.location.hash.match(/^#(recover|verify-email|owner-claim)(?:=([\w-]{1,128}))?$/);
  if(!match)return null;
  history.replaceState(null,'',window.location.pathname+window.location.search);
  return {kind:match[1],token:match[2]||''};
})();
export const paymentReturn=(()=>{
  const params=new URLSearchParams(window.location.search);
  const cancel=params.get('payment_cancel'),reference=cancel||(params.get('payment_return')?params.get('reference'):null);
  return reference&&/^cw-[\w-]{1,64}$/.test(reference)?{reference,action:cancel?'cancel':'verify'}:null;
})();

export async function api<T>(url:string,body?:unknown):Promise<T> {
  const response=await fetch(url,{credentials:'include',...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
  const data=await response.json() as T&{error?:string};
  if(!response.ok)throw Error(data.error||'Request failed.');
  return data;
}
export function useTask() {
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  const run=async(task:()=>Promise<string>)=>{setBusy(true);setMessage('');setError('');try{setMessage(await task())}catch(e){setError(e instanceof Error?e.message:'Request failed.')}finally{setBusy(false)}};
  const status=<>{message&&<div className="notice" role="status">{message}</div>}{error&&<div className="notice" role="alert">{error}</div>}</>;
  return {busy,run,status};
}
function useEmailRecovery(apiBase:string) {
  const [enabled,setEnabled]=useState(false);
  useEffect(()=>{api<{emailRecovery?:boolean}>(apiBase+'/api/config').then(d=>setEnabled(!!d.emailRecovery)).catch(()=>{})},[apiBase]);
  return enabled;
}
// A Turnstile-protected form. The widget resets after every attempt.
function Protected({action,apiBase,title,label,children,onSubmit}:{action:'recover'|'owner-claim';apiBase:string;title:string;label:string;children?:React.ReactNode;onSubmit:(values:FormData,turnstileToken:string)=>Promise<string>}) {
  const [token,setToken]=useState(''),[version,setVersion]=useState(0),{busy,run,status}=useTask();
  const submit=(e:React.FormEvent<HTMLFormElement>)=>{e.preventDefault();const form=e.currentTarget,values=new FormData(form);
    void run(async()=>{try{const result=await onSubmit(values,token);form.reset();return result}finally{setToken('');setVersion(v=>v+1)}})};
  return <form className="form" onSubmit={submit}><h3>{title}</h3>{children}<TurnstileChallenge key={version} apiBase={apiBase} action={action} onToken={setToken}/>{status}<button className="primary" aria-busy={busy} disabled={busy||!token}>{busy?'Working…':label}</button></form>;
}
const newPasswordField=<label>New password<PasswordInput aria-label="New password" name="newPassword" autoComplete="new-password" required minLength={12} maxLength={128}/></label>;

export function RecoveryPanel({apiBase}:{apiBase:string}) {
  const emailEnabled=useEmailRecovery(apiBase),[viaEmail,setViaEmail]=useState(false);
  const post=(path:string,body:unknown)=>api<{message:string}>(apiBase+path,body).then(d=>d.message);
  if(entryLink?.kind==='verify-email')return <section className="panel account-panel"><Protected apiBase={apiBase} action="recover" title="Verify your email" label="Verify email" onSubmit={(_,turnstileToken)=>post('/api/auth/email/confirm',{token:entryLink.token,turnstileToken})}/></section>;
  // One form, one security check at a time.
  return <section className="panel account-panel">
    {viaEmail&&emailEnabled?
      <Protected key="email" apiBase={apiBase} action="recover" title="Email me a recovery link" label="Send link" onSubmit={(v,turnstileToken)=>post('/api/auth/recovery/email',{email:v.get('email'),turnstileToken})}>
        <label>Verified email<input name="email" type="email" required maxLength={254}/></label>
      </Protected>:
      <Protected key="code" apiBase={apiBase} action="recover" title="Recover your account" label="Set new password" onSubmit={(v,turnstileToken)=>post('/api/auth/recovery/redeem',{token:String(v.get('token')).trim(),newPassword:v.get('newPassword'),turnstileToken})}>
        <p className="meta">Ask your university administrator for a recovery code after they confirm who you are.</p>
        <label>Recovery code<input name="token" required maxLength={128} autoComplete="off" defaultValue={entryLink?.kind==='recover'?entryLink.token:''}/></label>{newPasswordField}
      </Protected>}
    {emailEnabled&&<button type="button" className="text-button" onClick={()=>setViaEmail(!viaEmail)}>{viaEmail?'I have a recovery code':'Email me a link instead'}</button>}
  </section>;
}
export function EmailVerification({apiBase}:{apiBase:string}) {
  const enabled=useEmailRecovery(apiBase),{busy,run,status}=useTask();
  if(!enabled)return null;
  return <section className="panel account-panel"><h3>Email recovery</h3><p className="meta">Verify your address to receive recovery links.</p>{status}<button className="primary" aria-busy={busy} disabled={busy} onClick={()=>void run(()=>api<{message:string}>(apiBase+'/api/auth/email/verify',{}).then(d=>d.message))}>Send verification link</button></section>;
}
export function OwnerClaim({apiBase}:{apiBase:string}) {
  return <section className="panel account-panel"><Protected apiBase={apiBase} action="owner-claim" title="Claim platform ownership" label="Claim once" onSubmit={(v,turnstileToken)=>api<{message:string}>(apiBase+'/api/bootstrap/claim',{email:v.get('email'),password:v.get('password'),secret:v.get('secret'),turnstileToken}).then(d=>d.message)}>
    <p className="meta">Use the owner email set in Cloudflare and the bootstrap secret. This creates or resets the owner account.</p>
    <label>Owner email<input name="email" type="email" required maxLength={254}/></label>
    <label>Choose an owner password<PasswordInput aria-label="Owner password" name="password" autoComplete="new-password" required minLength={12} maxLength={128}/></label>
    <label>Bootstrap secret<PasswordInput aria-label="Bootstrap secret" name="secret" autoComplete="off" required maxLength={256}/></label>
  </Protected></section>;
}
export function AdminRecovery({apiBase}:{apiBase:string}) {
  const [issued,setIssued]=useState<{token:string;expiresAt:string}|null>(null),[confirmed,setConfirmed]=useState(false),{busy,run,status}=useTask();
  const submit=(e:React.FormEvent<HTMLFormElement>)=>{e.preventDefault();const form=e.currentTarget,values=new FormData(form);setIssued(null);
    void run(async()=>{setIssued(await api(apiBase+'/api/admin/recovery',{email:values.get('email'),note:values.get('note'),identityConfirmed:confirmed}));form.reset();setConfirmed(false);return 'Recovery code created. It is shown only once.'})};
  return <form className="form" onSubmit={submit}><h3>Account recovery</h3>
    <label>Account email<input name="email" type="email" required maxLength={254}/></label>
    <label>Note (no ID numbers or secrets)<input name="note" required maxLength={500}/></label>
    <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I confirmed this person through the university’s trusted offline process</label>
    {status}
    {issued&&<div className="notice"><p>Hand this to the person through the trusted channel. It expires at {new Date(issued.expiresAt).toLocaleTimeString()}.</p><code style={{wordBreak:'break-all',userSelect:'all'}}>{issued.token}</code><div className="row-actions"><button type="button" onClick={()=>setIssued(null)}>I have delivered it, hide</button></div></div>}
    <button className="primary" aria-busy={busy} disabled={busy||!confirmed}>Create recovery code</button>
  </form>;
}

type Payment={reference:string;purpose:string;amountMinor:number;currency:string;status:string;createdAt:string};
type Payments={enabled:boolean;testMode:boolean;items:{id:string;label:string;amountMinor:number;currency:string}[];payments:Payment[]};
const amount=(minor:number,currency:string)=>new Intl.NumberFormat('en-NG',{style:'currency',currency}).format(minor/100);
const labels:Record<string,string>={pending:'Pending confirmation',verified:'Successful',failed:'Failed',cancelled:'Cancelled',refunded:'Refunded'};
let returnHandled=false;

export function PaymentsPanel({apiBase,signedIn}:{apiBase:string;signedIn:boolean}) {
  const [data,setData]=useState<Payments|null>(null),{busy,run,status}=useTask();
  const load=useCallback(()=>api<Payments>(apiBase+'/api/payments').then(setData),[apiBase]);
  const check=(reference:string,action:string)=>run(async()=>{
    const result=await api<{status:string;needsReview:boolean}>(apiBase+'/api/payments/'+reference+'/'+action,{});await load();
    return result.needsReview?'This payment needs review by your university administrator.':'Payment status: '+(labels[result.status]||result.status);
  });
  useEffect(()=>{
    if(!signedIn){setData(null);return}
    if(paymentReturn&&!returnHandled){returnHandled=true;history.replaceState(null,'',window.location.pathname);void check(paymentReturn.reference,paymentReturn.action)}
    else load().catch(()=>{});
  },[signedIn]);
  if(!signedIn)return paymentReturn?<div className="notice" role="status">Sign in to see the result of your payment.</div>:null;
  if(!data)return <>{status}</>;
  if(!data.enabled&&!data.payments.length)return <section className="panel account-panel"><h3>Payments</h3><p className="meta">Payment options have not been configured by your university yet.</p>{status}</section>;
  const start=(itemId:string)=>run(async()=>{const d=await api<{checkoutUrl:string}>(apiBase+'/api/payments',{itemId});window.location.assign(d.checkoutUrl);return 'Opening Paystack…'});
  return <section className="panel directory-list"><div className="panel-head"><h3>Payments</h3>{data.testMode&&<span className="pill">Test mode</span>}</div>{status}
    {data.items.map(item=><div className="quick" key={item.id}><strong>{item.label}</strong><button className="primary" aria-busy={busy} disabled={busy} onClick={()=>void start(item.id)}>Pay {amount(item.amountMinor,item.currency)}</button></div>)}
    {data.payments.map(p=><article className="community-post" key={p.reference}><strong>{p.purpose}</strong> <span className="pill">{labels[p.status]||p.status}</span><p className="meta">{amount(p.amountMinor,p.currency)} · {new Date(p.createdAt).toLocaleDateString()} · {p.reference}</p>{['pending','failed','cancelled'].includes(p.status)&&<button className="text-button" disabled={busy} onClick={()=>void check(p.reference,'verify')}>Check status</button>}</article>)}
  </section>;
}
type AdminPayment={reference:string;purpose:string;amount_minor:number;currency:string;status:string;name:string;email:string};
export function AdminPayments({apiBase}:{apiBase:string}) {
  const [items,setItems]=useState<AdminPayment[]>([]),{busy,run,status}=useTask();
  const load=useCallback(()=>api<{items:AdminPayment[]}>(apiBase+'/api/admin/payments').then(d=>setItems(d.items)),[apiBase]);
  useEffect(()=>{load().catch(()=>{})},[load]);
  if(!items.length)return null;
  return <div><h3>Unconfirmed payments</h3>{status}{items.map(p=><article className="community-post" key={p.reference}><strong>{p.name} · {p.purpose}</strong><p className="meta">{p.email} · {amount(p.amount_minor,p.currency)} · {labels[p.status]||p.status} · {p.reference}</p><button className="text-button" disabled={busy} onClick={()=>void run(async()=>{const r=await api<{status:string;needsReview:boolean}>(apiBase+'/api/payments/'+p.reference+'/verify',{});await load();return r.needsReview?'Provider details do not match this record. See the audit log.':'Status: '+(labels[r.status]||r.status)})}>Verify with Paystack</button></article>)}</div>;
}

// Action centre view: only payments that still need the student's attention.
export function PaymentsAttention({apiBase,signedIn}:{apiBase:string;signedIn:boolean}) {
  const [items,setItems]=useState<Payment[]|null>(null),{busy,run,status}=useTask();
  const load=useCallback(()=>api<Payments>(apiBase+'/api/payments').then(d=>setItems(d.payments.filter(p=>['pending','failed','cancelled'].includes(p.status)))).catch(()=>setItems([])),[apiBase]);
  useEffect(()=>{if(signedIn)void load();else setItems(null)},[signedIn,load]);
  if(!signedIn||!items?.length)return null;
  return <section className="panel"><div className="panel-head"><h3>Payments needing attention</h3></div>{status}{items.map(p=><article className="community-post" key={p.reference}><strong>{p.purpose}</strong> <span className="pill">{labels[p.status]||p.status}</span><p className="meta">{amount(p.amountMinor,p.currency)} · {p.reference}</p><button className="text-button" disabled={busy} aria-busy={busy} onClick={()=>void run(async()=>{const r=await api<{status:string}>(apiBase+'/api/payments/'+p.reference+'/verify',{});await load();return 'Payment status: '+(labels[r.status]||r.status)})}>Check status</button></article>)}</section>;
}

type Entitlements={plan:{id:string;name:string;premium:boolean;expiresAt:string|null};ai:{available:boolean;limit:number;used:number;resetsAt:string}};
// Study assistant. Limits and plan come from the server; this panel only displays them.
export function AssistantPanel({apiBase}:{apiBase:string}) {
  const [info,setInfo]=useState<Entitlements|null>(null),[answer,setAnswer]=useState<{answer:string;sources:string[];notice:string}|null>(null),{busy,run,status}=useTask();
  const load=useCallback(()=>api<Entitlements>(apiBase+'/api/entitlements').then(setInfo).catch(()=>setInfo(null)),[apiBase]);
  useEffect(()=>{void load()},[load]);
  if(!info)return null;
  const left=Math.max(0,info.ai.limit-info.ai.used);
  const submit=(e:React.FormEvent<HTMLFormElement>)=>{e.preventDefault();const form=e.currentTarget,question=String(new FormData(form).get('question')||'');setAnswer(null);
    void run(async()=>{try{setAnswer(await api(apiBase+'/api/ai/ask',{question}));form.reset();return 'Answer ready.'}finally{void load()}})};
  return <section className="panel account-panel"><div className="panel-head"><h2>Study assistant</h2><span className="pill">{info.plan.name}{info.plan.expiresAt?' until '+new Date(info.plan.expiresAt).toLocaleDateString():''}</span></div>
    <p className="meta">{info.ai.available?left+' of '+info.ai.limit+' requests left this month.':'The assistant has not been switched on yet.'}</p>
    {info.ai.available&&<form className="form" onSubmit={submit}><label>Ask a study or campus question<textarea name="question" required minLength={3} maxLength={2000}/></label>{status}<button className="primary" aria-busy={busy} disabled={busy||left===0}>{busy?'Thinking…':'Ask'}</button></form>}
    {answer&&<div className="notice" role="region" aria-label="Assistant answer"><p style={{whiteSpace:'pre-wrap'}}>{answer.answer}</p>{answer.sources.length>0&&<p className="meta">Verified campus entries used: {answer.sources.join(', ')}</p>}<p className="meta">{answer.notice}</p></div>}
  </section>;
}
