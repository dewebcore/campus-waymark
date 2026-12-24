// Generates worker/index.js, a single self contained Cloudflare Worker module, from worker/index.ts.
// Usage: node scripts/build-worker.mjs          write worker/index.js
//        node scripts/build-worker.mjs --check  fail if worker/index.js is out of date
import { build } from 'esbuild';
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const output = fileURLToPath(new URL('worker/index.js', root));

// Hash of the Worker sources only, so the generated file stays deterministic.
export function workerBuildId() {
  const hash = createHash('sha256');
  const dir = fileURLToPath(new URL('worker/', root));
  for (const file of readdirSync(dir).filter(name => name.endsWith('.ts')).sort()) hash.update(file).update(readFileSync(dir + file));
  return hash.digest('hex').slice(0, 8);
}

export async function bundleWorker() {
  const result = await build({
    entryPoints: [fileURLToPath(new URL('worker/index.ts', root))],
    bundle: true, format: 'esm', platform: 'browser', target: 'es2022',
    conditions: ['workerd', 'worker', 'browser'], define: { __BUILD_ID__: JSON.stringify(workerBuildId()) }, write: false, legalComments: 'none', logLevel: 'silent',
    banner: { js: '// GENERATED from worker/index.ts and its imports by `npm run build:worker`. Do not edit by hand.' }
  });
  return result.outputFiles[0].text;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const code = await bundleWorker();
  if (process.argv.includes('--check')) {
    if (!existsSync(output) || readFileSync(output, 'utf8') !== code) {
      console.error('worker/index.js is out of date. Run: npm run build:worker');
      process.exit(1);
    }
    console.log('worker/index.js matches worker/index.ts');
  } else {
    writeFileSync(output, code);
    console.log('wrote worker/index.js (' + (code.length / 1024).toFixed(1) + ' KiB)');
  }
}
