export type D1Result<T> = { results:T[]; success:boolean; meta:{changes:number} };
export interface Statement {
  bind(...values:unknown[]):Statement;
  all<T>():Promise<D1Result<T>>;
  first<T>():Promise<T|null>;
  run():Promise<D1Result<never>>;
}
export interface Database { prepare(sql:string):Statement; batch<T=unknown>(statements:Statement[]):Promise<D1Result<T>[]> }
export interface Assets { fetch(request:Request):Promise<Response> }
export interface Env {
  DB:Database; ASSETS?:Assets; TURNSTILE_SITE_KEY?:string; TURNSTILE_SECRET_KEY?:string;
  PAYSTACK_MODE?:string; PAYSTACK_SECRET_KEY?:string; PAYSTACK_WEBHOOK_SECRET?:string; PAYMENT_ITEMS?:string;
  EMAIL_RELAY_URL?:string; EMAIL_RELAY_TOKEN?:string;
  OWNER_BOOTSTRAP_SECRET?:string;
  MAP_TILE_URL?:string; MAP_TILE_ATTRIBUTION?:string; MAP_ROUTING_PROVIDER?:string; MAP_ROUTING_URL?:string; OWNER_EMAIL?:string; AI_COST_INPUT_USD_PER_M?:string; AI_DAILY_REQUEST_CAP?:string; AI_COST_OUTPUT_USD_PER_M?:string; GEMINI_API_KEY?:string; GEMINI_MODEL?:string;
}
export type UserRow = {id:string;email:string;name:string;faculty:string;department:string;level:string;university_id:string;university:string;workspace_data:string;workspace_rev?:number;roles?:string[]};
// Cloudflare's production runtime rejects PBKDF2 above 100,000 iterations (local workerd does not).
export const passwordRounds=100000;
export const now="strftime('%Y-%m-%dT%H:%M:%fZ','now')";

