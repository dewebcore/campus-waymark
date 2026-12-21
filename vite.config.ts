import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
const base=process.env.GITHUB_PAGES==='true'?'/campus-waymark/':'/';
export default defineConfig({ base, plugins: [react(), tailwind()] });
