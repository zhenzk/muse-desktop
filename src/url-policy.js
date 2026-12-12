'use strict';

/**
 * URL policy for the shell, kept in a pure module (no Electron
 * imports) so it can be unit-tested with plain Node
 * (tests/url-policy.test.js).
 *
 * Rules:
 * - muse.ai (and its subdomains) and Meta's auth hosts may load
 *   inside the app window.
 * - The ONLY local file that may load is the bundled welcome page,
 *   matched by exact path — not "any file:// URL". Before v0.7.3
 *   isWelcomeUrl accepted every file:// URL, so a dropped or linked
 *   local file could navigate the main window to arbitrary local
 *   content (the quick-chat window already blocked this).
 * - Only http:/https: URLs may be handed to the system browser via
 *   shell.openExternal. Other schemes (file:, ms-*, custom protocol
 *   handlers) are never opened externally.
 */

const { fileURLToPath } = require('url');
const path = require('path');

const AUTH_HOSTS = ['auth.meta.com', 'accountscenter.meta.com', 'meta.com', 'facebook.com'];

function parseUrl(url) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

function hostMatches(hostname, host) {
  return hostname === host || hostname.endsWith('.' + host);
}

function isMuseUrl(url) {
  const u = parseUrl(url);
  return !!u && u.protocol === 'https:' && hostMatches(u.hostname, 'muse.ai');
}

// Meta sign-in leaves muse.ai for its auth domains. The post-2FA step
// is a client-side navigation to auth.meta.com/hatch/session/bootstrap/;
// if the guard threw it to the system browser it would 404 there (the
// bootstrap endpoint is not a standalone page) and the app would stay
// stuck on "正在确认…". Auth pages therefore stay inside the app.
function isAuthUrl(url) {
  const u = parseUrl(url);
  return !!u && u.protocol === 'https:' && AUTH_HOSTS.some((h) => hostMatches(u.hostname, h));
}

// Exact-match check for the bundled welcome page. `welcomeFile` is an
// absolute filesystem path; `url` must be a file:// URL for that path.
function isWelcomeUrl(url, welcomeFile) {
  const u = parseUrl(url);
  if (!u || u.protocol !== 'file:' || !welcomeFile) return false;
  let filePath;
  try {
    filePath = fileURLToPath(u);
  } catch {
    return false;
  }
  const normalize = (p) => {
    const resolved = path.resolve(p);
    // Windows paths are case-insensitive; compare accordingly.
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return normalize(filePath) === normalize(welcomeFile);
}

function isSafeExternalUrl(url) {
  const u = parseUrl(url);
  return !!u && (u.protocol === 'http:' || u.protocol === 'https:');
}

module.exports = { AUTH_HOSTS, isMuseUrl, isAuthUrl, isWelcomeUrl, isSafeExternalUrl };
