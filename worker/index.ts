import type { CatalogRecord } from '../src/catalog';
import { claimOwner } from './bootstrap.ts';
import { emailConfigured, recoveryAccountRoute, recoveryPublicRoute, type Defer } from './recovery.ts';
import { paymentRoute, paystackWebhook } from './payments.ts';

type Area = 'academic' | 'finance' | 'campus' | 'onboarding' | 'community' | 'opportunities' | 'announcements' | 'actions';
type Entry = { id:string; area:Area; title:string; detail:string; date:string; category:string; status:string; amount:number; source:string; [key:string]:unknown };
type D1Result<T> = { results:T[]; success:boolean; meta:{changes:number} };
interface Statement {
  bind(...values:unknown[]):Statement;
  all<T>():Promise<D1Result<T>>;
  first<T>():Promise<T|null>;
  run():Promise<D1Result<never>>;
}
interface Database { prepare(sql:string):Statement; batch<T=unknown>(statements:Statement[]):Promise<D1Result<T>[]> }
interface Assets { fetch(request:Request):Promise<Response> }
interface Env { DB:Database; ASSETS?:Assets; TURNSTILE_SITE_KEY?:string; TURNSTILE_SECRET_KEY?:string; PAYSTACK_MODE?:string; PAYSTACK_SECRET_KEY?:string; PAYSTACK_WEBHOOK_SECRET?:string; PAYMENT_ITEMS?:string; EMAIL_RELAY_URL?:string; EMAIL_RELAY_TOKEN?:string; OWNER_BOOTSTRAP_SECRET?:string; OWNER_BOOTSTRAP_ALLOW_PENDING?:string }
type UserRow = {id:string;email:string;name:string;faculty:string;department:string;level:string;university_id:string;university:string;workspace_data:string;roles?:string[]};
const areas = new Set<Area>(['academic','finance','campus','onboarding','community','opportunities','announcements','actions']);
const manualQuestion='What private phrase did you choose for manual student verification?';
const frontendOrigins=new Set(['https://dewebcore.github.io','https://campus-waymark.pages.dev','http://localhost:5173','http://127.0.0.1:5173','http://localhost:8787','http://127.0.0.1:8787']);
const sessionDays = 7;

