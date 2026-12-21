import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import worker from '../worker/index.ts';

const directory = new URL('../deployment/d1/', import.meta.url);
const sql = (name:string) => readFileSync(new URL(name,directory),'utf8').replace(/^\uFEFF/,'');

test('manual SQL preserves existing seed IDs and establishes catalog columns', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(sql('00-preflight.sql'));
    db.exec(sql('01-create-catalog.sql'));
    for (const file of readdirSync(directory).filter(f=>f.startsWith('02')).sort()) db.exec(sql(file));
    db.exec("INSERT INTO catalog (id,university,area,title) VALUES ('seed-oau-admissions','Existing','onboarding','Keep existing')");
    db.exec(sql('03-seed-oau-links.sql'));
    db.exec(sql('03-seed-oau-links.sql'));
    db.exec(sql('04-verify.sql'));
    assert.equal(db.prepare("SELECT title FROM catalog WHERE id='seed-oau-admissions'").get()?.title,'Keep existing');
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM catalog').get()?.count,3);
    const columns = db.prepare("PRAGMA table_info('catalog')").all().map(row=>row.name);
    for (const name of ['verification','faculty','department','course','eligibility','effective_at','expires_at','kind']) assert.ok(columns.includes(name));
  } finally { db.close(); }
});
test('account sessions persist workspaces and keep student records separate', async () => {
  const db=new DatabaseSync(':memory:');
  const originalFetch=globalThis.fetch;
  try{
    db.exec(sql('01-create-catalog.sql'));
    db.exec(sql('02a-verification.sql'));
    db.exec(sql('02b-faculty.sql'));
    db.exec(sql('02c-department.sql'));
    db.exec(sql('02d-course.sql'));
    db.exec(sql('02e-eligibility.sql'));
    db.exec(sql('02f-effective-at.sql'));
    db.exec(sql('02g-expires-at.sql'));
    db.exec(sql('02h-kind.sql'));
    db.exec(sql('03-seed-oau-links.sql'));
    db.exec(readFileSync(new URL('../worker/migrations/0003_accounts_workspace.sql',import.meta.url),'utf8'));
    db.exec(readFileSync(new URL('../worker/migrations/0004_communities_moderation.sql',import.meta.url),'utf8'));
    db.exec(readFileSync(new URL('../worker/migrations/0005_manual_verification.sql',import.meta.url),'utf8'));
    const env={DB:{prepare(query:string){
      const statement=db.prepare(query);let values:unknown[]=[];
      return {bind(...args:unknown[]){values=args;return this;},async all(){return {results:statement.all(...values),success:true,meta:{changes:0}}},async first(){return statement.get(...values)||null},async run(){const result=statement.run(...values);return {results:[],success:true,meta:{changes:result.changes}}}};
    }},ASSETS:{fetch:async()=>new Response('shell')},TURNSTILE_SECRET_KEY:'test-secret'};
    globalThis.fetch=async(input,init)=>{
      if(String(input)==='https://challenges.cloudflare.com/turnstile/v0/siteverify'){
        const payload=JSON.parse(String(init?.body||'{}')) as {response?:string};
        const action=payload.response==='register-token'?'register':payload.response?.startsWith('manual-')?'manual-check':payload.response==='change-token'?'password-change':'login';
        return Response.json({success:payload.response!=='forged-token',action,hostname:'app.test'});
      }
      return originalFetch(input,init);
    };
    const send=(path:string,method:string,body?:unknown,cookieHeader='')=>worker.fetch(new Request('https://app.test'+path,{method,headers:{Origin:'https://app.test','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',...(cookieHeader?{Cookie:cookieHeader}:{})},...(body?{body:JSON.stringify(body)}:{})}),env as never);
    db.prepare("INSERT INTO universities(id,name,slug) VALUES(?,?,?)").run('example-u','Example University','example-u');
    const universityList=await send('/api/universities','GET');
    assert.deepEqual((await universityList.json() as {items:{name:string}[]}).items.map(item=>item.name),['Example University','Obafemi Awolowo University']);
    const oversized=await worker.fetch(new Request('https://app.test/api/auth/register',{method:'POST',headers:{Origin:'https://app.test','Content-Type':'application/json'},body:'x'.repeat(160001)}),env as never);
    assert.equal(oversized.status,400);
    assert.match(await oversized.text(),/Request too large/);
    const securityQuestion='What private phrase did you choose for manual student verification?';
    assert.equal((await send('/api/auth/register','POST',{name:'Student One',email:'one@example.test',password:'correct horse battery staple',faculty:'Science',department:'Physics',level:'200',securityQuestion,securityAnswer:'a private phrase only I know',turnstileToken:'forged-token'})).status,403);
    const registration=await send('/api/auth/register','POST',{name:'Student One',email:'one@example.test',password:'correct horse battery staple',faculty:'Science',department:'Physics',level:'200',securityQuestion,securityAnswer:'a private phrase only I know',turnstileToken:'register-token'});
    assert.equal(registration.status,202);
    assert.equal(registration.headers.get('set-cookie'),null);
    const secondUniversityRegistration=await send('/api/auth/register','POST',{name:'Student Two',email:'two@example.test',password:'correct horse battery staple',faculty:'Engineering',department:'Civil',level:'200',university:'Example University',securityQuestion,securityAnswer:'another private phrase only I know',turnstileToken:'register-token'});
    assert.equal(secondUniversityRegistration.status,202);
    assert.equal(db.prepare("SELECT v.name AS university FROM users u JOIN universities v ON v.id=u.university_id WHERE u.email='two@example.test'").get()?.university,'Example University');
    const pending=await db.prepare("SELECT verification_status,security_question,security_answer_hash,security_question_passed_at FROM users WHERE email='one@example.test'").get() as {verification_status:string;security_question:string;security_answer_hash:string;security_question_passed_at:string};
    assert.equal(pending.verification_status,'pending');
    assert.notEqual(pending.security_answer_hash,'a private phrase only I know');
    assert.equal((await send('/api/auth/login','POST',{email:'one@example.test',password:'correct horse battery staple',turnstileToken:'login-token'})).status,403);
    await send('/api/auth/verification/check','POST',{email:'one@example.test',securityQuestion,securityAnswer:'not the saved private phrase',turnstileToken:'manual-wrong-token'});
    const wrongAnswer=await db.prepare("SELECT security_question_passed_at FROM users WHERE email='one@example.test'").get() as {security_question_passed_at:string};
    assert.equal(wrongAnswer.security_question_passed_at,'');
    await send('/api/auth/verification/check','POST',{email:'one@example.test',securityQuestion,securityAnswer:'a private phrase only I know',turnstileToken:'manual-token'});
    const checked=await db.prepare("SELECT security_question_passed_at FROM users WHERE email='one@example.test'").get() as {security_question_passed_at:string};
    assert.ok(checked.security_question_passed_at);
    db.prepare("UPDATE users SET verification_status='verified',verified_by='manual-test',verified_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE email='one@example.test'").run();
    db.prepare("UPDATE manual_verification_requests SET status='approved',reviewed_by='manual-test',reviewed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id=(SELECT id FROM users WHERE email='one@example.test')").run();
    const login=await send('/api/auth/login','POST',{email:'one@example.test',password:'correct horse battery staple',turnstileToken:'login-token'});
    assert.equal(login.status,200);
    assert.match(login.headers.get('set-cookie')||'',/HttpOnly; Secure; SameSite=None; Partitioned/);
    const registered=await login.json() as {user:{id:string;entries:unknown[]}};
    assert.equal(registered.user.entries.length,0);
    const cookieHeader=(login.headers.get('set-cookie')||'').split(';')[0];
    const createdCommunity=await send('/api/communities','POST',{area:'course',title:'PHY 201 study group',courseCode:'PHY 201',description:'Weekly revision'},cookieHeader);
    assert.equal(createdCommunity.status,201);
    const community=await createdCommunity.json() as {id:string};
    const createdPost=await send('/api/communities/'+community.id+'/posts','POST',{content:'We meet on Friday.'},cookieHeader);
    assert.equal(createdPost.status,201);
    const post=await createdPost.json() as {id:string};
    assert.equal((await send('/api/communities/'+community.id+'/posts','GET',undefined,cookieHeader)).status,200);
    assert.equal((await send('/api/posts/'+post.id+'/comments','POST',{content:'I can bring notes.'},cookieHeader)).status,201);
    assert.equal((await send('/api/posts/'+post.id+'/report','POST',{reason:'Potentially incorrect details'},cookieHeader)).status,201);
    assert.equal((await send('/api/posts/'+post.id+'/moderate','PATCH',{status:'hidden'},cookieHeader)).status,403);
    const workspace={profile:{name:'Student One',university:'Obafemi Awolowo University',faculty:'Science',department:'Physics',level:'200'},entries:[{id:'course-entry',area:'academic',title:'PHY 201',detail:'Lecture',date:'2027-01-01',category:'Lecture',status:'Open',amount:0,source:''}],readNoticeIds:[]};
    assert.equal((await send('/api/workspace','PUT',workspace,cookieHeader)).status,200);
    const loaded=await send('/api/workspace','GET',undefined,cookieHeader);
    assert.equal(loaded.status,200);
    assert.match(await loaded.text(),/PHY 201/);
    const outsider=await send('/api/workspace','GET');
    assert.equal(outsider.status,401);
    const badOrigin=await worker.fetch(new Request('https://app.test/api/auth/login',{method:'POST',headers:{Origin:'https://attacker.test','Content-Type':'application/json'},body:JSON.stringify({email:'one@example.test',password:'correct horse battery staple'})}),env as never);
    assert.equal(badOrigin.status,403);
    const logout=await send('/api/auth/logout','POST',{},cookieHeader);
    assert.equal(logout.status,200);
    assert.equal((await send('/api/workspace','GET',undefined,cookieHeader)).status,401);
    const secondLogin=await send('/api/auth/login','POST',{email:'one@example.test',password:'correct horse battery staple',turnstileToken:'login-token'});
    const secondCookie=(secondLogin.headers.get('set-cookie')||'').split(';')[0];
    assert.equal((await send('/api/auth/password/change','POST',{currentPassword:'correct horse battery staple',newPassword:'different horse battery staple',turnstileToken:'change-token'},secondCookie)).status,200);
    assert.equal((await send('/api/auth/login','POST',{email:'one@example.test',password:'correct horse battery staple',turnstileToken:'login-token'})).status,401);
    assert.equal((await send('/api/auth/login','POST',{email:'one@example.test',password:'different horse battery staple',turnstileToken:'login-token'})).status,200);
    const cors=await worker.fetch(new Request('https://api.test/api/status',{headers:{Origin:'https://campus-waymark.pages.dev','Sec-Fetch-Site':'cross-site'}}),env as never);
    assert.equal(cors.headers.get('access-control-allow-origin'),'https://campus-waymark.pages.dev');
    assert.equal(cors.headers.get('access-control-allow-credentials'),'true');
    const preflight=await worker.fetch(new Request('https://api.test/api/auth/login',{method:'OPTIONS',headers:{Origin:'https://dewebcore.github.io','Sec-Fetch-Site':'cross-site'} }),env as never);
    assert.equal(preflight.status,204);
    assert.equal(preflight.headers.get('access-control-allow-origin'),'https://dewebcore.github.io');
  }finally{globalThis.fetch=originalFetch;db.close()}
});
