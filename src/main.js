'use strict';

/**
 * Muse Desktop (Unofficial)
 * An open-source Electron shell that loads https://muse.ai in a desktop
 * window. It does NOT reimplement Muse, and it is not made by, endorsed
 * by, or affiliated with Meta.
 *
 * Privacy: no telemetry. Sign-in happens on the muse.ai page itself;
 * the app never sees or stores your Muse credentials. Locally it only
 * stores profiles (id, label, session partition, a signedIn flag),
 * window bounds, per-profile zoom and the dual-mode flag in
 * profiles.json, plus settings (openAtLogin, closeToTray,
 * checkUpdateOnStartup, theme, proxy) in settings.json under the
 * app's userData directory. Proxy settings never contain
 * credentials (see src/proxy.js).
 */

const { app, BrowserWindow, Tray, Menu, nativeImage, shell, ipcMain, dialog, screen, globalShortcut, Notification, clipboard, session, net } = require('electron');
const path = require('path');
const fs = require('fs');
const nodeNet = require('net');
const { spawn } = require('child_process');
const { DEFAULT_THEME_ID, isThemeId, resolveTheme, themeList } = require('./themes');
const urlPolicy = require('./url-policy');
const proxyLib = require('./proxy');
const { buildContextMenuItems } = require('./context-menu');

// electron-updater is optional at runtime: if it fails to load, the
// update check falls back to the GitHub API path (open release page,
// never downloads).
let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch (err) {
  log('electron-updater unavailable:', err.message);
}

const APP_ID = 'unofficial.muse.desktop';
// Single source of truth: package.json. Electron reads the version
// from there, and everything user-visible (About dialog, update
// dialogs, the welcome-page footer via IPC) uses this value. Never
// hardcode a version string here — v0.7.1 shipped with this constant
// still saying 0.7.0, so the update check compared against the
// wrong version. scripts/check-version.js guards against a relapse.
const APP_VERSION = app.getVersion();
const MUSE_URL = 'https://muse.ai';
const WELCOME_FILE = path.join(__dirname, 'welcome.html');
const ICON_PNG = path.join(__dirname, '..', 'assets', 'icon.png');
const PROFILES_FILE = path.join(app.getPath('userData'), 'profiles.json');
const SETTINGS_FILE = path.join(app.getPath('userData'), 'settings.json');
const LEGACY_STATE_FILE = path.join(app.getPath('userData'), 'window-state.json');

const BUILTIN_PROFILES = [
  { id: 'default', label: '默认', partition: undefined },
  { id: 'work', label: '工作', partition: 'persist:work' },
];

const MIN_SINGLE = { width: 960, height: 640 };
const MIN_DUAL = { width: 480, height: 600 };
const QUICK_CHAT = { width: 480, height: 360, minWidth: 420, minHeight: 300 };

app.setAppUserModelId(APP_ID);

let tray = null;
let quitting = false;
let mainWin = null;
let quickWin = null;
let tiling = false;
const windows = new Map(); // profile id -> BrowserWindow
const boundsTimers = new Map(); // profile id -> timeout

function log(...args) {
  console.log('[main]', ...args);
}

// Surface main-process failures in the log instead of dying silently.
process.on('uncaughtException', (err) => log('uncaughtException:', (err && err.stack) || err));
process.on('unhandledRejection', (reason) => log('unhandledRejection:', (reason && reason.stack) || reason));

// ---------------------------------------------------------------- settings

function defaultSettings() {
  return {
    openAtLogin: false,
    closeToTray: true,
    checkUpdateOnStartup: false,
    theme: DEFAULT_THEME_ID,
    proxy: proxyLib.defaultProxySettings(),
  };
}

function loadSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    const merged = { ...defaultSettings(), ...(raw || {}) };
    if (!isThemeId(merged.theme)) merged.theme = DEFAULT_THEME_ID;
    // Old settings.json files have no proxy section; normalize
    // fills defaults (direct) and validates hand-edited values.
    merged.proxy = proxyLib.normalizeProxySettings(merged.proxy);
    return merged;
  } catch {
    return defaultSettings();
  }
}

const settings = loadSettings();

function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
  } catch (err) {
    log('save settings failed:', err.message);
  }
}

// ---------------------------------------------------------------- themes (v0.7.0)
//
// Themes restyle only this shell's own UI: the welcome page (via the
// preload bridge) and the window background color set at creation.
// The muse.ai page itself is never touched — its look is Meta's.
// The choice lives in settings.json and survives restarts.
function currentTheme() {
  return resolveTheme(settings.theme);
}

function themePayload() {
  const t = currentTheme();
  return {
    id: t.id,
    label: t.label,
    vars: t.vars,
    list: themeList().map((x) => ({ id: x.id, label: x.label, accent: x.vars['--accent'] })),
  };
}

function applyThemeToWindows() {
  const bg = currentTheme().windowBg;
  for (const win of windows.values()) {
    try {
      if (win && !win.isDestroyed()) win.setBackgroundColor(bg);
    } catch (err) {
      log('set window background failed:', err.message);
    }
  }
  try {
    if (quickWin && !quickWin.isDestroyed()) quickWin.setBackgroundColor(bg);
  } catch (err) {
    log('set quick chat background failed:', err.message);
  }
}

function setTheme(id) {
  if (!isThemeId(id)) {
    log('setTheme: unknown theme id:', id);
    return currentTheme();
  }
  settings.theme = id;
  saveSettings();
  applyThemeToWindows();
  const payload = themePayload();
  for (const win of windows.values()) {
    try {
      if (win && !win.isDestroyed()) win.webContents.send('theme-changed', payload);
    } catch {
      // Window gone mid-broadcast; ignore.
    }
  }
  log('theme set to:', id);
  refreshMenus();
  return payload;
}

// On Windows this registers the app for login; on Linux/macOS the call
// is a no-op or may be unsupported — it is wrapped so a failure here
// never blocks startup.
function applyLoginItem() {
  try {
    app.setLoginItemSettings({ openAtLogin: !!settings.openAtLogin });
    let applied = null;
    try {
      applied = app.getLoginItemSettings().openAtLogin;
    } catch {
      // getLoginItemSettings may be unavailable on some platforms.
    }
    log('login item: requested', settings.openAtLogin, '-> applied', applied, process.platform === 'win32' ? '' : '(non-Windows: startup registration is a no-op here)');
  } catch (err) {
    log('setLoginItemSettings failed:', err.message);
  }
}

// ---------------------------------------------------------------- proxy (feat/proxy-support)
//
// Four modes (src/proxy.js has the pure logic + rationale):
// direct / system / custom (user's own local proxy address or PAC)
// / xray (user-supplied Xray-core binary + config run as a sidecar).
// No nodes, no subscriptions, no bundled binary. Fail-closed: when
// a configured proxy is unavailable, sessions get a blocking proxy
// instead of silently going direct.

const allSessions = new Set(); // every session that must follow the proxy setting
let proxyDialogWin = null;
let proxyDialogKind = 'custom';

const xrayState = {
  proc: null,
  port: null,
  exePath: '',
  configPath: '',
  logTail: [],
  lastError: '',
  stopping: false,
};

function xrayRuntime() {
  return { xrayRunning: !!(xrayState.proc && !xrayState.proc.killed), xrayPort: xrayState.port };
}

async function applyProxyToSession(ses, label) {
  if (!ses || typeof ses.setProxy !== 'function') return;
  const { config, description, error } = proxyLib.buildSessionProxyConfig(settings.proxy, xrayRuntime());
  try {
    await ses.setProxy(config);
    log('proxy applied to session', label + ':', description);
    if (error) log('proxy warning:', error);
  } catch (err) {
    log('proxy apply failed for session', label + ':', err.message);
  }
}

async function applyProxyToAllSessions(reload) {
  for (const ses of allSessions) await applyProxyToSession(ses, '(all)');
  if (reload) {
    for (const win of windows.values()) {
      if (win && !win.isDestroyed()) win.webContents.reload();
    }
    if (quickWin && !quickWin.isDestroyed()) quickWin.webContents.reload();
  }
}

// Pre-apply the proxy to every profile session before the first
// window loads, so the first navigation already uses it (setProxy
// is async; configuring after loadURL would race the first load).
async function preApplyProxyToProfileSessions() {
  for (const p of state.profiles) {
    try {
      const ses = p.partition ? session.fromPartition(p.partition) : session.defaultSession;
      allSessions.add(ses);
    } catch (err) {
      log('proxy: could not get session for profile', p.id + ':', err.message);
    }
  }
  await applyProxyToAllSessions(false);
}

