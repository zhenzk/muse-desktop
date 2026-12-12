'use strict';

// Unit tests for src/url-policy.js — run with `npm test`
// (plain Node, no Electron, no dependencies).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { isMuseUrl, isAuthUrl, isWelcomeUrl, isSafeExternalUrl } = require('../src/url-policy');

const WELCOME = path.join(__dirname, '..', 'src', 'welcome.html');

test('isMuseUrl: muse.ai and subdomains over https only', () => {
  assert.equal(isMuseUrl('https://muse.ai/'), true);
  assert.equal(isMuseUrl('https://www.muse.ai/chat'), true);
  assert.equal(isMuseUrl('http://muse.ai/'), false);
  assert.equal(isMuseUrl('https://muse.ai.evil.example/'), false);
  assert.equal(isMuseUrl('https://notmuse.ai/'), false);
  assert.equal(isMuseUrl('not a url'), false);
});

test('isAuthUrl: Meta auth hosts over https only', () => {
  assert.equal(isAuthUrl('https://auth.meta.com/hatch/session/bootstrap/'), true);
  assert.equal(isAuthUrl('https://accountscenter.meta.com/'), true);
  assert.equal(isAuthUrl('https://www.facebook.com/login'), true);
  assert.equal(isAuthUrl('http://auth.meta.com/'), false);
  assert.equal(isAuthUrl('https://meta.com.evil.example/'), false);
  assert.equal(isAuthUrl('https://example.com/'), false);
});

test('isWelcomeUrl: exact bundled welcome page only', () => {
  assert.equal(isWelcomeUrl(pathToFileURL(WELCOME).href, WELCOME), true);
  // Any other local file is NOT the welcome page (pre-v0.7.3 bug:
  // every file:// URL was accepted).
  assert.equal(isWelcomeUrl('file:///etc/passwd', WELCOME), false);
  assert.equal(isWelcomeUrl(pathToFileURL(path.join(__dirname, '..', 'src', 'main.js')).href, WELCOME), false);
  assert.equal(isWelcomeUrl('https://muse.ai/', WELCOME), false);
  assert.equal(isWelcomeUrl('file://', WELCOME), false);
});

test('isSafeExternalUrl: http/https only', () => {
  assert.equal(isSafeExternalUrl('https://example.com/page'), true);
  assert.equal(isSafeExternalUrl('http://example.com/page'), true);
  assert.equal(isSafeExternalUrl('file:///etc/passwd'), false);
  assert.equal(isSafeExternalUrl('ms-calculator://'), false);
  assert.equal(isSafeExternalUrl('javascript:alert(1)'), false);
  assert.equal(isSafeExternalUrl('not a url'), false);
});
