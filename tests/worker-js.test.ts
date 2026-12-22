import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-expect-error plain JavaScript build script without type declarations
import { bundleWorker } from '../scripts/build-worker.mjs';

test('worker/index.js is exactly what worker/index.ts builds to',async()=>{
  const generated=await bundleWorker() as string;
  assert.equal(readFileSync(new URL('../worker/index.js',import.meta.url),'utf8'),generated,'run npm run build:worker');
});
test('the generated worker is a standalone ES module with no imports and no secrets',async()=>{
  const code=readFileSync(new URL('../worker/index.js',import.meta.url),'utf8');
  assert.doesNotMatch(code,/^import\s/m);
  assert.match(code,/export\s*\{[^}]*as default/);
  assert.doesNotMatch(code,/sk_(test|live)_|whsec_|AIza[0-9A-Za-z_-]{20}/);
  const worker=(await import('../worker/index.js')).default as {fetch(request:Request,env:object):Promise<Response>};
  const response=await worker.fetch(new Request('https://api.test/api/config',{headers:{Origin:'https://campus-waymark.pages.dev'}}),{DB:{}});
  assert.equal(response.status,200);
  const body=await response.json() as {emailRecovery:boolean};assert.equal(body.emailRecovery,false);
});