function resolveXrayFile(kind, configured) {
  if (configured) return fs.existsSync(configured) ? configured : null;
  const bases = [app.getPath('userData'), path.dirname(process.execPath), path.join(__dirname, '..')];
  for (const base of bases) {
    for (const rel of proxyLib.xrayCandidateRelPaths(kind, process.platform)) {
      const candidate = path.join(base, ...rel);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function tcpConnectable(port, timeoutMs) {
  return new Promise((resolve) => {
    const sock = nodeNet.connect({ host: '127.0.0.1', port });
    const done = (ok) => { try { sock.destroy(); } catch { /* ignore */ } resolve(ok); };
    sock.setTimeout(timeoutMs, () => done(false));
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
  });
}

async function waitForXrayPort(port, proc, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) return false;
    if (await tcpConnectable(port, 500)) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

// Start the Xray sidecar. Returns { ok, error? }. The user's config
// file is authoritative for the local SOCKS port and is never
// rewritten (it contains their server credentials; copying it to a
// temp file to inject an inbound would spread those around).
async function startXray() {
  if (xrayState.proc && !xrayState.proc.killed) {
    return { ok: true, alreadyRunning: true, port: xrayState.port };
  }
  const exePath = resolveXrayFile('exe', settings.proxy.xrayExePath);
  if (!exePath) {
    const error = settings.proxy.xrayExePath
      ? `找不到 xray 可执行文件：${settings.proxy.xrayExePath}`
      : '找不到 xray 可执行文件：请在「设置 → 代理 → 设置 Xray 路径与配置」里指定，或把 xray.exe 放到应用目录/userData 的 xray 文件夹下（本应用不内置该二进制，获取方式见 README）';
    xrayState.lastError = error;
    log('xray start failed:', error);
    return { ok: false, error };
  }
  const configPath = resolveXrayFile('config', settings.proxy.xrayConfigPath);
  if (!configPath) {
    const error = settings.proxy.xrayConfigPath
      ? `找不到 Xray 配置文件：${settings.proxy.xrayConfigPath}`
      : '找不到 Xray 配置文件：请指定你自己的 config.json 路径，或放到应用目录/userData 的 xray 文件夹下';
    xrayState.lastError = error;
    log('xray start failed:', error);
    return { ok: false, error };
  }
  let port = null;
  try {
    const configObj = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    port = proxyLib.extractXraySocksPort(configObj);
  } catch (err) {
    const error = `Xray 配置文件不是合法 JSON：${err.message}`;
    xrayState.lastError = error;
    log('xray start failed:', error);
    return { ok: false, error };
  }
  if (!port) {
    const error = 'Xray 配置里没有本地 socks 入站。请在 config.json 的 inbounds 里加一个，例如 {"tag":"socks-in","listen":"127.0.0.1","port":10808,"protocol":"socks","settings":{"udp":true}}（端口以你的配置为准）';
    xrayState.lastError = error;
    log('xray start failed:', error);
    return { ok: false, error };
  }
  if (await tcpConnectable(port, 500)) {
    const error = `本地端口 ${port} 已被占用（可能已有代理客户端在跑）。请关掉占用它的程序，或改 config.json 里的 socks 入站端口`;
    xrayState.lastError = error;
    log('xray start failed:', error);
    return { ok: false, error };
  }

  xrayState.logTail = [];
  xrayState.stopping = false;
  let proc;
  try {
    proc = spawn(exePath, ['run', '-c', configPath], {
      cwd: path.dirname(exePath),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    const error = `启动 xray 失败：${err.message}`;
    xrayState.lastError = error;
    log('xray start failed:', error);
    return { ok: false, error };
  }
  xrayState.proc = proc;
  xrayState.port = port;
  xrayState.exePath = exePath;
  xrayState.configPath = configPath;
  const capture = (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (!line.trim()) continue;
      xrayState.logTail.push(line.trim());
      if (xrayState.logTail.length > 50) xrayState.logTail.shift();
    }
  };
  proc.stdout.on('data', capture);
  proc.stderr.on('data', capture);
  proc.on('error', (err) => {
    log('xray process error:', err.message);
    xrayState.lastError = err.message;
  });
  proc.on('exit', (code, signal) => {
    log('xray exited, code:', code, 'signal:', signal, 'intentional:', xrayState.stopping);
    const wasRunning = xrayState.proc === proc;
    if (wasRunning) {
      xrayState.proc = null;
      xrayState.port = null;
    }
    if (!xrayState.stopping && !quitting && settings.proxy.mode === 'xray') {
      // Fail closed: re-apply so sessions get the blocking proxy,
      // never a silent direct connection.
      applyProxyToAllSessions(false).catch((err) => log('proxy re-apply after xray exit failed:', err.message));
      dialog.showMessageBox({
        type: 'warning',
        title: 'Xray 已退出',
        message: 'Xray sidecar 意外退出，连接已被阻断（不会改走直连）。',
        detail: xrayState.logTail.slice(-5).join('\n') || `退出码 ${code}`,
        buttons: ['知道了'],
      }).catch(() => { /* dialog unavailable */ });
    }
    refreshMenus();
  });

  const ready = await waitForXrayPort(port, proc, 8000);
  if (!ready) {
    const tail = xrayState.logTail.slice(-5).join('\n');
    const error = proc.exitCode !== null
      ? `xray 启动后立即退出（退出码 ${proc.exitCode}）${tail ? '：\n' + tail : ''}`
      : `xray 已启动但本地端口 ${port} 在 8 秒内没有监听${tail ? '：\n' + tail : ''}`;
    xrayState.lastError = error;
    log('xray start failed:', error);
    stopXray();
    return { ok: false, error };
  }
  xrayState.lastError = '';
  if (settings.proxy.xrayLocalPort !== port) {
    log('xray local port from config:', port, '(settings had', settings.proxy.xrayLocalPort + ', config wins)');
    settings.proxy.xrayLocalPort = port;
    saveSettings();
  }
  log('xray running, pid:', proc.pid, 'socks: 127.0.0.1:' + port, 'exe:', exePath, 'config:', configPath);
  refreshMenus();
  return { ok: true, port };
}

function stopXray() {
  const proc = xrayState.proc;
  if (!proc) return;
  xrayState.stopping = true;
  xrayState.proc = null;
  xrayState.port = null;
  try {
    proc.kill();
    log('xray stop requested, pid:', proc.pid);
  } catch (err) {
    log('xray kill failed:', err.message);
  }
  refreshMenus();
}

async function setProxyMode(mode) {
  if (!proxyLib.isProxyMode(mode)) return;
  if (mode === 'custom' && !settings.proxy.customUrl && !settings.proxy.pacUrl) {
    openProxyDialog('custom');
    return;
  }
  if (mode === 'xray') {
    const r = await startXray();
    if (!r.ok) {
      const { response } = await dialog.showMessageBox({
        type: 'warning',
        title: 'Xray 启动失败',
        message: 'Xray sidecar 没能启动，代理模式未切换。',
        detail: r.error,
        buttons: ['打开 Xray 设置', '取消'],
        defaultId: 0,
        cancelId: 1,
      });
      if (response === 0) openProxyDialog('xray');
      refreshMenus();
      return;
    }
  } else if (settings.proxy.mode === 'xray') {
    stopXray();
  }
  settings.proxy.mode = mode;
  saveSettings();
  log('proxy mode set to:', mode, '-', proxyLib.describeProxy(settings.proxy, xrayRuntime()));
  await applyProxyToAllSessions(true);
  refreshMenus();
}

function openProxyDialog(kind) {
  proxyDialogKind = kind;
  if (proxyDialogWin && !proxyDialogWin.isDestroyed()) {
    proxyDialogWin.focus();
    return;
  }
  const win = new BrowserWindow({
    width: 560,
    height: kind === 'xray' ? 430 : 400,
    resizable: false,
    minimizable: false,
    maximizable: false,
    autoHideMenuBar: true,
    backgroundColor: currentTheme().windowBg,
    title: kind === 'xray' ? 'Xray sidecar 设置' : '自定义代理',
    parent: getActiveWindow() || undefined,
    modal: !!getActiveWindow(),
    webPreferences: {
      preload: path.join(__dirname, 'proxy-preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  proxyDialogWin = win;
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'proxy-dialog.html'));
  win.on('closed', () => { if (proxyDialogWin === win) proxyDialogWin = null; });
}

function isProxyDialogSender(event) {
  return !!(proxyDialogWin && !proxyDialogWin.isDestroyed() && event.sender === proxyDialogWin.webContents);
}

async function handleProxyDialogSubmit(values) {
  const v = values || {};
  if (proxyDialogKind === 'custom') {
    const customUrl = String(v.customUrl || '').trim();
    const pacUrl = String(v.pacUrl || '').trim();
    if (!customUrl && !pacUrl) return { ok: false, error: '请填代理地址或 PAC 地址（至少一个）' };
    let normalizedCustom = '';
    let normalizedPac = '';
    if (customUrl) {
      const p = proxyLib.parseProxyUrl(customUrl);
      if (!p.ok) return { ok: false, error: p.error };
      normalizedCustom = p.url;
    }
    if (pacUrl) {
      const p = proxyLib.parsePacUrl(pacUrl);
      if (!p.ok) return { ok: false, error: p.error };
      normalizedPac = p.url;
    }
    settings.proxy.customUrl = normalizedCustom;
    settings.proxy.pacUrl = normalizedPac;
    if (settings.proxy.mode === 'xray') stopXray();
    settings.proxy.mode = 'custom';
    saveSettings();
    log('proxy custom saved:', proxyLib.describeProxy(settings.proxy, xrayRuntime()));
    if (proxyDialogWin && !proxyDialogWin.isDestroyed()) proxyDialogWin.close();
    await applyProxyToAllSessions(true);
    refreshMenus();
    return { ok: true };
  }
  // xray kind: save paths, then actually start it before closing,
  // so a bad path/config is reported in the dialog, not after.
  settings.proxy.xrayExePath = String(v.xrayExePath || '').trim();
  settings.proxy.xrayConfigPath = String(v.xrayConfigPath || '').trim();
  saveSettings();
  stopXray();
  const r = await startXray();
  if (!r.ok) return { ok: false, error: r.error };
  settings.proxy.mode = 'xray';
  saveSettings();
  log('proxy xray saved and running on port', r.port);
  if (proxyDialogWin && !proxyDialogWin.isDestroyed()) proxyDialogWin.close();
  await applyProxyToAllSessions(true);
  refreshMenus();
  return { ok: true };
}

// One real request to muse.ai through the currently configured
// proxy, on a throwaway session so cookies/state are untouched.
async function testProxyConnection() {
  const description = proxyLib.describeProxy(settings.proxy, xrayRuntime());
  log('proxy test started:', description);
  const testSession = session.fromPartition('persist:proxy-test');
  await applyProxyToSession(testSession, 'proxy-test');
  let resolved = '';
  try {
    resolved = await testSession.resolveProxy(MUSE_URL);
  } catch (err) {
    resolved = `(resolveProxy 失败：${err.message})`;
  }
  const result = await new Promise((resolve) => {
    let settled = false;
    const done = (r) => { if (!settled) { settled = true; resolve(r); } };
    let req;
    try {
      req = net.request({ method: 'GET', url: MUSE_URL, session: testSession, useSessionCookies: false });
    } catch (err) {
      done({ ok: false, error: err.message });
      return;
    }
    const timer = setTimeout(() => {
      try { req.abort(); } catch { /* ignore */ }
      done({ ok: false, error: '15 秒超时' });
    }, 15000);
    req.on('response', (res) => {
      clearTimeout(timer);
      res.on('data', () => { /* drain */ });
      done({ ok: true, status: res.statusCode });
      try { req.abort(); } catch { /* headers are enough */ }
    });
    req.on('error', (err) => {
      clearTimeout(timer);
      done({ ok: false, error: err.message });
    });
    req.end();
  });
  log('proxy test result:', JSON.stringify(result), 'resolved:', resolved);
  await dialog.showMessageBox({
    type: result.ok ? 'info' : 'warning',
    title: '代理连接测试',
    message: result.ok ? `连接成功（HTTP ${result.status}）` : '连接失败',
    detail: [
      `当前模式：${description}`,
      `Chromium 解析结果：${resolved || '(无)'}`,
      result.ok
        ? '已通过当前代理设置请求到 muse.ai。注意：能连通不代表账号一定安全，出口 IP 与地区请自行把控。'
        : `错误：${result.error}。请检查代理客户端是否在跑、地址/端口是否正确。`,
    ].join('\n'),
    buttons: ['知道了'],
  });
  return result;
}

function proxyMenuItems() {
  const mode = settings.proxy.mode;
  const xrayRunning = xrayRuntime().xrayRunning;
  const radio = (label, value) => ({
    label,
    type: 'radio',
    checked: mode === value,
    click: () => { setProxyMode(value).catch((err) => log('setProxyMode failed:', err.message)); },
  });
  return [
    radio('直连', 'direct'),
    radio('跟随系统代理', 'system'),
    radio('自定义代理…', 'custom'),
    radio('Xray sidecar（自备内核与配置）', 'xray'),
    { type: 'separator' },
    { label: '设置自定义代理地址…', click: () => openProxyDialog('custom') },
    { label: '设置 Xray 路径与配置…', click: () => openProxyDialog('xray') },
    { type: 'separator' },
    {
      label: xrayRunning
        ? `Xray 状态：运行中（127.0.0.1:${xrayState.port}）`
        : `Xray 状态：未运行${xrayState.lastError ? '（上次失败，见日志）' : ''}`,
      enabled: false,
    },
    xrayRunning
      ? { label: '停止 Xray', click: () => { stopXray(); applyProxyToAllSessions(true).catch(() => {}); } }
      : {
          label: '启动 Xray',
          click: () => {
            startXray().then(async (r) => {
              if (r.ok && settings.proxy.mode === 'xray') await applyProxyToAllSessions(true);
              else if (!r.ok) {
                await dialog.showMessageBox({
                  type: 'warning', title: 'Xray 启动失败', message: 'Xray sidecar 没能启动。',
                  detail: r.error, buttons: ['知道了'],
                });
              }
              refreshMenus();
            }).catch((err) => log('startXray from menu failed:', err.message));
          },
        },
    { type: 'separator' },
    { label: '测试连接（请求 muse.ai）', click: () => { testProxyConnection().catch((err) => log('proxy test failed:', err.message)); } },
  ];
}

// ---------------------------------------------------------------- profiles state

function defaultState() {
  return {
    version: 2,
    dualMode: false,
    profiles: BUILTIN_PROFILES.map((p) => ({ ...p, bounds: null, zoom: 1, signedIn: false })),
  };
}

function loadState() {
  try {
    const raw = JSON.parse(fs.readFileSync(PROFILES_FILE, 'utf8'));
    if (raw && Array.isArray(raw.profiles) && raw.profiles.length > 0) {
      const profiles = raw.profiles.map((p) => ({
        id: String(p.id),
        label: String(p.label || p.id),
        partition: p.partition === undefined ? undefined : String(p.partition),
        bounds: p.bounds && typeof p.bounds.width === 'number' ? p.bounds : null,
        zoom: typeof p.zoom === 'number' ? p.zoom : 1,
        // Backward compatible: profiles.json files written before
        // v0.4.0 have no signedIn field, which reads as false.
        signedIn: p.signedIn === true,
      }));
      // Built-in profiles must always exist.
      for (const b of BUILTIN_PROFILES) {
        if (!profiles.some((p) => p.id === b.id)) profiles.unshift({ ...b, bounds: null, zoom: 1, signedIn: false });
      }
      return { version: 2, dualMode: !!raw.dualMode, profiles };
    }
  } catch {
    // No usable profiles file yet; fall through to defaults / migration.
  }
  const st = defaultState();
  // Migrate v0.1.0 single-window bounds (window-state.json) into the
  // default profile once; the legacy file is left alone.
  try {
    const legacy = JSON.parse(fs.readFileSync(LEGACY_STATE_FILE, 'utf8'));
    if (legacy && typeof legacy.width === 'number') {
      st.profiles[0].bounds = { width: legacy.width, height: legacy.height, x: legacy.x, y: legacy.y };
    }
  } catch {
    // No legacy state; nothing to migrate.
  }
  return st;
}

const state = loadState();

function saveState() {
  try {
    fs.mkdirSync(path.dirname(PROFILES_FILE), { recursive: true });
    fs.writeFileSync(PROFILES_FILE, JSON.stringify(state, null, 2));
  } catch (err) {
    log('save profiles state failed:', err.message);
  }
}

function getProfile(idOrLabel) {
  return state.profiles.find((p) => p.id === idOrLabel || p.label === idOrLabel) || null;
}

function createProfile() {
  let n = 3;
  const used = new Set(state.profiles.map((p) => p.id));
  while (used.has(`profile-${n}`)) n++;
  const p = { id: `profile-${n}`, label: `账号 ${n}`, partition: `persist:profile-${n}`, bounds: null, zoom: 1, signedIn: false };
  state.profiles.push(p);
  saveState();
  log('profile created:', p.id, p.label, 'partition', p.partition);
  refreshMenus();
  return p;
}

// ---------------------------------------------------------------- helpers

// URL policy lives in src/url-policy.js (pure, unit-tested). Note the
// welcome check is an exact path match against the bundled page —
// before v0.7.3 any file:// URL counted as "welcome", so the main
// window could be navigated to arbitrary local files.
function isMuseUrl(url) {
  return urlPolicy.isMuseUrl(url);
}

function isWelcomeUrl(url) {
  return urlPolicy.isWelcomeUrl(url, WELCOME_FILE);
}

function isAuthUrl(url) {
  return urlPolicy.isAuthUrl(url);
}

// ---------------------------------------------------------------- context menu
//
// Electron has no default right-click menu, so before this the shell
// offered no copy/paste/open-link/save-image on right-click at all.
// The layout rules live in src/context-menu.js (pure, unit-tested);
// here each item id is mapped to its action. Link handling follows
// the same policy as window-open: muse.ai / Meta auth links stay in
// the app, everything else goes to the system browser (http/https
// only, via openExternal). Saving an image goes through the normal
// download path, so the save dialog from configureSession applies.
function attachContextMenu(win) {
  win.webContents.on('context-menu', (_event, params) => {
    const template = buildContextMenuItems(params).map((item) => {
      if (item.type === 'separator') return { type: 'separator' };
      const entry = { label: item.label, enabled: item.enabled };
      switch (item.id) {
        case 'spelling-suggestion':
          entry.click = () => win.webContents.replaceMisspelling(item.word);
          break;
        case 'open-link':
          entry.click = () => {
            if (isMuseUrl(params.linkURL) || isAuthUrl(params.linkURL)) win.loadURL(params.linkURL);
            else openExternal(params.linkURL);
          };
          break;
        case 'copy-link':
          entry.click = () => clipboard.writeText(params.linkURL);
          break;
        case 'save-image':
          entry.click = () => win.webContents.downloadURL(params.srcURL);
          break;
        case 'copy-image':
          entry.click = () => win.webContents.copyImageAt(params.x, params.y);
          break;
        case 'copy-image-address':
          entry.click = () => clipboard.writeText(params.srcURL);
          break;
        case 'reload':
          entry.click = () => win.webContents.reload();
          break;
        // Edit actions use Electron roles so they act on the focused
        // field exactly like the Edit menu does.
        case 'undo': entry.role = 'undo'; break;
        case 'redo': entry.role = 'redo'; break;
        case 'cut': entry.role = 'cut'; break;
        case 'copy': entry.role = 'copy'; break;
        case 'paste': entry.role = 'paste'; break;
        case 'select-all': entry.role = 'selectAll'; break;
        default:
          log('context menu: unknown item id:', item.id);
      }
      return entry;
    });
    if (template.length > 0) Menu.buildFromTemplate(template).popup({ window: win });
  });
}

function openExternal(url) {
  // Only http(s) ever leaves the app. file:, custom protocol handlers
  // and other schemes from page content are dropped, never handed to
  // the OS.
  if (!urlPolicy.isSafeExternalUrl(url)) {
    log('openExternal blocked (non-http scheme):', url);
    return;
  }
  shell.openExternal(url).catch((err) => log('openExternal failed:', err.message));
}

// Force the window's session (cookies, storage) to disk now instead
// of relying on Chromium's own flush timing. This is what keeps a
// signed-in session alive across restarts: without it, cookies may
// still be only in memory when the app is killed.
function flushSessionStorage(win, reason) {
  try {
    const ses = win && win.webContents && win.webContents.session;
    if (!ses || typeof ses.flushStorageData !== 'function') return;
    // In this Electron version flushStorageData() returns undefined
    // (it flushes synchronously); newer versions return a promise.
    // Handle both so a missing .then never throws.
    const result = ses.flushStorageData();
    if (result && typeof result.then === 'function') {
      result
        .then(() => log('session storage flushed (' + reason + ')'))
        .catch((err) => log('flush storage failed (' + reason + '):', err.message));
    } else {
      log('session storage flushed (' + reason + ')');
    }
  } catch (err) {
    log('flush storage failed (' + reason + '):', err.message);
  }
}

// ---------------------------------------------------------------- voice & files (v0.5.0, package C)
const configuredSessions = new Set();

// Voice input needs microphone permission and downloads need a save
// dialog; both are per-session in Electron, so configure each profile
// partition once (the quick chat window shares the default session and
// is skipped by the Set below). Without a permission handler Electron
// denies media requests, so muse.ai voice input would never start.
function configureSession(ses, label) {
  if (!ses) return;
  // Every profile/quick-chat session follows the proxy setting,
  // including ones created after a mode switch.
  allSessions.add(ses);
  applyProxyToSession(ses, label).catch((err) => log('proxy apply failed:', err.message));
  if (configuredSessions.has(ses)) return;
  configuredSessions.add(ses);

  // navigator.permissions.query() consults this; only muse.ai / Meta
  // auth pages may query media permission.
  if (typeof ses.setPermissionCheckHandler === 'function') {
    ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
      if (permission !== 'media') return false;
      return isMuseUrl(requestingOrigin) || isAuthUrl(requestingOrigin);
    });
  }

  // getUserMedia() consults this; same origin rule. Chromium asks for
  // 'media' as one permission, so on muse.ai pages this also covers
  // camera access — voice input only needs the microphone, but the
  // two cannot be split at this layer.
  if (typeof ses.setPermissionRequestHandler === 'function') {
    ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
      const url = (details && details.requestingUrl) || (webContents && webContents.getURL()) || '';
      const allowed = permission === 'media' && (isMuseUrl(url) || isAuthUrl(url));
      log('permission request:', permission, url, '->', allowed ? 'allowed' : 'denied');
      callback(allowed);
    });
  }

  // Downloads: ask where to save instead of silently dropping files
  // into the default download folder. Pause first so nothing is
  // written before the user picks a location (or cancels).
  ses.on('will-download', (event, item, webContents) => {
    const filename = item.getFilename() || 'download';
    const win = (webContents && BrowserWindow.fromWebContents(webContents)) || mainWin;
    item.pause();
    log('download started:', filename);
    const opts = { defaultPath: filename };
    const picked = win ? dialog.showSaveDialog(win, opts) : dialog.showSaveDialog(opts);
    picked.then(({ canceled, filePath }) => {
      if (canceled || !filePath) {
        item.cancel();
        log('download cancelled by user:', filename);
        return;
      }
      item.setSavePath(filePath);
      item.resume();
      log('download saving to:', filePath);
    }).catch((err) => {
      item.cancel();
      log('download save dialog failed:', err.message);
    });
    item.once('done', (_e, state) => log('download done:', filename, state));
  });

  log('session configured (voice + downloads):', label);
}

// A muse.ai page actually loading means the user got past the auth
// redirect into Muse. Remember it per profile so the next launch goes
// straight into Muse instead of the welcome page. The flag is only a
// shortcut: if Meta expired the session server-side, muse.ai redirects
// to login again and the flag is set again on the next successful load.
function markSignedIn(profile) {
  if (!profile || profile.signedIn === true) return;
  profile.signedIn = true;
  saveState();
  log('signed in remembered for profile:', profile.id);
}

function getActiveWindow() {
  return BrowserWindow.getFocusedWindow() || mainWin || [...windows.values()][0] || null;
}

// Signed-in users otherwise never see the welcome page again; this is
// the way back to it (app menu > 帮助, and the tray menu).
function showWelcomePage() {
  const focused = BrowserWindow.getFocusedWindow();
  let w = null;
  if (focused && focused.profile && windows.get(focused.profile.id) === focused) w = focused;
  else w = mainWin || [...windows.values()][0] || null;
  if (w && !w.isDestroyed()) {
    w.loadFile(WELCOME_FILE);
    log('showing welcome page in profile:', w.profile.id);
  } else {
    createWindow(getProfile('default'));
  }
}

function showAbout() {
  dialog.showMessageBox({
    type: 'info',
    title: 'Muse Desktop (Unofficial)',
    message: `Muse Desktop (Unofficial) v${APP_VERSION}`,
    detail: '非官方开源项目，与 Meta 无关、未经 Meta 背书。\n本应用只是一个桌面外壳，在窗口内打开 muse.ai；\n请使用你自己的 Muse 账号登录。',
  });
}

// ---------------------------------------------------------------- notifications

function showNotification(title, body, onClickUrl) {
  try {
    if (!Notification.isSupported()) {
      log('notification not supported on this platform');
      return false;
    }
    const n = new Notification({ title, body });
    if (onClickUrl) n.on('click', () => openExternal(onClickUrl));
    n.show();
    log('notification shown:', title);
    return true;
  } catch (err) {
    log('notification failed:', err.message);
    return false;
  }
}

function showTestNotification() {
  const ok = showNotification(
    'Muse Desktop 测试通知',
    '这是一条来自桌面客户端的原生通知。Muse 的回复提醒由 muse.ai 网页自己提供。'
  );
  log('test notification shown:', ok, 'supported:', Notification.isSupported());
}

// ---------------------------------------------------------------- update check

function getRepositoryField() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    const r = pkg.repository;
    return typeof r === 'string' ? r : (r && r.url) || '';
  } catch {
    return '';
  }
}

