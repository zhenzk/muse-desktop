'use strict';

// Real-machine screenshots of the app — no login, no account, no 2FA.
// Only the welcome page (fresh state, signedIn=false) in each of the
// four themes, plus a best-effort quick-chat window shot. The
// quick-chat window loads muse.ai, so it needs network; if it does
// not render, that test fails honestly and the workflow runs it with
// continue-on-error instead of failing the whole run.
//
// The app under test is the installed executable passed in via
// MUSE_DESKTOP_EXE (the Windows setup exe installed by the workflow).
// The same file can be run on Linux against a local unpacked build to
// validate the test logic (xvfb-run), e.g.:
//   MUSE_DESKTOP_EXE="$PWD/dist/linux-unpacked/Muse Desktop (Unofficial)" \
//   SCREENSHOT_OUT_DIR=/tmp/muse-shots-local \
//   npx playwright test tests/windows-screenshots.spec.js

const { test, _electron: electron } = require('@playwright/test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const EXE = process.env.MUSE_DESKTOP_EXE;
const OUT_DIR = process.env.SCREENSHOT_OUT_DIR
  || path.join(__dirname, '..', 'windows-screenshots');
const THEMES = ['ink', 'midnight', 'sand', 'mist'];

test.setTimeout(180000);

test.beforeAll(() => {
  if (!EXE || !fs.existsSync(EXE)) {
    throw new Error(`MUSE_DESKTOP_EXE is not set or does not exist: ${EXE}`);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
});

function freshUserDataDir(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `muse-desktop-shot-${tag}-`));
}

async function launchFresh(extraArgs, tag) {
  const userDataDir = freshUserDataDir(tag);
  const app = await electron.launch({
    executablePath: EXE,
    args: [`--user-data-dir=${userDataDir}`, ...extraArgs],
    timeout: 60000,
  });
  return app;
}

for (const theme of THEMES) {
  test(`welcome page renders in ${theme} theme`, async () => {
    const app = await launchFresh([], theme);
    try {
      const window = await app.firstWindow({ timeout: 30000 });
      // Theme buttons are built by the welcome page once the preload
      // bridge answers getTheme(); wait for them before clicking.
      await window.waitForSelector('.theme-btn', { timeout: 20000 });
      await window.click(`.theme-btn[data-theme-id="${theme}"]`);
      await window.waitForTimeout(1000);
      const shot = path.join(OUT_DIR, `welcome-windows-${theme}.png`);
      await window.screenshot({ path: shot });
      if (!fs.existsSync(shot) || fs.statSync(shot).size < 10000) {
        throw new Error(`screenshot missing or suspiciously small: ${shot}`);
      }
      // eslint-disable-next-line no-console
      console.log(`saved ${shot} (${fs.statSync(shot).size} bytes)`);
    } finally {
      await app.close();
    }
  });
}

test('quick chat window renders (best effort, no login)', async () => {
  const app = await launchFresh(['--quick-chat'], 'quickchat');
  try {
    await app.firstWindow({ timeout: 30000 });
    // The quick-chat window loads muse.ai; the main window loads the
    // local welcome page (file://). Identify by URL, not title: once
    // the page loads, the window title becomes the document title and
    // no longer contains "快速聊天". Any non-file:// window is the
    // quick chat — if muse.ai fails to load, Playwright reports its
    // URL as chrome-error://chromewebdata/ instead of https://muse.ai,
    // and that still matches.
    let quick = null;
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      for (const w of app.windows()) {
        let url = '';
        try {
          url = w.url();
        } catch {
          // Window gone mid-check; ignore.
        }
        if (url && !url.startsWith('file://')) {
          quick = w;
          break;
        }
      }
      if (quick) break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (!quick) throw new Error('quick-chat window did not appear within 60s');
    // It loads muse.ai; give it time, then capture whatever rendered.
    await quick.waitForLoadState('load', { timeout: 60000 }).catch(() => {});
    await quick.waitForTimeout(2000);
    const shot = path.join(OUT_DIR, 'quick-chat-windows.png');
    await quick.screenshot({ path: shot });
    if (!fs.existsSync(shot) || fs.statSync(shot).size < 10000) {
      throw new Error(`screenshot missing or suspiciously small: ${shot}`);
    }
    // eslint-disable-next-line no-console
    console.log(`saved ${shot} (${fs.statSync(shot).size} bytes), url: ${quick.url()}, title: ${await quick.title()}`);
  } finally {
    await app.close();
  }
});
