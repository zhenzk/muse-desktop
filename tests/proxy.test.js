'use strict';

// Unit tests for src/proxy.js — run with `npm test`
// (plain Node, no Electron, no dependencies).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const proxy = require('../src/proxy');

test('parseProxyUrl: http/https/socks5 with explicit port', () => {
  assert.deepEqual(proxy.parseProxyUrl('socks5://127.0.0.1:7890'), {
    ok: true, url: 'socks5://127.0.0.1:7890', scheme: 'socks5', host: '127.0.0.1', port: 7890,
  });
  assert.equal(proxy.parseProxyUrl('http://proxy.example.com:8080').ok, true);
  assert.equal(proxy.parseProxyUrl('https://proxy.example.com:8443/').url, 'https://proxy.example.com:8443');
  assert.equal(proxy.parseProxyUrl('socks5://[::1]:10808').url, 'socks5://[::1]:10808');
  assert.equal(proxy.parseProxyUrl('  socks5://127.0.0.1:10808  ').ok, true);
});

test('parseProxyUrl: rejects credentials, missing port, bad schemes, paths', () => {
  // Credentials must never land in plain-text settings.json.
  assert.equal(proxy.parseProxyUrl('socks5://user:pass@127.0.0.1:7890').ok, false);
  assert.equal(proxy.parseProxyUrl('http://user@127.0.0.1:8080').ok, false);
  assert.equal(proxy.parseProxyUrl('socks5://127.0.0.1').ok, false);
  assert.equal(proxy.parseProxyUrl('socks4://127.0.0.1:1080').ok, false);
  assert.equal(proxy.parseProxyUrl('vmess://127.0.0.1:443').ok, false);
  assert.equal(proxy.parseProxyUrl('socks5://127.0.0.1:7890/path').ok, false);
  assert.equal(proxy.parseProxyUrl('127.0.0.1:7890').ok, false);
  assert.equal(proxy.parseProxyUrl('').ok, false);
  assert.equal(proxy.parseProxyUrl(null).ok, false);
});

test('parsePacUrl: http/https only, no credentials', () => {
  assert.equal(proxy.parsePacUrl('http://127.0.0.1:7890/proxy.pac').ok, true);
  assert.equal(proxy.parsePacUrl('https://example.com/proxy.pac').ok, true);
  assert.equal(proxy.parsePacUrl('file:///tmp/proxy.pac').ok, false);
  assert.equal(proxy.parsePacUrl('http://user:pass@127.0.0.1/proxy.pac').ok, false);
  assert.equal(proxy.parsePacUrl('not a url').ok, false);
});

test('normalizeProxySettings: old config without proxy section -> direct defaults', () => {
  assert.deepEqual(proxy.normalizeProxySettings(undefined), proxy.defaultProxySettings());
  assert.deepEqual(proxy.normalizeProxySettings(null), proxy.defaultProxySettings());
  assert.equal(proxy.normalizeProxySettings({}).mode, 'direct');
});

test('normalizeProxySettings: invalid fields fall back, mode is preserved', () => {
  const n = proxy.normalizeProxySettings({
    mode: 'custom',
    customUrl: 'socks5://user:pass@127.0.0.1:7890',
    pacUrl: 'file:///etc/passwd',
    xrayLocalPort: 99999,
    xrayExePath: '  C:\\Tools\\xray.exe  ',
  });
  assert.equal(n.mode, 'custom'); // preserved: build step fails closed, not direct
  assert.equal(n.customUrl, '');
  assert.equal(n.pacUrl, '');
  assert.equal(n.xrayLocalPort, proxy.DEFAULT_XRAY_LOCAL_PORT);
  assert.equal(n.xrayExePath, 'C:\\Tools\\xray.exe');
  assert.equal(proxy.normalizeProxySettings({ mode: 'bogus' }).mode, 'direct');
});

