import { registerToolTask } from '../utils/tool-task-state.js';
import { showLoader, hideLoader, showAlert } from '../ui.js';
import { t } from '../i18n/i18n';

const translate = (
  key: string,
  fallback: string,
  options?: Record<string, unknown>
) => {
  const translation = t(key, options);
  return translation && translation !== key ? translation : fallback;
};
import { downloadFile, formatBytes } from '../utils/helpers.js';
import { createIcons, icons } from 'lucide';
import { loadPyMuPDF } from '../utils/pymupdf-loader.js';

let files: File[] = [];

registerToolTask(
  () =>
    files.length > 0 ||
    Boolean(
      document.querySelector<HTMLTextAreaElement>('#text-input')?.value.trim()
    )
);
let currentMode: 'upload' | 'text' = 'upload';

// RTL character detection pattern (Arabic, Hebrew, Persian, etc.)
const RTL_PATTERN =
  /[\u0590-\u05FF\u0600-\u06FF\u0700-\u074F\u0750-\u077F\u0780-\u07BF\u07C0-\u07FF\u08A0-\u08FF\uFB1D-\uFB4F\uFB50-\uFDFF\uFE70-\uFEFF]/;

function hasRtlCharacters(text: string): boolean {
  return RTL_PATTERN.test(text);
}

const updateUI = () => {
  const fileDisplayArea = document.getElementById('file-display-area');
  const fileControls = document.getElementById('file-controls');
  const dropZone = document.getElementById('drop-zone');

  if (!fileDisplayArea || !fileControls || !dropZone) return;

  fileDisplayArea.innerHTML = '';

  if (files.length > 0 && currentMode === 'upload') {
    dropZone.classList.add('hidden');
    fileControls.classList.remove('hidden');

    files.forEach((file, index) => {
      const fileDiv = document.createElement('div');
      fileDiv.className =
        'flex items-center justify-between ui-bg-raised p-3 rounded-lg text-sm';

      const infoSpan = document.createElement('span');
      infoSpan.className = 'truncate font-medium ui-text-primary';
      infoSpan.textContent = file.name;

      const sizeSpan = document.createElement('span');
      sizeSpan.className = 'ui-text-secondary text-xs ml-2';
      sizeSpan.textContent = translate(
        'tools:textToPdf.dynamic.8c9a7c9a67',
        `(${formatBytes(file.size)})`,
        { value0: formatBytes(file.size) }
      );

      const removeBtn = document.createElement('button');
      removeBtn.className = 'ui-button-ghost ui-button-ghost--danger ml-4';
      removeBtn.innerHTML = '<i data-lucide="trash-2" class="w-4 h-4"></i>';
      removeBtn.onclick = () => {
        files = files.filter((_, i) => i !== index);
        updateUI();
      };

      fileDiv.append(infoSpan, sizeSpan, removeBtn);
      fileDisplayArea.appendChild(fileDiv);
    });
    createIcons({ icons });
  } else {
    dropZone.classList.remove('hidden');
    fileControls.classList.add('hidden');
  }
};

const resetState = () => {
  files = [];
  const fileInput = document.getElementById('file-input') as HTMLInputElement;
  const textInput = document.getElementById(
    'text-input'
  ) as HTMLTextAreaElement;
  if (fileInput) fileInput.value = '';
  if (textInput) textInput.value = '';
  updateUI();
};

async function convert() {
  const fontSize =
    parseInt(
      (document.getElementById('font-size') as HTMLInputElement).value
    ) || 12;
  const pageSizeKey = (
    document.getElementById('page-size') as HTMLSelectElement
  ).value;
  const fontName =
    (document.getElementById('font-family') as HTMLSelectElement)?.value ||
    'helv';
  const textColor =
    (document.getElementById('text-color') as HTMLInputElement)?.value ||
    '#000000';

  if (currentMode === 'upload' && files.length === 0) {
    showAlert(
      translate('alert.noFiles', 'No Files'),
      translate(
        'tools:textToPdf.dynamic.331d64523c',
        'Please select at least one text file.'
      )
    );
    return;
  }

  if (currentMode === 'text') {
    const textInput = document.getElementById(
      'text-input'
    ) as HTMLTextAreaElement;
    if (!textInput.value.trim()) {
      showAlert(
        translate('tools:textToPdf.dynamic.77f8701633', 'No Text'),
        translate(
          'tools:textToPdf.dynamic.1497f83234',
          'Please enter some text to convert.'
        )
      );
      return;
    }
  }

  showLoader(
    translate('tools:textToPdf.dynamic.28698eca46', 'Loading engine...')
  );

  try {
    const pymupdf = await loadPyMuPDF();

    let textContent = '';

    if (currentMode === 'upload') {
      for (const file of files) {
        const text = await file.text();
        textContent += text + '\n\n';
      }
    } else {
      const textInput = document.getElementById(
        'text-input'
      ) as HTMLTextAreaElement;
      textContent = textInput.value;
    }

    showLoader(
      translate('tools:textToPdf.dynamic.c08ee56ff6', 'Creating PDF...')
    );

    const pdfBlob = await pymupdf.textToPdf(textContent, {
      fontSize,
      pageSize: pageSizeKey as 'a4' | 'letter' | 'legal' | 'a3' | 'a5',
      fontName: fontName as 'helv' | 'tiro' | 'cour' | 'times',
      textColor,
      margins: 72,
    });

    downloadFile(pdfBlob, 'text_to_pdf.pdf');

    showAlert(
      translate('alert.success', 'Success'),
      translate(
        'tools:textToPdf.dynamic.8507dd5a0d',
        'Text converted to PDF successfully!'
      ),
      'success',
      () => {
        resetState();
      }
    );
  } catch (e: unknown) {
    console.error('[TxtToPDF] Error:', e);
    showAlert(
      translate('alert.error', 'Error'),
      translate('alert.processFailed', 'Processing failed. Please try again.')
    );
  } finally {
    hideLoader();
  }
}

