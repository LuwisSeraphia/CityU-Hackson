import { BlockNoteEditor } from '@blocknote/core';
import { zh } from '@blocknote/core/locales';
import { legacyBlocks } from './BlockDocuments.js';
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { BlockNoteView } from '@blocknote/mantine';
import '@blocknote/mantine/style.css';

export function parseSourceBlocks(doc) {
  const needsParser = doc.html || /\.(md|markdown)$/i.test(doc.title);
  return legacyBlocks(doc, needsParser ? BlockNoteEditor.create() : undefined);
}

export async function parseMarkdownToBlocks(markdown) {
  const editor = BlockNoteEditor.create();
  const blocks = await Promise.resolve(editor.tryParseMarkdownToBlocks(String(markdown ?? '')));
  return Array.isArray(blocks) && blocks.length
    ? blocks
    : [{ type: 'paragraph', content: String(markdown ?? '') }];
}

export function createBlockEditor(blocks, uploadFile) {
  return BlockNoteEditor.create({ initialContent: blocks, dictionary: zh, ...(uploadFile && { uploadFile }) });
}

export function mountBlockNoteView(host, editor) {
  const root = createRoot(host);
  function setEditing(editing) {
    // Commit the editor before the native reader looks up its block wrappers.
    flushSync(() => root.render(createElement(BlockNoteView, {
      editor,
      editable: editing,
      theme: 'light',
      formattingToolbar: editing,
      linkToolbar: editing,
      sideMenu: editing,
      slashMenu: editing,
      filePanel: editing,
      tableHandles: editing,
      emojiPicker: editing,
    })));
  }
  setEditing(false);
  return { setEditing, dispose: () => root.unmount() };
}
