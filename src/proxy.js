'use strict';

/**
 * Proxy settings: pure logic, unit-tested (tests/proxy.test.js).
 *
 * Four modes:
 *   direct  — no proxy.
 *   system  — follow the OS proxy settings.
 *   custom  — a user-supplied HTTP/HTTPS/SOCKS5 proxy address, or a
 *             PAC script URL. This is how a locally running
 *             mihomo / sing-box / Xray client is attached: point the
 *             custom address at its local mixed/socks port.
 *   xray    — the app starts a user-supplied Xray-core binary as a
 *             sidecar with the user's own config file, then routes
 *             sessions through its local SOCKS inbound.
 *
 * This app ships no proxy nodes, no subscriptions and no proxy
 * binary. It only routes its own windows through an endpoint the
 * user already has. Whether that keeps an account in good standing
 * is not something this app can promise — see the README.
 *
 * Fail-closed: in custom/xray mode the generated proxyRules never
 * carry a `direct://` fallback, and when the endpoint is missing or
 * the sidecar is not running the sessions get a blocking proxy
 * (127.0.0.1:9, the discard port) instead of silently going direct.
 * A user who configured a proxy presumably does not want traffic
 * leaking around it because the proxy died.
 *
 * Credentials: proxy URLs with a username/password are rejected.
 * settings.json is plain text, and this app will not store proxy
 * credentials in it. Local proxy clients (mihomo/sing-box/Xray on
 * 127.0.0.1) normally need no credentials; an authenticated remote
 * proxy can be fronted by one of those instead.
 */

const PROXY_MODES = ['direct', 'system', 'custom', 'xray'];
const DEFAULT_XRAY_LOCAL_PORT = 10808;
// Discard port: nothing listens there, so connections fail fast
// instead of falling back to a direct connection.
const BLOCKING_PROXY_RULES = 'socks5://127.0.0.1:9';

function isProxyMode(mode) {
  return PROXY_MODES.includes(mode);
}

function defaultProxySettings() {
  return {
    mode: 'direct',
    customUrl: '',
    pacUrl: '',
    xrayExePath: '',
    xrayConfigPath: '',
    xrayLocalPort: DEFAULT_XRAY_LOCAL_PORT,
  };
}

function isValidPort(n) {
  return Number.isInteger(n) && n >= 1 && n <= 65535;
}

/**
 * Parse a custom proxy address like `socks5://127.0.0.1:7890` or
 * `http://proxy.example.com:8080`. An explicit port is required so
 * there is no guessing about which port the user's client listens
 * on. Returns { ok, url, scheme, host, port } or { ok:false, error }.
 */
function parseProxyUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) return { ok: false, error: '代理地址为空' };
  let u;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, error: '代理地址格式不对，示例：socks5://127.0.0.1:7890' };
  }
  const scheme = u.protocol.replace(/:$/, '').toLowerCase();
  if (!['http', 'https', 'socks5'].includes(scheme)) {
    return { ok: false, error: `不支持的代理协议：${scheme}（只支持 http / https / socks5）` };
  }
  if (u.username || u.password) {
    return { ok: false, error: '不支持带账号密码的代理地址：settings.json 是明文，本应用不保存代理凭据。请在本机用 mihomo / sing-box / Xray 转发后再填本地地址' };
  }
  if (!u.hostname) return { ok: false, error: '代理地址缺少主机名' };
  if (!u.port) return { ok: false, error: '代理地址必须带端口，示例：socks5://127.0.0.1:7890' };
  const port = Number(u.port);
  if (!isValidPort(port)) return { ok: false, error: `代理端口不合法：${u.port}` };
  if ((u.pathname && u.pathname !== '/') || u.search || u.hash) {
    return { ok: false, error: '代理地址不要带路径/参数，只填 scheme://主机:端口' };
  }
  // u.host keeps IPv6 brackets, which proxyRules also expects.
  return { ok: true, url: `${scheme}://${u.host}`, scheme, host: u.hostname, port };
}

/**
 * Parse a PAC script URL. http/https only, no credentials — the PAC
 * file is fetched by Chromium, and a credentialed URL would end up
 * in plain-text settings.json.
 */
function parsePacUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) return { ok: false, error: 'PAC 地址为空' };
  let u;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, error: 'PAC 地址格式不对，示例：http://127.0.0.1:7890/proxy.pac' };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return { ok: false, error: 'PAC 地址只支持 http / https' };
  }
  if (u.username || u.password) {
    return { ok: false, error: 'PAC 地址不要带账号密码（settings.json 是明文）' };
  }
  return { ok: true, url: u.href };
}

/**
 * Validate/normalize whatever came out of settings.json. Unknown or
 * malformed fields fall back to defaults field by field, so an old
 * settings.json without a proxy section (pre-proxy versions) and a
 * hand-edited one both load. The mode is preserved even when its
 * endpoint is missing/invalid: buildSessionProxyConfig then fails
 * closed instead of quietly switching the user to direct.
 */
