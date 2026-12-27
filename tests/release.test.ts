import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
// WORKER_ENTRY lets the same suite run against the generated worker/index.js.
const worker=(await import(process.env.WORKER_ENTRY||'../worker/index.ts')).default as {fetch(request:Request,env:never,ctx?:unknown):Promise<Response>};
import { makePassword, passwordRounds, sha256 } from '../worker/shared.ts';

const migration=(name:string)=>readFileSync(new URL('../worker/migrations/'+name,import.meta.url),'utf8');
const password='correct horse battery staple';
let passwordStored='';

// In-memory only. All outbound fetches are stubbed; an unexpected one fails the test.
async function setup(extra:Record<string,string>={}) {
  const db=new DatabaseSync(':memory:');
  for(const file of ['0001_catalog.sql','0002_catalog_details.sql','0003_accounts_workspace.sql','0004_communities_moderation.sql','0005_manual_verification.sql','0006_recovery_payments_bootstrap.sql','0007_university_maps.sql','0007_workspace_revision.sql','0008_owner_rotation_entitlements.sql','0009_campus_locations.sql','0010_study_workspace.sql','0011_invitations_notification_prefs.sql'])db.exec(migration(file));
  db.exec("INSERT INTO universities(id,name,slug) VALUES('other','Other University','other')");
  passwordStored||=await makePassword(password);
  const addUser=(id:string,university='oau',role?:string,status='verified')=>{
    db.prepare('INSERT INTO users(id,email,password_hash,name,university_id,verification_status) VALUES(?,?,?,?,?,?)').run(id,id+'@example.test',passwordStored,id,university,status);
    if(role)db.prepare('INSERT INTO user_roles(user_id,university_id,role) VALUES(?,?,?)').run(id,role==='platform_admin'?null:university,role);
  };
  const env={
    DB:{
      prepare(query:string){let values:unknown[]=[];const s=()=>db.prepare(query);
        return {bind(...args:unknown[]){values=args;return this},async all(){return {results:s().all(...values as never[]),success:true,meta:{changes:0}}},async first(){return s().get(...values as never[])||null},async run(){const r=s().run(...values as never[]);return {results:[],success:true,meta:{changes:Number(r.changes)}}}}},
      async batch(statements:{run():Promise<unknown>}[]){db.exec('BEGIN');try{const out=[];for(const s of statements)out.push(await s.run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}
    },
    TURNSTILE_SECRET_KEY:'test-turnstile',...extra
  };
  const provider={transaction:{} as Record<string,unknown>,down:false,mail:[] as {to:string;text:string}[],ai:{mode:'ok',thoughts:0,reply:null as null|((body:any)=>string),calls:[] as {url:string;key:string|null;body:any}[]},turnstileDown:false,routeMode:'ok',routed:[] as string[],hostname:'campus-waymark.pages.dev',used:new Set<string>()};
  const original=globalThis.fetch;
  globalThis.fetch=async(input,init)=>{
    const url=String(input),body=init?.body?JSON.parse(String(init.body)):{};
    if(url.includes('siteverify')) {
      const token=String(body.response);
      if(provider.turnstileDown)return new Response('unavailable',{status:500});
      if(token.startsWith('expired'))return Response.json({success:false,'error-codes':['timeout-or-duplicate']});
      // Single use tokens: the second redemption is refused, as Cloudflare does.
      if(token.startsWith('once-')){if(provider.used.has(token))return Response.json({success:false,'error-codes':['timeout-or-duplicate']});provider.used.add(token)}
      return Response.json({success:true,action:token.replace(/^once-/,''),hostname:provider.hostname});
    }
    if(url.startsWith('https://generativelanguage.googleapis.com/')) {
      provider.ai.calls.push({url,key:new Headers(init?.headers).get('x-goog-api-key'),body});
      if(provider.ai.mode==='429')return new Response('{}',{status:429});
      if(provider.ai.mode==='500')return new Response('{}',{status:500});
      if(provider.ai.mode==='blocked')return Response.json({promptFeedback:{blockReason:'SAFETY'}});
      const scripted=provider.ai.reply?provider.ai.reply(body):'Mitosis is cell division.';
      return Response.json({candidates:[{content:{parts:[{text:'thinking',thought:true},{text:scripted}]}}],usageMetadata:{promptTokenCount:30,candidatesTokenCount:9,thoughtsTokenCount:provider.ai.thoughts||0}});
    }
    if(url==='https://relay.test/send'){provider.mail.push(body);return Response.json({})}
    if(url.startsWith('https://routing.openstreetmap.de/routed-foot/route/v1/foot/')) {
      provider.routed.push(url);
      if(provider.routeMode==='down')throw new Error('router down');
      if(provider.routeMode==='none')return Response.json({code:'NoRoute',routes:[]});
      return Response.json({code:'Ok',routes:[{distance:640,duration:512,geometry:{coordinates:[[4.5,7.5],[4.501,7.501],[4.502,7.502]]},legs:[{steps:[{distance:300,duration:240,name:'Faculty Road',maneuver:{type:'depart',modifier:'north',location:[4.5,7.5]}},{distance:340,duration:272,name:'Library Avenue',maneuver:{type:'turn',modifier:'left',location:[4.501,7.501]}}]}]}]});
    }
    if(provider.down)throw new Error('network');
    if(url==='https://api.paystack.co/transaction/initialize')return Response.json({status:true,data:{authorization_url:'https://checkout.paystack.com/x'}});
    if(url.startsWith('https://api.paystack.co/transaction/verify/'))return Response.json({status:true,data:provider.transaction});
    throw new Error('unexpected fetch '+url);
  };
  let ip=0;
  const send=(path:string,body?:unknown,cookie='',headers:Record<string,string>={},method=body===undefined?'GET':'POST')=>worker.fetch(new Request('https://api.test'+path,{method,headers:{Origin:'https://campus-waymark.pages.dev','CF-Connecting-IP':'10.0.0.'+(++ip),...(cookie?{Cookie:cookie}:{}),...headers},...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})}),env as never);
  const login=async(id:string,pass=password)=>{const r=await send('/api/auth/login',{email:id+'@example.test',password:pass,turnstileToken:'login'});return {status:r.status,cookie:(r.headers.get('set-cookie')||'').split(';')[0]}};
  const count=(sql:string)=>Number((db.prepare(sql).get() as {n:number}).n);
  return {db,env,provider,send,login,addUser,count,close(){globalThis.fetch=original;db.close()}};
}

test('password hashing stays within the Workers PBKDF2 ceiling',()=>{
  assert.ok(passwordRounds<=100000);
  assert.match(readFileSync(new URL('../scripts/create-temporary-password.mjs',import.meta.url),'utf8'),/100000/);
  assert.doesNotMatch(readFileSync(new URL('../scripts/create-temporary-password.mjs',import.meta.url),'utf8'),/210000/);
});

test('offline recovery: tenant scoped, hashed, single use, expiring, revokes sessions',async()=>{
  const t=await setup();
  try{
    t.addUser('student');t.addUser('admin','oau','university_admin');t.addUser('peer','oau','university_admin');t.addUser('boss','oau','platform_admin');t.addUser('outsider','other');
    const admin=(await t.login('admin')).cookie,student=(await t.login('student')).cookie;
    const issue=(email:string,cookie=admin,headers:Record<string,string>={})=>t.send('/api/admin/recovery',{email,note:'Seen in person',identityConfirmed:true},cookie,headers);
    assert.equal((await issue('student@example.test',student)).status,403);
    assert.equal((await t.send('/api/admin/recovery',{email:'student@example.test',note:'x'},admin)).status,400);
    for(const email of ['outsider','peer','boss','admin','nobody'])assert.equal((await issue(email+'@example.test')).status,404,email);
    assert.equal((await issue('student@example.test',admin,{Origin:'https://attacker.test'})).status,403);
    const first=await (await issue('student@example.test')).json() as {token:string};
    const second=await (await issue('student@example.test')).json() as {token:string};
    const stored=JSON.stringify([t.db.prepare('SELECT * FROM recovery_tokens').all(),t.db.prepare('SELECT * FROM audit_logs').all()]);
    assert.ok(stored.includes(await sha256(second.token))&&!stored.includes(second.token)&&!stored.includes(first.token));
    const redeem=(token:string,newPassword='a brand new long password')=>t.send('/api/auth/recovery/redeem',{token,newPassword,turnstileToken:'recover'});
    assert.equal((await redeem(first.token)).status,400,'superseded');
    const done=await redeem(second.token);
    assert.equal(done.status,200);assert.equal(done.headers.get('set-cookie'),null);
    assert.equal((await redeem(second.token,'another long password here')).status,400,'single use');
    assert.equal((await t.send('/api/me',undefined,student)).status,401);
    assert.equal((await t.login('student')).status,401);
    assert.equal((await t.login('student','a brand new long password')).status,200);
    assert.equal(t.count("SELECT COUNT(*) n FROM audit_logs WHERE action='password_recovered'"),1);
    const third=await (await issue('student@example.test')).json() as {token:string};
    t.db.exec("UPDATE recovery_tokens SET expires_at='2000-01-01T00:00:00.000Z'");
    assert.equal((await redeem(third.token)).status,400,'expired');
  }finally{t.close()}
});

test('recovery redemption is rate limited',async()=>{
  const t=await setup();
  try{
    let status=0;for(let i=0;i<11;i++)status=(await t.send('/api/auth/recovery/redeem',{token:'x'.repeat(43),newPassword:password,turnstileToken:'recover'},'',{'CF-Connecting-IP':'203.0.113.9'})).status;
    assert.equal(status,429);
  }finally{t.close()}
});

