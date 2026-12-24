// Deploys the Worker with its build ID stamped in, so /api/status shows which source is running.
// Usage: npm run deploy:worker [-- --dry-run] [-- <path to index.js to deploy the generated file instead>]
import { spawnSync } from 'node:child_process';
import { workerBuildId } from './build-worker.mjs';

const id = workerBuildId();
const extra = process.argv.slice(2);
const result = spawnSync('npx', ['wrangler', 'deploy', ...extra, '--config', 'worker/wrangler.jsonc', '--define', '__BUILD_ID__:"' + id + '"'], { stdio: 'inherit', shell: process.platform === 'win32' });
if (result.status === 0 && !extra.includes('--dry-run')) console.log('Worker build ' + id + '. Check it at /api/status.');
process.exit(result.status ?? 1);
