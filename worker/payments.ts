import { cancelSubscription, grantSubscription } from './entitlements.ts';
import { notify } from './operations.ts';
import { audit, hasRole, json, now, rateAllowed, readBody, readLimited, safeEqual, text, type Env, type UserRow } from './shared.ts';

export type ProviderName='paystack'|'remita';
export type PaymentItem={id:string;universityId:string;label:string;amountMinor:number;currency:string;provider?:ProviderName;grant?:{plan:string;days:number}};
// Providers translate their own vocabulary into these four states.
export type ProviderTransaction={status:'paid'|'failed'|'reversed'|'pending';reference:string;amountMinor:number;currency:string;modeMatches:boolean;providerId:string;email:string;userId:string;universityId:string};
// Provider boundary. Remita is deliberately absent from providerFor(): it needs the official API
// document and merchant credentials (see docs/operations.md). Adding it means implementing this
// interface and returning it from providerFor('remita'); nothing else needs to change.
export interface PaymentProvider {
  initialize(input:{email:string;amountMinor:number;currency:string;reference:string;callbackUrl:string;cancelUrl:string;userId:string;universityId:string}):Promise<{checkoutUrl:string}>;
  verify(reference:string):Promise<ProviderTransaction>;
}
type PaymentRow={id:string;user_id:string;university_id:string;provider:ProviderName;reference:string;amount_minor:number;currency:string;purpose:string;status:string;created_at:string;item_id:string};

function paystackMode(env:Env) {return env.PAYSTACK_MODE==='live'?'live':'test'}
// Fails closed unless the key matches the configured mode.
export function paystack(env:Env):PaymentProvider|null {
  const key=env.PAYSTACK_SECRET_KEY||'',mode=paystackMode(env);
  if(!key.startsWith('sk_'+mode+'_'))return null;
  const call=async(path:string,init?:RequestInit)=>{
    const response=await fetch('https://api.paystack.co'+path,{...init,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},signal:AbortSignal.timeout(10000)});
    const result=await response.json() as {status?:boolean;data?:Record<string,unknown>};
    if(!response.ok||result.status!==true||!result.data)throw new Error('provider-error');
    return result.data;
  };
  return {
    async initialize(input) {
      const data=await call('/transaction/initialize',{method:'POST',body:JSON.stringify({email:input.email,amount:input.amountMinor,currency:input.currency,reference:input.reference,callback_url:input.callbackUrl,
        metadata:{user_id:input.userId,university_id:input.universityId,cancel_action:input.cancelUrl}})});
      const checkoutUrl=String(data.authorization_url||'');
      if(!checkoutUrl.startsWith('https://checkout.paystack.com/'))throw new Error('provider-error');
      return {checkoutUrl};
    },
    async verify(reference) {
      const data=await call('/transaction/verify/'+encodeURIComponent(reference));
      let metadata=data.metadata as unknown;
      if(typeof metadata==='string'){try{metadata=JSON.parse(metadata)}catch{metadata={}}}
      const meta=(metadata||{}) as Record<string,unknown>,customer=(data.customer||{}) as Record<string,unknown>;
      const raw=String(data.status||''),status=raw==='success'?'paid':raw==='failed'?'failed':raw==='reversed'?'reversed':'pending';
      return {status,reference:String(data.reference||''),amountMinor:Number(data.amount),currency:String(data.currency||''),modeMatches:String(data.domain||'')===paystackMode(env),
        providerId:String(data.id||''),email:String(customer.email||'').toLowerCase(),userId:String(meta.user_id||''),universityId:String(meta.university_id||'')};
    }
  };
}

export function providerFor(env:Env,name:ProviderName):PaymentProvider|null {
  return name==='paystack'?paystack(env):null;
}
export function paymentItems(env:Env):PaymentItem[] {
  try {
    const items=JSON.parse(env.PAYMENT_ITEMS||'[]') as PaymentItem[];
    if(!Array.isArray(items))return [];
    return items.filter(i=>i&&typeof i.id==='string'&&/^[\w-]{1,64}$/.test(i.id)&&typeof i.universityId==='string'&&typeof i.label==='string'&&i.label.length>0&&i.label.length<=120&&
      Number.isSafeInteger(i.amountMinor)&&i.amountMinor>0&&/^[A-Z]{3}$/.test(i.currency)&&(i.provider===undefined||i.provider==='paystack'||i.provider==='remita')&&(i.grant===undefined||(i.grant.plan==='premium'&&Number.isInteger(i.grant.days)&&i.grant.days>0&&i.grant.days<=366)));
  }catch{return []}
}
function appUrls(request:Request) {
  const origin=request.headers.get('Origin')!;
  return origin==='https://dewebcore.github.io'?origin+'/campus-waymark/':origin+'/';
}

