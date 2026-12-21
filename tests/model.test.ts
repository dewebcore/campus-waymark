import test from 'node:test';
import assert from 'node:assert/strict';
import { actionItems, financePeriodEntries, financeSummary, initialWorkspace, makeEntry, spendingBreakdown } from '../src/model.ts';
import worker from '../worker/index.ts';
import { catalogEntry, relevantCatalog, type CatalogRecord } from '../src/catalog.ts';
import { campusDirectory, searchDirectory, directoryEntry } from '../src/oau.ts';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
test('finance distinguishes spending from future obligations', () => {
  const entries = [
    makeEntry('finance',{category:'Income',amount:10000}),
    makeEntry('finance',{category:'Expense',amount:2500}),
    makeEntry('finance',{category:'Obligation',amount:3000}),
    makeEntry('finance',{category:'Obligation',amount:500,status:'Completed'})
  ];
  assert.deepEqual(financeSummary(entries),{income:10000,budget:0,spent:2500,obligations:3000,remaining:7500,projected:4500});
});
test('actions include dated plans and open checklist items in date order', () => {
  const entries = [
    makeEntry('academic',{title:'Exam',category:'Exam',date:'2027-02-10'}),
    makeEntry('onboarding',{title:'Registration'}),
    makeEntry('actions',{title:'Reminder',date:'2027-01-01'}),
    makeEntry('actions',{title:'Done',status:'Completed'}),
    makeEntry('finance',{title:'Expense'})
  ];
  assert.deepEqual(actionItems(entries).map(e=>e.title),['Reminder','Exam','Registration']);
});
test('budgets are targets and snoozed or applied items do not create actions', () => {
  const entries = [
    makeEntry('finance',{category:'Budget',amount:5000}),
    makeEntry('actions',{snoozedUntil:'2027-03-01'}),
    makeEntry('opportunities',{date:'2027-02-01',progress:'Applied'})
  ];
  assert.equal(financeSummary(entries).income,0);
  assert.equal(financeSummary(entries).budget,5000);
  assert.deepEqual(actionItems(entries,'2027-02-01'),[]);
});
test('starter checklist is separate from published institutional content', () => {
  assert.equal(initialWorkspace.entries.length,3);
  assert.ok(initialWorkspace.entries.every(e=>e.area==='onboarding' && !e.source));
});
test('catalog returns database results and applies selected filters', async () => {
  let bindings: unknown[] = [];
  const statement = {bind(...values:unknown[]){bindings=values;return this;},async all(){return {results:[{id:'one',title:'Library'}]}}};
  const env = {DB:{prepare(){return statement;}},ASSETS:{fetch:async()=>new Response('shell')}};
  const response = await worker.fetch(new Request('https://example.test/api/catalog?university=Example&area=campus'),env as never);
  assert.deepEqual(bindings,['Example','campus','campus','%%','%%','%%',51,0]);
  assert.deepEqual(await response.json(),{items:[{id:'one',title:'Library'}],nextOffset:null});
});
test('status reports database readiness and assets are delegated', async () => {
  const env = {DB:{prepare(){return {async all(){return {results:[{ready:1}]}}}}},ASSETS:{fetch:async()=>new Response('shell')}};
  assert.deepEqual(await (await worker.fetch(new Request('https://example.test/api/status'),env as never)).json(),{service:'Campus Waymark',database:true});
  assert.equal(await (await worker.fetch(new Request('https://example.test/'),env as never)).text(),'shell');
  const preview=await worker.fetch(new Request('https://example.test/'),{DB:env.DB} as never);
  assert.equal(preview.status,200);
  assert.match(preview.headers.get('content-type')||'',/text\/html/);
  assert.match(await preview.text(),/https:\/\/campus-waymark-server\.dewebcore\.workers\.dev/);
});
test('catalog migration supports real SQLite reads', async () => {
  const database = new DatabaseSync(':memory:');
  try {
    database.exec(readFileSync(new URL('../worker/migrations/0001_catalog.sql', import.meta.url),'utf8').replace(/^\uFEFF/,''));
    database.exec(readFileSync(new URL('../worker/migrations/0002_catalog_details.sql', import.meta.url),'utf8').replace(/^\uFEFF/,''));
    const insert = database.prepare('INSERT INTO catalog (id, university, area, title, status) VALUES (?, ?, ?, ?, ?)');
    insert.run('a','Example University','campus','Example Library','Published');
    insert.run('b','Example University','campus','Draft location','Pending');
    insert.run('c','Another University','campus','Other location','Published');
    const env = {
      DB: { prepare(sql:string) {
        const statement = database.prepare(sql);
        let values: (string|number)[] = [];
        return {
          bind(...args:(string|number)[]) { values = args; return this; },
          async all() { return {results:statement.all(...values)}; }
        };
      } },
      ASSETS: { fetch:async()=>new Response('shell') }
    };
    const response = await worker.fetch(new Request('https://example.test/api/catalog?university=Example%20University&area=campus'),env as never);
    const data = await response.json() as {items:{id:string}[]};
    assert.deepEqual(data.items.map(item=>item.id),['a']);
    insert.run('d','Example University','campus','Example Office','Published');
    const first = await worker.fetch(new Request('https://example.test/api/catalog?university=Example%20University&q=Example&limit=1'),env as never);
    const page = await first.json() as {items:{id:string}[];nextOffset:number};
    assert.equal(page.items.length,1);
    assert.equal(page.nextOffset,1);
    const second = await worker.fetch(new Request('https://example.test/api/catalog?university=Example%20University&q=Example&limit=1&offset=1'),env as never);
    const last = await second.json() as {items:{id:string}[];nextOffset:null};
    assert.equal(last.nextOffset,null);
    assert.notEqual(page.items[0].id,last.items[0].id);
  } finally { database.close(); }
});
test('catalog metadata keeps publication and verification distinct', () => {
  const record: CatalogRecord = {id:'notice',university:'Example University',area:'announcements',title:'Notice',
    detail:'Details',source:'',status:'Published',updated_at:'2027-01-01',verification:'Unverified',
    faculty:'Science',department:'',course:'',eligibility:'',effective_at:'',expires_at:'2027-03-01',kind:'Notice'};
  assert.equal(catalogEntry(record)?.verification,'Unverified');
  assert.equal(catalogEntry({...record,status:'Pending'}),null);
  const profile = {...initialWorkspace.profile,university:'Example University',faculty:'Science'};
  assert.equal(relevantCatalog([record],profile,'2027-02-01').length,1);
  assert.equal(relevantCatalog([record],profile,'2027-04-01').length,0);
  assert.equal(relevantCatalog([record],{...profile,faculty:'Arts'},'2027-02-01').length,0);
});
test('financial periods and spending categories use recorded dates', () => {
  const entries = [
    makeEntry('finance',{category:'Expense',group:'Transport',amount:1200,date:'2027-01-05'}),
    makeEntry('finance',{category:'Expense',group:'Food',amount:2400,date:'2027-01-07'}),
    makeEntry('finance',{category:'Expense',group:'Food',amount:500,date:'2027-02-01'})
  ];
  const week = financePeriodEntries(entries,'week',new Date(2027,0,6));
  assert.equal(financeSummary(week).spent,3600);
  assert.deepEqual(spendingBreakdown(week),[['Food',2400],['Transport',1200]]);
  assert.equal(financePeriodEntries(entries,'month',new Date(2027,0,6)).length,2);
});
test('OAU directory searches faculty context and preserves source attribution', () => {
  const matches = searchDirectory(campusDirectory,'Science','Department');
  assert.ok(matches.some(item=>item.title==='Physics'));
  assert.ok(matches.every(item=>item.category==='Department'));
  const library = searchDirectory(campusDirectory,'Hezekiah')[0];
  const saved = directoryEntry(library);
  assert.equal(saved.catalogId,library.id);
  assert.equal(saved.source,'https://holibrary.oauife.edu.ng/about-us/');
});
