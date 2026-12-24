import { audit, checkPassword, json, makePassword, now, rateAllowed, readBody, safeEqual, sha256, text, verifyTurnstile, type Env } from './shared.ts';

// Provision (or recover) the platform owner. Three things must all hold:
//  1. OWNER_EMAIL, a Cloudflare secret, names the one authorised address.
//  2. OWNER_BOOTSTRAP_SECRET, a Cloudflare secret, is presented and matches.
//  3. That exact secret has not been consumed before. Consuming stores only its hash, so
//     the same secret can never be reused, and rotating the secret re-opens a recovery.
// The server decides the role. The client never names a role or a user.
export async function claimOwner(request:Request,env:Env):Promise<Response> {
  // The reason goes to the Worker log (wrangler tail) for the operator. The client only learns what is safe to learn.
  const refused=(reason:string)=>{console.warn(JSON.stringify({event:'owner_claim_refused',reason}));return json({error:'Owner setup was not accepted.'},403)};
  let body:Record<string,unknown>;try{body=await readBody(request)}catch{return json({error:'Invalid request body'},400)}
  if(!await rateAllowed(request,env,'owner-claim','',5))return json({error:'Too many attempts. Try again in 15 minutes.'},429);
  const configured=env.OWNER_BOOTSTRAP_SECRET||'',ownerEmail=(env.OWNER_EMAIL||'').trim().toLowerCase();
  const secret=text(body.secret,256,true),email=text(body.email,254,true)?.toLowerCase(),turnstileToken=text(body.turnstileToken,2048,true);
  const password=typeof body.password==='string'?body.password:'';
  // Whether the feature is switched on is not a secret, and saying so makes a missing secret easy to diagnose.
  if(configured.length<32||!ownerEmail.includes('@')){console.warn(JSON.stringify({event:'owner_claim_disabled',secretLongEnough:configured.length>=32,ownerEmailSet:ownerEmail.includes('@')}));return json({error:'Owner setup is not enabled on this server.'},503)}
  if(!secret||!email||!turnstileToken)return json({error:'Fill in every field and complete the security check.'},400);
  if(password.length<12||password.length>128)return json({error:'The password must be 12 to 128 characters.'},400);
  const challenge=await verifyTurnstile(request,env,turnstileToken,'owner-claim');
  if(!challenge.ok)return json({error:challenge.unavailable?'The security check is unavailable. Try again shortly.':'The security check failed. Complete it again.'},challenge.unavailable?503:403);
  if(!safeEqual(await sha256(email),await sha256(ownerEmail)))return refused('email_not_authorised');
  const secretHash=await sha256(secret);
  if(!safeEqual(secretHash,await sha256(configured)))return refused('secret_mismatch');
  const claimRow=await env.DB.prepare('SELECT user_id,secret_hash FROM owner_claim WHERE id=1').first<{user_id:string;secret_hash:string}>();
  if(claimRow&&claimRow.secret_hash===secretHash)return refused('secret_already_consumed');
  const existing=await env.DB.prepare('SELECT id,university_id,password_hash FROM users WHERE email=?').bind(email).first<{id:string;university_id:string;password_hash:string}>();
  // Recovery is only for the recorded owner. A first claim may not displace some other administrator.
  if(claimRow&&(!existing||existing.id!==claimRow.user_id))return refused('not_the_recorded_owner');
  if(!claimRow) {
    const admins=await env.DB.prepare("SELECT user_id FROM user_roles WHERE role='platform_admin'").all<{user_id:string}>();
    if(admins.results.length) {
      // The owner was assigned by hand before the claim existed. Record that account as the owner of record without
      // touching its password, sessions or roles, once its own password proves the right person is asking.
      const adoptable=!!existing&&admins.results.length===1&&admins.results[0].user_id===existing.id;
      if(!adoptable)return refused('another_administrator_exists');
      if(!await checkPassword(password,existing!.password_hash))return refused('adoption_password_mismatch');
      const adopted=await env.DB.prepare("INSERT OR IGNORE INTO owner_claim(id,user_id,claim_id,secret_hash) VALUES(1,?,?,?)").bind(existing!.id,crypto.randomUUID(),secretHash).run();
      if(!adopted.meta.changes)return refused('claim_race');
      await audit(env,existing!.university_id,existing!.id,'owner_adopted','user',existing!.id,{}).run();
      return json({ok:true,message:'This account is now recorded as the platform owner. Your password and access were not changed. Delete the bootstrap secret in Cloudflare.'});
    }
  }
  let userId=existing?.id,universityId=existing?.university_id;
  if(!userId) {
    const university=await env.DB.prepare('SELECT id FROM universities ORDER BY created_at LIMIT 1').first<{id:string}>();
    if(!university)return refused('no_university');
    userId=crypto.randomUUID();universityId=university.id;
    await env.DB.prepare("INSERT INTO users(id,email,password_hash,name,faculty,department,level,university_id,verification_status,security_question,security_answer_hash,verified_at,verified_by) VALUES(?,?,?,?,'','','',?,'verified','Owner account',?,"+now+",'owner-bootstrap')")
      .bind(userId,email,await makePassword(password),text(body.name,100,true)||'Platform owner',university.id,await makePassword(crypto.randomUUID())).run();
  }
  const claim=crypto.randomUUID(),mine='SELECT user_id FROM owner_claim WHERE claim_id=?';
  const action=claimRow?'owner_recovered':'owner_bootstrapped';
  const results=await env.DB.batch([
    // Insert on first claim; on recovery update only the owner's own row and only for a new secret.
    env.DB.prepare("INSERT INTO owner_claim(id,user_id,claim_id,secret_hash) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET claim_id=excluded.claim_id,secret_hash=excluded.secret_hash,claimed_at="+now+" WHERE owner_claim.user_id=excluded.user_id AND owner_claim.secret_hash<>excluded.secret_hash").bind(userId,claim,secretHash),
    env.DB.prepare("UPDATE users SET password_hash=?,status='active',verification_status='verified',email_verified_at="+now+",updated_at="+now+" WHERE id IN ("+mine+")").bind(await makePassword(password),claim),
    env.DB.prepare('DELETE FROM sessions WHERE user_id IN ('+mine+')').bind(claim),
    env.DB.prepare("UPDATE recovery_tokens SET revoked_at="+now+" WHERE user_id IN ("+mine+") AND used_at='' AND revoked_at=''").bind(claim),
    env.DB.prepare("INSERT INTO user_roles(user_id,university_id,role,granted_by) SELECT user_id,NULL,'platform_admin',user_id FROM owner_claim WHERE claim_id=? AND NOT EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=owner_claim.user_id AND r.role='platform_admin')").bind(claim),
    env.DB.prepare("INSERT INTO audit_logs(id,university_id,actor_id,action,target_type,target_id,details) SELECT ?,?,user_id,?,'user',user_id,'{}' FROM owner_claim WHERE claim_id=?").bind(crypto.randomUUID(),universityId,action,claim)
  ]);
  if(!results[0].meta.changes)return refused('claim_conflict');
  return json({ok:true,message:'Owner access is ready. Sign in, then delete the bootstrap secret in Cloudflare.'});
}
