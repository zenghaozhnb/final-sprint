import Tesseract from 'tesseract.js';

export interface OcrProgress {
  status: string;
  progress: number;
}

export type OcrProgressHandler = (progress: OcrProgress) => void;

type Worker = Awaited<ReturnType<typeof Tesseract.createWorker>>;

let workerPromise: Promise<Worker> | null = null;
let activeProgress: OcrProgressHandler | undefined;

/** Resolve a runtime asset against the page's base, so sub-path GitHub Pages works. */
function ocrAssetUrl(relativePath: string): string {
  return new URL(`tesseract/${relativePath}`, document.baseURI).href;
}

export function isOcrSupported(): boolean {
  return typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined';
}

async function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = Tesseract.createWorker(['chi_sim', 'eng'], 1, {
      workerPath: ocrAssetUrl('worker.min.js'),
      corePath: ocrAssetUrl('core'),
      langPath: ocrAssetUrl('lang'),
      gzip: true,
      workerBlobURL: false,
      logger: (message) => {
        activeProgress?.({ status: message.status, progress: message.progress });
      },
    }).catch((error: unknown) => {
      workerPromise = null;
      throw error;
    });
  }
  return workerPromise;
}

/**
 * Recognise one image with the lazily created shared worker. Only one image
 * should be in flight at a time; PDF OCR calls this sequentially.
 */
export async function recognizeImage(
  image: Blob | string | HTMLCanvasElement,
  onProgress?: OcrProgressHandler,
): Promise<string> {
  activeProgress = onProgress;
  try {
    const worker = await getWorker();
    const result = await worker.recognize(image);
    return (result.data.text ?? '').replace(/\r\n?/g, '\n').trim();
  } finally {
    activeProgress = undefined;
  }
}

/** Free the worker (used on unmount/tests); a later call transparently starts a new one. */
export async function disposeOcr(): Promise<void> {
  if (!workerPromise) return;
  const pending = workerPromise;
  workerPromise = null;
  try {
    const worker = await pending;
    await worker.terminate();
  } catch {
    // The worker may have failed during creation; nothing is left to dispose.
  }
}
