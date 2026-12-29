/**
 * EnejiStats dashboards — isolated multi-entry Vite build.
 *
 * Each dashboard is a self-contained folder under frontend-src/dashboards/<name>/
 * and is compiled into its own content-hashed bundle under
 * static/dist/dashboards/<name>/. FastAPI resolves the hashed file names from
 * static/dist/.vite/manifest.json (see app/vite_assets.py).
 *
 * To add a dashboard: create frontend-src/dashboards/<name>/index.tsx and add
 * one line to DASHBOARDS below. Nothing else in this file changes.
 *
 * `npm run build` (build-dashboards.mjs) builds one dashboard at a time by
 * setting ENEJI_DASHBOARD, so every dashboard gets its own Preact runtime,
 * chunks and styles and never loads a file from another dashboard's folder.
 * `npm run dev` watches all of them in a single pass.
 */
import { resolve } from 'node:path';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

const DASHBOARDS: Record<string, string> = {
  player: 'frontend-src/dashboards/player/index.tsx',
  club: 'frontend-src/dashboards/club/index.tsx',
  admin: 'frontend-src/dashboards/admin/index.tsx',
  dco: 'frontend-src/dashboards/dco/index.tsx',
  supervisor: 'frontend-src/dashboards/supervisor/index.tsx',
  'content-manager': 'frontend-src/dashboards/content-manager/index.tsx',
  agent: 'frontend-src/dashboards/agent/index.tsx',
  scout: 'frontend-src/dashboards/scout/index.tsx',
  co: 'frontend-src/dashboards/co/index.tsx',
  cc: 'frontend-src/dashboards/cc/index.tsx',
  // The public (visitor-facing) site: one entry, one lazy chunk per page.
  site: 'frontend-src/site/index.ts',
};

/** Set by build-dashboards.mjs: build only this dashboard, into its own folder and manifest part. */
const ONLY = process.env.ENEJI_DASHBOARD;
const ENTRIES = Object.entries(DASHBOARDS).filter(([name]) => !ONLY || name === ONLY);

const dashboardOf = (id: string | null | undefined): string => {
  const path = (id ?? '').replace(/\\/g, '/');
  if (path.includes('frontend-src/site/')) return 'site';
  const match = /frontend-src\/dashboards\/([^/]+)\//.exec(path);
  return match ? match[1] : ONLY || 'vendor';
};

export default defineConfig({
  plugins: [preact()],
  // Compiled assets are served by FastAPI's /static mount.
  base: '/static/dist/',
  publicDir: false,
  build: {
    outDir: 'static/dist',
    emptyOutDir: !ONLY,
    manifest: ONLY ? `.vite/manifest.${ONLY}.json` : true,
    sourcemap: false,
    target: 'es2019',
    cssCodeSplit: true,
    rollupOptions: {
      input: Object.fromEntries(ENTRIES.map(([name, entry]) => [name, resolve(__dirname, entry)])),
      output: {
        entryFileNames: 'dashboards/[name]/[name]-[hash].js',
        chunkFileNames: (chunk) => {
          const owner = dashboardOf(chunk.facadeModuleId ?? chunk.moduleIds[chunk.moduleIds.length - 1]);
          return `dashboards/${ONLY || owner}/[name]-[hash].js`;
        },
        assetFileNames: (asset) => {
          const owner = dashboardOf(asset.originalFileNames?.[0] ?? asset.names?.[0]);
          const folder = owner === 'vendor' ? (asset.names?.[0] ?? '').split('.')[0] : owner;
          return `dashboards/${ONLY || (DASHBOARDS[folder] ? folder : owner)}/[name]-[hash][extname]`;
        },
        // Preact runtime shared by a dashboard's own chunks only; dashboards never import each other.
        manualChunks: undefined,
      },
    },
  },
});
