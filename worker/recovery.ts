import { audit, hasRole, json, makePassword, now, randomToken, rateAllowed, readBody, sha256, text, verifyTurnstile, type Env, type UserRow } from './shared.ts';

export type Defer=(promise:Promise<unknown>)=>Promise<void>;
const invalidLink='This recovery code is invalid or has expired.';
const emailSent='If that address belongs to a verified account, a recovery link has been sent.';
const appUrl='https://campus-waymark.pages.dev/';
const lifetimeMinutes=30;

export function emailConfigured(env:Env) {
  return Boolean(env.EMAIL_RELAY_TOKEN&&env.EMAIL_RELAY_URL?.startsWith('https://'));
}
async function sendMail(env:Env,to:string,subject:string,body:string) {
  const response=await fetch(env.EMAIL_RELAY_URL!,{method:'POST',headers:{Authorization:'Bearer '+env.EMAIL_RELAY_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({to,subject,text:body}),signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new Error('email-failed');
}
// Stores only the hash. Any earlier outstanding token for the same purpose is revoked first.
async function issueToken(env:Env,userId:string,purpose:'reset'|'verify_email',channel:'offline'|'email',issuedBy:string|null) {
  const token=randomToken(),expiresAt=new Date(Date.now()+lifetimeMinutes*60000).toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE recovery_tokens SET revoked_at="+now+" WHERE user_id=? AND purpose=? AND used_at='' AND revoked_at=''").bind(userId,purpose),
    env.DB.prepare('INSERT INTO recovery_tokens(id,user_id,purpose,channel,token_hash,issued_by,expires_at) VALUES(?,?,?,?,?,?,?)').bind(crypto.randomUUID(),userId,purpose,channel,await sha256(token),issuedBy,expiresAt)
  ]);
  return {token,expiresAt};
}
const live="token_hash=? AND purpose=? AND used_at='' AND revoked_at='' AND expires_at>"+now;

export async function recoveryPublicRoute(request:Request,env:Env,url:URL,defer:Defer):Promise<Response|null> {
  if(request.method!=='POST')return null;
  const redeem=url.pathname==='/api/auth/recovery/redeem',byEmail=url.pathname==='/api/auth/recovery/email',confirm=url.pathname==='/api/auth/email/confirm';
  if(!redeem&&!byEmail&&!confirm)return null;
  if((byEmail||confirm)&&!emailConfigured(env))return json({error:'Email recovery is not available. Ask your university administrator.'},503);
  let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
  const turnstileToken=text(body.turnstileToken,2048,true);
  if(!turnstileToken)return json({error:'Complete the security check.'},400);
  const email=text(body.email,254,true)?.toLowerCase(),token=text(body.token,128,true);
  const password=typeof body.newPassword==='string'?body.newPassword:'';
  if(byEmail&&!email)return json({error:'Enter your email address.'},400);
  if(!byEmail&&!token)return json({error:invalidLink},400);
  if(redeem&&(password.length<12||password.length>128))return json({error:'Choose a new password of 12 to 128 characters.'},400);
  const scope=byEmail?'recovery-email':'recovery-redeem';
  if(!await rateAllowed(request,env,scope,'',10)||byEmail&&!await rateAllowed(request,env,scope,email!,3))return json({error:'Too many attempts. Try again in 15 minutes.'},429);
  const challenge=await verifyTurnstile(request,env,turnstileToken,'recover');
  if(!challenge.ok)return json({error:challenge.unavailable?'Bot protection is temporarily unavailable. Try again later.':'Security check failed. Please complete it again.'},challenge.unavailable?503:403);

  if(byEmail) {
    // Deferred so response timing does not reveal whether the account exists.
    await defer((async()=>{
      const row=await env.DB.prepare("SELECT id,email,university_id FROM users WHERE email=? AND status='active' AND verification_status='verified' AND email_verified_at<>''").bind(email).first<{id:string;email:string;university_id:string}>();
      if(!row)return;
      const issued=await issueToken(env,row.id,'reset','email',null);
      await sendMail(env,row.email,'Reset your Campus Waymark password','Open this link within '+lifetimeMinutes+' minutes to choose a new password:\n'+appUrl+'#recover='+issued.token);
      await audit(env,row.university_id,null,'recovery_email_sent','user',row.id,{}).run();
    })().catch(()=>console.error('recovery email failed')));
    return json({ok:true,message:emailSent},202);
  }

  const hash=await sha256(token!),claim=crypto.randomUUID(),purpose=redeem?'reset':'verify_email';
  const claimed='SELECT user_id FROM recovery_tokens WHERE token_hash=? AND claim_id=?';
  const claimToken=env.DB.prepare("UPDATE recovery_tokens SET used_at="+now+",claim_id=? WHERE "+live+" AND user_id IN (SELECT id FROM users WHERE status='active' AND verification_status='verified')").bind(claim,hash,purpose);
  const record=env.DB.prepare("INSERT INTO audit_logs(id,university_id,actor_id,action,target_type,target_id,details) SELECT ?,u.university_id,NULL,?,'user',u.id,json_object('channel',t.channel) FROM recovery_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=? AND t.claim_id=?")
    .bind(crypto.randomUUID(),redeem?'password_recovered':'email_verified',hash,claim);
  // One D1 batch is one transaction: only the request that wins the claim changes anything.
  const statements=redeem?[
    claimToken,
    env.DB.prepare("UPDATE users SET password_hash=?,updated_at="+now+" WHERE id IN ("+claimed+")").bind(await makePassword(password),hash,claim),
    env.DB.prepare('DELETE FROM sessions WHERE user_id IN ('+claimed+')').bind(hash,claim),
    env.DB.prepare("UPDATE recovery_tokens SET revoked_at="+now+" WHERE user_id IN ("+claimed+") AND used_at='' AND revoked_at=''").bind(hash,claim),
    record
  ]:[claimToken,env.DB.prepare("UPDATE users SET email_verified_at="+now+" WHERE id IN ("+claimed+")").bind(hash,claim),record];
  const results=await env.DB.batch(statements);
  if(!results[0].meta.changes)return json({error:invalidLink},400);
  return json({ok:true,message:redeem?'Password reset. Sign in with your new password.':'Email address verified.'});
}

export async function recoveryAccountRoute(request:Request,env:Env,url:URL,user:UserRow):Promise<Response|null> {
  if(request.method!=='POST')return null;
  if(url.pathname==='/api/auth/email/verify') {
    if(!emailConfigured(env))return json({error:'Email delivery is not configured.'},503);
    if(!await rateAllowed(request,env,'email-verify',user.id,3))return json({error:'Too many attempts. Try again in 15 minutes.'},429);
    const issued=await issueToken(env,user.id,'verify_email','email',null);
    try{await sendMail(env,user.email,'Verify your Campus Waymark email','Open this link within '+lifetimeMinutes+' minutes:\n'+appUrl+'#verify-email='+issued.token)}
    catch{return json({error:'The email could not be sent. Try again later.'},502)}
    return json({ok:true,message:'Check your email for the verification link.'},202);
  }
  if(url.pathname!=='/api/admin/recovery')return null;
  if(!hasRole(user,['platform_admin','university_admin']))return json({error:'University administrator permission required.'},403);
  const platform=hasRole(user,['platform_admin']);
  let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
  const email=text(body.email,254,true)?.toLowerCase(),note=text(body.note,500,true);
  if(!email||!note||body.identityConfirmed!==true)return json({error:'Enter the account email and a note, and confirm the offline identity check.'},400);
  if(!await rateAllowed(request,env,'recovery-issue',user.id,10))return json({error:'Too many recovery requests. Try again in 15 minutes.'},429);
  const target=await env.DB.prepare("SELECT id,university_id FROM users WHERE email=? AND status='active' AND verification_status='verified' AND (?=1 OR university_id=?)").bind(email,platform?1:0,user.university_id).first<{id:string;university_id:string}>();
  const notFound=()=>json({error:'No eligible verified account was found.'},404);
  if(!target||target.id===user.id)return notFound();
  // A university admin must not be able to take over another administrator.
  if(!platform&&await env.DB.prepare("SELECT 1 AS ok FROM user_roles WHERE user_id=? AND role IN ('platform_admin','university_admin') LIMIT 1").bind(target.id).first())return notFound();
  const issued=await issueToken(env,target.id,'reset','offline',user.id);
  await audit(env,target.university_id,user.id,'recovery_issued','user',target.id,{note}).run();
  return json({token:issued.token,expiresAt:issued.expiresAt},201);
}