// The only path that may mark a payment successful: a server-side verification that matches our record.
async function settle(env:Env,row:PaymentRow,provider:PaymentProvider) {
  const tx=await provider.verify(row.reference);
  const owner=await env.DB.prepare('SELECT email FROM users WHERE id=? AND university_id=?').bind(row.user_id,row.university_id).first<{email:string}>();
  let status=row.status,mismatch:string[]=[];
  if(tx.status==='paid') {
    const checks:Record<string,boolean>={reference:tx.reference===row.reference,amount:tx.amountMinor===row.amount_minor,currency:tx.currency===row.currency,
      mode:tx.modeMatches,user:tx.userId===row.user_id&&!!owner&&tx.email===owner.email.toLowerCase(),university:tx.universityId===row.university_id};
    mismatch=Object.keys(checks).filter(name=>!checks[name]);
    if(!mismatch.length&&row.status!=='refunded')status='verified';
  } else if(tx.reference===row.reference) {
    if(tx.status==='failed'&&row.status==='pending')status='failed';
    if(tx.status==='reversed'&&row.status!=='refunded')status='refunded';
  }
  if(mismatch.length) {
    await env.DB.prepare("INSERT OR IGNORE INTO audit_logs(id,university_id,actor_id,action,target_type,target_id,details) VALUES(?,?,NULL,'payment_mismatch','payment',?,?)")
      .bind('payment-mismatch:'+row.id,row.university_id,row.id,JSON.stringify({mismatch})).run();
  }
  if(status!==row.status) {
    await env.DB.batch([
      // Conditional on the status we read, so concurrent deliveries cannot regress a record.
      env.DB.prepare("UPDATE payment_records SET status=?,provider_reference=?,updated_at="+now+" WHERE id=? AND status=?").bind(status,tx.providerId,row.id,row.status),
      env.DB.prepare("INSERT OR IGNORE INTO audit_logs(id,university_id,actor_id,action,target_type,target_id,details) VALUES(?,?,NULL,?,'payment',?,'{}')")
        .bind('payment:'+row.id+':'+status,row.university_id,'payment_'+status,row.id)
    ]);
  }
  // Entitlements follow the verified record, never the browser. Both calls are idempotent.
  if(status==='verified'||status==='refunded') {
    const item=paymentItems(env).find(i=>i.id===row.item_id&&(i.universityId==='*'||i.universityId===row.university_id));
    if(status==='verified'&&item?.grant)await grantSubscription(env,row.id,row.user_id,item.grant.plan,item.grant.days);
    if(status==='refunded')await cancelSubscription(env,row.id);
    await notify(env,row.user_id,row.university_id,item?.grant&&status==='verified'?'premium':'payment','payment:'+row.id+':'+status,status==='verified'?(item?.grant?'Premium is active':'Payment confirmed'):'Payment refunded',row.purpose+(status==='verified'&&item?.grant?'. Your higher limits apply now.':''),{type:'payment',id:row.reference});
  }
  if(status==='failed'&&row.status!=='failed')await notify(env,row.user_id,row.university_id,'payment','payment:'+row.id+':failed','Payment was not completed',row.purpose+'. You can try again from Finance.',{type:'payment',id:row.reference});
  return {status,mismatch:mismatch.length>0,providerStatus:tx.status};
}
const view=(row:PaymentRow)=>({reference:row.reference,purpose:row.purpose,amountMinor:row.amount_minor,currency:row.currency,status:row.status,createdAt:row.created_at});
const columns='id,user_id,university_id,provider,reference,amount_minor,currency,purpose,status,created_at,item_id';