function json(data:unknown,status=200,headers?:HeadersInit) {
  const result=new Headers(headers);
  result.set('Content-Type','application/json; charset=utf-8');
  result.set('Cache-Control','no-store');
  result.set('X-Content-Type-Options','nosniff');
  return new Response(JSON.stringify(data),{status,headers:result});
}
function previewPage() {
  const destination='https://campus-waymark.pages.dev/';
  return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Open Campus Waymark</title><body style="font:16px system-ui,sans-serif;max-width:42rem;margin:12vh auto;padding:2rem;color:#20372e"><h1>Open the live Campus Waymark app</h1><p>Cloudflare’s dashboard preview does not include the static asset binding. Open the Campus Waymark site directly.</p><p><a href="'+destination+'" target="_top" rel="noopener">Open Campus Waymark</a></p></body></html>',{status:200,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
function text(value:unknown,max:number,required=false) {
  if(typeof value!=='string')return required?null:'';
  const normalized=value.trim();
  return normalized.length<=max&&(!required||normalized.length>0)?normalized:null;
}
function cookieValue(request:Request,name:string) {
  const cookies=request.headers.get('Cookie')||'';
  for(const part of cookies.split(';')) {
    const at=part.indexOf('=');
    if(at>=0&&part.slice(0,at).trim()===name)return part.slice(at+1).trim();
  }
  return '';
}
function base64url(bytes:Uint8Array) {
  let binary='';for(const value of bytes)binary+=String.fromCharCode(value);
  return btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
async function sha256(value:string) {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return base64url(new Uint8Array(bytes));
}
async function passwordHash(password:string,salt:string) {
  const padded=salt.replaceAll('-','+').replaceAll('_','/');
  const raw=atob(padded+'='.repeat((4-padded.length%4)%4));
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:Uint8Array.from(raw,c=>c.charCodeAt(0)),iterations:100000},key,256);
  return base64url(new Uint8Array(bits));
}
async function makePassword(password:string) {
  const salt=base64url(crypto.getRandomValues(new Uint8Array(16)));
  return 'pbkdf2-sha256$100000$'+salt+'$'+await passwordHash(password,salt);
}
async function checkPassword(password:string,stored:string) {
  const [algorithm,rounds,salt,expected]=stored.split('$');
  if(algorithm!=='pbkdf2-sha256'||rounds!=='100000'||!salt||!expected)return false;
  const actual=await passwordHash(password,salt);
  const a=new TextEncoder().encode(actual),b=new TextEncoder().encode(expected);
  if(a.length!==b.length)return false;
  let difference=0;for(let i=0;i<a.length;i++)difference|=a[i]^b[i];
  return difference===0;
}
function cookie(token:string,maxAge:number) {
  return 'waymark_session='+token+'; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age='+maxAge;
}
function safeUser(row:UserRow) {
  let workspace:{entries:Entry[];readNoticeIds:string[]}={entries:[],readNoticeIds:[]};
  try {const parsed=JSON.parse(row.workspace_data);if(Array.isArray(parsed.entries))workspace={entries:parsed.entries,readNoticeIds:Array.isArray(parsed.readNoticeIds)?parsed.readNoticeIds:[]};} catch {}
  return {id:row.id,email:row.email,name:row.name,faculty:row.faculty,department:row.department,level:row.level,university:row.university,roles:row.roles||[],entries:workspace.entries,readNoticeIds:workspace.readNoticeIds};
}
async function rolesFor(env:Env,userId:string,universityId:string) {
  const rows=await env.DB.prepare("SELECT role FROM user_roles WHERE user_id=? AND (university_id=? OR (role='platform_admin' AND university_id IS NULL))").bind(userId,universityId).all<{role:string}>();
  return rows.results.map(row=>row.role);
}
function hasRole(user:UserRow,roles:string[]) {return (user.roles||[]).some(role=>roles.includes(role))}
async function currentUser(request:Request,env:Env) {
  const token=cookieValue(request,'waymark_session');
  if(!token||token.length>128)return null;
  const user=await env.DB.prepare("SELECT u.id,u.email,u.name,u.faculty,u.department,u.level,u.university_id,v.name AS university,u.workspace_data FROM sessions s JOIN users u ON u.id=s.user_id JOIN universities v ON v.id=u.university_id WHERE s.token_hash=? AND s.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') AND u.status='active' AND u.verification_status='verified'")
    .bind(await sha256(token)).first<UserRow>();
  return user?{...user,roles:await rolesFor(env,user.id,user.university_id)}:null;
}
function validOrigin(request:Request,url:URL) {
  const origin=request.headers.get('Origin');
  if(origin&&origin!==url.origin&&!frontendOrigins.has(origin))return false;
  return request.headers.get('Sec-Fetch-Site')!=='cross-site'||(origin!==null&&frontendOrigins.has(origin));
}
function addCors(request:Request,url:URL,response:Response) {
  const origin=request.headers.get('Origin');
  if(!origin||origin!==url.origin&&!frontendOrigins.has(origin))return response;
  const headers=new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin',origin);
  headers.set('Access-Control-Allow-Credentials','true');
  headers.set('Access-Control-Allow-Methods','GET, POST, PUT, PATCH, OPTIONS');
  headers.set('Access-Control-Allow-Headers','Content-Type');
  headers.set('Access-Control-Max-Age','600');
  headers.append('Vary','Origin');
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
async function readBody(request:Request) {
  const length=Number(request.headers.get('Content-Length')||0);
  if(length>160000)throw new Error('payload-too-large');
  if(!request.body)throw new Error('invalid-body');
  const reader=request.body.getReader(),chunks:Uint8Array[]=[];let total=0;
  try {
    while(true) {
      const {done,value}=await reader.read();if(done)break;
      total+=value.byteLength;
      if(total>160000){await reader.cancel();throw new Error('payload-too-large')}
      chunks.push(value);
    }
  } finally {reader.releaseLock()}
  const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
  let data:unknown;try{data=JSON.parse(new TextDecoder().decode(bytes))}catch{throw new Error('invalid-body')}
  if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('invalid-body');
  return data as Record<string,unknown>;
}
async function rateAllowed(request:Request,env:Env,scope:string,subject:string,max:number) {
  const ip=request.headers.get('CF-Connecting-IP')||'unknown';
  const key=await sha256(scope+'|'+ip+'|'+subject.toLowerCase());
  await env.DB.prepare("INSERT INTO auth_attempts(attempt_key,attempts,window_started_at) VALUES(?,1,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(attempt_key) DO UPDATE SET attempts=CASE WHEN datetime(auth_attempts.window_started_at,'+15 minutes')<=datetime('now') THEN 1 ELSE auth_attempts.attempts+1 END,window_started_at=CASE WHEN datetime(auth_attempts.window_started_at,'+15 minutes')<=datetime('now') THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE auth_attempts.window_started_at END,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')")
    .bind(key).run();
  const row=await env.DB.prepare('SELECT attempts FROM auth_attempts WHERE attempt_key=?').bind(key).first<{attempts:number}>();
  return (row?.attempts||0)<=max;
}
async function verifyTurnstile(request:Request,env:Env,token:string,action:string) {
  if(!env.TURNSTILE_SECRET_KEY||!token)return {ok:false,unavailable:!env.TURNSTILE_SECRET_KEY};
  try {
    const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret:env.TURNSTILE_SECRET_KEY,response:token,remoteip:request.headers.get('CF-Connecting-IP')||undefined,idempotency_key:crypto.randomUUID()})});
    if(!response.ok)return {ok:false,unavailable:true};
    const result=await response.json() as {success?:boolean;action?:string;hostname?:string};
    const origin=request.headers.get('Origin');
    const expectedHost=origin?new URL(origin).hostname:new URL(request.url).hostname;
    return {ok:result.success===true&&result.action===action&&result.hostname===expectedHost,unavailable:false};
  }catch{return {ok:false,unavailable:true}}
}
function validEntry(value:unknown):value is Entry {
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const item=value as Record<string,unknown>;
  return typeof item.id==='string'&&item.id.length>0&&item.id.length<=80&&areas.has(item.area as Area)&&
    typeof item.title==='string'&&item.title.trim().length>0&&item.title.length<=200&&
    typeof item.detail==='string'&&item.detail.length<=8000&&typeof item.date==='string'&&item.date.length<=32&&
    typeof item.category==='string'&&item.category.length<=100&&typeof item.status==='string'&&item.status.length<=40&&
    typeof item.amount==='number'&&Number.isFinite(item.amount)&&item.amount>=0&&item.amount<=1e12&&
    typeof item.source==='string'&&item.source.length<=2000;
}
async function routeApi(request:Request,env:Env,url:URL,defer:Defer):Promise<Response> {
  if(url.pathname==='/api/payments/webhook/paystack'&&request.method==='POST')return paystackWebhook(request,env);
  if(url.pathname==='/api/status'&&request.method==='GET') {
    const result=await env.DB.prepare('SELECT 1 AS ready').all<{ready:number}>();
    return json({service:'Campus Waymark',database:result.results[0]?.ready===1});
  }
  if(url.pathname==='/api/config'&&request.method==='GET')return json({turnstileSiteKey:env.TURNSTILE_SITE_KEY||'',emailRecovery:emailConfigured(env)});
  if(url.pathname==='/api/universities'&&request.method==='GET') {
    const result=await env.DB.prepare('SELECT id,name,slug,map_center_lat,map_center_lon,map_zoom,map_center_status,map_center_source FROM universities ORDER BY name COLLATE NOCASE LIMIT 200').all<Record<string,unknown>>();
    return json({items:result.results});
  }
  if(url.pathname==='/api/auth/verification/check'&&request.method==='POST') {
    if(!validOrigin(request,url))return json({error:'Cross-site request rejected'},403);
    let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
    const email=text(body.email,254,true)?.toLowerCase(),answer=text(body.securityAnswer,128,true),turnstileToken=text(body.turnstileToken,2048,true);
    if(!email||!answer||!turnstileToken)return json({error:'Enter the email and private verification phrase, and complete the security check.'},400);
    if(!await rateAllowed(request,env,'manual-verification',email,5))return json({error:'Too many verification attempts. Try again in 15 minutes.'},429);
    const challenge=await verifyTurnstile(request,env,turnstileToken,'manual-check');
    if(!challenge.ok)return json({error:challenge.unavailable?'Bot protection is temporarily unavailable. Try again later.':'Security check failed. Please complete it again.'},challenge.unavailable?503:403);
    const row=await env.DB.prepare("SELECT id,verification_status,security_question,security_answer_hash FROM users WHERE email=? AND status='active'").bind(email).first<{id:string;verification_status:string;security_question:string;security_answer_hash:string}>();
    if(row&&row.verification_status==='pending'&&row.security_question===manualQuestion&&await checkPassword(answer.toLocaleLowerCase('en-US'),row.security_answer_hash)) {
      await env.DB.prepare("UPDATE users SET security_question_passed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND verification_status='pending'").bind(row.id).run();
      await env.DB.prepare("UPDATE manual_verification_requests SET reason='Security question passed; offline student review still required',submitted_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id=? AND status='pending'").bind(row.id).run();
    }
    return json({verification:{status:'pending',message:'If the account details were correct, the manual review record was updated. An operator must still verify your student identity in person or through a trusted channel.'}},202);
  }
  if(url.pathname==='/api/catalog'&&request.method==='GET') {
    const university=url.searchParams.get('university')||'Obafemi Awolowo University';
    const area=url.searchParams.get('area')||'';
    const search='%'+(url.searchParams.get('q')||'').trim()+'%';
    const limit=Math.min(100,Math.max(1,Math.floor(Number(url.searchParams.get('limit'))||50)));
    const offset=Math.max(0,Math.floor(Number(url.searchParams.get('offset'))||0));
    const result=await env.DB.prepare("SELECT * FROM catalog WHERE university=? AND status='Published' AND (?='' OR area=?) AND (title LIKE ? OR detail LIKE ? OR course LIKE ?) ORDER BY updated_at DESC,id ASC LIMIT ? OFFSET ?")
      .bind(university,area,area,search,search,search,limit+1,offset).all<CatalogRecord>();
    return json({items:result.results.slice(0,limit),nextOffset:result.results.length>limit?offset+limit:null});
  }
  if(!validOrigin(request,url))return json({error:'Cross-site request rejected'},403);
  if(request.method!=='GET'&&/^\/api\/(auth\/recovery|auth\/email|bootstrap|payments|admin)(\/|$)/.test(url.pathname)&&!request.headers.get('Origin'))return json({error:'Cross-site request rejected'},403);
  if(url.pathname==='/api/bootstrap/claim'&&request.method==='POST')return claimOwner(request,env);
  const publicRecovery=await recoveryPublicRoute(request,env,url,defer);if(publicRecovery)return publicRecovery;
  if(url.pathname==='/api/auth/register'&&request.method==='POST') {
    let body:Record<string,unknown>;
    try{body=await readBody(request)}catch(e){return json({error:e instanceof Error&&e.message==='payload-too-large'?'Request too large':'Invalid request body'},400)}
    const email=text(body.email,254,true)?.toLowerCase();
    const name=text(body.name,100,true);
    const password=typeof body.password==='string'?body.password:'';
    const faculty=text(body.faculty,160),department=text(body.department,160),level=text(body.level,40);
    const securityQuestion=text(body.securityQuestion,160,true),securityAnswer=text(body.securityAnswer,128,true);
    const turnstileToken=text(body.turnstileToken,2048,true);
    const university=text(body.university,160)||'Obafemi Awolowo University';
    if(!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!name||faculty===null||department===null||level===null||password.length<12||password.length>128||securityQuestion!==manualQuestion||!securityAnswer||securityAnswer.length<12||!turnstileToken)
      return json({error:'Enter your profile details, a password of 12–128 characters, a 12–128 character private verification phrase, and complete the security check.'},400);
    if(!await rateAllowed(request,env,'register',email,5))return json({error:'Too many registration attempts. Try again in 15 minutes.'},429);
    const challenge=await verifyTurnstile(request,env,turnstileToken,'register');
    if(!challenge.ok)return json({error:challenge.unavailable?'Bot protection is temporarily unavailable. Try again later.':'Security check failed. Please complete it again.'},challenge.unavailable?503:403);
    const universityRow=await env.DB.prepare('SELECT id FROM universities WHERE name=?').bind(university).first<{id:string}>();
    if(!universityRow)return json({error:'This university is not available yet.'},400);
    const userId=crypto.randomUUID();
    try{
      await env.DB.prepare("INSERT INTO users(id,email,password_hash,name,faculty,department,level,university_id,verification_status,security_question,security_answer_hash,verified_at,verified_by) VALUES(?,?,?,?,?,?,?,?,'pending',?,?,'','')")
        .bind(userId,email,await makePassword(password),name,faculty,department,level,universityRow.id,securityQuestion,await makePassword(securityAnswer.toLocaleLowerCase('en-US'))).run();
      await env.DB.prepare("INSERT INTO manual_verification_requests(id,user_id,university_id,reason) VALUES(?,?,?,'New student account')")
        .bind(crypto.randomUUID(),userId,universityRow.id).run();
      return json({verification:{status:'pending',message:'Your account is waiting for manual student verification. You can sign in after a Cloudflare administrator approves it.'}},202);
    }catch{return json({error:'An account with this email may already exist.'},409)}
  }
  if(url.pathname==='/api/auth/login'&&request.method==='POST') {
    let body:Record<string,unknown>;
    try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
    const email=text(body.email,254,true)?.toLowerCase(),password=typeof body.password==='string'?body.password:'',turnstileToken=text(body.turnstileToken,2048,true);
    if(!email||!password||password.length>128||!turnstileToken)return json({error:'Enter your email and password, and complete the security check.'},400);
    if(!await rateAllowed(request,env,'login',email,8))return json({error:'Too many sign-in attempts. Try again in 15 minutes.'},429);
    const challenge=await verifyTurnstile(request,env,turnstileToken,'login');
    if(!challenge.ok)return json({error:challenge.unavailable?'Bot protection is temporarily unavailable. Try again later.':'Security check failed. Please complete it again.'},challenge.unavailable?503:403);
    const row=await env.DB.prepare("SELECT u.id,u.email,u.password_hash,u.name,u.faculty,u.department,u.level,u.university_id,u.verification_status,v.name AS university,u.workspace_data FROM users u JOIN universities v ON v.id=u.university_id WHERE u.email=? AND u.status='active'")
      .bind(email).first<UserRow&{password_hash:string;verification_status:string}>();
    if(!row||!await checkPassword(password,row.password_hash))return json({error:'Email or password is incorrect.'},401);
    if(row.verification_status!=='verified')return json({error:row.verification_status==='rejected'?'This account was not approved. Contact the Campus Waymark administrator.':'Your account is waiting for manual student verification.'},403);
    const token=base64url(crypto.getRandomValues(new Uint8Array(32)));
    await env.DB.prepare("INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES(?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now','+7 days'))")
      .bind(crypto.randomUUID(),row.id,await sha256(token)).run();
    row.roles=await rolesFor(env,row.id,row.university_id);
    return json({user:safeUser(row)},200,{'Set-Cookie':cookie(token,sessionDays*86400)});
  }
  if(url.pathname==='/api/auth/logout'&&request.method==='POST') {
    const token=cookieValue(request,'waymark_session');
    if(token)await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256(token)).run();
    return json({ok:true},200,{'Set-Cookie':cookie('',0)});
  }
  const user=await currentUser(request,env);
  if(!user)return json({error:'Sign in required.'},401);
  const extra=await recoveryAccountRoute(request,env,url,user)||await paymentRoute(request,env,url,user);if(extra)return extra;
  if(url.pathname==='/api/me'&&request.method==='GET')return json({user:safeUser(user)});
  if(url.pathname==='/api/admin/verification'&&request.method==='GET') {
    if(!hasRole(user,['platform_admin','university_admin']))return json({error:'University administrator permission required.'},403);
    const platform=hasRole(user,['platform_admin']);
    const rows=await env.DB.prepare("SELECT r.id AS request_id,u.id AS user_id,u.name,u.email,u.faculty,u.department,u.level,v.name AS university,u.security_question_passed_at,r.submitted_at,r.reason FROM manual_verification_requests r JOIN users u ON u.id=r.user_id JOIN universities v ON v.id=r.university_id WHERE r.status='pending' AND (?=1 OR r.university_id=?) ORDER BY r.submitted_at LIMIT 200").bind(platform?1:0,user.university_id).all<Record<string,unknown>>();
    return json({items:rows.results});
  }
  const verificationMatch=url.pathname.match(/^\/api\/admin\/verification\/([\w-]+)$/);
  if(verificationMatch&&request.method==='PATCH') {
    if(!hasRole(user,['platform_admin','university_admin']))return json({error:'University administrator permission required.'},403);
    let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
    const status=text(body.status,20,true),note=text(body.note,500,true);if((status!=='approved'&&status!=='rejected')||!note)return json({error:'Choose approval or rejection and provide a short note.'},400);
    if(status==='approved'&&body.identityConfirmed!==true)return json({error:'Confirm that student identity was checked through a trusted channel.'},400);
    const platform=hasRole(user,['platform_admin']);
    const requestRow=await env.DB.prepare("SELECT user_id,university_id FROM manual_verification_requests WHERE id=? AND status='pending' AND (?=1 OR university_id=?)").bind(verificationMatch[1],platform?1:0,user.university_id).first<{user_id:string;university_id:string}>();
    if(!requestRow)return json({error:'Pending verification request not found.'},404);
    if(status==='approved') {
      const result=await env.DB.prepare("UPDATE users SET verification_status='verified',verified_by=?,verified_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),verification_note=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND verification_status='pending' AND security_question_passed_at<>''").bind(user.id,note,requestRow.user_id).run();
      if(!result.meta.changes)return json({error:'The private phrase check must pass before account approval.'},409);
    } else {
      await env.DB.prepare("UPDATE users SET verification_status='rejected',verified_by=?,verified_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),verification_note=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND verification_status='pending'").bind(user.id,note,requestRow.user_id).run();
    }
    await env.DB.batch([
      env.DB.prepare("UPDATE manual_verification_requests SET status=?,reviewed_by=?,reviewed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),review_note=? WHERE id=? AND status='pending'").bind(status,user.id,note,verificationMatch[1]),
      env.DB.prepare('INSERT INTO audit_logs(id,university_id,actor_id,action,target_type,target_id,details) VALUES(?,?,?,?,?,?,?)').bind(crypto.randomUUID(),requestRow.university_id,user.id,'student_verification_'+status,'verification_request',verificationMatch[1],JSON.stringify({userId:requestRow.user_id,note}))
    ]);
    return json({ok:true,status});
  }
  if(url.pathname==='/api/admin/reports'&&request.method==='GET') {
    if(!hasRole(user,['platform_admin','university_admin','moderator']))return json({error:'Moderator permission required.'},403);
    const platform=hasRole(user,['platform_admin']);
    const rows=await env.DB.prepare("SELECT r.id,r.target_type,r.target_id,r.reason,r.status,r.created_at,u.name AS reporter,v.name AS university,COALESCE(p.content,c.content,'') AS target_content FROM content_reports r JOIN users u ON u.id=r.reporter_id JOIN universities v ON v.id=r.university_id LEFT JOIN community_posts p ON r.target_type='post' AND p.id=r.target_id LEFT JOIN community_comments c ON r.target_type='comment' AND c.id=r.target_id WHERE r.status IN ('open','reviewing') AND (?=1 OR r.university_id=?) ORDER BY r.created_at LIMIT 200").bind(platform?1:0,user.university_id).all<Record<string,unknown>>();
    return json({items:rows.results});
  }
  const reportMatch=url.pathname.match(/^\/api\/admin\/reports\/([\w-]+)$/);
  if(reportMatch&&request.method==='PATCH') {
    if(!hasRole(user,['platform_admin','university_admin','moderator']))return json({error:'Moderator permission required.'},403);
    let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
    const status=text(body.status,20,true),note=text(body.note,500,true);if((status!=='resolved'&&status!=='dismissed')||!note)return json({error:'Choose resolved or dismissed and provide a short note.'},400);
    const platform=hasRole(user,['platform_admin']);
    const report=await env.DB.prepare('SELECT target_type,target_id,university_id FROM content_reports WHERE id=? AND status IN (\'open\',\'reviewing\') AND (?=1 OR university_id=?)').bind(reportMatch[1],platform?1:0,user.university_id).first<{target_type:string;target_id:string;university_id:string}>();
    if(!report)return json({error:'Open report not found.'},404);
    const targetStatus=body.targetStatus==='hidden'||body.targetStatus==='removed'?body.targetStatus:'';
    if(targetStatus&&status!=='resolved')return json({error:'Content can be hidden or removed only while resolving its report.'},400);
    if(targetStatus&&report.target_type==='post')await env.DB.prepare("UPDATE community_posts SET status=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND community_id IN (SELECT id FROM communities WHERE university_id=?)").bind(targetStatus,report.target_id,report.university_id).run();
    if(targetStatus&&report.target_type==='comment')await env.DB.prepare("UPDATE community_comments SET status=? WHERE id=? AND post_id IN (SELECT p.id FROM community_posts p JOIN communities c ON c.id=p.community_id WHERE c.university_id=?)").bind(targetStatus,report.target_id,report.university_id).run();
    await env.DB.batch([
      env.DB.prepare("UPDATE content_reports SET status=?,reviewed_by=?,reviewed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(status,user.id,reportMatch[1]),
      env.DB.prepare('INSERT INTO audit_logs(id,university_id,actor_id,action,target_type,target_id,details) VALUES(?,?,?,?,?,?,?)').bind(crypto.randomUUID(),report.university_id,user.id,'content_report_'+status,report.target_type,report.target_id,JSON.stringify({note,targetStatus}))
    ]);
    return json({ok:true,status,targetStatus});
  }
  if(url.pathname==='/api/admin/universities'&&request.method==='POST') {
    if(!hasRole(user,['platform_admin']))return json({error:'Platform administrator permission required.'},403);
    let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
    const name=text(body.name,160,true),slug=text(body.slug,80,true)?.toLowerCase();
    if(!name||!slug||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))return json({error:'Enter a university name and a lowercase URL-safe slug.'},400);
    const id=crypto.randomUUID();
    try{await env.DB.prepare('INSERT INTO universities(id,name,slug) VALUES(?,?,?)').bind(id,name,slug).run()}catch{return json({error:'That university name or slug is already in use.'},409)}
    await env.DB.prepare('INSERT INTO audit_logs(id,university_id,actor_id,action,target_type,target_id,details) VALUES(?,NULL,?,?,?,?,?)').bind(crypto.randomUUID(),user.id,'university_provisioned','university',id,JSON.stringify({name,slug})).run();
    return json({id,name,slug},201);
  }
  if(url.pathname==='/api/admin/universities/map'&&request.method==='PUT') {
    if(!hasRole(user,['platform_admin','university_admin']))return json({error:'University administrator permission required.'},403);
    let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
    const platform=hasRole(user,['platform_admin']),university=platform?text(body.university,160,true):user.university;
    const latitude=typeof body.latitude==='number'?body.latitude:Number.NaN,longitude=typeof body.longitude==='number'?body.longitude:Number.NaN,zoom=typeof body.zoom==='number'?body.zoom:15,verified=body.institutionVerified===true,source=text(body.source,2000);
    if(!university||!Number.isFinite(latitude)||latitude < -90||latitude>90||!Number.isFinite(longitude)||longitude < -180||longitude>180||!Number.isInteger(zoom)||zoom<10||zoom>18||source===null||(verified&&!/^https:\/\//i.test(source)))return json({error:'Enter a valid campus center, zoom 10–18, and an HTTPS institutional map source when confirming it.'},400);
    const tenant=await env.DB.prepare('SELECT id FROM universities WHERE name=?').bind(university).first<{id:string}>();if(!tenant)return json({error:'University tenant not found.'},404);
    const status=verified?'institution-verified':'unverified';
    await env.DB.prepare('UPDATE universities SET map_center_lat=?,map_center_lon=?,map_zoom=?,map_center_status=?,map_center_source=? WHERE id=?').bind(latitude,longitude,zoom,status,verified?source:'',tenant.id).run();
    await env.DB.prepare('INSERT INTO audit_logs(id,university_id,actor_id,action,target_type,target_id,details) VALUES(?,?,?,?,?,?,?)').bind(crypto.randomUUID(),tenant.id,user.id,'university_map_center_updated','university',tenant.id,JSON.stringify({latitude,longitude,zoom,status,source:verified?source:''})).run();
    return json({ok:true,status});
  }
  if(url.pathname==='/api/admin/roles'&&request.method==='POST') {
    const platform=hasRole(user,['platform_admin']),universityAdmin=hasRole(user,['university_admin']);
    if(!platform&&!universityAdmin)return json({error:'Administrator permission required.'},403);
    let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
    const email=text(body.email,254,true)?.toLowerCase(),role=text(body.role,40,true),universityName=platform?text(body.university,160,true):user.university;
    if(!email||!universityName||role!=='moderator'&&!(platform&&role==='university_admin'))return json({error:'Choose a verified account, university, and allowed role.'},400);
    const tenant=await env.DB.prepare('SELECT id FROM universities WHERE name=?').bind(universityName).first<{id:string}>();if(!tenant)return json({error:'University tenant not found.'},404);
    if(!platform&&tenant.id!==user.university_id)return json({error:'You can manage operators only for your own university.'},403);
    const target=await env.DB.prepare("SELECT id FROM users WHERE email=? AND university_id=? AND status='active' AND verification_status='verified'").bind(email,tenant.id).first<{id:string}>();if(!target)return json({error:'Verified account not found in this university.'},404);
    await env.DB.prepare('INSERT INTO user_roles(user_id,university_id,role,granted_by) VALUES(?,?,?,?) ON CONFLICT(user_id,university_id,role) DO NOTHING').bind(target.id,tenant.id,role,user.id).run();
    await env.DB.prepare('INSERT INTO audit_logs(id,university_id,actor_id,action,target_type,target_id,details) VALUES(?,?,?,?,?,?,?)').bind(crypto.randomUUID(),tenant.id,user.id,'operator_role_granted','user',target.id,JSON.stringify({role})).run();
    return json({ok:true,role});
  }
  if(url.pathname==='/api/admin/catalog'&&request.method==='GET') {
    if(!hasRole(user,['platform_admin','university_admin']))return json({error:'University administrator permission required.'},403);
    const platform=hasRole(user,['platform_admin']);
    const rows=await env.DB.prepare("SELECT id,university,area,title,detail,source,verification,updated_at FROM catalog WHERE status='Pending' AND (?=1 OR university=?) ORDER BY updated_at LIMIT 200").bind(platform?1:0,user.university).all<CatalogRecord>();
    return json({items:rows.results});
  }
  if(url.pathname==='/api/admin/catalog'&&request.method==='POST') {
    if(!hasRole(user,['platform_admin','university_admin']))return json({error:'University administrator permission required.'},403);
    let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
    const platform=hasRole(user,['platform_admin']),university=platform?text(body.university,160,true):user.university,area=text(body.area,40,true),title=text(body.title,200,true),detail=text(body.detail,8000),source=text(body.source,2000,true);
    if(!university||!area||!areas.has(area as Area)||!title||detail===null||!source||!/^https:\/\//i.test(source))return json({error:'Choose a university, valid catalog area, title, details, and an HTTPS source.'},400);
    const exists=await env.DB.prepare('SELECT 1 AS ok FROM universities WHERE name=?').bind(university).first<{ok:number}>();if(!exists)return json({error:'University tenant not found.'},404);
    const id=crypto.randomUUID();await env.DB.prepare("INSERT INTO catalog(id,university,area,title,detail,source,status,verification,submitted_by,publisher_type) VALUES(?,?,?,?,?,?,'Pending','Unverified',?,'institution')").bind(id,university,area,title,detail,source,user.id).run();
    return json({id,status:'Pending'},201);
  }
  const catalogReviewMatch=url.pathname.match(/^\/api\/admin\/catalog\/([\w-]+)$/);
  if(catalogReviewMatch&&request.method==='PATCH') {
    if(!hasRole(user,['platform_admin','university_admin']))return json({error:'University administrator permission required.'},403);
    let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
    const platform=hasRole(user,['platform_admin']);const row=await env.DB.prepare("SELECT id,university,source FROM catalog WHERE id=? AND status='Pending' AND (?=1 OR university=?)").bind(catalogReviewMatch[1],platform?1:0,user.university).first<{id:string;university:string;source:string}>();
    if(!row)return json({error:'Pending catalog item not found.'},404);
    if(body.status==='Published'&&!/^https:\/\//i.test(row.source))return json({error:'Only items with an HTTPS source can be published.'},409);
    if(body.status!=='Published'&&body.status!=='Rejected')return json({error:'Choose Published or Rejected.'},400);
    const status=body.status,verification=status==='Published'?'Verified':'Unverified';
    await env.DB.prepare("UPDATE catalog SET status=?,verification=?,reviewed_by=?,reviewed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='Pending'").bind(status,verification,user.id,row.id).run();
    await env.DB.prepare('INSERT INTO audit_logs(id,university_id,actor_id,action,target_type,target_id,details) VALUES(?,(SELECT id FROM universities WHERE name=?),?,?,?,?,?)').bind(crypto.randomUUID(),row.university,user.id,'catalog_'+status.toLowerCase(),'catalog',row.id,JSON.stringify({source:row.source})).run();
    return json({ok:true,status});
  }
  if(url.pathname==='/api/auth/password/change'&&request.method==='POST') {
    let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
    const currentPassword=typeof body.currentPassword==='string'?body.currentPassword:'',newPassword=typeof body.newPassword==='string'?body.newPassword:'',turnstileToken=text(body.turnstileToken,2048,true);
    if(!currentPassword||currentPassword.length>128||newPassword.length<12||newPassword.length>128||!turnstileToken)return json({error:'Enter the current password, a new password of 12–128 characters, and complete the security check.'},400);
    if(!await rateAllowed(request,env,'password-change',user.id,5))return json({error:'Too many password attempts. Try again in 15 minutes.'},429);
    const challenge=await verifyTurnstile(request,env,turnstileToken,'password-change');
    if(!challenge.ok)return json({error:challenge.unavailable?'Bot protection is temporarily unavailable. Try again later.':'Security check failed. Please complete it again.'},challenge.unavailable?503:403);
    const record=await env.DB.prepare('SELECT password_hash FROM users WHERE id=? AND status=\'active\' AND verification_status=\'verified\'').bind(user.id).first<{password_hash:string}>();
    if(!record||!await checkPassword(currentPassword,record.password_hash))return json({error:'Current password is incorrect.'},401);
    if(currentPassword===newPassword)return json({error:'Choose a different new password.'},400);
    const token=cookieValue(request,'waymark_session');
    await env.DB.prepare("UPDATE users SET password_hash=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(await makePassword(newPassword),user.id).run();
    await env.DB.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').bind(user.id,await sha256(token)).run();
    return json({ok:true,message:'Password changed. Other sessions have been signed out.'});
  }
  if(url.pathname==='/api/communities'&&request.method==='GET') {
    const rows=await env.DB.prepare("SELECT c.id,c.area,c.title,c.course_code,c.description,c.status,c.created_at,u.name AS creator,(SELECT COUNT(*) FROM community_memberships m WHERE m.community_id=c.id) AS member_count FROM communities c JOIN users u ON u.id=c.created_by WHERE c.university_id=? AND c.status='active' AND (?='' OR c.area=?) AND (?='' OR c.title LIKE ? OR c.course_code LIKE ?) ORDER BY c.created_at DESC LIMIT 100")
      .bind(user.university_id,url.searchParams.get('area')||'',url.searchParams.get('area')||'',(url.searchParams.get('q')||'').trim(),'%'+(url.searchParams.get('q')||'').trim()+'%','%'+(url.searchParams.get('q')||'').trim()+'%').all<Record<string,unknown>>();
    return json({items:rows.results});
  }
  if(url.pathname==='/api/communities'&&request.method==='POST') {
    let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
    const area=text(body.area,30,true),title=text(body.title,120,true),course=text(body.courseCode,40),description=text(body.description,1000);
    if(!area||!['course','faculty','department','study_group'].includes(area)||!title||course===null||description===null)return json({error:'Enter a valid community title and type.'},400);
    if(!await rateAllowed(request,env,'community-create',user.id,10))return json({error:'Too many community requests. Try again later.'},429);
    const id=crypto.randomUUID();
    await env.DB.prepare('INSERT INTO communities(id,university_id,area,title,course_code,description,created_by) VALUES(?,?,?,?,?,?,?)').bind(id,user.university_id,area,title,course,description,user.id).run();
    await env.DB.prepare("INSERT INTO community_memberships(community_id,user_id,role) VALUES(?,?,'owner')").bind(id,user.id).run();
    return json({id,title,area,course_code:course,description,status:'active'},201);
  }
  const communityMatch=url.pathname.match(/^\/api\/communities\/([\w-]+)(?:\/(posts|join))?$/);
  if(communityMatch) {
    const communityId=communityMatch[1],sub=communityMatch[2]||'';
    const community=await env.DB.prepare("SELECT id,area,title,course_code,description,status FROM communities WHERE id=? AND university_id=?").bind(communityId,user.university_id).first<{id:string;area:string;title:string;course_code:string;description:string;status:string}>();
    if(!community||community.status!=='active')return json({error:'Community not found.'},404);
    if(sub==='join'&&request.method==='POST') {
      await env.DB.prepare("INSERT INTO community_memberships(community_id,user_id) VALUES(?,?) ON CONFLICT(community_id,user_id) DO NOTHING").bind(communityId,user.id).run();
      return json({ok:true});
    }
    if(sub==='posts'&&request.method==='GET') {
      const rows=await env.DB.prepare("SELECT p.id,p.user_id,p.content,p.created_at,u.name AS author,(SELECT COUNT(*) FROM community_comments c WHERE c.post_id=p.id AND c.status='published') AS comment_count FROM community_posts p JOIN users u ON u.id=p.user_id WHERE p.community_id=? AND p.status='published' ORDER BY p.created_at DESC LIMIT 100").bind(communityId).all<Record<string,unknown>>();
      return json({community,items:rows.results});
    }
    if(sub==='posts'&&request.method==='POST') {
      const member=await env.DB.prepare('SELECT 1 AS ok FROM community_memberships WHERE community_id=? AND user_id=?').bind(communityId,user.id).first<{ok:number}>();
      if(!member)return json({error:'Join this community before posting.'},403);
      let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
      const content=text(body.content,8000,true);if(!content)return json({error:'Post text must be between 1 and 8000 characters.'},400);
      if(!await rateAllowed(request,env,'community-post',user.id,20))return json({error:'Too many posts. Try again later.'},429);
      const id=crypto.randomUUID();await env.DB.prepare('INSERT INTO community_posts(id,community_id,user_id,content) VALUES(?,?,?,?)').bind(id,communityId,user.id,content).run();
      return json({id,community_id:communityId,user_id:user.id,content,author:user.name,status:'published'},201);
    }
    return json({error:'Not found'},404);
  }
  const postMatch=url.pathname.match(/^\/api\/posts\/([\w-]+)(?:\/(comments|report|moderate))?$/);
  if(postMatch) {
    const postId=postMatch[1],sub=postMatch[2]||'';
    const post=await env.DB.prepare("SELECT p.id,p.community_id,p.user_id,p.content,p.status,c.university_id FROM community_posts p JOIN communities c ON c.id=p.community_id WHERE p.id=? AND c.university_id=?").bind(postId,user.university_id).first<{id:string;community_id:string;user_id:string;content:string;status:string;university_id:string}>();
    if(!post)return json({error:'Post not found.'},404);
    if(sub==='comments'&&request.method==='GET') {
      const rows=await env.DB.prepare("SELECT c.id,c.user_id,c.content,c.created_at,u.name AS author FROM community_comments c JOIN users u ON u.id=c.user_id WHERE c.post_id=? AND c.status='published' ORDER BY c.created_at ASC LIMIT 100").bind(postId).all<Record<string,unknown>>();return json({items:rows.results});
    }
    if(sub==='comments'&&request.method==='POST') {
      const member=await env.DB.prepare('SELECT 1 AS ok FROM community_memberships WHERE community_id=? AND user_id=?').bind(post.community_id,user.id).first<{ok:number}>();if(!member)return json({error:'Join this community before commenting.'},403);
      let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}const content=text(body.content,4000,true);if(!content)return json({error:'Comment text must be between 1 and 4000 characters.'},400);
      if(!await rateAllowed(request,env,'community-comment',user.id,40))return json({error:'Too many comments. Try again later.'},429);
      const id=crypto.randomUUID();await env.DB.prepare('INSERT INTO community_comments(id,post_id,user_id,content) VALUES(?,?,?,?)').bind(id,postId,user.id,content).run();return json({id,post_id:postId,user_id:user.id,content,author:user.name},201);
    }
    if(sub==='report'&&request.method==='POST') {
      let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}const reason=text(body.reason,1000,true);if(!reason)return json({error:'Describe the concern.'},400);
      if(!await rateAllowed(request,env,'content-report',user.id,10))return json({error:'Too many reports. Try again later.'},429);
      const id=crypto.randomUUID();await env.DB.prepare("INSERT INTO content_reports(id,university_id,reporter_id,target_type,target_id,reason) VALUES(?,?,?,'post',?,?)").bind(id,user.university_id,user.id,postId,reason).run();return json({id,status:'open'},201);
    }
    if(sub==='moderate'&&request.method==='PATCH') {
      const allowed=await env.DB.prepare("SELECT 1 AS ok FROM user_roles WHERE user_id=? AND role IN ('platform_admin','university_admin','moderator') AND (university_id=? OR university_id IS NULL) LIMIT 1").bind(user.id,user.university_id).first<{ok:number}>();if(!allowed)return json({error:'Moderator permission required.'},403);
      let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}const status=text(body.status,20,true);if(status!=='published'&&status!=='hidden'&&status!=='removed')return json({error:'Invalid moderation status.'},400);
      await env.DB.prepare('UPDATE community_posts SET status=?,updated_at=strftime(\'%Y-%m-%dT%H:%M:%fZ\',\'now\') WHERE id=?').bind(status,postId).run();
      await env.DB.prepare('INSERT INTO audit_logs(id,university_id,actor_id,action,target_type,target_id,details) VALUES(?,?,?,?,?,?,?)').bind(crypto.randomUUID(),user.university_id,user.id,'community_post_moderated','post',postId,JSON.stringify({status})).run();return json({ok:true,status});
    }
    return json({error:'Not found'},404);
  }
  if(url.pathname==='/api/workspace'&&request.method==='PUT') {
    let body:Record<string,unknown>;
    try{body=await readBody(request)}catch(e){return json({error:e instanceof Error&&e.message==='payload-too-large'?'Workspace is too large.':'Invalid request body'},400)}
    const profile=body.profile,entries=body.entries,readNoticeIds=body.readNoticeIds;
    if(!profile||typeof profile!=='object'||Array.isArray(profile)||!Array.isArray(entries)||entries.length>500||!entries.every(validEntry)||!Array.isArray(readNoticeIds)||readNoticeIds.length>500)
      return json({error:'Workspace data is invalid or exceeds the 500 entry limit.'},400);
    const p=profile as Record<string,unknown>;
    if(text(p.name,100,true)===null||text(p.faculty,160)===null||text(p.department,160)===null||text(p.level,40)===null)
      return json({error:'Profile fields are invalid.'},400);
    const workspace=JSON.stringify({entries,readNoticeIds:readNoticeIds.filter((id):id is string=>typeof id==='string').slice(0,500)});
    if(workspace.length>150000)return json({error:'Workspace is too large.'},413);
    await env.DB.prepare("UPDATE users SET name=?,faculty=?,department=?,level=?,workspace_data=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND university_id=?")
      .bind(text(p.name,100,true),text(p.faculty,160),text(p.department,160),text(p.level,40),workspace,user.id,user.university_id).run();
    return json({ok:true});
  }
  if(url.pathname==='/api/workspace'&&request.method==='GET')return json({workspace:safeUser(user)});
  return json({error:'Not found'},404);
}
export default {
  async fetch(request:Request,env:Env,ctx?:{waitUntil(promise:Promise<unknown>):void}):Promise<Response> {
    const url=new URL(request.url);
    if(!url.pathname.startsWith('/api/'))return env.ASSETS?env.ASSETS.fetch(request):previewPage();
    if(request.method==='OPTIONS')return validOrigin(request,url)?addCors(request,url,new Response(null,{status:204})):json({error:'Cross-site request rejected'},403);
    const defer:Defer=async promise=>{if(ctx)ctx.waitUntil(promise);else await promise};
    try{return addCors(request,url,await routeApi(request,env,url,defer))}catch{return addCors(request,url,json({error:'The request could not be completed.'},500))}
  }
};
