# Muse Desktop (Unofficial)

[![CI](https://github.com/zhenzk/muse-desktop/actions/workflows/ci.yml/badge.svg)](https://github.com/zhenzk/muse-desktop/actions/workflows/ci.yml)
[![Build](https://github.com/zhenzk/muse-desktop/actions/workflows/build-windows.yml/badge.svg)](https://github.com/zhenzk/muse-desktop/actions/workflows/build-windows.yml)
[![Latest release](https://img.shields.io/github/v/release/zhenzk/muse-desktop)](https://github.com/zhenzk/muse-desktop/releases/latest)

> **Disclaimer: an unofficial open-source project, not affiliated with,
> endorsed by, or authorized by Meta.**
> Muse is Meta's personal AI assistant. This project is only a desktop
> shell that puts [muse.ai](https://muse.ai) in a local window. It does
> not reimplement Muse and does not represent Meta. The repository
> contains no Meta / Muse trademarks, icons, or brand assets; the app
> icon is drawn from scratch.

Chinese version: [README.md](README.md).

## What it is

A desktop client for Windows only: open it and you get
a large muse.ai window, with a system tray, dual side-by-side windows,
multi-account windows, per-window zoom, a quick-chat popup, keyboard
shortcuts, and four switchable themes. You sign in with your own Muse
account, inside the muse.ai page.

Windows only: v0.7.0 also shipped macOS and Linux builds, but they
are no longer maintained — Meta already ships an official Mac app.

## Sign-in

Sign-in happens inside the app: sign in to muse.ai with your Meta
account, including two-factor authentication (2FA), which is also
completed in-app. Sign-in briefly passes through Meta's login pages
(auth.meta.com and similar); those pages stay inside the app and are
not thrown out to the system browser. If sign-in gets stuck halfway,
quit the app, reopen it, and sign in again (a failed sign-in session
does not carry over to the next launch).

## Staying signed in

Sign in once and you do not have to sign in again and again:

- Your signed-in state is kept per account in the app's session
  partitions (cookies and similar). It is forced to disk on quit and
  after every muse.ai page load, not left only in memory.
- On the next launch, an account that is already signed in goes
  straight into muse.ai, skipping the welcome page; an account that
  has never signed in still starts on the welcome page.
- To get back to the welcome page: app menu "Help → Show welcome
  page", or "Show welcome page" in the tray menu.

One honest limit: **this cannot promise you will never have to sign
in again.** Meta may expire a session server-side (for example after
a long period of inactivity, a password change, or an account security
change). When that happens, muse.ai redirects to the login page again;
sign in once and it is remembered again. The app itself never asks
you for your password, and it never sees or stores your password.

## Features

- Main window (minimum 960×640). The first launch shows a local
  welcome page; click the button to enter muse.ai. An account that
  has already signed in goes straight into muse.ai on the next launch
  instead of the welcome page (see "Staying signed in"). Each
  window's position and size are remembered and restored on the next
  launch.
- Quick chat: `Ctrl+Alt+M` summons a 480×360 popup window (always on
  top, shares the default account's signed-in state, opens muse.ai
  directly) whenever you need it; press again or press `Esc` to hide
  it. Closing the popup does not quit the app. "Quick chat" is also
  in the tray menu.
- Dual windows: the default and work windows side by side. Toggle
  with "Open dual windows / Close dual windows" in the tray menu or
  `Ctrl+Shift+D`. If you quit with dual windows on, the next launch
  restores both windows automatically.
- Multi-account: "Switch account" in the tray menu lists your
  accounts; click one to open (or focus) its window. "Open a new
  account window" creates account 3, account 4, and so on. Each
  account uses its own session partition (`persist:profile-3` and
  similar), so several accounts can be signed in at the same time;
  the window title says which account it is.
- Per-window zoom: `Ctrl+0` / `Ctrl++` / `Ctrl+-` changes only the
  current window. Zoom is saved per account and survives restarts.
- System tray: show/hide the window, quick chat, reload, zoom, open
  developer tools, quit. Closing a window hides it to the tray.
  Single instance (launching again focuses the existing window).
- Settings (changeable from the tray menu and from "Settings" in the
  app menu, stored in `settings.json`): launch at login, hide to
  tray when closing a window (on by default; with it off, closing
  the last window quits the app), check for updates at startup
  (off by default, so it does not go online on its own).
- Voice input: voice input on the muse.ai page works. Microphone
  permission is granted only to muse.ai and Meta's sign-in pages and
  denied everywhere else; click the microphone icon on the page to
  talk. Note: real microphone recording can only be verified on a
  real Windows machine with a microphone — this machine has none.
- Files and downloads: drag a file straight into the muse.ai composer
  to send it to the conversation (handled by the page itself); dropping
  a file elsewhere in the window does not navigate the page away
  (file:// navigation stays blocked). Downloading a file from muse.ai
  opens a save dialog so you pick the location; cancelling cancels the
  download instead of silently saving to the default download folder.
- Native notifications: when the update check finds a new version,
  and when you pick "Send test notification" in the tray menu, a
  Windows native notification appears. Muse reply notifications
  come from the muse.ai page itself; the shell cannot see replies
  inside the page and does not send notifications for them.
- Themes: the welcome page and window background can switch themes
  (Ink / Midnight / Sand / Mist) from the "Theme" buttons on the
  welcome page, the app menu "View → Theme", or the tray menu
  "Theme". The choice is stored in `settings.json` and survives
  restarts. Themes only restyle this shell's own UI; they never touch
  the muse.ai page.
- Update check / one-click update: "Check for updates" in the tray
  menu or the Help menu first checks GitHub Releases through
  electron-updater. If a newer version is found, it asks whether to
  "Download and install" (download is the default), and after the
  download finishes it asks again whether to "Install now and restart".
  **Nothing is downloaded or installed silently — it never moves
  without asking**; you can also open the release page to download
  manually, or pick "Later". The startup update check is off by
  default and does not reach out on its own. If the one-click path is
  unavailable (no network, or the release has no update metadata), it
  falls back to the old way: a notification and an offer to open the
  download page, never an automatic download. If the `repository` field
  in `package.json` is still the `<your-account>` placeholder, the
  update check simply says "repository not configured" instead of
  erroring; you can also point it at a published repository with the
  environment variable `MUSE_DESKTOP_UPDATE_REPO=owner/repo` to test
  this path. The version number has a single source (`package.json`):
  the welcome-page footer, the About dialog and the update prompts
  all read it from there, and CI rejects any hardcoded version string
  (v0.7.1's UI mistakenly showed 0.7.0; fixed in v0.7.2).
- Context menu and Edit menu (v0.7.4): right-clicking in the page
  offers copy/paste/cut/select-all (plus undo/redo and spelling
  suggestions in text fields); links can be opened or copied, images
  can be saved as (through the save dialog), copied, or have their
  address copied. The app menu also has an Edit section. Electron
  ships no context menu of its own, so right-click previously did
  nothing at all.
- External links: links that are not muse.ai open in the system
  default browser, not inside the app.
- Shortcuts: `Ctrl+R` reload, `Ctrl+0` / `Ctrl++` / `Ctrl+-` zoom,
  `Ctrl+Shift+D` dual-window toggle, `Ctrl+Alt+M` quick chat,
  `Ctrl+Shift+I` developer tools.
- The menu bar is hidden by default on Windows (press `Alt` to show
  it).

## Proxy

On networks where muse.ai cannot be reached directly, the app's
windows can go through a proxy you already have. Entry point:
"Settings → Proxy" (app menu and tray menu). Four modes, shared by
all account windows and the quick-chat popup; switching reloads the
pages:

- **Direct** (default): no proxy, same as previous versions.
- **System proxy**: follow the Windows system proxy settings.
- **Custom proxy**: the local address of your own proxy client
  (http / https / socks5, port required), or a PAC script URL (PAC
  wins if both are set). Examples: mihomo's default mixed port
  `socks5://127.0.0.1:7890`; sing-box commonly
  `socks5://127.0.0.1:10808` (use your client's actual inbound
  port). Proxy URLs with a username/password are rejected:
  `settings.json` is plain text and this app does not store proxy
  credentials. Front an authenticated remote proxy with a local
  client instead, then enter the local address.
- **Xray sidecar (bring your own core and config)**: the app starts
  and stops an [Xray-core](https://github.com/XTLS/Xray-core) binary
  you provide (`xray run -c <your config>`) and routes the windows
  through the local socks inbound in your config. **This repository
  and the installer bundle no xray.exe and provide no nodes or
  subscriptions** — download the Windows build
  (`Xray-windows-64.zip`) from Xray's official releases, then point
  "Settings → Proxy → Xray paths and config" at your `xray.exe` and
  your own `config.json`; or place them in an `xray` folder under
  the app directory / userData (`xray/xray.exe` +
  `xray/config.json`) and the app finds them automatically. Your
  config file is authoritative and is never rewritten; it needs a
  local socks inbound, e.g.
  `{"tag":"socks-in","listen":"127.0.0.1","port":10808,"protocol":"socks","settings":{"udp":true}}`
  (the port comes from your config). Xray-core is MPL-2.0: using a
  copy you downloaded is fine; redistributing a modified Xray
  binary carries MPL-2.0 obligations (such as source availability),
  and this project's MIT license does not cover Xray itself.

"Test connection" makes one real request to muse.ai through the
current proxy setting and reports the result (the proxy Chromium
resolved, plus the HTTP status or the error).

**Fail-closed**: in custom / Xray mode, if the proxy is unavailable
(no address set, xray failed to start, process exited), connections
are blocked with an explanatory dialog — never silently direct.

**Risk and disclaimer**: this app only routes its windows to the
proxy endpoint you specify. It provides no nodes, guarantees no
connectivity, and **does not guarantee account safety**. Using a
proxy (especially shared nodes, datacenter IPs, or frequently
changing exit IPs / regions) may trigger Meta's account risk
controls and can lead to restrictions or bans; that risk is yours.
Prefer your own stable, dedicated exit and do not hop regions.
Scraped free shared proxy IPs (mostly transparent proxies of
uncontrolled origin and safety) are exactly the highest-risk option
for both bans and security; this project does not integrate or
recommend them.
Follow local laws and Meta's terms; this feature is for accessing
your own account lawfully.

## Command-line flags for development

```powershell
npm start -- --dual              # start directly in dual-window mode
npm start -- --profile=work      # open only the "work" account window
npm start -- --profile=account 3 # open only the named account window
npm start -- --quick-chat        # also open the quick-chat popup at startup
npm start -- --check-update      # run one update check at startup and log it
npm start -- --test-notification # send a test notification at startup
npm start -- --open-url=https://example.com  # dev/debug: open a URL in the default main window
npm start -- --screenshot=docs/screenshots/welcome-ink.png  # dev/debug: capture the default window (welcome page) to a PNG, then quit
```

`--profile` matches an account by id or display name (`default` /
`work` / `account 3`); if it does not match, the default window
opens. In dual-window mode the two windows use a smaller minimum
size (480×600) so they can sit side by side on narrower screens.
`--open-url` navigates from inside the page (`location.href`), so it
goes through the will-navigate guard — the same path as the
client-side navigation after 2FA to auth.meta.com; calling loadURL
directly from the main process does not trigger that guard and would
not test it.

## Install

| Platform | Download |
| --- | --- |
| Windows 10/11 x64 | [Installer MuseDesktop-0.7.4-setup-x64.exe](https://github.com/zhenzk/muse-desktop/releases/download/v0.7.4/MuseDesktop-0.7.4-setup-x64.exe) · [Portable MuseDesktop-0.7.4-portable-x64.exe](https://github.com/zhenzk/muse-desktop/releases/download/v0.7.4/MuseDesktop-0.7.4-portable-x64.exe) |

- v0.7.0 also shipped macOS and Linux builds (see the
  [v0.7.0 release](https://github.com/zhenzk/muse-desktop/releases/tag/v0.7.0));
  they are no longer maintained: Meta already ships an official Mac
  app, and this project is Windows only.
- Or build it yourself from source (below); no prebuilt binaries are
  committed to the repository.

## Screenshots

The welcome page (default "Ink" theme):

![Welcome page (Ink theme)](docs/screenshots/welcome-ink.png)

All four themes (switch from the "Theme" buttons on the welcome page,
or from the menu):

| Theme | Look |
| --- | --- |
| Ink (default) | ![Welcome page (Ink theme)](docs/screenshots/welcome-ink.png) |
| Midnight | ![Welcome page (Midnight theme)](docs/screenshots/welcome-midnight.png) |
| Sand | ![Welcome page (Sand theme)](docs/screenshots/welcome-sand.png) |
| Mist | ![Welcome page (Mist theme)](docs/screenshots/welcome-mist.png) |

These are real captures of this app's welcome page on Linux (taken
with the `--screenshot` flag), not mockups. The conversation UI after
entering muse.ai is provided by muse.ai itself; themes do not change
it.

Renders on real Windows (not signed in: the v0.7.4 installer was
silently installed on a windows-latest runner, then the installed app
was driven with Playwright to take these):

| Theme | Look on Windows |
| --- | --- |
| Ink (default) | ![Welcome page (Ink theme, Windows)](docs/screenshots/welcome-windows-ink.png) |
| Midnight | ![Welcome page (Midnight theme, Windows)](docs/screenshots/welcome-windows-midnight.png) |
| Sand | ![Welcome page (Sand theme, Windows)](docs/screenshots/welcome-windows-sand.png) |
| Mist | ![Welcome page (Mist theme, Windows)](docs/screenshots/welcome-windows-mist.png) |

Quick-chat window (not signed in, muse.ai sign-in page actually loaded):

![Quick-chat window (Windows, not signed in)](docs/screenshots/quick-chat-windows.png)

## Real-Windows verification

Stay-signed-in, voice input, downloads, tray behavior, themes and
the one-click auto-update flow can only be verified on a real
Windows machine. A single-pass checklist (about 10 minutes, in
Chinese, with a report template) lives at
[docs/WINDOWS_VERIFICATION.md](docs/WINDOWS_VERIFICATION.md).
Please report results on the matching issues:
[#1](https://github.com/zhenzk/muse-desktop/issues/1) ·
[#2](https://github.com/zhenzk/muse-desktop/issues/2) ·
[#3](https://github.com/zhenzk/muse-desktop/issues/3) ·
[#4](https://github.com/zhenzk/muse-desktop/issues/4).

## Build from source

Requires Node.js 24 LTS.

```powershell
git clone https://github.com/zhenzk/muse-desktop.git
cd muse-desktop
npm ci
npm run dist:win     # Windows: NSIS installer + portable
```

Build output is in `dist/`:

- `MuseDesktop-0.7.4-setup-x64.exe`: Windows NSIS installer
- `MuseDesktop-0.7.4-portable-x64.exe`: Windows portable build

To see only the unpacked directory (no installer):

```powershell
npm run pack:win-dir
```

> Note: building the NSIS installer with `npm run dist:win` on Linux
> needs `wine` (electron-builder runs makensis under wine). Without
> wine the NSIS step fails, but `pack:win-dir` (the unpacked
> directory) is unaffected. Official builds are made by the GitHub
> Actions workflow described below (windows-latest).

Run in development (needs a display):

```powershell
npm start
```

## How the installers are produced

This repository commits no prebuilt binaries. Builds are done by
GitHub Actions: `.github/workflows/build-windows.yml` runs
`npm run dist:win` on windows-latest and uploads the installer,
the portable build, and the update metadata (`latest.yml`) as
artifacts. Tagging `v*` or manually triggering the workflow on the
Actions page starts a build.

## Privacy

- No telemetry, no statistics, no account collection.
- Sign-in happens inside the muse.ai page; the app never touches
  your account or password.
- Chat content stays only in muse.ai sessions and the browser
  partitions. Locally the app only stores `profiles.json` (account
  id / display name / session partition, window position and size,
  per-account zoom, dual-window switch, signed-in flag) and
  `settings.json` (launch at login, hide to tray, check for updates
  at startup, theme, proxy mode and address — never proxy
  credentials; credentialed proxy URLs are rejected). No account or
  chat content is stored.

## Tech

Electron + plain JavaScript, no TypeScript build step.
`nodeIntegration` is off and `contextIsolation` is on; the preload
bridge (version, "open muse.ai", themes) is exposed only to the
local welcome page — remote pages such as muse.ai never see it, and
the main process re-checks the IPC sender. Windows may only load
muse.ai, Meta sign-in pages and the bundled welcome page (exact
path match; other local files are blocked), and only http/https
links are handed to the system browser. The URL policy lives in
`src/url-policy.js` with unit tests (`npm test`).

## License

MIT, see [LICENSE](LICENSE).

## References

Similar independent open-source projects (all desktop shells for
muse.ai, no affiliation with this project): SeanShaffer88/MuseDesktop,
xusofty-cyber/muse-ai-Desktop, Kongbai333/muse-desktop.