function normalizeProxySettings(raw) {
  const d = defaultProxySettings();
  if (!raw || typeof raw !== 'object') return d;
  const out = { ...d };
  if (isProxyMode(raw.mode)) out.mode = raw.mode;
  if (typeof raw.customUrl === 'string') {
    const p = parseProxyUrl(raw.customUrl);
    out.customUrl = p.ok ? p.url : '';
  }
  if (typeof raw.pacUrl === 'string') {
    const p = parsePacUrl(raw.pacUrl);
    out.pacUrl = p.ok ? p.url : '';
  }
  if (typeof raw.xrayExePath === 'string') out.xrayExePath = raw.xrayExePath.trim();
  if (typeof raw.xrayConfigPath === 'string') out.xrayConfigPath = raw.xrayConfigPath.trim();
  if (isValidPort(raw.xrayLocalPort)) out.xrayLocalPort = raw.xrayLocalPort;
  return out;
}

function blockingConfig(error) {
  return {
    config: { mode: 'fixed_servers', proxyRules: BLOCKING_PROXY_RULES, proxyBypassRules: '<local>' },
    error,
    description: `代理不可用，已阻断连接（不直连）：${error}`,
  };
}

/**
 * Build the Electron session.setProxy() config for the current
 * settings. `runtime.xrayRunning` / `runtime.xrayPort` describe the
 * sidecar; in xray mode the port comes from the user's own config
 * file (see extractXraySocksPort), not from settings.
 * Returns { config, description, error? } — error is set when the
 * configured endpoint cannot be used and the blocking config was
 * substituted.
 */
function buildSessionProxyConfig(proxy, runtime = {}) {
  const p = normalizeProxySettings(proxy);
  switch (p.mode) {
    case 'direct':
      return { config: { mode: 'direct' }, description: '直连（不使用代理）' };
    case 'system':
      return { config: { mode: 'system' }, description: '跟随系统代理' };
    case 'custom': {
      // PAC wins when both are set: a PAC script already encodes
      // per-host decisions, a fixed address cannot.
      if (p.pacUrl) {
        return { config: { mode: 'pac_script', pacScript: p.pacUrl }, description: `自定义 PAC：${p.pacUrl}` };
      }
      if (p.customUrl) {
        return {
          config: { mode: 'fixed_servers', proxyRules: p.customUrl, proxyBypassRules: '<local>' },
          description: `自定义代理：${p.customUrl}`,
        };
      }
      return blockingConfig('自定义代理地址未设置或不合法');
    }
    case 'xray': {
      if (runtime.xrayRunning && isValidPort(runtime.xrayPort)) {
        const rules = `socks5://127.0.0.1:${runtime.xrayPort}`;
        return {
          config: { mode: 'fixed_servers', proxyRules: rules, proxyBypassRules: '<local>' },
          description: `Xray sidecar：${rules}`,
        };
      }
      return blockingConfig('Xray sidecar 未运行');
    }
    default:
      return blockingConfig(`未知代理模式：${p.mode}`);
  }
}

/**
 * Find the local SOCKS inbound port in a parsed Xray config object.
 * The user's config is authoritative: the app never rewrites it
 * (rewriting would mean copying the user's server credentials into
 * a temp file) and never injects its own inbound. If the config
 * has no usable SOCKS inbound, return null and let the caller tell
 * the user what to add.
 */
function extractXraySocksPort(configObj) {
  if (!configObj || typeof configObj !== 'object') return null;
  const inbounds = Array.isArray(configObj.inbounds) ? configObj.inbounds : [];
  for (const inbound of inbounds) {
    if (!inbound || typeof inbound !== 'object') continue;
    if (String(inbound.protocol || '').toLowerCase() !== 'socks') continue;
    const listen = inbound.listen === undefined ? '127.0.0.1' : String(inbound.listen);
    // Only a loopback (or unspecified, which Xray binds to all
    // interfaces but loopback still reaches) inbound is usable as
    // this app's local endpoint.
    if (!['127.0.0.1', 'localhost', '::1', '0.0.0.0', '::'].includes(listen)) continue;
    if (isValidPort(inbound.port)) return inbound.port;
  }
  return null;
}

/**
 * Where to look for a user-supplied xray binary / config when the
 * settings fields are empty. Pure path joining is left to the
 * caller (path module differs per platform); this returns the
 * relative candidates in priority order.
 */
function xrayCandidateRelPaths(kind, platform) {
  const exe = platform === 'win32' ? 'xray.exe' : 'xray';
  if (kind === 'exe') return [['xray', exe], [exe]];
  if (kind === 'config') return [['xray', 'config.json'], ['xray-config.json']];
  return [];
}

function describeProxy(proxy, runtime = {}) {
  return buildSessionProxyConfig(proxy, runtime).description;
}

module.exports = {
  PROXY_MODES,
  DEFAULT_XRAY_LOCAL_PORT,
  BLOCKING_PROXY_RULES,
  isProxyMode,
  isValidPort,
  defaultProxySettings,
  parseProxyUrl,
  parsePacUrl,
  normalizeProxySettings,
  buildSessionProxyConfig,
  extractXraySocksPort,
  xrayCandidateRelPaths,
  describeProxy,
};
