import { audit, hasRole, json, now, randomToken, rateAllowed, readBody, sha256, text, type Env, type UserRow } from './shared.ts';
import { paymentItems } from './payments.ts';

export const notificationKinds=['payment','account','moderation','premium','invitation'] as const;
const kindLabels:Record<string,string>={payment:'Payments',account:'Account and verification',moderation:'Moderation',premium:'Premium and usage',invitation:'Roles and invitations'};

// Idempotent: the id is derived from what happened, so repeated verification or webhook delivery never duplicates it.
export async function notify(env:Env,userId:string,universityId:string,kind:typeof notificationKinds[number],key:string,title:string,detail='',target?:{type:string;id:string}) {
  try {
    const off=await env.DB.prepare('SELECT 1 AS off FROM notification_prefs WHERE user_id=? AND kind=? AND enabled=0').bind(userId,kind).first();
    if(off)return;
    await env.DB.prepare("INSERT OR IGNORE INTO notifications(id,user_id,university_id,kind,title,detail,source,target_type,target_id,expires_at) VALUES(?,?,?,?,?,?,'system',?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now','+90 days'))")
      .bind('n:'+userId+':'+kind+':'+key,userId,universityId,kind,title.slice(0,200),detail.slice(0,500),target?.type||'',target?.id||'').run();
  } catch { /* a missing notification must never fail the operation that caused it */ }
}

const days=(n:number)=>new Date(Date.now()+n*86400000).toISOString();