// Returns { owner, repo, source } or null when no real repo is configured.
// The repo is not published yet, so the placeholder in package.json
// (<你的账号>) intentionally yields null instead of a failed request.
function getUpdateRepo() {
  // Env override takes the plain `owner/repo` form.
  const envRepo = (process.env.MUSE_DESKTOP_UPDATE_REPO || '').trim();
  if (envRepo) {
    const m = envRepo.match(/^([^/\s]+)\/([^/\s]+)$/);
    if (m && !m[1].includes('<') && !m[2].includes('<')) {
      return { owner: m[1], repo: m[2], source: 'env' };
    }
    log('update check: ignoring malformed MUSE_DESKTOP_UPDATE_REPO:', envRepo);
  }
  // package.json repository is a full URL.
  const raw = getRepositoryField();
  const m = raw.match(/github\.com[/:]([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:[#?].*)?$/);
  if (!m) return null;
  const owner = m[1];
  const repo = m[2];
  if (owner.includes('<') || repo.includes('<') || owner === '你的账号') return null;
  return { owner, repo, source: 'package.json' };
}

function parseVersion(v) {
  return String(v).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
}

function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}

// ---------------------------------------------------------------- one-click auto-update (v0.6.0)
//
// electron-updater reads the update feed from the GitHub release
// (latest.yml, written by electron-builder and attached to the
// release). Nothing is downloaded or installed without asking first:
//   update available -> dialog: [下载并安装] [打开发布页] [稍后]
//   download done    -> dialog: [现在安装并重启] [稍后]
// autoDownload and autoInstallOnAppQuit are both off.
// If electron-updater fails (dev run, no network, or the release has
// no latest.yml yet), the check falls back to the GitHub API below,
// which only offers to open the release page and never downloads.
let updaterListenersReady = false;
let updaterCheckPromise = null;

function initAutoUpdater() {
  if (!autoUpdater) return false;
  if (updaterListenersReady) return true;
  try {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.logger = {
      info: (...a) => log('[updater]', ...a),
      warn: (...a) => log('[updater:warn]', ...a),
      error: (...a) => log('[updater:error]', ...a),
      debug: (...a) => log('[updater:debug]', ...a),
    };
    autoUpdater.on('update-downloaded', (info) => {
      log('updater: update downloaded', info && info.version);
      showInstallDialog(info).catch((err) => log('updater: install dialog failed:', err.message));
    });
    autoUpdater.on('error', (err) => {
      log('updater error event:', err && err.message ? err.message : err);
    });
    updaterListenersReady = true;
    log('updater configured (autoDownload off, autoInstallOnAppQuit off)');
    return true;
  } catch (err) {
    log('updater init failed:', err.message);
    return false;
  }
}

async function showInstallDialog(info) {
  const version = (info && info.version) || '';
  const { response } = await dialog.showMessageBox({
    type: 'info',
    title: '新版本已下载',
    message: `Muse Desktop v${version} 已下载完成。`,
    detail: '现在安装会退出应用并启动安装程序；选“稍后”则下次检查更新时再提示。',
    buttons: ['现在安装并重启', '稍后'],
    defaultId: 0,
    cancelId: 1,
  });
  if (response === 0) {
    log('updater: quitAndInstall');
    autoUpdater.quitAndInstall();
  } else {
    log('updater: install deferred by user');
  }
}

// One electron-updater check. Resolves when the check settles
// (available / not-available / error). On "available" it shows the
// download dialog; if the user confirms, the download starts and the
// install dialog is shown later by the update-downloaded listener.
function checkViaAutoUpdater(manual, repo) {
  if (updaterCheckPromise) return updaterCheckPromise;
  updaterCheckPromise = new Promise((resolve) => {
    let done = false;
    let timer = null;
    const finish = (r) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      // Detach the one-shot listeners so a late event from a timed-out
      // or failed check can never pop a dialog out of the blue.
      autoUpdater.removeListener('update-available', onAvailable);
      autoUpdater.removeListener('update-not-available', onNotAvailable);
      autoUpdater.removeListener('error', onError);
      resolve(r);
    };
    const onAvailable = async (info) => {
      const latest = String((info && info.version) || '');
      log('updater: update available', latest);
      showNotification('Muse Desktop 有新版本', `发现 v${latest}，当前 v${APP_VERSION}。`);
      const releaseUrl = `https://github.com/${repo.owner}/${repo.repo}/releases/tag/v${latest}`;
      const { response } = await dialog.showMessageBox({
        type: 'info',
        title: '发现新版本',
        message: `Muse Desktop v${latest} 已发布（当前 v${APP_VERSION}）。`,
        detail: '点“下载并安装”会下载新版本安装包（约 116 MB），下载完成后会再问你要不要现在安装；也可以先打开发布页手动下载，或稍后再说。下载前不会安装任何东西。',
        buttons: ['下载并安装', '打开发布页', '稍后'],
        defaultId: 0,
        cancelId: 2,
      });
      if (response === 0) {
        log('updater: user confirmed download', latest);
        try {
          await autoUpdater.downloadUpdate();
        } catch (err) {
          log('updater: download failed:', err.message);
          const { response: r2 } = await dialog.showMessageBox({
            type: 'warning',
            title: '下载失败',
            message: '新版本下载失败',
            detail: `${String((err && err.message) || err)}。可以到发布页手动下载安装包。`,
            buttons: ['打开发布页', '关闭'],
            defaultId: 0,
            cancelId: 1,
          });
          if (r2 === 0) openExternal(releaseUrl);
        }
      } else if (response === 1) {
        openExternal(releaseUrl);
      }
      finish({ status: 'available', latest });
    };
    const onNotAvailable = (info) => {
      const latest = (info && info.version) || '';
      log('updater: up to date (latest', latest + ', current', APP_VERSION + ')');
      if (manual) {
        dialog.showMessageBox({
          type: 'info',
          title: '检查更新',
          message: `已是最新版本（v${APP_VERSION}）。`,
        });
      }
      finish({ status: 'up-to-date', latest: String(latest) });
    };
    const onError = (err) => {
      log('updater: check failed:', err && err.message ? err.message : err);
      finish({ status: 'error', error: String((err && err.message) || err) });
    };
    autoUpdater.once('update-available', onAvailable);
    autoUpdater.once('update-not-available', onNotAvailable);
    autoUpdater.once('error', onError);
    // Safety net: electron-updater can hang (e.g. a network request
    // that never settles in a dev run). Never block the manual check
    // forever — time out and let the caller fall back to the API check.
    timer = setTimeout(() => {
      log('updater: check timed out after 20s');
      finish({ status: 'error', error: 'timeout after 20s' });
    }, 20000);
    if (timer.unref) timer.unref();
    try {
      const p = autoUpdater.checkForUpdates();
      if (p && typeof p.catch === 'function') p.catch(onError);
    } catch (err) {
      onError(err);
    }
  });
  updaterCheckPromise = updaterCheckPromise.finally(() => { updaterCheckPromise = null; });
  return updaterCheckPromise;
}

// Entry point for update checks (menu, tray, --check-update, startup).
// Tries the one-click electron-updater path first; on failure falls
// back to the GitHub API check below, which only offers to open the
// release page and never downloads.
async function checkForUpdate(manual) {
  const repo = getUpdateRepo();
  if (!repo) {
    log('update check skipped: repository not configured (set package.json repository or MUSE_DESKTOP_UPDATE_REPO=owner/repo)');
    if (manual) {
      dialog.showMessageBox({
        type: 'info',
        title: '检查更新',
        message: '尚未配置仓库地址',
        detail: '本项目还没有发布到 GitHub。发布后把 package.json 的 repository 改成真实仓库地址，或设置环境变量 MUSE_DESKTOP_UPDATE_REPO=owner/repo，再检查更新。',
      });
    }
    return { status: 'not-configured' };
  }
  // 1) One-click path: electron-updater (asks before download/install).
  if (initAutoUpdater()) {
    const r = await checkViaAutoUpdater(manual, repo);
    if (r.status !== 'error') return r;
    log('update check: electron-updater failed, falling back to GitHub API check');
  }
  // 2) Fallback: GitHub API check. Only offers to open the release
  //    page; it never downloads anything.
  const url = `https://api.github.com/repos/${repo.owner}/${repo.repo}/releases/latest`;
  log('update check: querying', url, `(source: ${repo.source})`);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(url, {
      headers: { 'User-Agent': 'muse-desktop', Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      log('update check failed: HTTP', res.status);
      if (manual) {
        dialog.showMessageBox({
          type: 'warning',
          title: '检查更新',
          message: `检查更新失败（HTTP ${res.status}）`,
          detail: '请检查网络，或稍后再试。',
        });
      }
      return { status: 'error', httpStatus: res.status };
    }
    const data = await res.json();
    const latest = String(data.tag_name || '').replace(/^v/, '');
    const cmp = compareVersions(latest, APP_VERSION);
    if (cmp > 0) {
      log('update available: latest', latest, '> current', APP_VERSION);
      showNotification('Muse Desktop 有新版本', `发现 v${latest}，当前 v${APP_VERSION}。点我打开下载页。`, data.html_url);
      const { response } = await dialog.showMessageBox({
        type: 'info',
        title: '发现新版本',
        message: `Muse Desktop v${latest} 已发布（当前 v${APP_VERSION}）。`,
        detail: '自动更新这次不可用（本次检查走备用通道），点“打开发布页”到 GitHub Releases 手动下载新版本。',
        buttons: ['打开发布页', '稍后'],
        defaultId: 0,
        cancelId: 1,
      });
      if (response === 0 && data.html_url) openExternal(data.html_url);
      return { status: 'available', latest };
    }
    log('update check: up to date (latest', latest + ', current', APP_VERSION + ')');
    if (manual) {
      dialog.showMessageBox({
        type: 'info',
        title: '检查更新',
        message: `已是最新版本（v${APP_VERSION}）。`,
      });
    }
    return { status: 'up-to-date', latest };
  } catch (err) {
    log('update check error:', err.message);
    if (manual) {
      dialog.showMessageBox({
        type: 'warning',
        title: '检查更新',
        message: '检查更新失败',
        detail: String((err && err.message) || err),
      });
    }
    return { status: 'error', error: String((err && err.message) || err) };
  }
}

// ---------------------------------------------------------------- windows

function saveWindowBounds(win) {
  try {
    if (!win || win.isDestroyed() || win.isMaximized()) return;
    if (state.dualMode || tiling) return; // tiled bounds are computed, not remembered
    const b = win.getBounds();
    win.profile.bounds = { width: b.width, height: b.height, x: b.x, y: b.y };
    saveState();
  } catch (err) {
    log('save bounds failed:', err.message);
  }
}

function scheduleBoundsSave(win) {
  if (!win || win.isDestroyed() || !win.profile) return;
  if (state.dualMode || tiling) return;
  const id = win.profile.id;
  if (boundsTimers.has(id)) clearTimeout(boundsTimers.get(id));
  boundsTimers.set(id, setTimeout(() => {
    boundsTimers.delete(id);
    saveWindowBounds(win);
  }, 300));
}

function setZoom(win, factor) {
  if (!win || win.isDestroyed()) return;
  const next = Math.min(2.0, Math.max(0.5, Math.round(factor * 10) / 10));
  win.webContents.setZoomFactor(next);
  if (win.profile) {
    win.profile.zoom = next;
    saveState();
    log('zoom saved:', next, 'for profile', win.profile.id);
  }
}

function zoomStep(win, delta) {
  if (!win || win.isDestroyed()) return;
  setZoom(win, win.webContents.getZoomFactor() + delta);
}

function maybeQuitWhenNoWindows() {
  if (quitting || settings.closeToTray) return;
  const anyVisible = [...windows.values()].some((w) => !w.isDestroyed() && w.isVisible());
  const qcVisible = quickWin && !quickWin.isDestroyed() && quickWin.isVisible();
  if (!anyVisible && !qcVisible) {
    log('no windows left and close-to-tray is off — quitting');
    quitting = true;
    app.quit();
  }
}

function createWindow(profile, opts = {}) {
  const existing = windows.get(profile.id);
  if (existing && !existing.isDestroyed()) {
    existing.show();
    existing.focus();
    return existing;
  }

  const bounds = opts.bounds || profile.bounds || { width: 1200, height: 800 };
  const min = state.dualMode ? MIN_DUAL : MIN_SINGLE;
  const win = new BrowserWindow({
    width: bounds.width || 1200,
    height: bounds.height || 800,
    x: typeof bounds.x === 'number' ? bounds.x : undefined,
    y: typeof bounds.y === 'number' ? bounds.y : undefined,
    minWidth: min.width,
    minHeight: min.height,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: currentTheme().windowBg,
    title: `Muse Desktop (Unofficial) — ${profile.label}`,
    icon: fs.existsSync(ICON_PNG) ? nativeImage.createFromPath(ICON_PNG) : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      partition: profile.partition,
    },
  });

  win.profile = profile;
  windows.set(profile.id, win);
  if (profile.id === 'default' && !mainWin) mainWin = win;
  configureSession(win.webContents.session, profile.id);
  attachContextMenu(win);

  const zoom = typeof profile.zoom === 'number' ? profile.zoom : 1;
  win.webContents.setZoomFactor(zoom);
  log('zoom restored:', zoom, 'for profile', profile.id);

  // Returning signed-in users go straight into Muse; everyone else
  // starts on the local welcome page.
  if (profile.signedIn) {
    win.loadURL(MUSE_URL);
    log('loading muse.ai directly (signed in), profile:', profile.id);
  } else {
    win.loadFile(WELCOME_FILE);
    log('showing welcome page, profile:', profile.id);
  }
  log('window created, profile:', profile.id, `(${profile.label})`, 'partition:', profile.partition || 'default', 'bounds:', JSON.stringify(win.getBounds()));

  // Show once the first frame is ready (avoids a white flash).
  win.once('ready-to-show', () => {
    win.show();
    log('window shown, profile:', profile.id);
  });

  // Chromium fires did-finish-load for its error page too (with the
  // failed URL), so a failed muse.ai load must not count as signed
  // in. Track main-frame failures per navigation: did-start-loading
  // fires once per navigation (not again for the error page), so the
  // flag set by did-fail-load is still set when the error page's
  // did-finish-load fires. Verified with a throwaway probe:
  // did-start-loading -> did-fail-load (-111) -> did-finish-load.
  let mainFrameFailed = false;
  win.webContents.on('did-start-loading', () => { mainFrameFailed = false; });
  win.webContents.on('did-fail-load', (_event, code, desc, url, isMainFrame) => {
    log('did-fail-load:', code, desc, url, 'mainFrame:', !!isMainFrame);
    if (isMainFrame) mainFrameFailed = true;
  });

  win.webContents.on('did-finish-load', () => {
    const url = win.webContents.getURL();
    log('did-finish-load:', url);
    // Only a muse.ai load that actually succeeded counts as signed
    // in — auth pages and the welcome page do not set the flag, and
    // neither does a failed load (Chromium's error page).
    if (isMuseUrl(url) && !mainFrameFailed) {
      flushSessionStorage(win, 'muse.ai loaded');
      markSignedIn(win.profile);
    } else if (isMuseUrl(url)) {
      log('muse.ai load failed; not marking signed in');
    }
  });

  // Links that would open a new window: keep muse.ai and Meta's auth
  // pages inside the app, send everything else to the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isMuseUrl(url) || isAuthUrl(url)) {
      win.loadURL(url);
      return { action: 'deny' };
    }
    if (url.startsWith('http://') || url.startsWith('https://')) openExternal(url);
    return { action: 'deny' };
  });

  // In-page navigation to anywhere other than muse.ai / the welcome
  // page / Meta's auth pages leaves the app instead.
  win.webContents.on('will-navigate', (event, url) => {
    if (isMuseUrl(url) || isWelcomeUrl(url)) return;
    if (isAuthUrl(url)) {
      log('navigation allowed (auth):', url);
      return;
    }
    event.preventDefault();
    log('navigation blocked (external):', url);
    openExternal(url);
  });

  win.on('resize', () => scheduleBoundsSave(win));
  win.on('move', () => scheduleBoundsSave(win));

  win.on('show', () => {
    if (state.dualMode) tileDualWindows();
    refreshMenus();
  });
  win.on('hide', () => refreshMenus());

  // Closing the window hides it to the tray when close-to-tray is on
  // (the default); when it is off, closing the last window quits.
  win.on('close', (event) => {
    if (quitting) return;
    if (settings.closeToTray) {
      event.preventDefault();
      saveWindowBounds(win);
      win.hide();
      log('window hidden to tray, profile:', profile.id);
    } else {
      saveWindowBounds(win);
      log('window closed (close-to-tray off), profile:', profile.id);
    }
  });

  win.on('closed', () => {
    windows.delete(profile.id);
    if (mainWin === win) mainWin = null;
    refreshMenus();
    maybeQuitWhenNoWindows();
  });

  return win;
}