export async function paymentRoute(request:Request,env:Env,url:URL,user:UserRow):Promise<Response|null> {
  // Only items whose provider is actually configured are offered; anything else stays invisible.
  const items=paymentItems(env).filter(item=>(item.universityId==='*'||item.universityId===user.university_id)&&!!providerFor(env,item.provider||'paystack'));
  const provider=paystack(env);
  if(url.pathname==='/api/admin/payments'&&request.method==='GET') {
    if(!hasRole(user,['platform_admin','university_admin']))return json({error:'University administrator permission required.'},403);
    const rows=await env.DB.prepare("SELECT p.reference,p.purpose,p.amount_minor,p.currency,p.status,p.created_at,u.name,u.email FROM payment_records p JOIN users u ON u.id=p.user_id WHERE p.status<>'verified' AND (?=1 OR p.university_id=?) ORDER BY p.created_at DESC LIMIT 100")
      .bind(hasRole(user,['platform_admin'])?1:0,user.university_id).all<Record<string,unknown>>();
    return json({items:rows.results});
  }
  if(url.pathname==='/api/payments'&&request.method==='GET') {
    const rows=await env.DB.prepare('SELECT '+columns+' FROM payment_records WHERE user_id=? AND university_id=? ORDER BY created_at DESC LIMIT 50').bind(user.id,user.university_id).all<PaymentRow>();
    const enabled=items.length>0;
    return json({enabled,testMode:paystackMode(env)==='test',items:enabled?items.map(({id,label,amountMinor,currency})=>({id,label,amountMinor,currency})):[],payments:rows.results.map(view)});
  }
  if(url.pathname==='/api/payments'&&request.method==='POST') {
    if(!items.length)return json({error:'Payments are not available.'},503);
    let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
    // The client chooses an item id and nothing else.
    const item=Object.keys(body).length===1?items.find(i=>i.id===text(body.itemId,64,true)):undefined;
    if(!item)return json({error:'Choose an available payment item.'},400);
    if(!await rateAllowed(request,env,'payment-start',user.id,10))return json({error:'Too many payment attempts. Try again in 15 minutes.'},429);
    const id=crypto.randomUUID(),reference='cw-'+id,app=appUrls(request),chosen=providerFor(env,item.provider||'paystack')!;
    await env.DB.prepare("INSERT INTO payment_records(id,user_id,university_id,provider,reference,amount_minor,currency,purpose,item_id) VALUES(?,?,?,?,?,?,?,?,?)")
      .bind(id,user.id,user.university_id,item.provider||'paystack',reference,item.amountMinor,item.currency,item.label,item.id).run();
    try {
      const {checkoutUrl}=await chosen.initialize({email:user.email,amountMinor:item.amountMinor,currency:item.currency,reference,callbackUrl:app+'?payment_return=1',cancelUrl:app+'?payment_cancel='+reference,userId:user.id,universityId:user.university_id});
      await audit(env,user.university_id,user.id,'payment_started','payment',id,{itemId:item.id}).run();
      return json({reference,checkoutUrl},201);
    } catch {
      await env.DB.prepare("UPDATE payment_records SET status='failed',updated_at="+now+" WHERE id=? AND status='pending'").bind(id).run();
      return json({error:'The payment provider could not start this payment. No charge was recorded.'},502);
    }
  }
  const match=url.pathname.match(/^\/api\/payments\/([\w-]+)\/(verify|cancel)$/);
  if(!match||request.method!=='POST')return null;
  const [,reference,action]=match;
  const platform=hasRole(user,['platform_admin']),admin=platform||hasRole(user,['university_admin']);
  const row=await env.DB.prepare('SELECT '+columns+' FROM payment_records WHERE reference=?').bind(reference).first<PaymentRow>();
  const allowed=row&&(row.user_id===user.id||action==='verify'&&admin&&(platform||row.university_id===user.university_id));
  if(!row||!allowed)return json({error:'Payment not found.'},404);
  const rowProvider=providerFor(env,(row as PaymentRow&{provider:ProviderName}).provider);
  if(!rowProvider)return json({error:'This payment provider is not available.'},503);
  if(!await rateAllowed(request,env,'payment-verify',user.id,30))return json({error:'Too many checks. Try again in 15 minutes.'},429);
  let result:Awaited<ReturnType<typeof settle>>|null=null;
  try{result=await settle(env,row,rowProvider)}catch{if(action==='verify')return json({error:'The provider could not confirm this payment yet. Try again later.'},502)}
  let status=result?.status||row.status;
  // Cancelling is only a label on an unpaid record; a later verified success still wins.
  if(action==='cancel'&&status==='pending'&&result?.providerStatus!=='paid') {
    await env.DB.prepare("UPDATE payment_records SET status='cancelled',updated_at="+now+" WHERE id=? AND status='pending'").bind(row.id).run();
    status='cancelled';
  }
  if(row.user_id!==user.id)await audit(env,row.university_id,user.id,'payment_reconciled','payment',row.id,{status}).run();
  return json({reference,status,needsReview:!!result?.mismatch});
}

