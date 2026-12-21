import { checkPassword, json, now, rateAllowed, readBody, safeEqual, sha256, text, verifyTurnstile, type Env } from './shared.ts';

// One-time claim of the first platform owner. Every refusal looks the same.
export async function claimOwner(request:Request,env:Env):Promise<Response> {
  const refused=()=>json({error:'Owner claim was not accepted.'},403);
  let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
  if(!await rateAllowed(request,env,'owner-claim','',5))return json({error:'Too many attempts. Try again in 15 minutes.'},429);
  const configured=env.OWNER_BOOTSTRAP_SECRET||'';
  const secret=text(body.secret,256,true),email=text(body.email,254,true)?.toLowerCase(),turnstileToken=text(body.turnstileToken,2048,true);
  const password=typeof body.password==='string'?body.password:'';
  if(configured.length<32||!secret||!email||!password||password.length>128||!turnstileToken)return refused();
  const challenge=await verifyTurnstile(request,env,turnstileToken,'owner-claim');
  if(!challenge.ok)return refused();
  if(!safeEqual(await sha256(secret),await sha256(configured)))return refused();
  const row=await env.DB.prepare("SELECT id,university_id,password_hash,verification_status FROM users WHERE email=? AND status='active'").bind(email).first<{id:string;university_id:string;password_hash:string;verification_status:string}>();
  if(!row||!await checkPassword(password,row.password_hash))return refused();
  if(row.verification_status!=='verified'&&!(row.verification_status==='pending'&&env.OWNER_BOOTSTRAP_ALLOW_PENDING==='true'))return refused();
  const claim=crypto.randomUUID(),claimed='SELECT user_id FROM owner_claim WHERE claim_id=?';
  const results=await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO owner_claim(id,user_id,claim_id) SELECT 1,?,? WHERE NOT EXISTS(SELECT 1 FROM user_roles WHERE role='platform_admin')").bind(row.id,claim),
    env.DB.prepare("UPDATE users SET verification_status='verified',verified_by='owner-bootstrap',verified_at="+now+" WHERE verification_status='pending' AND id IN ("+claimed+")").bind(claim),
    env.DB.prepare("UPDATE manual_verification_requests SET status='approved',reviewed_by='owner-bootstrap',reviewed_at="+now+" WHERE status='pending' AND user_id IN ("+claimed+")").bind(claim),
    env.DB.prepare("INSERT INTO user_roles(user_id,university_id,role,granted_by) SELECT user_id,NULL,'platform_admin',user_id FROM owner_claim WHERE claim_id=?").bind(claim),
    env.DB.prepare("INSERT INTO audit_logs(id,university_id,actor_id,action,target_type,target_id,details) SELECT ?,?,user_id,'owner_bootstrapped','user',user_id,'{}' FROM owner_claim WHERE claim_id=?").bind(crypto.randomUUID(),row.university_id,claim)
  ]);
  if(!results[0].meta.changes)return refused();
  return json({ok:true,message:'Owner access granted. Sign in, then delete the bootstrap secret in Cloudflare.'});
}
