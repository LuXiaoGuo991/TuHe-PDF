import { MarkdownEditor } from '../utils/markdown-editor.js';
import { registerToolTask } from '../utils/tool-task-state.js';

document.addEventListener('DOMContentLoaded', () => {
  const container = document.getElementById('markdown-editor-container');

  if (!container) {
    console.error('Markdown editor container not found');
    return;
  }

  const editor = new MarkdownEditor(container, {});
  const initialContent = editor.getContent();
  registerToolTask(() => {
    const content = editor.getContent();
    return content.trim().length > 0 && content !== initialContent;
  });

  console.log('Markdown editor initialized');
});