// Update textarea direction based on RTL detection
function updateTextareaDirection(textarea: HTMLTextAreaElement) {
  const text = textarea.value;
  if (hasRtlCharacters(text)) {
    textarea.style.direction = 'rtl';
    textarea.style.textAlign = 'right';
  } else {
    textarea.style.direction = 'ltr';
    textarea.style.textAlign = 'left';
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const fileInput = document.getElementById('file-input') as HTMLInputElement;
  const dropZone = document.getElementById('drop-zone');
  const addMoreBtn = document.getElementById('add-more-btn');
  const clearFilesBtn = document.getElementById('clear-files-btn');
  const processBtn = document.getElementById('process-btn');
  const uploadModeBtn = document.getElementById('txt-mode-upload-btn');
  const textModeBtn = document.getElementById('txt-mode-text-btn');
  const uploadPanel = document.getElementById('txt-upload-panel');
  const textPanel = document.getElementById('txt-text-panel');
  const textInput = document.getElementById(
    'text-input'
  ) as HTMLTextAreaElement;

  // Back to Tools

  // Mode switching
  if (uploadModeBtn && textModeBtn && uploadPanel && textPanel) {
    uploadModeBtn.addEventListener('click', () => {
      currentMode = 'upload';
      uploadModeBtn.classList.remove('ui-bg-raised', 'ui-text-secondary');
      uploadModeBtn.classList.add('ui-bg-action', 'ui-text-primary');
      textModeBtn.classList.remove('ui-bg-action', 'ui-text-primary');
      textModeBtn.classList.add('ui-bg-raised', 'ui-text-secondary');
      uploadPanel.classList.remove('hidden');
      textPanel.classList.add('hidden');
    });

    textModeBtn.addEventListener('click', () => {
      currentMode = 'text';
      textModeBtn.classList.remove('ui-bg-raised', 'ui-text-secondary');
      textModeBtn.classList.add('ui-bg-action', 'ui-text-primary');
      uploadModeBtn.classList.remove('ui-bg-action', 'ui-text-primary');
      uploadModeBtn.classList.add('ui-bg-raised', 'ui-text-secondary');
      textPanel.classList.remove('hidden');
      uploadPanel.classList.add('hidden');
    });
  }

  // RTL auto-detection for textarea
  if (textInput) {
    textInput.addEventListener('input', () => {
      updateTextareaDirection(textInput);
    });
  }

  // File handling
  const handleFileSelect = (newFiles: FileList | null) => {
    if (!newFiles || newFiles.length === 0) return;
    const validFiles = Array.from(newFiles).filter(
      (file) =>
        file.name.toLowerCase().endsWith('.txt') || file.type === 'text/plain'
    );

    if (validFiles.length < newFiles.length) {
      showAlert(
        translate('tools:textToPdf.dynamic.abbb1a76aa', 'Invalid Files'),
        translate(
          'tools:textToPdf.dynamic.699294da89',
          'Some files were skipped. Only text files are allowed.'
        )
      );
    }

    if (validFiles.length > 0) {
      files = [...files, ...validFiles];
      updateUI();
    }
  };

  if (fileInput && dropZone) {
    fileInput.addEventListener('change', (e) => {
      handleFileSelect((e.target as HTMLInputElement).files);
    });

    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.classList.add('ui-bg-raised');
    });

    dropZone.addEventListener('dragleave', (e) => {
      e.preventDefault();
      dropZone.classList.remove('ui-bg-raised');
    });

    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('ui-bg-raised');
      handleFileSelect(e.dataTransfer?.files ?? null);
    });

    fileInput.addEventListener('click', () => {
      fileInput.value = '';
    });
  }

  if (addMoreBtn && fileInput) {
    addMoreBtn.addEventListener('click', () => {
      fileInput.click();
    });
  }

  if (clearFilesBtn) {
    clearFilesBtn.addEventListener('click', () => {
      files = [];
      updateUI();
    });
  }

  if (processBtn) {
    processBtn.addEventListener('click', convert);
  }

  createIcons({ icons });
});
