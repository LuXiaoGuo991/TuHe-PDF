import { registerToolTask } from '../utils/tool-task-state.js';
import { createIcons, icons } from 'lucide';
import { t } from '../i18n/i18n';

const translate = (
  key: string,
  fallback: string,
  options?: Record<string, unknown>
) => {
  const translation = t(key, options);
  return translation && translation !== key ? translation : fallback;
};
import { showAlert, showLoader, hideLoader } from '@/js/ui.js';
import { downloadFile, formatBytes } from '@/js/utils/helpers.js';
import { loadPyMuPDF } from '@/js/utils/pymupdf-loader.js';
import type { PyMuPDFInstance } from '@/types';
import {
  getSelectedQuality,
  compressImageFile,
} from '@/js/utils/image-compress.js';
import {
  IMAGE_ACCEPT,
  IMAGE_FORMATS_LABEL,
  isValidImageFile,
  preprocessImageFile,
} from '@/js/utils/image-input-utils.js';
import {
  convertImagesToPdfFile,
  isCanvasSafeImage,
} from '@/js/utils/images-to-pdf-lib.js';

let files: File[] = [];

registerToolTask(() => files.length > 0);
let pymupdf: PyMuPDFInstance | null = null;

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializePage);
} else {
  initializePage();
}

function initializePage() {
  createIcons({ icons });

  const fileInput = document.getElementById('file-input') as HTMLInputElement;
  const dropZone = document.getElementById('drop-zone');
  const addMoreBtn = document.getElementById('add-more-btn');
  const clearFilesBtn = document.getElementById('clear-files-btn');
  const processBtn = document.getElementById('process-btn');
  const formatDisplay = document.getElementById('supported-formats');

  if (formatDisplay) {
    formatDisplay.textContent = IMAGE_FORMATS_LABEL;
  }

  if (fileInput) {
    fileInput.accept = IMAGE_ACCEPT;
    fileInput.addEventListener('change', handleFileUpload);
  }

  if (dropZone) {
    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.classList.add('ui-bg-raised');
    });

    dropZone.addEventListener('dragleave', () => {
      dropZone.classList.remove('ui-bg-raised');
    });

    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('ui-bg-raised');
      const droppedFiles = e.dataTransfer?.files;
      if (droppedFiles && droppedFiles.length > 0) {
        handleFiles(droppedFiles);
      }
    });

    fileInput?.addEventListener('click', () => {
      if (fileInput) fileInput.value = '';
    });
  }

  if (addMoreBtn) {
    addMoreBtn.addEventListener('click', () => {
      fileInput?.click();
    });
  }

  if (clearFilesBtn) {
    clearFilesBtn.addEventListener('click', () => {
      files = [];
      updateUI();
    });
  }

  if (processBtn) {
    processBtn.addEventListener('click', convertToPdf);
  }
}

function handleFileUpload(e: Event) {
  const input = e.target as HTMLInputElement;
  if (input.files && input.files.length > 0) {
    handleFiles(input.files);
  }
}

function handleFiles(newFiles: FileList) {
  const validFiles = Array.from(newFiles).filter(isValidImageFile);

  if (validFiles.length < newFiles.length) {
    showAlert(
      translate('tools:imageToPdf.dynamic.bfeaca68f4', 'Invalid Files'),
      translate(
        'tools:imageToPdf.dynamic.011eb5b704',
        'Some files were skipped. Only supported image formats are allowed.'
      )
    );
  }

  if (validFiles.length > 0) {
    files = [...files, ...validFiles];
    updateUI();
    // 含 canvas 无法解码的生僻格式：趁用户整理文件的间隙预加载引擎，缩短点击后的等待
    if (validFiles.some((file) => !isCanvasSafeImage(file))) {
      ensurePyMuPDF().catch((error: unknown) =>
        console.warn('[ImageToPDF] engine preload failed', error)
      );
    }
  }
}

const resetState = () => {
  files = [];
  updateUI();
};

