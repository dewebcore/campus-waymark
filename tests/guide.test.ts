import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { topics, allowed } from '../src/guide-content.ts';
const source=readdirSync('src').filter(f=>f.endsWith('.tsx')).map(f=>readFileSync('src/'+f,'utf8')).join('\n');
test('every walkthrough anchor and help button matches the interface',()=>{
  for(const t of topics)for(const [anchor] of t.steps)if(anchor)assert.ok(source.includes('data-guide="'+anchor+'"')||source.includes("data-guide={'"+anchor+"'}"),t.id+' is missing '+anchor);
  for(const [,id] of source.matchAll(/<Help id="(\w+)"/g))assert.ok(topics.some(t=>t.id===id),id);
});
test('guidance follows roles',()=>{
  assert.equal(allowed('admin',[]),false);assert.equal(allowed('admin',['moderator']),false);
  assert.equal(allowed('moderator',['moderator']),true);assert.equal(allowed('platform',['university_admin']),false);assert.equal(allowed('platform',['platform_admin']),true);
});
import { about, founder } from '../src/about-content.ts';
test('the crawlable About page matches the in app About page',()=>{
  const page=readFileSync('public/about/index.html','utf8');
  for(const text of [founder.name,...about.flatMap(([,body])=>body)])assert.ok(page.includes(text.replaceAll('&','&amp;')),text.slice(0,40));
});
