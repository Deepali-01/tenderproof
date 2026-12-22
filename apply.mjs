// Copies this version into an existing Forge app folder and keeps that app's own ID.
import { cpSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const from = dirname(fileURLToPath(import.meta.url));
const to = resolve(process.argv[2] ?? join(homedir(), 'projects', 'tenderproof'));
const stop = (message) => { console.error(`\nSTOPPED: ${message}\n`); process.exit(1); };

if (from === to) stop('Run this from the unzipped folder, not from the app folder.');
const target = join(to, 'manifest.yml');
if (!existsSync(target)) stop(`No Forge app was found in ${to}`);
const id = readFileSync(target, 'utf8').match(/ari:cloud:ecosystem::app\/[0-9a-f-]{36}/)?.[0];
if (!id || id.includes('00000000-0000')) stop(`No app ID was found in ${target}`);

if (existsSync(join(to, 'src'))) {
  const backup = `${to}-old-src-${Date.now()}`;
  renameSync(join(to, 'src'), backup);
  console.log(`Old code kept in ${backup}`);
}
for (const name of ['src', 'tests', 'package.json', 'package-lock.json', 'tsconfig.json', 'tsconfig.test.json', 'vitest.config.ts', 'README.md', 'JUDGES.md', 'PRIVACY.md', 'LICENSE', '.gitignore']) {
  cpSync(join(from, name), join(to, name), { recursive: true });
}
const manifest = readFileSync(join(from, 'manifest.yml'), 'utf8').replace(/ari:cloud:ecosystem::app\/[0-9a-f-]{36}/, id);
writeFileSync(target, manifest);
console.log(`\nDONE. TenderProof was copied to ${to}\nApp ID kept: ${id}\n`);