function updateUI() {
  const fileDisplayArea = document.getElementById('file-display-area');
  const fileControls = document.getElementById('file-controls');
  const optionsDiv = document.getElementById('jpg-to-pdf-options');

  if (!fileDisplayArea || !fileControls || !optionsDiv) return;

  fileDisplayArea.innerHTML = '';

  if (files.length > 0) {
    fileControls.classList.remove('hidden');
    optionsDiv.classList.remove('hidden');

    files.forEach((file, index) => {
      const fileDiv = document.createElement('div');
      fileDiv.className =
        'flex items-center justify-between ui-bg-raised p-3 rounded-lg text-sm';

      const infoContainer = document.createElement('div');
      infoContainer.className = 'flex items-center gap-2 overflow-hidden';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'truncate font-medium ui-text-primary';
      nameSpan.textContent = file.name;

      const sizeSpan = document.createElement('span');
      sizeSpan.className = 'flex-shrink-0 ui-text-secondary text-xs';
      sizeSpan.textContent = translate(
        'tools:imageToPdf.dynamic.7cef803f5f',
        `(${formatBytes(file.size)})`,
        { value0: formatBytes(file.size) }
      );

      infoContainer.append(nameSpan, sizeSpan);

      const removeBtn = document.createElement('button');
      removeBtn.className =
        'ui-button-ghost ui-button-ghost--danger ml-4 flex-shrink-0';
      removeBtn.innerHTML = '<i data-lucide="trash-2" class="w-4 h-4"></i>';
      removeBtn.onclick = () => {
        files = files.filter((_, i) => i !== index);
        updateUI();
      };

      fileDiv.append(infoContainer, removeBtn);
      fileDisplayArea.appendChild(fileDiv);
    });
    createIcons({ icons });
  } else {
    fileControls.classList.add('hidden');
    optionsDiv.classList.add('hidden');
  }
}

async function ensurePyMuPDF(): Promise<PyMuPDFInstance> {
  if (!pymupdf) {
    pymupdf = (await loadPyMuPDF()) as PyMuPDFInstance;
  }
  return pymupdf;
}

async function convertToPdf() {
  if (files.length === 0) {
    showAlert(
      translate('alert.noFiles', 'No Files'),
      translate(
        'tools:imageToPdf.dynamic.0e52b164d0',
        'Please select at least one image file.'
      )
    );
    return;
  }

  const needsEngine = files.some((file) => !isCanvasSafeImage(file));

  if (needsEngine) {
    await convertViaEngine();
    return;
  }

  // 快路径：全部是 canvas 可解码的常见格式 → 纯 pdf-lib，不加载 WASM 引擎
  showLoader(
    translate(
      'tools:imageToPdf.dynamic.f90007716a',
      'Converting images to PDF...'
    )
  );

  try {
    const quality = getSelectedQuality();
    const pdfFile = await convertImagesToPdfFile(files, quality);

    downloadFile(pdfFile, pdfFile.name);

    showAlert(
      translate('alert.success', 'Success'),
      translate(
        'tools:imageToPdf.dynamic.73b1f127c0',
        'PDF created successfully!'
      ),
      'success',
      () => {
        resetState();
      }
    );
  } catch (e: unknown) {
    console.error('[ImageToPDF]', e);
    showAlert(
      translate('tools:imageToPdf.dynamic.1da1ea7fe4', 'Conversion Error'),
      translate('alert.processFailed', 'Processing failed. Please try again.')
    );
  } finally {
    hideLoader();
  }
}

async function convertViaEngine(): Promise<void> {
  showLoader(
    translate('tools:imageToPdf.dynamic.b387c08ee8', 'Processing images...')
  );

  try {
    const quality = getSelectedQuality();
    const processedFiles: File[] = [];
    for (const file of files) {
      try {
        const processed = await preprocessImageFile(file);
        const compressed = await compressImageFile(processed, quality);
        processedFiles.push(compressed);
      } catch (error: unknown) {
        console.warn(error);
        throw error;
      }
    }

    showLoader(
      translate('tools:imageToPdf.dynamic.c6b0ac6a2c', 'Loading engine...')
    );
    const mupdf = await ensurePyMuPDF();

    showLoader(
      translate(
        'tools:imageToPdf.dynamic.f90007716a',
        'Converting images to PDF...'
      )
    );
    const pdfBlob = await mupdf.imagesToPdf(processedFiles);

    downloadFile(pdfBlob, 'images_to_pdf.pdf');

    showAlert(
      translate('alert.success', 'Success'),
      translate(
        'tools:imageToPdf.dynamic.73b1f127c0',
        'PDF created successfully!'
      ),
      'success',
      () => {
        resetState();
      }
    );
  } catch (e: unknown) {
    console.error('[ImageToPDF]', e);
    showAlert(
      translate('tools:imageToPdf.dynamic.1da1ea7fe4', 'Conversion Error'),
      translate('alert.processFailed', 'Processing failed. Please try again.')
    );
  } finally {
    hideLoader();
  }
}
