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
    const env={DB:{prepare(query:string){
      const statement=db.prepare(query);let values:unknown[]=[];
      return {bind(...args:unknown[]){values=args;return this;},async all(){return {results:statement.all(...values),success:true,meta:{changes:0}}},async first(){return statement.get(...values)||null},async run(){const result=statement.run(...values);return {results:[],success:true,meta:{changes:result.changes}}}};
    }},ASSETS:{fetch:async()=>new Response('shell')}};
    const send=(path:string,method:string,body?:unknown,cookieHeader='')=>worker.fetch(new Request('https://app.test'+path,{method,headers:{Origin:'https://app.test','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',...(cookieHeader?{Cookie:cookieHeader}:{})},...(body?{body:JSON.stringify(body)}:{})}),env as never);
    const registration=await send('/api/auth/register','POST',{name:'Student One',email:'one@example.test',password:'correct horse battery staple',faculty:'Science',department:'Physics',level:'200'});
    assert.equal(registration.status,201);
    assert.match(registration.headers.get('set-cookie')||'',/HttpOnly; Secure; SameSite=Lax/);
    const registered=await registration.json() as {user:{id:string;entries:unknown[]}};
    assert.equal(registered.user.entries.length,0);
    const cookieHeader=(registration.headers.get('set-cookie')||'').split(';')[0];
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
  }finally{db.close()}
});
