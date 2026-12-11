'use strict';

/**
 * Version single-source guard.
 *
 * package.json is the only place the app version is written down.
 * The main process reads it through app.getVersion() (Electron reads
 * package.json), and the welcome page gets it over IPC. This script
 * fails if a hardcoded version literal creeps back into src/, or if
 * a release tag disagrees with package.json — the v0.7.1 release
 * shipped with APP_VERSION still saying 0.7.0, which made the About
 * dialog and the update check report the wrong version.
 *
 * Run: npm run check-version   (CI runs it on every push and tag)
 */

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
let failures = 0;

function fail(msg) {
  failures++;
  console.error('FAIL:', msg);
}

// 1. No quoted semver literal in src/*.js may disagree with package.json.
//    (Historical mentions like "v0.6.0" in comments are unquoted and fine.)
const quotedSemver = /['"`]v?(\d+\.\d+\.\d+)['"`]/g;
for (const name of fs.readdirSync(path.join(root, 'src'))) {
  if (!name.endsWith('.js')) continue;
  const text = fs.readFileSync(path.join(root, 'src', name), 'utf8');
  let m;
  while ((m = quotedSemver.exec(text)) !== null) {
    if (m[1] !== version) {
      fail(`src/${name} hardcodes version '${m[1]}' but package.json says '${version}' — read the version from app.getVersion() / IPC instead`);
    } else {
      fail(`src/${name} hardcodes version '${m[1]}' — even when it matches today it will drift; read the version from app.getVersion() / IPC instead`);
    }
  }
}

// 2. The main process must take its version from Electron, and the
//    preload bridge must ask the main process rather than guess.
const main = fs.readFileSync(path.join(root, 'src', 'main.js'), 'utf8');
if (!main.includes('app.getVersion()')) {
  fail('src/main.js does not use app.getVersion()');
}
if (!main.includes("'get-version'")) {
  fail("src/main.js does not register the 'get-version' IPC handler");
}
const preload = fs.readFileSync(path.join(root, 'src', 'preload.js'), 'utf8');
if (!preload.includes("'get-version'")) {
  fail("src/preload.js does not request the version via the 'get-version' IPC channel");
}

// 3. The welcome page must not carry a baked-in version number; it
//    renders whatever the bridge reports.
const welcome = fs.readFileSync(path.join(root, 'src', 'welcome.html'), 'utf8');
const welcomeSemver = welcome.match(/\d+\.\d+\.\d+/);
if (welcomeSemver) {
  fail(`src/welcome.html contains a hardcoded version '${welcomeSemver[0]}' — render the bridge-reported version instead`);
}

// 4. On a release tag, the tag must equal the package version, or
//    electron-updater (which trusts package.json / latest.yml) and
//    the GitHub release would tell different stories.
const ref = process.env.GITHUB_REF || '';
const tagMatch = ref.match(/^refs\/tags\/v(\d+\.\d+\.\d+)$/);
if (tagMatch && tagMatch[1] !== version) {
  fail(`release tag v${tagMatch[1]} does not match package.json version '${version}'`);
}

if (failures > 0) {
  console.error(`check-version: ${failures} failure(s), package.json version is ${version}`);
  process.exit(1);
}
console.log(`check-version: OK — single source of truth is package.json (${version})`);