export function json(data:unknown,status=200,headers?:HeadersInit) {
  const result=new Headers(headers);
  result.set('Content-Type','application/json; charset=utf-8');
  result.set('Cache-Control','no-store');
  result.set('X-Content-Type-Options','nosniff');
  return new Response(JSON.stringify(data),{status,headers:result});
}
export function text(value:unknown,max:number,required=false) {
  if(typeof value!=='string')return required?null:'';
  const normalized=value.trim();
  return normalized.length<=max&&(!required||normalized.length>0)?normalized:null;
}
export function base64url(bytes:Uint8Array) {
  let binary='';for(const value of bytes)binary+=String.fromCharCode(value);
  return btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
export async function sha256(value:string) {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return base64url(new Uint8Array(bytes));
}
export async function passwordHash(password:string,salt:string) {
  const padded=salt.replaceAll('-','+').replaceAll('_','/');
  const raw=atob(padded+'='.repeat((4-padded.length%4)%4));
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:Uint8Array.from(raw,c=>c.charCodeAt(0)),iterations:passwordRounds},key,256);
  return base64url(new Uint8Array(bits));
}
export async function makePassword(password:string) {
  const salt=base64url(crypto.getRandomValues(new Uint8Array(16)));
  return 'pbkdf2-sha256$'+passwordRounds+'$'+salt+'$'+await passwordHash(password,salt);
}
export async function checkPassword(password:string,stored:string) {
  const [algorithm,rounds,salt,expected]=stored.split('$');
  if(algorithm!=='pbkdf2-sha256'||rounds!==String(passwordRounds)||!salt||!expected)return false;
  const actual=await passwordHash(password,salt);
  return safeEqual(actual,expected);
}
export function hasRole(user:UserRow,roles:string[]) {return (user.roles||[]).some(role=>roles.includes(role))}
export async function readBody(request:Request) {
  const bytes=await readLimited(request,160000);
  let data:unknown;try{data=JSON.parse(new TextDecoder().decode(bytes))}catch{throw new Error('invalid-body')}
  if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('invalid-body');
  return data as Record<string,unknown>;
}
export async function rateAllowed(request:Request,env:Env,scope:string,subject:string,max:number) {
  const ip=request.headers.get('CF-Connecting-IP')||'unknown';
  const key=await sha256(scope+'|'+ip+'|'+subject.toLowerCase());
  await env.DB.prepare("INSERT INTO auth_attempts(attempt_key,attempts,window_started_at) VALUES(?,1,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(attempt_key) DO UPDATE SET attempts=CASE WHEN datetime(auth_attempts.window_started_at,'+15 minutes')<=datetime('now') THEN 1 ELSE auth_attempts.attempts+1 END,window_started_at=CASE WHEN datetime(auth_attempts.window_started_at,'+15 minutes')<=datetime('now') THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE auth_attempts.window_started_at END,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')")
    .bind(key).run();
  if(crypto.getRandomValues(new Uint8Array(1))[0]<6)await env.DB.prepare("DELETE FROM auth_attempts WHERE datetime(window_started_at,'+1 day')<datetime('now')").run();
  const row=await env.DB.prepare('SELECT attempts FROM auth_attempts WHERE attempt_key=?').bind(key).first<{attempts:number}>();
  return (row?.attempts||0)<=max;
}
// Risk signals: failed sign-ins are counted per address and per account so the challenge appears only when needed.
async function failKey(request:Request,subject:string) {return sha256('fail|'+(request.headers.get('CF-Connecting-IP')||'unknown')+'|'+subject.toLowerCase())}
export async function failureCount(request:Request,env:Env,subject:string) {
  const row=await env.DB.prepare("SELECT attempts FROM auth_attempts WHERE attempt_key=? AND datetime(window_started_at,'+15 minutes')>datetime('now')").bind(await failKey(request,subject)).first<{attempts:number}>();
  return row?.attempts||0;
}
export async function recordFailure(request:Request,env:Env,subject:string) {
  await env.DB.prepare("INSERT INTO auth_attempts(attempt_key,attempts,window_started_at) VALUES(?,1,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(attempt_key) DO UPDATE SET attempts=CASE WHEN datetime(auth_attempts.window_started_at,'+15 minutes')<=datetime('now') THEN 1 ELSE auth_attempts.attempts+1 END,window_started_at=CASE WHEN datetime(auth_attempts.window_started_at,'+15 minutes')<=datetime('now') THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE auth_attempts.window_started_at END").bind(await failKey(request,subject)).run();
}
export async function clearFailures(request:Request,env:Env,subject:string) {
  await env.DB.prepare('DELETE FROM auth_attempts WHERE attempt_key=?').bind(await failKey(request,subject)).run();
}
const turnstileHosts=new Set(['dewebcore.github.io','campus-waymark.pages.dev']);
export async function verifyTurnstile(request:Request,env:Env,token:string,action:string) {
  if(!env.TURNSTILE_SECRET_KEY||!token)return {ok:false,unavailable:!env.TURNSTILE_SECRET_KEY};
  try {
    const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret:env.TURNSTILE_SECRET_KEY,response:token,remoteip:request.headers.get('CF-Connecting-IP')||undefined,idempotency_key:crypto.randomUUID()})});
    if(!response.ok)return {ok:false,unavailable:true};
    const result=await response.json() as {success?:boolean;action?:string;hostname?:string};
    // Only hostnames that really serve the widget are accepted, whatever the Origin header says.
    const hostOk=typeof result.hostname==='string'&&(turnstileHosts.has(result.hostname)||result.hostname===new URL(request.url).hostname);
    return {ok:result.success===true&&result.action===action&&hostOk,unavailable:false};
  }catch{return {ok:false,unavailable:true}}
}
export function safeEqual(left:string,right:string) {
  const a=new TextEncoder().encode(left),b=new TextEncoder().encode(right);
  if(a.length!==b.length)return false;
  let difference=0;for(let i=0;i<a.length;i++)difference|=a[i]^b[i];
  return difference===0;
}
export function randomToken() {return base64url(crypto.getRandomValues(new Uint8Array(32)))}
export function audit(env:Env,universityId:string|null,actorId:string|null,action:string,targetType:string,targetId:string,details:unknown) {
  return env.DB.prepare('INSERT INTO audit_logs(id,university_id,actor_id,action,target_type,target_id,details) VALUES(?,?,?,?,?,?,?)')
    .bind(crypto.randomUUID(),universityId,actorId,action,targetType,targetId,JSON.stringify(details));
}
export async function readLimited(request:Request,max:number) {
  if(Number(request.headers.get('Content-Length')||0)>max)throw new Error('payload-too-large');
  if(!request.body)throw new Error('invalid-body');
  const reader=request.body.getReader(),chunks:Uint8Array[]=[];let total=0;
  try {
    while(true) {
      const {done,value}=await reader.read();if(done)break;
      total+=value.byteLength;
      if(total>max){await reader.cancel();throw new Error('payload-too-large')}
      chunks.push(value);
    }
  } finally {reader.releaseLock()}
  const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
  return bytes;
}
