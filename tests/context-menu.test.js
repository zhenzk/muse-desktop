'use strict';

// Unit tests for src/context-menu.js — run with `npm test`
// (plain Node, no Electron, no dependencies).

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildContextMenuItems } = require('../src/context-menu');

const ids = (items) => items.map((i) => i.id || i.type);
const byId = (items, id) => items.find((i) => i.id === id);

test('editable field: undo/redo/cut/copy/paste/select-all with editFlags', () => {
  const items = buildContextMenuItems({
    isEditable: true,
    editFlags: { canUndo: true, canRedo: false, canCut: true, canCopy: true, canPaste: false, canSelectAll: true },
  });
  assert.deepEqual(ids(items), ['undo', 'redo', 'separator', 'cut', 'copy', 'paste', 'separator', 'select-all']);
  assert.equal(byId(items, 'undo').enabled, true);
  assert.equal(byId(items, 'redo').enabled, false);
  assert.equal(byId(items, 'paste').enabled, false);
});

test('selected text on a plain page: copy + select-all only', () => {
  const items = buildContextMenuItems({ selectionText: 'hello', editFlags: { canCopy: true, canSelectAll: true } });
  assert.deepEqual(ids(items), ['copy', 'select-all']);
});

test('link: open + copy address, before selection actions', () => {
  const items = buildContextMenuItems({
    linkURL: 'https://example.com/page',
    selectionText: 'example',
    editFlags: { canCopy: true, canSelectAll: true },
  });
  assert.deepEqual(ids(items), ['open-link', 'copy-link', 'separator', 'copy', 'select-all']);
});

test('image: save / copy / copy address', () => {
  const items = buildContextMenuItems({ mediaType: 'image', srcURL: 'https://muse.ai/img.png' });
  assert.deepEqual(ids(items), ['save-image', 'copy-image', 'copy-image-address']);
});

test('spelling suggestions come first and are capped', () => {
  const items = buildContextMenuItems({
    isEditable: true,
    misspelledWord: 'teh',
    dictionarySuggestions: ['the', 'tea', 'ten', 'tee', 'ted', 'tex', 'te'],
    editFlags: { canUndo: false, canRedo: false, canCut: false, canCopy: false, canPaste: true, canSelectAll: true },
  });
  const suggestions = items.filter((i) => i.id === 'spelling-suggestion');
  assert.equal(suggestions.length, 5);
  assert.equal(suggestions[0].word, 'the');
  assert.equal(items[5].type, 'separator');
});

test('plain page with nothing: reload + select-all fallback, no stray separators', () => {
  assert.deepEqual(ids(buildContextMenuItems({})), ['reload', 'select-all']);
  assert.deepEqual(ids(buildContextMenuItems()), ['reload', 'select-all']);
  assert.deepEqual(ids(buildContextMenuItems(null)), ['reload', 'select-all']);
});

test('no leading/trailing/double separators in any combination', () => {
  const combos = [
    { linkURL: 'https://example.com' },
    { mediaType: 'image', srcURL: 'https://muse.ai/a.png', linkURL: 'https://example.com' },
    { isEditable: true, misspelledWord: 'x', dictionarySuggestions: [], editFlags: {} },
  ];
  for (const params of combos) {
    const list = ids(buildContextMenuItems(params));
    assert.notEqual(list[0], 'separator');
    assert.notEqual(list[list.length - 1], 'separator');
    for (let i = 1; i < list.length; i++) {
      assert.ok(!(list[i] === 'separator' && list[i - 1] === 'separator'), list.join(','));
    }
  }
});