function openProfileWindow(profile) {
  const win = createWindow(profile);
  if (win && !win.isDestroyed()) {
    win.show();
    win.focus();
  }
  return win;
}

// ---------------------------------------------------------------- quick chat

// Small floating window over whatever the user is doing. It shares the
// default profile's session partition, so the user stays signed in, and
// loads muse.ai directly (not the welcome page). Closing it only hides
// it; it never quits the app.
function createQuickChatWindow() {
  if (quickWin && !quickWin.isDestroyed()) return quickWin;
  const area = screen.getPrimaryDisplay().workArea;
  const win = new BrowserWindow({
    width: QUICK_CHAT.width,
    height: QUICK_CHAT.height,
    minWidth: QUICK_CHAT.minWidth,
    minHeight: QUICK_CHAT.minHeight,
    x: Math.round(area.x + (area.width - QUICK_CHAT.width) / 2),
    y: Math.round(area.y + (area.height - QUICK_CHAT.height) / 2),
    show: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    backgroundColor: currentTheme().windowBg,
    title: 'Muse — 快速聊天',
    icon: fs.existsSync(ICON_PNG) ? nativeImage.createFromPath(ICON_PNG) : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      partition: getProfile('default').partition,
    },
  });
  quickWin = win;
  configureSession(win.webContents.session, 'default (quick chat)');
  attachContextMenu(win);

  win.loadURL(MUSE_URL);
  log('quick chat window created, partition: default (shared with default profile), url:', MUSE_URL);

  win.once('ready-to-show', () => {
    win.show();
    log('quick chat window shown');
  });

  // Same error-page guard as the main windows: a failed muse.ai load
  // must not mark the default profile signed in.
  let qcMainFrameFailed = false;
  win.webContents.on('did-start-loading', () => { qcMainFrameFailed = false; });

  win.webContents.on('did-finish-load', () => {
    // Title distinguishes a real page from Chromium's error page
    // (an error page still fires did-finish-load with the failed URL).
    const url = win.webContents.getURL();
    log('quick chat did-finish-load:', url, 'title:', JSON.stringify(win.webContents.getTitle()));
    if (isMuseUrl(url) && !qcMainFrameFailed) {
      flushSessionStorage(win, 'muse.ai loaded (quick chat)');
      markSignedIn(getProfile('default'));
    } else if (isMuseUrl(url)) {
      log('quick chat muse.ai load failed; not marking signed in');
    }
  });
  win.webContents.on('did-fail-load', (_event, code, desc, url, isMainFrame) => {
    log('quick chat did-fail-load:', code, desc, url, 'mainFrame:', !!isMainFrame);
    if (isMainFrame) qcMainFrameFailed = true;
  });

  // Esc hides the quick chat window.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') {
      event.preventDefault();
      hideQuickChat();
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isMuseUrl(url) || isAuthUrl(url)) {
      win.loadURL(url);
      return { action: 'deny' };
    }
    if (url.startsWith('http://') || url.startsWith('https://')) openExternal(url);
    return { action: 'deny' };
  });

  // Only muse.ai and Meta's auth pages may load here. Dropped files
  // must not navigate the window away: file:// (and anything else
  // non-muse) is blocked, while a drop straight into the muse.ai
  // composer is handled by the page itself and never reaches this
  // handler.
  win.webContents.on('will-navigate', (event, url) => {
    if (isMuseUrl(url)) return;
    if (isAuthUrl(url)) {
      log('quick chat navigation allowed (auth):', url);
      return;
    }
    event.preventDefault();
    if (url.startsWith('http://') || url.startsWith('https://')) openExternal(url);
    else log('quick chat navigation blocked:', url);
  });

  win.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      win.hide();
      log('quick chat hidden');
    }
  });

  win.on('closed', () => {
    quickWin = null;
    refreshMenus();
  });

  return win;
}