test('buildSessionProxyConfig: direct and system', () => {
  assert.deepEqual(
    proxy.buildSessionProxyConfig({ mode: 'direct' }).config,
    { mode: 'direct' }
  );
  assert.deepEqual(
    proxy.buildSessionProxyConfig({ mode: 'system' }).config,
    { mode: 'system' }
  );
});

test('buildSessionProxyConfig: custom fixed server, no direct fallback (fail-closed)', () => {
  const r = proxy.buildSessionProxyConfig({ mode: 'custom', customUrl: 'socks5://127.0.0.1:7890' });
  assert.equal(r.config.mode, 'fixed_servers');
  assert.equal(r.config.proxyRules, 'socks5://127.0.0.1:7890');
  assert.ok(!r.config.proxyRules.includes('direct://'));
  assert.equal(r.error, undefined);
});

test('buildSessionProxyConfig: PAC wins over fixed address', () => {
  const r = proxy.buildSessionProxyConfig({
    mode: 'custom',
    customUrl: 'socks5://127.0.0.1:7890',
    pacUrl: 'http://127.0.0.1:7890/proxy.pac',
  });
  assert.deepEqual(r.config, { mode: 'pac_script', pacScript: 'http://127.0.0.1:7890/proxy.pac' });
});

test('buildSessionProxyConfig: custom without endpoint fails closed, never direct', () => {
  const r = proxy.buildSessionProxyConfig({ mode: 'custom', customUrl: '', pacUrl: '' });
  assert.equal(r.config.mode, 'fixed_servers');
  assert.equal(r.config.proxyRules, proxy.BLOCKING_PROXY_RULES);
  assert.ok(r.error);
});

test('buildSessionProxyConfig: xray running vs not running', () => {
  const up = proxy.buildSessionProxyConfig(
    { mode: 'xray' },
    { xrayRunning: true, xrayPort: 10808 }
  );
  assert.equal(up.config.proxyRules, 'socks5://127.0.0.1:10808');
  assert.ok(!up.config.proxyRules.includes('direct://'));

  const down = proxy.buildSessionProxyConfig(
    { mode: 'xray' },
    { xrayRunning: false, xrayPort: null }
  );
  assert.equal(down.config.proxyRules, proxy.BLOCKING_PROXY_RULES);
  assert.ok(down.error);
});

test('extractXraySocksPort: finds loopback socks inbound, config is authoritative', () => {
  assert.equal(proxy.extractXraySocksPort({
    inbounds: [
      { tag: 'http-in', listen: '127.0.0.1', port: 10809, protocol: 'http' },
      { tag: 'socks-in', listen: '127.0.0.1', port: 10808, protocol: 'socks' },
    ],
  }), 10808);
  // listen omitted: Xray defaults to 127.0.0.1 for socks inbounds in
  // typical configs; treat as usable.
  assert.equal(proxy.extractXraySocksPort({
    inbounds: [{ port: 1080, protocol: 'socks' }],
  }), 1080);
  assert.equal(proxy.extractXraySocksPort({
    inbounds: [{ listen: '192.168.1.10', port: 10808, protocol: 'socks' }],
  }), null);
  assert.equal(proxy.extractXraySocksPort({ inbounds: [] }), null);
  assert.equal(proxy.extractXraySocksPort({}), null);
  assert.equal(proxy.extractXraySocksPort(null), null);
  assert.equal(proxy.extractXraySocksPort({
    inbounds: [{ listen: '127.0.0.1', port: '10808', protocol: 'socks' }],
  }), null);
});

test('xrayCandidateRelPaths: exe/config candidates per platform', () => {
  assert.deepEqual(proxy.xrayCandidateRelPaths('exe', 'win32'), [['xray', 'xray.exe'], ['xray.exe']]);
  assert.deepEqual(proxy.xrayCandidateRelPaths('exe', 'linux'), [['xray', 'xray'], ['xray']]);
  assert.deepEqual(proxy.xrayCandidateRelPaths('config', 'win32'), [['xray', 'config.json'], ['xray-config.json']]);
});