async function hmac(secret:string,parts:Uint8Array[]) {
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-512'},false,['sign']);
  const data=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let offset=0;for(const p of parts){data.set(p,offset);offset+=p.length}
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,data)),b=>b.toString(16).padStart(2,'0')).join('');
}
// With a signing secret, only the timestamped header is accepted (no downgrade to the legacy one).
export async function validSignature(env:Env,headers:Headers,raw:Uint8Array,nowSeconds=Math.floor(Date.now()/1000)) {
  if(env.PAYSTACK_WEBHOOK_SECRET) {
    const parts=(headers.get('Paystack-Signature')||'').split(',').map(p=>p.trim());
    const times=parts.filter(p=>p.startsWith('t=')).map(p=>p.slice(2));
    if(times.length!==1||!/^\d+$/.test(times[0])||Math.abs(nowSeconds-Number(times[0]))>300)return false;
    const expected=await hmac(env.PAYSTACK_WEBHOOK_SECRET,[new TextEncoder().encode(times[0]+'.'),raw]);
    return parts.filter(p=>p.startsWith('v1=')).some(p=>safeEqual(p.slice(p.indexOf(':')+1),expected));
  }
  return safeEqual(headers.get('X-Paystack-Signature')||'',await hmac(env.PAYSTACK_SECRET_KEY!,[raw]));
}
export async function paystackWebhook(request:Request,env:Env):Promise<Response> {
  const provider=paystack(env);
  // Non-2xx makes Paystack retry, so nothing is lost while configuration is incomplete.
  if(!provider)return json({error:'Payments are not configured.'},503);
  let raw:Uint8Array;try{raw=await readLimited(request,65536)}catch{return json({error:'Invalid request'},400)}
  if(!await validSignature(env,request.headers,raw))return json({error:'Invalid signature'},401);
  let event:{event?:unknown;data?:Record<string,unknown>};try{event=JSON.parse(new TextDecoder().decode(raw))}catch{return json({error:'Invalid request'},400)}
  const type=String(event?.event||''),data=event?.data||{};
  if(type!=='charge.success'&&type!=='refund.processed')return json({ok:true,ignored:true});
  const reference=String(data.reference||data.transaction_reference||'');
  const row=await env.DB.prepare('SELECT '+columns+" FROM payment_records WHERE reference=? AND provider='paystack'").bind(reference).first<PaymentRow>();
  if(!row)return json({ok:true,ignored:true});
  const eventId=type+':'+String(data.id||reference);
  if(await env.DB.prepare("SELECT 1 AS ok FROM payment_events WHERE provider='paystack' AND event_id=?").bind(eventId).first())return json({ok:true,duplicate:true});
  let result:Awaited<ReturnType<typeof settle>>;
  try{result=await settle(env,row,provider)}catch{return json({error:'Verification unavailable'},503)}
  // A success event the provider does not yet confirm is left unrecorded so it is retried.
  if(type==='charge.success'&&result.providerStatus!=='paid')return json({error:'Not yet confirmed'},503);
  await env.DB.prepare('INSERT OR IGNORE INTO payment_events(id,payment_id,provider,event_id,event_type,verified) VALUES(?,?,?,?,?,?)')
    .bind(crypto.randomUUID(),row.id,'paystack',eventId,type,result.mismatch?0:1).run();
  return json({ok:true});
}
