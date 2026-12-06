import { build } from 'esbuild';
import { cp, mkdir, rm, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const out = `${root}dist`;
await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true });
await Promise.all([
  build({ entryPoints: [`${root}src/content.js`], outfile: `${out}/content.js`, bundle: true, format: 'iife', platform: 'browser', target: 'chrome110' }),
  build({ entryPoints: [`${root}src/background.js`, `${root}src/popup.js`], outdir: out, bundle: true, format: 'esm', platform: 'browser', target: 'chrome110' }),
  ...['manifest.json', 'popup.html', 'popup.css', 'picker.css'].map(name => cp(`${root}${name}`, `${out}/${name}`)),
]);
const manifest = JSON.parse(await readFile(`${out}/manifest.json`, 'utf8'));
if (manifest.manifest_version !== 3 || JSON.stringify(manifest.permissions) !== '["storage","activeTab","scripting"]' || manifest.host_permissions?.length) throw new Error('Unexpected extension permissions');
console.log(`Built MV3 extension: ${out}\nSite access: ${manifest.content_scripts[0].matches.join(', ')}\nOther sites are accessed only when the user opens the extension.`);

// Ship only compiled extension files; no source tree, model, credentials or test data.
const publicDirectory = fileURLToPath(new URL('../../../public/', import.meta.url));
await mkdir(publicDirectory, { recursive: true });
const archive = `${publicDirectory}reading-extension.zip`;
await rm(archive, { force: true });
if (process.platform === 'win32') {
  execFileSync('tar.exe', ['-a', '-cf', archive, '-C', out, 'manifest.json', 'content.js', 'background.js', 'popup.js', 'popup.html', 'popup.css', 'picker.css']);
} else {
  execFileSync('zip', ['-q', '-r', archive, '.'], { cwd: out });
}
console.log('Generated local installation download: public/reading-extension.zip');
