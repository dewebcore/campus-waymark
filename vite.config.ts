import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
const base=process.env.GITHUB_PAGES==='true'?'/campus-waymark/':'/';
// Identifies exactly which source this bundle was built from, so a stale deployment is easy to spot.
const buildId=(()=>{const hash=createHash('sha256');for(const file of readdirSync('src').sort())hash.update(file).update(readFileSync('src/'+file));return hash.digest('hex').slice(0,8)})();
export default defineConfig({ base, plugins: [react(), tailwind()], define: { __BUILD_ID__: JSON.stringify(buildId) } });
