/**
 * EnejiStats dashboards — production build.
 *
 * Builds every dashboard registered in vite.config.ts on its own, so each one
 * is a standalone bundle under static/dist/dashboards/<name>/ (own Preact
 * runtime, own chunks, own styles), then merges the per-dashboard manifests
 * into static/dist/.vite/manifest.json, which app/vite_assets.py reads.
 *
 *   npm run build                 build all dashboards
 *   npm run build -- club         build only the club dashboard (others are kept as they are)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, loadConfigFromFile } from 'vite';

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, 'static', 'dist');
const manifestDir = path.join(dist, '.vite');
const configFile = path.join(root, 'vite.config.ts');

delete process.env.ENEJI_DASHBOARD;
const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, configFile);
const all = Object.keys(loaded?.config?.build?.rollupOptions?.input ?? {});
if (!all.length) throw new Error('No dashboards are registered in vite.config.ts.');

const wanted = process.argv.slice(2);
const unknown = wanted.filter((name) => !all.includes(name));
if (unknown.length) throw new Error(`Unknown dashboard: ${unknown.join(', ')}. Registered: ${all.join(', ')}.`);
const targets = wanted.length ? wanted : all;

for (const name of targets) {
  fs.rmSync(path.join(dist, 'dashboards', name), { recursive: true, force: true });
  fs.rmSync(path.join(manifestDir, `manifest.${name}.json`), { force: true });
  process.env.ENEJI_DASHBOARD = name;
  await build({ configFile, root, mode: 'production', logLevel: 'warn' });
  console.log(`✓ ${name} dashboard built`);
}
delete process.env.ENEJI_DASHBOARD;

// Folders of dashboards that are no longer registered (and the old shared "vendor" folder) are removed.
const dashboardsDir = path.join(dist, 'dashboards');
for (const folder of fs.existsSync(dashboardsDir) ? fs.readdirSync(dashboardsDir) : []) {
  if (!all.includes(folder)) fs.rmSync(path.join(dashboardsDir, folder), { recursive: true, force: true });
}

const merged = {};
for (const name of all) {
  const part = path.join(manifestDir, `manifest.${name}.json`);
  if (!fs.existsSync(part)) {
    console.warn(`! ${name} has not been built yet — run "npm run build -- ${name}"`);
    continue;
  }
  const entries = JSON.parse(fs.readFileSync(part, 'utf8'));
  for (const [key, value] of Object.entries(entries)) {
    // Keys of shared-looking chunks (e.g. "_ModalDrawer-x.js") are prefixed so two dashboards can never collide.
    const scoped = (id) => (id.startsWith('frontend-src/') ? id : `${name}:${id}`);
    merged[scoped(key)] = {
      ...value,
      ...(value.imports ? { imports: value.imports.map(scoped) } : {}),
      ...(value.dynamicImports ? { dynamicImports: value.dynamicImports.map(scoped) } : {}),
    };
  }
}
fs.mkdirSync(manifestDir, { recursive: true });
fs.writeFileSync(path.join(manifestDir, 'manifest.json'), `${JSON.stringify(merged, null, 2)}\n`);
console.log(`✓ manifest written for: ${all.join(', ')}`);
