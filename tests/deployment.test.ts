import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';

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
