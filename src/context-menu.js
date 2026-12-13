'use strict';

/**
 * Right-click context menu layout, kept in a pure module (no
 * Electron imports) so it can be unit-tested with plain Node
 * (tests/context-menu.test.js).
 *
 * Electron provides NO default context menu: without this, right-
 * clicking in muse.ai did nothing at all — no copy, no paste, no
 * "open link", no "save image". buildContextMenuItems() turns the
 * params of webContents' 'context-menu' event into a list of item
 * descriptors ({ id, label, enabled } / { type: 'separator' });
 * src/main.js maps each id to the real action.
 */

const MAX_SPELLING_SUGGESTIONS = 5;

function buildContextMenuItems(params) {
  const p = params || {};
  const flags = p.editFlags || {};
  const items = [];
  const push = (id, label, enabled) => items.push({ id, label, enabled: enabled !== false });
  const separator = () => items.push({ type: 'separator' });

  // Spelling suggestions first, like a browser: only when the
  // right-click landed on a misspelled word in an editable field.
  const suggestions = Array.isArray(p.dictionarySuggestions) ? p.dictionarySuggestions : [];
  if (p.misspelledWord && suggestions.length > 0) {
    for (const word of suggestions.slice(0, MAX_SPELLING_SUGGESTIONS)) {
      items.push({ id: 'spelling-suggestion', label: String(word), word: String(word), enabled: true });
    }
    separator();
  }

  if (p.linkURL) {
    push('open-link', '打开链接');
    push('copy-link', '复制链接地址');
    separator();
  }

  if (p.mediaType === 'image' && p.srcURL) {
    push('save-image', '图片另存为…');
    push('copy-image', '复制图片');
    push('copy-image-address', '复制图片地址');
    separator();
  }

  if (p.isEditable) {
    push('undo', '撤销', !!flags.canUndo);
    push('redo', '重做', !!flags.canRedo);
    separator();
    push('cut', '剪切', !!flags.canCut);
    push('copy', '复制', !!flags.canCopy);
    push('paste', '粘贴', !!flags.canPaste);
    separator();
    push('select-all', '全选', !!flags.canSelectAll);
  } else if (p.selectionText) {
    push('copy', '复制', flags.canCopy !== false);
    push('select-all', '全选', flags.canSelectAll !== false);
  }

  // Plain page, nothing selected: still offer the basics instead of
  // an empty (or missing) menu.
  const hasAction = items.some((i) => i.id);
  if (!hasAction) {
    push('reload', '重新加载');
    push('select-all', '全选', flags.canSelectAll !== false);
  }

  // Collapse separators: no leading/trailing/double rules.
  const cleaned = [];
  for (const item of items) {
    if (item.type === 'separator') {
      if (cleaned.length === 0) continue;
      if (cleaned[cleaned.length - 1].type === 'separator') continue;
    }
    cleaned.push(item);
  }
  while (cleaned.length > 0 && cleaned[cleaned.length - 1].type === 'separator') cleaned.pop();
  return cleaned;
}

module.exports = { buildContextMenuItems, MAX_SPELLING_SUGGESTIONS };