function showQuickChat() {
  const win = createQuickChatWindow();
  if (win && !win.isDestroyed()) {
    win.show();
    win.focus();
    log('quick chat shown');
  }
}

function hideQuickChat() {
  if (quickWin && !quickWin.isDestroyed() && quickWin.isVisible()) {
    quickWin.hide();
    log('quick chat hidden');
  }
}

function toggleQuickChat() {
  if (quickWin && !quickWin.isDestroyed() && quickWin.isVisible()) hideQuickChat();
  else showQuickChat();
}

// ---------------------------------------------------------------- dual mode

function getDualProfiles() {
  return [getProfile('default'), getProfile('work')];
}

function boundsEqual(a, b) {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

function tileDualWindows() {
  const left = windows.get('default');
  const right = windows.get('work');
  if (!left || left.isDestroyed() || !right || right.isDestroyed()) return false;
  if (!left.isVisible() || !right.isVisible()) return false;
  const area = screen.getPrimaryDisplay().workArea;
  const half = Math.floor(area.width / 2);
  const leftBounds = { x: area.x, y: area.y, width: half, height: area.height };
  const rightBounds = { x: area.x + half, y: area.y, width: area.width - half, height: area.height };
  // Only re-tile (and log) when the windows are not already at the
  // computed bounds — show events fire repeatedly and used to log
  // the same tiling 6 times per launch.
  if (boundsEqual(left.getBounds(), leftBounds) && boundsEqual(right.getBounds(), rightBounds)) return true;
  tiling = true;
  try {
    for (const [win, bounds] of [[left, leftBounds], [right, rightBounds]]) {
      win.setMinimumSize(MIN_DUAL.width, MIN_DUAL.height);
      if (win.isMaximized()) win.unmaximize();
      win.setBounds(bounds);
    }
  } finally {
    tiling = false;
  }
  log('dual tiled: left', JSON.stringify(left.getBounds()), 'right', JSON.stringify(right.getBounds()), 'workArea', JSON.stringify(area));
  return true;
}

function setDualMode(on) {
  state.dualMode = !!on;
  saveState();
  if (state.dualMode) {
    log('dual mode on');
    const left = openProfileWindow(getProfile('default'));
    const right = openProfileWindow(getProfile('work'));
    if (left && !left.isDestroyed()) left.show();
    if (right && !right.isDestroyed()) right.show();
    tileDualWindows();
  } else {
    log('dual mode off');
    const primary = windows.get('default');
    const secondary = windows.get('work');
    if (secondary && !secondary.isDestroyed()) {
      secondary.setMinimumSize(MIN_SINGLE.width, MIN_SINGLE.height);
      secondary.hide();
    }
    if (primary && !primary.isDestroyed()) {
      primary.setMinimumSize(MIN_SINGLE.width, MIN_SINGLE.height);
      if (primary.isMaximized()) primary.unmaximize();
      const b = primary.profile && primary.profile.bounds;
      if (b) primary.setBounds({ width: b.width, height: b.height, x: b.x, y: b.y });
      primary.show();
      primary.focus();
    }
  }
  refreshMenus();
}

function toggleDualMode() {
  log('dual toggle requested, current:', state.dualMode);
  setDualMode(!state.dualMode);
}

// ---------------------------------------------------------------- menus

function profileMenuItems() {
  return state.profiles.map((p) => {
    const win = windows.get(p.id);
    const open = !!(win && !win.isDestroyed() && win.isVisible());
    return {
      label: p.label,
      type: 'checkbox',
      checked: open,
      click: () => openProfileWindow(p),
    };
  });
}

function settingsMenuItems() {
  return [
    {
      label: '开机启动',
      type: 'checkbox',
      checked: settings.openAtLogin,
      click: (item) => {
        settings.openAtLogin = item.checked;
        saveSettings();
        applyLoginItem();
        refreshMenus();
      },
    },
    {
      label: '关闭窗口时收到托盘',
      type: 'checkbox',
      checked: settings.closeToTray,
      click: (item) => {
        settings.closeToTray = item.checked;
        saveSettings();
        log('closeToTray set to', settings.closeToTray);
        refreshMenus();
      },
    },
    {
      label: '启动时检查更新',
      type: 'checkbox',
      checked: settings.checkUpdateOnStartup,
      click: (item) => {
        settings.checkUpdateOnStartup = item.checked;
        saveSettings();
        log('checkUpdateOnStartup set to', settings.checkUpdateOnStartup);
        refreshMenus();
      },
    },
    { type: 'separator' },
    { label: '代理', submenu: proxyMenuItems() },
  ];
}

function buildMenu() {
  const template = [
    {
      label: '文件',
      submenu: [
        { label: '快速聊天', accelerator: 'CmdOrCtrl+Alt+M', click: () => toggleQuickChat() },
        { type: 'separator' },
        ...state.profiles.map((p) => {
          const item = { label: `新建窗口（${p.label}）`, click: () => openProfileWindow(p) };
          if (p.id === 'default') item.accelerator = 'CmdOrCtrl+N';
          if (p.id === 'work') item.accelerator = 'CmdOrCtrl+Shift+N';
          return item;
        }),
        { label: '新开一个账号窗口', click: () => openProfileWindow(createProfile()) },
        { type: 'separator' },
        { label: '重新加载', accelerator: 'CmdOrCtrl+R', click: () => getActiveWindow()?.reload() },
        { type: 'separator' },
        { label: '退出', accelerator: 'CmdOrCtrl+Q', click: () => { quitting = true; app.quit(); } },
      ],
    },
    {
      // Standard Edit menu: without it the shell had no menu entry
      // for copy/paste at all (roles carry the usual accelerators).
      label: '编辑',
      submenu: [
        { label: '撤销', role: 'undo' },
        { label: '重做', role: 'redo' },
        { type: 'separator' },
        { label: '剪切', role: 'cut' },
        { label: '复制', role: 'copy' },
        { label: '粘贴', role: 'paste' },
        { type: 'separator' },
        { label: '全选', role: 'selectAll' },
      ],
    },
    {
      label: '查看',
      submenu: [
        { label: '放大', accelerator: 'CmdOrCtrl+=', click: () => zoomStep(getActiveWindow(), 0.1) },
        { label: '缩小', accelerator: 'CmdOrCtrl+-', click: () => zoomStep(getActiveWindow(), -0.1) },
        { label: '重置缩放', accelerator: 'CmdOrCtrl+0', click: () => setZoom(getActiveWindow(), 1) },
        { type: 'separator' },
        { label: '双窗口切换', accelerator: 'CmdOrCtrl+Shift+D', click: () => toggleDualMode() },
        { type: 'separator' },
        ...themeList().map((t) => ({
          label: `主题：${t.label}`,
          type: 'radio',
          checked: settings.theme === t.id,
          click: () => setTheme(t.id),
        })),
        { type: 'separator' },
        { label: '开发者工具', accelerator: 'CmdOrCtrl+Shift+I', click: () => getActiveWindow()?.webContents.toggleDevTools() },
        { label: '全屏切换', accelerator: 'F11', click: () => { const w = getActiveWindow(); if (w) w.setFullScreen(!w.isFullScreen()); } },
      ],
    },
    {
      label: '设置',
      submenu: settingsMenuItems(),
    },
    {
      label: '帮助',
      submenu: [
        { label: '检查更新', click: () => checkForUpdate(true) },
        { label: '显示欢迎页', click: () => showWelcomePage() },
        { label: '关于', click: () => showAbout() },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    { label: '快速聊天', accelerator: 'CmdOrCtrl+Alt+M', click: () => toggleQuickChat() },
    { label: '显示窗口', click: () => { const w = getActiveWindow(); if (w) { w.show(); w.focus(); } } },
    { label: '显示欢迎页', click: () => showWelcomePage() },
    { label: '重新加载', click: () => getActiveWindow()?.reload() },
    { type: 'separator' },
    { label: state.dualMode ? '关闭双窗口' : '打开双窗口', click: () => toggleDualMode() },
    { label: '切换账号', submenu: profileMenuItems() },
    { label: '新开一个账号窗口', click: () => openProfileWindow(createProfile()) },
    { type: 'separator' },
    { label: '放大', click: () => zoomStep(getActiveWindow(), 0.1) },
    { label: '缩小', click: () => zoomStep(getActiveWindow(), -0.1) },
    { label: '重置缩放', click: () => setZoom(getActiveWindow(), 1) },
    { label: '打开开发者工具', click: () => getActiveWindow()?.webContents.toggleDevTools() },
    {
      label: '主题',
      submenu: themeList().map((t) => ({
        label: t.label,
        type: 'radio',
        checked: settings.theme === t.id,
        click: () => setTheme(t.id),
      })),
    },
    { type: 'separator' },
    ...settingsMenuItems(),
    { type: 'separator' },
    { label: '检查更新', click: () => checkForUpdate(true) },
    { label: '发送测试通知', click: () => showTestNotification() },
    { label: '关于', click: () => showAbout() },
    { type: 'separator' },
    { label: '退出', click: () => { quitting = true; app.quit(); } },
  ]);
}

function refreshMenus() {
  try {
    buildMenu();
  } catch (err) {
    log('rebuild app menu failed:', err.message);
  }
  try {
    if (tray) tray.setContextMenu(buildTrayMenu());
  } catch (err) {
    log('rebuild tray menu failed:', err.message);
  }
}

function createTray() {
  try {
    if (!fs.existsSync(ICON_PNG)) {
      log('tray skipped: icon.png missing');
      return;
    }
    const image = nativeImage.createFromPath(ICON_PNG).resize({ width: 16, height: 16 });
    tray = new Tray(image);
    tray.setToolTip('Muse Desktop (Unofficial)');
    tray.setContextMenu(buildTrayMenu());
    tray.on('click', () => {
      const w = getActiveWindow();
      if (!w) return;
      if (w.isVisible()) w.hide();
      else { w.show(); w.focus(); }
    });
    log('tray created');
  } catch (err) {
    log('tray failed (continuing without tray):', err.message);
  }
}

// ---------------------------------------------------------------- startup

const argv = process.argv.slice(2);
const cliDual = argv.includes('--dual');
const cliQuickChat = argv.includes('--quick-chat');
const cliCheckUpdate = argv.includes('--check-update');
const cliTestNotification = argv.includes('--test-notification');
let cliProfileName = null;
for (const a of argv) {
  const m = a.match(/^--profile=(.+)$/);
  if (m) cliProfileName = m[1];
}
let cliOpenUrl = null;
for (const a of argv) {
  const m = a.match(/^--open-url=(.+)$/);
  if (m) cliOpenUrl = m[1];
}
let cliScreenshot = null;
for (const a of argv) {
  const m = a.match(/^--screenshot=(.+)$/);
  if (m) cliScreenshot = m[1];
}
// Dev flag: open the proxy settings dialog at startup (custom|xray),
// so its UI can be exercised/screenshot without clicking menus.
let cliProxyDialog = null;
for (const a of argv) {
  const m = a.match(/^--proxy-dialog=(custom|xray)$/);
  if (m) cliProxyDialog = m[1];
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const w = getActiveWindow() || createWindow(getProfile('default'));
    w.show();
    w.focus();
  });

  // The preload bridge is only exposed on the local welcome page
  // (see src/preload.js), and every IPC handler re-checks the sender
  // here as a second line of defence: remote pages (muse.ai, Meta
  // auth) must never be able to drive the shell.
  function isWelcomeSender(event) {
    const url = (event.senderFrame && event.senderFrame.url) || '';
    if (isWelcomeUrl(url)) return true;
    log('ipc blocked: sender is not the welcome page:', url);
    return false;
  }

  ipcMain.handle('go-to-muse', (event) => {
    if (!isWelcomeSender(event)) return;
    const w = BrowserWindow.fromWebContents(event.sender);
    if (w && !w.isDestroyed()) {
      log('welcome -> muse.ai');
      w.loadURL(MUSE_URL);
    }
  });

  ipcMain.handle('get-version', (event) => (isWelcomeSender(event) ? APP_VERSION : null));
  ipcMain.handle('get-theme', (event) => (isWelcomeSender(event) ? themePayload() : null));
  ipcMain.handle('set-theme', (event, id) => (isWelcomeSender(event) ? setTheme(id) : null));

  // Proxy dialog IPC: only the dialog window itself may call these.
  ipcMain.handle('proxy-dialog-init', (event) => {
    if (!isProxyDialogSender(event)) return null;
    return {
      kind: proxyDialogKind,
      themeVars: currentTheme().vars,
      values: {
        customUrl: settings.proxy.customUrl,
        pacUrl: settings.proxy.pacUrl,
        xrayExePath: settings.proxy.xrayExePath,
        xrayConfigPath: settings.proxy.xrayConfigPath,
      },
    };
  });
  ipcMain.handle('proxy-dialog-submit', async (event, values) => {
    if (!isProxyDialogSender(event)) return { ok: false, error: '来源不合法' };
    return handleProxyDialogSubmit(values);
  });
  ipcMain.handle('proxy-dialog-cancel', (event) => {
    if (!isProxyDialogSender(event)) return;
    if (proxyDialogWin && !proxyDialogWin.isDestroyed()) proxyDialogWin.close();
  });
  ipcMain.handle('proxy-dialog-browse', async (event, kind) => {
    if (!isProxyDialogSender(event)) return null;
    const isExe = kind === 'exe';
    const { canceled, filePaths } = await dialog.showOpenDialog(proxyDialogWin, {
      title: isExe ? '选择 xray 可执行文件' : '选择 Xray 配置文件',
      properties: ['openFile'],
      filters: isExe
        ? [{ name: 'xray 可执行文件', extensions: process.platform === 'win32' ? ['exe'] : ['*'] }]
        : [{ name: 'Xray 配置 (JSON)', extensions: ['json'] }],
    });
    return canceled || !filePaths.length ? null : filePaths[0];
  });

  app.whenReady().then(async () => {
    log('app ready, version', APP_VERSION, 'electron', process.versions.electron, 'node', process.versions.node);
    log('state loaded:', state.profiles.length, 'profiles, dualMode:', state.dualMode);
    log('settings loaded:', JSON.stringify(settings));
    if (cliDual) log('cli: --dual');
    if (cliProfileName) log('cli: --profile=' + cliProfileName);
    if (cliQuickChat) log('cli: --quick-chat');
    if (cliCheckUpdate) log('cli: --check-update');
    if (cliTestNotification) log('cli: --test-notification');
    if (cliOpenUrl) log('cli: --open-url=' + cliOpenUrl);
    if (cliScreenshot) log('cli: --screenshot=' + cliScreenshot);
    if (cliProxyDialog) log('cli: --proxy-dialog=' + cliProxyDialog);
    buildMenu();
    createTray();
    refreshMenus();

    // Proxy: in xray mode bring the sidecar up before any window
    // loads; on failure sessions stay fail-closed (blocking proxy)
    // and the user is told why instead of silently going direct.
    if (settings.proxy.mode === 'xray') {
      const r = await startXray();
      if (!r.ok) {
        dialog.showMessageBox({
          type: 'warning',
          title: 'Xray 启动失败',
          message: '上次设置的 Xray sidecar 没能启动，连接已被阻断（不会改走直连）。',
          detail: r.error + '\n可在「设置 → 代理」里修正路径/配置，或切换到其他代理模式。',
          buttons: ['知道了'],
        }).catch(() => { /* dialog unavailable */ });
      }
    }
    await preApplyProxyToProfileSessions();
    log('proxy ready:', proxyLib.describeProxy(settings.proxy, xrayRuntime()));

    applyLoginItem();
    log('notifications supported:', Notification.isSupported());
    initAutoUpdater();

    const qsOk = globalShortcut.register('CommandOrControl+Alt+M', () => {
      log('global shortcut Ctrl+Alt+M pressed');
      toggleQuickChat();
    });
    log('global shortcut Ctrl+Alt+M registered:', qsOk);

    if (cliDual) {
      setDualMode(true);
    } else if (cliProfileName) {
      const p = getProfile(cliProfileName);
      if (p) {
        openProfileWindow(p);
      } else {
        log('cli profile not found:', cliProfileName, '- opening default');
        createWindow(getProfile('default'));
      }
    } else if (state.dualMode) {
      log('restoring dual mode from saved state');
      setDualMode(true);
    } else {
      createWindow(getProfile('default'));
    }

    // Dev flag: load a given URL in the default main window. The
    // navigation is done from the page (location.href) rather than
    // win.loadURL() so the will-navigate guard is exercised exactly
    // like a real client-side navigation (e.g. the post-2FA step to
    // auth.meta.com/hatch/session/bootstrap/); a bare loadURL() from
    // the main process does not emit will-navigate in this Electron
    // version and would bypass the guard under test.
    if (cliOpenUrl) {
      const w = windows.get('default') || createWindow(getProfile('default'));
      if (w && !w.isDestroyed()) {
        log('cli --open-url navigating in default window:', cliOpenUrl);
        const go = () => {
          w.webContents.executeJavaScript(`location.href = ${JSON.stringify(cliOpenUrl)};`).catch((err) => log('cli --open-url navigation failed:', err.message));
        };
        if (w.webContents.isLoading()) w.webContents.once('did-finish-load', go);
        else go();
      }
    }

    if (cliQuickChat) showQuickChat();
    if (cliProxyDialog) openProxyDialog(cliProxyDialog);
    if (cliTestNotification) showTestNotification();
    // Dev flag: capture the default window (welcome page, fresh state)
    // to a PNG and quit. Used to produce the real README screenshots;
    // it exercises the same theme pipeline as a normal launch.
    if (cliScreenshot) {
      const target = (proxyDialogWin && !proxyDialogWin.isDestroyed() ? proxyDialogWin : null)
        || windows.get('default') || mainWin;
      const takeShot = () => {
        setTimeout(() => {
          if (!target || target.isDestroyed()) {
            log('screenshot: window gone');
            quitting = true;
            app.quit();
            return;
          }
          target.webContents.capturePage().then((image) => {
            try {
              fs.mkdirSync(path.dirname(cliScreenshot), { recursive: true });
              fs.writeFileSync(cliScreenshot, image.toPNG());
              log('screenshot saved:', cliScreenshot);
            } catch (err) {
              log('screenshot save failed:', err.message);
            }
            quitting = true;
            app.quit();
          }).catch((err) => {
            log('screenshot failed:', err.message);
            quitting = true;
            app.quit();
          });
        }, 1000);
      };
      if (target && !target.isDestroyed()) {
        if (target.isVisible()) takeShot();
        else target.once('ready-to-show', takeShot);
      } else {
        log('screenshot: no default window');
        quitting = true;
        app.quit();
      }
    }
    if (cliCheckUpdate) {
      checkForUpdate(false).then((r) => log('cli --check-update result:', JSON.stringify(r)));
    } else if (settings.checkUpdateOnStartup) {
      checkForUpdate(false).then((r) => log('startup update check result:', JSON.stringify(r)));
    }
  });

  app.on('activate', () => {
    if (windows.size === 0) {
      if (state.dualMode) setDualMode(true);
      else createWindow(getProfile('default')).show();
    }
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });

  app.on('before-quit', () => {
    quitting = true;
    stopXray();
    for (const win of windows.values()) {
      saveWindowBounds(win);
      flushSessionStorage(win, 'before quit');
    }
    if (quickWin && !quickWin.isDestroyed()) flushSessionStorage(quickWin, 'before quit');
  });
}
