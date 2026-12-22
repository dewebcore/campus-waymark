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
  for(const file of ['0001_catalog.sql','0002_catalog_details.sql','0003_accounts_workspace.sql','0004_communities_moderation.sql','0005_manual_verification.sql','0006_recovery_payments_bootstrap.sql','0007_university_maps.sql','0007_workspace_revision.sql','0008_owner_rotation_entitlements.sql'])db.exec(migration(file));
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
  const provider={transaction:{} as Record<string,unknown>,down:false,mail:[] as {to:string;text:string}[],ai:{mode:'ok',calls:[] as {url:string;key:string|null;body:Record<string,unknown>}[]},turnstileDown:false,hostname:'campus-waymark.pages.dev',used:new Set<string>()};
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
      return Response.json({candidates:[{content:{parts:[{text:'thinking',thought:true},{text:'Mitosis is cell division.'}]}}],usageMetadata:{promptTokenCount:30,candidatesTokenCount:9}});
    }
    if(url==='https://relay.test/send'){provider.mail.push(body);return Response.json({})}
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
    try{assert.equal((await claim(closed,'owner@example.test')).status,403,JSON.stringify(Object.keys(env)));assert.equal(roles(closed),0)}finally{closed.close()}
  }
  const t=await setup({OWNER_BOOTSTRAP_SECRET:secret,OWNER_EMAIL:'Owner@Example.test'});
  try{
    t.addUser('intruder');
    assert.equal((await claim(t,'intruder@example.test')).status,403,'only the pinned email');
    assert.equal((await claim(t,'owner@example.test','wrong-value-wrong-value-wrong-value-00')).status,403);
    assert.equal((await claim(t,'owner@example.test',secret,'short')).status,403);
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
