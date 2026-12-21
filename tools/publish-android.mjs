#!/usr/bin/env node
/**
 * Build a signed Boilpaint APK and publish it as a GitHub Release, so the app shows "Boilpaint x.y.z is ready".
 *
 *   npm run publish:android -- --notes "Smoother brushes"          bump the version, build, release
 *   npm run publish:android -- --no-bump --notes "..."             release the current version as is
 *   npm run publish:android -- --dry-run --notes "..."             build into dist-android/ only (never bumps)
 *
 * The app reads https://github.com/boilpaint/boilpaint.github.io/releases/latest/download/version.json
 * ({versionCode, versionName, notes, apk, sha256}) and the APK next to it.
 * Needs the release key in ~/.boilpaint/ (signing.properties + boilpaint.jks) and `gh` signed in.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ANDROID = join(ROOT, 'android');
const VERSION = join(ANDROID, 'version.properties');
const OUT = join(ROOT, 'dist-android');
const REPO = 'boilpaint/boilpaint.github.io';
const BASE = `https://github.com/${REPO}/releases/latest/download/`;
const JAVA_HOME = process.env.BOILPAINT_JAVA_HOME || 'C:/Program Files/Android/openjdk/jdk-21.0.8';
const SIGNING = join(homedir(), '.boilpaint', 'signing.properties');
const WIN = process.platform === 'win32';

const die = (msg) => { console.error(msg); process.exit(1); };

function args(argv) {
  const a = { notes: null, bump: true, dry: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--notes') a.notes = argv[++i] ?? '';
    else if (argv[i] === '--no-bump') a.bump = false;
    else if (argv[i] === '--dry-run') a.dry = true;
    else die(`Unknown option ${argv[i]}`);
  }
  if (a.notes === null || !a.notes.trim()) die('Say what changed: --notes "…" (it shows in the update notification).');
  if (a.dry) a.bump = false;
  return a;
}

function readVersion() {
  const p = Object.fromEntries(readFileSync(VERSION, 'utf8').split(/\r?\n/).filter((l) => l.includes('=')).map((l) => l.split('=').map((s) => s.trim())));
  return { code: Number(p.versionCode), name: p.versionName };
}
const writeVersion = (v) => writeFileSync(VERSION, `versionCode=${v.code}\nversionName=${v.name}\n`);
const bumped = (v) => {
  const parts = v.name.split('.').map(Number);
  parts[parts.length - 1]++;
  return { code: v.code + 1, name: parts.join('.') };
};

/** Run a command, streaming its output; stop on failure. Windows needs a shell for npm and gradlew.bat. */
function run(cmd, argv, opts = {}) {
  const r = spawnSync(cmd, argv, { stdio: 'inherit', shell: WIN && opts.shell !== false, ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${argv.join(' ')} failed (${r.status ?? r.error})`);
}

/** The newest build-tools' apksigner, to prove the APK carries the Boilpaint key and not the debug one. */
function checkSigned(apk) {
  const sdk = (readFileSync(join(ANDROID, 'local.properties'), 'utf8').match(/sdk\.dir=(.*)/)?.[1] ?? '').replace(/\\:/g, ':').replace(/\\\\/g, '/').trim();
  const bt = join(sdk, 'build-tools');
  const ver = readdirSync(bt).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
  const signer = join(bt, ver, WIN ? 'apksigner.bat' : 'apksigner');
  const r = spawnSync(signer, ['verify', '--print-certs', apk], { encoding: 'utf8', shell: WIN, env: { ...process.env, JAVA_HOME } });
  if (r.status !== 0) throw new Error('apksigner: ' + (r.stderr || r.stdout));
  if (!/CN=Boilpaint/.test(r.stdout)) throw new Error('The APK is not signed with the Boilpaint key:\n' + r.stdout);
}

async function main() {
  const a = args(process.argv.slice(2));
  if (!existsSync(SIGNING)) die(`No release key: ${SIGNING} is missing. Restore ~/.boilpaint from your backup (never make a new key: updates would stop installing).`);

  const before = readVersion();
  const v = a.bump ? bumped(before) : before;
  if (a.bump) writeVersion(v);
  console.log(`Boilpaint ${v.name} (versionCode ${v.code})${a.dry ? ' — dry run' : ''}`);

  let info, apkPath;
  try {
    run('npm', ['run', 'build:android'], { cwd: ROOT });
    run(join(ANDROID, WIN ? 'gradlew.bat' : 'gradlew'), ['assembleRelease', '-q', '--console=plain'], { cwd: ANDROID, env: { ...process.env, JAVA_HOME } });
    const built = join(ANDROID, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
    checkSigned(built);
    mkdirSync(OUT, { recursive: true });
    const apk = `boilpaint-${v.name}.apk`;
    apkPath = join(OUT, apk);
    copyFileSync(built, apkPath);
    const data = readFileSync(apkPath);
    info = { versionCode: v.code, versionName: v.name, notes: a.notes.trim(), apk, sha256: createHash('sha256').update(data).digest('hex') };
    writeFileSync(join(OUT, 'version.json'), JSON.stringify(info, null, 2) + '\n');
    console.log(`built ${apk} (${Math.round(data.length / 1024)} KB), sha256 ${info.sha256}`);
  } catch (e) {
    if (a.bump) writeVersion(before); // nothing was published, so the number isn't used up
    die(String(e.message ?? e));
  }

  if (a.dry) { console.log('dry run: nothing released'); return; }

  const notesFile = join(OUT, 'notes.txt');
  writeFileSync(notesFile, info.notes + '\n');
  run('gh', ['release', 'create', `v${v.name}`, apkPath, join(OUT, 'version.json'), '--repo', REPO,
    '--title', `Boilpaint ${v.name}`, '--notes-file', notesFile, '--latest'], { shell: false });

  // Read it back the way the app will (GitHub can take a moment to serve the new latest).
  for (let i = 0; i < 10; i++) {
    try {
      const live = await (await fetch(`${BASE}version.json?t=${Date.now()}`, { cache: 'no-store' })).json();
      if (live.versionCode === info.versionCode && live.sha256 === info.sha256) {
        console.log(`published: the app will offer Boilpaint ${live.versionName}`);
        return;
      }
    } catch { /* not there yet */ }
    await new Promise((r) => setTimeout(r, 3000));
  }
  die('Released, but releases/latest/download/version.json does not show it yet. Check the release on GitHub.');
}

main().catch((e) => die(String(e?.stack ?? e)));
