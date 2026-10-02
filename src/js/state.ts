import type { PDFDocument } from 'pdf-lib';
import { registerToolTask } from './utils/tool-task-state.js';

export const state: {
  activeTool: string | null;
  files: File[];
  pdfDoc: PDFDocument | null;
  pdfPages: unknown[];
  currentPdfUrl: string | null;
} = {
  activeTool: null,
  files: [],
  pdfDoc: null,
  pdfPages: [],
  currentPdfUrl: null,
};

registerToolTask(() => state.files.length > 0);

// Resets the state when switching views or completing an operation.
export function resetState() {
  state.activeTool = null;
  state.files = [];
  state.pdfDoc = null;
  state.pdfPages = [];
  state.currentPdfUrl = null;
  document.getElementById('tool-content').innerHTML = '';
}