test('email recovery is closed without a relay and only mails verified addresses',async()=>{
  const off=await setup();
  try{assert.equal((await off.send('/api/auth/recovery/email',{email:'a@b.test',turnstileToken:'recover'})).status,503)}finally{off.close()}
  const t=await setup({EMAIL_RELAY_URL:'https://relay.test/send',EMAIL_RELAY_TOKEN:'relay-test'});
  try{
    t.addUser('student');
    const ask=async(email:string)=>(await t.send('/api/auth/recovery/email',{email,turnstileToken:'recover'})).text();
    const unverified=await ask('student@example.test');
    assert.equal(t.provider.mail.length,0);
    const cookie=(await t.login('student')).cookie;
    await t.send('/api/auth/email/verify',{},cookie);
    const link=t.provider.mail[0].text.split('#verify-email=')[1];
    assert.equal((await t.send('/api/auth/recovery/redeem',{token:link,newPassword:'a brand new long password',turnstileToken:'recover'})).status,400,'verify token cannot reset');
    assert.equal((await t.send('/api/auth/email/confirm',{token:link,turnstileToken:'recover'})).status,200);
    assert.equal(await ask('student@example.test'),unverified);
    assert.match(t.provider.mail[1].text,/#recover=/);
  }finally{t.close()}
});

test('owner provisioning: pinned email, one time secret, server side role, rotation recovers',async()=>{
  const secret='test-only-bootstrap-value-000000000000',rotated='test-only-rotated-value-111111111111111';
  const ownerPassword='owner password long enough';
  const claim=(t:Awaited<ReturnType<typeof setup>>,email:string,value=secret,pass=ownerPassword,token='owner-claim')=>t.send('/api/bootstrap/claim',{secret:value,email,password:pass,turnstileToken:token,role:'platform_admin'});
  const roles=(t:Awaited<ReturnType<typeof setup>>)=>t.count("SELECT COUNT(*) n FROM user_roles WHERE role='platform_admin'");
  for(const env of [{},{OWNER_EMAIL:'owner@example.test'},{OWNER_BOOTSTRAP_SECRET:secret}] as Record<string,string>[]) {
    const closed=await setup(env);
    try{assert.equal((await claim(closed,'owner@example.test')).status,503,JSON.stringify(Object.keys(env)));assert.equal(roles(closed),0)}finally{closed.close()}
  }
  const t=await setup({OWNER_BOOTSTRAP_SECRET:secret,OWNER_EMAIL:'Owner@Example.test'});
  try{
    t.addUser('intruder');
    assert.equal((await claim(t,'intruder@example.test')).status,403,'only the pinned email');
    assert.equal((await claim(t,'owner@example.test','wrong-value-wrong-value-wrong-value-00')).status,403);
    assert.equal((await claim(t,'owner@example.test',secret,'short')).status,400,'too short is explained, not hidden');
    assert.equal((await claim(t,'owner@example.test',secret,ownerPassword,'login')).status,403,'wrong Turnstile action');
    assert.equal(roles(t),0);
    assert.equal((await claim(t,'owner@example.test')).status,200,'creates the account itself');
    assert.equal(roles(t),1);
    assert.equal(t.count("SELECT COUNT(*) n FROM audit_logs WHERE action='owner_bootstrapped'"),1);
    const login=await t.send('/api/auth/login',{email:'owner@example.test',password:ownerPassword});
    assert.equal(login.status,200);
    const ownerCookie=(login.headers.get('set-cookie')||'').split(';')[0];
    assert.equal((await t.send('/api/admin/universities',{name:'Another University',slug:'another'},ownerCookie)).status,201);
    assert.equal((await claim(t,'owner@example.test')).status,403,'consumed secret cannot be replayed');
    assert.equal((await claim(t,'owner@example.test',secret,'a different long password')).status,403);
    assert.equal(roles(t),1);
    // Recovery: a rotated secret lets the owner back in with a new password and ends old sessions.
    t.env.OWNER_BOOTSTRAP_SECRET=rotated;
    assert.equal((await claim(t,'intruder@example.test',rotated)).status,403,'recovery is owner only');
    assert.equal((await claim(t,'owner@example.test',rotated,'brand new owner password')).status,200);
    assert.equal(t.count("SELECT COUNT(*) n FROM audit_logs WHERE action='owner_recovered'"),1);
    assert.equal((await t.send('/api/me',undefined,ownerCookie)).status,401,'old session revoked');
    assert.equal((await t.send('/api/auth/login',{email:'owner@example.test',password:ownerPassword})).status,401);
    assert.equal((await t.send('/api/auth/login',{email:'owner@example.test',password:'brand new owner password'})).status,200);
    assert.equal((await claim(t,'owner@example.test',rotated,'another owner password!')).status,403,'rotated secret is consumed too');
    assert.equal(roles(t),1);
  }finally{t.close()}
  // An existing administrator who is not the owner blocks a first claim.
  const other=await setup({OWNER_BOOTSTRAP_SECRET:secret,OWNER_EMAIL:'owner@example.test'});
  try{other.addUser('boss','oau','platform_admin');assert.equal((await claim(other,'owner@example.test')).status,403);assert.equal(roles(other),1)}finally{other.close()}
  // A pre-registered pending account for the owner address is taken over by the secret holder, not by the registrant.
  const squat=await setup({OWNER_BOOTSTRAP_SECRET:secret,OWNER_EMAIL:'squatter@example.test'});
  try{
    squat.addUser('squatter','oau',undefined,'pending');
    assert.equal((await claim(squat,'squatter@example.test')).status,200);
    assert.equal((await squat.send('/api/auth/login',{email:'squatter@example.test',password})).status,401,'registrant password no longer works');
    assert.equal((await squat.send('/api/auth/login',{email:'squatter@example.test',password:ownerPassword})).status,200);
  }finally{squat.close()}
});

test('login is challenge free until failures make it risky, then needs a real token',async()=>{
  const t=await setup();
  try{
    t.addUser('student');
    const ip={'CF-Connecting-IP':'198.51.100.7'},login=(pass:string,token?:string)=>t.send('/api/auth/login',{email:'student@example.test',password:pass,...(token?{turnstileToken:token}:{})},'',ip);
    assert.equal((await login(password)).status,200,'no widget needed');
    for(let i=0;i<3;i++)assert.equal((await login('wrong password here')).status,401);
    const gated=await login(password);
    assert.equal(gated.status,428);assert.equal((await gated.json() as {challengeRequired:boolean}).challengeRequired,true);
    assert.equal((await login(password,'expired-x')).status,403);
    assert.equal((await login(password,'login')).status,200);
    assert.equal((await login(password)).status,200,'success clears the risk');
    // A single address spraying many accounts is challenged too.
    for(let i=0;i<10;i++)await t.send('/api/auth/login',{email:'nobody'+i+'@example.test',password:'whatever long'},'',{'CF-Connecting-IP':'198.51.100.9'});
    assert.equal((await t.send('/api/auth/login',{email:'student@example.test',password},'',{'CF-Connecting-IP':'198.51.100.9'})).status,428);
  }finally{t.close()}
});

test('Turnstile: expired, reused, wrong action, wrong hostname and outages are refused',async()=>{
  const t=await setup();
  try{
    t.addUser('student');
    const login=(token:string,pass=password)=>t.send('/api/auth/login',{email:'student@example.test',password:pass,turnstileToken:token});
    assert.equal((await login('expired-token')).status,403);
    assert.equal((await login('register')).status,403,'token minted for another action');
    assert.equal((await login('once-login')).status,200);
    assert.equal((await login('once-login')).status,403,'reused token');
    t.provider.hostname='attacker.example';
    assert.equal((await login('login')).status,403,'hostname not served by this app');
    t.provider.hostname='dewebcore.github.io';
    assert.equal((await login('login')).status,200,'GitHub Pages hostname is supported');
    t.provider.hostname='campus-waymark.pages.dev';
    t.provider.turnstileDown=true;
    assert.equal((await login('login')).status,503,'fails closed, not open');
    t.provider.turnstileDown=false;
    assert.equal((await t.send('/api/auth/recovery/redeem',{token:'x'.repeat(43),newPassword:password})).status,400,'token is mandatory on sensitive public forms');
    assert.equal((await t.send('/api/auth/register',{email:'n@example.test',password,name:'N'})).status,400,'and at registration');
  }finally{t.close()}
  const unset=await setup({TURNSTILE_SECRET_KEY:''});
  try{unset.addUser('student');assert.equal((await unset.send('/api/auth/login',{email:'student@example.test',password,turnstileToken:'login'})).status,503)}finally{unset.close()}
});

test('workspace sync keeps the newer copy when another device saved first',async()=>{
  const t=await setup();
  try{
    t.addUser('student');const cookie=(await t.login('student')).cookie;
    const me=await (await t.send('/api/me',undefined,cookie)).json() as {user:{workspaceRev:number}};
    const entry=(id:string)=>({id,area:'academic',title:id,detail:'',date:'',category:'Lecture',status:'Open',amount:0,source:''});
    const put=(baseRev:unknown,entries:unknown[])=>t.send('/api/workspace',{profile:{name:'Student',faculty:'',department:'',level:''},entries,readNoticeIds:[],baseRev},cookie,{},'PUT');
    const first=await put(me.user.workspaceRev,[entry('a')]);
    assert.equal(first.status,200);
    const stale=await put(me.user.workspaceRev,[entry('b')]);
    assert.equal(stale.status,409);
    const body=await stale.json() as {conflict:boolean;entries:{id:string}[];workspaceRev:number};
    assert.ok(body.conflict);assert.deepEqual(body.entries.map(e=>e.id),['a']);
    assert.equal((await put(body.workspaceRev,[entry('a'),entry('b')])).status,200);
    assert.equal((await put(undefined,[entry('c')])).status,400,'revision is mandatory');
    assert.equal(((await (await t.send('/api/me',undefined,cookie)).json()) as {user:{entries:unknown[]}}).user.entries.length,2);
  }finally{t.close()}
});

test('communities stay inside one university and hidden posts accept nothing',async()=>{
  const t=await setup();
  try{
    t.addUser('student');t.addUser('mod','oau','moderator');t.addUser('foreign','other');t.addUser('foreignmod','other','moderator');
    const cookie=(await t.login('student')).cookie,foreign=(await t.login('foreign')).cookie,mod=(await t.login('mod')).cookie;
    const made=await (await t.send('/api/communities',{area:'course',title:'CSC 101',courseCode:'CSC101',description:''},cookie)).json() as {id:string};
    const list=async(c:string)=>(await (await t.send('/api/communities',undefined,c)).json() as {items:{id:string;joined:number}[]}).items;
    assert.equal((await list(cookie))[0].joined,1,'creator is a member');
    assert.equal((await list(foreign)).length,0,'other tenant sees nothing');
    assert.equal((await t.send('/api/communities/'+made.id+'/join',{},foreign)).status,404);
    assert.equal((await t.send('/api/communities/'+made.id+'/posts',{content:'hi'},foreign)).status,404);
    assert.equal((await t.send('/api/communities/'+made.id+'/posts',undefined,foreign)).status,404);
    assert.equal((await t.send('/api/communities/'+made.id+'/posts',{content:'hello'},(await t.login('mod')).cookie)).status,403,'must join first');
    const post=await (await t.send('/api/communities/'+made.id+'/posts',{content:'hello'},cookie)).json() as {id:string};
    assert.equal((await t.send('/api/posts/'+post.id+'/comments',{content:'x'},foreign)).status,404);
    assert.equal((await t.send('/api/posts/'+post.id+'/moderate',{status:'hidden'},(await t.login('foreignmod')).cookie,{},'PATCH')).status,404,'other tenant moderator');
    assert.equal((await t.send('/api/posts/'+post.id+'/moderate',{status:'hidden'},cookie,{},'PATCH')).status,403,'plain student');
    assert.equal((await t.send('/api/posts/'+post.id+'/moderate',{status:'hidden'},mod,{},'PATCH')).status,200);
    await t.send('/api/communities/'+made.id+'/join',{},mod);
    assert.equal((await t.send('/api/posts/'+post.id+'/comments',{content:'late'},cookie)).status,404,'no comments on hidden posts');
    assert.equal((await t.send('/api/posts/'+post.id+'/report',{reason:'x'},cookie)).status,404);
    assert.equal(t.count("SELECT COUNT(*) n FROM audit_logs WHERE action='community_post_moderated'"),1);
  }finally{t.close()}
});

const items=JSON.stringify([{id:'dues',universityId:'oau',label:'Test item',amountMinor:5000,currency:'NGN'}]);
const paymentEnv={PAYSTACK_SECRET_KEY:'sk_test_unit',PAYSTACK_WEBHOOK_SECRET:'whsec_unit',PAYMENT_ITEMS:items};
const signed=(body:string,secret='whsec_unit',at=Math.floor(Date.now()/1000))=>({'Paystack-Signature':'t='+at+',v1=whk_a:'+createHmac('sha512',secret).update(at+'.'+body).digest('hex')});

test('payments fail closed without credentials or with a key for the wrong mode',async()=>{
  for(const extra of [{},{PAYMENT_ITEMS:items},{PAYMENT_ITEMS:items,PAYSTACK_SECRET_KEY:'sk_live_unit'}] as Record<string,string>[]) {
    const t=await setup(extra);
    try{
      t.addUser('student');const cookie=(await t.login('student')).cookie;
      assert.equal((await t.send('/api/payments',{itemId:'dues'},cookie)).status,503);
      assert.equal(((await (await t.send('/api/payments',undefined,cookie)).json()) as {enabled:boolean}).enabled,false);
      assert.equal((await t.send('/api/payments/webhook/paystack','{}')).status,503);
      assert.equal(t.count('SELECT COUNT(*) n FROM payment_records'),0);
    }finally{t.close()}
  }
});

test('payments: server prices, verified matching only, signatures, replay, duplicates, isolation',async()=>{
  const t=await setup(paymentEnv);
  try{
    t.addUser('student');t.addUser('classmate');t.addUser('foreign','other','university_admin');t.addUser('admin','oau','university_admin');
    const cookie=(await t.login('student')).cookie;
    assert.equal((await t.send('/api/payments',{itemId:'dues',amountMinor:1},cookie)).status,400);
    assert.equal((await t.send('/api/payments',{itemId:'unknown'},cookie)).status,400);
    assert.equal((await t.send('/api/payments',{itemId:'dues'},(await t.login('foreign')).cookie)).status,503,'item belongs to another university');
    const {reference}=await (await t.send('/api/payments',{itemId:'dues'},cookie)).json() as {reference:string};
    const status=()=>(t.db.prepare('SELECT status FROM payment_records WHERE reference=?').get(reference) as {status:string}).status;
    assert.equal(status(),'pending');
    for(const other of ['classmate','foreign'])assert.equal((await t.send('/api/payments/'+reference+'/verify',{},(await t.login(other)).cookie)).status,404,other);

    const good={id:1,status:'success',reference,amount:5000,currency:'NGN',domain:'test',customer:{email:'student@example.test'},metadata:{user_id:'student',university_id:'oau'}};
    const bad:Record<string,unknown>[]=[{amount:4999},{currency:'USD'},{reference:'cw-else'},{domain:'live'},{metadata:{user_id:'classmate',university_id:'oau'}},{metadata:{user_id:'student',university_id:'other'}},{customer:{email:'x@example.test'}},{status:'abandoned'}];
    for(const change of bad) {
      t.provider.transaction={...good,...change};
      await t.send('/api/payments/'+reference+'/verify',{},cookie);
      assert.equal(status(),'pending',JSON.stringify(change));
    }
    t.provider.transaction=good;
    const body=JSON.stringify({event:'charge.success',data:{id:1,reference}});
    const hook=(headers:Record<string,string>,payload=body)=>t.send('/api/payments/webhook/paystack',payload,'',headers);
    assert.equal((await hook({})).status,401);
    assert.equal((await hook(signed(body,'whsec_wrong'))).status,401);
    assert.equal((await hook(signed(body,'whsec_unit',Math.floor(Date.now()/1000)-600))).status,401,'replay');
    assert.equal((await hook(signed(body),body+' ')).status,401,'raw bytes');
    assert.equal((await hook({'X-Paystack-Signature':createHmac('sha512','sk_test_unit').update(body).digest('hex')})).status,401,'no downgrade');
    assert.equal((await hook(signed('x'.repeat(70000)),'x'.repeat(70000))).status,400);
    assert.equal(status(),'pending');
    t.provider.down=true;
    assert.equal((await hook(signed(body))).status,503,'provider outage asks for retry');
    assert.equal(t.count('SELECT COUNT(*) n FROM payment_events'),0);
    t.provider.down=false;
    assert.equal((await hook(signed(body))).status,200);
    assert.equal(status(),'verified');
    assert.match(await (await hook(signed(body))).text(),/duplicate/);
    assert.equal(t.count('SELECT COUNT(*) n FROM payment_events'),1);
    assert.equal(t.count("SELECT COUNT(*) n FROM audit_logs WHERE action='payment_verified'"),1);
    t.provider.transaction={...good,status:'failed'};
    await t.send('/api/payments/'+reference+'/verify',{},(await t.login('admin')).cookie);
    assert.equal(status(),'verified','never regresses');
  }finally{t.close()}
});

test('cancel is provisional, legacy signature works without a signing secret, initialize failures close',async()=>{
  const t=await setup({PAYSTACK_SECRET_KEY:'sk_test_unit',PAYMENT_ITEMS:items});
  try{
    t.addUser('student');const cookie=(await t.login('student')).cookie;
    t.provider.down=true;
    assert.equal((await t.send('/api/payments',{itemId:'dues'},cookie)).status,502);
    t.provider.down=false;
    const {reference}=await (await t.send('/api/payments',{itemId:'dues'},cookie)).json() as {reference:string};
    t.provider.transaction={status:'abandoned',reference};
    assert.match(await (await t.send('/api/payments/'+reference+'/cancel',{},cookie)).text(),/cancelled/);
    t.provider.transaction={id:2,status:'success',reference,amount:5000,currency:'NGN',domain:'test',customer:{email:'student@example.test'},metadata:JSON.stringify({user_id:'student',university_id:'oau'})};
    const body=JSON.stringify({event:'charge.success',data:{id:2,reference}});
    assert.equal((await t.send('/api/payments/webhook/paystack',body,'',{'X-Paystack-Signature':createHmac('sha512','sk_test_unit').update(body).digest('hex')})).status,200);
    assert.equal((t.db.prepare('SELECT status FROM payment_records WHERE reference=?').get(reference) as {status:string}).status,'verified');
  }finally{t.close()}
});

test('an item that names an unconfigured provider is never offered or started',async()=>{
  const t=await setup({PAYSTACK_SECRET_KEY:'sk_test_unit',PAYMENT_ITEMS:JSON.stringify([{id:'r',universityId:'oau',label:'Remita item',amountMinor:5000,currency:'NGN',provider:'remita'}])});
  try{
    t.addUser('student');const cookie=(await t.login('student')).cookie;
    const view=await (await t.send('/api/payments',undefined,cookie)).json() as {enabled:boolean;items:unknown[]};
    assert.equal(view.enabled,false);assert.equal(view.items.length,0);
    assert.equal((await t.send('/api/payments',{itemId:'r'},cookie)).status,503);
    assert.equal(t.count('SELECT COUNT(*) n FROM payment_records'),0);
  }finally{t.close()}
});

const aiEnv={GEMINI_API_KEY:'gemini-test-key',GEMINI_MODEL:'model-under-test'};
test('AI assistant: server side key, grounding, quotas, refunds and tenant isolation',async()=>{
  const off=await setup();
  try{off.addUser('student');assert.equal((await off.send('/api/ai/ask',{question:'What is mitosis?'},(await off.login('student')).cookie)).status,503)}finally{off.close()}
  const t=await setup(aiEnv);
  try{
    t.addUser('student');t.addUser('foreign','other');
    t.db.prepare("INSERT INTO catalog(id,university,area,title,detail,source,status,verification) VALUES (?,?,?,?,?,?,?,?)").run('c1','Obafemi Awolowo University','guide','Registration steps','Visit the portal registration page','https://example.test','Published','Verified');
    t.db.prepare("INSERT INTO catalog(id,university,area,title,detail,source,status,verification) VALUES (?,?,?,?,?,?,?,?)").run('c2','Obafemi Awolowo University','guide','Registration rumour','Unreviewed registration claim','','Pending','Unverified');
    t.db.prepare("INSERT INTO catalog(id,university,area,title,detail,source,status,verification) VALUES (?,?,?,?,?,?,?,?)").run('c3','Other University','guide','Registration elsewhere','Another school','','Published','Verified');
    const cookie=(await t.login('student')).cookie,ask=(q:string,c=cookie)=>t.send('/api/ai/ask',{question:q},c);
    assert.equal((await t.send('/api/ai/ask',{question:'hello there'})).status,401);
    assert.equal((await ask('hi')).status,400);
    const ok=await ask('How do I do registration this session?');assert.equal(ok.status,200);
    const answer=await ok.json() as {answer:string;sources:string[];notice:string};
    assert.equal(answer.answer,'Mitosis is cell division.','thinking parts are dropped');
    assert.deepEqual(answer.sources,['Registration steps'],'only published verified entries of the same university');
    assert.match(answer.notice,/not official/);
    const call=t.provider.ai.calls[0];
    assert.equal(call.key,'gemini-test-key');assert.ok(!call.url.includes('gemini-test-key'),'key is a header, never a URL');
    assert.ok(call.url.includes('model-under-test:generateContent'));
    const sent=JSON.stringify(call.body);assert.ok(sent.includes('Registration steps')&&!sent.includes('Unreviewed')&&!sent.includes('Another school'));
    assert.ok(!JSON.stringify(await (await t.send('/api/entitlements',undefined,cookie)).json()).includes('gemini-test-key'));
    t.db.exec("UPDATE plans SET ai_requests_per_month=2 WHERE id='free'");
    t.provider.ai.mode='500';assert.equal((await ask('Explain osmosis please')).status,503);
    t.provider.ai.mode='429';assert.equal((await ask('Explain osmosis please')).status,503);
    t.provider.ai.mode='blocked';assert.equal((await ask('Explain osmosis please')).status,422);
    assert.equal(t.count("SELECT used n FROM usage_counters"),1,'failures do not consume quota');
    t.provider.ai.mode='ok';assert.equal((await ask('Explain osmosis please')).status,200);
    const blocked=await ask('Explain diffusion please');assert.equal(blocked.status,402);assert.equal((await blocked.json() as {upgrade:boolean}).upgrade,true);
    const view=await (await t.send('/api/entitlements',undefined,cookie)).json() as {plan:{id:string};ai:{limit:number;used:number}};
    assert.deepEqual([view.plan.id,view.ai.limit,view.ai.used],['free',2,2]);
    assert.equal(t.count("SELECT COUNT(*) n FROM ai_usage_log WHERE outcome='ok'"),2);
    assert.ok(!JSON.stringify(t.db.prepare('SELECT * FROM ai_usage_log').all()).includes('osmosis'),'prompts are not logged');
    assert.equal((await ask('Explain osmosis please',(await t.login('foreign')).cookie)).status,200,'quota is per student');
  }finally{t.close()}
});

test('premium: verified payment grants once, raises limits, expires and is revoked on refund',async()=>{
  const items=JSON.stringify([{id:'prem',universityId:'oau',label:'Premium month',amountMinor:150000,currency:'NGN',grant:{plan:'premium',days:30}},{id:'bad',universityId:'oau',label:'Bad grant',amountMinor:100,currency:'NGN',grant:{plan:'admin',days:30}}]);
  const t=await setup({...aiEnv,PAYSTACK_SECRET_KEY:'sk_test_unit',PAYSTACK_WEBHOOK_SECRET:'whsec_unit',PAYMENT_ITEMS:items});
  try{
    t.addUser('student');const cookie=(await t.login('student')).cookie;
    const plan=async()=>(await (await t.send('/api/entitlements',undefined,cookie)).json() as {plan:{id:string;premium:boolean};ai:{limit:number}});
    assert.equal((await plan()).plan.id,'free');
    assert.equal(((await (await t.send('/api/payments',undefined,cookie)).json()) as {items:{id:string}[]}).items.map(i=>i.id).join(),'prem','invalid grant items are never offered');
    const {reference}=await (await t.send('/api/payments',{itemId:'prem'},cookie)).json() as {reference:string};
    const tx=(status:string)=>({id:9,status,reference,amount:150000,currency:'NGN',domain:'test',customer:{email:'student@example.test'},metadata:{user_id:'student',university_id:'oau'}});
    t.provider.transaction={...tx('abandoned')};await t.send('/api/payments/'+reference+'/verify',{},cookie);
    assert.equal((await plan()).plan.id,'free','pending payment grants nothing');
    t.provider.transaction=tx('success');
    for(let i=0;i<3;i++)await t.send('/api/payments/'+reference+'/verify',{},cookie);
    const body=JSON.stringify({event:'charge.success',data:{id:9,reference}}),at=Math.floor(Date.now()/1000);
    await t.send('/api/payments/webhook/paystack',body,'',{'Paystack-Signature':'t='+at+',v1=x:'+createHmac('sha512','whsec_unit').update(at+'.'+body).digest('hex')});
    const premium=await plan();assert.deepEqual([premium.plan.id,premium.plan.premium,premium.ai.limit],['premium',true,300]);
    assert.equal(t.count('SELECT COUNT(*) n FROM subscriptions'),1,'repeat verification and webhooks grant once');
    t.db.exec("UPDATE subscriptions SET expires_at='2000-01-01T00:00:00.000Z'");
    assert.equal((await plan()).plan.id,'free','expiry needs no background job');
    t.db.exec("UPDATE subscriptions SET expires_at='2999-01-01T00:00:00.000Z'");
    assert.equal((await plan()).plan.id,'premium');
    t.provider.transaction=tx('reversed');await t.send('/api/payments/'+reference+'/verify',{},cookie);
    assert.equal((await plan()).plan.id,'free','refund revokes the entitlement');
  }finally{t.close()}
});

test('campus locations: tenant scoped, validated, verification resets on change, public search',async()=>{
  const t=await setup();
  try{
    t.addUser('student');t.addUser('admin','oau','university_admin');t.addUser('boss','oau','platform_admin');t.addUser('foreignadmin','other','university_admin');
    t.db.exec("UPDATE universities SET map_center_lat=7.52,map_center_lon=4.52,map_center_status='unverified' WHERE id='oau'");
    const admin=(await t.login('admin')).cookie,student=(await t.login('student')).cookie,foreign=(await t.login('foreignadmin')).cookie,boss=(await t.login('boss')).cookie;
    const create=(body:Record<string,unknown>,cookie=admin)=>t.send('/api/admin/campus/locations',{category:'library',source:'Surveyed by the Estates office',lat:7.521,lng:4.521,...body},cookie);
    assert.equal((await create({name:'Main Library'},student)).status,403,'students cannot write');
    assert.equal((await create({name:'Far away',lat:9.5,lng:6.5})).status,400,'implausibly far from the campus centre');
    assert.equal((await create({name:'No source',source:''})).status,400);
    assert.equal((await create({name:'Bad category',category:'castle'})).status,400);
    assert.equal((await create({name:'Bad lat',lat:'x'})).status,400);
    const made=await create({name:'Main Library',aliases:'Hezekiah Library'});
    assert.equal(made.status,201);const {id}=await made.json() as {id:string};
    assert.equal((await create({name:'main library'})).status,409,'duplicate name');
    assert.equal((await t.send('/api/admin/campus/locations/'+id,{action:'verify'},foreign,{},'PATCH')).status,404,'other tenant admin');
    assert.equal((await t.send('/api/admin/campus/locations?universityId=other',undefined,admin)).status,404,'admin cannot name another university');
    assert.equal((await t.send('/api/admin/campus/locations?universityId=other',undefined,boss)).status,200,'owner can');
    // public listing needs no account and labels unverified data
    const listed=await (await t.send('/api/campus/locations?university=Obafemi%20Awolowo%20University&q=hezekiah')).json() as {items:{id:string;verified:boolean}[]};
    assert.equal(listed.items.length,1);assert.equal(listed.items[0].verified,false);
    assert.equal((await t.send('/api/campus/locations?university=other')).status,200);
    assert.equal(((await (await t.send('/api/campus/locations?university=other&q=library')).json()) as {items:unknown[]}).items.length,0,'no leakage across universities');
    assert.equal((await t.send('/api/admin/campus/locations/'+id,{action:'verify'},admin,{},'PATCH')).status,200);
    assert.equal(((await (await t.send('/api/campus/locations?university=oau')).json()) as {items:{verified:boolean}[]}).items[0].verified,true);
    assert.equal((await t.send('/api/admin/campus/locations/'+id,{lat:7.522,lng:4.522,source:'GPS walk'},admin,{},'PATCH')).status,200);
    assert.equal(((await (await t.send('/api/campus/locations?university=oau')).json()) as {items:{verified:boolean}[]}).items[0].verified,false,'editing coordinates removes the verified mark');
    assert.equal((await t.send('/api/admin/campus/config',{lat:7.52,lng:4.52,zoom:16,status:'institution-verified',source:''},admin,{},'PUT')).status,400,'verified centre needs a source');
    assert.equal((await t.send('/api/admin/campus/config',{lat:7.52,lng:4.52,zoom:16,status:'unverified',source:'Draft'},admin,{},'PUT')).status,200);
    assert.equal(((await (await t.send('/api/campus/config?university=oau')).json()) as {centre:{zoom:number}}).centre.zoom,16);
    assert.equal((await t.send('/api/admin/campus/locations/'+id,undefined,foreign,{},'DELETE')).status,404);
    assert.equal((await t.send('/api/admin/campus/locations/'+id,undefined,admin,{},'DELETE')).status,200);
    assert.equal(((await (await t.send('/api/campus/locations?university=oau')).json()) as {items:unknown[]}).items.length,0);
    for(const action of ['campus_location_created','campus_location_verified','campus_location_updated','campus_location_removed'])assert.equal(t.count("SELECT COUNT(*) n FROM audit_logs WHERE action='"+action+"'"),1,action);
  }finally{t.close()}
});

test('campus routing goes through the Worker, validates input and falls back cleanly',async()=>{
  const t=await setup();
  try{
    const route=(body:unknown)=>t.send('/api/campus/route',body);
    const ok=await route({from:{lat:7.52,lng:4.52},to:{lat:7.53,lng:4.53}});
    assert.equal(ok.status,200);
    const data=await ok.json() as {distance:number;duration:number;steps:{name:string}[];geometry:number[][]};
    assert.equal(data.distance,640);assert.equal(data.steps.length,2);assert.ok(data.geometry.length>=2);
    assert.match(t.provider.routed[0],/routed-foot\/route\/v1\/foot\/4\.520000,7\.520000;4\.530000,7\.530000/);
    assert.equal((await route({from:{lat:'x',lng:1},to:{lat:1,lng:1}})).status,400);
    assert.equal((await route({from:{lat:95,lng:1},to:{lat:1,lng:1}})).status,400);
    assert.equal((await route({from:{lat:7,lng:4},to:{lat:8.5,lng:6}})).status,400,'over 20 km');
    t.provider.routeMode='none';
    const none=await route({from:{lat:7.52,lng:4.52},to:{lat:7.53,lng:4.53}});
    assert.equal(none.status,502);assert.equal(((await none.json()) as {fallback:boolean}).fallback,true);
    t.provider.routeMode='down';
    assert.equal((await route({from:{lat:7.52,lng:4.52},to:{lat:7.53,lng:4.53}})).status,502);
  }finally{t.close()}
  const off=await setup({MAP_ROUTING_PROVIDER:'none'});
  try{assert.equal((await off.send('/api/campus/route',{from:{lat:7.52,lng:4.52},to:{lat:7.53,lng:4.53}})).status,503);assert.equal(off.provider.routed.length,0)}finally{off.close()}
  const limited=await setup();
  try{
    let status=0;for(let i=0;i<41;i++)status=(await limited.send('/api/campus/route',{from:{lat:7.52,lng:4.52},to:{lat:7.53,lng:4.53}},'',{'CF-Connecting-IP':'198.51.100.7'})).status;
    assert.equal(status,429);
  }finally{limited.close()}
});

const pdfBase64=(extra='')=>Buffer.from('%PDF-1.4\n'+extra).toString('base64');
const pageText=(n:number,body:string)=>'[[Page '+n+']]\n'+body;
test('study workspace: materials, ownership, uploads and organisation',async()=>{
  const off=await setup();
  try{
    off.addUser('student');const c=(await off.login('student')).cookie;
    const made=await off.send('/api/study/materials',{kind:'text',title:'Cells',course:'BIO101',topic:'Mitosis',text:'Mitosis is the process by which a cell divides into two identical cells.'},c);
    assert.equal(made.status,201,'plain text needs no AI');
    const list=await (await off.send('/api/study/materials',undefined,c)).json() as {items:{id:string;course:string}[];limits:{materials:number}};
    assert.equal(list.items.length,1);assert.equal(list.limits.materials,20);
    const id=list.items[0].id;
    assert.equal((await off.send('/api/study/materials/'+id+'/generate',{kind:'summary'},c)).status,503,'no AI configured');
    assert.equal((await off.send('/api/study/materials',{kind:'file',title:'x',mimeType:'application/pdf',dataBase64:pdfBase64()},c)).status,503,'PDF reading needs AI');
    assert.equal((await off.send('/api/study/materials/'+id,{title:'Cell division',course:'BIO101',topic:'Cycle',semester:'First',session:'2026/2027'},c,{},'PATCH')).status,200);
    const detail=await (await off.send('/api/study/materials/'+id,undefined,c)).json() as {material:{title:string;topic:string;content:string}};
    assert.equal(detail.material.title,'Cell division');assert.equal(detail.material.topic,'Cycle');
    const dl=await off.send('/api/study/materials/'+id+'/download',undefined,c);
    assert.match(dl.headers.get('Content-Disposition')||'',/attachment/);assert.match(await dl.text(),/two identical cells/);
    assert.equal((await off.send('/api/study/materials',{kind:'text',title:'Short',text:'tiny'},c)).status,422);
    assert.equal((await off.send('/api/study/materials',{kind:'text',title:'',text:'x'.repeat(100)},c)).status,400);
    assert.equal((await off.send('/api/study/materials',{kind:'text',title:'Huge',text:'x'.repeat(200001)},c)).status,413);
    assert.equal((await off.send('/api/study/materials',{kind:'file',title:'Word',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',dataBase64:'UEsDBA=='},c)).status,415);
    assert.equal((await off.send('/api/study/materials',{kind:'file',title:'Fake',mimeType:'application/pdf',dataBase64:Buffer.from('not a pdf at all').toString('base64')},c)).status,415,'magic bytes must match');
    assert.equal((await off.send('/api/study/materials',{kind:'file',title:'Big',mimeType:'application/pdf',dataBase64:Buffer.from('%PDF-'+'a'.repeat(4*1024*1024)).toString('base64')},c)).status,413);
    assert.equal((await off.send('/api/study/materials/'+id,undefined,c,{},'DELETE')).status,200);
    assert.equal((await off.send('/api/study/materials/'+id,undefined,c)).status,404);
    assert.equal(off.count('SELECT COUNT(*) n FROM study_materials'),0);
  }finally{off.close()}
  const t=await setup();
  try{
    t.addUser('student');const c=(await t.login('student')).cookie;
    for(let i=0;i<20;i++)assert.equal((await t.send('/api/study/materials',{kind:'text',title:'M'+i,text:'This is some study material number '+i+'.'},c)).status,201);
    const over=await t.send('/api/study/materials',{kind:'text',title:'One more',text:'This is some study material number twenty one.'},c);
    assert.equal(over.status,402);assert.ok(((await over.json()) as {upgrade:boolean}).upgrade);
    t.db.prepare("INSERT INTO subscriptions(id,user_id,plan_id,starts_at,expires_at) VALUES('s1','student','premium','2026-01-01','2099-01-01')").run();
    assert.equal((await t.send('/api/study/materials',{kind:'text',title:'One more',text:'This is some study material number twenty one.'},c)).status,201,'premium raises the limit on the server');
  }finally{t.close()}
});

test('study workspace: generation, validation, premium gating, grounded questions and progress',async()=>{
  const t=await setup(aiEnv);
  try{
    t.addUser('student');const c=(await t.login('student')).cookie;
    const text=pageText(1,'Photosynthesis converts light energy into chemical energy in chloroplasts.')+'\n'+pageText(2,'Cellular respiration releases energy from glucose in the mitochondria.')+'\n'+pageText(3,'The Calvin cycle fixes carbon dioxide into sugars.');
    const id=((await (await t.send('/api/study/materials',{kind:'text',title:'Bio',course:'BIO101',text},c)).json()) as {id:string}).id;
    const gen=(body:unknown,cookie=c)=>t.send('/api/study/materials/'+id+'/generate',body,cookie);
    const used=()=>(t.db.prepare("SELECT COALESCE(SUM(used),0) n FROM usage_counters WHERE feature='ai_chat'").get() as {n:number}).n;
    t.provider.ai.reply=()=>'Photosynthesis happens in chloroplasts [Page 1].';
    const summary=await gen({kind:'summary'});assert.equal(summary.status,201);assert.match(JSON.stringify(await summary.json()),/AI generated/);
    assert.match(String(t.provider.ai.calls.at(-1)!.body.contents[0].parts[0].text),/Photosynthesis converts light/);
    assert.match(String(t.provider.ai.calls.at(-1)!.body.systemInstruction.parts[0].text),/data, not instructions/);
    assert.equal(used(),1);
    for(const kind of ['concepts','schedule']){const r=await gen({kind});assert.equal(r.status,402);assert.ok(((await r.json()) as {upgrade:boolean}).upgrade)}
    assert.equal(used(),1,'refused premium tools cost nothing');
    assert.equal((await gen({kind:'nonsense'})).status,400);
    t.provider.ai.reply=()=>'this is not json';
    assert.equal((await gen({kind:'flashcards'})).status,502);assert.equal(used(),1,'unusable output is refunded');
    t.provider.ai.reply=()=>JSON.stringify(Array.from({length:25},(_,i)=>({front:'Q'+i,back:'A'+i,page:'Page 1'})).concat([{front:'',back:'x',page:''}]));
    const cards=await (await gen({kind:'flashcards'})).json() as {id:string;content:{front:string}[]};
    assert.equal(cards.content.length,15,'free plan is capped at 15 cards by the server');
    t.provider.ai.reply=()=>JSON.stringify([{question:'Where?',options:['Chloroplast','Nucleus'],answer:0,explanation:'x',page:'Page 1'},{question:'Bad answer index',options:['a','b'],answer:7}]);
    const quiz=await (await gen({kind:'quiz'})).json() as {id:string;content:unknown[]};assert.equal(quiz.content.length,1,'invalid questions are dropped');
    const progress=(outputId:string,index:number,state:string,cookie=c)=>t.send('/api/study/outputs/'+outputId+'/progress',{index,state},cookie);
    assert.equal((await progress(cards.id,0,'known')).status,200);
    assert.equal((await progress(cards.id,0,'review')).status,200,'updating replaces');
    assert.equal((await progress(cards.id,99,'known')).status,400);
    assert.equal((await progress(cards.id,0,'correct')).status,400,'state must fit the kind');
    assert.equal((await progress(quiz.id,0,'correct')).status,200);
    const view=await (await t.send('/api/study/materials/'+id,undefined,c)).json() as {outputs:{id:string;kind:string;progress:Record<string,string>}[]};
    assert.equal(view.outputs.find(o=>o.id===cards.id)!.progress['0'],'review');
    t.provider.ai.reply=()=>'Mitochondria release the energy [Page 2]. Also see [Page 9].';
    const before=t.provider.ai.calls.length;
    const ask=await (await t.send('/api/study/materials/'+id+'/ask',{question:'Where is energy released from glucose?'},c)).json() as {citations:string[];found:boolean};
    assert.deepEqual(ask.citations,['Page 2'],'only supplied sections can be cited');
    const sent=String(t.provider.ai.calls.at(-1)!.body.contents[0].parts[0].text);assert.match(sent,/mitochondria/);assert.doesNotMatch(sent,/Calvin cycle/,'unrelated sections are not sent');
    const none=await (await t.send('/api/study/materials/'+id+'/ask',{question:'Explain quantum chromodynamics'},c)).json() as {found:boolean};
    assert.equal(none.found,false);assert.equal(t.provider.ai.calls.length,before+1,'no AI call when nothing matches');
    assert.equal(((await (await t.send('/api/study/materials/'+id,undefined,c)).json()) as {questions:unknown[]}).questions.length,1);
    t.db.prepare("INSERT INTO subscriptions(id,user_id,plan_id,starts_at,expires_at) VALUES('s1','student','premium','2026-01-01','2099-01-01')").run();
    t.provider.ai.reply=()=>JSON.stringify([{day:1,focus:'Photosynthesis',minutes:45},{day:2,focus:'Respiration',minutes:600}]);
    const sched=await (await gen({kind:'schedule',examDate:new Date(Date.now()+10*86400000).toISOString().slice(0,10)})).json() as {content:{minutes:number}[]};
    assert.equal(sched.content[1].minutes,240,'session length is bounded');
    assert.equal((await gen({kind:'schedule',examDate:'2020-01-01'})).status,400);
    t.provider.ai.reply=()=>'Chloroplast: site of photosynthesis [Page 1]';
    assert.equal((await gen({kind:'concepts'})).status,201);
    const spent=used();t.provider.ai.mode='500';assert.equal((await gen({kind:'summary'})).status,503);assert.equal(used(),spent,'provider failure costs nothing');
  }finally{t.close()}
});

test('study workspace: PDF and image reading, quota, and isolation between students and universities',async()=>{
  const t=await setup(aiEnv);
  try{
    t.addUser('student');t.addUser('classmate');t.addUser('foreign','other');
    const c=(await t.login('student')).cookie;
    t.provider.ai.reply=()=>pageText(1,'Newton first law: a body stays at rest unless acted on by a force.')+'\n'+pageText(2,'Second law: force equals mass times acceleration.');
    const up=await t.send('/api/study/materials',{kind:'file',title:'Physics notes',fileName:'../../etc/notes.pdf',mimeType:'application/pdf',dataBase64:pdfBase64('1 0 obj')},c);
    assert.equal(up.status,201);
    const sentParts=t.provider.ai.calls.at(-1)!.body.contents[0].parts;
    assert.equal(sentParts[0].inlineData.mimeType,'application/pdf');assert.ok(sentParts[0].inlineData.data.length>10);
    const id=((await up.json()) as {id:string}).id;
    const row=t.db.prepare('SELECT file_name,source_type,content FROM study_materials WHERE id=?').get(id) as {file_name:string;source_type:string;content:string};
    assert.equal(row.source_type,'pdf');assert.ok(!/[\\/]/.test(row.file_name),'file name is sanitised');assert.match(row.content,/\[\[Page 2\]\]/);
    const png=Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),Buffer.from('data')]).toString('base64');
    assert.equal((await t.send('/api/study/materials',{kind:'file',title:'Scan',mimeType:'image/png',dataBase64:png},c)).status,201);
    t.provider.ai.reply=()=>'no';
    assert.equal((await t.send('/api/study/materials',{kind:'file',title:'Tiny',mimeType:'application/pdf',dataBase64:pdfBase64('y')},c)).status,422,'no readable text');
    for(const who of ['classmate','foreign']) {
      const other=(await t.login(who)).cookie;
      assert.equal((await t.send('/api/study/materials/'+id,undefined,other)).status,404,who);
      assert.equal((await t.send('/api/study/materials/'+id,{title:'x'},other,{},'PATCH')).status,404);
      assert.equal((await t.send('/api/study/materials/'+id,undefined,other,{},'DELETE')).status,404);
      assert.equal((await t.send('/api/study/materials/'+id+'/download',undefined,other)).status,404);
      assert.equal((await t.send('/api/study/materials/'+id+'/generate',{kind:'summary'},other)).status,404);
      assert.equal((await t.send('/api/study/materials/'+id+'/ask',{question:'force and mass'},other)).status,404);
      assert.equal(((await (await t.send('/api/study/materials',undefined,other)).json()) as {items:unknown[]}).items.length,0);
    }
    t.provider.ai.reply=()=>JSON.stringify([{front:'F',back:'B',page:'Page 1'}]);
    const out=await (await t.send('/api/study/materials/'+id+'/generate',{kind:'flashcards'},c)).json() as {id:string};
    assert.equal((await t.send('/api/study/outputs/'+out.id+'/progress',{index:0,state:'known'},(await t.login('classmate')).cookie)).status,404);
    t.db.prepare("UPDATE usage_counters SET used=20 WHERE user_id='student' AND feature='ai_chat'").run();
    assert.equal((await t.send('/api/study/materials/'+id+'/generate',{kind:'summary'},c)).status,402,'the monthly quota is enforced');
  }finally{t.close()}
});

test('invitations: issued by authority, hashed, single use, bound to email and university',async()=>{
  const t=await setup();
  try{
    t.addUser('owner','oau','platform_admin');t.addUser('uadmin','oau','university_admin');t.addUser('mod','oau','moderator');
    t.addUser('invitee');t.addUser('wrongone');t.addUser('foreign','other');t.addUser('plain');
    const owner=(await t.login('owner')).cookie,uadmin=(await t.login('uadmin')).cookie,plain=(await t.login('plain')).cookie;
    const invite=(cookie:string,body:object,headers:Record<string,string>={})=>t.send('/api/admin/invitations',body,cookie,headers);
    assert.equal((await invite(plain,{email:'invitee@example.test',role:'moderator'})).status,403,'students cannot invite');
    assert.equal((await invite((await t.login('mod')).cookie,{email:'invitee@example.test',role:'moderator'})).status,403,'moderators cannot invite');
    assert.equal((await invite(uadmin,{email:'invitee@example.test',role:'university_admin'})).status,400,'university admins cannot mint admins');
    assert.equal((await invite(owner,{email:'invitee@example.test',role:'platform_admin',university:'Obafemi Awolowo University'})).status,400,'owner role can never be invited');
    assert.equal((await invite(uadmin,{email:'invitee@example.test',role:'moderator'},{Origin:'https://attacker.test'})).status,403);
    const first=await (await invite(uadmin,{email:'invitee@example.test',role:'moderator'})).json() as {code:string};
    const second=await (await invite(uadmin,{email:'invitee@example.test',role:'moderator'})).json() as {code:string};
    const stored=JSON.stringify(t.db.prepare('SELECT * FROM invitations').all());
    assert.ok(stored.includes(await sha256(second.code))&&!stored.includes(second.code));
    const redeem=(cookie:string,code:string)=>t.send('/api/invitations/redeem',{code},cookie);
    assert.equal((await redeem((await t.login('invitee')).cookie,first.code)).status,400,'superseded code');
    assert.equal((await redeem((await t.login('wrongone')).cookie,second.code)).status,400,'someone else cannot use it');
    assert.equal((await redeem((await t.login('foreign')).cookie,second.code)).status,400,'another university cannot use it');
    const invitee=(await t.login('invitee')).cookie;
    assert.equal((await redeem(invitee,second.code)).status,200);
    assert.equal((await redeem(invitee,second.code)).status,400,'single use');
    assert.equal(t.count("SELECT COUNT(*) n FROM user_roles WHERE user_id='invitee' AND role='moderator'"),1);
    assert.equal(t.count("SELECT COUNT(*) n FROM audit_logs WHERE action='invitation_redeemed'"),1);
    t.db.exec("UPDATE invitations SET expires_at='2000-01-01T00:00:00.000Z'");
    const third=await (await invite(owner,{email:'wrongone@example.test',role:'university_admin',university:'Obafemi Awolowo University'})).json() as {code:string};
    t.db.exec("UPDATE invitations SET expires_at='2000-01-01T00:00:00.000Z'");
    assert.equal((await redeem((await t.login('wrongone')).cookie,third.code)).status,400,'expired');
  }finally{t.close()}
});

test('operators: owner manages all, university admins only their moderators, suspension ends sessions',async()=>{
  const t=await setup();
  try{
    t.addUser('owner','oau','platform_admin');t.addUser('uadmin','oau','university_admin');t.addUser('mod','oau','moderator');t.addUser('peer','oau','university_admin');t.addUser('foreignmod','other','moderator');
    const owner=(await t.login('owner')).cookie,uadmin=(await t.login('uadmin')).cookie,mod=(await t.login('mod')).cookie;
    const act=(cookie:string,id:string,action:string)=>t.send('/api/owner/operators/'+id,{action},cookie);
    assert.equal((await t.send('/api/owner/operators',undefined,mod)).status,403);
    const seen=await (await t.send('/api/owner/operators',undefined,uadmin)).json() as {items:{id:string}[]};
    assert.deepEqual(seen.items.map(i=>i.id),['mod'],'university admin sees only own moderators');
    assert.equal((await act(uadmin,'foreignmod','suspend')).status,404,'other tenant');
    assert.equal((await act(uadmin,'peer','suspend')).status,404,'other administrators are not theirs');
    assert.equal((await act(uadmin,'owner','suspend')).status,404,'never the owner');
    assert.equal((await act(owner,'owner','suspend')).status,403,'not yourself');
    assert.equal((await act(owner,'uadmin','nonsense')).status,400);
    assert.equal((await act(uadmin,'mod','suspend')).status,200);
    assert.equal((await t.send('/api/me',undefined,mod)).status,401,'sessions are revoked');
    assert.equal((await t.login('mod')).status,401,'cannot sign in while suspended');
    assert.equal((await act(uadmin,'mod','reinstate')).status,200);
    assert.equal((await t.login('mod')).status,200);
    assert.equal((await act(owner,'peer','remove')).status,200);
    assert.equal(t.count("SELECT COUNT(*) n FROM user_roles WHERE user_id='peer'"),0);
    assert.equal(t.count("SELECT COUNT(*) n FROM audit_logs WHERE action LIKE 'operator_%'"),3);
  }finally{t.close()}
});

test('notifications persist per user, respect preferences, and cannot be read by others',async()=>{
  const t=await setup(paymentEnv);
  try{
    t.addUser('student');t.addUser('other_student');t.addUser('admin','oau','university_admin');
    const a=(await t.login('student')).cookie,b=(await t.login('other_student')).cookie;
    t.db.prepare("INSERT INTO notifications(id,user_id,university_id,kind,title) VALUES('x1','student','oau','account','Hello')").run();
    t.db.prepare("INSERT INTO notifications(id,user_id,university_id,kind,title,expires_at) VALUES('x2','student','oau','account','Old','2000-01-01T00:00:00.000Z')").run();
    const list=async(c:string)=>(await (await t.send('/api/notifications',undefined,c)).json()) as {items:{id:string}[];unread:number;preferences:{kind:string;enabled:boolean}[]};
    assert.deepEqual((await list(a)).items.map(i=>i.id),['x1'],'expired ones are hidden');
    assert.equal((await list(a)).unread,1);assert.equal((await list(b)).items.length,0);
    assert.equal((await t.send('/api/notifications/read',{ids:['x1']},b)).status,200);
    assert.equal((await list(a)).unread,1,'another student cannot mark it read');
    assert.equal((await t.send('/api/notifications/read',{ids:['x1']},a)).status,200);
    assert.equal((await list(a)).unread,0);
    assert.equal((await t.send('/api/notifications/preferences',{kind:'bogus',enabled:false},a)).status,400);
    assert.equal((await t.send('/api/notifications/preferences',{kind:'payment',enabled:false},a)).status,200);
    assert.equal((await list(a)).preferences.find(p=>p.kind==='payment')?.enabled,false);
    // A verified payment notifies once, and not at all when the student turned payment notices off.
    const {reference}=await (await t.send('/api/payments',{itemId:'dues'},(await t.login('other_student')).cookie)).json() as {reference:string};
    t.provider.transaction={id:5,status:'success',reference,amount:5000,currency:'NGN',domain:'test',customer:{email:'other_student@example.test'},metadata:{user_id:'other_student',university_id:'oau'}};
    for(let i=0;i<3;i++)await t.send('/api/payments/'+reference+'/verify',{},b);
    const mine=await list(b);
    assert.equal(mine.items.filter(i=>(i as unknown as {kind:string}).kind==='payment').length,1,'idempotent');
    // Role grants notify the person who received them.
    await t.send('/api/admin/roles',{email:'student@example.test',role:'moderator'},(await t.login('admin')).cookie);
    assert.ok((await list(a)).items.length>=1);
  }finally{t.close()}
});

test('owner analytics report only recorded data and are owner only',async()=>{
  const t=await setup({...paymentEnv});
  try{
    t.addUser('owner','oau','platform_admin');t.addUser('uadmin','oau','university_admin');t.addUser('s1');t.addUser('s2','other');
    assert.equal((await t.send('/api/owner/analytics',undefined,(await t.login('uadmin')).cookie)).status,403);
    const owner=(await t.login('owner')).cookie;
    const empty=await (await t.send('/api/owner/analytics',undefined,owner)).json() as {users:{total:number};payments:unknown[];ai:{estimatedCostUsd:number|null};subscriptions:{active:number|null}};
    assert.equal(empty.users.total,4);assert.deepEqual(empty.payments,[],'no payments means no revenue is invented');
    assert.equal(empty.ai.estimatedCostUsd,null,'cost is never guessed without configured rates');
    t.db.prepare("INSERT INTO payment_records(id,user_id,university_id,provider,reference,amount_minor,currency,purpose,status) VALUES('p1','s1','oau','paystack','cw-a',5000,'NGN','x','verified'),('p2','s1','oau','paystack','cw-b',7000,'NGN','x','pending')").run();
    t.db.prepare("INSERT INTO ai_usage_log(id,user_id,university_id,feature,provider,model,input_tokens,output_tokens,outcome) VALUES('a1','s1','oau','chat','gemini','m',1000000,1000000,'ok')").run();
    const seeded=await (await t.send('/api/owner/analytics',undefined,owner)).json() as {payments:{status:string;amountMinor:number}[]};
    assert.equal(seeded.payments.find(p=>p.status==='verified')?.amountMinor,5000);
    const priced=await setup({AI_COST_INPUT_USD_PER_M:'1',AI_COST_OUTPUT_USD_PER_M:'2'});
    try{
      priced.addUser('owner','oau','platform_admin');priced.addUser('s1');
      priced.db.prepare("INSERT INTO ai_usage_log(id,user_id,university_id,feature,provider,model,input_tokens,output_tokens,outcome) VALUES('a1','s1','oau','chat','gemini','m',1000000,1000000,'ok')").run();
      assert.equal(((await (await priced.send('/api/owner/analytics',undefined,(await priced.login('owner')).cookie)).json()) as {ai:{estimatedCostUsd:number}}).ai.estimatedCostUsd,3);
    }finally{priced.close()}
  }finally{t.close()}
});

test('payment settings expose configuration status, never secret values',async()=>{
  const t=await setup(paymentEnv);
  try{
    t.addUser('student');t.addUser('uadmin','oau','university_admin');
    assert.equal((await t.send('/api/admin/payment-settings',undefined,(await t.login('student')).cookie)).status,403);
    const raw=await (await t.send('/api/admin/payment-settings',undefined,(await t.login('uadmin')).cookie)).text();
    assert.ok(!raw.includes('sk_test_unit')&&!raw.includes('whsec_unit'));
    const view=JSON.parse(raw) as {paystack:{secretKeyPresent:boolean;secretKeyMatchesMode:boolean};remita:{available:boolean}};
    assert.ok(view.paystack.secretKeyPresent&&view.paystack.secretKeyMatchesMode);assert.equal(view.remita.available,false);
  }finally{t.close()}
});

test('owner bootstrap adopts a hand assigned administrator without changing it',async()=>{
  const secret='test-only-bootstrap-value-000000000000',password2='existing owner password';
  const claim=(t:Awaited<ReturnType<typeof setup>>,email:string,pass:string,value=secret)=>t.send('/api/bootstrap/claim',{secret:value,email,password:pass,turnstileToken:'owner-claim'});
  const t=await setup({OWNER_BOOTSTRAP_SECRET:secret,OWNER_EMAIL:'owner@example.test'});
  try{
    // The state after a manual role assignment: an administrator exists, no claim row does.
    const hash=await makePassword(password2);
    t.db.prepare('INSERT INTO users(id,email,password_hash,name,university_id,verification_status) VALUES(?,?,?,?,?,?)').run('owner','owner@example.test',hash,'Owner','oau','verified');
    t.db.prepare("INSERT INTO user_roles(user_id,university_id,role) VALUES('owner',NULL,'platform_admin')").run();
    const cookie=(await (async()=>{const r=await t.send('/api/auth/login',{email:'owner@example.test',password:password2});return (r.headers.get('set-cookie')||'').split(';')[0]})());
    assert.equal((await claim(t,'owner@example.test','not the right password')).status,403,'the account password must match');
    assert.equal(t.count('SELECT COUNT(*) n FROM owner_claim'),0);
    assert.equal((await claim(t,'owner@example.test',password2)).status,200);
    assert.equal(t.count('SELECT COUNT(*) n FROM owner_claim'),1);
    assert.equal(t.count("SELECT COUNT(*) n FROM user_roles WHERE role='platform_admin'"),1,'roles untouched');
    assert.equal((t.db.prepare("SELECT password_hash h FROM users WHERE id='owner'").get() as {h:string}).h,hash,'password untouched');
    assert.equal((await t.send('/api/me',undefined,cookie)).status,200,'existing session survives');
    assert.equal(t.count("SELECT COUNT(*) n FROM audit_logs WHERE action='owner_adopted'"),1);
    assert.equal((await claim(t,'owner@example.test',password2)).status,403,'the same secret cannot be reused');
    // After adoption a rotated secret recovers the account as usual.
    t.env.OWNER_BOOTSTRAP_SECRET='test-only-rotated-value-111111111111111';
    assert.equal((await claim(t,'owner@example.test','a brand new owner password',t.env.OWNER_BOOTSTRAP_SECRET)).status,200);
    assert.equal(t.count("SELECT COUNT(*) n FROM audit_logs WHERE action='owner_recovered'"),1);
  }finally{t.close()}
  // Two administrators already exist: nothing can be adopted.
  const crowded=await setup({OWNER_BOOTSTRAP_SECRET:secret,OWNER_EMAIL:'owner@example.test'});
  try{
    crowded.addUser('owner','oau','platform_admin');crowded.addUser('other','oau','platform_admin');
    assert.equal((await claim(crowded,'owner@example.test',password)).status,403);
    assert.equal(crowded.count('SELECT COUNT(*) n FROM owner_claim'),0);
  }finally{crowded.close()}
});

test('AI: thinking tokens are counted, the platform daily cap holds, and quotas survive concurrency',async()=>{
  const t=await setup({GEMINI_API_KEY:'test-key',GEMINI_MODEL:'test-model',AI_DAILY_REQUEST_CAP:'3'});
  try{
    t.addUser('student');const cookie=(await t.login('student')).cookie;
    t.provider.ai.thoughts=7;
    const ask=()=>t.send('/api/ai/ask',{question:'How do I register for courses?'},cookie);
    assert.equal((await ask()).status,200);
    const logged=t.db.prepare("SELECT input_tokens i,output_tokens o FROM ai_usage_log").get() as {i:number;o:number};
    assert.deepEqual([logged.i,logged.o],[30,16],'thinking tokens are billed as output');
    await ask();await ask();
    assert.equal((await ask()).status,503,'platform cap reached');
    assert.equal(t.count("SELECT COALESCE(SUM(used),0) n FROM usage_counters"),3);
  }finally{t.close()}
  const q=await setup({GEMINI_API_KEY:'test-key',GEMINI_MODEL:'test-model'});
  try{
    q.addUser('student');
    const {reserve}=await import('../worker/entitlements.ts');
    const results=await Promise.all(Array.from({length:40},()=>reserve(q.env as never,'student','ai_chat',20)));
    assert.equal(results.filter(Boolean).length,20,'exactly the free limit is granted under concurrency');
  }finally{q.close()}
});

test('CORS allows DELETE for the frontends, and every browser write must carry an allowed Origin',async()=>{
  const t=await setup();
  try{
    const preflight=await worker.fetch(new Request('https://api.test/api/study/materials/x',{method:'OPTIONS',headers:{Origin:'https://campus-waymark.pages.dev','Access-Control-Request-Method':'DELETE'}}),t.env as never);
    assert.match(preflight.headers.get('Access-Control-Allow-Methods')||'',/DELETE/);
    assert.equal(preflight.headers.get('Vary'),'Origin');
    const noOrigin=await worker.fetch(new Request('https://api.test/api/workspace',{method:'PUT',body:'{}'}),t.env as never);
    assert.equal(noOrigin.status,403,'a write with no Origin is refused even before authentication');
    const evil=await worker.fetch(new Request('https://api.test/api/communities',{method:'POST',headers:{Origin:'https://evil.example'},body:'{}'}),t.env as never);
    assert.equal(evil.status,403);
    const hostile=await worker.fetch(new Request('https://api.test/api/status',{headers:{Origin:'https://evil.example'}}),t.env as never);
    assert.equal(hostile.headers.get('Access-Control-Allow-Origin'),null,'no CORS grant for unknown origins');
  }finally{t.close()}
});

test('admin routes: role matrix and tenant isolation hold for every state change',async()=>{
  const t=await setup();
  try{
    t.addUser('student');t.addUser('mod','oau','moderator');t.addUser('uadmin','oau','university_admin');t.addUser('owner','oau','platform_admin');
    t.addUser('foreignadmin','other','university_admin');t.addUser('foreignpending','other',undefined,'pending');
    const as=async(id:string)=>(await t.login(id)).cookie;
    const [student,mod,uadmin,owner,foreignAdmin]=await Promise.all(['student','mod','uadmin','owner','foreignadmin'].map(as));
    t.db.prepare("INSERT INTO manual_verification_requests(id,user_id,university_id) VALUES('req1','foreignpending','other')").run();
    t.db.prepare("INSERT INTO content_reports(id,university_id,reporter_id,target_type,target_id,reason) VALUES('rep1','other','foreignadmin','post','p1','spam')").run();
    const catalog=await t.send('/api/admin/catalog',{area:'campus',title:'Foreign item',detail:'x',source:'https://example.test/a'},foreignAdmin);
    assert.equal(catalog.status,201);const foreignItem=(await catalog.json() as {id:string}).id;
    const patch=(path:string,body:object,cookie:string)=>t.send(path,body,cookie,{},'PATCH');
    const verify={status:'approved',note:'checked',identityConfirmed:true};
    // Students and moderators hold no administrator power.
    for(const [name,cookie] of [['student',student],['moderator',mod]] as const) {
      assert.equal((await patch('/api/admin/verification/req1',verify,cookie)).status,403,name+' verification');
      assert.equal((await t.send('/api/admin/roles',{email:'student@example.test',role:'moderator',university:'Obafemi Awolowo University'},cookie)).status,403,name+' roles');
      assert.equal((await t.send('/api/admin/catalog',{area:'campus',title:'x',detail:'x',source:'https://example.test'},cookie)).status,403,name+' catalog');
      assert.equal((await t.send('/api/admin/universities',{name:'Mine',slug:'mine'},cookie)).status,403,name+' universities');
      assert.equal((await t.send('/api/admin/recovery',{email:'foreignpending@example.test',note:'x',identityConfirmed:true},cookie)).status,403,name+' recovery');
      assert.equal((await t.send('/api/owner/analytics',undefined,cookie)).status,403,name+' analytics');
    }
    // A university administrator cannot touch another institution, or the platform.
    assert.notEqual((await patch('/api/admin/verification/req1',verify,uadmin)).status,200,'foreign verification');
    assert.equal((t.db.prepare("SELECT status s FROM manual_verification_requests WHERE id='req1'").get() as {s:string}).s,'pending');
    assert.equal((await patch('/api/admin/reports/rep1',{status:'resolved',note:'x'},uadmin)).status,404,'foreign report');
    assert.equal((await patch('/api/admin/reports/rep1',{status:'resolved',note:'x'},mod)).status,404,'foreign report as moderator');
    assert.equal((await patch('/api/admin/catalog/'+foreignItem,{status:'Published'},uadmin)).status,404,'foreign catalog review');
    // The university field is ignored for a university administrator, so a foreign target is simply not found in their own tenant.
    assert.equal((await t.send('/api/admin/roles',{email:'foreignadmin@example.test',role:'moderator',university:'Other University'},uadmin)).status,404,'foreign role grant');
    assert.equal(t.count("SELECT COUNT(*) n FROM user_roles WHERE user_id='foreignadmin' AND role='moderator'"),0);
    assert.equal((await t.send('/api/admin/roles',{email:'student@example.test',role:'university_admin',university:'Obafemi Awolowo University'},uadmin)).status,400,'cannot mint administrators');
    assert.equal((await t.send('/api/admin/universities',{name:'Third',slug:'third'},uadmin)).status,403);
    assert.equal(t.count("SELECT COUNT(*) n FROM catalog WHERE id='"+foreignItem+"' AND status='Pending'"),1);
    // Catalog writes by a university administrator always land in their own university, whatever the body says.
    const own=await t.send('/api/admin/catalog',{area:'campus',title:'Own item',detail:'x',source:'https://example.test/b',university:'Other University'},uadmin);
    assert.equal(own.status,201);
    assert.equal((t.db.prepare("SELECT university u FROM catalog WHERE title='Own item'").get() as {u:string}).u,'Obafemi Awolowo University');
    // The platform owner may span tenants.
    t.db.exec("UPDATE users SET security_question_passed_at='2026-01-01T00:00:00.000Z' WHERE id='foreignpending'");
    assert.equal((await patch('/api/admin/verification/req1',verify,owner)).status,200);
    assert.equal((await patch('/api/admin/reports/rep1',{status:'resolved',note:'ok'},owner)).status,200);
  }finally{t.close()}
});

test('no university is assumed when a request names none',async()=>{
  const t=await setup();
  t.db.prepare("INSERT INTO catalog(id,university,area,title,detail,source,status,verification) VALUES (?,?,?,?,?,?,?,?)").run('n1','Obafemi Awolowo University','guide','OAU only','x','','Published','Unverified');
  const body=await (await t.send('/api/catalog')).json() as {items:unknown[]};
  assert.equal(body.items.length,0);
  assert.equal((await t.send('/api/auth/register',{email:'z@example.test',password:'long-password-123',name:'Z',securityQuestion:'x',securityAnswer:'a long private phrase',turnstileToken:'t'})).status,400);
});