export async function operationsRoute(request:Request,env:Env,url:URL,user:UserRow):Promise<Response|null> {
  const path=url.pathname,method=request.method;
  const platform=hasRole(user,['platform_admin']),universityAdmin=hasRole(user,['university_admin']);
  const body=async()=>{try{return await readBody(request)}catch{return null}};
  const bad=()=>json({error:'Invalid request body'},400);

  // ---- Notifications: persistent, per user, synchronised across sessions
  if(path==='/api/notifications'&&method==='GET') {
    const items=await env.DB.prepare("SELECT id,kind,title,detail,target_type,target_id,read_at,created_at FROM notifications WHERE user_id=? AND (expires_at='' OR expires_at>"+now+") ORDER BY created_at DESC LIMIT 50").bind(user.id).all<Record<string,unknown>>();
    const off=await env.DB.prepare('SELECT kind FROM notification_prefs WHERE user_id=? AND enabled=0').bind(user.id).all<{kind:string}>();
    const muted=new Set(off.results.map(r=>r.kind));
    return json({items:items.results,unread:items.results.filter(i=>!i.read_at).length,preferences:notificationKinds.map(kind=>({kind,label:kindLabels[kind],enabled:!muted.has(kind)}))});
  }
  if(path==='/api/notifications/read'&&method==='POST') {
    const b=await body();if(!b)return bad();
    if(b.all===true)await env.DB.prepare("UPDATE notifications SET read_at="+now+" WHERE user_id=? AND read_at=''").bind(user.id).run();
    else if(Array.isArray(b.ids)&&b.ids.length&&b.ids.length<=50&&b.ids.every(id=>typeof id==='string'))
      await env.DB.batch(b.ids.map(id=>env.DB.prepare("UPDATE notifications SET read_at="+now+" WHERE id=? AND user_id=? AND read_at=''").bind(id,user.id)));
    else return json({error:'Choose notifications to mark as read.'},400);
    return json({ok:true});
  }
  if(path==='/api/notifications/preferences'&&method==='POST') {
    const b=await body();if(!b)return bad();
    const kind=text(b.kind,40,true);
    if(!kind||!(notificationKinds as readonly string[]).includes(kind)||typeof b.enabled!=='boolean')return json({error:'Choose a notification type.'},400);
    await env.DB.prepare('INSERT INTO notification_prefs(user_id,kind,enabled) VALUES(?,?,?) ON CONFLICT(user_id,kind) DO UPDATE SET enabled=excluded.enabled').bind(user.id,kind,b.enabled?1:0).run();
    return json({ok:true});
  }

  // ---- Invitations: owners and university administrators invite; the invitee redeems while signed in
  if(path==='/api/invitations/redeem'&&method==='POST') {
    const b=await body();if(!b)return bad();
    const code=text(b.code,128,true);
    if(!code||!await rateAllowed(request,env,'invite-redeem',user.id,5))return json({error:'This invitation is not valid.'},code?429:400);
    // currentUser only returns accounts that passed verification, so an unverified account never reaches this point.
    const hash=await sha256(code),claim=crypto.randomUUID();
    // The invitation must match this account's email and university exactly. One statement claims it.
    const claimed=await env.DB.prepare("UPDATE invitations SET used_at="+now+",used_by=? WHERE token_hash=? AND used_at='' AND revoked_at='' AND expires_at>"+now+" AND email=? AND university_id=?").bind(user.id+':'+claim,hash,user.email.toLowerCase(),user.university_id).run();
    if(!claimed.meta.changes)return json({error:'This invitation is not valid.'},400);
    const invite=await env.DB.prepare('SELECT id,role,university_id,issued_by FROM invitations WHERE token_hash=?').bind(hash).first<{id:string;role:string;university_id:string;issued_by:string}>();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO user_roles(user_id,university_id,role,granted_by) VALUES(?,?,?,?) ON CONFLICT(user_id,university_id,role) DO NOTHING').bind(user.id,invite!.university_id,invite!.role,invite!.issued_by),
      audit(env,invite!.university_id,user.id,'invitation_redeemed','invitation',invite!.id,{role:invite!.role})
    ]);
    await notify(env,user.id,invite!.university_id,'invitation',invite!.id,'You are now a '+invite!.role.replace('_',' '),'Your new permissions apply after you reload the app.');
    return json({ok:true,role:invite!.role});
  }
  if(path==='/api/admin/invitations'&&method==='GET') {
    if(!platform&&!universityAdmin)return json({error:'Administrator permission required.'},403);
    const rows=await env.DB.prepare("SELECT i.id,i.email,i.role,v.name AS university,i.created_at,i.expires_at,CASE WHEN i.used_at<>'' THEN 'used' WHEN i.revoked_at<>'' THEN 'revoked' WHEN i.expires_at<="+now+" THEN 'expired' ELSE 'pending' END AS state FROM invitations i JOIN universities v ON v.id=i.university_id WHERE (?=1 OR i.university_id=?) ORDER BY i.created_at DESC LIMIT 100").bind(platform?1:0,user.university_id).all<Record<string,unknown>>();
    return json({items:rows.results});
  }
  if(path==='/api/admin/invitations'&&method==='POST') {
    if(!platform&&!universityAdmin)return json({error:'Administrator permission required.'},403);
    const b=await body();if(!b)return bad();
    const email=text(b.email,254,true)?.toLowerCase(),role=text(b.role,40,true);
    // University administrators can only invite moderators to their own university.
    if(!email||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||(role!=='moderator'&&!(platform&&role==='university_admin')))return json({error:'Enter an email address and an allowed role.'},400);
    const tenant=platform?await env.DB.prepare('SELECT id FROM universities WHERE name=?').bind(text(b.university,160,true)).first<{id:string}>():{id:user.university_id};
    if(!tenant)return json({error:'University not found.'},404);
    if(!await rateAllowed(request,env,'invite-issue',user.id,10))return json({error:'Too many invitations. Try again in 15 minutes.'},429);
    const token=randomToken();
    await env.DB.batch([
      env.DB.prepare("UPDATE invitations SET revoked_at="+now+" WHERE email=? AND university_id=? AND role=? AND used_at='' AND revoked_at=''").bind(email,tenant.id,role),
      env.DB.prepare('INSERT INTO invitations(id,email,role,university_id,token_hash,issued_by,expires_at) VALUES(?,?,?,?,?,?,?)').bind(crypto.randomUUID(),email,role,tenant.id,await sha256(token),user.id,days(7)),
      audit(env,tenant.id,user.id,'invitation_issued','invitation',email,{role})
    ]);
    // Shown once: only the hash is stored. Deliver it through a trusted channel.
    return json({code:token,expiresAt:days(7)},201);
  }

  // ---- Operator management
  if(path==='/api/owner/operators'&&method==='GET') {
    if(!platform&&!universityAdmin)return json({error:'Administrator permission required.'},403);
    const rows=await env.DB.prepare("SELECT u.id,u.name,u.email,u.status,v.name AS university,r.role FROM user_roles r JOIN users u ON u.id=r.user_id JOIN universities v ON v.id=r.university_id WHERE r.role IN ('university_admin','moderator') AND (?=1 OR (r.university_id=? AND r.role='moderator')) ORDER BY v.name,r.role,u.name LIMIT 200").bind(platform?1:0,user.university_id).all<Record<string,unknown>>();
    return json({items:rows.results});
  }
  const operator=path.match(/^\/api\/owner\/operators\/([\w-]+)$/);
  if(operator&&method==='POST') {
    if(!platform&&!universityAdmin)return json({error:'Administrator permission required.'},403);
    const b=await body();if(!b)return bad();
    const action=text(b.action,20,true);
    if(action!=='suspend'&&action!=='reinstate'&&action!=='remove')return json({error:'Choose suspend, reinstate or remove.'},400);
    if(operator[1]===user.id)return json({error:'You cannot change your own access.'},403);
    const target=await env.DB.prepare("SELECT u.id,u.university_id FROM users u WHERE u.id=? AND (?=1 OR u.university_id=?)").bind(operator[1],platform?1:0,user.university_id).first<{id:string;university_id:string}>();
    const roles=target?await env.DB.prepare('SELECT role FROM user_roles WHERE user_id=?').bind(target.id).all<{role:string}>():{results:[]};
    const held=roles.results.map(r=>r.role);
    // Platform owners are never managed here; university administrators manage moderators only.
    if(!target||held.includes('platform_admin')||!held.some(r=>r==='moderator'||r==='university_admin')||(!platform&&held.includes('university_admin')))return json({error:'Operator not found.'},404);
    if(action==='remove')await env.DB.prepare("DELETE FROM user_roles WHERE user_id=? AND role IN ('university_admin','moderator')").bind(target.id).run();
    else await env.DB.batch([
      env.DB.prepare('UPDATE users SET status=? WHERE id=?').bind(action==='suspend'?'disabled':'active',target.id),
      ...(action==='suspend'?[env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(target.id)]:[])
    ]);
    await audit(env,target.university_id,user.id,'operator_'+action,'user',target.id,{}).run();
    return json({ok:true});
  }

  // ---- Owner analytics: aggregates of recorded data only
  if(path==='/api/owner/analytics'&&method==='GET') {
    if(!platform)return json({error:'Platform owner permission required.'},403);
    const one=async<T>(sql:string,...v:unknown[])=>(await env.DB.prepare(sql).bind(...v).first<T>())!;
    const many=async<T>(sql:string)=>(await env.DB.prepare(sql).all<T>()).results;
    const ago=(n:number)=>"strftime('%Y-%m-%dT%H:%M:%fZ','now','-"+n+" days')";
    const users=await one<{total:number;active:number;last7:number;last30:number}>("SELECT COUNT(*) AS total,SUM(status='active') AS active,SUM(created_at>"+ago(7)+") AS last7,SUM(created_at>"+ago(30)+") AS last30 FROM users");
    const rates={input:Number(env.AI_COST_INPUT_USD_PER_M),output:Number(env.AI_COST_OUTPUT_USD_PER_M)};
    const ai=await many<{outcome:string;requests:number;input:number;output:number}>("SELECT outcome,COUNT(*) AS requests,SUM(input_tokens) AS input,SUM(output_tokens) AS output FROM ai_usage_log WHERE created_at>"+ago(30)+" GROUP BY outcome");
    const tokens=ai.reduce((t,r)=>({input:t.input+(r.input||0),output:t.output+(r.output||0)}),{input:0,output:0});
    return json({generatedAt:new Date().toISOString(),
      users,
      signedInNow:(await one<{n:number}>("SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE expires_at>"+now)).n,
      activeLast7Days:(await one<{n:number}>("SELECT COUNT(DISTINCT user_id) AS n FROM sessions WHERE last_seen_at>"+ago(7))).n,
      universities:await many("SELECT v.name,COUNT(u.id) AS students FROM universities v LEFT JOIN users u ON u.university_id=v.id GROUP BY v.id ORDER BY students DESC"),
      verification:await many("SELECT verification_status AS status,COUNT(*) AS n FROM users GROUP BY verification_status"),
      payments:await many("SELECT status,currency,COUNT(*) AS count,SUM(amount_minor) AS amountMinor FROM payment_records GROUP BY status,currency"),
      subscriptions:await one("SELECT SUM(status='active' AND expires_at>"+now+") AS active,COUNT(DISTINCT user_id) AS everSubscribed FROM subscriptions"),
      features:await one("SELECT (SELECT COUNT(*) FROM communities) AS communities,(SELECT COUNT(*) FROM community_posts) AS posts,(SELECT COUNT(*) FROM study_materials) AS studyMaterials,(SELECT COUNT(*) FROM study_outputs) AS studyOutputs,(SELECT COUNT(*) FROM campus_locations) AS campusLocations,(SELECT COUNT(*) FROM campus_locations WHERE verification_status='verified') AS verifiedLocations"),
      ai:{last30Days:ai,inputTokens:tokens.input,outputTokens:tokens.output,
        // Only estimated when the owner supplies the model's current prices; otherwise null, never guessed.
        estimatedCostUsd:Number.isFinite(rates.input)&&Number.isFinite(rates.output)?Math.round((tokens.input*rates.input+tokens.output*rates.output)/1e4)/100:null}});
  }

  // ---- Payment settings: configuration status only, never any secret value
  if(path==='/api/admin/payment-settings'&&method==='GET') {
    if(!platform&&!universityAdmin)return json({error:'Administrator permission required.'},403);
    const mode=env.PAYSTACK_MODE==='live'?'live':'test',key=env.PAYSTACK_SECRET_KEY||'';
    return json({mode,
      paystack:{secretKeyPresent:!!key,secretKeyMatchesMode:key.startsWith('sk_'+mode+'_'),webhookSecretPresent:!!env.PAYSTACK_WEBHOOK_SECRET,webhookPath:'/api/payments/webhook/paystack'},
      remita:{available:false,reason:'Needs the official Remita API document and merchant credentials. Nothing is simulated.'},
      ai:{geminiKeyPresent:!!env.GEMINI_API_KEY,model:env.GEMINI_MODEL||''},
      email:{relayConfigured:!!(env.EMAIL_RELAY_URL&&env.EMAIL_RELAY_TOKEN)},
      items:paymentItems(env).filter(i=>platform||i.universityId===user.university_id).map(i=>({id:i.id,label:i.label,amountMinor:i.amountMinor,currency:i.currency,provider:i.provider||'paystack',grants:i.grant?i.grant.plan+' for '+i.grant.days+' days':''}))});
  }
  return null;
}
